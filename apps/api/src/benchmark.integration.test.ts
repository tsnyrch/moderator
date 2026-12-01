import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { sql } from '../../../packages/storage-postgres/src';
import { app } from './index';

const suite = process.env.INTEGRATION_TESTS === '1' ? describe : describe.skip;

suite('Blind, project-scoped Telegram benchmark', () => {
  const project = `benchmark-${crypto.randomUUID()}`;
  const otherProject = `${project}-foreign`;
  const live = `${project}-live`;
  const demo = `${project}-demo`;
  const foreign = `${otherProject}-live`;
  const restricted = `${project}-archived`;
  const id = (key: string) => `${project}-msg-${key}`;
  const csrf = crypto.randomUUID();
  const admin = { id: crypto.randomUUID(), session: crypto.randomUUID(), role: 'admin' };
  const moderator = { id: crypto.randomUUID(), session: crypto.randomUUID(), role: 'moderator' };
  const viewer = { id: crypto.randomUUID(), session: crypto.randomUUID(), role: 'viewer' };

  function request(
    path = '',
    body?: object,
    actor = admin,
    tenant = project,
    token: string = csrf,
  ) {
    return app.handle(
      new Request(`http://localhost:3000/api/benchmarks${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          cookie: `tw_session=${actor.session}`,
          'x-project-id': tenant,
          'x-csrf-token': token,
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  }

  beforeAll(async () => {
    await sql.begin(async (tx) => {
      await tx`insert into projects(id,name) values (${project},'Benchmark'),(${otherProject},'Other benchmark')`;
      for (const actor of [admin, moderator, viewer]) {
        await tx`insert into users(id,email,password_hash) values(${actor.id},${`${actor.id}@test.invalid`},'unused')`;
        await tx`insert into sessions(id,user_id,csrf,expires_at) values(${actor.session},${actor.id},${csrf},now()+interval '1 hour')`;
        await tx`insert into project_memberships(project_id,user_id,role) values(${project},${actor.id},${actor.role})`;
      }
      await tx`insert into project_memberships(project_id,user_id,role) values(${otherProject},${admin.id},'admin')`;
      await tx`
        insert into sources(id,tenant_id,name,platform,kind,enabled,archived_at) values
          (${live},${project},'Live benchmark fixture','telegram','live',true,null),
          (${demo},${project},'Demo benchmark fixture','telegram','demo',true,null),
          (${foreign},${otherProject},'Foreign live benchmark fixture','telegram','live',true,null),
          (${restricted},${project},'Archived benchmark fixture','telegram','live',false,now())
      `;
      for (const row of [
        { key: 'normal', category: 'normal', score: 1 },
        { key: 'false-flag', category: 'spam', score: 9, delete: true },
        { key: 'right-flag', category: 'threat', score: 10, delete: true },
        { key: 'failed' },
        { key: 'uncertain', category: 'uncertain', score: 4 },
        { key: 'old', externalId: 'logical-edit', category: 'profanity', score: 5 },
        { key: 'latest', externalId: 'logical-edit', revision: 2, category: 'insult', score: 6 },
        { key: 'demo', source: demo, category: 'spam', score: 8 },
        { key: 'archived', source: restricted, category: 'spam', score: 8 },
        { key: 'foreign', source: foreign, tenant: otherProject, category: 'spam', score: 8 },
        { key: 'waiting' },
      ]) {
        const tenant = row.tenant ?? project;
        const classification = row.category
          ? {
              category: row.category,
              score: row.score ?? 1,
              confidence: 0.9,
              rationale: 'Private rationale',
              model: 'fixture-model',
              promptVersion: 'fixture-prompt',
            }
          : null;
        const decision = row.category
          ? {
              action: row.delete ? 'delete' : null,
              ...(row.delete ? { ruleId: 'fixture-rule', ruleVersion: 7 } : {}),
            }
          : null;
        await tx`
          insert into content(id,tenant_id,source_id,external_id,revision,author,text,context,status,classification,decision)
          values(${id(row.key)},${tenant},${row.source ?? live},${row.externalId ?? row.key},${row.revision ?? 1},
            'Private fixture author','Ukázková česká zpráva','Kontext',
            ${row.key === 'failed' ? 'review' : 'observed'},${classification ? tx.json(classification) : null},
            ${decision ? tx.json(decision) : null})
        `;
        if (row.key === 'failed')
          await tx`
          insert into jobs(id,tenant_id,content_id,kind,status,last_error)
          values(${crypto.randomUUID()},${tenant},${id(row.key)},'classify','failed','private fixture error')
        `;
        if (row.key === 'normal' || row.key === 'failed')
          await tx`
          insert into audit(id,tenant_id,content_id,event,actor,detail)
          values(${crypto.randomUUID()},${tenant},${id(row.key)},
            ${row.key === 'failed' ? 'workflow.failed' : 'classification.proposed'}, 'fixture',
            ${tx.json({ timings: { queueMs: row.key === 'failed' ? 20 : 10, processingMs: 30, attemptMs: 12 } })})
        `;
      }
    });
  });

  afterAll(async () => {
    await sql.begin(async (tx) => {
      await tx`delete from audit where tenant_id in (${project},${otherProject})`;
      await tx`delete from content where tenant_id in (${project},${otherProject})`;
      await tx`delete from sources where tenant_id in (${project},${otherProject})`;
      await tx`delete from projects where id in (${project},${otherProject})`;
      await tx`delete from users where id in (${admin.id},${viewer.id},${moderator.id})`;
    });
  });

  test('samples every eligible outcome, keeps model output blind and separates second review and edge metrics', async () => {
    expect((await request('', { name: 'Fixture run', sampleSize: 500 }, moderator)).status).toBe(
      403,
    );
    expect(
      (await request('', { name: 'Fixture run', sampleSize: 500 }, admin, project, 'invalid'))
        .status,
    ).toBe(403);
    const creation = await request('', { name: 'Fixture run', sampleSize: 500 });
    expect(creation.status).toBe(200);
    const { run } = await creation.json();
    expect(run).toMatchObject({ name: 'Fixture run', sampleSize: 500, itemCount: 7 });
    const path = `/${run.id}`;
    expect((await request(path, undefined, viewer)).status).toBe(403);
    expect((await request(path, undefined, admin, otherProject)).status).toBe(404);
    expect(await (await request('', undefined, viewer)).json()).toMatchObject({
      items: [{ id: run.id }],
    });
    const before = await request(path);
    expect(before.status).toBe(200);
    const blind = await before.text();
    expect(blind).not.toContain('fixture-model');
    expect(blind).not.toContain('fixture-rule');
    expect(blind).not.toContain('Private fixture author');
    expect(blind).not.toContain('private fixture error');
    const details = JSON.parse(blind) as {
      items: { contentId: string; reviewStatus: string; reveal: unknown }[];
    };
    expect(details.items.map((item) => item.contentId).sort()).toEqual(
      ['normal', 'false-flag', 'right-flag', 'failed', 'waiting', 'uncertain', 'latest']
        .map(id)
        .sort(),
    );
    expect(
      details.items.every((item) => item.reveal === null && item.reviewStatus === 'pending'),
    ).toBe(true);
    expect(await (await request(path + '/metrics')).json()).toEqual({
      available: false,
      cohorts: [],
    });

    expect((await request(path + '/items', { contentId: id('foreign') })).status).toBe(409);
    expect((await request(path + '/items', { contentId: id('waiting') })).status).toBe(409);
    expect((await request(path + '/items', { contentId: id('latest') })).status).toBe(409);
    const edge = await request(path + '/items', { contentId: id('old') });
    expect(await edge.json()).toMatchObject({
      item: { cohort: 'edge', contentId: id('old'), reveal: null },
    });

    // Altering the operational result after selection does not change the frozen benchmark.
    await sql`update content set classification=jsonb_set(classification,'{category}','"spam"')
      where id=${id('normal')}`;
    const label = (key: string, category: string, verdict: string, actor = admin) =>
      request(`${path}/items/${id(key)}/labels`, { category, verdict }, actor);
    const normal = await label('normal', 'normal', 'allow');
    expect(await normal.json()).toMatchObject({
      item: {
        reviewStatus: 'reviewed',
        reveal: {
          outcome: 'classified',
          classification: { category: 'normal', model: 'fixture-model' },
          timings: { queueMs: 10, processingMs: 30, attemptMs: 12 },
        },
      },
    });
    expect((await label('normal', 'spam', 'delete')).status).toBe(409);
    expect((await label('false-flag', 'normal', 'allow')).status).toBe(200);
    const severe = await label('right-flag', 'threat', 'delete');
    expect(await severe.json()).toMatchObject({
      item: { reviewStatus: 'needs_second_review', reveal: null },
    });
    expect((await label('right-flag', 'threat', 'delete')).status).toBe(409);
    const independent = await request(path, undefined, moderator);
    expect(await independent.json()).toMatchObject({
      items: expect.arrayContaining([
        expect.objectContaining({
          contentId: id('right-flag'),
          canLabel: true,
          reveal: null,
          ownLabel: null,
        }),
        expect.objectContaining({
          contentId: id('normal'),
          canLabel: false,
          reveal: null,
          ownLabel: null,
        }),
      ]),
    });
    expect(await (await request(path + '/metrics', undefined, moderator)).json()).toEqual({
      available: false,
      cohorts: [],
    });
    const second = await label('right-flag', 'threat', 'delete', moderator);
    expect(await second.json()).toMatchObject({
      item: {
        reviewStatus: 'reviewed',
        reveal: {
          decision: { action: 'delete', ruleId: 'fixture-rule', ruleVersion: 7 },
        },
      },
    });
    expect((await label('failed', 'spam', 'delete')).status).toBe(200);
    expect((await label('uncertain', 'uncertain', 'uncertain')).status).toBe(200);
    const disagreement = await label('uncertain', 'normal', 'allow', moderator);
    expect(await disagreement.json()).toMatchObject({ item: { reviewStatus: 'disagreed' } });
    expect((await label('latest', 'insult', 'allow')).status).toBe(200);
    expect((await label('old', 'profanity', 'allow')).status).toBe(200);
    const metrics = await request(path + '/metrics', undefined, viewer);
    expect(metrics.status).toBe(200);
    expect(await metrics.json()).toMatchObject({
      available: true,
      cohorts: [
        {
          cohort: 'sample',
          n: 7,
          settled: 5,
          excluded: 2,
          unclassified: 2,
          disagreed: 1,
          truePositives: 1,
          falsePositives: 1,
          falseNegatives: 1,
          trueNegatives: 2,
          agreement: { numerator: 3, denominator: 5 },
          precision: {
            numerator: 1,
            denominator: 2,
            value: 0.5,
            lower95: expect.any(Number),
            upper95: expect.any(Number),
          },
          recall: { numerator: 1, denominator: 2 },
          falsePositiveRate: { numerator: 1, denominator: 2 },
          timing: { queue: { n: 2, p50Ms: 10, p95Ms: 20 } },
        },
        {
          cohort: 'edge',
          n: 1,
          settled: 1,
          agreement: { numerator: 1, denominator: 1 },
          recall: { numerator: 0, denominator: 0, value: null, lower95: null, upper95: null },
        },
      ],
    });
  });
});
