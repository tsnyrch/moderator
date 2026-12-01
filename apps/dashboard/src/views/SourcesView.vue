<script setup lang="ts">
import type { SourceDraft, SourceConnectionStatus, CatalogEntry, SourceList } from '../lib/types';
import { ref, onMounted } from 'vue';
import { Plug, Plus, Send, ShieldCheck, Pause, Play } from 'lucide-vue-next';
import { api, errorMessage, date } from '../lib/api';
import { useAuth } from '../stores/auth';

const sourceHealth: Record<SourceConnectionStatus, { label: string; tone: string }> = {
  paused: { label: 'Pozastaveno', tone: 'warning' },
  waiting: { label: 'Čeká na synchronizaci', tone: 'info' },
  synced: { label: 'Příjem dostupný', tone: 'success' },
  stale: { label: 'Příjem se zpožďuje', tone: 'warning' },
  sync_error: { label: 'Chyba příjmu', tone: 'danger' },
};

const auth = useAuth(),
  sources = ref<SourceDraft[]>([]),
  catalog = ref<CatalogEntry[]>([]),
  error = ref(''),
  notice = ref(''),
  loading = ref(true),
  busy = ref(''),
  showForm = ref(false),
  ack = ref<Record<string, boolean>>({}),
  form = ref({ name: 'Moje Telegram skupina', token: '', chatId: '' });
