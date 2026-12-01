import { Elysia } from 'elysia';
import type postgres from 'postgres';
import { z } from 'zod';
import { sql, appendAudit } from '../../../packages/storage-postgres/src';

import { auth } from './auth';
import { fail, parse, camel, sourcesFor, uid } from './shared';

const ContentCursor = z
  .string()
  .max(512)
  .transform((value) => {
    const separator = value.indexOf('/');
    return separator < 0
      ? null
      : { createdAt: value.slice(0, separator), id: value.slice(separator + 1) };
  })
  .pipe(
    z.object({
      createdAt: z.iso.datetime({ precision: 6 }).refine((value) => !value.startsWith('0000-')),
      id: z.string().min(1).max(256),
    }),
  );
const ContentQuery = z.object({
  source: z.string().max(256).optional(),
  status: z.string().max(40).optional(),
  severity: z.coerce.number().min(0).max(10).optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(1000),
  cursor: ContentCursor.optional(),
});

const contentColumns = sql`
  c.id, c.tenant_id, c.source_id, c.external_id, c.revision, c.author, c.text, c.context,
  c.status, c.platform_state, c.classification, c.decision, c.created_at,
  s.name source_name, s.platform, s.kind, s.mode
`;
const contentFrom = sql`from content c join sources s on s.id = c.source_id and s.tenant_id = c.tenant_id`;

async function lockModerationContent(tx: postgres.TransactionSql, tenant: string, id: string) {
  // Source policy changes and the worker take locks in this same order.
  const [source] = await tx`
    select s.id, s.mode, s.enabled, s.kind, s.platform, s.policy_revision
    from sources s join content c on c.source_id = s.id and c.tenant_id = s.tenant_id
    where s.tenant_id = ${tenant} and c.id = ${id} and s.archived_at is null
    for update of s
  `;
  if (!source) fail(404, 'Obsah nenalezen.');
  const [content] = await tx`
    select id, source_id, external_id, revision, intake_mode, intake_policy_revision, platform_state
    from content
    where tenant_id = ${tenant} and id = ${id} and source_id = ${source.id}
    for update
  `;
  if (!content) fail(404, 'Obsah nenalezen.');
  return { source, content };
}

export const routes = new Elysia()
  .get('/api/dashboard', async ({ request }) => {
    const u = await auth(request);
    const [[metrics], recent, sources] = await Promise.all([
      sql`
        select count(*)::int total,
          count(*) filter (where status = 'pending')::int pending,
          count(*) filter (where status in ('review', 'failed'))::int review,
          (select count(*)::int from actions a join sources s on s.id=a.source_id and s.tenant_id=a.tenant_id
            where a.tenant_id = ${u.tenant_id} and a.status = 'succeeded' and s.archived_at is null) succeeded
        ${contentFrom} where c.tenant_id = ${u.tenant_id}
      `,
      sql`
        select ${contentColumns} ${contentFrom}
        where c.tenant_id = ${u.tenant_id}
        order by c.created_at desc, c.id desc limit 8
      `,
      sourcesFor(u.tenant_id),
    ]);
    return {
      metrics,
      recent: recent.map(camel),
      sources,
    };
  })
  .get('/api/content', async ({ request, query }) => {
    const u = await auth(request);
    const { source, status, severity, limit, cursor } = parse(ContentQuery, query);
    // Keep the timestamp as text across the JS boundary so cursors retain microseconds.
    const [rows, sources] = await Promise.all([
      sql`
        select ${contentColumns},
          to_char(c.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') cursor_created_at
        ${contentFrom}
        where c.tenant_id = ${u.tenant_id}
          ${source ? sql`and c.source_id = ${source}` : sql``}
          ${status ? sql`and c.status = ${status}` : sql``}
          ${
            severity
              ? sql`and jsonb_typeof(c.classification->'score') = 'number'
                  and c.classification->'score' >= to_jsonb(${severity}::numeric)`
              : sql``
          }
          ${
            cursor
              ? sql`and (c.created_at, c.id) < (${cursor.createdAt}::text::timestamptz, ${cursor.id})`
              : sql``
          }
        order by c.created_at desc, c.id desc
        limit ${limit + 1}
      `,
      sourcesFor(u.tenant_id),
    ]);
    const last = rows.length > limit ? rows[limit - 1] : undefined;
    return {
      items: rows.slice(0, limit).map(({ cursor_created_at: _cursor, ...item }) => camel(item)),
      sources,
      nextCursor: last ? `${last.cursor_created_at}/${last.id}` : null,
    };
  })
  .get('/api/content/:id', async ({ request, params }) => {
    const u = await auth(request);
    const [item] = await sql`
      select ${contentColumns} ${contentFrom}
      where c.tenant_id = ${u.tenant_id} and c.id = ${params.id}
    `;
    if (!item) fail(404, 'Obsah nenalezen.');
    return {
      item: camel(item),
      actions: (
        await sql`select * from actions where tenant_id=${u.tenant_id} and content_id=${params.id} order by created_at`
      ).map(camel),
      audit: (
        await sql`select * from audit where tenant_id=${u.tenant_id} and content_id=${params.id} order by created_at`
      ).map(camel),
    };
  })
  // Lock source, content and action so two moderators cannot approve twice.
  // The worker independently rechecks these invariants before provider I/O.
  .post('/api/content/:id/review', async ({ request, params, body }) => {
    const u = await auth(request, ['admin', 'moderator']);
    const b = parse(z.object({ decision: z.enum(['approve', 'reject']) }), body);
    await sql.begin(async (tx) => {
      const { source, content: c } = await lockModerationContent(tx, u.tenant_id, params.id);
      const [a] =
        await tx`select * from actions where content_id=${c.id} and tenant_id=${u.tenant_id} and status='pending' for update`;
      if (!a) fail(409, 'Návrh již není dostupný ke schválení.');
      const [rule] =
        await tx`select * from rules where id=${a.rule_id} and tenant_id=${u.tenant_id} and archived_at is null order by version desc limit 1`;
      const [latest] =
        await tx`select max(revision)::int revision from content where source_id=${c.source_id} and external_id=${c.external_id}`;
      if (
        a.content_revision !== c.revision ||
        latest!.revision !== c.revision ||
        rule?.version !== a.rule_version ||
        !rule.enabled
      )
        fail(409, 'Návrh je zastaralý. Vyhodnoťte aktuální revizi.');
      if (b.decision === 'approve') {
        if (!source.enabled || source.mode === 'observe')
          fail(409, 'Sledovaný nebo pozastavený zdroj nepovoluje zásah.');
        if (
          c.intake_mode === 'observe' ||
          ((source.kind === 'live' || c.intake_policy_revision !== null) &&
            c.intake_policy_revision !== source.policy_revision)
        )
          fail(409, 'Při přijetí zprávy platilo jiné nastavení zdroje.');
      }
      const status = b.decision === 'approve' ? 'approved' : 'rejected';
      await tx`update actions set status=${status},approved_by=${u.id} where id=${a.id}`;
      await tx`update content set status=${status} where id=${c.id}`;
      await appendAudit(
        tx,
        u.tenant_id,
        'action.' + status,
        u.id,
        { actionId: a.id, action: a.action, ruleVersion: a.rule_version },
        c.id,
      );
      if (status === 'approved')
        await tx`insert into jobs(id,tenant_id,content_id,kind,payload) values(${uid()},${u.tenant_id},${c.id},'execute',${tx.json({ actionId: a.id })}) on conflict(content_id,kind) do update set status='queued',attempts=0,available_at=now(),payload=excluded.payload`;
    });
    return { ok: true };
  });
