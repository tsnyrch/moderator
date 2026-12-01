<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { z } from 'zod';
import { api, date, errorMessage } from '../lib/api';

const props = defineProps<{
  contentId: string;
  showClassificationFailure: boolean;
  showVerification: boolean;
  canModerate: boolean;
}>();
const emit = defineEmits<{
  updated: [result: 'classification-queued' | 'verification-saved'];
}>();

const verificationStatus = z.enum(['deleted', 'still_visible', 'inconclusive']);
const recoverySchema = z.object({
  canRetryClassification: z.boolean(),
  classificationRetryReason: z.string().nullable().optional(),
  classificationFailure: z.string().nullable(),
  unknownDeletion: z
    .object({
      actionId: z.string(),
      canRecordVerification: z.boolean(),
      verification: z
        .object({
          status: verificationStatus,
          checkedAt: z.iso.datetime(),
          checkedBy: z.string().nullable().optional(),
        })
        .nullable(),
    })
    .nullable(),
});
const savedSchema = z.object({ ok: z.literal(true) });
type VerificationStatus = z.infer<typeof verificationStatus>;
type RecoveryState = z.infer<typeof recoverySchema>;

const findings: Record<VerificationStatus, string> = {
  deleted: 'Zpráva byla smazaná',
  still_visible: 'Zpráva je stále viditelná',
  inconclusive: 'Stav se nepodařilo ověřit',
};

const state = ref<RecoveryState | null>(null);
const selected = ref<VerificationStatus | ''>('');
const loading = ref(true);
const loadError = ref('');
const actionError = ref('');
const pending = ref<'retry' | 'verification' | null>(null);
let mounted = true;

async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    const result = recoverySchema.safeParse(await api(`/content/${props.contentId}/recovery`));
    if (!mounted) return;
    if (!result.success) throw new Error('Server vrátil neplatné údaje pro prověření zprávy.');
    state.value = result.data;
    selected.value = result.data.unknownDeletion?.verification?.status ?? '';
  } catch (cause) {
    if (mounted) {
      state.value = null;
      loadError.value = errorMessage(cause);
    }
  } finally {
    if (mounted) loading.value = false;
  }
}

async function retryClassification() {
  if (!props.canModerate || !state.value?.canRetryClassification || pending.value || loading.value)
    return;
  pending.value = 'retry';
  actionError.value = '';
  try {
    const result = savedSchema.safeParse(
      await api(`/content/${props.contentId}/retry-classification`, 'POST'),
    );
    if (!mounted) return;
    if (!result.success) throw new Error('Server nepotvrdil zařazení do fronty.');
    state.value.canRetryClassification = false;
    emit('updated', 'classification-queued');
  } catch (cause) {
    if (mounted) actionError.value = errorMessage(cause);
  } finally {
    if (mounted) pending.value = null;
  }
}

async function recordVerification() {
  const target = state.value?.unknownDeletion;
  const status = selected.value;
  if (
    !props.canModerate ||
    !target?.canRecordVerification ||
    !status ||
    status === target.verification?.status ||
    pending.value ||
    loading.value
  )
    return;
  pending.value = 'verification';
  actionError.value = '';
  try {
    const result = savedSchema.safeParse(
      await api(`/content/${props.contentId}/verify-deletion`, 'POST', {
        actionId: target.actionId,
        status,
      }),
    );
    if (!mounted) return;
    if (!result.success) throw new Error('Server nepotvrdil uložení ruční kontroly.');
    emit('updated', 'verification-saved');
    await load();
  } catch (cause) {
    if (mounted) actionError.value = errorMessage(cause);
  } finally {
    if (mounted) pending.value = null;
  }
}

onMounted(load);
onBeforeUnmount(() => {
  mounted = false;
});
</script>

<template>
  <section class="card recovery" aria-labelledby="content-recovery-heading">
    <h2 id="content-recovery-heading">Prověření zprávy</h2>
    <p v-if="loading" class="muted" role="status">Načítám možnosti prověření…</p>
    <div v-if="loadError" class="notice error" role="alert">{{ loadError }}</div>
    <button v-if="loadError" class="btn" type="button" :disabled="loading" @click="load">
      Načíst možnosti prověření
    </button>
    <div v-if="actionError" class="notice error" role="alert">{{ actionError }}</div>

    <template v-if="state">
      <div v-if="showClassificationFailure" class="recovery-section">
        <h3>Příčina chyby klasifikace</h3>
        <p>{{ state.classificationFailure || 'Podrobnosti chyby nejsou dostupné.' }}</p>
        <template v-if="canModerate && state.canRetryClassification">
          <p class="muted">Zpráva se znovu vyhodnotí. Tento krok neprovede zásah v Telegramu.</p>
          <button
            class="btn"
            type="button"
            :disabled="pending !== null || loading"
            @click="retryClassification"
          >
            {{ pending === 'retry' ? 'Zařazuji klasifikaci…' : 'Znovu vyhodnotit zprávu' }}
          </button>
        </template>
        <p v-else-if="canModerate" class="muted">
          {{ state.classificationRetryReason || 'Opakování klasifikace teď není dostupné.' }}
        </p>
      </div>

      <div v-if="state.unknownDeletion" class="recovery-section">
        <h3>Ruční kontrola v Telegramu</h3>
        <p class="muted">
          Záznam popisuje, co moderátor v Telegramu zjistil. Původní výsledek příkazu zůstává
          neznámý.
        </p>
        <div v-if="state.unknownDeletion.verification" class="verification">
          <strong>{{ findings[state.unknownDeletion.verification.status] }}</strong>
          <p class="muted">
            <time :datetime="state.unknownDeletion.verification.checkedAt">
              {{ date(state.unknownDeletion.verification.checkedAt) }}
            </time>
            <span v-if="state.unknownDeletion.verification.checkedBy">
              · {{ state.unknownDeletion.verification.checkedBy }}
            </span>
          </p>
        </div>
        <p v-else-if="!canModerate || !state.unknownDeletion.canRecordVerification" class="muted">
          Ruční kontrola zatím není zaznamenaná.
        </p>
        <form
          v-if="canModerate && state.unknownDeletion.canRecordVerification"
          class="recovery-section"
          @submit.prevent="recordVerification"
        >
          <label class="field">
            Co jste zjistili v Telegramu?
            <select v-model="selected" required :disabled="pending !== null || loading">
              <option disabled value="">Vyberte zjištěný stav</option>
              <option v-for="(label, status) in findings" :key="status" :value="status">
                {{ label }}
              </option>
            </select>
          </label>
          <button
            class="btn"
            type="submit"
            :disabled="
              pending !== null ||
              loading ||
              !selected ||
              selected === state.unknownDeletion.verification?.status
            "
          >
            {{ pending === 'verification' ? 'Ukládám kontrolu…' : 'Uložit ruční kontrolu' }}
          </button>
        </form>
      </div>
      <p v-else-if="showVerification" class="muted">
        U této zprávy není ruční kontrola k dispozici.
      </p>
    </template>
  </section>
</template>

<style scoped>
.recovery,
.recovery-section {
  display: grid;
  gap: 12px;
}
.recovery .btn {
  justify-self: start;
}
.verification {
  overflow-wrap: anywhere;
}
</style>
