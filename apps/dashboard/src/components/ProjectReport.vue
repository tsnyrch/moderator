<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { api, categories, date, errorMessage, statusLabels } from '../lib/api';
import {
  projectAnalyticsSchema,
  reportPeriods,
  type ProjectAnalytics,
  type ReportPeriod,
} from '../lib/analytics';
import ReportDistribution from './ReportDistribution.vue';

const props = defineProps<{ refreshKey: number }>();
const period = ref<ReportPeriod>(30);
const report = ref<ProjectAnalytics | null>(null);
const loading = ref(true);
const error = ref('');
let latestRequest = 0;

const queueHoldLabels: Record<NonNullable<ProjectAnalytics['queue']['holdReason']>, string> = {
  daily_limit: 'Projekt dosáhl denního limitu klasifikace.',
  rate_limited: 'Poskytovatel dočasně omezil počet požadavků.',
  unavailable: 'Poskytovatel modelu je dočasně nedostupný.',
  project_model_unverified: 'Projektový model čeká na ověření.',
  classifier_off: 'Klasifikace projektu je vypnutá.',
};

const number = new Intl.NumberFormat('cs-CZ');
const percent = new Intl.NumberFormat('cs-CZ', { style: 'percent', maximumFractionDigits: 1 });
const shortDate = new Intl.DateTimeFormat('cs-CZ', {
  day: 'numeric',
  month: 'numeric',
  timeZone: 'UTC',
});
const fullDate = new Intl.DateTimeFormat('cs-CZ', { dateStyle: 'medium', timeZone: 'UTC' });
const peak = computed(() => Math.max(1, ...(report.value?.daily.map((day) => day.received) ?? [])));
const tickDays = computed(() => {
  const days = report.value?.daily ?? [];
  return days.filter((_, index) =>
    [0, Math.floor(days.length / 2), days.length - 1].includes(index),
  );
});
const categoryRows = computed(() =>
  (report.value?.categories ?? []).map(({ category, count }) => ({
    label: categories[category] || category,
    count,
  })),
);
const outcomeRows = computed(() =>
  (report.value?.outcomes ?? []).map(({ status, count }) => ({
    label: statusLabels[status] || status,
    count,
  })),
);
const qualityRows = computed(() => {
  const quality = report.value?.quality;
  if (!quality) return [];
  return [
    {
      label: 'Pokrytí lidským hodnocením',
      numerator: quality.reviewed,
      denominator: quality.eligible,
      explanation: 'Posouzené zprávy ze všech zpráv s klasifikací.',
    },
    {
      label: 'Shoda kategorií',
      numerator: quality.agreed,
      denominator: quality.reviewed,
      explanation: 'Stejná kategorie od modelu a moderátora z posouzených zpráv.',
    },
    {
      label: 'Falešná označení',
      numerator: quality.falseFlags,
      denominator: quality.reviewedFlags,
      explanation:
        'Běžné zprávy z těch, které model označil jako problematické a moderátor zařadil do určité kategorie.',
    },
  ];
});

async function load() {
  const request = ++latestRequest;
  loading.value = true;
  error.value = '';
  try {
    const result = projectAnalyticsSchema.safeParse(await api(`/analytics?days=${period.value}`));
    if (request !== latestRequest) return;
    if (!result.success) throw new Error('Server vrátil neplatný přehled.');
    report.value = result.data;
  } catch (cause) {
    if (request === latestRequest) {
      report.value = null;
      error.value = errorMessage(cause);
    }
  } finally {
    if (request === latestRequest) loading.value = false;
  }
}

watch([period, () => props.refreshKey], load, { immediate: true });
onBeforeUnmount(() => {
  latestRequest += 1;
});
</script>

