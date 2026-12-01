<script setup lang="ts">
import type { ContentDetail, Action } from '../lib/types';
import { ref, onMounted, onBeforeUnmount, watch, computed, nextTick } from 'vue';
import { useRoute } from 'vue-router';
import { ArrowLeft, Check, X, RefreshCw, ShieldCheck, AlertTriangle } from 'lucide-vue-next';
import { api, errorMessage, date, categories, actionLabels } from '../lib/api';
import StatusBadge from '../components/StatusBadge.vue';
import ClassificationFeedback from '../components/ClassificationFeedback.vue';
import ContentRecovery from '../components/ContentRecovery.vue';
import { useAuth } from '../stores/auth';
const route = useRoute(),
  auth = useAuth(),
  data = ref<ContentDetail | null>(null),
  error = ref(''),
  busy = ref(false),
  confirmDelete = ref(false),
  notice = ref('');
const noticeElement = ref<HTMLElement | null>(null);
const item = computed(() => {
    const loaded = data.value?.item;
    return loaded?.id === route.params.id ? loaded : undefined;
  }),
  pending = computed(() => data.value?.actions?.find((a: Action) => a.status === 'pending'));
const detailRefresh = ref(0);
let latestRequest = 0;
const unconfirmed = computed(() =>
  data.value?.actions?.some((action) => action.status === 'unknown'),
);
const showClassificationRecovery = computed(
  () => !item.value?.classification && item.value?.status === 'failed',
);
const showDeletionVerification = computed(() =>
  data.value?.actions?.some((action) => action.action === 'delete' && action.status === 'unknown'),
);

function cancellationMessage(action: Action) {
  if (action.status !== 'cancelled' || !action.result || typeof action.result !== 'object')
    return '';
  if (!('code' in action.result)) return '';
  switch (action.result.code) {
    case 'SOURCE_POLICY_RESTRICTED':
    case 'STALE_INTAKE_POLICY':
      return 'Změna režimu nebo oprávnění zdroje zneplatnila zásah.';
    case 'MISSING_INTAKE_POLICY':
      return 'U zprávy chybí doložený režim při přijetí. Zásah byl zrušen.';
    case 'STALE_AUTHORIZATION':
      return 'Při poslední kontrole už zásah nesplňoval podmínky. Příkaz nebyl odeslán.';
    default:
      return '';
  }
}

