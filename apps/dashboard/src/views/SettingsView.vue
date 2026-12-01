<script setup lang="ts">
import type { Settings, CodexModel, CodexModelList } from '../lib/types';
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { KeyRound, ExternalLink, RefreshCw, LogOut, ShieldCheck } from 'lucide-vue-next';
import { api, errorMessage } from '../lib/api';
import { useAuth } from '../stores/auth';
import ProjectModelSettings from './ProjectModelSettings.vue';

const auth = useAuth();
const data = ref<Settings | null>(null);
const error = ref('');
const notice = ref('');
const busy = ref('');
const classifier = ref<Settings['classifier']>('off');
const model = ref<string | null>(null);
const models = ref<CodexModel[]>([]);
const defaultModelId = ref<string>();
const modelsLoading = ref(false);
const modelsLoaded = ref(false);
const modelsError = ref('');
const projectKeyConfigured = ref(false);
const canManageCodex = computed(() => auth.admin && data.value?.canManageCodex === true);
const canDisableCodex = computed(() => auth.admin && data.value?.classifier === 'codex');
const modelAvailable = computed(
  () => model.value === null || models.value.some((item) => item.id === model.value),
);
const selectedModel = computed(() => models.value.find((item) => item.id === model.value));
const draftChanged = computed(
  () =>
    data.value !== null &&
    (classifier.value !== data.value.classifier || model.value !== (data.value.model ?? null)),
);
let poll: ReturnType<typeof setInterval> | undefined;

async function loadModels() {
  if (
    projectKeyConfigured.value ||
    !canManageCodex.value ||
    data.value?.codex.status !== 'connected' ||
    modelsLoading.value
  )
    return;
  modelsLoading.value = true;
  modelsError.value = '';
  try {
    const response = await api<CodexModelList>('/codex/models');
    models.value = response.items;
    defaultModelId.value = response.defaultId;
    modelsLoaded.value = true;
  } catch (cause) {
    modelsError.value = errorMessage(cause);
  } finally {
    modelsLoading.value = false;
  }
}

async function load(options: { resetDraft?: boolean } = {}) {
  // A device-login refresh must never overwrite a model the user is still choosing.
  try {
    const settings = await api<Settings>('/settings');
    const preserveDraft = !options.resetDraft && draftChanged.value;
    data.value = settings;
    if (!preserveDraft) {
      classifier.value = settings.classifier;
      model.value = settings.model ?? null;
    }
    if (settings.codex.status !== 'connected') {
      models.value = [];
      modelsLoaded.value = false;
      modelsError.value = '';
      defaultModelId.value = undefined;
    } else if (!modelsLoaded.value && !modelsError.value) {
      await loadModels();
    }
  } catch (cause) {
    error.value = errorMessage(cause);
  }
}

async function act(path: string, label: string, body?: unknown) {
  busy.value = path;
  error.value = '';
  notice.value = '';
  try {
    await api(path, 'POST', body);
    notice.value = label;
    await load();
  } catch (cause) {
    error.value = errorMessage(cause);
  } finally {
    busy.value = '';
  }
}

async function save(value: Settings['classifier'] = classifier.value) {
  if (projectKeyConfigured.value) return;
  if (!canManageCodex.value && !(value === 'off' && canDisableCodex.value)) return;
  busy.value = 'save';
  error.value = '';
  try {
    await api(
      '/settings',
      'PUT',
      value === 'off' ? { classifier: 'off' } : { classifier: 'codex', model: model.value },
    );
    notice.value =
      value === 'off' ? 'Klasifikace projektu vypnuta.' : 'Klasifikátor a model uloženy.';
    await load({ resetDraft: true });
  } catch (cause) {
    error.value = errorMessage(cause);
  } finally {
    busy.value = '';
  }
}

function projectModelUpdated(configured: boolean) {
  if (projectKeyConfigured.value === configured) return;
  projectKeyConfigured.value = configured;
  error.value = '';
  notice.value = '';
  if (!configured) void load({ resetDraft: true });
}

