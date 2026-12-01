<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { RefreshCw } from 'lucide-vue-next';
import { api, date, errorMessage } from '../lib/api';
import { useAuth } from '../stores/auth';
import {
  benchmarkCohortLabels,
  benchmarkCreatedSchema,
  benchmarkDetailSchema,
  benchmarkItemResultSchema,
  benchmarkListSchema,
  benchmarkMetricsSchema,
  benchmarkReviewLabels,
  type BenchmarkItem,
  type BenchmarkLabel,
  type BenchmarkMetrics as Metrics,
  type BenchmarkRun,
} from '../lib/benchmark';
import BenchmarkReview from '../components/BenchmarkReview.vue';
import BenchmarkMetrics from '../components/BenchmarkMetrics.vue';

const auth = useAuth();
const runs = ref<BenchmarkRun[]>([]);
const runId = ref('');
const items = ref<BenchmarkItem[]>([]);
const selectedId = ref('');
const selectedItem = computed(() =>
  items.value.find((item) => item.contentId === selectedId.value),
);
const selectedRun = computed(() => runs.value.find((run) => run.id === runId.value));
const nextReview = computed(() =>
  items.value.find((item) => item.canLabel && item.contentId !== selectedId.value),
);
const metrics = ref<Metrics | null>(null);
const name = ref('');
const sampleSize = ref(300);
const edgeId = ref('');
const listLoading = ref(true);
const reviewLoading = ref(false);
const metricsLoading = ref(false);
const listError = ref('');
const reviewError = ref('');
const metricsError = ref('');
const createError = ref('');
const edgeError = ref('');
const labelError = ref('');
const notice = ref('');
const saving = ref<'create' | 'edge' | 'label' | null>(null);
let active = true;
let detailRequest = 0;
let metricsRequest = 0;

function runPath(id: string) {
  return `/benchmarks/${encodeURIComponent(id)}`;
}

function upsertRun(run: BenchmarkRun) {
  const index = runs.value.findIndex((item) => item.id === run.id);
  if (index === -1) runs.value.unshift(run);
  else runs.value[index] = run;
}

async function loadRuns() {
  listLoading.value = true;
  listError.value = '';
  try {
    const result = benchmarkListSchema.safeParse(await api('/benchmarks'));
    if (!active) return;
    if (!result.success) throw new Error('Server vrátil neplatný seznam benchmarků.');
    runs.value = result.data.items;
    if (!runs.value.some((run) => run.id === runId.value)) runId.value = runs.value[0]?.id ?? '';
  } catch (cause) {
    if (active) listError.value = errorMessage(cause);
  } finally {
    if (active) listLoading.value = false;
  }
}

async function loadReview(id: string) {
  if (!auth.canModerate) return;
  const request = ++detailRequest;
  reviewLoading.value = true;
  reviewError.value = '';
  try {
    const result = benchmarkDetailSchema.safeParse(await api(runPath(id)));
    if (!active || request !== detailRequest) return;
    if (!result.success) throw new Error('Server vrátil neplatné zprávy benchmarku.');
    upsertRun(result.data.run);
    items.value = result.data.items;
    if (!selectedItem.value) {
      selectedId.value =
        items.value.find((item) => item.canLabel)?.contentId ?? items.value[0]?.contentId ?? '';
    }
  } catch (cause) {
    if (active && request === detailRequest) reviewError.value = errorMessage(cause);
  } finally {
    if (active && request === detailRequest) reviewLoading.value = false;
  }
}

async function loadMetrics(id: string) {
  const request = ++metricsRequest;
  metricsLoading.value = true;
  metricsError.value = '';
  metrics.value = null;
  try {
    const result = benchmarkMetricsSchema.safeParse(await api(`${runPath(id)}/metrics`));
    if (!active || request !== metricsRequest) return;
    if (!result.success) throw new Error('Server vrátil neplatné metriky benchmarku.');
    metrics.value = result.data;
  } catch (cause) {
    if (active && request === metricsRequest) metricsError.value = errorMessage(cause);
  } finally {
    if (active && request === metricsRequest) metricsLoading.value = false;
  }
}