async function load() {
  const contentId = route.params.id;
  if (typeof contentId !== 'string') return;
  const request = ++latestRequest;
  error.value = '';
  try {
    const result = await api<ContentDetail>(`/content/${contentId}`);
    if (request === latestRequest && route.params.id === contentId) data.value = result;
  } catch (e) {
    if (request === latestRequest && route.params.id === contentId) error.value = errorMessage(e);
  }
}
function refresh() {
  detailRefresh.value += 1;
  void load();
}
async function recoveryUpdated(result: 'classification-queued' | 'verification-saved') {
  notice.value =
    result === 'classification-queued'
      ? 'Klasifikace byla zařazena do fronty.'
      : 'Ruční kontrola byla zaznamenána.';
  if (result === 'classification-queued') {
    await nextTick();
    noticeElement.value?.focus();
  }
  await load();
}
async function review(decision: string) {
  busy.value = true;
  error.value = '';
  try {
    await api(`/content/${route.params.id}/review`, 'POST', { decision });
    notice.value =
      decision === 'approve'
        ? 'Návrh schválen. Skutečný výsledek zásahu se objeví po zpracování workerem.'
        : 'Návrh byl zamítnut.';
    confirmDelete.value = false;
    await load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
onMounted(load);
onBeforeUnmount(() => {
  latestRequest += 1;
});
watch(
  () => route.params.id,
  () => {
    confirmDelete.value = false;
    notice.value = '';
    void load();
  },
);
</script>
<template>
  <div class="stack">
    <div class="row between">
      <RouterLink to="/inbox" class="btn ghost"><ArrowLeft :size="16" />Zpět do inboxu</RouterLink
      ><button class="btn" @click="refresh"><RefreshCw :size="16" />Obnovit stav</button>
    </div>
    <div v-if="error" class="notice error" role="alert">{{ error }}</div>
    <div v-if="notice" ref="noticeElement" class="notice success" role="status" tabindex="-1">
      {{ notice }}
    </div>
    <div v-if="!item && !error" class="empty" role="status">Načítám detail…</div>
    <template v-if="item"
      ><div class="section-heading">
        <div>
          <span class="eyebrow">{{ item.sourceName || item.platform }}</span>
          <h1 style="margin-top: 8px">Detail zprávy</h1>
        </div>
        <StatusBadge :status="item.status" />
      </div>
      <div class="detail-grid">
        <div class="stack">
          <section class="card stack">
            <div class="row between">
              <h2>Původní obsah</h2>
              <StatusBadge :status="unconfirmed ? 'unknown' : item.platformState || 'visible'" />
            </div>
            <div>
              <strong>{{ item.author }}</strong>
              <p class="muted">{{ date(item.createdAt) }} · revize {{ item.revision }}</p>
            </div>
            <blockquote class="quote">{{ item.text }}</blockquote>
            <div v-if="item.context">
              <h3>Kontext</h3>
              <p class="quote" style="margin-top: 10px">{{ item.context }}</p>
            </div>
            <div class="mono muted">
              Externí ID: {{ item.externalId }}<br />Interní ID: {{ item.id }}
            </div>
          </section>
          <section class="card stack">
            <h2>Historie rozhodnutí a akcí</h2>
            <p v-if="!data?.audit?.length" class="muted">Zatím nejsou auditní události.</p>
            <div v-else class="timeline">
              <div v-for="event in data?.audit || []" :key="event.id" class="timeline-item">
                <div class="timeline-dot"></div>
                <div>
                  <div class="row between">
                    <strong>{{ event.event }}</strong><small class="muted">{{
                      date(event.createdAt)
                    }}</small>
                  </div>
                  <p class="muted">{{ event.actor }}</p>
                  <details v-if="event.detail">
                    <summary>Podrobnosti události</summary>
                    <pre>{{ JSON.stringify(event.detail, null, 2) }}</pre>
                  </details>
                </div>
              </div>
            </div>
          </section>
        </div>
        <div class="stack align-start">
          <section class="card stack">
            <div class="row between">
              <h2>Vyhodnocení</h2>
              <ShieldCheck :size="20" class="muted" />
            </div>
            <template v-if="item.classification"
              ><div class="assessment">
                <span :class="['big-score', item.classification.score >= 7 ? 'danger' : '']"
                  >{{ item.classification.score }}<small> / 10</small></span
                >
                <div>
                  <strong>{{
                    categories[item.classification.category] || item.classification.category
                  }}</strong>
                  <p class="muted">Závažnost obsahu</p>
                </div>
              </div>
              <p>{{ item.classification.rationale }}</p>
              <dl>
                <div>
                  <dt>Model / evaluátor</dt>
                  <dd>{{ item.classification.model || 'Neuvedeno' }}</dd>
                </div>
                <div>
                  <dt>Jistota klasifikátoru</dt>
                  <dd>{{ Math.round((item.classification.confidence ?? 0) * 100) }} %</dd>
                </div>
                <div>
                  <dt>Verze promptu</dt>
                  <dd>{{ item.classification.promptVersion || '—' }}</dd>
                </div>
              </dl>
              <p class="muted" style="font-size: 12px">
                Jistota popisuje odhad modelu. Závažnost vyjadřuje vyhodnocený dopad zprávy.
              </p></template
            >
            <p v-else-if="item.status === 'failed'" class="muted">
              Zprávu se nepodařilo vyhodnotit.
            </p>
            <p v-else class="muted">Zpráva zatím nemá vyhodnocení.</p>
            <div v-if="item.decision" class="decision">
              <strong>Návrh: {{ actionLabels[item.decision.action ?? ''] || 'Bez zásahu' }}</strong>
              <p>{{ item.decision.reason }}</p>
              <small v-if="item.decision.ruleId"
                >Pravidlo {{ item.decision.ruleId }} · verze {{ item.decision.ruleVersion }}</small
              >
            </div>
          </section>
          <ContentRecovery
            v-if="
              item.kind === 'live' &&
              item.platform === 'telegram' &&
              (showClassificationRecovery || showDeletionVerification)
            "
            :key="`${item.id}:${detailRefresh}`"
            :content-id="item.id"
            :show-classification-failure="showClassificationRecovery"
            :show-verification="!!showDeletionVerification"
            :can-moderate="auth.canModerate"
            @updated="recoveryUpdated"
          />
          <ClassificationFeedback
            v-if="item.kind === 'live' && item.classification"
            :key="`${item.id}:${detailRefresh}`"
            :content-id="item.id"
            :can-moderate="auth.canModerate"
          />
          <section v-if="data?.actions?.length" class="card stack">
            <h2>Požadované akce</h2>
            <div v-for="action in data?.actions || []" :key="action.id" class="action-entry">
              <div class="row between">
                <strong>{{ actionLabels[action.action] || action.action }}</strong><StatusBadge
                  :status="action.status"
                />
              </div>
              <p class="muted">
                Pravidlo v{{ action.ruleVersion }} · obsah revize {{ action.contentRevision }}
              </p>
              <p v-if="action.approvedBy" class="muted">Schválil: {{ action.approvedBy }}</p>
              <p v-if="action.status === 'unknown'" class="notice warning">
                Výsledek se nepodařilo potvrdit.
                <span v-if="item.kind === 'live'">Ověřte stav zprávy přímo v Telegramu.</span>
                TalkWarden příkaz znovu neodešle.
              </p>
              <p v-if="cancellationMessage(action)" class="muted">
                {{ cancellationMessage(action) }}
              </p>
              <details v-if="action.result">
                <summary>Výsledek adaptéru</summary>
                <pre>{{ JSON.stringify(action.result, null, 2) }}</pre>
              </details>
            </div>
            <template v-if="pending && auth.canModerate"
              ><div
                v-if="pending.action === 'delete' || pending.action === 'ban'"
                class="notice warning"
              >
                <AlertTriangle :size="18" />
                <div>
                  Akce {{ actionLabels[pending.action]?.toLowerCase() }} je nevratná. Zkontrolujte
                  původní obsah a cílový zdroj.
                </div>
              </div>
              <label v-if="pending.action === 'delete' || pending.action === 'ban'" class="check"
                ><input type="checkbox" v-model="confirmDelete" />Rozumím nevratnosti této
                akce</label
              ><button
                class="btn primary"
                :disabled="busy || (['delete', 'ban'].includes(pending.action) && !confirmDelete)"
                @click="review('approve')"
              >
                <Check :size="16" />Schválit: {{ actionLabels[pending.action] }}</button
              ><button class="btn" :disabled="busy" @click="review('reject')">
                <X :size="16" />Zamítnout návrh
              </button></template
            >
            <p v-else-if="pending" class="muted">
              Schválení vyžaduje roli moderátora nebo administrátora.
            </p>
            <p
              v-if="item.platform === 'telegram' && item.platformState === 'deleted'"
              class="muted"
            >
              Telegram neumí obnovit smazanou zprávu.
            </p>
          </section>
        </div>
      </div></template
    >
  </div>
</template>
<style scoped>
.detail-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(300px, 1fr);
  gap: 24px;
}
.align-start {
  align-content: start;
}
.assessment {
  display: flex;
  align-items: center;
  gap: 16px;
}
.big-score {
  font-size: 40px;
  font-weight: 300;
}
.big-score small {
  font-size: 16px;
  color: var(--muted);
}
.big-score.danger {
  color: var(--danger);
}
dl {
  margin: 0;
  display: grid;
  gap: 12px;
}
dl > div {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
}
dt {
  color: var(--muted);
}
dd {
  margin: 0;
  text-align: right;
  overflow-wrap: anywhere;
  max-width: 60%;
}
.decision {
  padding: 16px;
  background: var(--canvas);
  border-radius: 8px;
  font-size: 13px;
}
.decision p {
  margin: 6px 0;
}
.decision small {
  color: var(--muted);
}
.timeline {
  display: grid;
  gap: 24px;
}
.timeline-item {
  display: flex;
  gap: 12px;
  font-size: 12px;
}
.timeline-item > div:last-child {
  flex: 1;
  min-width: 0;
}
.timeline-dot {
  height: 8px;
  width: 8px;
  border: 2px solid var(--accent);
  border-radius: 50%;
  margin-top: 6px;
  flex-shrink: 0;
}
.timeline-item strong {
  overflow-wrap: anywhere;
}
details {
  margin-top: 10px;
  font-size: 12px;
}
summary {
  cursor: pointer;
  color: var(--muted);
}
pre {
  font-size: 11px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: var(--canvas);
  padding: 12px;
  border-radius: 5px;
  max-height: 360px;
  overflow: auto;
}
.action-entry {
  font-size: 13px;
}
.action-entry > p {
  margin-top: 8px;
}
@media (max-width: 1100px) {
  .detail-grid {
    grid-template-columns: 1fr;
  }
  .detail-grid > .stack:last-child {
    grid-row: 1;
  }
}
</style>