<template>
  <section class="stack report" aria-labelledby="project-report-heading">
    <div class="row between report-heading">
      <h2 id="project-report-heading">Výsledky projektu</h2>
      <label class="row period">
        Období
        <select v-model="period">
          <option v-for="days in reportPeriods" :key="days" :value="days">
            Posledních {{ days }} dní
          </option>
        </select>
      </label>
    </div>
    <section
      v-if="report"
      class="card classification-queue"
      aria-labelledby="classification-queue-heading"
    >
      <h3 id="classification-queue-heading">Fronta klasifikace</h3>
      <p class="muted">Aktuální stav za celý projekt.</p>
      <dl class="status-counts">
        <div>
          <dt>Čeká ve frontě</dt>
          <dd>{{ number.format(report.queue.queued) }}</dd>
        </div>
        <div>
          <dt>Vyhodnocuje se</dt>
          <dd>{{ number.format(report.queue.running) }}</dd>
        </div>
        <div>
          <dt>Selhalo</dt>
          <dd>{{ number.format(report.queue.failed) }}</dd>
        </div>
      </dl>
      <p v-if="report.queue.oldestQueuedAt" class="muted">
        Nejstarší zpráva čeká od
        <time :datetime="report.queue.oldestQueuedAt">{{
          date(report.queue.oldestQueuedAt)
        }}</time>.
      </p>
      <p v-if="report.queue.holdReason" class="notice warning queue-hold">
        {{ queueHoldLabels[report.queue.holdReason] }}
        <template v-if="report.queue.heldUntil">
          Další pokus nejdříve
          <time :datetime="report.queue.heldUntil">{{ date(report.queue.heldUntil) }}</time>.
        </template>
      </p>
    </section>
    <p v-if="loading" class="card empty" role="status">Načítám výsledky projektu…</p>
    <p v-else-if="error" class="notice error" role="alert">
      Výsledky se nepodařilo načíst. {{ error }}
    </p>
    <template v-else-if="report">
      <p class="period-description muted">
        Od
        <time :datetime="report.startDate">{{ fullDate.format(new Date(report.startDate)) }}</time>
        do <time :datetime="report.endDate">{{ fullDate.format(new Date(report.endDate)) }}</time>
        (UTC). Zprávy jsou zařazené podle prvního přijetí, výsledky zásahů podle zápisu do auditu.
      </p>
      <section class="card trend">
        <h3>Příjem a klasifikace zpráv</h3>
        <p v-if="!report.summary.received" class="empty">
          V tomto období projekt nepřijal žádné zprávy.
        </p>
        <template v-else>
          <div class="row legend">
            <span
              ><i class="received" aria-hidden="true" />Přijato
              {{ number.format(report.summary.received) }}</span
            >
            <span
              ><i class="classified" aria-hidden="true" />Klasifikováno
              {{ number.format(report.summary.classified) }}</span
            >
          </div>
          <div class="trend-chart" aria-hidden="true">
            <div class="axis">
              <span>{{ number.format(peak) }}</span><span>0</span>
            </div>
            <div
              class="plot"
              :style="{ gridTemplateColumns: `repeat(${report.daily.length}, minmax(0, 1fr))` }"
            >
              <div v-for="day in report.daily" :key="day.date" class="day">
                <div class="received" :style="{ height: `${(day.received / peak) * 100}%` }" />
                <div class="classified" :style="{ height: `${(day.classified / peak) * 100}%` }" />
              </div>
            </div>
            <div class="row between times">
              <span v-for="day in tickDays" :key="day.date">{{
                shortDate.format(new Date(day.date))
              }}</span>
            </div>
          </div>
          <details>
            <summary>Tabulka po dnech</summary>
            <table>
              <thead>
                <tr>
                  <th scope="col">Datum</th>
                  <th scope="col">Přijato</th>
                  <th scope="col">Klasifikováno</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="day in report.daily" :key="day.date">
                  <th scope="row">{{ fullDate.format(new Date(day.date)) }}</th>
                  <td>{{ number.format(day.received) }}</td>
                  <td>{{ number.format(day.classified) }}</td>
                </tr>
              </tbody>
            </table>
          </details>
        </template>
        <dl class="status-counts">
          <div>
            <dt>Ke schválení</dt>
            <dd>{{ number.format(report.summary.pending) }}</dd>
          </div>
          <div>
            <dt>K prověření</dt>
            <dd>{{ number.format(report.summary.review) }}</dd>
          </div>
          <div>
            <dt>Chyba</dt>
            <dd>{{ number.format(report.summary.failed) }}</dd>
          </div>
          <div>
            <dt>Neznámý výsledek</dt>
            <dd>{{ number.format(report.summary.unknown) }}</dd>
          </div>
        </dl>
      </section>
      <div class="breakdowns">
        <ReportDistribution
          title="Kategorie zpráv"
          description="Podíl z klasifikovaných zpráv v období."
          :rows="categoryRows"
          empty="V tomto období nejsou klasifikované zprávy."
        />
        <ReportDistribution
          title="Výsledky zásahů"
          description="Podíl z dokončených, neúspěšných a nepotvrzených zásahů v období."
          :rows="outcomeRows"
          empty="V tomto období nejsou zaznamenané výsledky zásahů."
        />
      </div>
      <section class="card quality">
        <h3>Kvalita klasifikace</h3>
        <p class="muted">Vychází ze zpráv, které moderátoři označili v detailu.</p>
        <p v-if="!report.quality.reviewed" class="quality-empty">
          V tomto období ještě nikdo neposoudil kategorii zprávy.
        </p>
        <dl class="quality-grid">
          <div v-for="metric in qualityRows" :key="metric.label">
            <dt>{{ metric.label }}</dt>
            <dd>
              <div class="ratio">
                <strong v-if="metric.denominator">{{
                  percent.format(metric.numerator / metric.denominator)
                }}</strong>
                <strong v-else>Bez vzorku</strong>
                <span
                  >{{ number.format(metric.numerator) }} z
                  {{ number.format(metric.denominator) }}</span
                >
              </div>
              <p class="muted">{{ metric.explanation }}</p>
            </dd>
          </div>
        </dl>
      </section>
    </template>
  </section>
