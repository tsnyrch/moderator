<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import { actionLabels, categories, date } from '../lib/api';
import {
  benchmarkCohortLabels,
  benchmarkReviewLabels,
  benchmarkVerdictLabels,
  type BenchmarkCategory,
  type BenchmarkItem,
  type BenchmarkLabel,
  type BenchmarkVerdict,
} from '../lib/benchmark';

const props = defineProps<{ item: BenchmarkItem; saving: boolean; error: string }>();
const emit = defineEmits<{ submitLabel: [label: BenchmarkLabel] }>();
const category = ref<BenchmarkCategory | ''>('');
const verdict = ref<BenchmarkVerdict | ''>('');
const needsSecondReview = ref(false);
const savedHeading = ref<HTMLElement | null>(null);

watch(
  () => props.item.ownLabel,
  async (label, previous) => {
    if (!label || previous) return;
    await nextTick();
    savedHeading.value?.focus();
  },
);

function submit() {
  if (
    !props.item.canLabel ||
    props.item.ownLabel ||
    !category.value ||
    !verdict.value ||
    props.saving
  )
    return;
  emit('submitLabel', {
    category: category.value,
    verdict: verdict.value,
    needsSecondReview: needsSecondReview.value,
  });
}
</script>

<template>
  <section class="card case-card" aria-labelledby="benchmark-case-heading">
    <div class="row between">
      <h3 id="benchmark-case-heading">Zpráva k posouzení</h3>
      <span class="badge">{{ benchmarkCohortLabels[item.cohort] }}</span>
    </div>
    <p class="muted">{{ date(item.receivedAt) }} · revize {{ item.revision }}</p>
    <blockquote class="quote">{{ item.text }}</blockquote>
    <div v-if="item.context">
      <h4>Kontext</h4>
      <p class="quote">{{ item.context }}</p>
    </div>
    <div v-if="error" role="alert" class="notice error">{{ error }}</div>

    <form v-if="item.canLabel && !item.ownLabel" class="label-form" @submit.prevent="submit">
      <div class="label-fields">
        <label class="field">
          Kategorie zprávy
          <select v-model="category" required :disabled="saving">
            <option value="" disabled>Vyberte kategorii</option>
            <option v-for="(label, key) in categories" :key="key" :value="key">{{ label }}</option>
          </select>
        </label>
        <label class="field">
          Moderátorský verdikt
          <select v-model="verdict" required :disabled="saving">
            <option value="" disabled>Vyberte verdikt</option>
            <option v-for="(label, key) in benchmarkVerdictLabels" :key="key" :value="key">
              {{ label }}
            </option>
          </select>
        </label>
      </div>
      <label class="check">
        <input v-model="needsSecondReview" type="checkbox" :disabled="saving" />
        Požádat o druhé nezávislé posouzení
      </label>
      <p class="muted">Posouzení je závazné pro benchmark. Zprávu v Telegramu nijak nezmění.</p>
      <button class="btn primary" type="submit" :disabled="saving || !category || !verdict">
        {{ saving ? 'Ukládám posouzení…' : 'Uložit posouzení' }}
      </button>
    </form>
    <template v-else-if="item.ownLabel">
      <div class="label-summary">
        <h4 ref="savedHeading" tabindex="-1">Vaše posouzení</h4>
        <p>
          {{ categories[item.ownLabel.category] }} ·
          {{ benchmarkVerdictLabels[item.ownLabel.verdict] }}
        </p>
        <p v-if="item.ownLabel.needsSecondReview" class="muted">
          Požádali jste o druhé nezávislé posouzení.
        </p>
      </div>
      <p v-if="!item.reveal" class="notice warning" role="status">
        {{ benchmarkReviewLabels[item.reviewStatus] }}. Výsledek modelu bude dostupný po uzavření
        případu.
      </p>
      <div v-else class="label-summary">
        <h4>Výsledek modelu</h4>
        <p class="muted">{{ benchmarkReviewLabels[item.reviewStatus] }}</p>
        <template v-if="item.reveal.classification">
          <p>
            {{ categories[item.reveal.classification.category] }} · závažnost
            {{ item.reveal.classification.score }} / 10
          </p>
          <p class="muted">
            Model {{ item.reveal.classification.model || 'neuveden' }} · verze promptu
            {{ item.reveal.classification.promptVersion || 'neuvedena' }}
          </p>
        </template>
        <p v-else class="muted">
          {{
            item.reveal.outcome === 'failed'
              ? 'Klasifikace selhala.'
              : 'Podrobnosti klasifikace nejsou dostupné.'
          }}
        </p>
        <p v-if="item.reveal.decision">
          Návrh zásahu
          <strong>{{ actionLabels[item.reveal.decision.action ?? ''] || 'Bez zásahu' }}</strong>
          <span v-if="item.reveal.decision.ruleVersion" class="muted"
            >· pravidlo verze {{ item.reveal.decision.ruleVersion }}</span
          >
        </p>
      </div>
    </template>
    <p v-else class="muted">Tuto zprávu už nelze posoudit.</p>
  </section>
</template>

<style scoped>
.case-card,
.label-form {
  display: grid;
  gap: 12px;
}
.case-card h4 {
  margin: 0 0 4px;
  font-size: 14px;
  font-weight: 500;
}
.case-card .quote {
  margin: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.label-fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(180px, 100%), 1fr));
  gap: 12px;
}
.label-form .btn {
  justify-self: start;
}
.label-summary {
  border-top: 1px solid var(--border);
  padding-top: 12px;
}
</style>
