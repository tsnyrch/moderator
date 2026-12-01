import { Elysia } from 'elysia';
import type postgres from 'postgres';
import { z } from 'zod';
import {
  configuredClassifierProjects,
  appendAudit,
  sql,
} from '../../../packages/storage-postgres/src';
import { auth } from './auth';
import { fail, parse, uid } from './shared';

const VerificationStatus = z.enum(['deleted', 'still_visible', 'inconclusive']);
const VerificationRequest = z
  .object({ actionId: z.string().min(1).max(256), status: VerificationStatus })
  .strict();

interface RecoveryRow {
  is_live_telegram: boolean;
  is_latest: boolean;
  source_enabled: boolean;
  classifier_configured: boolean;
  status: string;
  has_classification: boolean;
  has_moderation_action: boolean;
  revision: number;
  job_id: string | null;
  job_status: string | null;
  job_error: string | null;
  job_attempts: number | null;
  unknown_action_id: string | null;
  verification_status: z.infer<typeof VerificationStatus> | null;
  checked_at: Date | null;
  checked_by: string | null;
}

const recoveryTarget = sql`
  select s.kind = 'live' and s.platform = 'telegram' is_live_telegram,
    not exists (
      select 1 from content newer
      where newer.tenant_id=c.tenant_id and newer.source_id=c.source_id
        and newer.external_id=c.external_id and newer.revision>c.revision
    ) is_latest,
    s.enabled source_enabled,
    exists (select 1 from (${configuredClassifierProjects}) configured where configured.project_id=c.tenant_id)
      classifier_configured,
    c.status, c.classification is not null has_classification, c.revision,
    exists (select 1 from actions a where a.tenant_id=c.tenant_id and a.content_id=c.id)
      has_moderation_action,
    j.id job_id, j.status job_status, j.last_error job_error, j.attempts job_attempts,
    a.id unknown_action_id, verification.status verification_status,
    verification.checked_at, verification.checked_by
  from content c
  join sources s on s.id=c.source_id and s.tenant_id=c.tenant_id and s.archived_at is null
  left join jobs j on j.tenant_id=c.tenant_id and j.content_id=c.id and j.kind='classify'
  left join actions a on a.tenant_id=c.tenant_id and a.content_id=c.id and a.source_id=s.id
    and a.content_revision=c.revision and a.action='delete' and a.status='unknown'
  left join lateral (
    select e.detail->>'status' status, e.created_at checked_at, u.email checked_by
    from audit e
    left join project_memberships m on m.project_id=e.tenant_id and m.user_id=e.actor
    left join users u on u.id=m.user_id
    where e.tenant_id=c.tenant_id and e.content_id=c.id and e.event='action.verification_recorded'
      and e.detail->>'actionId'=a.id
    order by e.created_at desc, e.id desc limit 1
  ) verification on true
`;

function classificationFailure(row: RecoveryRow) {
  if (!row.is_live_telegram || row.job_status !== 'failed') return null;
  // Legacy job rows can contain arbitrary text. Only our fixed messages reach the browser.
  switch (row.job_error) {
    case 'PROJECT_MODEL_AUTH_FAILED':
      return 'Klíč modelu projektu byl odmítnut. Správce musí ověřit nový klíč.';
    case 'PROJECT_MODEL_RATE_LIMITED':
      return 'Poskytovatel omezil počet požadavků. Zkuste vyhodnocení později.';
    case 'PROJECT_MODEL_TIMEOUT':
      return 'Model projektu neodpověděl včas.';
    case 'PROJECT_MODEL_NOT_FOUND':
      return 'Zvolený model projektu není dostupný.';
    case 'PROJECT_MODEL_UNAVAILABLE':
      return 'Poskytovatel modelu projektu nebyl dostupný.';
    case 'PROJECT_MODEL_INVALID_RESPONSE':
      return 'Model projektu nevrátil použitelný výsledek vyhodnocení.';
    case 'CODEX_AUTH_REQUIRED':
      return 'Codex vyžaduje nové přihlášení. Správce může zkontrolovat připojení v nastavení.';
    case 'CODEX_BUSY':
      return 'Codex byl vytížený. Zkuste vyhodnocení za chvíli znovu.';
    case 'CODEX_REQUEST_TIMEOUT':
      return 'Codex neodpověděl včas.';
    case 'CODEX_PROCESS_UNAVAILABLE':
      return 'Služba Codex nebyla dostupná.';
    case 'CODEX_MODEL_UNAVAILABLE':
      return 'Zvolený model není dostupný. Správce může zvolit jiný model v nastavení.';
    case 'CODEX_PROFILE_INVALID':
    case 'CODEX_PROTOCOL_ERROR':
      return 'Codex nebylo možné spustit s aktuálním nastavením.';
    case 'CODEX_OUTPUT_INVALID':
    case 'CODEX_TOOL_REQUEST':
      return 'Codex nevrátil použitelný výsledek vyhodnocení.';
    default:
      return 'Vyhodnocení zprávy se nepodařilo dokončit.';
  }
}

