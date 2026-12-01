<script setup lang="ts">
import type { Rule } from '../lib/types';
import { ref, onMounted } from 'vue';
import { Plus, SlidersHorizontal, Pencil, ShieldCheck } from 'lucide-vue-next';
import { api, errorMessage, categories, actionLabels } from '../lib/api';
import { useAuth } from '../stores/auth';
const auth = useAuth(),
  rules = ref<Rule[]>([]),
  error = ref(''),
  notice = ref(''),
  loading = ref(true),
  busy = ref(false),
  editing = ref<string | null>(null),
  showForm = ref(false);
const blank = () => ({
  name: '',
  categories: ['insult'],
  minScore: 6,
  enabled: true,
});
const form = ref(blank());
async function load() {
  try {
    rules.value = (await api<{ items: Rule[] }>('/rules')).items || [];
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}
function edit(rule?: Rule) {
  editing.value = rule?.id || null;
  form.value = rule
    ? {
        name: rule.name,
        categories: [...rule.categories],
        minScore: rule.minScore,
        enabled: rule.enabled,
      }
    : blank();
  showForm.value = true;
}
async function save() {
  busy.value = true;
  error.value = '';
  try {
    await api(
      editing.value ? `/rules/${editing.value}` : '/rules',
      editing.value ? 'PUT' : 'POST',
      { ...form.value, action: 'delete' },
    );
    notice.value =
      'Pravidlo bylo uloženo jako nová verze. Historická rozhodnutí zachovávají původní verzi.';
    showForm.value = false;
    await load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
onMounted(load);
</script>
<template>
  <div class="stack">
    <div class="section-heading">
      <div>
        <span class="eyebrow">SROZUMITELNÉ HRANICE DISKUSE</span>
        <h1 style="margin-top: 8px">Pravidla</h1>
        <p>Model vyhodnotí obsah. O povolené akci rozhodují tato pravidla.</p>
      </div>
      <button v-if="auth.admin" class="btn primary" @click="edit()">
        <Plus :size="16" />Nové pravidlo
      </button>
    </div>
    <div v-if="error" class="notice error" role="alert">{{ error }}</div>
    <div v-if="notice" class="notice success" role="status">{{ notice }}</div>
    <form v-if="showForm" class="card stack" @submit.prevent="save">
      <h2>{{ editing ? 'Nová verze pravidla' : 'Nové pravidlo' }}</h2>
      <div class="form-grid">
        <label class="field full"
          >Název<input
            v-model="form.name"
            required
            maxlength="100"
            placeholder="Například: Závažné urážky v chatu"
        /></label>
        <fieldset class="category-set full">
          <legend>Kategorie obsahu</legend>
          <label v-for="(label, key) in categories" :key="key" class="check"
            ><input v-model="form.categories" type="checkbox" :value="key" />{{ label }}</label
          >
        </fieldset>
        <label class="field"
          >Minimální závažnost<select v-model.number="form.minScore">
            <option v-for="n in 10" :key="n" :value="n">{{ n }} / 10</option></select
          ><small>Skóre 1–10 vyjadřuje závažnost, nikoli jistotu.</small></label
        >
        <div class="field">
          <span>Navrhovaná akce</span>
          <strong>Smazat zprávu v Telegramu</strong>
        </div>
        <label class="check full"
          ><input v-model="form.enabled" type="checkbox" />Pravidlo je aktivní</label
        >
      </div>
      <div class="row">
        <button class="btn primary" :disabled="busy || !form.categories.length">
          {{ busy ? 'Ukládám…' : 'Uložit pravidlo' }}</button><button
          class="btn ghost"
          type="button"
          @click="showForm = false"
        >
          Zrušit
        </button>
      </div>
    </form>
    <div class="notice">
      <ShieldCheck :size="18" />
      <p>
        Režim zdroje má poslední slovo. Sledování neprovádí zásahy a nejisté výsledky vyžadují
        prověření.
      </p>
    </div>
    <div v-if="loading" class="card empty" role="status">Načítám pravidla…</div>
    <div v-else-if="!rules.length" class="card empty">
      <SlidersHorizontal :size="28" />
      <h3>Pravidla zatím nejsou nastavena</h3>
      <p>Přidejte první pravidlo pro svou komunitu.</p>
    </div>
    <div v-else class="rules-grid">
      <section v-for="rule in rules" :key="rule.id" class="card rule-card">
        <div class="row between">
          <span :class="['badge', rule.enabled ? 'success' : '']">{{
            rule.enabled ? 'Aktivní' : 'Vypnuté'
          }}</span><small class="muted">Verze {{ rule.version }}</small>
        </div>
        <h2>{{ rule.name }}</h2>
        <div class="row">
          <span class="badge" v-for="c in rule.categories" :key="c">{{ categories[c] || c }}</span>
        </div>
        <div class="rule-logic">
          <span
            >Závažnost <strong>≥ {{ rule.minScore }}</strong></span
          ><span class="muted">→</span
          ><strong>{{ actionLabels[rule.action] || rule.action }}</strong>
        </div>
        <button v-if="auth.admin && rule.action === 'delete'" class="btn" @click="edit(rule)">
          <Pencil :size="15" />Upravit pravidlo</button
        ><small v-else class="muted">Úpravy jsou dostupné administrátorovi.</small>
      </section>
    </div>
  </div>
</template>
<style scoped>
.rules-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 24px;
}
.rule-card h2 {
  font-size: 16px;
  margin: 20px 0 12px;
}
.rule-logic {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: center;
  padding: 16px 0;
  margin: 16px 0;
  border-top: 1px solid var(--border);
  border-bottom: 1px solid var(--border);
  font-size: 13px;
}
.category-set {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 12px 16px;
  display: flex;
  flex-wrap: wrap;
  gap: 0 24px;
  font-size: 13px;
}
.category-set legend {
  font-weight: 500;
  padding: 0 4px;
}
@media (max-width: 1200px) {
  .rules-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 640px) {
  .rules-grid {
    grid-template-columns: 1fr;
  }
}
</style>