</template>

<style scoped>
.report {
  gap: 16px;
}
.period select {
  padding: 7px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  color: var(--ink);
}
.period-description {
  margin-top: -8px;
}
.legend {
  margin: 14px 0;
  color: var(--muted);
}
.legend span {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}
.legend i {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 2px;
}
.received {
  background: var(--border);
}
.classified {
  background: var(--accent);
}
.trend-chart {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 5px 8px;
  margin-bottom: 14px;
}
.axis {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
.axis,
.times {
  color: var(--muted);
  font-size: 12px;
}
.plot {
  display: grid;
  align-items: end;
  height: 120px;
  border-bottom: 1px solid var(--border);
  gap: 1px;
}
.day {
  position: relative;
  height: 100%;
}
.day > div {
  position: absolute;
  bottom: 0;
  width: 100%;
  border-radius: 2px 2px 0 0;
}
.times {
  grid-column: 2;
}
.trend summary {
  width: fit-content;
  max-width: 100%;
  cursor: pointer;
  color: var(--accent);
}
.trend table {
  width: 100%;
  margin-top: 8px;
  border-collapse: collapse;
  font-size: 13px;
}
.trend th,
.trend td {
  border-bottom: 1px solid var(--border);
  padding: 5px 6px;
  text-align: left;
}
.status-counts,
.quality-grid {
  display: grid;
  gap: 12px;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  padding-top: 16px;
  margin: 16px 0 0;
  border-top: 1px solid var(--border);
}
.status-counts dt {
  color: var(--muted);
  font-size: 12px;
}
.status-counts dd {
  margin: 3px 0 0;
  font-size: 20px;
}
.classification-queue .status-counts {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 110px), 1fr));
}
.classification-queue .status-counts + p {
  margin-top: 12px;
}
.queue-hold {
  margin-top: 12px;
}
.breakdowns {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}
.quality > .muted {
  margin-top: 4px;
}
.quality-empty {
  margin-top: 12px;
}
.quality-grid {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.quality-grid dt {
  font-weight: 500;
}
.quality-grid dd {
  margin: 4px 0 0;
  font-size: 13px;
}
.ratio {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 3px 8px;
  margin-bottom: 4px;
}
.ratio strong {
  font-size: 20px;
}
.ratio span {
  color: var(--muted);
}
@media (max-width: 860px) {
  .status-counts {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .breakdowns,
  .quality-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
