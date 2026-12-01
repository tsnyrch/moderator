<script setup lang="ts">
import { categories } from '../lib/api';
import {
  benchmarkCohortLabels,
  type BenchmarkCohortMetrics,
  type BenchmarkRate,
} from '../lib/benchmark';

defineProps<{ cohorts: BenchmarkCohortMetrics[] }>();

const number = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat('cs-CZ', { style: 'percent', maximumFractionDigits: 1 });

function rateValue(rate: BenchmarkRate) {
  return rate.value === null ? 'Bez vzorku' : percent.format(rate.value);
}

function interval(rate: BenchmarkRate) {
  if (rate.lower95 === null || rate.upper95 === null) return '—';
  return `${percent.format(rate.lower95)} až ${percent.format(rate.upper95)}`;
}

function elapsed(ms: number | null) {
  return ms === null ? '—' : `${number.format(ms / 1000)} s`;
}
</script>

<template>
  <div class="stack">
    <section v-for="group in cohorts" :key="group.cohort" class="card metrics">
      <h3>{{ benchmarkCohortLabels[group.cohort] }}</h3>
      <dl class="cohort-counts">
        <div>
          <dt>Celkem</dt>
          <dd>{{ number.format(group.n) }}</dd>
        </div>
        <div>
          <dt>Uzavřeno</dt>
          <dd>{{ number.format(group.settled) }}</dd>
        </div>
        <div>
          <dt>Čeká na posouzení</dt>
          <dd>{{ number.format(group.pending) }}</dd>
        </div>
        <div>
          <dt>Čeká na druhé posouzení</dt>
          <dd>{{ number.format(group.needsSecondReview) }}</dd>
        </div>
        <div>
          <dt>Bez klasifikace</dt>
          <dd>{{ number.format(group.unclassified) }}</dd>
        </div>
        <div>
          <dt>Vyloučeno z metrik zásahu</dt>
          <dd>{{ number.format(group.excluded) }}</dd>
        </div>
        <div>
          <dt>Rozdílná posouzení</dt>
          <dd>{{ number.format(group.disagreed) }}</dd>
        </div>
        <div>
          <dt>Nejednoznačné posouzení</dt>
          <dd>{{ number.format(group.ambiguous) }}</dd>
        </div>
      </dl>
      <p v-if="!group.n" class="muted">V této části benchmarku zatím nejsou žádné zprávy.</p>
      <template v-else>
        <div
          class="table-wrap"
          tabindex="0"
          role="region"
          :aria-label="`Metriky: ${benchmarkCohortLabels[group.cohort]}`"
        >
          <table>
            <caption>
              Metriky kvality
            </caption>
            <thead>
              <tr>
                <th scope="col">Metrika</th>
                <th scope="col">Hodnota</th>
                <th scope="col">Poměr</th>
                <th scope="col">95% interval</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in [
                  { label: 'Shoda kategorií', rate: group.agreement },
                  { label: 'Přesnost návrhů smazání', rate: group.precision },
                  { label: 'Záchyt zpráv ke smazání', rate: group.recall },
                  {
                    label: 'Falešné návrhy mezi zprávami k ponechání',
                    rate: group.falsePositiveRate,
                  },
                ]"
                :key="row.label"
              >
                <th scope="row">{{ row.label }}</th>
                <td>{{ rateValue(row.rate) }}</td>
                <td>{{ row.rate.numerator }} / {{ row.rate.denominator }}</td>
                <td>{{ interval(row.rate) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <details class="details">
          <summary>Výsledky podle kategorií</summary>
          <div
            class="table-wrap"
            tabindex="0"
            role="region"
            :aria-label="`Kategorie: ${benchmarkCohortLabels[group.cohort]}`"
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">Kategorie podle člověka</th>
                  <th scope="col">Záchyt</th>
                  <th scope="col">Správně / celkem</th>
                  <th scope="col">95% interval</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in group.categories" :key="row.category">
                  <th scope="row">{{ categories[row.category] }}</th>
                  <td>{{ rateValue(row.recall) }}</td>
                  <td>{{ row.matched }} / {{ row.n }}</td>
                  <td>{{ interval(row.recall) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </details>
        <div
          class="table-wrap"
          tabindex="0"
          role="region"
          :aria-label="`Časy: ${benchmarkCohortLabels[group.cohort]}`"
        >
          <table>
            <caption>
              Časy zpracování
            </caption>
            <thead>
              <tr>
                <th scope="col">Úsek</th>
                <th scope="col">Vzorek</th>
                <th scope="col">p50</th>
                <th scope="col">p95</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in [
                  { label: 'Čekání ve frontě', value: group.timing.queue },
                  { label: 'Celkové vyhodnocení', value: group.timing.processing },
                  { label: 'Poslední pokus o klasifikaci', value: group.timing.attempt },
                ]"
                :key="row.label"
              >
                <th scope="row">{{ row.label }}</th>
                <td>{{ number.format(row.value.n) }}</td>
                <td>{{ elapsed(row.value.p50Ms) }}</td>
                <td>{{ elapsed(row.value.p95Ms) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </section>
  </div>
</template>

<style scoped>
.metrics {
  display: grid;
  gap: 16px;
}
.cohort-counts {
  display: grid;
  gap: 12px;
  grid-template-columns: repeat(auto-fit, minmax(min(140px, 100%), 1fr));
  margin: 0;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--border);
}
.cohort-counts dt,
.table-wrap td {
  color: var(--muted);
}
.cohort-counts dd {
  margin: 2px 0 0;
  font-size: 20px;
}
.table-wrap {
  overflow-x: auto;
}
.table-wrap:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}
.table-wrap table {
  width: 100%;
  min-width: 360px;
  border-collapse: collapse;
}
.table-wrap caption {
  text-align: left;
  font-size: 14px;
  font-weight: 500;
  padding: 0 0 4px;
}
.table-wrap th,
.table-wrap td {
  text-align: left;
  font-weight: 400;
  padding: 5px 8px;
  border-bottom: 1px solid var(--border);
}
.table-wrap th:first-child {
  padding-left: 0;
}
.table-wrap td {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.details summary {
  cursor: pointer;
  color: var(--accent);
}
.details .table-wrap {
  margin-top: 8px;
}
</style>
