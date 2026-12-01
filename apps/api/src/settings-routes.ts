import { Elysia } from 'elysia';
import { z } from 'zod';
import { sql, appendAudit, activeCodexProjects } from '../../../packages/storage-postgres/src';
import { auth } from './auth';
import { readModelCatalog, validateModelSelection } from './model-catalog';
import { fail, parse, bridgeRequest, type ApiRow } from './shared';

async function codexOwner() {
  const [owner] = await sql<
    { owner_user_id: string }[]
  >`select owner_user_id from local_codex_account`;
  return owner?.owner_user_id;
}

function unavailable() {
  fail(403, 'Připojený osobní účet může spravovat pouze jeho vlastník.');
}

export const routes = new Elysia()
  .get('/api/settings', async ({ request }) => {
    const user = await auth(request);
    const [[setting], [active], owner] = await Promise.all([
      sql`select model from settings where tenant_id=${user.tenant_id}`,
      sql`select 1 from (${activeCodexProjects}) configured where tenant_id=${user.tenant_id}`,
      codexOwner(),
    ]);
    const canManageCodex = user.role === 'admin' && (!owner || owner === user.id);
    const enabled = Boolean(active);
    let codex: ApiRow = {
      status: 'disconnected',
      message: 'Projekt nemá aktivní klasifikátor.',
    };
    if (owner && (canManageCodex || enabled)) {
      try {
        codex = await bridgeRequest('/status');
      } catch {
        codex = { status: 'error', message: 'Codex služba není dostupná.' };
      }
    }
    if (!canManageCodex) codex = { status: codex.status, message: codex.message };
    return {
      classifier: enabled ? 'codex' : 'off',
      model: setting?.model ?? null,
      canManageCodex,
      codex,
    };
  })
  .put('/api/settings', async ({ request, body }) => {
    const user = await auth(request, ['admin']);
    const input = parse(
      z
        .object({
          classifier: z.enum(['off', 'codex']),
          model: z.string().trim().min(1).max(120).nullable().optional(),
        })
        .strict(),
      body,
    );
    if (
      (input.classifier === 'codex' || typeof input.model === 'string') &&
      (await codexOwner()) !== user.id
    )
      unavailable();
    if (input.classifier === 'codex' && (await bridgeRequest('/status')).status !== 'connected')
      fail(409, 'Nejprve připojte Codex účet.');
    if (typeof input.model === 'string') await validateModelSelection(input.model);

    const ownerId = input.classifier === 'codex' ? user.id : null;
    await sql.begin(async (tx) => {
      if (
        input.classifier === 'codex' &&
        (
          await tx`select 1 from project_model_credentials
        where project_id=${user.tenant_id}`
        ).length
      )
        fail(409, 'Projekt používá vlastní model. Nejdřív odpojte jeho klíč.');
      await tx`update settings set classifier=${input.classifier},codex_owner_id=${ownerId}
        ${input.model === undefined ? tx`` : tx`,model=${input.model}`}
        where tenant_id=${user.tenant_id}`;
      await appendAudit(tx, user.tenant_id, 'classifier.configured', user.id, input);
    });
    return { ok: true };
  })
  .get('/api/codex/models', async ({ request }) => {
    const user = await auth(request, ['admin']);
    if ((await codexOwner()) !== user.id) unavailable();
    return readModelCatalog();
  })
  .post('/api/codex/login', async ({ request }) => {
    const user = await auth(request, ['admin']);
    if (!(await codexOwner())) {
      if ((await bridgeRequest('/status')).status !== 'disconnected')
        fail(409, 'Codex již obsahuje připojení bez přiřazeného vlastníka.');
      await sql`insert into local_codex_account (owner_user_id) values (${user.id}) on conflict do nothing`;
    }
    if ((await codexOwner()) !== user.id) unavailable();
    return bridgeRequest('/login', 'POST');
  })
  .post('/api/codex/logout', async ({ request }) => {
    const user = await auth(request, ['admin']);
    if ((await codexOwner()) !== user.id) unavailable();
    return bridgeRequest('/logout', 'POST');
  });
