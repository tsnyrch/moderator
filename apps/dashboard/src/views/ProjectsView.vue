<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ArrowRight, FolderOpen, Plus, RefreshCw } from 'lucide-vue-next';
import { date, errorMessage } from '../lib/api';
import { projectRoleLabel } from '../lib/project';
import { useAuth } from '../stores/auth';

const auth = useAuth();
const router = useRouter();
const name = ref('');
const loading = ref(true);
const saving = ref(false);
const loadError = ref('');
const createError = ref('');

async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    await auth.refreshProjects();
  } catch (error) {
    loadError.value = errorMessage(error);
  } finally {
    loading.value = false;
  }
}

async function openProject(id: string) {
  if (auth.selectProject(id)) await router.push('/');
}

async function create() {
  if (!name.value.trim() || saving.value) return;
  saving.value = true;
  createError.value = '';
  try {
    const project = await auth.createProject(name.value.trim());
    if (project) await router.push('/');
  } catch (error) {
    createError.value = errorMessage(error);
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="stack">
    <div class="section-heading">
      <h1>Projekty</h1>
      <button class="btn" type="button" :disabled="loading || saving" @click="load">
        <RefreshCw :size="16" /> Obnovit přehled
      </button>
    </div>
    <p v-if="loadError" class="notice error" role="alert">{{ loadError }}</p>
    <p v-if="loading" class="muted" role="status">Načítám projekty…</p>
    <p v-else-if="!auth.projects.length && !loadError" class="empty">
      Zatím nemáte žádný projekt. Vytvořte první projekt pro komunitu, kterou spravujete.
    </p>
    <section v-if="auth.projects.length" class="project-list" aria-label="Dostupné projekty">
      <article v-for="project in auth.projects" :key="project.id" class="card stack project-card">
        <div class="row between">
          <h2>{{ project.name }}</h2>
          <span v-if="project.id === auth.activeProject?.id" class="badge accent">Aktivní</span>
        </div>
        <p class="muted">{{ projectRoleLabel[project.role] }}</p>
        <dl class="project-metrics">
          <div>
            <dt>Ke schválení</dt>
            <dd>{{ project.pending }}</dd>
          </div>
          <div>
            <dt>Zdroje</dt>
            <dd>{{ project.sourceCount }}</dd>
          </div>
          <div>
            <dt>Zdroje s chybou</dt>
            <dd>{{ project.sourceErrors }}</dd>
          </div>
          <div>
            <dt>Poslední synchronizace</dt>
            <dd>
              <time v-if="project.lastSyncAt" :datetime="project.lastSyncAt">{{
                date(project.lastSyncAt)
              }}</time>
              <span v-else>Dosud žádná</span>
            </dd>
          </div>
        </dl>
        <div>
          <button
            class="btn"
            type="button"
            :aria-label="`Otevřít projekt ${project.name}`"
            :disabled="saving"
            @click="openProject(project.id)"
          >
            <FolderOpen :size="16" /> Otevřít projekt <ArrowRight :size="15" />
          </button>
        </div>
      </article>
    </section>
    <form class="card stack" @submit.prevent="create">
      <h2>Nový projekt</h2>
      <p v-if="createError" class="notice error" role="alert">{{ createError }}</p>
      <label class="field project-name">
        Název projektu
        <input v-model="name" required maxlength="120" :disabled="saving" />
      </label>
      <div>
        <button class="btn primary" type="submit" :disabled="saving || loading || !name.trim()">
          <Plus :size="16" /> {{ saving ? 'Vytvářím projekt…' : 'Vytvořit projekt' }}
        </button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.project-list {
  display: grid;
  gap: 16px;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr));
}
.project-card h2 {
  overflow-wrap: anywhere;
}
.project-card .muted {
  margin-top: -8px;
}
.project-metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.project-metrics dt {
  color: var(--muted);
  font-size: 12px;
}
.project-metrics dd {
  margin: 4px 0 0;
  font-weight: 500;
}
.project-name {
  max-width: 400px;
}
</style>
