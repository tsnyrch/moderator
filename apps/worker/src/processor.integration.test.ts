import { afterAll, describe, expect, spyOn, test } from 'bun:test';
import { DemoClassifier } from '../../../packages/agent-mastra/src';
import { TelegramAdapter } from '../../../packages/connectors/src/index';
import {
  encryptSecret,
  lockRule,
  projectModelDailyRequests,
  sql,
} from '../../../packages/storage-postgres/src/index';
import { processJob, ingestUpdates, workerId } from './processor';
import { finishProjectModel, reserveProjectModel } from './project-model-runtime';
import type { JobRow, SourceRow } from './types';

const integration = process.env.INTEGRATION_TESTS === '1' ? describe : describe.skip;
const tenantId = `worker-test-${crypto.randomUUID()}`;
const uuid = () => crypto.randomUUID();
const verificationCalls = ['getMe', 'getChat', 'getChatMember', 'getWebhookInfo'];

/** Every fixture has its own source/rule; concurrent application jobs cannot consume its running lease. */
async function fixture(
  options: {
    mode?: 'observe' | 'approval' | 'automatic';
    kind?: SourceRow['kind'];
    jobKind?: JobRow['kind'];
    classificationOnly?: boolean;
    actionStatus?: string;
    revision?: number;
    staleRule?: boolean;
  } = {},
) {
  const sourceId = uuid(),
    contentId = uuid(),
    ruleId = uuid(),
    actionId = uuid(),
    jobId = uuid();
  const sourceKind = options.kind ?? 'demo';
  const jobKind = options.jobKind ?? 'execute';
  // Omit botId so a concurrently running poller never sees a valid live credential fixture.
  const config =
    sourceKind === 'live'
      ? { chatId: '-100123', verified: true, tokenEncrypted: encryptSecret('123456:fixture_only') }
      : {};
  await sql.begin(async (tx) => {
    await tx`insert into sources(id,tenant_id,name,platform,kind,mode,automatic_actions,config) values(${sourceId},${tenantId},'Worker test','telegram',${sourceKind},${options.mode ?? 'automatic'},${tx.json(['delete'])},${tx.json(config)})`;
    await tx`insert into rules(id,tenant_id,version,name,categories,min_score,action,enabled) values(${ruleId},${tenantId},1,'Spam fixture',${tx.json(['spam'])},5,'delete',true)`;
    if (options.staleRule)
      await tx`insert into rules(id,tenant_id,version,name,categories,min_score,action,enabled) values(${ruleId},${tenantId},2,'Revoked fixture',${tx.json(['spam'])},5,'delete',false)`;
    const classification =
      jobKind === 'execute'
        ? tx.json({
            category: 'spam',
            score: 7,
            confidence: 0.95,
            rationale: 'fixture',
            model: 'fixture',
            runId: jobId,
            promptVersion: 'v1',
          })
        : null;
    await tx`insert into content(id,tenant_id,source_id,external_id,revision,author,text,classification) values(${contentId},${tenantId},${sourceId},'10',1,'Synthetic','Buy now free money',${classification})`;
    if (options.revision === 2)
      await tx`insert into content(id,tenant_id,source_id,external_id,revision,author,text) values(${uuid()},${tenantId},${sourceId},'10',2,'Synthetic','This edited text is normal')`;
    if (jobKind === 'execute')
      await tx`insert into actions(id,tenant_id,content_id,source_id,action,rule_id,rule_version,content_revision,status) values(${actionId},${tenantId},${contentId},${sourceId},'delete',${ruleId},1,1,${options.actionStatus ?? 'approved'})`;
    const payload =
      jobKind === 'execute' ? { actionId } : { classificationOnly: options.classificationOnly };
    await tx`insert into jobs(id,tenant_id,content_id,kind,status,attempts,lease_owner,lease_until,payload) values(${jobId},${tenantId},${contentId},${jobKind},'running',1,${workerId},now()+interval '5 minutes',${tx.json(payload)})`;
  });
  const [job] = await sql<JobRow[]>`select * from jobs where id=${jobId}`;
  return { sourceId, contentId, ruleId, actionId, job };
}

