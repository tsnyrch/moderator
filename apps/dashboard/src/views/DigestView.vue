<script setup lang="ts">
import type { Digest } from '../lib/types';
import { ref, onMounted } from 'vue';
import { Newspaper, RefreshCw, UserRoundSearch, ShieldCheck } from 'lucide-vue-next';
import { api, errorMessage, statusLabels } from '../lib/api';
const data = ref<Digest | null>(null),
  loading = ref(false),
  error = ref('');
async function load() {
  loading.value = true;
  error.value = '';
  try {
    data.value = await api<Digest>('/digest');
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}
onMounted(load);
const countNames: Record<string, string> = {
  total: 'Přijaté zprávy',
  pending: 'Ke schválení',
  succeeded: 'Provedené zásahy',
  review: 'K prověření',
  proposals: 'Návrhy',
  approved: 'Schválené akce',
};
function countLabel(key: string) {
  return countNames[key] || statusLabels[key] || key;
}
</script>
<template>
  <div class="stack">
    <div class="section-heading">
      <div>
        <span class="eyebrow">KONTEXT MÍSTO ŠUMU</span>
        <h1 style="margin-top: 8px">Denní souhrn</h1>
        <p>Zprávy a moderátorské akce za posledních 24 hodin.</p>
      </div>
      <button class="btn" type="button" :disabled="loading" @click="load">
        <RefreshCw :size="16" />Obnovit náhled
      </button>
    </div>
    <div v-if="error" class="notice error" role="alert">{{ error }}</div>
    <div class="notice">
      <Newspaper :size="18" />
      <p>
        Toto je náhled v aplikaci. Souhrn se nikam neposílá; transport oznámení je oddělený od
        moderované skupiny.
      </p>
    </div>
    <div v-if="loading" class="empty card" role="status">Připravuji souhrn…</div>
    <template v-if="data"
      ><section class="card stack">
        <div class="row between">
          <h2>Aktivita komunity</h2>
          <span class="badge">{{ data.date }}</span>
        </div>
        <div class="count-grid">
          <div v-for="(count, key) in data.counts" :key="key" class="count">
            <strong>{{ count }}</strong><span>{{ countLabel(String(key)) }}</span>
          </div>
        </div>
        <p v-if="data.note" class="muted">{{ data.note }}</p>
      </section>
      <section class="card stack">
        <div class="row">
          <UserRoundSearch :size="22" class="muted" />
          <h2>Autoři k prověření</h2>
        </div>
        <p class="muted">
          Opakované incidenty jsou podnětem k lidské kontrole. Nejde o automatické rozhodnutí
          zablokovat autora.
        </p>
        <div v-if="!data.recommendations?.length" class="empty">
          <ShieldCheck :size="28" />
          <h3>Nikdo nevyžaduje opakovanou kontrolu</h3>
          <p>Seznam se naplní podle doložených incidentů v komunitě.</p>
        </div>
        <div v-else class="data-list">
          <article
            v-for="(person, index) in data.recommendations"
            :key="index"
            class="recommendation"
          >
            <div class="row between">
              <div>
                <strong>{{ person.author }}</strong>
                <p class="muted">{{ person.sourceName }}</p>
              </div>
              <span class="badge warning">{{ person.count }} incidentů</span>
            </div>
            <blockquote v-for="(quote, n) in person.quotes" :key="n" class="quote">
              {{ typeof quote === 'string' ? quote : quote.text }}
            </blockquote>
            <p class="muted" style="font-size: 12px">
              Případnou blokaci posuďte ve správě zdrojové platformy. Tento pilot ji automaticky
              neprovádí.
            </p>
          </article>
        </div>
      </section></template
    >
  </div>
</template>
<style scoped>
.count-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 16px;
}
.count {
  background: var(--canvas);
  padding: 20px;
  border-radius: 8px;
  display: grid;
  gap: 4px;
}
.count strong {
  font-size: 32px;
  line-height: 40px;
  font-weight: 300;
}
.count span {
  font-size: 12px;
  color: var(--muted);
}
.recommendation {
  padding: 24px 0;
  display: grid;
  gap: 16px;
}
.recommendation:last-child {
  padding-bottom: 0;
}
.recommendation > .row p {
  font-size: 12px;
  margin-top: 4px;
}
</style>
