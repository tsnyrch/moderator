<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { api, categories, date, errorMessage } from '../lib/api';
import { feedbackStateSchema, type FeedbackState } from '../lib/analytics';

const props = defineProps<{ contentId: string; canModerate: boolean }>();
const feedback = ref<FeedbackState | null>(null);
const selection = ref('');
const loading = ref(true);
const saving = ref(false);
const error = ref('');
const notice = ref('');
let active = true;

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const result = feedbackStateSchema.safeParse(await api(`/content/${props.contentId}/feedback`));
    if (!active) return;
    if (!result.success) throw new Error('Server vrátil neplatné hodnocení.');
    feedback.value = result.data;
    selection.value = result.data.feedback?.category ?? '';
  } catch (cause) {
    if (active) error.value = errorMessage(cause);
  } finally {
    if (active) loading.value = false;
  }
}

async function save() {
  if (!props.canModerate || !feedback.value?.eligible || !selection.value || saving.value) return;
  saving.value = true;
  notice.value = '';
  error.value = '';
  try {
    const result = feedbackStateSchema.safeParse(
      await api(`/content/${props.contentId}/feedback`, 'PUT', { category: selection.value }),
    );
    if (!active) return;
    if (!result.success) throw new Error('Server vrátil neplatné hodnocení.');
    feedback.value = result.data;
    selection.value = result.data.feedback?.category ?? '';
    notice.value = 'Hodnocení bylo uloženo.';
  } catch (cause) {
    if (active) error.value = errorMessage(cause);
  } finally {
    if (active) saving.value = false;
  }
}

onMounted(load);
onBeforeUnmount(() => {
  active = false;
});
</script>

<template>
  <section class="card feedback">
    <h2>Hodnocení klasifikace</h2>
    <p class="muted">
      Lidské posouzení se započítá do výsledků projektu samostatně od rozhodnutí o zásahu.
    </p>
    <p v-if="loading" role="status">Načítám hodnocení…</p>
    <div v-if="error" class="notice error" role="alert">{{ error }}</div>
    <div v-if="notice" class="notice success" role="status">{{ notice }}</div>
    <button v-if="error && !feedback" type="button" class="btn" :disabled="loading" @click="load">
      Načíst hodnocení
    </button>
    <template v-if="feedback">
      <p v-if="!feedback.eligible" class="muted">
        Hodnocení je dostupné u aktuální vyhodnocené revize zprávy.
      </p>
      <template v-else>
        <p v-if="feedback.feedback" class="saved">
          <strong>Uložená kategorie</strong>
          {{ categories[feedback.feedback.category] || feedback.feedback.category }}
          <small class="muted">· {{ date(feedback.feedback.updatedAt) }}</small>
        </p>
        <p v-else-if="!canModerate" class="muted">Moderátor tuto zprávu zatím neposoudil.</p>
        <form v-if="canModerate" class="feedback-form" @submit.prevent="save">
          <label class="field">
            Kategorie podle moderátora
            <select v-model="selection" :disabled="saving" required>
              <option disabled value="">Vyberte kategorii</option>
              <option v-for="(label, category) in categories" :key="category" :value="category">
                {{ label }}
              </option>
            </select>
          </label>
          <button
            class="btn"
            type="submit"
            :disabled="saving || !selection || selection === feedback.feedback?.category"
          >
            {{ saving ? 'Ukládám…' : 'Uložit hodnocení' }}
          </button>
        </form>
      </template>
    </template>
  </section>
</template>

<style scoped>
.feedback,
.feedback-form {
  display: grid;
  gap: 12px;
}
.feedback .btn {
  justify-self: start;
}
.saved strong {
  display: block;
}
</style>