async function createRun() {
  if (!auth.admin || !name.value.trim() || saving.value) return;
  saving.value = 'create';
  createError.value = '';
  try {
    const result = benchmarkCreatedSchema.safeParse(
      await api('/benchmarks', 'POST', { name: name.value.trim(), sampleSize: sampleSize.value }),
    );
    if (!active) return;
    if (!result.success) throw new Error('Server nepotvrdil vytvoření benchmarku.');
    upsertRun(result.data.run);
    name.value = '';
    runId.value = result.data.run.id;
  } catch (cause) {
    if (active) createError.value = errorMessage(cause);
  } finally {
    if (active) saving.value = null;
  }
}

async function addEdge() {
  const id = runId.value;
  const contentId = edgeId.value.trim();
  if (!auth.admin || !id || !contentId || saving.value) return;
  saving.value = 'edge';
  edgeError.value = '';
  notice.value = '';
  try {
    const result = benchmarkItemResultSchema.safeParse(
      await api(`${runPath(id)}/items`, 'POST', { contentId }),
    );
    if (!active) return;
    if (!result.success) throw new Error('Server nepotvrdil přidání zprávy.');
    edgeId.value = '';
    selectedId.value = result.data.item.contentId;
    notice.value = 'Hraniční případ byl přidán.';
    await Promise.all([loadReview(id), loadMetrics(id)]);
  } catch (cause) {
    if (active) edgeError.value = errorMessage(cause);
  } finally {
    if (active) saving.value = null;
  }
}

async function saveLabel(label: BenchmarkLabel) {
  const id = runId.value;
  const item = selectedItem.value;
  if (!auth.canModerate || !id || !item?.canLabel || saving.value) return;
  saving.value = 'label';
  labelError.value = '';
  try {
    const path = `${runPath(id)}/items/${encodeURIComponent(item.contentId)}/labels`;
    const result = benchmarkItemResultSchema.safeParse(await api(path, 'POST', label));
    if (!active) return;
    if (!result.success) throw new Error('Server nepotvrdil uložení posouzení.');
    const index = items.value.findIndex((candidate) => candidate.contentId === item.contentId);
    if (index >= 0) items.value[index] = result.data.item;
    await loadMetrics(id);
  } catch (cause) {
    if (active) labelError.value = errorMessage(cause);
  } finally {
    if (active) saving.value = null;
  }
}

function refresh() {
  void loadRuns();
  if (!runId.value) return;
  void loadReview(runId.value);
  void loadMetrics(runId.value);
}

watch(runId, (id) => {
  detailRequest += 1;
  metricsRequest += 1;
  items.value = [];
  selectedId.value = '';
  metrics.value = null;
  edgeId.value = '';
  edgeError.value = '';
  notice.value = '';
  if (!id) return;
  void loadReview(id);
  void loadMetrics(id);
});
watch(selectedId, () => {
  labelError.value = '';
});
onMounted(loadRuns);
onBeforeUnmount(() => {
  active = false;
});
</script>