async function load() {
  try {
    const r = await api<SourceList>('/sources');
    sources.value = (r.items || []).map((s) => ({
      ...s,
      draftMode: s.mode,
      draftActions: [...(s.automaticActions || [])],
    }));
    catalog.value = (r.catalog || []).filter((platform) => platform.status === 'unsupported');
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}
async function connect() {
  busy.value = 'connect';
  error.value = '';
  notice.value = '';
  try {
    await api('/sources/telegram', 'POST', form.value);
    form.value.token = '';
    showForm.value = false;
    notice.value = 'Bot a skupina ověřeny. Zdroj je připojen ve sledovacím režimu.';
    await load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = '';
  }
}
async function save(s: SourceDraft) {
  busy.value = s.id;
  error.value = '';
  try {
    await api(`/sources/${s.id}`, 'PATCH', {
      mode: s.draftMode,
      automaticActions: s.draftMode === 'automatic' ? s.draftActions : [],
    });
    notice.value = `Režim zdroje ${s.name} byl uložen.`;
    ack.value[s.id] = false;
    await load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = '';
  }
}
async function toggle(s: SourceDraft) {
  busy.value = s.id;
  try {
    await api(`/sources/${s.id}`, 'PATCH', {
      enabled: !s.enabled,
      mode: s.mode,
      automaticActions: s.automaticActions || [],
    });
    notice.value = s.enabled ? 'Zdroj pozastaven.' : 'Zdroj obnoven.';
    await load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = '';
  }
}
onMounted(load);
</script>
<template>
  <div class="stack">
    <div class="section-heading">
      <div>
        <span class="eyebrow">PŘIPOJENÍ A OPRÁVNĚNÍ</span>
        <h1 style="margin-top: 8px">Zdroje</h1>
        <p>Každá komunita má vlastní pravidla autonomie.</p>
      </div>
      <button
        v-if="auth.admin"
        class="btn primary"
        @click="showForm = !showForm"
        :aria-expanded="showForm"
      >
        <Plus :size="16" />Připojit Telegram
      </button>
    </div>
    <div v-if="error" class="notice error" role="alert">{{ error }}</div>
    <div v-if="notice" class="notice success" role="status">{{ notice }}</div>
    <section v-if="showForm" class="card stack">
      <div>
        <h2>Vaše Telegram skupina</h2>
        <p class="muted" style="margin-top: 8px">
          Připojení ověří identitu bota a oprávnění ve skupině. Samo neodešle žádnou zprávu ani
          neprovede moderaci.
        </p>
      </div>
      <ol class="setup-steps">
        <li>
          Vytvořte bota přes
          <a
            class="text-link"
            href="https://t.me/BotFather"
            target="_blank"
            rel="noopener noreferrer"
            >@BotFather</a
          >
          a zkopírujte jeho token.
        </li>
        <li>
          Přidejte bota do své testovací skupiny jako administrátora s právem mazat zprávy. Bot jako
          administrátor může přijímat běžné zprávy skupiny.
        </li>
        <li>
          Vložte ID skupiny, obvykle začíná <code>-100</code>. Bota nesmí současně používat jiný
          polling proces nebo webhook.
        </li>
        <li>
          V Nastavení připojte své předplatné ChatGPT a zvolte klasifikátor Codex. Začněte režimem
          Sledování.
        </li>
      </ol>
      <form class="form-grid" @submit.prevent="connect">
        <label class="field"
          >Název zdroje<input v-model="form.name" required maxlength="100" /></label
        ><label class="field"
          >ID skupiny<input
            v-model="form.chatId"
            required
            placeholder="-1001234567890"
            pattern="-[0-9]+"
            inputmode="text"
          /><small>Povoleny jsou skupiny a superskupiny, nikoli soukromé zprávy.</small></label
        ><label class="field full"
          >Token bota<input
            v-model="form.token"
            type="password"
            required
            autocomplete="off"
            placeholder="123456789:…"
          /><small
            >Token se ukládá šifrovaně na serveru. Neposílejte jej do komentářů ani auditu.</small
          ></label
        >
        <div class="row full">
          <button class="btn primary" :disabled="busy === 'connect'">
            <ShieldCheck :size="16" />{{
              busy === 'connect' ? 'Ověřuji bota a skupinu…' : 'Ověřit a připojit'
            }}</button
          ><button
            class="btn ghost"
            type="button"
            @click="
              showForm = false;
              form.token = '';
            "
          >
            Zrušit
          </button>
        </div>
      </form>
    </section>
    <div v-if="loading" class="card empty" role="status">Načítám připojení…</div>
    <div v-else-if="!sources.length && !error" class="card empty">
      <Plug :size="28" />
      <h2>Žádný připojený zdroj</h2>
      <p v-if="auth.admin">Připojte Telegram skupinu, ve které má váš bot právo moderovat.</p>
    </div>
    <div v-else-if="sources.length" class="sources-grid">
      <section v-for="s in sources" :key="s.id" class="card source-card">
        <div class="row between">
          <div class="row">
            <span class="platform-icon"><Send :size="22" /></span>
            <div>
              <h2>{{ s.name }}</h2>
              <p class="muted">Telegram{{ s.chatId ? ' · ' + s.chatId : '' }}</p>
            </div>
          </div>
          <span :class="['badge', sourceHealth[s.connectionStatus].tone]">{{
            sourceHealth[s.connectionStatus].label
          }}</span>
        </div>
        <p class="source-description">
          <template v-if="s.lastSyncAt">
            Poslední úspěšná synchronizace proběhla
            <time :datetime="s.lastSyncAt">{{ date(s.lastSyncAt) }}</time>.
          </template>
          Oprávnění ke smazání se ověřují při připojení a znovu před smazáním.
        </p>
        <div class="capabilities">
          <span class="badge">Smazat</span>
          <span class="muted">Smazání je nevratné</span>
        </div>
        <form class="source-policy" @submit.prevent="save(s)">
          <label class="field"
            >Režim moderace<select v-model="s.draftMode" :disabled="!auth.admin">
              <option value="observe">Sledování — pouze návrhy</option>
              <option value="approval">Schvalování — zásah potvrzuje člověk</option>
              <option value="automatic">Automatický režim — povolené akce</option>
            </select></label
          >
          <div v-if="s.draftMode === 'automatic'" class="auto-settings">
            <p>Výslovně povolte akce pro tento konkrétní zdroj:</p>
            <label class="check"
              ><input
                v-model="s.draftActions"
                type="checkbox"
                value="delete"
                :disabled="!auth.admin"
              />Smazat nevratně</label
            ><label class="check"
              ><input v-model="ack[s.id]" type="checkbox" :disabled="!auth.admin" />Potvrzuji
              automatické zásahy v tomto zdroji</label
            >
          </div>
          <p v-else class="policy-hint">
            {{
              s.draftMode === 'observe'
                ? 'Obsah se vyhodnotí, na platformě se nic nezmění.'
                : 'Před každým zásahem bude potřeba rozhodnutí moderátora.'
            }}
          </p>
          <p v-if="auth.admin" class="policy-hint">
            Nová oprávnění platí pro zprávy přijaté po uložení. Přísnější omezení se kontrolují i
            před odesláním dříve připravených zásahů.
          </p>
          <div v-if="auth.admin" class="row between">
            <button
              class="btn"
              :disabled="
                busy === s.id ||
                (s.draftMode === 'automatic' && (!ack[s.id] || !s.draftActions.length))
              "
            >
              {{ busy === s.id ? 'Ukládám…' : 'Uložit režim' }}</button><button
              type="button"
              class="btn ghost"
              @click="toggle(s)"
              :disabled="busy === s.id"
            >
              <Pause v-if="s.enabled" :size="15" /><Play v-else :size="15" />{{
                s.enabled ? 'Pozastavit' : 'Obnovit'
              }}
            </button>
          </div>
          <p v-else class="muted">Změnu připojení může provést administrátor.</p>
        </form>
      </section>
    </div>
    <section v-if="catalog.length" class="card">
      <div class="section-heading">
        <div>
          <h2>Další platformy</h2>
          <p>Možnosti budoucího rozšíření. V tomto pilotu nejsou připojené.</p>
        </div>
        <span class="badge">Katalog</span>
      </div>
      <div class="catalog">
        <div v-for="p in catalog" :key="p.platform" class="catalog-item">
          <div class="row between">
            <strong>{{ p.platform }}</strong><span class="badge">Nedostupné</span>
          </div>
          <p class="muted">{{ p.note }}</p>
        </div>
      </div>
    </section>
  </div>
</template>
<style scoped>
.sources-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 24px;
}
.source-card h2 {
  font-size: 16px;
  overflow-wrap: anywhere;
}
.source-card > .row {
  align-items: flex-start;
}
.source-card .muted {
  font-size: 12px;
}
.platform-icon {
  width: 42px;
  height: 42px;
  border: 1px solid var(--border);
  background: var(--canvas);
  border-radius: 8px;
  display: grid;
  place-items: center;
  color: var(--accent);
  flex-shrink: 0;
}
.source-description {
  font-size: 13px;
  color: var(--muted);
  margin: 20px 0 12px;
}
.capabilities {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.source-policy {
  border-top: 1px solid var(--border);
  margin-top: 24px;
  padding-top: 20px;
  display: grid;
  gap: 16px;
}
.policy-hint {
  color: var(--muted);
  font-size: 12px;
}
.auto-settings {
  background: var(--warning-wash);
  color: var(--warning);
  padding: 12px;
  border-radius: 8px;
  font-size: 12px;
}
.catalog {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 24px;
}
.catalog-item {
  font-size: 13px;
}
.catalog-item p {
  margin-top: 8px;
  font-size: 12px;
}
.setup-steps {
  display: grid;
  gap: 12px;
  margin: 0;
  padding-left: 22px;
  color: var(--muted);
  font-size: 13px;
}
@media (max-width: 1200px) {
  .sources-grid {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 640px) {
  .catalog {
    grid-template-columns: 1fr;
  }
}
</style>
