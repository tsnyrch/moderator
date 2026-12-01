<script setup lang="ts">
import { ref, watch, nextTick, onMounted, onUnmounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  LayoutDashboard,
  ClipboardCheck,
  Inbox,
  SlidersHorizontal,
  Plug,
  History,
  Newspaper,
  Settings,
  LogOut,
  Menu,
  ShieldCheck,
  ChevronRight,
  Folder,
  CreditCard,
  Users,
} from 'lucide-vue-next';
import AppThemeProvider from '../../../packages/ui/src/theme/AppThemeProvider.vue';
import { projectRoleLabel } from './lib/project';
import { useAuth } from './stores/auth';
const auth = useAuth(),
  route = useRoute(),
  router = useRouter(),
  open = ref(false),
  logoutError = ref('');
const mobileQuery = window.matchMedia('(max-width: 960px)');
const mobile = ref(mobileQuery.matches);
const updateViewport = () => {
  mobile.value = mobileQuery.matches;
};
onMounted(() => mobileQuery.addEventListener('change', updateViewport));
onUnmounted(() => mobileQuery.removeEventListener('change', updateViewport));

// A translated off-screen sidebar must not remain in the keyboard tab order.
async function closeMenu() {
  open.value = false;
  await nextTick();
  document.querySelector<HTMLButtonElement>('.mobile-menu')?.focus();
}
async function toggleMenu() {
  if (open.value) return closeMenu();
  open.value = true;
  await nextTick();
  document.querySelector<HTMLAnchorElement>('.sidebar nav a')?.focus();
}
function navigationKey(event: KeyboardEvent) {
  if (!mobile.value || !open.value) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    void closeMenu();
    return;
  }
  if (event.key !== 'Tab') return;
  const controls = [
    ...document.querySelectorAll<HTMLElement>('.sidebar a, .sidebar button, .sidebar select'),
  ];
  const first = controls[0],
    last = controls[controls.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first?.focus();
  }
}
const links = [
  { to: '/', label: 'Přehled', icon: LayoutDashboard },
  { to: '/benchmark', label: 'Benchmark', icon: ClipboardCheck },
  { to: '/inbox', label: 'Inbox', icon: Inbox },
  { to: '/rules', label: 'Pravidla', icon: SlidersHorizontal },
  { to: '/sources', label: 'Zdroje', icon: Plug },
  { to: '/digest', label: 'Denní souhrn', icon: Newspaper },
  { to: '/audit', label: 'Audit', icon: History },
];
watch([() => route.path, () => auth.activeProject?.id], async () => {
  const hadOpenNavigation = mobile.value && open.value;
  open.value = false;
  if (hadOpenNavigation) {
    await nextTick();
    document.querySelector<HTMLElement>('#main')?.focus();
  }
});
async function changeProject(event: Event) {
  if (!(event.currentTarget instanceof HTMLSelectElement)) return;
  if (auth.selectProject(event.currentTarget.value)) await router.push('/');
}

async function logout() {
  try {
    await auth.logout();
    router.push('/login');
  } catch {
    logoutError.value = 'Odhlášení se nezdařilo. Zkuste to znovu.';
  }
}
</script>
<template>
  <AppThemeProvider
    ><a href="#main" class="skip-link">Přejít na obsah</a
    ><template v-if="auth.user && route.path !== '/login'"
      ><div class="shell">
        <aside
          class="sidebar"
          :class="{ open }"
          :inert="mobile && !open"
          :aria-hidden="mobile && !open"
          @keydown="navigationKey"
        >
          <RouterLink to="/" class="brand" aria-label="TalkWarden přehled"
            ><span class="brand-mark"><ShieldCheck :size="24" /></span>TalkWarden<span
              class="brand-dot"
              >.</span
            ></RouterLink
          >
          <label v-if="auth.activeProject" class="workspace">
            Aktivní projekt
            <select :value="auth.activeProject.id" @change="changeProject">
              <option v-for="project in auth.projects" :key="project.id" :value="project.id">
                {{ project.name }}
              </option>
            </select>
          </label>
          <nav aria-label="Hlavní navigace">
            <RouterLink to="/projects" :class="{ active: route.path === '/projects' }">
              <Folder :size="18" />Projekty
            </RouterLink>
            <template v-if="auth.activeProject">
              <RouterLink
                v-for="link in links"
                :key="link.to"
                :to="link.to"
                :class="{
                  active: link.to === '/' ? route.path === '/' : route.path.startsWith(link.to),
                }"
                ><component :is="link.icon" :size="18" />{{ link.label }}</RouterLink
              >
            </template>
          </nav>
          <div class="sidebar-bottom">
            <RouterLink
              v-if="auth.activeProject && auth.admin"
              to="/members"
              class="settings-link"
              :class="{ active: route.path === '/members' }"
              ><Users :size="18" />Členové projektu</RouterLink
            >
            <RouterLink
              v-if="auth.activeProject"
              to="/billing"
              class="settings-link"
              :class="{ active: route.path === '/billing' }"
              ><CreditCard :size="18" />Předplatné</RouterLink
            >
            <RouterLink
              v-if="auth.activeProject"
              to="/settings"
              class="settings-link"
              :class="{ active: route.path === '/settings' }"
              ><Settings :size="18" />Nastavení</RouterLink
            >
            <div class="profile">
              <span class="avatar">{{ auth.user.email.slice(0, 1).toUpperCase() }}</span>
              <div>
                <strong v-if="auth.user.role">{{ projectRoleLabel[auth.user.role] }}</strong>
                <small>{{ auth.user.email }}</small>
              </div>
              <button class="logout" aria-label="Odhlásit se" @click="logout">
                <LogOut :size="17" />
              </button>
            </div>
          </div>
        </aside>
        <button
          v-if="open"
          class="mobile-backdrop"
          aria-label="Zavřít navigaci"
          @click="closeMenu"
        ></button>
        <div class="main-shell">
          <header class="topbar">
            <div class="row">
              <button
                class="btn icon mobile-menu"
                :aria-expanded="open"
                aria-label="Otevřít navigaci"
                @click="toggleMenu"
              >
                <Menu :size="20" />
              </button>
              <template v-if="auth.activeProject && route.path !== '/projects'">
                <span class="muted project-title" :title="auth.activeProject.name">{{
                  auth.activeProject.name
                }}</span>
                <ChevronRight :size="14" class="muted" />
              </template>
              <strong>{{ route.meta.title }}</strong>
            </div>
            <span class="local-indicator"><span></span>Lokální prototyp</span>
          </header>
          <main id="main" class="page" tabindex="-1">
            <p v-if="logoutError" class="notice error" role="alert">{{ logoutError }}</p>
            <RouterView :key="route.path === '/projects' ? 'projects' : auth.activeProject?.id" />
          </main>
          <footer class="footer">
            <span>TalkWarden · lokální pilot</span><span>Každý zásah má svůj důvod.</span>
          </footer>
        </div>
      </div></template
    >
    <main v-else id="main"><RouterView /></main
  ></AppThemeProvider>
