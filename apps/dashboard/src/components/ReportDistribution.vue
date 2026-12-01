<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{
  title: string;
  description: string;
  rows: { label: string; count: number }[];
  empty: string;
}>();
const total = computed(() => props.rows.reduce((sum, row) => sum + row.count, 0));
const number = new Intl.NumberFormat('cs-CZ');
const percent = new Intl.NumberFormat('cs-CZ', { style: 'percent', maximumFractionDigits: 1 });
</script>

<template>
  <section class="card distribution">
    <h3>{{ title }}</h3>
    <p class="muted">{{ description }}</p>
    <p v-if="!total" class="empty">{{ empty }}</p>
    <ul v-else>
      <li v-for="row in rows" :key="row.label">
        <div class="row between">
          <span>{{ row.label }}</span>
          <span class="count"
            >{{ number.format(row.count) }} · {{ percent.format(row.count / total) }}</span
          >
        </div>
        <div class="track" aria-hidden="true">
          <span :style="{ width: `${(row.count / total) * 100}%` }" />
        </div>
      </li>
    </ul>
    <p v-if="total" class="total muted">Celkem {{ number.format(total) }}</p>
  </section>
</template>

<style scoped>
.distribution > .muted {
  margin-top: 4px;
  font-size: 13px;
}
.distribution ul {
  list-style: none;
  display: grid;
  gap: 13px;
  padding: 0;
  margin: 18px 0 12px;
}
.count {
  font-variant-numeric: tabular-nums;
}
.track {
  height: 6px;
  margin-top: 4px;
  background: var(--surface-muted);
  border-radius: 4px;
  overflow: hidden;
}
.track span {
  height: 100%;
  display: block;
  background: var(--accent);
  border-radius: 4px;
}
.distribution .total {
  margin-top: 14px;
}
</style>
