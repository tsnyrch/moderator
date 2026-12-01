<script setup lang="ts">
import type { AuditEvent } from '../lib/types';
import { ref, onMounted, computed } from 'vue';
import { Download, RefreshCw, History, ArrowUpRight } from 'lucide-vue-next';
import { api, apiResponse, errorMessage, date } from '../lib/api';
import { useAuth } from '../stores/auth';
const auth = useAuth();
const items = ref<AuditEvent[]>([]),
  error = ref(''),
  loading = ref(true),
  exporting = ref(false),
  query = ref('');
const filtered = computed(() =>
  items.value.filter((i) =>
    `${i.event} ${i.actor} ${JSON.stringify(i.detail)}`
      .toLowerCase()
      .includes(query.value.toLowerCase()),
  ),
);
async function load() {
  try {
    items.value = (await api<{ items: AuditEvent[] }>('/audit')).items || [];
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}
async function exportAudit() {
  const projectId = auth.activeProject?.id;
  exporting.value = true;
  error.value = '';
  try {
    const response = await apiResponse('/audit/export');
    const blob = await response.blob();
    if (projectId !== auth.activeProject?.id) return;
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = 'talkwarden-audit.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
  } catch (e) {
    if (projectId === auth.activeProject?.id) error.value = errorMessage(e);
  } finally {
    exporting.value = false;
  }
}
onMounted(load);
</script>
<template>
  <div class="stack">
    <div class="section-heading">
      <div>
        <span class="eyebrow">DOHLEDATELNÁ ROZHODNUTÍ</span>
        <h1 style="margin-top: 8px">Audit</h1>
        <p>Návrh, schválení a skutečný výsledek jsou samostatné události.</p>
      </div>
      <div class="row">
        <button class="btn" @click="load"><RefreshCw :size="16" />Obnovit</button>
        <button class="btn primary" type="button" :disabled="exporting" @click="exportAudit">
          <Download :size="16" />{{ exporting ? 'Připravuji export…' : 'Export JSON' }}
        </button>
      </div>
    </div>
    <div v-if="error" class="notice error" role="alert">{{ error }}</div>
    <section class="card">
      <label class="field search-field"
        >Hledat v auditní historii<input
          v-model="query"
          type="search"
          placeholder="Událost, aktér nebo ID…"
      /></label>
      <div v-if="loading" class="empty" role="status">Načítám audit…</div>
      <div v-else-if="!filtered.length" class="empty">
        <History :size="28" />
        <h3>Žádné odpovídající události</h3>
        <p>Audit vzniká při příjmu obsahu a změnách v aplikaci.</p>
      </div>
      <div v-else class="data-list">
        <article v-for="event in filtered" :key="event.id" class="audit-event">
          <div class="audit-icon"><History :size="17" /></div>
          <div class="audit-body">
            <div class="row between">
              <strong>{{ event.event }}</strong><time class="muted">{{
                date(event.createdAt)
              }}</time>
            </div>
            <p class="muted">Aktér: {{ event.actor }}</p>
            <details>
              <summary>Zobrazit záznam</summary>
              <pre>{{ JSON.stringify(event.detail, null, 2) }}</pre>
            </details>
            <RouterLink v-if="event.contentId" :to="`/inbox/${event.contentId}`" class="text-link"
              >Přejít na obsah <ArrowUpRight :size="13"
            /></RouterLink>
          </div>
        </article>
      </div>
    </section>
  </div>
</template>
<style scoped>
.search-field {
  max-width: 460px;
  margin-bottom: 24px;
}
.audit-event {
  display: flex;
  gap: 16px;
  padding: 20px 0;
}
.audit-icon {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  background: var(--canvas);
  display: grid;
  place-items: center;
  color: var(--muted);
  flex-shrink: 0;
}
.audit-body {
  min-width: 0;
  flex: 1;
  font-size: 13px;
}
.audit-body strong {
  overflow-wrap: anywhere;
}
.audit-body p {
  font-size: 12px;
  margin: 6px 0;
}
.audit-body time {
  font-size: 11px;
}
.audit-body .text-link {
  display: inline-flex;
  gap: 4px;
  align-items: center;
  font-size: 12px;
  margin-top: 10px;
}
details {
  font-size: 12px;
  margin-top: 10px;
}
summary {
  cursor: pointer;
  color: var(--muted);
}
pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: var(--canvas);
  padding: 12px;
  border-radius: 5px;
  max-height: 320px;
  overflow: auto;
  font-size: 11px;
}
</style>
