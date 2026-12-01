<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { ArrowUpRight, RefreshCw } from 'lucide-vue-next';
import { useRoute } from 'vue-router';
import { api, date, errorMessage } from '../lib/api';
import {
  billingSchema,
  stripeSessionUrl,
  type BillingAction,
  type BillingSummary,
} from '../lib/billing';
import { useAuth } from '../stores/auth';

const auth = useAuth();
const route = useRoute();
const summary = ref<BillingSummary | null>(null);
const loading = ref(true);
const loadError = ref('');
const actionError = ref('');
const pending = ref<BillingAction | null>(null);
let mounted = true;

const statusLabels: Record<string, string> = {
  incomplete: 'Čeká na první platbu',
  incomplete_expired: 'První platba vypršela',
  trialing: 'Zkušební období',
  active: 'Aktivní',
  past_due: 'Platba po splatnosti',
  canceled: 'Zrušeno',
  unpaid: 'Neuhrazeno',
  paused: 'Pozastaveno',
};

const riskLabels = {
  'charge.dispute.created': 'Zahájen platební spor',
  'charge.refunded': 'Zaúčtováno vrácení platby',
  'radar.early_fraud_warning.created': 'Stripe zaznamenal upozornění na možný podvod',
};

const subscription = computed(() => summary.value?.billing);
const awaitingStripe = computed(
  () =>
    route.query.stripe === 'success' &&
    route.query.project === auth.activeProject?.id &&
    subscription.value?.status !== 'active' &&
    subscription.value?.status !== 'trialing',
);
const statusLabel = computed(() => {
  const status = subscription.value?.status;
  return status ? (statusLabels[status] ?? 'Nerozpoznaný stav') : 'Bez předplatného';
});
const statusTone = computed(() => {
  const status = subscription.value?.status;
  if (status === 'active' || status === 'trialing') return 'success';
  if (status === 'past_due' || status === 'unpaid') return 'danger';
  return status ? 'warning' : '';
});

const planPrice = computed(() => {
  const plan = summary.value?.plan;
  if (!plan || plan.amount === null) return null;
  const currency = plan.currency.toUpperCase();
  const formatter = new Intl.NumberFormat('cs-CZ', { style: 'currency', currency });
  // Stripe still represents ISK and UGX charges on a two-decimal scale.
  const exponent = ['ISK', 'UGX'].includes(currency)
    ? 2
    : (formatter.resolvedOptions().maximumFractionDigits ?? 2);
  return formatter.format(plan.amount / 10 ** exponent);
});

const planInterval = computed(() => {
  const plan = summary.value?.plan;
  if (!plan) return null;
  return new Intl.NumberFormat('cs-CZ', {
    style: 'unit',
    unit: plan.interval,
    unitDisplay: 'long',
  }).format(plan.intervalCount);
});

function isCurrent(projectId: string | undefined) {
  return mounted && auth.activeProject?.id === projectId;
}

async function load() {
  const projectId = auth.activeProject?.id;
  loading.value = true;
  loadError.value = '';
  actionError.value = '';
  try {
    const parsed = billingSchema.safeParse(await api('/billing'));
    if (!isCurrent(projectId)) return;
    if (!parsed.success) throw new Error('Server vrátil neplatné údaje o předplatném.');
    summary.value = parsed.data;
  } catch (cause) {
    if (!isCurrent(projectId)) return;
    summary.value = null;
    loadError.value = errorMessage(cause);
  } finally {
    if (isCurrent(projectId)) loading.value = false;
  }
}

async function openStripe(action: BillingAction) {
  const current = summary.value;
  if (!current?.configured || !current.canManage || pending.value || loading.value) return;
  if (action === 'checkout' ? !current.canStartCheckout : !current.canOpenPortal) return;

  const projectId = auth.activeProject?.id;
  pending.value = action;
  actionError.value = '';
  let redirecting = false;
  try {
    const result = await api(`/billing/${action}`, 'POST');
    if (!isCurrent(projectId)) return;
    const url = stripeSessionUrl(result, action);
    if (!url) throw new Error('Stripe vrátil neplatnou adresu.');
    window.location.assign(url);
    redirecting = true;
  } catch (cause) {
    if (isCurrent(projectId)) actionError.value = errorMessage(cause);
  } finally {
    if (!redirecting && isCurrent(projectId)) pending.value = null;
  }
}

