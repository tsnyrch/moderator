import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { sql } from '../../../packages/storage-postgres/src';
import { app } from './index';

const suite = process.env.INTEGRATION_TESTS === '1' ? describe : describe.skip;
// Exercise the runnable queue only against a disposable database with no worker or Codex owner.
const queueTest = process.env.RECOVERY_QUEUE_FIXTURES === '1' ? test : test.skip;

suite('Revision-scoped operator recovery', () => {
  const project = `recovery-${crypto.randomUUID()}`;
  const foreignProject = `${project}-foreign`;
  const sourceId = (key: string) => `${project}-source-${key}`;
  const messageId = (key: string) => `${project}-content-${key}`;
  const actionId = (key: string) => `${project}-action-${key}`;
  const jobId = (key: string) => `${project}-job-${key}`;
  const rule = `${project}-rule`;
  const moderator = { user: crypto.randomUUID(), session: crypto.randomUUID(), role: 'moderator' };
  const viewer = { user: crypto.randomUUID(), session: crypto.randomUUID(), role: 'viewer' };
  const codexOwner = crypto.randomUUID();
  const csrf = crypto.randomUUID();

  function request(
    key: string,
    operation = 'recovery',
    {
      actor = moderator,
      token = csrf,
      body,
    }: {
      actor?: typeof moderator;
      token?: string;
      body?: unknown;
    } = {},
  ) {
    return app.handle(
      new Request(`http://localhost:3000/api/content/${messageId(key)}/${operation}`, {
        method: operation === 'recovery' ? 'GET' : 'POST',
        headers: {
          cookie: `tw_session=${actor.session}`,
          'x-project-id': project,
          'x-csrf-token': token,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  }

  beforeAll(async () => {
    await sql.begin(async (tx) => {
      await tx`insert into projects(id,name) values(${project},'Recovery fixture'),(${foreignProject},'Foreign fixture')`;
      await tx`insert into settings(tenant_id) values(${project})`;
      for (const actor of [moderator, viewer]) {
        await tx`insert into users(id,email,password_hash) values(${actor.user},${`${actor.user}@test.invalid`},'unused')`;
        await tx`insert into sessions(id,user_id,csrf,expires_at) values(${actor.session},${actor.user},${csrf},now()+interval '1 hour')`;
        await tx`insert into project_memberships(project_id,user_id,role) values(${project},${actor.user},${actor.role})`;
      }
      await tx`
        insert into sources(id,tenant_id,name,platform,kind,enabled,archived_at,mode,automatic_actions) values
          (${sourceId('live')},${project},'Live fixture Telegram','telegram','live',true,null,'automatic','["delete"]'),
          (${sourceId('paused')},${project},'Paused Telegram','telegram','live',false,null,'observe','[]'),
          (${sourceId('archived')},${project},'Archived Telegram','telegram','live',false,now(),'observe','[]'),
          (${sourceId('demo')},${project},'Demo Telegram','telegram','demo',true,null,'observe','[]'),
          (${sourceId('foreign')},${foreignProject},'Foreign Telegram','telegram','live',true,null,'observe','[]')
      `;
      await tx`insert into rules(id,tenant_id,version,name,categories,min_score,action)
        values(${rule},${project},1,'Fixture rule','["spam"]',5,'delete')`;

      for (const item of [
        { key: 'failed', source: 'live' },
        { key: 'stale', source: 'live', externalId: 'edited-classification' },
        { key: 'stale-new', source: 'live', externalId: 'edited-classification', revision: 2 },
        { key: 'paused', source: 'paused' },
        { key: 'archived', source: 'archived' },
        { key: 'demo', source: 'demo' },
        { key: 'foreign', source: 'foreign', tenant: foreignProject },
        { key: 'unknown', source: 'paused', unknown: true },
        { key: 'unknown-stale', source: 'live', externalId: 'edited-deletion', unknown: true },
        { key: 'unknown-stale-new', source: 'live', externalId: 'edited-deletion', revision: 2 },
      ]) {
        const tenant = item.tenant ?? project;
        const id = messageId(item.key);
        await tx`
          insert into content(id,tenant_id,source_id,external_id,revision,author,text,status)
          values(${id},${tenant},${sourceId(item.source)},${item.externalId ?? item.key},
            ${item.revision ?? 1},'Fixture author','Synthetic recovery fixture',${item.unknown ? 'unknown' : 'review'})
        `;
        if (item.unknown) {
          const action = actionId(item.key);
          await tx`
            insert into actions(id,tenant_id,content_id,source_id,action,rule_id,rule_version,content_revision,status,result)
            values(${action},${tenant},${id},${sourceId(item.source)},'delete',${rule},1,1,'unknown',
              '{"status":"unknown","code":"PROVIDER_TIMEOUT"}')
          `;
          await tx`
            insert into jobs(id,tenant_id,content_id,kind,status,attempts,payload)
            values(${jobId(item.key)},${tenant},${id},'execute','unknown',1,${tx.json({ actionId: action })})
          `;
        } else if (!item.revision) {
          await tx`
            insert into jobs(id,tenant_id,content_id,kind,status,attempts,lease_owner,lease_until,last_error)
            values(${jobId(item.key)},${tenant},${id},'classify','failed',3,'old-worker',now(),'WORKFLOW_FAILED')
          `;
        }
      }
    });
  });

  afterAll(async () => {
    await sql.begin(async (tx) => {
      await tx`delete from audit where tenant_id in (${project},${foreignProject})`;
      await tx`delete from content where tenant_id in (${project},${foreignProject})`;
      await tx`delete from rules where tenant_id=${project}`;
      await tx`delete from sources where tenant_id in (${project},${foreignProject})`;
      await tx`delete from settings where tenant_id=${project}`;
      await tx`delete from projects where id in (${project},${foreignProject})`;
      await tx`delete from users where id in (${moderator.user},${viewer.user},${codexOwner})`;
    });
  });

  test('blocks retries outside eligible failed classifications and current project scope', async () => {
    const failed = await request('failed');
    expect(failed.status).toBe(200);
    expect(await failed.json()).toEqual({
      canRetryClassification: false,
      classificationFailure: 'Vyhodnocení zprávy se nepodařilo dokončit.',
      classificationRetryReason: 'Projekt nemá zapnutý klasifikátor Codex.',
      unknownDeletion: null,
    });
    for (const item of ['failed', 'paused', 'stale', 'demo', 'unknown'])
      expect((await request(item, 'retry-classification')).status).toBe(409);
    for (const item of ['foreign', 'archived'])
      expect((await request(item, 'retry-classification')).status).toBe(404);
    expect((await request('failed', 'retry-classification', { actor: viewer })).status).toBe(403);
    expect((await request('failed', 'retry-classification', { token: 'forged' })).status).toBe(403);
    const [job] = await sql`select status,attempts from jobs where id=${jobId('failed')}`;
    expect(job).toEqual({ status: 'failed', attempts: 3 });
  });

  test('viewers see a safe failure explanation without raw provider details or retry controls', async () => {
    const failure = (code: string) =>
      sql`update jobs set last_error=${code} where id=${jobId('failed')}`;
    await failure('CODEX_REQUEST_TIMEOUT');
    const timeout = await request('failed', 'recovery', { actor: viewer });
    expect(timeout.status).toBe(200);
    expect(await timeout.json()).toEqual({
      canRetryClassification: false,
      classificationFailure: 'Codex neodpověděl včas.',
      classificationRetryReason: null,
      unknownDeletion: null,
    });
    await failure('sensitive legacy fixture error details');
    const legacy = await request('failed', 'recovery', { actor: viewer });
    expect(await legacy.json()).toMatchObject({
      classificationFailure: 'Vyhodnocení zprávy se nepodařilo dokončit.',
    });
  });

  test('records and corrects observations without changing the unknown provider outcome', async () => {
    const body = { actionId: actionId('unknown'), status: 'still_visible' };
    const initial = await request('unknown');
    expect(await initial.json()).toMatchObject({
      unknownDeletion: { actionId: body.actionId, canRecordVerification: true, verification: null },
    });
    expect((await request('unknown', 'verify-deletion', { body, actor: viewer })).status).toBe(403);
    expect((await request('unknown', 'verify-deletion', { body, token: 'forged' })).status).toBe(
      403,
    );
    expect(
      (await request('unknown', 'verify-deletion', { body: { ...body, status: 'succeeded' } }))
        .status,
    ).toBe(400);
    expect(
      (await request('unknown', 'verify-deletion', { body: { ...body, actionId: 'different' } }))
        .status,
    ).toBe(409);
    expect(
      (
        await request('unknown-stale', 'verify-deletion', {
          body: { ...body, actionId: actionId('unknown-stale') },
        })
      ).status,
    ).toBe(409);
    expect((await request('foreign', 'verify-deletion', { body })).status).toBe(404);
    for (const status of ['still_visible', 'still_visible', 'deleted']) {
      expect(
        (await request('unknown', 'verify-deletion', { body: { ...body, status } })).status,
      ).toBe(200);
    }
    const viewerRead = await request('unknown', 'recovery', { actor: viewer });
    expect(await viewerRead.json()).toMatchObject({
      canRetryClassification: false,
      unknownDeletion: {
        actionId: body.actionId,
        canRecordVerification: false,
        verification: {
          status: 'deleted',
          checkedAt: expect.any(String),
          checkedBy: `${moderator.user}@test.invalid`,
        },
      },
    });
    const audit = await sql`select detail->>'status' status from audit
      where tenant_id=${project} and content_id=${messageId('unknown')} and event='action.verification_recorded'
      order by created_at`;
    expect(audit.map((e) => e.status)).toEqual(['still_visible', 'deleted']);
    const [stored] = await sql`
      select c.status, c.platform_state, a.status action_status, a.result, j.status job_status, j.attempts
      from content c join actions a on a.content_id=c.id join jobs j on j.content_id=c.id
      where c.id=${messageId('unknown')}
    `;
    expect(stored).toEqual({
      status: 'unknown',
      platform_state: 'visible',
      action_status: 'unknown',
      result: { status: 'unknown', code: 'PROVIDER_TIMEOUT' },
      job_status: 'unknown',
      attempts: 1,
    });
  });

  queueTest('atomically requeues a failed classification once, with no execute job', async () => {
    await sql.begin(async (tx) => {
      await tx`insert into users(id,email,password_hash) values(${codexOwner},${`${codexOwner}@test.invalid`},'unused')`;
      await tx`insert into project_memberships(project_id,user_id,role) values(${project},${codexOwner},'admin')`;
      const [owner] = await tx`insert into local_codex_account(owner_user_id) values(${codexOwner})
        on conflict do nothing returning owner_user_id`;
      if (!owner)
        throw new Error(
          'Recovery queue fixture requires a disposable database with no Codex owner.',
        );
      await tx`update settings set classifier='codex',codex_owner_id=${codexOwner} where tenant_id=${project}`;
    });
    const ready = await request('failed');
    expect(await ready.json()).toMatchObject({ canRetryClassification: true });
    const attempts = await Promise.all([
      request('failed', 'retry-classification'),
      request('failed', 'retry-classification'),
    ]);
    expect(attempts.map((response) => response.status).sort()).toEqual([200, 409]);
    const jobs = await sql`select kind,status,attempts,lease_owner,lease_until,last_error,payload
      from jobs where content_id=${messageId('failed')}`;
    expect([...jobs]).toEqual([
      {
        kind: 'classify',
        status: 'queued',
        attempts: 0,
        lease_owner: null,
        lease_until: null,
        last_error: null,
        payload: { classificationOnly: true },
      },
    ]);
    const [content] = await sql`select status from content where id=${messageId('failed')}`;
    expect(content.status).toBe('queued');
    const audit = await sql`select actor,detail from audit where content_id=${messageId('failed')}
      and event='workflow.retry_requested'`;
    expect([...audit]).toEqual([
      {
        actor: moderator.user,
        detail: {
          revision: 1,
          classificationOnly: true,
          jobId: jobId('failed'),
          previousAttempts: 3,
        },
      },
    ]);
  });
});