function telegramFixture(duringRequest: (method: string) => Promise<void>) {
  const calls: string[] = [];
  const values: Record<string, unknown> = {
    getMe: { id: 123456, is_bot: true },
    getChat: { id: -100123, type: 'supergroup' },
    getChatMember: { status: 'administrator', can_delete_messages: true },
    getWebhookInfo: { url: '' },
    deleteMessage: true,
  };
  const adapter = new TelegramAdapter(async (input) => {
    const method = String(input).split('/').at(-1) ?? '';
    calls.push(method);
    await duringRequest(method);
    return Response.json({ ok: true, result: values[method] });
  });
  return { adapter, calls };
}

integration('worker PostgreSQL recovery and effect invariants', () => {
  afterAll(async () => {
    // Tenant-specific cleanup only. Real demo/pilot state is never reset.
    await sql.begin(async (tx) => {
      await tx`delete from audit where tenant_id=${tenantId}`;
      await tx`delete from jobs where tenant_id=${tenantId}`;
      await tx`delete from actions where tenant_id=${tenantId}`;
      await tx`delete from content where tenant_id=${tenantId}`;
      await tx`delete from rules where tenant_id=${tenantId}`;
      await tx`delete from sources where tenant_id=${tenantId}`;
      await tx`delete from projects where id=${tenantId}`;
    });
  });

  test('project model reserves one invocation, honors backoff and caps daily use', async () => {
    await sql`insert into projects(id,name) values(${tenantId},'Worker quota fixture')`;
    const reservations = await Promise.all([
      sql.begin((tx) => reserveProjectModel(tx, tenantId)),
      sql.begin((tx) => reserveProjectModel(tx, tenantId)),
    ]);
    const [dispatchId] = reservations.filter((value) => value !== undefined);
    expect(reservations.filter(Boolean)).toHaveLength(1);
    expect(dispatchId).toBeDefined();
    if (!dispatchId) throw new Error('Missing quota fixture reservation');
    await finishProjectModel(tenantId, dispatchId, 'PROJECT_MODEL_RATE_LIMITED');
    expect(await sql.begin((tx) => reserveProjectModel(tx, tenantId))).toBeUndefined();
    await sql`update project_model_runtime set held_until=now()-interval '1 second',
      request_count=${projectModelDailyRequests} where project_id=${tenantId}`;
    expect(await sql.begin((tx) => reserveProjectModel(tx, tenantId))).toBeUndefined();
    await sql`update project_model_runtime set usage_day=usage_day-1 where project_id=${tenantId}`;
    expect(await sql.begin((tx) => reserveProjectModel(tx, tenantId))).toBeDefined();
    const [quota] =
      await sql`select request_count from project_model_runtime where project_id=${tenantId}`;
    expect(quota.request_count).toBe(1);
  });

  test('an acknowledged simulated delete is persisted once; replay creates no second effect', async () => {
    const f = await fixture();
    await processJob(f.job);
    await processJob(f.job);
    const [action] = await sql`select status,result from actions where id=${f.actionId}`;
    const [content] = await sql`select platform_state from content where id=${f.contentId}`;
    const [audit] =
      await sql`select count(*)::int as count from audit where content_id=${f.contentId} and event='action.succeeded'`;
    expect(action.status).toBe('succeeded');
    expect(action.result.simulated).toBe(true);
    expect(content.platform_state).toBe('deleted');
    expect(audit.count).toBe(1);
  });

  test('recovery after durable intent marks unknown without repeating deletion', async () => {
    const f = await fixture({ actionStatus: 'executing' });
    await processJob(f.job);
    const [action] = await sql`select status,result from actions where id=${f.actionId}`;
    const [content] = await sql`select platform_state from content where id=${f.contentId}`;
    const [job] = await sql`select status from jobs where id=${f.job.id}`;
    expect(action.status).toBe('unknown');
    expect(action.result.code).toBe('WORKER_INTERRUPTED');
    expect(content.platform_state).toBe('visible');
    expect(job.status).toBe('unknown');
  });

  test('observe, edited content and revoked rule invalidate an old approval', async () => {
    for (const options of [{ mode: 'observe' as const }, { revision: 2 }, { staleRule: true }]) {
      const f = await fixture(options);
      await processJob(f.job);
      const [action] = await sql`select status from actions where id=${f.actionId}`;
      const [content] = await sql`select platform_state from content where id=${f.contentId}`;
      expect(action.status).toBe('cancelled');
      expect(content.platform_state).toBe('visible');
    }
  });

  test('enabling automation keeps the policy of previously queued content', async () => {
    const cases = [
      { mode: 'observe', status: 'observed', actions: [] },
      { mode: 'approval', status: 'pending', actions: [{ status: 'pending' }] },
    ] as const;
    for (const expected of cases) {
      const f = await fixture({ mode: expected.mode, jobKind: 'classify' });
      await sql`update sources set mode='automatic' where id=${f.sourceId}`;
      await processJob(f.job);

      const [content] =
        await sql`select status,intake_mode,platform_state from content where id=${f.contentId}`;
      expect(content).toEqual({
        status: expected.status,
        intake_mode: expected.mode,
        platform_state: 'visible',
      });
      const actions = await sql`select status from actions where content_id=${f.contentId}`;
      expect([...actions]).toEqual([...expected.actions]);
      expect(
        await sql`select id from jobs where content_id=${f.contentId} and kind='execute'`,
      ).toHaveLength(0);
    }
  });

  test('explicit classification retry cannot enqueue an opted-in automatic deletion', async () => {
    const f = await fixture({ jobKind: 'classify', classificationOnly: true });
    await processJob(f.job);
    const [content] = await sql`
      select status,platform_state,classification->>'category' as category from content where id=${f.contentId}
    `;
    expect(content).toEqual({ status: 'observed', platform_state: 'visible', category: 'spam' });
    expect(await sql`select id from actions where content_id=${f.contentId}`).toHaveLength(0);
    const [audit] = await sql`
      select detail->>'classificationOnly' as retry from audit
      where content_id=${f.contentId} and event='classification.proposed'
    `;
    expect(audit.retry).toBe('true');
  });

  test('a reclaimed classification attempt does not call the classifier', async () => {
    const f = await fixture({ jobKind: 'classify' });
    await sql`update jobs set attempts=2 where id=${f.job.id}`;
    const classify = spyOn(DemoClassifier.prototype, 'classify');
    try {
      await processJob(f.job);
      expect(classify).not.toHaveBeenCalled();
    } finally {
      classify.mockRestore();
    }
    const [job] = await sql`select status,attempts from jobs where id=${f.job.id}`;
    expect(job).toEqual({ status: 'running', attempts: 2 });
  });

  test('resuming a restricted source does not restore previously granted authority', async () => {
    const f = await fixture();
    await sql`update sources set mode='approval' where id=${f.sourceId}`;
    await sql`update sources set mode='automatic' where id=${f.sourceId}`;
    await processJob(f.job);

    const [action] = await sql`select status,result from actions where id=${f.actionId}`;
    expect(action.status).toBe('cancelled');
    expect(action.result.code).toBe('STALE_INTAKE_POLICY');
    const [content] = await sql`select platform_state from content where id=${f.contentId}`;
    expect(content.platform_state).toBe('visible');
  });

  test('rule revision published during Telegram permission reads cancels deletion', async () => {
    const f = await fixture({ kind: 'live' });
    const { adapter, calls } = telegramFixture(async (method) => {
      if (method !== 'getChatMember') return;
      // Publish in a different transaction while the worker waits for Telegram's read response.
      await sql.begin(async (tx) => {
        await tx`set local lock_timeout = '1s'`;
        await lockRule(tx, f.ruleId);
        await tx`insert into rules(id,tenant_id,version,name,categories,min_score,action,enabled)
          values(${f.ruleId},${tenantId},2,'Revoked during permission check',${tx.json(['spam'])},5,'delete',false)`;
      });
    });
    await processJob(f.job, adapter);

    expect(calls).toEqual(verificationCalls);
    const [action] = await sql`select status,result from actions where id=${f.actionId}`;
    expect(action).toEqual({
      status: 'cancelled',
      result: { status: 'cancelled', code: 'STALE_AUTHORIZATION' },
    });
    const [content] = await sql`select platform_state from content where id=${f.contentId}`;
    expect(content.platform_state).toBe('visible');
  });

  test('an execution attempt reclaimed during Telegram preflight cannot write or dispatch', async () => {
    const f = await fixture({ kind: 'live' });
    const { adapter, calls } = telegramFixture(async (method) => {
      if (method !== 'getChatMember') return;
      // Simulate a new claim by this same worker so the attempt generation is the only fence.
      await sql`update jobs set attempts=attempts+1,lease_until=now()+interval '5 minutes' where id=${f.job.id}`;
    });
    await processJob(f.job, adapter);

    expect(calls).toEqual(verificationCalls);
    const [job] = await sql`select status,attempts,lease_owner from jobs where id=${f.job.id}`;
    expect(job).toEqual({ status: 'running', attempts: 2, lease_owner: workerId });
    const [action] = await sql`select status from actions where id=${f.actionId}`;
    expect(action.status).toBe('approved');
    const [content] = await sql`select status,platform_state from content where id=${f.contentId}`;
    expect(content).toEqual({ status: 'queued', platform_state: 'visible' });
    expect(await sql`select id from audit where content_id=${f.contentId}`).toHaveLength(0);
  });

  test('rule publication is fenced throughout the single authorized Telegram delete request', async () => {
    const f = await fixture({ kind: 'live' });
    let ruleLockAcquiredDuringDispatch: boolean | undefined;
    const { adapter, calls } = telegramFixture(async (method) => {
      if (method !== 'deleteMessage') return;
      const [lock] = await sql<{ acquired: boolean }[]>`
        select pg_try_advisory_xact_lock(hashtext(${f.ruleId})) as acquired`;
      ruleLockAcquiredDuringDispatch = lock.acquired;
    });
    await processJob(f.job, adapter);

    expect(calls).toEqual([...verificationCalls, 'deleteMessage']);
    expect(ruleLockAcquiredDuringDispatch).toBe(false);
    const [action] = await sql`select status from actions where id=${f.actionId}`;
    expect(action.status).toBe('succeeded');
  });

  test('Telegram source filtering, duplicate deliveries and edits preserve revisions and cancel stale approvals', async () => {
    const f = await fixture({ mode: 'approval', actionStatus: 'pending' });
    await sql`update sources set config=${sql.json({ chatId: '-100123', verified: true })} where id=${f.sourceId}`;
    const [source] = await sql<SourceRow[]>`select * from sources where id=${f.sourceId}`;
    const update = {
      update_id: 4,
      edited_message: {
        message_id: 10,
        date: 1,
        edit_date: 2,
        chat: { id: -100123, type: 'supergroup' },
        text: 'Edited ordinary criticism',
      },
    };
    await sql.begin(async (tx) => {
      expect(await ingestUpdates(tx, source, [update])).toBe(1);
      expect(await ingestUpdates(tx, source, [update])).toBe(0);
      expect(
        await ingestUpdates(tx, source, [
          {
            ...update,
            update_id: 5,
            edited_message: { ...update.edited_message, chat: { id: -999, type: 'supergroup' } },
          },
        ]),
      ).toBe(0);
    });
    const rows =
      await sql`select revision,text from content where source_id=${f.sourceId} order by revision`;
    const [action] = await sql`select status from actions where id=${f.actionId}`;
    expect(rows.map((row) => row.revision)).toEqual([1, 2]);
    expect(action.status).toBe('cancelled');
    const [count] =
      await sql`select count(*)::int as count from jobs where tenant_id=${tenantId} and content_id in (select id from content where source_id=${f.sourceId}) and kind='classify'`;
    expect(count.count).toBe(1);
  });
});