onMounted(load);
onBeforeUnmount(() => {
  mounted = false;
});
</script>

<template>
  <div class="stack">
    <div class="section-heading">
      <h1>Předplatné</h1>
      <button class="btn" type="button" :disabled="loading || pending !== null" @click="load">
        <RefreshCw :size="16" aria-hidden="true" />Obnovit stav
      </button>
    </div>
    <p v-if="loading" class="card empty" role="status">Načítám předplatné projektu…</p>
    <p v-else-if="loadError" class="notice error" role="alert">{{ loadError }}</p>
    <template v-else-if="summary">
      <p v-if="actionError" class="notice error" role="alert">{{ actionError }}</p>
      <section v-if="!summary.configured" class="card billing-card">
        <h2>Platby nejsou nastavené</h2>
        <p class="muted">Tato instalace zatím nemá připojené Stripe předplatné.</p>
      </section>
      <section v-else class="card billing-card">
        <div class="row between">
          <h2>Předplatné projektu</h2>
          <span v-if="summary.mode === 'test'" class="badge warning"
            >Testovací prostředí Stripe</span
          >
        </div>
        <p v-if="awaitingStripe" class="notice warning" role="status">
          Po potvrzení od Stripe se stav předplatného aktualizuje. Obnovte stav za chvíli.
        </p>
        <dl class="billing-details">
          <div>
            <dt>Stav předplatného</dt>
            <dd>
              <span :class="['badge', statusTone]">{{ statusLabel }}</span>
            </dd>
          </div>
          <div v-if="subscription?.currentPeriodEnd">
            <dt>
              {{
                subscription.cancelAtPeriodEnd ? 'Plánované ukončení' : 'Konec aktuálního období'
              }}
            </dt>
            <dd>
              <time :datetime="subscription.currentPeriodEnd">{{
                date(subscription.currentPeriodEnd)
              }}</time>
            </dd>
          </div>
          <div v-if="subscription?.lastInvoiceStatus">
            <dt>Poslední zaznamenaná platba</dt>
            <dd>
              {{ subscription.lastInvoiceStatus === 'paid' ? 'Uhrazeno' : 'Platba selhala' }}
              <time
                v-if="subscription.lastInvoiceAt"
                :datetime="subscription.lastInvoiceAt"
                class="muted"
              >
                · {{ date(subscription.lastInvoiceAt) }}
              </time>
            </dd>
          </div>
        </dl>
        <p v-if="subscription?.lastRiskEvent" class="notice warning">
          {{ riskLabels[subscription.lastRiskEvent] }}
          <time v-if="subscription.lastRiskAt" :datetime="subscription.lastRiskAt">
            · {{ date(subscription.lastRiskAt) }}
          </time>
        </p>
        <dl v-if="planPrice && planInterval" class="billing-details">
          <div>
            <dt>Cena předplatného</dt>
            <dd>{{ planPrice }}</dd>
          </div>
          <div>
            <dt>Platební období</dt>
            <dd>{{ planInterval }}</dd>
          </div>
        </dl>
        <p v-else class="muted">Aktuální cenu se nepodařilo načíst ze Stripe.</p>
        <div
          v-if="summary.canManage && (summary.canStartCheckout || summary.canOpenPortal)"
          class="row"
        >
          <button
            v-if="summary.canStartCheckout"
            class="btn primary"
            type="button"
            :disabled="pending !== null"
            @click="openStripe('checkout')"
          >
            {{ pending === 'checkout' ? 'Otevírám Stripe…' : 'Přejít k objednávce' }}
            <ArrowUpRight :size="15" aria-hidden="true" />
          </button>
          <button
            v-if="summary.canOpenPortal"
            class="btn"
            type="button"
            :disabled="pending !== null"
            @click="openStripe('portal')"
          >
            {{ pending === 'portal' ? 'Otevírám Stripe…' : 'Spravovat ve Stripe' }}
            <ArrowUpRight :size="15" aria-hidden="true" />
          </button>
        </div>
        <p v-if="!summary.canManage" class="muted">Předplatné spravuje administrátor projektu.</p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.billing-card {
  display: grid;
  gap: 14px;
}
.billing-details {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(180px, 100%), 1fr));
  gap: 12px;
  margin: 0;
}
.billing-details dt {
  color: var(--muted);
  font-size: 13px;
}
.billing-details dd {
  margin: 4px 0 0;
  font-weight: 500;
}
</style>
