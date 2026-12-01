import { Elysia } from 'elysia';
import { z } from 'zod';
import type { TransactionSql } from 'postgres';
import { sql, appendAudit, encryptSecret, lockRule } from '../../../packages/storage-postgres/src';

import { RuleSchema, SourceModeSchema } from '../../../packages/contracts/src';
import { capabilities } from '../../../packages/moderation-core/src';
import { TelegramAdapter } from '../../../packages/connectors/src';
import { auth } from './auth';
import { fail, parse, camel, sourceDTO, sourcesFor, uid } from './shared';

async function cancelSourceActions(
  tx: TransactionSql,
  tenantId: string,
  sourceId: string,
  actor: string,
) {
  // Running attempts are reconciled by their owner. No pending action regains
  // authority if the source is subsequently resumed or made more permissive.
  await tx`with invalidated as (
    update actions set status='cancelled',
      result=jsonb_build_object('status', 'cancelled', 'code', 'SOURCE_POLICY_RESTRICTED')
    where tenant_id=${tenantId} and source_id=${sourceId} and status in ('pending', 'approved')
    returning id, content_id
  ), updated_content as (
    update content c set status='cancelled' from invalidated a
    where c.id=a.content_id and c.tenant_id=${tenantId} and c.status in ('pending', 'approved')
  )
  insert into audit(id,tenant_id,content_id,event,actor,detail)
  select gen_random_uuid()::text, ${tenantId}, content_id, 'action.cancelled', ${actor},
    jsonb_build_object('actionId', id, 'code', 'SOURCE_POLICY_RESTRICTED')
  from invalidated`;
}

export const routes = new Elysia()
  .get('/api/sources', async ({ request }) => {
    const u = await auth(request);
    return {
      items: await sourcesFor(u.tenant_id),
      catalog: [
        {
          platform: 'Telegram',
          status: 'ready',
          note: 'Bot API adaptér; připojte vlastního bota a spravovanou skupinu.',
        },
        {
          platform: 'Facebook Pages',
          status: 'unsupported',
          note: 'Konektor zatím není připojitelný.',
        },
        {
          platform: 'Discord',
          status: 'unsupported',
          note: 'Gateway a oprávnění nejsou implementovány.',
        },
        {
          platform: 'Instagram',
          status: 'unsupported',
          note: 'Vyžaduje profesionální účet a schválený API přístup.',
        },
        {
          platform: 'WhatsApp',
          status: 'unsupported',
          note: 'Business API není obecný přístup do soukromých skupin.',
        },
        { platform: 'Reddit', status: 'unsupported', note: 'Vyžaduje ověřený API přístup.' },
      ],
    };
  })
  .patch('/api/sources/:id', async ({ request, params, body }) => {
    const u = await auth(request, ['admin']);
    const b = parse(SourceModeSchema, body);
    await sql.begin(async (tx) => {
      const [s] =
        await tx`select * from sources where id=${params.id} and tenant_id=${u.tenant_id} and archived_at is null for update`;
      if (!s) fail(404, 'Zdroj nenalezen.');
      const actions = b.automaticActions ?? s.automatic_actions;
      if (actions.some((a: string) => !capabilities(s.platform).includes(a)))
        fail(400, 'Zdroj nepodporuje požadovanou akci.');
      if (b.mode === 'automatic' && !actions.length)
        fail(400, 'Vyberte konkrétní automatické akce.');
      const [updated] =
        await tx`update sources set mode=${b.mode},automatic_actions=${tx.json(actions)},enabled=${b.enabled ?? s.enabled}
          where id=${s.id} and tenant_id=${u.tenant_id} returning policy_revision`;
      if (updated.policy_revision !== s.policy_revision)
        await cancelSourceActions(tx, u.tenant_id, s.id, u.id);
      await appendAudit(tx, u.tenant_id, 'source.configured', u.id, {
        sourceId: s.id,
        mode: b.mode,
        automaticActions: actions,
        enabled: b.enabled ?? s.enabled,
      });
    });
    return { ok: true };
  })
  .delete('/api/sources/:id', async ({ request, params }) => {
    const u = await auth(request, ['admin']);
    await sql.begin(async (tx) => {
      const rows =
        await tx`update sources set enabled=false where id=${params.id} and tenant_id=${u.tenant_id} and archived_at is null returning id`;
      if (!rows.length) fail(404, 'Zdroj nenalezen.');
      await cancelSourceActions(tx, u.tenant_id, params.id, u.id);
      await appendAudit(tx, u.tenant_id, 'source.disconnected', u.id, { sourceId: params.id });
    });
    return { ok: true };
  })
  .post('/api/sources/telegram', async ({ request, body }) => {
    const u = await auth(request, ['admin']);
    const b = parse(
      z
        .object({
          name: z.string().trim().min(1).max(120),
          token: z.string().regex(/^\d+:[A-Za-z0-9_-]{20,}$/),
          chatId: z.string().regex(/^-\d+$/),
        })
        .strict(),
      body,
    );
    const result = await new TelegramAdapter().verify(b.token, b.chatId);
    if (!result.verified) fail(400, 'Telegram oprávnění nebyla ověřena.');
    const [existing] =
      await sql`select id from sources where kind='live' and config->>'botId'=${String(result.botId)} and enabled=true`;
    if (existing)
      fail(409, 'Tento bot už je připojen. V pilotu používejte jednoho bota pro jednu skupinu.');
    const id = uid();
    const config = { ...result, tokenEncrypted: encryptSecret(b.token), offset: 0 };
    await sql`insert into sources(id,tenant_id,name,platform,kind,config) values(${id},${u.tenant_id},${b.name},'telegram','live',${sql.json(config)})`;
    await appendAudit(sql, u.tenant_id, 'source.connected', u.id, {
      sourceId: id,
      platform: 'telegram',
      chatId: b.chatId,
    });
    const [s] = await sql`select * from sources where id=${id}`;
    return { item: sourceDTO(s) };
  })
  .get('/api/rules', async ({ request }) => {
    const u = await auth(request);
    return {
      items: (
        await sql`select distinct on(id) * from rules where tenant_id=${u.tenant_id} and archived_at is null order by id,version desc`
      ).map(camel),
    };
  })
  .post('/api/rules', async ({ request, body }) => {
    const u = await auth(request, ['admin']);
    const b = parse(RuleSchema, body);
    const id = uid();
    await sql`insert into rules(id,tenant_id,version,name,categories,min_score,action,enabled) values(${id},${u.tenant_id},1,${b.name},${sql.json(b.categories)},${b.minScore},${b.action},${b.enabled})`;
    await appendAudit(sql, u.tenant_id, 'rule.created', u.id, { ruleId: id, version: 1, ...b });
    return { id, version: 1 };
  })
  .put('/api/rules/:id', async ({ request, params, body }) => {
    const u = await auth(request, ['admin']);
    const b = parse(RuleSchema, body);
    return await sql.begin(async (tx) => {
      await lockRule(tx, params.id);
      const [r] =
        await tx`select * from rules where id=${params.id} and tenant_id=${u.tenant_id} and archived_at is null order by version desc limit 1`;
      if (!r) fail(404, 'Pravidlo nenalezeno.');
      const version = r.version + 1;
      await tx`insert into rules(id,tenant_id,version,name,categories,min_score,action,enabled) values(${r.id},${u.tenant_id},${version},${b.name},${tx.json(b.categories)},${b.minScore},${b.action},${b.enabled})`;
      await appendAudit(tx, u.tenant_id, 'rule.updated', u.id, { ruleId: r.id, version, ...b });
      return { id: r.id, version };
    });
  });
