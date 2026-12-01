<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { ArrowUpRight, CheckCheck, Clock, Eye, Inbox, Plug, RefreshCw } from 'lucide-vue-next';
import { api, date, errorMessage, modeLabels } from '../lib/api';
import type { Dashboard } from '../lib/types';
import StatusBadge from '../components/StatusBadge.vue';
import ProjectReport from '../components/ProjectReport.vue';

const metrics = [
  { key: 'total', label: 'Přijatý obsah', icon: Inbox },
  { key: 'pending', label: 'Ke schválení', icon: Clock },
  { key: 'succeeded', label: 'Provedené zásahy', icon: CheckCheck },
  { key: 'review', label: 'K prověření', icon: Eye },
];
const data = ref<Dashboard | null>(null);
const loading = ref(true);
const error = ref('');
const refreshKey = ref(0);
const number = new Intl.NumberFormat('cs-CZ');
let latestRequest = 0;

async function load() {
  const request = ++latestRequest;
  loading.value = true;
  error.value = '';
  try {
    const result = await api<Dashboard>('/dashboard');
    if (request === latestRequest) data.value = result;
  } catch (cause) {
    if (request === latestRequest) error.value = errorMessage(cause);
  } finally {
    if (request === latestRequest) loading.value = false;
  }
}

function refresh() {
  refreshKey.value += 1;
  void load();
}

onMounted(load);
onBeforeUnmount(() => {
  latestRequest += 1;
});
</script>

<template>
  <div class="stack">
    <div class="section-heading">
      <h1>Přehled moderace</h1>
      <div class="row">
        <button class="btn" aria-label="Obnovit přehled" @click="refresh">
          <RefreshCw :size="16" />Obnovit
        </button>
        <RouterLink class="btn" to="/sources"><Plug :size="16" />Zdroje</RouterLink>
      </div>
    </div>
    <div v-if="error" class="notice error" role="alert">{{ error }}</div>
    <div v-else-if="loading" class="card empty" role="status">Načítám přehled moderace…</div>
    <section v-else-if="data" class="stack overview" aria-labelledby="overview-heading">
      <h2 id="overview-heading">Souhrn za celou dobu</h2>
      <div class="metric-grid">
        <div v-for="metric in metrics" :key="metric.key" class="metric card">
          <div class="row between">
            <span>{{ metric.label }}</span>
            <component :is="metric.icon" :size="18" class="muted" aria-hidden="true" />
          </div>
          <p class="metric-value">
            {{
              typeof data.metrics[metric.key] === 'number'
                ? number.format(data.metrics[metric.key])
                : '—'
            }}
          </p>
        </div>
      </div>
    </section>
    <ProjectReport :refresh-key="refreshKey" />
    <div v-if="data && !error" class="overview-grid">
      <section class="card recent">
        <div class="section-heading">
          <h2>Poslední aktivita</h2>
          <RouterLink to="/inbox" class="text-link"
            >Otevřít inbox <ArrowUpRight :size="14"
          /></RouterLink>
        </div>
        <p v-if="!data.recent.length" class="empty">Projekt zatím nepřijal žádné zprávy.</p>
        <div v-else class="data-list">
          <RouterLink
            v-for="item in data.recent.slice(0, 6)"
            :key="item.id"
            :to="`/inbox/${item.id}`"
            class="activity-row"
          >
            <div class="row between">
              <strong>{{ item.author }}</strong><StatusBadge :status="item.status" />
            </div>
            <p>{{ item.text }}</p>
            <small>{{ item.sourceName || item.platform }} · {{ date(item.createdAt) }}</small>
          </RouterLink>
        </div>
      </section>
      <section class="card">
        <div class="section-heading">
          <h2>Připojené zdroje</h2>
          <RouterLink to="/sources" class="text-link"
            >Zobrazit zdroje <ArrowUpRight :size="14"
          /></RouterLink>
        </div>
        <p v-if="!data.sources.length" class="empty">Projekt zatím nemá připojený zdroj.</p>
        <div v-else class="data-list">
          <div v-for="source in data.sources" :key="source.id" class="source-summary">
            <div class="row between">
              <strong>{{ source.name }}</strong>
              <span class="muted">{{
                source.enabled ? modeLabels[source.mode] : 'Pozastaveno'
              }}</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.overview {
  gap: 12px;
}
.metric-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
}
.metric {
  padding: 20px;
}
.metric > .row {
  font-size: 13px;
}
.metric-value {
  font-size: 32px;
  line-height: 1.2;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
  margin: 12px 0 0;
  overflow-wrap: anywhere;
}
.overview-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
  gap: 16px;
}
.overview-grid .text-link {
  font-size: 12px;
  display: flex;
  gap: 4px;
  align-items: center;
}
.activity-row {
  display: block;
  padding: 12px 0;
  min-width: 0;
}
.activity-row:hover strong {
  color: var(--accent);
}
.activity-row p {
  font-size: 13px;
  color: var(--muted);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  margin: 4px 0;
}
.activity-row small {
  color: var(--muted);
}
.source-summary {
  padding: 12px 0;
}
@media (max-width: 1024px) {
  .metric-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .overview-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 480px) {
  .metric-grid {
    gap: 12px;
  }
  .metric {
    padding: 16px;
  }
  .metric-value {
    font-size: 26px;
  }
}
</style>
