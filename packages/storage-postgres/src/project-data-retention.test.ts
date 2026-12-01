import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { sql } from './index';
import { parseProjectDataRetention, runProjectDataRetention } from './project-data-retention';

test('retention inputs require an explicit and valid scope, and default to preview', () => {
  expect(parseProjectDataRetention({ projectId: 'example', mode: 'offboard' }).apply).toBe(false);
  expect(
    parseProjectDataRetention({
      projectId: 'example',
      mode: 'retention',
      olderThan: '2026-06-01T00:00:00.123456Z',
      apply: true,
    }),
  ).toMatchObject({
    mode: 'retention',
    olderThan: '2026-06-01T00:00:00.123456Z',
    apply: true,
  });
  for (const input of [
    { projectId: '', mode: 'offboard' },
    { projectId: 'example', mode: 'retention' },
    { projectId: 'example', mode: 'retention', olderThan: '2026-06-01' },
    { projectId: 'example', mode: 'offboard', olderThan: '2026-06-01T00:00:00Z' },
    { projectId: 'example', mode: 'offboard', apply: 'true' },
  ])
    expect(() => parseProjectDataRetention(input)).toThrow();
});

const suite = process.env.INTEGRATION_TESTS === '1' ? describe : describe.skip;

suite('Project data retention and offboarding', () => {
  const project = `retention-${crypto.randomUUID()}`;
  const other = `${project}-foreign`;
  const source = `${project}-source`;
  const otherSource = `${other}-source`;
  const rule = `${project}-rule`;
  const actor = crypto.randomUUID();
  const run = `${project}-benchmark`;
  const cutoff = '2026-06-01T00:00:00.123456Z';
  const oldTime = '2026-05-31T00:00:00Z';
  const newTime = '2026-06-02T00:00:00Z';
  const messageId = (key: string) => `${project}-${key}`;
  const actionId = (key: string) => `${messageId(key)}-action`;
  const retention = { projectId: project, mode: 'retention', olderThan: cutoff };
  const offboarding = { projectId: project, mode: 'offboard', apply: true };

  beforeAll(async () => {
    await sql.begin(async (tx) => {
      await tx`insert into projects(id,name) values(${project},'Retention'),(${other},'Other project')`;
      await tx`insert into users(id,email,password_hash) values(${actor},${`${actor}@test.invalid`},'unused')`;
      await tx`insert into project_memberships(project_id,user_id,role) values(${project},${actor},'admin')`;
      await tx`insert into settings(tenant_id,classifier,model,codex_owner_id) values
        (${project},'codex','local-pilot-fixture',${actor}),(${other},'codex','keep-model',${actor})`;
      await tx`
        insert into sources(id,tenant_id,name,platform,kind,config) values
          (${source},${project},'Private fixture source','telegram','live','{"offset":912,"tokenEncrypted":"fixture-key"}'),
          (${otherSource},${other},'Other project source','telegram','live','{"offset":875,"tokenEncrypted":"other-fixture-key"}')
      `;
      await tx`insert into project_model_credentials(project_id,model,key_encrypted,revision)
        values(${project},'fixture-model','encrypted-fixture','rev-cli')`;
      await tx`insert into project_model_runtime(project_id,request_count) values(${project},2)`;
      await tx`insert into benchmark_runs(id,tenant_id,name,seed,sample_size)
        values(${run},${project},'Private benchmark name','fixture-seed',1)`;
      await tx`insert into rules(id,tenant_id,version,name,categories,min_score,action)
        values(${rule},${project},1,'Fixture spam rule','["spam"]',7,'delete')`;

      for (const row of [
        { key: 'old-original', external: 'old', revision: 1, date: oldTime },
        { key: 'old-latest', external: 'old', revision: 2, date: oldTime },
        { key: 'new-original', external: 'fresh', revision: 1, date: oldTime },
        { key: 'new-latest', external: 'fresh', revision: 2, date: newTime },
        { key: 'boundary', external: 'boundary', revision: 1, date: cutoff },
        { key: 'unknown', external: 'unknown', revision: 1, date: oldTime },
        { key: 'executing', external: 'executing', revision: 1, date: oldTime },
        { key: 'foreign', external: 'old', revision: 1, date: oldTime, outside: true },
      ]) {
        const tenant = row.outside ? other : project;
        await tx`
          insert into content(id,tenant_id,source_id,external_id,revision,author,text,context,created_at)
          values(${messageId(row.key)},${tenant},${row.outside ? otherSource : source},${row.external},
            ${row.revision},'Fixture author','Private fixture text','Private fixture context',
            ${row.date}::text::timestamptz)
        `;
        await tx`insert into audit(id,tenant_id,content_id,event,actor,detail)
          values(${crypto.randomUUID()},${tenant},${messageId(row.key)},'classification.proposed',
            'fixture','{"rationale":"Private fixture quote"}')`;
      }
      for (const status of ['unknown', 'executing']) {
        await tx`insert into actions(id,tenant_id,content_id,source_id,action,rule_id,rule_version,content_revision,status)
          values(${actionId(status)},${project},${messageId(status)},${source},'delete',${rule},1,1,${status})`;
      }
      await tx`insert into jobs(id,tenant_id,content_id,kind,status,lease_until)
        values(${messageId('live-job')},${project},${messageId('unknown')},'classify','running','infinity')`;
      await tx`insert into classification_feedback(tenant_id,content_id,user_id,category)
        values(${project},${messageId('old-latest')},${actor},'normal')`;
      await tx`insert into benchmark_items(run_id,tenant_id,content_id,cohort,provenance)
        values(${run},${project},${messageId('old-latest')},'sample','{}'),
          (${run},${project},${messageId('new-latest')},'edge','{}')`;
      await tx`insert into benchmark_labels(run_id,tenant_id,content_id,actor_id,category,verdict)
        values(${run},${project},${messageId('old-latest')},${actor},'normal','allow')`;
    });
  });

  afterAll(async () => {
    await sql.begin(async (tx) => {
      await tx`delete from audit where tenant_id in (${project},${other})`;
      await tx`delete from content where tenant_id in (${project},${other})`;
      await tx`delete from rules where tenant_id=${project}`;
      await tx`delete from sources where tenant_id in (${project},${other})`;
      await tx`delete from settings where tenant_id in (${project},${other})`;
      await tx`delete from projects where id in (${project},${other})`;
      await tx`delete from users where id=${actor}`;
    });
  });

  test('keeps all revisions of recent messages, gates unknown or in-flight work and offboards atomically', async () => {
    const preview = await runProjectDataRetention(retention);
    expect(preview).toMatchObject({
      applied: false,
      cutoff,
      counts: { logicalMessages: 3, contentRevisions: 4, auditEntries: 4 },
      blocked: { executing: 1, inFlightJobs: 1, unknownUnverified: 1 },
    });
    await expect(runProjectDataRetention({ ...retention, apply: true })).rejects.toThrow(
      'Výmaz je blokovaný',
    );
    expect(await sql`select id from content where tenant_id=${project}`).toHaveLength(7);
    expect(await sql`select id from sources where id=${source} and enabled`).toHaveLength(1);

    await sql`update actions set status='failed' where id=${actionId('executing')}`;
    await sql`update jobs set status='failed',lease_until=null where id=${messageId('live-job')}`;
    const recordVerification = (status: string, offset: number) => sql`
      insert into audit(id,tenant_id,content_id,event,actor,detail,created_at)
      values(${crypto.randomUUID()},${project},${messageId('unknown')},'action.verification_recorded',${actor},
        ${sql.json({ actionId: actionId('unknown'), revision: 1, status })},
        now()+${offset}::int*interval '1 second')
    `;
    await recordVerification('still_visible', 1);
    await recordVerification('inconclusive', 2);
    await expect(runProjectDataRetention({ ...retention, apply: true })).rejects.toThrow(
      'neověřené výsledky: 1',
    );
    await recordVerification('deleted', 3);
    expect(await runProjectDataRetention({ ...retention, apply: true })).toMatchObject({
      applied: true,
      counts: { logicalMessages: 3, contentRevisions: 4, auditEntries: 7 },
      blocked: { executing: 0, inFlightJobs: 0, unknownUnverified: 0, modelDispatches: 0 },
    });
    expect(
      (await sql`select id from content where tenant_id=${project} order by id`).map(
        (row) => row.id,
      ),
    ).toEqual(['boundary', 'new-latest', 'new-original'].map(messageId));
    expect(await sql`select id from content where tenant_id=${other}`).toHaveLength(1);
    expect(
      await sql`select id from audit where tenant_id=${project} and content_id=${messageId('old-latest')}`,
    ).toHaveLength(0);
    expect(await sql`select id from jobs where tenant_id=${project}`).toHaveLength(0);
    expect(await sql`select id from actions where tenant_id=${project}`).toHaveLength(0);
    expect(
      await sql`select content_id from classification_feedback where tenant_id=${project}`,
    ).toHaveLength(0);
    expect(
      await sql`select content_id from benchmark_labels where tenant_id=${project}`,
    ).toHaveLength(0);
    expect(
      await sql`select content_id from benchmark_items where tenant_id=${project}`,
    ).toHaveLength(1);
    const [retainedSource] =
      await sql`select config->>'offset' as "offset",enabled from sources where id=${source}`;
    expect(retainedSource).toEqual({ offset: '912', enabled: true });
    expect(await runProjectDataRetention({ ...retention, apply: true })).toMatchObject({
      counts: { contentRevisions: 0, auditEntries: 0 },
    });

    await sql`update project_model_runtime set dispatch_id='active-fixture',busy_until='infinity'
      where project_id=${project}`;
    await expect(runProjectDataRetention(offboarding)).rejects.toThrow('běžící klasifikace: 1');
    await sql`update project_model_runtime set dispatch_id=null,busy_until=null where project_id=${project}`;
    const report = await runProjectDataRetention(offboarding);
    expect(report).toMatchObject({
      applied: true,
      cutoff: null,
      counts: {
        logicalMessages: 2,
        contentRevisions: 3,
        sources: 1,
        modelCredentials: 1,
        benchmarkRuns: 1,
      },
    });
    const [archived] =
      await sql`select enabled,archived_at is not null archived,config,name from sources where id=${source}`;
    expect(archived).toEqual({
      enabled: false,
      archived: true,
      config: {},
      name: 'Archivovaný zdroj',
    });
    const [settings] =
      await sql`select classifier,model,codex_owner_id from settings where tenant_id=${project}`;
    expect(settings).toEqual({ classifier: 'off', model: null, codex_owner_id: null });
    expect(await sql`select id from content where tenant_id=${project}`).toHaveLength(0);
    expect(
      await sql`select project_id from project_model_credentials where project_id=${project}`,
    ).toHaveLength(0);
    expect(
      await sql`select project_id from project_model_runtime where project_id=${project}`,
    ).toHaveLength(0);
    expect(await sql`select id from benchmark_runs where tenant_id=${project}`).toHaveLength(0);
    expect(
      await sql`select user_id from project_memberships where project_id=${project}`,
    ).toHaveLength(1);
    const audit = await sql`select event,detail,content_id from audit where tenant_id=${project}`;
    expect([...audit]).toEqual([
      { event: 'project.offboarded', detail: { counts: report.counts }, content_id: null },
    ]);
    expect(await runProjectDataRetention(offboarding)).toMatchObject({
      counts: { contentRevisions: 0, auditEntries: 0, sources: 0 },
    });
    expect(await sql`select detail from audit where tenant_id=${project}`).toHaveLength(1);
    expect(
      await sql`select id from sources where id=${otherSource} and enabled and config->>'offset'='875'`,
    ).toHaveLength(1);
    expect(
      await sql`select id from audit where tenant_id=${other} and content_id=${messageId('foreign')}`,
    ).toHaveLength(1);
  });
});
