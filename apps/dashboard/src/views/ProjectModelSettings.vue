<script setup lang="ts">
import { KeyRound } from 'lucide-vue-next';
import { computed, onMounted, ref } from 'vue';
import { z } from 'zod';
import { api, date, errorMessage } from '../lib/api';

const emit = defineEmits<{ updated: [keyConfigured: boolean] }>();
const statusSchema = z.object({
  keyConfigured: z.boolean(),
  model: z.string().nullable(),
  verificationStatus: z.enum([
    'unverified',
    'verified',
    'auth_failed',
    'rate_limited',
    'unavailable',
    'invalid_response',
    'model_unavailable',
  ]),
  verifiedAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
});
type ProjectModel = z.infer<typeof statusSchema>;
type Operation = 'load' | 'save' | 'test' | 'revoke';
const path = '/project/model';
const statuses = {
  unverified: 'Čeká na ověření',
  verified: 'Ověřeno',
  auth_failed: 'OpenAI odmítlo klíč',
  rate_limited: 'OpenAI omezilo požadavky',
  unavailable: 'OpenAI je dočasně nedostupné',
  invalid_response: 'Model nevrátil platnou klasifikaci',
  model_unavailable: 'Model není dostupný',
};
const state = ref<ProjectModel | null>(null);
const busy = ref<Operation | null>(null);
const error = ref('');
const notice = ref('');
const model = ref('');
const apiKey = ref('');
const confirmRevoke = ref(false);
const status = computed(() =>
  state.value?.keyConfigured ? statuses[state.value.verificationStatus] : 'Klíč chybí',
);

async function perform(operation: Operation) {
  if (busy.value) return;
  busy.value = operation;
  error.value = '';
  notice.value = '';
  try {
    let response: unknown;
    switch (operation) {
      case 'load':
        response = await api(path);
        break;
      case 'save':
        response = await api(path, 'PUT', {
          model: model.value.trim(),
          apiKey: apiKey.value.trim(),
        });
        apiKey.value = '';
        notice.value = 'Klíč byl uložen. Ověřte model před spuštěním klasifikace.';
        break;
      case 'test':
        response = await api(path + '/test', 'POST');
        break;
      case 'revoke':
        response = await api(path, 'DELETE');
        apiKey.value = '';
        notice.value = 'Klíč byl odebrán.';
        confirmRevoke.value = false;
        break;
    }
    state.value = statusSchema.parse(response);
    if (operation !== 'test') model.value = state.value.model ?? '';
    emit('updated', state.value.keyConfigured);
  } catch (cause) {
    error.value = errorMessage(cause);
  } finally {
    busy.value = null;
  }
}

onMounted(() => void perform('load'));
</script>

<template>
  <section class="card stack" aria-labelledby="project-model-title">
    <div class="row between">
      <div class="row">
        <KeyRound :size="22" class="muted" />
        <h2 id="project-model-title">OpenAI API klíč projektu</h2>
      </div>
      <span
        v-if="state"
        :class="['badge', state.verificationStatus === 'verified' ? 'green' : 'neutral']"
        role="status"
        >{{ status }}</span
      >
    </div>
    <p class="muted">
      Ověření odešle ukázkovou větu. Po ověření se texty Telegram zpráv z tohoto projektu předávají
      OpenAI ke klasifikaci. Požadavky se účtují k vašemu OpenAI API účtu.
    </p>
    <div v-if="error" class="notice error" role="alert">{{ error }}</div>
    <div v-if="notice" class="notice success" role="status">{{ notice }}</div>
    <p v-if="busy === 'load'" class="muted" role="status">Načítám stav klíče…</p>
    <button v-else-if="!state" type="button" class="btn" @click="perform('load')">
      Načíst stav klíče
    </button>
    <template v-if="state">
      <form class="stack" @submit.prevent="perform('save')">
        <div class="model-inputs">
          <label class="stack">
            ID modelu
            <input
              v-model="model"
              type="text"
              :maxlength="120"
              required
              autocomplete="off"
              :disabled="!!busy"
            />
          </label>
          <label class="stack">
            {{ state.keyConfigured ? 'Nový API klíč' : 'API klíč' }}
            <input
              v-model="apiKey"
              type="password"
              :maxlength="512"
              required
              autocomplete="new-password"
              :disabled="!!busy"
            />
          </label>
        </div>
        <div class="row">
          <button class="btn primary" type="submit" :disabled="!!busy">
            {{
              busy === 'save' ? 'Ukládám…' : state.keyConfigured ? 'Nahradit klíč' : 'Uložit klíč'
            }}
          </button>
          <button
            v-if="state.keyConfigured"
            class="btn"
            type="button"
            :disabled="!!busy"
            @click="perform('test')"
          >
            {{ busy === 'test' ? 'Ověřuji…' : 'Ověřit uložený model' }}
          </button>
          <button
            v-if="state.keyConfigured"
            class="btn"
            type="button"
            :disabled="!!busy"
            @click="confirmRevoke = !confirmRevoke"
          >
            Odebrat klíč
          </button>
        </div>
      </form>
      <div v-if="confirmRevoke && state.keyConfigured" class="notice">
        <p>Po odebrání klíče se příjem zpráv zachová a klasifikace se pozastaví.</p>
        <button class="btn danger" type="button" :disabled="!!busy" @click="perform('revoke')">
          {{ busy === 'revoke' ? 'Odebírám…' : 'Potvrdit odebrání' }}
        </button>
      </div>
      <p v-if="state.verifiedAt" class="muted">Ověřeno {{ date(state.verifiedAt) }}</p>
    </template>
  </section>
</template>

<style scoped>
.model-inputs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}
.model-inputs label {
  gap: 8px;
}
@media (max-width: 620px) {
  .model-inputs {
    grid-template-columns: 1fr;
  }
}
</style>
