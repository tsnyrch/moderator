import { z } from 'zod';
import { appendAudit, sql } from './index';

const ProjectId = z.string().trim().min(1).max(256);
const Cutoff = z.iso.datetime({ offset: true }).refine((value) => !value.startsWith('0000-'));
const RetentionInput = z.discriminatedUnion('mode', [
  z
    .object({
      mode: z.literal('retention'),
      projectId: ProjectId,
      olderThan: Cutoff,
      apply: z.boolean().default(false),
    })
    .strict(),
  z
    .object({
      mode: z.literal('offboard'),
      projectId: ProjectId,
      apply: z.boolean().default(false),
    })
    .strict(),
]);

const ARCHIVED_SOURCE_NAME = 'Archivovaný zdroj';
const CLI_ACTOR = 'retention-cli';
const OFFBOARDED_EVENT = 'project.offboarded';

type RetentionCommand = z.infer<typeof RetentionInput>;

interface RetentionCounts {
  logicalMessages: number;
  contentRevisions: number;
  auditEntries: number;
  sources: number;
  modelCredentials: number;
  benchmarkRuns: number;
}

interface RetentionBlockers {
  executing: number;
  unknownUnverified: number;
  inFlightJobs: number;
  modelDispatches: number;
}

interface RetentionRow {
  counts: RetentionCounts;
  blocked: RetentionBlockers;
  already_offboarded: boolean;
}

class RetentionError extends Error {}

export function parseProjectDataRetention(input: unknown): RetentionCommand {
  const command = RetentionInput.safeParse(input);
  if (!command.success)
    throw new RetentionError(
      'Použijte projekt, režim a u retence platné datum olderThan v ISO formátu.',
    );
  return command.data;
}

function targetCte(command: RetentionCommand) {
  const project = command.projectId;
  if (command.mode === 'offboard')
    return sql`
    target as materialized (select id, source_id, external_id from content where tenant_id=${project})
  `;
  return sql`
    latest as (
      select distinct on (source_id, external_id) source_id, external_id, created_at
      from content where tenant_id=${project} order by source_id, external_id, revision desc
    ), target as materialized (
      select c.id, c.source_id, c.external_id from content c
      join latest l on l.source_id=c.source_id and l.external_id=c.external_id
      where c.tenant_id=${project} and l.created_at<${command.olderThan}::text::timestamptz
    )
  `;
}

function dirtySource(project: string) {
  return sql`tenant_id=${project} and (archived_at is null or enabled or mode<>'observe'
    or config<>'{}'::jsonb or automatic_actions<>'[]'::jsonb or name<>${ARCHIVED_SOURCE_NAME})`;
}

/**
 * Applies one project-scoped cleanup. Stop the UI API and worker before apply so no
 * provider requests, ownership changes or new intake can overlap a purge.
 */
