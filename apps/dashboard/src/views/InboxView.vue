<script setup lang="ts">
import type { Content, Source, ContentList } from '../lib/types';
import { ref, onMounted, onBeforeUnmount } from 'vue';
import { Inbox, RefreshCw, ArrowUpRight } from 'lucide-vue-next';
import { api, errorMessage, date, categories } from '../lib/api';
import StatusBadge from '../components/StatusBadge.vue';

type ContentPage = ContentList & { nextCursor: string | null };

const items = ref<Content[]>([]),
  sources = ref<Source[]>([]),
  nextCursor = ref<string | null>(null),
  loading = ref(true),
  loadingMore = ref(false),
  error = ref(''),
  source = ref(''),
  status = ref(''),
  severity = ref('');
let requestId = 0;

async function load(cursor: string | null = null) {
  const currentRequest = ++requestId;
  loading.value = cursor === null;
  loadingMore.value = cursor !== null;
  error.value = '';
  if (cursor === null) {
    items.value = [];
    nextCursor.value = null;
  }
  try {
    const params = new URLSearchParams({ limit: '50' });
    if (source.value) params.set('source', source.value);
    if (status.value) params.set('status', status.value);
    if (severity.value) params.set('severity', severity.value);
    if (cursor) params.set('cursor', cursor);
    const page = await api<ContentPage>(`/content?${params}`);
    if (currentRequest !== requestId) return;
    items.value = cursor ? [...items.value, ...page.items] : page.items;
    sources.value = page.sources;
    nextCursor.value = page.nextCursor;
  } catch (e) {
    if (currentRequest === requestId) error.value = errorMessage(e);
  } finally {
    if (currentRequest === requestId) {
      loading.value = false;
      loadingMore.value = false;
    }
  }
}
onMounted(() => load());
onBeforeUnmount(() => {
  requestId += 1;
});
</script>
<template>
  <div class="stack">
    <div class="section-heading">
      <div>
        <span class="eyebrow">OBSAH VAŠÍ KOMUNITY</span>
        <h1 style="margin-top: 8px">Inbox</h1>
        <p>Kontext, návrh rozhodnutí a skutečný stav každé zprávy.</p>
      </div>
      <button class="btn" @click="load()"><RefreshCw :size="16" />Obnovit</button>
    </div>
    <div v-if="error" role="alert" class="notice error">{{ error }}</div>
    <section class="card inbox-card">
      <form class="filters" @submit.prevent="load()">
        <label class="field"
          >Zdroj<select v-model="source" @change="load()">
            <option value="">Všechny zdroje</option>
            <option v-for="s in sources" :key="s.id" :value="s.id">{{ s.name }}</option>
          </select></label
        ><label class="field"
          >Stav<select v-model="status" @change="load()">
            <option value="">Všechny stavy</option>
            <option value="queued">Ve frontě</option>
            <option value="observed">Pouze sledováno</option>
            <option value="pending">Ke schválení</option>
            <option value="review">K prověření</option>
            <option value="succeeded">Provedeno</option>
            <option value="rejected">Zamítnuto</option>
            <option value="cancelled">Zneplatněno</option>
            <option value="failed">Chyba</option>
            <option value="unknown">Neznámý výsledek</option>
          </select></label
        ><label class="field"
          >Závažnost od<select v-model="severity" @change="load()">
            <option value="">Všechna skóre</option>
            <option v-for="n in 10" :key="n" :value="n">{{ n }} / 10</option>
          </select></label
        ><button
          v-if="source || status || severity"
          class="btn ghost"
          type="button"
          @click="
            source = '';
            status = '';
            severity = '';
            load();
          "
        >
          Zrušit filtry
        </button>
      </form>
      <div class="list-summary">
        <span aria-live="polite">Zobrazeno {{ items.length }}</span>
        <span>Závažnost není modelová jistota</span>
      </div>
      <div v-if="loading" class="empty" role="status">Načítám zprávy…</div>
      <div v-else-if="!items.length && !error" class="empty">
        <Inbox :size="28" />
        <template v-if="source || status || severity">
          <h3>Žádná zpráva pro tento výběr</h3>
          <p>Změňte filtry a zkuste to znovu.</p>
        </template>
        <template v-else>
          <h3>Zatím tu nejsou žádné zprávy</h3>
          <RouterLink to="/sources" class="text-link">Přejít ke zdrojům</RouterLink>
        </template>
      </div>
      <div v-else-if="items.length" class="message-list">
        <RouterLink v-for="item in items" :key="item.id" :to="`/inbox/${item.id}`" class="message"
          ><span
            :class="[
              'score',
              (item.classification?.score ?? 0) >= 7
                ? 'high'
                : (item.classification?.score ?? 0) >= 4
                  ? 'medium'
                  : '',
            ]"
            >{{ item.classification?.score ?? '—' }}<small>/ 10</small></span
          >
          <div class="message-content">
            <div class="row">
              <strong>{{ item.author }}</strong><span class="source-name">{{
                item.sourceName
              }}</span>
            </div>
            <p>{{ item.text }}</p>
            <div class="row metadata">
              <span>{{
                categories[item.classification?.category ?? ''] || 'Čeká na vyhodnocení'
              }}</span><span>·</span><span>{{ date(item.createdAt) }}</span>
            </div>
          </div>
          <div class="message-status">
            <StatusBadge :status="item.status" /><ArrowUpRight :size="17" class="muted" /></div
        ></RouterLink>
      </div>
      <div v-if="nextCursor" class="load-more">
        <button class="btn" type="button" :disabled="loadingMore" @click="load(nextCursor)">
          {{ loadingMore ? 'Načítám starší zprávy…' : 'Načíst starší zprávy' }}
        </button>
      </div>
    </section>
  </div>
