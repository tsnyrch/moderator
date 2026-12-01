import { beforeAll, afterAll, describe, test, expect } from 'bun:test';
import { app } from './index';
import { sql } from '../../../packages/storage-postgres/src';

// A dedicated tenant namespace keeps the running demo and live sources untouched.
const suite = process.env.INTEGRATION_TESTS === '1' ? describe : describe.skip;
suite('HTTP authorization and durable moderation contracts', () => {
  const tenant = 'api-test-' + crypto.randomUUID();
  const otherTenant = tenant + '-other';
  const source = tenant + '-source';
  const otherSource = otherTenant + '-source';
  const archived = tenant + '-archived';
  const rule = tenant + '-rule';
  const password = 'Integration-only-password!';
  const origin = process.env.UI_ORIGIN ?? 'http://localhost:19100';
  const createdProjects = new Set<string>();
  const fixtures = [
    [tenant, ['admin', 'moderator', 'viewer']],
    [otherTenant, ['admin']],
  ] as const;
  type Session = { cookie: string; csrf: string; project: string };
  let admin: Session, viewer: Session, moderator: Session, other: Session;
  async function request(
    path: string,
    method = 'GET',
    body?: unknown,
    session?: Session,
    csrf = true,
  ) {
    return app.handle(
      new Request('http://localhost:3000/api' + path, {
        method,
        headers: {
          origin,
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(session
            ? {
                cookie: session.cookie,
                'X-Project-Id': session.project,
                ...(csrf ? { 'x-csrf-token': session.csrf } : {}),
              }
            : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
  }
  async function login(role: string, scope = tenant) {
    const r = await request('/auth/login', 'POST', {
      email: role + '@' + scope + '.test',
      password,
    });
    expect(r.status).toBe(200);
    const data = (await r.json()) as { csrf: string };
    return { cookie: r.headers.get('set-cookie')!.split(';')[0]!, csrf: data.csrf, project: scope };
  }
  beforeAll(async () => {
    const hash = await Bun.password.hash(password, { algorithm: 'argon2id' });
    await sql.begin(async (tx) => {
      for (const [scope, roles] of fixtures) {
        await tx`insert into projects(id,name) values(${scope},${scope})`;
        await tx`insert into settings(tenant_id) values(${scope})`;
        for (const role of roles) {
          const id = `${scope}-${role}`;
          await tx`insert into users(id,email,password_hash) values(${id},${role + '@' + scope + '.test'},${hash})`;
          await tx`insert into project_memberships(project_id,user_id,role) values(${scope},${id},${role})`;
        }
        await tx`insert into sources(id,tenant_id,name,platform,kind,mode) values(${scope + '-source'},${scope},'Isolated integration source','telegram','demo','approval')`;
      }
      await tx`insert into project_memberships(project_id,user_id,role) values(${otherTenant},${tenant + '-admin'},'viewer')`;
      await tx`insert into sources(id,tenant_id,name,platform,kind,enabled,archived_at) values(${archived},${tenant},'Archived source','telegram','demo',false,now())`;
      await tx`update sources set config='{"tokenEncrypted":"integration-fixture-secret"}' where id=${source}`;
      await tx`insert into rules(id,tenant_id,version,name,categories,min_score,action,enabled) values(${rule},${tenant},1,'Test spam rule','["spam"]',5,'delete',true)`;
    });
    admin = await login('admin');
    moderator = await login('moderator');
    viewer = await login('viewer');
    other = await login('admin', otherTenant);
  });
  afterAll(async () => {
    await sql.begin(async (tx) => {
      for (const scope of [tenant, otherTenant, ...createdProjects]) {
        await tx`delete from content where tenant_id=${scope}`;
        await tx`delete from audit where tenant_id=${scope}`;
        await tx`delete from sources where tenant_id=${scope}`;
        await tx`delete from rules where tenant_id=${scope}`;
        await tx`delete from settings where tenant_id=${scope}`;
        await tx`delete from projects where id=${scope}`;
      }
      for (const [scope, roles] of fixtures)
        for (const role of roles) await tx`delete from users where id=${`${scope}-${role}`}`;
    });
  });
  test('anonymous access and forged CSRF are rejected', async () => {
    expect((await request('/sources')).status).toBe(401);
    expect((await request('/rules', 'POST', {}, admin, false)).status).toBe(403);
    const bad = await app.handle(
      new Request('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: { origin: 'https://attacker.invalid', 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'admin@' + tenant + '.test', password }),
      }),
    );
    expect(bad.status).toBe(403);
  });
  test('viewer cannot mutate and moderator cannot change source policy', async () => {
    expect((await request('/rules', 'POST', {}, viewer)).status).toBe(403);
    expect(
      (
        await request(
          '/sources/' + source,
          'PATCH',
          { mode: 'automatic', automaticActions: ['delete'] },
          moderator,
        )
      ).status,
    ).toBe(403);
  });
  test('source lists and writes cannot cross tenant boundaries', async () => {
    const r = await request('/sources', 'GET', undefined, admin);
    const data = (await r.json()) as { items: { id: string }[] };
    expect(data.items.map((s) => s.id)).toEqual([source]);
    expect(
      (await request('/sources/' + otherSource, 'PATCH', { mode: 'observe' }, admin)).status,
    ).toBe(404);
    expect(
      (await request('/sources', 'GET', undefined, { ...other, project: tenant })).status,
    ).toBe(403);
  });
  test('source listings omit archived sources and provider credentials', async () => {
    const dto = await (await request('/sources', 'GET', undefined, admin)).text();
    expect(dto).toContain(source);
    expect(dto).not.toContain(archived);
    expect(dto).not.toContain('tokenEncrypted');
    expect(dto).not.toContain('integration-fixture-secret');
    expect(dto).not.toContain('"config"');
    expect((await request('/demo/import', 'POST', {}, admin)).status).toBe(404);
  });
  test('project roles follow membership of the same account and creation grants admin access', async () => {
    const overview = await request('/projects', 'GET', undefined, admin);
    expect(overview.status).toBe(200);
    const list = (await overview.json()) as { items: { id: string; role: string }[] };
    expect(list.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: tenant, role: 'admin' }),
        expect.objectContaining({ id: otherTenant, role: 'viewer' }),
      ]),
    );
    const asViewer = { ...admin, project: otherTenant };
    const sources = await request('/sources', 'GET', undefined, asViewer);
    expect(sources.status).toBe(200);
    expect((await sources.json()) as unknown).toMatchObject({ items: [{ id: otherSource }] });
    expect(
      (await request(`/sources/${otherSource}`, 'PATCH', { mode: 'observe' }, asViewer)).status,
    ).toBe(403);

    const created = await request('/projects', 'POST', { name: 'Separate test project' }, admin);
    expect(created.status).toBe(200);
    const { item } = (await created.json()) as { item: { id: string; name: string; role: string } };
    createdProjects.add(item.id);
    expect(item).toMatchObject({ name: 'Separate test project', role: 'admin' });
    const selected = { ...admin, project: item.id };
    const newSources = await request('/sources', 'GET', undefined, selected);
    expect(newSources.status).toBe(200);
    expect(await newSources.json()).toMatchObject({ items: [] });
    expect((await request('/settings', 'PUT', { classifier: 'off' }, selected)).status).toBe(200);
    expect(
      (await request('/sources', 'GET', undefined, { ...other, project: item.id })).status,
    ).toBe(403);
  });
  test('capability guard rejects hide on Telegram and automatic without explicit action', async () => {
    expect(
      (
        await request(
          '/sources/' + source,
          'PATCH',
          { mode: 'automatic', automaticActions: ['hide'] },
          admin,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await request(
          '/sources/' + source,
          'PATCH',
          { mode: 'automatic', automaticActions: [] },
          admin,
        )
      ).status,
    ).toBe(400);
  });
  test('project administrators can add and revoke an existing account without changing other memberships', async () => {
    const created = await request('/projects', 'POST', { name: 'Membership lifecycle' }, admin);
    expect(created.status).toBe(200);
    const { item } = (await created.json()) as { item: { id: string } };
    createdProjects.add(item.id);
    const projectAdmin = { ...admin, project: item.id };
    const secondAccount = { ...other, project: item.id };
    const email = 'admin@' + otherTenant + '.test';

    expect((await request('/sources', 'GET', undefined, secondAccount)).status).toBe(403);
    expect(
      (await request('/project/members', 'PUT', { email, role: 'viewer' }, projectAdmin)).status,
    ).toBe(200);
    expect((await request('/sources', 'GET', undefined, secondAccount)).status).toBe(200);
    expect((await request('/project/members', 'GET', undefined, secondAccount)).status).toBe(403);
    expect(
      (
        await request(
          '/project/members/' + otherTenant + '-admin',
          'DELETE',
          undefined,
          projectAdmin,
        )
      ).status,
    ).toBe(200);
    expect((await request('/sources', 'GET', undefined, secondAccount)).status).toBe(403);
    expect((await request('/project/members', 'GET', undefined, other)).status).toBe(200);
  });
  test('rules reject executable payload and preserve immutable versions', async () => {
    const body = {
      name: 'Updated test rule',
      categories: ['spam'],
      minScore: 6,
      action: 'delete',
      enabled: true,
    };
    expect(
      (await request('/rules/' + rule, 'PUT', { ...body, javascript: 'return true' }, admin))
        .status,
    ).toBe(400);
    expect((await request('/rules/' + rule, 'PUT', body, admin)).status).toBe(200);
    const versions =
      await sql`select version,min_score from rules where id=${rule} order by version`;
    expect(versions.map((r) => [r.version, r.min_score])).toEqual([
      [1, 5],
      [2, 6],
    ]);
  });
  async function pending(version: number, revision = 1, sourceId = source) {
    const id = crypto.randomUUID();
    await sql.begin(async (tx) => {
      await tx`insert into content(id,tenant_id,source_id,external_id,revision,author,text,status) values(${id},${tenant},${sourceId},${id},${revision},'Fixture author','FREE MONEY spam','pending')`;
      await tx`insert into actions(id,tenant_id,content_id,source_id,action,rule_id,rule_version,content_revision,status) values(${crypto.randomUUID()},${tenant},${id},${sourceId},'delete',${rule},${version},${revision},'pending')`;
    });
    return id;
  }
  test('stale rule and content revisions cannot be approved', async () => {
    const staleRule = await pending(1);
    expect(
      (await request('/content/' + staleRule + '/review', 'POST', { decision: 'approve' }, admin))
        .status,
    ).toBe(409);
    const staleContent = await pending(2);
    await sql`insert into content(id,tenant_id,source_id,external_id,revision,author,text) values(${crypto.randomUUID()},${tenant},${source},${staleContent},2,'Fixture author','Edited to a benign message')`;
    expect(
      (
        await request(
          '/content/' + staleContent + '/review',
          'POST',
          { decision: 'approve' },
          admin,
        )
      ).status,
    ).toBe(409);
  });
  test('approval is one transaction and duplicate review cannot enqueue twice', async () => {
    const id = await pending(2);
    expect((await request('/content/' + id, 'GET', undefined, other)).status).toBe(404);
    expect(
      (await request('/content/' + id + '/review', 'POST', { decision: 'approve' }, moderator))
        .status,
    ).toBe(200);
    expect(
      (await request('/content/' + id + '/review', 'POST', { decision: 'approve' }, moderator))
        .status,
    ).toBe(409);
    const [count] =
      await sql`select count(*)::int n from jobs where content_id=${id} and kind='execute'`;
    expect(count!.n).toBe(1);
    const events =
      await sql`select * from audit where content_id=${id} and event='action.approved'`;
    expect(events).toHaveLength(1);
  });
  test('rejection creates no execute job and Telegram offers no fake undo', async () => {
    const id = await pending(2);
    expect(
      (await request('/content/' + id + '/review', 'POST', { decision: 'reject' }, moderator))
        .status,
    ).toBe(200);
    expect(await sql`select * from jobs where content_id=${id} and kind='execute'`).toHaveLength(0);
    expect((await request('/content/' + id + '/undo', 'POST', {}, moderator)).status).toBe(404);
  });
  test('restricting a source cancels waiting actions and resuming cannot restore them', async () => {
    const sourceId = crypto.randomUUID();
    await sql`insert into sources(id,tenant_id,name,platform,kind,mode)
      values(${sourceId},${tenant},'Restricted source','telegram','demo','approval')`;
    const waiting = await pending(2, 1, sourceId);
    const approved = await pending(2, 1, sourceId);
    await sql.begin(async (tx) => {
      await tx`update content set status='approved' where id=${approved}`;
      await tx`update actions set status='approved', approved_by=${tenant + '-moderator'} where content_id=${approved}`;
    });

    for (const mode of ['observe', 'approval']) {
      expect((await request('/sources/' + sourceId, 'PATCH', { mode }, admin)).status).toBe(200);
    }
    const invalidated =
      await sql`select a.status, c.status as content_status, a.result->>'code' as code
      from actions a join content c on c.id=a.content_id and c.tenant_id=a.tenant_id
      where a.tenant_id=${tenant} and a.source_id=${sourceId}`;
    const cancelled = {
      status: 'cancelled',
      content_status: 'cancelled',
      code: 'SOURCE_POLICY_RESTRICTED',
    };
    expect([...invalidated]).toEqual([cancelled, cancelled]);
    expect(
      await sql`select id from audit where tenant_id=${tenant} and event='action.cancelled'
      and content_id in (${waiting}, ${approved})`,
    ).toHaveLength(2);
    expect(
      (await request('/content/' + waiting + '/review', 'POST', { decision: 'approve' }, moderator))
        .status,
    ).toBe(409);
  });

  test('personal subscription cannot be enabled or disconnected by a different account', async () => {
    expect((await request('/settings', 'PUT', { classifier: 'codex' }, other)).status).toBe(403);
    expect((await request('/codex/logout', 'POST', {}, other)).status).toBe(403);
  });
  test('settings return selected model, preserve omission and reset explicit null in own tenant', async () => {
    await sql`update settings set model='fixture-model' where tenant_id=${tenant}`;
    const response = await request('/settings', 'GET', undefined, admin);
    expect(response.status).toBe(200);
    expect(((await response.json()) as { model: string | null }).model).toBe('fixture-model');
    expect((await request('/settings', 'PUT', { classifier: 'off' }, admin)).status).toBe(200);
    const [preserved] = await sql`select model from settings where tenant_id=${tenant}`;
    expect(preserved.model).toBe('fixture-model');
    expect(
      (await request('/settings', 'PUT', { classifier: 'off', model: null }, admin)).status,
    ).toBe(200);
    const [reset] = await sql`select model from settings where tenant_id=${tenant}`;
    expect(reset.model).toBeNull();
  });

  test('personal model catalog is limited to the account owner with project admin access', async () => {
    expect((await request('/codex/models')).status).toBe(401);
    expect((await request('/codex/models', 'GET', undefined, viewer)).status).toBe(403);
    expect((await request('/codex/models', 'GET', undefined, admin)).status).toBe(403);
    expect(
      (await request('/settings', 'PUT', { classifier: 'off', model: 'fixture-model' }, admin))
        .status,
    ).toBe(403);
  });
});
