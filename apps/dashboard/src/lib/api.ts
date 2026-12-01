export let csrfToken = '';
let activeProjectId: string | null = null;
let projectRequests = new AbortController();

export function setCsrf(value: string) {
  csrfToken = value;
}

export function setRequestProject(id: string | null) {
  if (id === activeProjectId) return;
  projectRequests.abort();
  projectRequests = new AbortController();
  activeProjectId = id;
}

export async function apiResponse(path: string, method = 'GET', body?: unknown): Promise<Response> {
  const scoped = path !== '/projects' && !path.startsWith('/auth/');
  const response = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    signal: scoped ? projectRequests.signal : undefined,
    headers: {
      'Content-Type': 'application/json',
      ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
      ...(scoped && activeProjectId ? { 'X-Project-Id': activeProjectId } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const result: unknown = await response.json().catch(() => null);
    const message =
      result && typeof result === 'object' && 'error' in result && typeof result.error === 'string'
        ? result.error
        : `Požadavek se nezdařil (${response.status}).`;
    throw new Error(message);
  }
  return response;
}

export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await apiResponse(path, method, body);
  try {
    return await response.json();
  } catch {
    throw new Error('Server vrátil nečitelnou odpověď.');
  }
}
export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Požadavek se nezdařil. Zkuste to znovu.';
}
export function date(value: string | number | Date | null | undefined) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('cs-CZ', { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );
}
export const statusLabels: Record<string, string> = {
  restored: 'Viditelnost obnovena',
  queued: 'Ve frontě',
  running: 'Vyhodnocování',
  observed: 'Pouze sledováno',
  pending: 'Ke schválení',
  approved: 'Schváleno',
  succeeded: 'Provedeno',
  failed: 'Chyba',
  unknown: 'Neznámý výsledek',
  review: 'K prověření',
  rejected: 'Zamítnuto',
  cancelled: 'Zneplatněno',
  done: 'Dokončeno',
  executing: 'Provádí se',
  visible: 'Viditelné',
  hidden: 'Skryté',
  deleted: 'Smazané',
};
export const actionLabels: Record<string, string> = {
  hide: 'Skrýt',
  unhide: 'Obnovit viditelnost',
  delete: 'Smazat',
  ban: 'Zablokovat',
};
export const categories: Record<string, string> = {
  normal: 'Běžná diskuse',
  insult: 'Urážka',
  threat: 'Výhrůžka',
  profanity: 'Vulgarita',
  spam: 'Spam',
  uncertain: 'Nejistý výsledek',
};
export const modeLabels: Record<string, string> = {
  observe: 'Sledování',
  approval: 'Schvalování',
  automatic: 'Automatický režim',
};
