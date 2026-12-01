<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Plus, RefreshCw } from 'lucide-vue-next';
import { z } from 'zod';
import { api, errorMessage } from '../lib/api';
import { projectRoleLabel, projectRoleSchema } from '../lib/project';
import { useAuth } from '../stores/auth';

const responseSchema = z.object({
  items: z.array(z.object({ id: z.string(), email: z.email(), role: projectRoleSchema })),
});
type Member = z.infer<typeof responseSchema>['items'][number];
type Role = Member['role'];

const auth = useAuth();
const projectId = auth.activeProject?.id;
const members = ref<Member[]>([]);
const roles = ref<Record<string, Role>>({});
const email = ref('');
const newRole = ref<Role>('viewer');
const loading = ref(true);
const busy = ref(false);
const error = ref('');
const notice = ref('');

async function load() {
  if (!auth.admin || auth.activeProject?.id !== projectId) return;
  loading.value = true;
  error.value = '';
  try {
    const { items } = responseSchema.parse(await api('/project/members'));
    members.value = items;
    roles.value = Object.fromEntries(items.map((member) => [member.id, member.role]));
  } catch (cause) {
    members.value = [];
    roles.value = {};
    error.value = errorMessage(cause);
  } finally {
    loading.value = false;
  }
}

async function saveMember(member?: Member) {
  if (!auth.admin || auth.activeProject?.id !== projectId) return;
  const address = member?.email ?? email.value.trim();
  const role = member ? roles.value[member.id] : newRole.value;
  if (!address || !role || busy.value || address.toLowerCase() === auth.user?.email.toLowerCase())
    return;
  busy.value = true;
  notice.value = '';
  error.value = '';
  try {
    await api('/project/members', 'PUT', { email: address, role });
    if (!member) email.value = '';
    notice.value = 'Členství bylo uloženo.';
    await load();
  } catch (cause) {
    error.value = errorMessage(cause);
  } finally {
    busy.value = false;
  }
}

async function removeMember(member: Member) {
  if (!auth.admin || auth.activeProject?.id !== projectId) return;
  if (busy.value || member.id === auth.user?.id) return;
  busy.value = true;
  notice.value = '';
  error.value = '';
  try {
    await api(`/project/members/${encodeURIComponent(member.id)}`, 'DELETE');
    notice.value = 'Člen byl odebrán z projektu.';
    await load();
  } catch (cause) {
    error.value = errorMessage(cause);
  } finally {
    busy.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="stack">
    <div class="section-heading">
      <h1>Členové projektu</h1>
      <button v-if="auth.admin" class="btn" type="button" :disabled="loading || busy" @click="load">
        <RefreshCw :size="16" /> Obnovit
      </button>
    </div>
    <p v-if="!auth.admin" class="notice">Členství spravuje administrátor projektu.</p>
    <template v-else>
      <p v-if="error" class="notice error" role="alert">{{ error }}</p>
      <p v-if="notice" class="notice success" role="status">{{ notice }}</p>
      <section class="card stack" aria-label="Seznam členů">
        <p v-if="loading" class="muted" role="status">Načítám členy…</p>
        <p v-else-if="!members.length && !error" class="muted">Projekt zatím nemá členy.</p>
        <ul v-if="members.length" class="member-list">
          <li v-for="member in members" :key="member.id" class="member">
            <div class="member-identity">
              <strong>{{ member.email }}</strong>
              <small v-if="member.id === auth.user?.id" class="muted">
                Váš účet · {{ projectRoleLabel[member.role] }}
              </small>
            </div>
            <div v-if="member.id !== auth.user?.id" class="member-controls">
              <label class="field member-role">
                Role
                <select
                  v-model="roles[member.id]"
                  :aria-label="`Role pro ${member.email}`"
                  :disabled="busy || loading"
                >
                  <option v-for="(label, role) in projectRoleLabel" :key="role" :value="role">
                    {{ label }}
                  </option>
                </select>
              </label>
              <button
                class="btn"
                type="button"
                :aria-label="`Uložit roli pro ${member.email}`"
                :disabled="busy || loading || roles[member.id] === member.role"
                @click="saveMember(member)"
              >
                Uložit roli
              </button>
              <button
                class="btn danger"
                type="button"
                :aria-label="`Odebrat člena ${member.email}`"
                :disabled="busy || loading"
                @click="removeMember(member)"
              >
                Odebrat
              </button>
            </div>
          </li>
        </ul>
      </section>
      <form class="card stack" @submit.prevent="saveMember()">
        <div>
          <h2>Přidat člena</h2>
          <p class="muted">Zadejte e-mail existujícího účtu TalkWarden.</p>
        </div>
        <div class="member-controls">
          <label class="field member-email">
            E-mail člena
            <input
              v-model="email"
              type="email"
              maxlength="200"
              :disabled="busy || loading"
              required
            />
          </label>
          <label class="field member-role">
            Role nového člena
            <select v-model="newRole" :disabled="busy || loading">
              <option v-for="(label, role) in projectRoleLabel" :key="role" :value="role">
                {{ label }}
              </option>
            </select>
          </label>
        </div>
        <div>
          <button
            class="btn primary"
            type="submit"
            :disabled="
              busy ||
              loading ||
              !email.trim() ||
              email.trim().toLowerCase() === auth.user?.email.toLowerCase()
            "
          >
            <Plus :size="16" /> Přidat člena
          </button>
        </div>
      </form>
    </template>
  </div>
</template>

<style scoped>
.member-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.member {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 12px 0;
}

.member + .member {
  border-top: 1px solid var(--border);
}

.member-identity {
  display: grid;
  min-width: 0;
  overflow-wrap: anywhere;
}

.member-controls {
  display: flex;
  align-items: end;
  flex-wrap: wrap;
  gap: 8px;
}

.member-email {
  flex: 1 1 240px;
  max-width: 420px;
}

.member-role {
  min-width: min(160px, 100%);
}
</style>