export async function runProjectDataRetention(input: unknown) {
  const command = parseProjectDataRetention(input);
  const project = command.projectId;
  const offboard = command.mode === 'offboard';
  const cutoff = command.mode === 'retention' ? command.olderThan : null;
  const target = targetCte(command);

  return sql.begin(async (tx) => {
    if (command.apply) await tx`set local lock_timeout='5s'`;
    const [existing] = await tx`
      select id from projects where id=${project} ${command.apply ? sql`for update` : sql``}
    `;
    if (!existing) throw new RetentionError('Projekt nebyl nalezen.');
    if (command.apply) {
      // Serialize with intake/checkpoint updates before selecting revisions and their evidence.
      await tx`select id from sources where tenant_id=${project} order by id for update`;
    }

    const [report] = await tx<RetentionRow[]>`
      with ${target}, latest_verifications as materialized (
        select a.status action_status, v.status verification_status
        from actions a join target c on c.id=a.content_id
        left join lateral (
          select e.detail->>'status' status
          from audit e
          where a.status='unknown' and e.tenant_id=a.tenant_id and e.content_id=a.content_id
            and e.event='action.verification_recorded' and e.detail->>'actionId'=a.id
            and e.detail->>'revision'=a.content_revision::text
          order by e.created_at desc, e.id desc limit 1
        ) v on true
        where a.tenant_id=${project} and a.status in ('executing','unknown')
      )
      select
        jsonb_build_object(
          'logicalMessages',(select count(distinct (source_id, external_id))::int from target),
          'contentRevisions',(select count(*)::int from target),
          'auditEntries',(select count(*)::int from audit e where e.tenant_id=${project} and (
            ${
              offboard
                ? sql`e.event<>${OFFBOARDED_EVENT} or e.actor<>${CLI_ACTOR} or e.content_id is not null`
                : sql`e.content_id in (select id from target)`
            }
          )),
          'sources',${offboard ? sql`(select count(*)::int from sources where ${dirtySource(project)})` : sql`0`},
          'modelCredentials',${offboard ? sql`(select count(*)::int from project_model_credentials where project_id=${project})` : sql`0`},
          'benchmarkRuns',${offboard ? sql`(select count(*)::int from benchmark_runs where tenant_id=${project})` : sql`0`}
        ) counts,
        jsonb_build_object(
          'executing',(select count(*)::int from latest_verifications where action_status='executing'),
          'unknownUnverified',(select count(*)::int from latest_verifications where action_status='unknown'
            and (verification_status is null or verification_status not in ('deleted','still_visible'))),
          'inFlightJobs',(select count(*)::int from jobs j join target c on c.id=j.content_id
            where j.tenant_id=${project} and j.status='running' and j.lease_until>clock_timestamp()),
          'modelDispatches',${
            offboard
              ? sql`(select count(*)::int from project_model_runtime
            where project_id=${project} and busy_until>clock_timestamp())`
              : sql`0`
          }
        ) blocked,
        exists(select 1 from audit where tenant_id=${project} and event=${OFFBOARDED_EVENT}
          and actor=${CLI_ACTOR} and content_id is null) already_offboarded
    `;

    const result = {
      projectId: project,
      mode: command.mode,
      applied: command.apply,
      cutoff,
      counts: report.counts,
      blocked: report.blocked,
    };
    if (!command.apply) return result;
    if (Object.values(report.blocked).some((count) => count > 0)) {
      const { executing, unknownUnverified, inFlightJobs, modelDispatches } = report.blocked;
      throw new RetentionError(
        `Výmaz je blokovaný. Prováděné akce: ${executing}, neověřené výsledky: ${unknownUnverified}, běžící úlohy: ${inFlightJobs}, běžící klasifikace: ${modelDispatches}.`,
      );
    }

    if (offboard) {
      await tx`update sources set enabled=false,mode='observe',automatic_actions='[]'::jsonb,
        config='{}'::jsonb,name=${ARCHIVED_SOURCE_NAME},archived_at=coalesce(archived_at,now())
        where ${dirtySource(project)}`;
      await tx`delete from project_model_runtime where project_id=${project}`;
      await tx`delete from project_model_credentials where project_id=${project}`;
      await tx`update settings set classifier='off',model=null,codex_owner_id=null where tenant_id=${project}
        and (classifier<>'off' or model is not null or codex_owner_id is not null)`;
      await tx`delete from benchmark_runs where tenant_id=${project}`;
      await tx`delete from content where tenant_id=${project}`;
      // Reapplying an already completed offboarding preserves its existing count-only receipt.
      if (!report.already_offboarded || Object.values(report.counts).some((count) => count > 0)) {
        await tx`delete from audit where tenant_id=${project}`;
        await appendAudit(tx, project, OFFBOARDED_EVENT, CLI_ACTOR, { counts: report.counts });
      }
    } else if (report.counts.contentRevisions > 0) {
      // Audit deliberately lacks a content foreign key. Clear content-linked rows before cascading.
      await tx`with ${target} delete from audit where tenant_id=${project}
        and content_id in (select id from target)`;
      await tx`with ${target} delete from content where tenant_id=${project}
        and id in (select id from target)`;
      await appendAudit(tx, project, 'project.retention_applied', CLI_ACTOR, {
        cutoff,
        counts: report.counts,
      });
    }
    return result;
  });
}

if (import.meta.main) {
  try {
    let input: unknown;
    try {
      input = await Bun.stdin.json();
    } catch {
      throw new RetentionError('Na standardním vstupu očekávám JSON.');
    }
    const summary = await runProjectDataRetention(input);
    console.info(JSON.stringify(summary));
  } catch (error) {
    // SQL errors may include bound parameters. Only explicit operator messages reach stderr.
    console.error(error instanceof RetentionError ? error.message : 'Projektová údržba selhala.');
    process.exitCode = 1;
  } finally {
    await sql.end();
  }
}
