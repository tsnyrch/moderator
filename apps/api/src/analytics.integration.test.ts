import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { z } from 'zod';
import type { CategorySchema } from '../../../packages/contracts/src';
import { sql } from '../../../packages/storage-postgres/src';
import { app } from './index';

const suite = process.env.INTEGRATION_TESTS === '1' ? describe : describe.skip;

type Category = z.infer<typeof CategorySchema>;

suite('Live project analytics and revision feedback', () => {
  const projectId = `analytics-${crypto.randomUUID()}`;
  const otherProject = `${projectId}-foreign`;
  const sourceId = `${projectId}-live`;
  const demoSource = `${projectId}-demo`;
  const archivedSource = `${projectId}-archived`;
  const otherSource = `${otherProject}-live`;
  const oldestQueuedAt = '2026-01-02T03:04:05.006Z';
  const queue = {
    queued: 1,
    running: 1,
    failed: 1,
    oldestQueuedAt,
    holdReason: 'classifier_off',
    heldUntil: null,
  };
  const moderator = { id: crypto.randomUUID(), session: crypto.randomUUID(), role: 'moderator' };
  const viewer = { id: crypto.randomUUID(), session: crypto.randomUUID(), role: 'viewer' };
  const csrf = crypto.randomUUID();
  const contentId = (key: string) => `${projectId}-${key}`;

  function request(
    path: string,
    options: {
      actor?: typeof moderator;
      project?: string;
      feedback?: unknown;
      token?: string;
    } = {},
  ) {
    const { actor = moderator, project = projectId, feedback, token = csrf } = options;
    return app.handle(
      new Request(`http://localhost:3000/api${path}`, {
        method: feedback === undefined ? 'GET' : 'PUT',
        headers: {
          cookie: `tw_session=${actor.session}`,
          'X-Project-Id': project,
          ...(feedback === undefined
            ? {}
            : { 'content-type': 'application/json', 'x-csrf-token': token }),
        },
        body: feedback === undefined ? undefined : JSON.stringify(feedback),
      }),
    );
  }

  beforeAll(async () => {
    await sql.begin(async (tx) => {
      await tx`insert into projects(id,name) values (${projectId},'Analytics'),(${otherProject},'Other')`;
      for (const account of [moderator, viewer]) {
        await tx`insert into users(id,email,password_hash) values (${account.id},${`${account.id}@test.invalid`},'unused')`;
        await tx`insert into sessions(id,user_id,csrf,expires_at) values (${account.session},${account.id},${csrf},now()+interval '1 hour')`;
        await tx`insert into project_memberships(project_id,user_id,role) values (${projectId},${account.id},${account.role})`;
      }
      await tx`
        insert into sources(id,tenant_id,name,platform,kind) values
          (${sourceId},${projectId},'Fixture live Telegram','telegram','live'),
          (${demoSource},${projectId},'Fixture demo Telegram','telegram','demo'),
          (${archivedSource},${projectId},'Archived fixture Telegram','telegram','live'),
          (${otherSource},${otherProject},'Other project Telegram','telegram','live')
      `;
      await tx`update sources set enabled=false,archived_at=now() where id=${archivedSource}`;

      const messages: {
        key: string;
        externalId?: string;
        revision?: number;
        project?: string;
        source?: string;
        daysAgo: number;
        status: string;
        classification?: Category;
        feedback?: Category;
      }[] = [
        {
          key: 'previous',
          externalId: 'edited',
          daysAgo: 2,
          status: 'observed',
          classification: 'normal',
          feedback: 'normal',
        },
        {
          key: 'latest',
          externalId: 'edited',
          revision: 2,
          daysAgo: 1,
          status: 'pending',
          classification: 'spam',
          feedback: 'normal',
        },
        {
          key: 'correct',
          daysAgo: 1,
          status: 'succeeded',
          classification: 'insult',
          feedback: 'insult',
        },
        {
          key: 'abstain',
          daysAgo: 1,
          status: 'unknown',
          classification: 'threat',
          feedback: 'uncertain',
        },
        { key: 'unclassified', daysAgo: 1, status: 'review' },
        { key: 'older', daysAgo: 12, status: 'observed', classification: 'normal' },
        {
          key: 'older-edit',
          externalId: 'older',
          revision: 2,
          daysAgo: 1,
          status: 'observed',
          classification: 'profanity',
        },
        { key: 'month-old', daysAgo: 40, status: 'failed' },
        { key: 'editable', daysAgo: 100, status: 'observed', classification: 'normal' },
        {
          key: 'demo',
          source: demoSource,
          daysAgo: 1,
          status: 'succeeded',
          classification: 'spam',
        },
        {
          key: 'foreign',
          project: otherProject,
          source: otherSource,
          daysAgo: 1,
          status: 'failed',
          classification: 'spam',
        },
        { key: 'archived', source: archivedSource, daysAgo: 1, status: 'queued' },
      ];
      for (const item of messages) {
        const project = item.project ?? projectId;
        const id = contentId(item.key);
        await tx`
          insert into content(id,tenant_id,source_id,external_id,revision,author,text,status,classification,created_at)
          values (${id},${project},${item.source ?? sourceId},${item.externalId ?? item.key},
            ${item.revision ?? 1},'Fixture author','Synthetic analytics fixture',${item.status},
            ${item.classification ? tx.json({ category: item.classification, score: 5, confidence: 0.9, rationale: 'Fixture' }) : null},
            (((now() at time zone 'UTC')::date - ${item.daysAgo}::int)::timestamp at time zone 'UTC'))
        `;
        if (item.feedback) {
          await tx`
            insert into classification_feedback(tenant_id,content_id,user_id,category)
            values (${project},${id},${moderator.id},${item.feedback})
          `;
        }
      }
      for (const job of [
        { key: 'editable', status: 'queued', createdAt: oldestQueuedAt },
        { key: 'unclassified', status: 'running' },
        { key: 'month-old', status: 'failed' },
        { key: 'previous', status: 'queued' },
        { key: 'demo', status: 'queued' },
        { key: 'archived', status: 'queued' },
        { key: 'foreign', status: 'failed', project: otherProject },
        { key: 'latest', status: 'queued', kind: 'execute' },
      ]) {
        // Future scheduling keeps fixture rows inert even when a local worker is present.
        await tx`
          insert into jobs(id,tenant_id,content_id,kind,status,created_at,available_at,lease_until)
          values(${crypto.randomUUID()},${job.project ?? projectId},${contentId(job.key)},
            ${job.kind ?? 'classify'},${job.status},
            ${job.createdAt ?? '2026-01-01T00:00:00.000Z'}::text::timestamptz,'infinity','infinity')
        `;
      }
      for (const event of [
        { key: 'older', event: 'action.succeeded', daysAgo: 1 },
        { key: 'abstain', event: 'action.unknown', daysAgo: 1 },
        { key: 'latest', event: 'action.proposed', daysAgo: 1 },
        { key: 'older-edit', event: 'action.failed', daysAgo: 12 },
        { key: 'demo', event: 'action.succeeded', daysAgo: 1 },
        { key: 'foreign', project: otherProject, event: 'action.failed', daysAgo: 1 },
      ]) {
        await tx`
          insert into audit(id,tenant_id,content_id,event,actor,detail,created_at)
          values (${crypto.randomUUID()},${event.project ?? projectId},${contentId(event.key)},
            ${event.event},'fixture','{}',
            (((now() at time zone 'UTC')::date - ${event.daysAgo}::int)::timestamp at time zone 'UTC'))
        `;
      }
    });
  });

  afterAll(async () => {
    await sql.begin(async (tx) => {
      await tx`delete from audit where tenant_id in (${projectId},${otherProject})`;
      await tx`delete from content where tenant_id in (${projectId},${otherProject})`;
      await tx`delete from sources where tenant_id in (${projectId},${otherProject})`;
      await tx`delete from projects where id in (${projectId},${otherProject})`;
      await tx`delete from users where id in (${moderator.id},${viewer.id})`;
    });
  });

  test('reports only live project data and uses unique intake dates and latest revisions', async () => {
    const response = await request('/analytics?days=7', { actor: viewer });
    expect(response.status).toBe(200);
    const report = await response.json();
    expect(report).toMatchObject({
      days: 7,
      summary: { received: 4, classified: 3, pending: 1, review: 1, failed: 0, unknown: 1 },
      categories: [
        { category: 'insult', count: 1 },
        { category: 'spam', count: 1 },
        { category: 'threat', count: 1 },
      ],
      outcomes: [
        { status: 'succeeded', count: 1 },
        { status: 'unknown', count: 1 },
      ],
      queue,
      quality: { eligible: 3, reviewed: 3, agreed: 1, falseFlags: 1, reviewedFlags: 2 },
    });
    expect(report.daily).toHaveLength(7);
    expect(report.daily[0].date).toBe(report.startDate);
    expect(report.daily[6].date).toBe(report.endDate);
    expect(Date.parse(report.endDate) - Date.parse(report.startDate)).toBe(6 * 86400000);
    expect(
      report.daily
        .filter((day: { received: number }) => day.received)
        .map((day: { received: number; pending: number }) => [day.received, day.pending]),
    ).toEqual([
      [1, 1],
      [3, 0],
    ]);

    const defaultPeriod = await request('/analytics');
    expect(defaultPeriod.status).toBe(200);
    expect(await defaultPeriod.json()).toMatchObject({
      days: 30,
      summary: { received: 5, classified: 4 },
      outcomes: [
        { status: 'failed', count: 1 },
        { status: 'succeeded', count: 1 },
        { status: 'unknown', count: 1 },
      ],
    });
    const quarter = await request('/analytics?days=90');
    expect(quarter.status).toBe(200);
    expect(await quarter.json()).toMatchObject({
      days: 90,
      summary: { received: 6, failed: 1 },
      queue,
    });
    expect((await request('/analytics?days=8')).status).toBe(400);
    expect((await request('/analytics?days=7', { project: otherProject })).status).toBe(403);
  });

  test('feedback is revision scoped and audited, with a project role and CSRF required', async () => {
    const path = (key: string) => `/content/${contentId(key)}/feedback`;
    const feedback = { category: 'normal' };
    const first = await request(path('editable'), { actor: viewer });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ eligible: true, feedback: null });
    expect((await request(path('editable'), { actor: viewer, feedback })).status).toBe(403);
    expect((await request(path('editable'), { token: 'invalid', feedback })).status).toBe(403);
    expect((await request(path('editable'), { feedback: { category: 'invented' } })).status).toBe(
      400,
    );
    expect((await request(path('previous'), { feedback })).status).toBe(409);
    expect((await request(path('demo'), { feedback })).status).toBe(409);
    expect((await request(path('unclassified'), { feedback })).status).toBe(409);
    expect((await request(path('foreign'), { feedback })).status).toBe(404);

    const old = await request(path('previous'));
    expect(await old.json()).toEqual({ eligible: false, feedback: null });
    for (const category of ['normal', 'normal', 'profanity']) {
      const saved = await request(path('editable'), { feedback: { category } });
      expect(saved.status).toBe(200);
      expect(await saved.json()).toMatchObject({ eligible: true, feedback: { category } });
    }

    const visible = await request(path('editable'), { actor: viewer });
    expect(await visible.json()).toMatchObject({
      eligible: true,
      feedback: { category: 'profanity' },
    });
    const audit = await sql`
      select detail->>'category' category from audit where tenant_id = ${projectId}
        and content_id = ${contentId('editable')} and event = 'classification.feedback'
      order by created_at
    `;
    expect(audit.map((entry) => entry.category)).toEqual(['normal', 'profanity']);
  });
});