</template>
<style scoped>
.inbox-card {
  padding: 0;
  overflow: hidden;
}
.filters {
  display: flex;
  align-items: end;
  flex-wrap: wrap;
  gap: 16px;
  padding: 24px;
}
.filters .field {
  min-width: 160px;
  flex: 1;
  max-width: 280px;
}
.load-more {
  display: flex;
  justify-content: center;
  padding: 16px;
  border-top: var(--border);
}
.list-summary {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  background: var(--canvas);
  padding: 10px 24px;
  color: var(--muted);
  font-size: 11px;
  border-top: 1px solid var(--border);
  border-bottom: 1px solid var(--border);
}
.message {
  display: flex;
  gap: 16px;
  align-items: flex-start;
  padding: 20px 24px;
  border-bottom: 1px solid var(--border);
}
.message:last-child {
  border-bottom: 0;
}
.message:hover {
  background: var(--canvas);
}
.score {
  width: 44px;
  min-height: 48px;
  border-radius: 8px;
  display: grid;
  place-content: center;
  text-align: center;
  background: var(--surface-muted);
  font-size: 18px;
  font-weight: 500;
  flex-shrink: 0;
  line-height: 22px;
}
.score small {
  font-size: 9px;
  line-height: 14px;
  color: var(--muted);
  font-weight: 400;
}
.score.high {
  background: var(--danger-wash);
  color: var(--danger);
}
.score.medium {
  background: var(--warning-wash);
  color: var(--warning);
}
.message-content {
  min-width: 0;
  flex: 1;
}
.message-content strong {
  font-size: 13px;
}
.source-name {
  font-size: 11px;
  color: var(--muted);
}
.message-content p {
  margin: 7px 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.metadata {
  font-size: 11px;
  color: var(--muted);
  gap: 6px;
}
.message-status {
  display: flex;
  align-items: center;
  gap: 16px;
  padding-top: 2px;
}
@media (max-width: 768px) {
  .filters {
    padding: 20px;
  }
  .filters .field {
    max-width: none;
    min-width: 120px;
  }
  .message {
    padding: 16px;
    gap: 12px;
    flex-wrap: wrap;
  }
  .message-status {
    margin-left: 56px;
  }
  .message-content {
    flex-basis: calc(100% - 60px);
  }
  .message-content p {
    white-space: normal;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
  }
  .message-content > .row {
    gap: 6px;
  }
  .list-summary {
    padding: 10px 20px;
  }
  .list-summary > span:last-child {
    display: none;
  }
}
</style>