</template>
<style scoped>
.shell {
  display: flex;
  min-height: 100vh;
}
.sidebar {
  width: 240px;
  flex-shrink: 0;
  background: var(--ink);
  color: var(--sidebar-text);
  position: fixed;
  inset: 0 auto 0 0;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  padding: 28px 16px 16px;
  z-index: 30;
}
.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 22px;
  letter-spacing: -0.8px;
  font-weight: 500;
  padding: 0 8px;
}
.brand-mark {
  display: flex;
  color: var(--brand);
}
.brand-dot {
  color: var(--brand);
  margin-left: -6px;
}
.workspace {
  display: block;
  color: var(--sidebar-muted);
  margin: 24px 0 12px;
  font-size: 12px;
}
.workspace select {
  display: block;
  margin-top: 6px;
  padding: 8px;
  width: 100%;
  min-height: 40px;
  border: 1px solid var(--sidebar-surface);
  border-radius: 6px;
  color: var(--sidebar-text);
  background: var(--sidebar-surface);
  font: inherit;
  color-scheme: dark;
}
.profile small {
  display: block;
  color: var(--sidebar-muted);
}
nav {
  display: grid;
  gap: 4px;
}
nav a,
.settings-link {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 11px 12px;
  border-radius: 6px;
  color: var(--sidebar-muted);
}
nav a:hover,
.settings-link:hover {
  background: var(--sidebar-surface);
  color: var(--sidebar-text);
}
nav a.active,
.settings-link.active {
  background: var(--sidebar-surface);
  color: var(--sidebar-text);
}
nav a.active svg {
  color: var(--brand);
}
.sidebar-bottom {
  margin-top: auto;
  padding-top: 32px;
}
.profile {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 16px 4px 0;
  border-top: 1px solid var(--sidebar-surface);
  margin-top: 12px;
  font-size: 12px;
}
.profile > div {
  min-width: 0;
  flex: 1;
}
.profile small {
  font-size: 10px;
  overflow-wrap: anywhere;
}
.avatar {
  display: grid;
  place-items: center;
  border-radius: 50%;
  width: 32px;
  height: 32px;
  background: var(--sidebar-surface);
}
.logout {
  border: 0;
  background: transparent;
  color: var(--sidebar-muted);
  min-width: 36px;
  height: 44px;
  display: grid;
  place-items: center;
}
.main-shell {
  margin-left: 240px;
  width: calc(100% - 240px);
  min-width: 0;
}
.topbar {
  height: 72px;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 0 36px;
  font-size: 12px;
}
.topbar strong {
  font-weight: 400;
}
.project-title {
  max-width: min(36vw, 320px);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.local-indicator {
  color: var(--muted);
  display: flex;
  align-items: center;
  gap: 7px;
}
.local-indicator > span {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--success);
}
.page {
  padding: 32px 36px;
  max-width: 1512px;
  margin: 0 auto;
  min-height: calc(100vh - 125px);
}
.footer {
  display: flex;
  justify-content: space-between;
  color: var(--muted);
  font-size: 11px;
  padding: 16px 36px;
}
.mobile-menu {
  display: none;
}
.mobile-backdrop {
  display: none;
}
.skip-link {
  position: fixed;
  top: -100px;
  left: 16px;
  background: var(--surface);
  padding: 12px;
  z-index: 100;
}
.skip-link:focus {
  top: 8px;
}
@media (max-width: 960px) {
  .sidebar {
    transform: translateX(-100%);
    transition: transform 0.15s;
  }
  .sidebar.open {
    transform: none;
  }
  .main-shell {
    margin-left: 0;
    width: 100%;
  }
  .mobile-menu {
    display: inline-flex;
  }
  .mobile-backdrop {
    display: block;
    position: fixed;
    inset: 0;
    background: var(--overlay);
    border: 0;
    z-index: 20;
  }
  .topbar {
    padding: 0 20px;
  }
  .page {
    padding: 24px 20px;
  }
  .footer {
    padding: 16px 20px;
  }
}
@media (max-width: 480px) {
  .local-indicator {
    display: none;
  }
  .footer > span:last-child {
    display: none;
  }
  .topbar .row {
    gap: 8px;
  }
  .topbar {
    height: 64px;
  }
}
</style>
