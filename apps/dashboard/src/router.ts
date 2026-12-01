import { createRouter, createWebHistory } from 'vue-router';
import { useAuth } from './stores/auth';
import DashboardView from './views/DashboardView.vue';
import LoginView from './views/LoginView.vue';
export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', component: LoginView, meta: { title: 'Přihlášení' } },
    {
      path: '/projects',
      component: () => import('./views/ProjectsView.vue'),
      meta: { title: 'Projekty' },
    },
    { path: '/', component: DashboardView, meta: { title: 'Přehled' } },
    {
      path: '/benchmark',
      component: () => import('./views/BenchmarkView.vue'),
      meta: { title: 'Benchmark' },
    },
    { path: '/inbox', component: () => import('./views/InboxView.vue'), meta: { title: 'Inbox' } },
    {
      path: '/inbox/:id',
      component: () => import('./views/ContentView.vue'),
      meta: { title: 'Detail obsahu' },
    },
    {
      path: '/rules',
      component: () => import('./views/RulesView.vue'),
      meta: { title: 'Pravidla' },
    },
    {
      path: '/sources',
      component: () => import('./views/SourcesView.vue'),
      meta: { title: 'Zdroje' },
    },
    { path: '/audit', component: () => import('./views/AuditView.vue'), meta: { title: 'Audit' } },
    {
      path: '/digest',
      component: () => import('./views/DigestView.vue'),
      meta: { title: 'Denní souhrn' },
    },
    {
      path: '/settings',
      component: () => import('./views/SettingsView.vue'),
      meta: { title: 'Nastavení' },
    },
    {
      path: '/members',
      component: () => import('./views/MembersView.vue'),
      meta: { title: 'Členové projektu', adminOnly: true },
    },
    {
      path: '/billing',
      component: () => import('./views/BillingView.vue'),
      meta: { title: 'Předplatné' },
    },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});
router.beforeEach(async (to) => {
  const auth = useAuth();
  if (!auth.ready) await auth.restore();
  if (!auth.user && to.path !== '/login') return '/login';
  if (auth.user && to.path === '/login') return auth.activeProject ? '/' : '/projects';
  if (auth.user && !auth.activeProject && to.path !== '/projects') return '/projects';
  if (to.meta.adminOnly && !auth.admin) return '/';
  document.title = `${String(to.meta.title || 'Přehled')} · TalkWarden`;
});