<template>
  <div class="stack benchmark">
    <div class="section-heading">
      <div>
        <h1>Benchmark</h1>
        <p>Nezávislé posouzení klasifikace a návrhů smazání.</p>
      </div>
      <button class="btn" type="button" :disabled="listLoading || !!saving" @click="refresh">
        <RefreshCw :size="16" aria-hidden="true" />Obnovit benchmark
      </button>
    </div>
    <div v-if="listError" class="notice error" role="alert">{{ listError }}</div>
    <p v-if="listLoading" class="muted" role="status">Načítám benchmarky…</p>
    <section v-else class="card benchmark-picker">
      <div>
        <h2>Benchmarky projektu</h2>
        <p v-if="!runs.length" class="muted">Projekt zatím nemá žádný benchmark.</p>
      </div>
      <label v-if="runs.length" class="field">
        Vybraný benchmark
        <select v-model="runId" :disabled="!!saving">
          <option v-for="run in runs" :key="run.id" :value="run.id">{{ run.name }}</option>
        </select>
      </label>
      <details v-if="auth.admin" :open="!runs.length || undefined">
        <summary>Vytvořit benchmark</summary>
        <form class="benchmark-form" @submit.prevent="createRun">
          <div class="form-fields">
            <label class="field">
              Název benchmarku
              <input v-model="name" type="text" required maxlength="120" :disabled="!!saving" />
            </label>
            <label class="field">
              Nejvyšší počet zpráv ve vzorku
              <input
                v-model.number="sampleSize"
                type="number"
                required
                min="1"
                max="500"
                :disabled="!!saving"
              />
            </label>
          </div>
          <p class="muted">TalkWarden vybere náhodný vzorek z dostupných zpráv projektu.</p>
          <p v-if="createError" class="notice error" role="alert">{{ createError }}</p>
          <button class="btn primary" type="submit" :disabled="!!saving || !name.trim()">
            {{ saving === 'create' ? 'Vytvářím benchmark…' : 'Vytvořit náhodný vzorek' }}
          </button>
        </form>
      </details>
    </section>

    <template v-if="selectedRun">
      <div>
        <h2 class="run-name">{{ selectedRun.name }}</h2>
        <p class="muted">
          {{ selectedRun.itemCount }} zpráv · vytvořeno {{ date(selectedRun.createdAt) }}
        </p>
      </div>
      <template v-if="auth.canModerate">
        <section class="card benchmark-picker" aria-labelledby="blind-heading">
          <h3 id="blind-heading">Slepé posouzení</h3>
          <p class="muted">
            Posuďte zprávu samostatně. Výsledek modelu se zpřístupní po odevzdání vašeho posouzení a
            uzavření případu.
          </p>
          <p v-if="reviewError" class="notice error" role="alert">{{ reviewError }}</p>
          <p v-else-if="reviewLoading" class="muted" role="status">Načítám zprávy k posouzení…</p>
          <p v-else-if="!items.length" class="muted">Ve vzorku zatím nejsou žádné zprávy.</p>
          <div v-if="items.length" class="row case-picker">
            <label class="field">
              Zpráva ve vzorku
              <select v-model="selectedId" :disabled="!!saving || reviewLoading">
                <option
                  v-for="(item, index) in items"
                  :key="item.contentId"
                  :value="item.contentId"
                >
                  {{ index + 1 }} · {{ benchmarkCohortLabels[item.cohort] }} ·
                  {{ benchmarkReviewLabels[item.reviewStatus] }}
                </option>
              </select>
            </label>
            <button
              v-if="nextReview"
              type="button"
              class="btn"
              :disabled="!!saving || reviewLoading"
              @click="selectedId = nextReview.contentId"
            >
              Další k posouzení
            </button>
          </div>
        </section>
        <BenchmarkReview
          v-if="selectedItem && !reviewLoading && !reviewError"
          :key="selectedItem.contentId"
          :item="selectedItem"
          :saving="!!saving"
          :error="labelError"
          @submit-label="saveLabel"
        />
      </template>
      <section v-if="auth.admin" class="card benchmark-picker">
        <details>
          <summary>Přidat hraniční případ</summary>
          <form class="benchmark-form" @submit.prevent="addEdge">
            <label class="field">
              Interní ID zprávy
              <input v-model="edgeId" type="text" required maxlength="256" :disabled="!!saving" />
            </label>
            <p class="muted">
              ID najdete v detailu zprávy. Hraniční případy mají vlastní výsledky.
            </p>
            <p v-if="edgeError" class="notice error" role="alert">{{ edgeError }}</p>
            <p v-if="notice" class="notice success" role="status">{{ notice }}</p>
            <button class="btn" type="submit" :disabled="!!saving || !edgeId.trim()">
              {{ saving === 'edge' ? 'Přidávám zprávu…' : 'Přidat zprávu' }}
            </button>
          </form>
        </details>
      </section>
      <section class="stack benchmark-results" aria-labelledby="benchmark-results-heading">
        <h3 id="benchmark-results-heading">Výsledky benchmarku</h3>
        <p v-if="metricsLoading" class="muted" role="status">Načítám výsledky…</p>
        <p v-else-if="metricsError" class="notice error" role="alert">{{ metricsError }}</p>
        <BenchmarkMetrics v-else-if="metrics?.available" :cohorts="metrics.cohorts" />
        <p v-else-if="metrics" class="notice warning">
          Výsledky se zobrazí po dokončení zpráv, které ještě můžete posoudit.
        </p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.benchmark-picker,
.benchmark-form {
  display: grid;
  gap: 12px;
}
.benchmark-picker summary {
  font-weight: 500;
  color: var(--accent);
  cursor: pointer;
}
.benchmark-form {
  margin-top: 12px;
}
.benchmark-form .btn {
  justify-self: start;
}
.form-fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(210px, 100%), 1fr));
  gap: 12px;
}
.case-picker {
  align-items: end;
}
.case-picker .field {
  flex: 1 1 250px;
  max-width: 100%;
}
.benchmark input,
.benchmark select {
  min-width: 0;
}
.run-name {
  overflow-wrap: anywhere;
}
.benchmark-results {
  gap: 12px;
}
</style>