function retryState(row: RecoveryRow) {
  const failedEvaluation =
    row.job_status === 'failed' &&
    !row.has_classification &&
    !row.has_moderation_action &&
    ['review', 'failed'].includes(row.status);
  if (!row.is_live_telegram || !failedEvaluation) return { allowed: false, reason: null };
  if (!row.is_latest) return { allowed: false, reason: 'Tuto zprávu nahradila novější revize.' };
  if (!row.source_enabled) return { allowed: false, reason: 'Zdroj je pozastavený.' };
  if (!row.classifier_configured)
    return { allowed: false, reason: 'Projekt nemá zapnutý klasifikátor Codex.' };
  return { allowed: true, reason: null };
}

async function lockRecoveryContent(
  tx: postgres.TransactionSql,
  project: string,
  contentId: string,
) {
  // Telegram intake takes this source lock before adding a newer revision.
  const [source] = await tx<{ id: string }[]>`
    select s.id from sources s join content c on c.source_id=s.id and c.tenant_id=s.tenant_id
    where s.tenant_id=${project} and c.id=${contentId} and s.archived_at is null for update of s
  `;
  if (!source) fail(404, 'Obsah nenalezen.');
  const [content] = await tx`
    select id from content where id=${contentId} and tenant_id=${project} and source_id=${source.id}
    for update
  `;
  if (!content) fail(404, 'Obsah nenalezen.');
  const [target] = await tx<RecoveryRow[]>`
    ${recoveryTarget} where c.id=${contentId} and c.tenant_id=${project}
  `;
  if (!target) fail(404, 'Obsah nenalezen.');
  return target;
}

export const routes = new Elysia()
  .get('/api/content/:id/recovery', async ({ request, params }) => {
    const user = await auth(request);
    const [target] = await sql<RecoveryRow[]>`
      ${recoveryTarget} where c.id=${params.id} and c.tenant_id=${user.tenant_id}
    `;
    if (!target) fail(404, 'Obsah nenalezen.');
    const retry = retryState(target);
    const canModerate = user.role === 'admin' || user.role === 'moderator';
    const verificationStatus = VerificationStatus.safeParse(target.verification_status);
    return {
      canRetryClassification: canModerate && retry.allowed,
      classificationFailure: classificationFailure(target),
      classificationRetryReason: canModerate ? retry.reason : null,
      unknownDeletion:
        target.is_live_telegram && target.unknown_action_id
          ? {
              actionId: target.unknown_action_id,
              canRecordVerification: canModerate && target.is_latest,
              verification:
                verificationStatus.success && target.checked_at
                  ? {
                      status: verificationStatus.data,
                      checkedAt: target.checked_at.toISOString(),
                      checkedBy: target.checked_by,
                    }
                  : null,
            }
          : null,
    };
  })
  .post('/api/content/:id/retry-classification', async ({ request, params }) => {
    const user = await auth(request, ['admin', 'moderator']);
    await sql.begin(async (tx) => {
      // The worker claims the job before it may lock the source and content.
      await tx`select id from jobs where content_id=${params.id} and tenant_id=${user.tenant_id}
        and kind='classify' and status='failed' for update`;
      const target = await lockRecoveryContent(tx, user.tenant_id, params.id);
      const retry = retryState(target);
      if (!retry.allowed || !target.job_id)
        fail(409, retry.reason ?? 'Opakovat lze pouze neúspěšné vyhodnocení živé zprávy.');
      const [reset] = await tx`
        update jobs set status='queued',attempts=0,available_at=now(),lease_until=null,
          lease_owner=null,last_error=null,payload='{"classificationOnly":true}'::jsonb
        where id=${target.job_id} and tenant_id=${user.tenant_id} and kind='classify' and status='failed'
          and exists (
            select 1 from (${configuredClassifierProjects}) configured where configured.project_id=${user.tenant_id}
          )
        returning id
      `;
      if (!reset) fail(409, 'Vyhodnocení už nelze zařadit znovu.');
      await tx`update content set status='queued',decision=null
        where id=${params.id} and tenant_id=${user.tenant_id}`;
      await appendAudit(
        tx,
        user.tenant_id,
        'workflow.retry_requested',
        user.id,
        {
          jobId: target.job_id,
          previousAttempts: target.job_attempts,
          revision: target.revision,
          classificationOnly: true,
        },
        params.id,
      );
    });
    return { ok: true };
  })
  .post('/api/content/:id/verify-deletion', async ({ request, params, body }) => {
    const user = await auth(request, ['admin', 'moderator']);
    const { actionId, status } = parse(VerificationRequest, body);
    await sql.begin(async (tx) => {
      const target = await lockRecoveryContent(tx, user.tenant_id, params.id);
      if (!target.is_live_telegram || !target.is_latest || target.unknown_action_id !== actionId)
        fail(409, 'Ověřit lze pouze neznámý výsledek smazání aktuální zprávy na Telegramu.');
      if (target.verification_status === status) return;
      // Wall-clock time after locking preserves order for concurrent corrections. This audit
      // entry is an operator observation and never replaces the provider's unknown result.
      await tx`
        insert into audit(id,tenant_id,content_id,event,actor,detail,created_at)
        values(${uid()},${user.tenant_id},${params.id},'action.verification_recorded',${user.id},
          ${tx.json({ actionId, status, revision: target.revision })},clock_timestamp())
      `;
    });
    return { ok: true };
  });
