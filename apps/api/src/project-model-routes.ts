import { Elysia } from 'elysia';
import type { TransactionSql } from 'postgres';
import { z } from 'zod';
import { classifierErrorCode } from '../../../packages/agent-mastra/src/errors';
import { ProjectOpenAIClassifier } from '../../../packages/agent-mastra/src/project-classifier';
import {
  appendAudit,
  decryptSecret,
  encryptSecret,
  sql,
} from '../../../packages/storage-postgres/src';
import { auth } from './auth';
import { fail, parse } from './shared';

const modelInput = z
  .object({
    model: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/),
    apiKey: z
      .string()
      .trim()
      .max(512)
      .regex(/^sk-[A-Za-z0-9_-]{16,}$/),
  })
  .strict();

type VerificationStatus =
  | 'unverified'
  | 'verified'
  | 'auth_failed'
  | 'rate_limited'
  | 'unavailable'
  | 'invalid_response'
  | 'model_unavailable';

interface ModelStatusRow {
  model: string;
  verification_status: VerificationStatus;
  verified_at: Date | null;
  updated_at: Date;
}

interface CredentialRow extends ModelStatusRow {
  key_encrypted: string;
  revision: string;
}

function statusDTO(row?: ModelStatusRow) {
  return {
    keyConfigured: row !== undefined,
    model: row?.model ?? null,
    verificationStatus: row?.verification_status ?? 'unverified',
    verifiedAt: row?.verified_at?.toISOString() ?? null,
    updatedAt: row?.updated_at.toISOString() ?? null,
  };
}

function verificationFailure(error: unknown): VerificationStatus {
  switch (classifierErrorCode(error)) {
    case 'PROJECT_MODEL_AUTH_FAILED':
      return 'auth_failed';
    case 'PROJECT_MODEL_RATE_LIMITED':
      return 'rate_limited';
    case 'PROJECT_MODEL_INVALID_RESPONSE':
      return 'invalid_response';
    case 'PROJECT_MODEL_NOT_FOUND':
      return 'model_unavailable';
    default:
      return 'unavailable';
  }
}

async function lockAdmin(tx: TransactionSql, actor: Awaited<ReturnType<typeof auth>>) {
  const [membership] = await tx`select m.user_id from project_memberships m
    join users u on u.id=m.user_id and not u.password_reset_required
    where m.project_id=${actor.tenant_id} and m.user_id=${actor.id} and m.role='admin'
    for share of m,u`;
  if (!membership) fail(403, 'Nastavení modelu může měnit jen administrátor projektu.');
}

export function createProjectModelRoutes(
  fetcher?: (input: string, init: RequestInit) => Promise<Response>,
) {
  return new Elysia()
    .get('/api/project/model', async ({ request }) => {
      const user = await auth(request, ['admin']);
      const [row] = await sql<ModelStatusRow[]>`
        select model,verification_status,verified_at,updated_at
        from project_model_credentials where project_id=${user.tenant_id}`;
      return statusDTO(row);
    })
    .put('/api/project/model', async ({ request, body }) => {
      const user = await auth(request, ['admin']);
      const { model, apiKey } = parse(modelInput, body);
      const encrypted = encryptSecret(apiKey);
      const row = await sql.begin(async (tx) => {
        await lockAdmin(tx, user);
        // Enabling a project key replaces personal Codex config so revocation cannot silently fall back.
        await tx`insert into settings(tenant_id,classifier,codex_owner_id) values(${user.tenant_id},'off',null)
          on conflict (tenant_id) do update set classifier='off',codex_owner_id=null`;
        const [saved] = await tx<ModelStatusRow[]>`
          insert into project_model_credentials(project_id,model,key_encrypted,revision)
          values(${user.tenant_id},${model},${encrypted},${crypto.randomUUID()})
          on conflict (project_id) do update set model=excluded.model,
            key_encrypted=excluded.key_encrypted,revision=excluded.revision,
            verification_status='unverified',verified_at=null,updated_at=now()
          returning model,verification_status,verified_at,updated_at`;
        await appendAudit(tx, user.tenant_id, 'project_model.configured', user.id, { model });
        return saved;
      });
      return statusDTO(row);
    })
    .post('/api/project/model/test', async ({ request }) => {
      const user = await auth(request, ['admin']);
      const credential = await sql.begin(async (tx) => {
        await lockAdmin(tx, user);
        const [row] = await tx<CredentialRow[]>`
          select model,key_encrypted,revision,verification_status,verified_at,updated_at
          from project_model_credentials where project_id=${user.tenant_id}`;
        if (!row) fail(409, 'Nejprve uložte model a klíč projektu.');
        return row;
      });
      let verificationStatus: VerificationStatus;
      try {
        const classifier = new ProjectOpenAIClassifier(
          decryptSecret(credential.key_encrypted),
          credential.model,
          fetcher,
        );
        // Provider verification uses a fixed example and never reads project messages.
        await classifier.classify({ text: 'Ahoj, přeji hezký den.', context: '' });
        verificationStatus = 'verified';
      } catch (error) {
        verificationStatus = verificationFailure(error);
      }
      const row = await sql.begin(async (tx) => {
        await lockAdmin(tx, user);
        // A simultaneous rotation/revocation invalidates this observation without touching the new key.
        const [saved] = await tx<ModelStatusRow[]>`
          update project_model_credentials
          set verification_status=${verificationStatus},revision=${crypto.randomUUID()},
              verified_at=case when ${verificationStatus === 'verified'} then now() else null end,
              updated_at=now()
          where project_id=${user.tenant_id} and revision=${credential.revision}
          returning model,verification_status,verified_at,updated_at`;
        if (!saved) fail(409, 'Nastavení modelu se změnilo. Načtěte jeho aktuální stav.');
        await appendAudit(tx, user.tenant_id, 'project_model.tested', user.id, {
          model: saved.model,
          verificationStatus,
        });
        return saved;
      });
      return statusDTO(row);
    })
    .delete('/api/project/model', async ({ request }) => {
      const user = await auth(request, ['admin']);
      await sql.begin(async (tx) => {
        await lockAdmin(tx, user);
        // Lock settings before credentials, matching replacement and worker admission.
        await tx`select tenant_id from settings where tenant_id=${user.tenant_id} for update`;
        const [removed] = await tx`delete from project_model_credentials
          where project_id=${user.tenant_id} returning project_id`;
        if (removed) {
          await tx`update settings set classifier='off',codex_owner_id=null where tenant_id=${user.tenant_id}`;
          await appendAudit(tx, user.tenant_id, 'project_model.revoked', user.id);
        }
      });
      return statusDTO();
    });
}

export const routes = createProjectModelRoutes();
