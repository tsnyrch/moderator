import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { sql } from '../../../packages/storage-postgres/src';
import { app } from './index';

const suite = process.env.INTEGRATION_TESTS === '1' ? describe : describe.skip;

suite('Inbox over a large tenant backlog', () => {
  const tenant = `inbox-test-${crypto.randomUUID()}`;
  const foreignTenant = `${tenant}-foreign`;
  const source = `${tenant}-source`;
  const secondSource = `${tenant}-second-source`;
  const foreignSource = `${foreignTenant}-source`;
  const user = crypto.randomUUID();
  const sessionId = crypto.randomUUID();
  const foreignId = `${foreignTenant}-message`;
  const olderRows = [
    { id: `${tenant}-old-b`, text: 'Older B' },
    { id: `${tenant}-old-a`, text: 'Older A' },
    { id: `${tenant}-old-c`, text: 'Older C' },
  ] as const;

  function get(path: string) {
    return app.handle(
      new Request(`http://localhost:3000/api${path}`, {
        headers: { cookie: `tw_session=${sessionId}`, 'X-Project-Id': tenant },
      }),
    );
  }

  async function page(query: URLSearchParams) {
    const response = await get(`/content?${query}`);
    expect(response.status).toBe(200);
    return (await response.json()) as {
      items: { id: string }[];
      sources: { id: string }[];
      nextCursor: string | null;
    };
  }

  beforeAll(async () => {
    await sql.begin(async (tx) => {
      await tx`insert into projects(id,name) values (${tenant},'Inbox fixture'),(${foreignTenant},'Foreign inbox fixture')`;
      await tx`
        insert into users (id, email, password_hash)
        values (${user}, ${`${user}@test.invalid`}, 'unused')
      `;
      await tx`insert into project_memberships(project_id,user_id,role) values (${tenant},${user},'moderator')`;
      await tx`
        insert into sessions (id, user_id, csrf, expires_at)
        values (${sessionId}, ${user}, ${crypto.randomUUID()}, now() + interval '1 hour')
      `;
      await tx`
        insert into sources (id, tenant_id, name, platform, kind) values
        (${source}, ${tenant}, 'Inbox fixture', 'telegram', 'live'),
        (${secondSource}, ${tenant}, 'Inbox alternate fixture', 'telegram', 'live'),
        (${foreignSource}, ${foreignTenant}, 'Foreign inbox fixture', 'telegram', 'live')
      `;
      await tx`
        insert into content (id, tenant_id, source_id, external_id, author, text, status, created_at)
        select id, ${tenant}, ${source}, id, 'Other author', 'Newer content', 'observed', now()
        from (select ${tenant}::text || '-bulk-' || n as id from generate_series(1, 1001) n) bulk
      `;
      await tx`
        insert into content
          (id, tenant_id, source_id, external_id, author, text, status, classification, created_at)
        select id, tenant_id, source_id, id, 'Repeat fixture author', text, 'pending',
          jsonb_build_object('score', score::int, 'confidence', 0.9),
          date_trunc('milliseconds', now()) - interval '2 hours' + microseconds::int * interval '1 microsecond'
        from (values
          (${olderRows[0].id}, ${tenant}, ${source}, ${olderRows[0].text}, 8, 5),
          (${olderRows[1].id}, ${tenant}, ${source}, ${olderRows[1].text}, 8, 5),
          (${olderRows[2].id}, ${tenant}, ${source}, ${olderRows[2].text}, 8, 4),
          (${`${tenant}-low`}, ${tenant}, ${source}, 'Below threshold', 3, 8),
          (${`${tenant}-other-source`}, ${tenant}, ${secondSource}, 'Other source', 8, 8),
          (${foreignId}, ${foreignTenant}, ${foreignSource}, 'Foreign message', 8, 8)
        ) messages (id, tenant_id, source_id, text, score, microseconds)
      `;
    });
  });

  afterAll(async () => {
    await sql.begin(async (tx) => {
      await tx`delete from content where tenant_id in (${tenant}, ${foreignTenant})`;
      await tx`delete from sources where tenant_id in (${tenant}, ${foreignTenant})`;
      await tx`delete from projects where id in (${tenant}, ${foreignTenant})`;
      await tx`delete from users where id = ${user}`;
    });
  });

  test('applies source, state and severity filters before paging and preserves exact order', async () => {
    const query = new URLSearchParams({ source, status: 'pending', severity: '7', limit: '1' });
    for (const expected of olderRows) {
      const result = await page(query);
      expect(result.items.map((item) => item.id)).toEqual([expected.id]);
      expect(result.items[0]).not.toHaveProperty('cursorCreatedAt');
      expect(result.sources.map((item) => item.id).sort()).toEqual([source, secondSource].sort());
      if (expected === olderRows.at(-1)) expect(result.nextCursor).toBeNull();
      else expect(result.nextCursor).toEqual(expect.any(String));
      if (result.nextCursor) query.set('cursor', result.nextCursor);
    }

    const first = await page(new URLSearchParams());
    expect(first.items).toHaveLength(1000);
    expect(first.nextCursor).toEqual(expect.any(String));
    expect(first.items.some((item) => item.id === olderRows[0].id)).toBe(false);
    const remaining = await page(new URLSearchParams({ cursor: first.nextCursor ?? '' }));
    expect(remaining.items.map((item) => item.id)).toContain(olderRows[0].id);
    expect(remaining.nextCursor).toBeNull();

    const foreign = await page(new URLSearchParams({ source: foreignSource }));
    expect(foreign.items).toEqual([]);
    expect((await get('/content?cursor=bad')).status).toBe(400);
    expect((await get('/content?limit=1001')).status).toBe(400);
  });

  test('direct detail opens older content and refuses a foreign ID', async () => {
    const id = olderRows[2].id;
    const response = await get(`/content/${id}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ item: { id, status: 'pending' } });
    expect((await get(`/content/${foreignId}`)).status).toBe(404);
  });

  test('dashboard totals and digest include eligible older content', async () => {
    const dashboard = await get('/dashboard');
    expect(dashboard.status).toBe(200);
    expect(await dashboard.json()).toMatchObject({ metrics: { total: 1006, pending: 5 } });

    const digest = await get('/digest');
    expect(digest.status).toBe(200);
    expect(await digest.json()).toMatchObject({
      counts: { total: 1006, succeeded: 0, pending: 0, failed: 0 },
      recommendations: [
        {
          author: 'Repeat fixture author',
          sourceName: 'Inbox fixture',
          count: 3,
          quotes: olderRows.map((entry) => entry.text),
        },
      ],
    });
  });
});
