import { treaty } from '@elysiajs/eden';
import { z } from 'zod';
import type { App } from '../../../api/src';
import { projectRoleSchema, projectSummarySchema } from './project';

const sessionSchema = z.object({
  user: z.object({
    id: z.string(),
    email: z.string(),
    tenantId: z.string().nullable(),
    role: projectRoleSchema.nullable(),
  }),
  csrf: z.string(),
  projects: z.array(projectSummarySchema),
});
export type ProjectSession = z.infer<typeof sessionSchema>;

// Only the API type crosses this boundary; server modules never enter the browser bundle.
const client = treaty<App>(window.location.origin, {
  fetch: { credentials: 'same-origin' },
  parseDate: false, // Keep ISO timestamps as strings for session validation.
});

function session(value: unknown): ProjectSession {
  const parsed = sessionSchema.safeParse(value);
  if (!parsed.success) throw new Error('Server vrátil neplatné přihlášení.');
  return parsed.data;
}

export async function restoreSession(): Promise<ProjectSession> {
  const { data, error } = await client.api.auth.me.get();
  if (error) throw new Error('Přihlášení vypršelo. Přihlaste se znovu.');
  return session(data);
}

export async function loginSession(email: string, password: string): Promise<ProjectSession> {
  const { data, error } = await client.api.auth.login.post({ email, password });
  if (error) {
    const body: unknown = error.value;
    throw new Error(
      body && typeof body === 'object' && 'error' in body
        ? String(body.error)
        : 'Přihlášení se nezdařilo.',
    );
  }
  return session(data);
}
