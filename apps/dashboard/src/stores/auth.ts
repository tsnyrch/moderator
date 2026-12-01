import { defineStore } from 'pinia';
import { z } from 'zod';
import { restoreSession, loginSession, type ProjectSession } from '../lib/session-client';
import { api, setCsrf, setRequestProject } from '../lib/api';
import { projectSummarySchema, type ProjectSummary } from '../lib/project';

const projectsSchema = z.object({ items: z.array(projectSummarySchema) });
const projectCreatedSchema = z.object({ item: projectSummarySchema });
const preferenceKey = (userId: string) => `talkwarden.project.${userId}`;

function preferredProject(userId: string) {
  try {
    return window.sessionStorage.getItem(preferenceKey(userId));
  } catch {
    return null;
  }
}

function rememberProject(userId: string, projectId: string | null) {
  try {
    if (projectId === null) window.sessionStorage.removeItem(preferenceKey(userId));
    else window.sessionStorage.setItem(preferenceKey(userId), projectId);
  } catch {
    // The current tab can operate even when browser storage is unavailable.
  }
}

export const useAuth = defineStore('auth', {
  state: () => ({
    user: null as ProjectSession['user'] | null,
    projects: [] as ProjectSummary[],
    ready: false,
  }),
  getters: {
    admin: (s) => s.user?.role === 'admin',
    canModerate: (s) => s.user?.role === 'admin' || s.user?.role === 'moderator',
    activeProject: (s) => s.projects.find((project) => project.id === s.user?.tenantId) ?? null,
  },
  actions: {
    applyProject(project: ProjectSummary | null) {
      if (!this.user) return;
      const id = project?.id ?? null;
      setRequestProject(id);
      this.user = { ...this.user, tenantId: id, role: project?.role ?? null };
      rememberProject(this.user.id, id);
    },
    selectProject(id: string) {
      const project = this.projects.find((candidate) => candidate.id === id);
      if (!project) return false;
      this.applyProject(project);
      return true;
    },
    acceptSession(session: ProjectSession) {
      const { user, projects, csrf } = session;
      this.user = user;
      setCsrf(csrf);
      this.projects = projects;
      const selection = preferredProject(user.id);
      this.applyProject(
        this.projects.find((project) => project.id === selection) ??
          this.projects.find((project) => project.id === user.tenantId) ??
          this.projects[0] ??
          null,
      );
      this.ready = true;
    },
    clearSession() {
      this.user = null;
      this.projects = [];
      setRequestProject(null);
      setCsrf('');
    },
    async restore() {
      try {
        this.acceptSession(await restoreSession());
      } catch {
        this.clearSession();
      }
      this.ready = true;
    },
    async login(email: string, password: string) {
      this.acceptSession(await loginSession(email, password));
    },
    async refreshProjects() {
      const userId = this.user?.id;
      if (!userId) return;
      const { items } = projectsSchema.parse(await api('/projects'));
      if (this.user?.id !== userId) return;
      this.projects = items;
      const id = this.user?.tenantId;
      this.applyProject(items.find((project) => project.id === id) ?? items[0] ?? null);
    },
    async createProject(name: string) {
      const userId = this.user?.id;
      if (!userId) return null;
      const { item } = projectCreatedSchema.parse(await api('/projects', 'POST', { name }));
      if (this.user?.id !== userId) return null;
      this.projects = [...this.projects.filter((project) => project.id !== item.id), item];
      this.applyProject(item);
      return item;
    },
    async logout() {
      await api('/auth/logout', 'POST');
      this.clearSession();
    },
  },
});