// Device authorization completes outside this app. Poll only while that flow is pending.
onMounted(() => {
  void load();
  poll = setInterval(() => {
    if (
      !projectKeyConfigured.value &&
      canManageCodex.value &&
      data.value?.codex.status === 'pending'
    )
      void load();
  }, 3000);
});
onUnmounted(() => {
  if (poll) clearInterval(poll);
});
</script>
<template>
  <div class="stack">
    <div class="section-heading">
      <div>
        <h1>Nastavení</h1>
        <p>Připojení a klasifikace aktivního projektu.</p>
      </div>
      <button v-if="!projectKeyConfigured" class="btn" @click="load()">
        <RefreshCw :size="16" />Obnovit stav
      </button>
    </div>
    <ProjectModelSettings v-if="auth.admin" @updated="projectModelUpdated" />
    <p v-if="projectKeyConfigured" class="notice" role="status">
      Pro klasifikaci tohoto projektu je vybraný projektový klíč OpenAI API.
    </p>
    <div v-if="!projectKeyConfigured && error" class="notice error" role="alert">{{ error }}</div>
    <div v-if="!projectKeyConfigured && notice" class="notice success" role="status">
      {{ notice }}
    </div>
    <div v-if="!projectKeyConfigured && !data && !error" class="card empty" role="status">
      Načítám nastavení…
    </div>
    <template v-if="!projectKeyConfigured && data"
      ><div class="settings-grid">
        <section class="card stack">
          <div class="row between">
            <div class="row">
              <KeyRound :size="22" class="muted" />
              <h2>Předplatné ChatGPT / Codex</h2>
            </div>
            <span
              :class="[
                'badge',
                data.codex?.status === 'connected'
                  ? 'success'
                  : data.codex?.status === 'pending'
                    ? 'warning'
                    : '',
              ]"
              >{{
                data.codex?.status === 'connected'
                  ? 'Připojeno'
                  : data.codex?.status === 'pending'
                    ? 'Čeká na přihlášení'
                    : data.codex?.status === 'error'
                      ? 'Chyba připojení'
                      : 'Nepřipojeno'
              }}</span
            >
          </div>
          <p class="muted">
            Přihlaste se vlastním účtem přes oficiální přihlášení Codex. Tento lokální pilot využívá
            váš účet a jeho limity; nezakládá placený API účet.
          </p>
          <div v-if="canManageCodex && data.codex.status === 'pending'" class="device-login">
            <h3>Dokončete přihlášení v prohlížeči</h3>
            <p>Otevřete autorizační stránku OpenAI a zadejte tento jednorázový kód:</p>
            <code v-if="data.codex.userCode" class="device-code">{{ data.codex.userCode }}</code>
            <p v-else class="muted">Připravuji přihlašovací kód…</p>
            <a
              v-if="data.codex.verificationUri"
              class="btn primary"
              :href="data.codex.verificationUri"
              target="_blank"
              rel="noopener noreferrer"
              >Přejít k přihlášení <ExternalLink :size="16" /></a
            ><small
              >Stav se aktualizuje automaticky. Heslo k ChatGPT do TalkWarden nezadáváte.</small
            >
          </div>
          <p v-if="data.codex?.message" class="notice">{{ data.codex.message }}</p>
          <div v-if="canManageCodex" class="row">
            <button
              v-if="data.codex?.status !== 'connected'"
              class="btn primary"
              @click="
                act('/codex/login', 'Přihlášení bylo zahájeno. Dokončete jej na stránce OpenAI.')
              "
              :disabled="!!busy || data.codex?.status === 'pending'"
            >
              <KeyRound :size="16" />{{
                busy === '/codex/login' ? 'Spouštím přihlášení…' : 'Přihlásit přes ChatGPT'
              }}</button
            ><button
              v-if="data.codex?.status === 'connected' || data.codex?.status === 'pending'"
              class="btn"
              @click="act('/codex/logout', 'Účet Codex odpojen.')"
              :disabled="!!busy"
            >
              <LogOut :size="16" />Odpojit účet
            </button>
          </div>
          <p v-else class="muted">Připojení k Codexu spravuje jeho vlastník.</p>
          <div class="notice">
            <ShieldCheck :size="18" />
            <p>
              Vlastník může zapnout jedno lokální připojení Codexu ve svých projektech. Texty zpráv
              těchto projektů se předávají poskytovateli. Jedno předplatné není určeno ke sdílení
              mezi zákazníky.
            </p>
          </div>
        </section>
        <section class="card stack">
          <h2>Klasifikátor obsahu</h2>
          <form v-if="canManageCodex" class="stack" @submit.prevent="save()">
            <label class="classifier-option"
              ><input v-model="classifier" type="radio" value="off" :disabled="!!busy" />
              <div>
                <strong>Vypnuto</strong>
                <p>Zprávy se přijímají bez klasifikace.</p>
              </div></label
            ><label class="classifier-option"
              ><input
                v-model="classifier"
                type="radio"
                value="codex"
                :disabled="!!busy || data.codex?.status !== 'connected'"
              />
              <div>
                <strong>Codex · vlastní předplatné</strong>
                <p>Skutečné modelové vyhodnocení. Vyžaduje připojený účet.</p>
              </div></label
            >
            <section
              v-if="classifier === 'codex' && data.codex.status === 'connected'"
              class="model-settings stack"
            >
              <div class="row between">
                <h3>Model Codex</h3>
                <button
                  class="btn small"
                  type="button"
                  @click="loadModels"
                  :disabled="modelsLoading || !!busy"
                >
                  <RefreshCw :size="14" />{{ modelsLoading ? 'Načítám…' : 'Obnovit modely' }}
                </button>
              </div>
              <p v-if="modelsLoading" class="muted" role="status">
                Načítám modely dostupné přihlášenému účtu…
              </p>
              <p v-if="modelsError" class="notice error" role="alert">{{ modelsError }}</p>
              <label class="field">
                Model pro vyhodnocování
                <select v-model="model" :disabled="modelsLoading || !modelsLoaded || !!busy">
                  <option :value="null">
                    Výchozí model účtu{{ defaultModelId ? ' · ' + defaultModelId : '' }}
                  </option>
                  <option v-if="model && !modelAvailable" :value="model" disabled>
                    {{ model }} · není v aktuální nabídce
                  </option>
                  <option
                    v-for="availableModel in models"
                    :key="availableModel.id"
                    :value="availableModel.id"
                  >
                    {{ availableModel.displayName }} · {{ availableModel.id
                    }}{{ availableModel.isDefault ? ' (výchozí)' : '' }}
                  </option>
                </select>
                <small>{{
                  selectedModel?.description ||
                  'Nabídka pochází z aktuálního účtu Codex. Volba výchozího modelu ponechá výběr na účtu.'
                }}</small>
              </label>
              <p v-if="modelsLoaded && !models.length" class="notice warning">
                Účet nevrátil žádné konkrétní modely. Dostupná zůstává volba výchozího modelu účtu.
              </p>
              <p v-if="model && modelsLoaded && !modelAvailable" class="notice warning">
                Uložený model není v aktuální nabídce. Vyberte dostupný model nebo výchozí model
                účtu.
              </p>
              <small v-if="draftChanged" class="muted">Výběr zatím není uložený.</small>
            </section>
            <button
              class="btn primary"
              :disabled="
                !!busy ||
                (classifier === 'codex' &&
                  (data.codex.status !== 'connected' || modelsLoading || !modelAvailable))
              "
            >
              Uložit klasifikátor a model
            </button>
          </form>
          <template v-else>
            <p class="muted">
              {{
                data.classifier === 'codex' ? 'Klasifikace je zapnutá.' : 'Klasifikace je vypnutá.'
              }}
              Model vybírá vlastník připojení Codexu.
            </p>
            <div v-if="canDisableCodex">
              <button class="btn" type="button" :disabled="!!busy" @click="save('off')">
                Vypnout klasifikaci
              </button>
            </div>
          </template>
          <p class="muted">Zpráva s neúspěšnou klasifikací nevyvolá automatický zásah.</p>
        </section>
      </div>
    </template>
  </div>
</template>
<style scoped>
.settings-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(280px, 1fr);
  gap: 24px;
  align-items: start;
}
.device-login {
  background: var(--canvas);
  border: 1px solid var(--border);
  padding: 20px;
  border-radius: 8px;
  display: grid;
  gap: 16px;
}
.device-login p {
  font-size: 13px;
}
.device-login small {
  color: var(--muted);
}
.device-code {
  font-size: 28px;
  letter-spacing: 5px;
  font-weight: 500;
  overflow-wrap: anywhere;
}
.classifier-option {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  padding: 16px;
  border: 1px solid var(--border);
  border-radius: 8px;
  cursor: pointer;
}
.classifier-option input {
  width: 16px;
  height: 16px;
  min-height: 0;
  margin-top: 3px;
  accent-color: var(--accent);
}
.classifier-option p {
  font-size: 12px;
  color: var(--muted);
  margin-top: 6px;
}
@media (max-width: 1100px) {
  .settings-grid {
    grid-template-columns: 1fr;
  }
}
</style>
