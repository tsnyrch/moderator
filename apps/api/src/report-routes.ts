import { Elysia } from 'elysia';

import { sql } from '../../../packages/storage-postgres/src';

import { auth } from './auth';
import { camel } from './shared';

const visibleAudit = sql`
  from audit a
  left join content c on c.id=a.content_id and c.tenant_id=a.tenant_id
  left join sources s on s.id=c.source_id and s.tenant_id=a.tenant_id
  where s.archived_at is null and a.event not in ('demo.import','demo.reset')
    and not exists (
      select from sources previous where previous.id=a.detail->>'sourceId'
        and previous.tenant_id=a.tenant_id and previous.archived_at is not null
    )
`;

export const routes = new Elysia()
  .get('/api/audit', async ({ request }) => {
    const u = await auth(request);
    return {
      items: (
        await sql`select a.* ${visibleAudit}
          and a.tenant_id=${u.tenant_id} order by a.created_at desc limit 1000`
      ).map(camel),
    };
  })
  .get('/api/audit/export', async ({ request, set }) => {
    const u = await auth(request);
    set.headers['content-disposition'] = 'attachment; filename="talkwarden-audit.json"';
    return {
      exportedAt: new Date().toISOString(),
      items: (
        await sql`select a.*,c.text quote,c.author,c.external_id,c.revision,c.classification,c.decision,s.platform,s.name source_name
          ${visibleAudit} and a.tenant_id=${u.tenant_id} order by a.created_at`
      ).map(camel),
    };
  })
  .get('/api/digest', async ({ request }) => {
    const u = await auth(request);
    const recommendations = await sql`
      select c.author, s.name source_name, count(*)::int count,
        array_agg(c.text order by c.created_at desc, c.id desc) quotes
      from content c join sources s on s.id = c.source_id and s.tenant_id = c.tenant_id
      where c.tenant_id = ${u.tenant_id} and s.kind = 'live' and s.archived_at is null
        and c.created_at > now() - interval '24 hours'
        and jsonb_typeof(c.classification->'score') = 'number'
        and c.classification->'score' >= '5'::jsonb
        and jsonb_typeof(c.classification->'confidence') = 'number'
        and c.classification->'confidence' >= '0.8'::jsonb
      group by c.source_id, s.name, c.author
      having count(*) >= 2
      order by max(c.created_at) desc, c.source_id, c.author
    `;
    const [counts] = await sql`
      select (
        select count(*)::int
        from content c join sources s on s.id = c.source_id and s.tenant_id = c.tenant_id
        where c.tenant_id = ${u.tenant_id} and s.kind = 'live' and s.archived_at is null
          and c.created_at > now() - interval '24 hours'
      ) total,
        count(*) filter (where a.status = 'succeeded')::int succeeded,
        count(*) filter (where a.status = 'pending')::int pending,
        count(*) filter (where a.status in ('failed', 'unknown'))::int failed
      from actions a join sources s on s.id = a.source_id and s.tenant_id = a.tenant_id
      where a.tenant_id = ${u.tenant_id} and s.kind = 'live' and s.archived_at is null
        and a.created_at > now() - interval '24 hours'
    `;
    return {
      date: new Date().toISOString().slice(0, 10),
      counts,
      recommendations: recommendations.map(camel),
      note: 'Náhled bez odesílání. Doporučení k ručnímu prověření; nejde o automatickou blokaci.',
    };
  });
