import type { TransactionSql } from 'postgres';
import { ProjectOpenAIClassifier } from '../../../packages/agent-mastra/src/project-classifier';
import {
  availableProjectModel,
  reserveProjectModel,
  finishProjectModel,
} from './project-model-runtime';
import type { JobRow, SourceRow, ContentRow, RuleRow, ActionRow } from './types';
import {
  sql,
  decryptSecret,
  lockRule,
  activeCodexProjects,
} from '../../../packages/storage-postgres/src/index';
import { decide } from '../../../packages/moderation-core/src/index';
import { ClassificationSchema } from '../../../packages/contracts/src/index';
import {
  classifyWithWorkflow,
  DemoClassifier,
  CodexClassifier,
  classifierErrorCode,
} from '../../../packages/agent-mastra/src/index';
import {
  TelegramAdapter,
  executeDemo,
  demoCapabilities,
  type TelegramUpdate,
  type ActionResult,
} from '../../../packages/connectors/src/index';

const id = () => crypto.randomUUID();
export const workerId = id();
const audit = async (
  tx: TransactionSql,
  tenant: string,
  content: string | null,
  event: string,
  detail: Parameters<typeof sql.json>[0],
) => {
  await tx`insert into audit(id,tenant_id,content_id,event,actor,detail) values(${id()},${tenant},${content},${event},'worker',${tx.json(detail)})`;
};
export async function claimJob() {
  const rows = await sql<
    JobRow[]
  >`update jobs set status='running', attempts=attempts+1, lease_owner=${workerId}, lease_until=now()+interval '90 seconds', claimed_at=clock_timestamp()
    where id=(
      select j.id from jobs j join content c on c.id=j.content_id and c.tenant_id=j.tenant_id
      join sources s on s.id=c.source_id and s.tenant_id=c.tenant_id
      where s.archived_at is null and (
        (j.status='queued' and j.available_at<=now()) or (j.status='running' and j.lease_until<now())
      ) and (j.kind='execute' or s.kind='demo' or (s.enabled and (
        exists (select from (${availableProjectModel}) p where p.project_id=j.tenant_id)
        or (
          not exists (select from project_model_credentials p where p.project_id=j.tenant_id)
          and exists (select from (${activeCodexProjects}) c where c.tenant_id=j.tenant_id)
        )
      ))) order by j.created_at for update of j skip locked limit 1) returning *`;
  return rows[0];
}
async function lockClaim(tx: TransactionSql, job: JobRow) {
  const [owned] = await tx`select id from jobs
    where id=${job.id} and tenant_id=${job.tenant_id} and status='running'
      and lease_owner=${workerId} and attempts=${job.attempts} and lease_until>clock_timestamp()
    for update`;
  return Boolean(owned);
}

function effectivePolicy(source: SourceRow, item: ContentRow) {
  const observe = { mode: 'observe' as const, automatic_actions: [] };
  if (!source.enabled || source.mode === 'observe') return observe;
  if (item.intake_policy_revision === null) return source.kind === 'demo' ? source : observe;
  if (
    item.intake_policy_revision !== source.policy_revision ||
    !item.intake_mode ||
    item.intake_mode === 'observe'
  )
    return observe;
  if (item.intake_mode === 'approval' || source.mode === 'approval')
    return { mode: 'approval' as const, automatic_actions: [] };
  return {
    mode: 'automatic' as const,
    automatic_actions: source.automatic_actions.filter((action) =>
      item.intake_automatic_actions.includes(action),
    ),
  };
}

async function currentRules(tx: TransactionSql, tenant: string) {
  return tx<
    RuleRow[]
  >`select distinct on(id) * from rules where tenant_id=${tenant} and archived_at is null order by id,version desc`;
}
async function classify(job: JobRow) {
  const input = await sql.begin(async (tx) => {
    // A reclaimed attempt must leave before it has a chance to send content to a model.
    if (!(await lockClaim(tx, job))) return;
    const [item] = await tx<(ContentRow & Pick<SourceRow, 'kind' | 'enabled'>)[]>`
      select c.*,s.kind,s.enabled from content c
      join sources s on s.id=c.source_id and s.tenant_id=c.tenant_id
      where c.id=${job.content_id} and c.tenant_id=${job.tenant_id} and s.archived_at is null
    `;
    if (!item) {
      await tx`update jobs set status='done',lease_until=null where id=${job.id}`;
      return;
    }
    if (item.kind === 'demo') return { item, backend: 'demo' as const };
    if (item.enabled) {
      const [credential] = await tx<
        {
          model: string;
          key_encrypted: string;
          revision: string;
          verification_status: string;
        }[]
      >`
        select model,key_encrypted,revision,verification_status
        from project_model_credentials where project_id=${job.tenant_id} for share
      `;
      if (credential?.verification_status === 'verified') {
        const dispatchId = await reserveProjectModel(tx, job.tenant_id);
        if (dispatchId) return { item, backend: 'project' as const, credential, dispatchId };
      } else if (!credential) {
        const [setting] = await tx<{ model: string | null }[]>`
          select model from (${activeCodexProjects}) configured where tenant_id=${job.tenant_id}
        `;
        if (setting) return { item, backend: 'codex' as const, model: setting.model };
      }
    }
    await tx`update jobs set status='queued',lease_until=null,attempts=greatest(attempts-1,0) where id=${job.id}`;
  });
  if (!input) return;
  const { item } = input;
  const beganAt = Date.now();
  const claimTime = job.claimed_at?.getTime() ?? beganAt;
  const started = performance.now();
  const classificationInput = { text: item.text, context: item.context };
  let classification: Awaited<ReturnType<typeof classifyWithWorkflow>>;
  if (input.backend === 'project') {
    let errorCode: ReturnType<typeof classifierErrorCode>;
    try {
      const classifier = new ProjectOpenAIClassifier(
        decryptSecret(input.credential.key_encrypted),
        input.credential.model,
      );
      classification = await classifyWithWorkflow(classificationInput, classifier, job.id);
    } catch (error) {
      errorCode = classifierErrorCode(error);
      if (errorCode === 'PROJECT_MODEL_AUTH_FAILED' || errorCode === 'PROJECT_MODEL_NOT_FOUND')
        await sql`update project_model_credentials
          set verification_status=${errorCode === 'PROJECT_MODEL_AUTH_FAILED' ? 'auth_failed' : 'model_unavailable'},
              verified_at=null,updated_at=now()
          where project_id=${job.tenant_id} and revision=${input.credential.revision}`;
      throw error;
    } finally {
      await finishProjectModel(job.tenant_id, input.dispatchId, errorCode);
    }
  } else {
    const classifier =
      input.backend === 'demo'
        ? new DemoClassifier()
        : new CodexClassifier(undefined, undefined, input.model);
    classification = await classifyWithWorkflow(classificationInput, classifier, job.id);
  }
  const attemptMs = Math.round(performance.now() - started);
  await sql.begin(async (tx: TransactionSql) => {
    if (!(await lockClaim(tx, job))) return;
    if (input.backend !== 'demo') {
      // Revocation or rotation while the model was running invalidates this result.
      const [enabled] =
        input.backend === 'project'
          ? await tx`select 1 from project_model_credentials where project_id=${job.tenant_id}
            and revision=${input.credential.revision} and verification_status='verified' for share`
          : await tx`select model from (${activeCodexProjects}) configured
            where tenant_id=${job.tenant_id} and model is not distinct from ${input.model}::text for share`;
      if (!enabled) {
        await tx`update jobs set status='queued',lease_until=null where id=${job.id}`;
        return;
      }
    }
    const [source] = await tx<
      SourceRow[]
    >`select * from sources where id=${item.source_id} and tenant_id=${job.tenant_id} for update`;
    const [latest] = await tx<
      ContentRow[]
    >`select * from content where source_id=${item.source_id} and external_id=${item.external_id} order by revision desc limit 1`;
    if (latest?.id !== item.id || !source) {
      await tx`update content set status='superseded' where id=${item.id}`;
      await tx`update jobs set status='done',lease_until=null where id=${job.id}`;
      return;
    }
    if (item.kind === 'live' && !source.enabled) {
      await tx`update jobs set status='queued',lease_until=null where id=${job.id}`;
      return;
    }
    const rules = await currentRules(tx, job.tenant_id);
    const proposal = ClassificationSchema.strip().parse(classification);
    // Recovery is for the model result only, even if the intake opted in to automatic actions.
    const policy =
      job.payload.classificationOnly === true ? { mode: 'observe' } : effectivePolicy(source, item);
    const decision = decide({
      classification: proposal,
      source: { ...source, ...policy },
      rules,
    });
    await tx`update content set classification=${tx.json(classification)},decision=${tx.json(decision)},status=${decision.status} where id=${item.id}`;
    await audit(tx, job.tenant_id, item.id, 'classification.proposed', {
      classification,
      decision,
      revision: item.revision,
      simulated: item.kind === 'demo',
      timings: {
        queueMs: Math.max(0, claimTime - job.created_at.getTime()),
        processingMs: Math.max(0, Date.now() - claimTime),
        attemptMs,
      },
      ...(job.payload.classificationOnly === true ? { classificationOnly: true } : {}),
    });
    if (decision.action && decision.ruleId && decision.status !== 'observed') {
      const actionId = id();
      const inserted =
        await tx`insert into actions(id,tenant_id,content_id,source_id,action,rule_id,rule_version,content_revision,status) values(${actionId},${job.tenant_id},${item.id},${source.id},${decision.action},${decision.ruleId},${decision.ruleVersion},${item.revision},${decision.status}) on conflict(content_id,action) do nothing returning id`;
      if (inserted.length && decision.status === 'approved')
        await tx`insert into jobs(id,tenant_id,content_id,kind,payload) values(${id()},${job.tenant_id},${item.id},'execute',${tx.json({ actionId })}) on conflict(content_id,kind) do nothing`;
    }
    await tx`update jobs set status='done',lease_until=null,last_error=null where id=${job.id} and lease_owner=${workerId}`;
  });
}
async function prepareAction(job: JobRow) {
  // Resolve stale approvals and recover prior interrupted attempts before publishing a new intent.
  return sql.begin(async (tx: TransactionSql) => {
    if (!(await lockClaim(tx, job))) return;
    const [action] = await tx<
      ActionRow[]
    >`select * from actions where id=${job.payload.actionId ?? ''} and tenant_id=${job.tenant_id} and content_id=${job.content_id} for update`;
    const finish = async (status: string) =>
      tx`update jobs set status=${status},lease_until=null where id=${job.id} and lease_owner=${workerId}`;
    if (!action) {
      await finish('failed');
      return;
    }
    if (action.status === 'executing') {
      // Crash after durable execution intent: the external outcome cannot be established. Never repeat blindly.
      await tx`update actions set status='unknown',result=${tx.json({ status: 'unknown', code: 'WORKER_INTERRUPTED' })} where id=${action.id}`;
      await tx`update content set status='unknown' where id=${job.content_id}`;
      await audit(tx, job.tenant_id, job.content_id, 'action.unknown', {
        action: action.action,
        code: 'WORKER_INTERRUPTED',
      });
      await finish('unknown');
      return;
    }
    if (action.status !== 'approved') {
      await finish('done');
      return;
    }
    const [source] = await tx<
      SourceRow[]
    >`select * from sources where id=${action.source_id} and tenant_id=${job.tenant_id} for update`;
    const [item] = await tx<
      ContentRow[]
    >`select * from content where id=${job.content_id} and tenant_id=${job.tenant_id} for update`;
    const [latest] =
      await tx`select id,revision from content where source_id=${action.source_id} and external_id=${item?.external_id ?? ''} order by revision desc limit 1`;
    const rules = await currentRules(tx, job.tenant_id);
    const rule = rules.find((r: RuleRow) => r.id === action.rule_id);
    const undo = action.action === 'unhide';
    const policy = source && item ? effectivePolicy(source, item) : undefined;
    const supported =
      source &&
      (source.kind === 'demo' ? demoCapabilities(source.platform) : ['delete']).includes(
        action.action,
      );
    let reason = '';
    if (!source?.enabled || source.mode === 'observe') reason = 'SOURCE_PAUSED_OR_OBSERVE';
    else if (!item || latest?.id !== item.id || item.revision !== action.content_revision)
      reason = 'STALE_CONTENT';
    else if (policy?.mode === 'observe') reason = 'STALE_INTAKE_POLICY';
    else if (
      !supported ||
      (source.kind === 'live' && (source.platform !== 'telegram' || !source.config?.verified))
    )
      reason = 'UNSUPPORTED_ACTION';
    else if (!undo && (!rule || !rule.enabled || rule.version !== action.rule_version))
      reason = 'STALE_RULE';
    else if (
      !action.approved_by &&
      (policy?.mode !== 'automatic' || !policy.automatic_actions.includes(action.action))
    )
      reason = 'APPROVAL_REQUIRED';
    else if (
      undo &&
      (source.kind !== 'demo' || source.platform !== 'facebook' || item.platform_state !== 'hidden')
    )
      reason = 'UNDO_UNAVAILABLE';
    if (!reason && action.approved_by) {
      const [approver] =
        await tx`select m.role from project_memberships m join users u on u.id=m.user_id
          where m.user_id=${action.approved_by} and m.project_id=${job.tenant_id} and not u.password_reset_required`;
      if (!approver || !['admin', 'moderator'].includes(approver.role)) reason = 'APPROVER_REVOKED';
    }
    if (!reason && !undo) {
      const c = item.classification;
      const valid = ClassificationSchema.safeParse(
        c && {
          category: c.category,
          score: c.score,
          confidence: c.confidence,
          rationale: c.rationale,
        },
      );
      if (!valid.success || valid.data.category === 'uncertain' || valid.data.confidence < 0.8)
        reason = 'UNSAFE_CLASSIFICATION';
      else if (
        !rule ||
        !rule.categories.includes(valid.data.category) ||
        valid.data.score < rule.min_score ||
        rule.action !== action.action
      )
        reason = 'RULE_NO_LONGER_MATCHES';
    }
    if (reason) {
      await tx`update actions set status='cancelled',result=${tx.json({ status: 'cancelled', code: reason })} where id=${action.id}`;
      await tx`update content set status='review' where id=${job.content_id}`;
      await audit(tx, job.tenant_id, job.content_id, 'action.cancelled', {
        action: action.action,
        code: reason,
      });
      await finish('done');
      return;
    }
    return { action, item, source };
  });
}
async function execute(job: JobRow, telegram: TelegramAdapter) {
  const prepared = await prepareAction(job);
  if (!prepared) return;
  const { action, item, source } = prepared;
  // Source changes, edits and rule publication can proceed during read-only verification.
  const deletion =
    source.kind === 'live'
      ? await telegram.prepareDeletion(
          decryptSecret(source.config.tokenEncrypted ?? ''),
          String(source.config.chatId),
          item.external_id,
          action.action,
        )
      : undefined;

  const started = await sql.begin(async (tx) => {
    if (!(await lockClaim(tx, job))) return false;
    const changed =
      await tx`update actions set status='executing' where id=${action.id} and tenant_id=${job.tenant_id} and status='approved' returning id`;
    if (!changed.length) {
      await tx`update jobs set status='done',lease_until=null where id=${job.id}`;
      return false;
    }
    // Record the intent before dispatch so an interruption cannot silently repeat a deletion.
    await tx`update jobs set lease_until=now()+interval '90 seconds' where id=${job.id}`;
    await audit(tx, job.tenant_id, item.id, 'action.execution_started', {
      actionId: action.id,
      action: action.action,
      attempt: job.attempts,
      simulated: source.kind === 'demo',
    });
    return true;
  });
  if (!started) return;

  await sql.begin(async (tx: TransactionSql) => {
    if (!(await lockClaim(tx, job))) return;
    const [currentSource] = await tx<
      SourceRow[]
    >`select * from sources where id=${source.id} and tenant_id=${job.tenant_id} for update`;
    const [currentItem] = await tx<
      ContentRow[]
    >`select * from content where id=${item.id} and tenant_id=${job.tenant_id} for update`;
    const [currentAction] = await tx<
      ActionRow[]
    >`select * from actions where id=${action.id} and tenant_id=${job.tenant_id} for update`;
    if (!currentItem || currentAction?.status !== 'executing') {
      await tx`update jobs set status='done',lease_until=null where id=${job.id}`;
      return;
    }
    const [latest] =
      await tx`select id from content where source_id=${source.id} and external_id=${item.external_id} order by revision desc limit 1`;
    // Serialize rule publication with the single bounded dispatch request.
    await lockRule(tx, action.rule_id);
    const [currentRule] = await tx<
      RuleRow[]
    >`select * from rules where id=${action.rule_id} and tenant_id=${job.tenant_id} and archived_at is null order by version desc limit 1`;
    const [approver] = currentAction.approved_by
      ? await tx`select m.role from project_memberships m join users u on u.id=m.user_id
          where m.user_id=${currentAction.approved_by} and m.project_id=${job.tenant_id} and not u.password_reset_required for share of m, u`
      : [];
    const approverRevoked =
      currentAction.approved_by !== null &&
      (!approver || !['admin', 'moderator'].includes(approver.role));
    const policy = currentSource && effectivePolicy(currentSource, currentItem);
    const targetChanged =
      source.kind === 'live' &&
      (!currentSource?.config.verified ||
        currentSource.config.tokenEncrypted !== source.config.tokenEncrypted ||
        currentSource.config.chatId !== source.config.chatId ||
        currentSource.platform !== source.platform ||
        currentSource.kind !== source.kind);
    const stale =
      approverRevoked ||
      !policy ||
      policy.mode === 'observe' ||
      targetChanged ||
      latest?.id !== item.id ||
      currentItem.revision !== action.content_revision ||
      (action.action !== 'unhide' &&
        (!currentRule?.enabled || currentRule?.version !== action.rule_version)) ||
      (!currentAction.approved_by &&
        (policy.mode !== 'automatic' || !policy.automatic_actions.includes(action.action)));
    let result: ActionResult | { status: 'cancelled'; code: string };
    if (stale) result = { status: 'cancelled', code: 'STALE_AUTHORIZATION' };
    else if (!deletion) result = executeDemo(source.platform, action.action);
    else result = deletion.status === 'ready' ? await deletion.dispatch() : deletion;
    const state =
      result.status === 'succeeded'
        ? action.action === 'hide'
          ? 'hidden'
          : action.action === 'unhide'
            ? 'visible'
            : 'deleted'
        : currentItem.platform_state;
    await tx`update actions set status=${result.status},result=${tx.json(result)} where id=${action.id}`;
    await tx`update content set status=${result.status},platform_state=${state} where id=${item.id}`;
    await audit(tx, job.tenant_id, item.id, `action.${result.status}`, {
      action: action.action,
      actionId: action.id,
      result,
      revision: item.revision,
      ruleId: action.rule_id,
      ruleVersion: action.rule_version,
      approvedBy: currentAction.approved_by,
      simulated: source.kind === 'demo',
    });
    await tx`update jobs set status=${result.status === 'unknown' ? 'unknown' : 'done'},lease_until=null where id=${job.id}`;
  });
}

export async function processJob(job: JobRow, telegram = new TelegramAdapter()) {
  const processingStarted = performance.now();
  const heartbeat = setInterval(() => {
    void sql`update jobs set lease_until=now()+interval '90 seconds'
      where id=${job.id} and lease_owner=${workerId} and attempts=${job.attempts} and status='running'
        and lease_until>clock_timestamp()`.catch(() => {
      console.error('Job lease renewal failed; recovery fencing remains active.');
    });
  }, 20000);
  try {
    if (job.kind === 'classify') await classify(job);
    else await execute(job, telegram);
  } catch (error) {
    const failureCode = classifierErrorCode(error) ?? 'WORKFLOW_FAILED';
    // Persist only safe codes; a reclaimed attempt owns its own reconciliation.
    await sql.begin(async (tx: TransactionSql) => {
      if (!(await lockClaim(tx, job))) return;
      const [executing] =
        await tx`select id from actions where id=${job.payload.actionId ?? ''} and tenant_id=${job.tenant_id} and content_id=${job.content_id} and status='executing' for update`;
      if (executing) {
        await tx`update actions set status='unknown',result=${tx.json({ status: 'unknown', code: 'EXECUTION_INTERRUPTED' })} where id=${executing.id}`;
        await tx`update content set status='unknown' where id=${job.content_id}`;
        await tx`update jobs set status='unknown',last_error='EXECUTION_INTERRUPTED',lease_until=null where id=${job.id}`;
        await audit(tx, job.tenant_id, job.content_id, 'action.unknown', {
          actionId: executing.id,
          code: 'EXECUTION_INTERRUPTED',
        });
        return;
      }
      const failed = job.attempts >= 3;
      await tx`update jobs set status=${failed ? 'failed' : 'queued'},available_at=now()+(${Math.min(60, 2 ** job.attempts)}*interval '1 second'),lease_until=null,last_error=${failureCode} where id=${job.id}`;
      if (failed) {
        await tx`update content set status='review' where id=${job.content_id}`;
        await audit(tx, job.tenant_id, job.content_id, 'workflow.failed', {
          code: failureCode,
          attempts: job.attempts,
          ...(job.kind === 'classify' && job.claimed_at
            ? {
                timings: {
                  queueMs: Math.max(0, job.claimed_at.getTime() - job.created_at.getTime()),
                  processingMs: Math.max(0, Date.now() - job.claimed_at.getTime()),
                  attemptMs: Math.round(performance.now() - processingStarted),
                },
              }
            : {}),
        });
      }
    });
  } finally {
    clearInterval(heartbeat);
  }
}
export async function ingestUpdates(
  tx: TransactionSql,
  source: SourceRow,
  updates: TelegramUpdate[],
) {
  let inserted = 0;
  for (const update of updates) {
    const message = update.message ?? update.edited_message;
    if (
      !message ||
      String(message.chat.id) !== String(source.config.chatId) ||
      !['group', 'supergroup'].includes(message.chat.type)
    )
      continue;
    const text = message.text ?? message.caption;
    if (!text || text.length > 16000) continue;
    const externalId = String(message.message_id);
    const [prior] = await tx<
      ContentRow[]
    >`select * from content where source_id=${source.id} and external_id=${externalId} order by revision desc limit 1 for update`;
    if (prior?.text === text) continue;
    const contentId = id(),
      revision = (prior?.revision ?? 0) + 1;
    if (prior) {
      await tx`update actions set status='cancelled',result=${tx.json({ code: 'CONTENT_EDITED' })} where content_id=${prior.id} and status in ('pending','approved')`;
      await tx`update content set status='superseded' where id=${prior.id}`;
      await audit(tx, source.tenant_id, prior.id, 'content.superseded', { newRevision: revision });
    }
    const author = message.from
      ? `${message.from.first_name ?? 'Telegram user'} (${message.from.id})`
      : message.sender_chat
        ? `${message.sender_chat.title ?? 'Anonymous sender'} (${message.sender_chat.id})`
        : 'Unknown sender';
    const context = (
      message.reply_to_message?.text ??
      message.reply_to_message?.caption ??
      ''
    ).slice(0, 4000);
    const rows =
      await tx`insert into content(id,tenant_id,source_id,external_id,revision,author,text,context) values(${contentId},${source.tenant_id},${source.id},${externalId},${revision},${author},${text},${context}) on conflict(source_id,external_id,revision) do nothing returning id`;
    if (rows.length) {
      await tx`insert into jobs(id,tenant_id,content_id,kind) values(${id()},${source.tenant_id},${contentId},'classify')`;
      await audit(tx, source.tenant_id, contentId, 'content.received', {
        platform: 'telegram',
        externalId,
        revision,
        updateId: update.update_id,
      });
      inserted++;
    }
  }
  return inserted;
}
export async function pollTelegram(telegram = new TelegramAdapter()) {
  const sources = await sql<
    SourceRow[]
  >`select * from sources where kind='live' and platform='telegram' and enabled=true`;
  const groups = new Map<string, SourceRow[]>();
  for (const source of sources) {
    if (!source.config?.verified || !source.config?.tokenEncrypted || !source.config.botId)
      continue;
    const key = String(source.config.botId);
    groups.set(key, [...(groups.get(key) ?? []), source]);
  }
  for (const [botId, group] of groups) {
    try {
      await sql.begin(async (tx: TransactionSql) => {
        const [lock] =
          await tx`select pg_try_advisory_xact_lock(hashtext(${`telegram:${botId}`})) as acquired`;
        if (!lock.acquired) return;
        const active = await tx<
          SourceRow[]
        >`select * from sources where id in ${tx(group.map((s) => s.id))} and enabled=true for update`;
        if (!active.length) return;
        const offset = Math.min(...active.map((s: SourceRow) => Number(s.config.offset ?? 0)));
        const updates = await telegram.poll(
          decryptSecret(active[0].config.tokenEncrypted ?? ''),
          offset,
        );
        for (const source of active)
          await ingestUpdates(
            tx,
            source,
            updates.filter((u) => u.update_id >= Number(source.config.offset ?? 0)),
          );
        const next = updates.length ? Math.max(...updates.map((u) => u.update_id)) + 1 : offset;
        for (const source of active) {
          const config = {
            ...source.config,
            offset: Math.max(next, Number(source.config.offset ?? 0)),
            permissionStatus: 'verified',
            lastSyncAt: new Date().toISOString(),
          };
          await tx`update sources set config=${tx.json(config)} where id=${source.id}`;
        }
      });
    } catch {
      for (const source of group)
        await sql`update sources set config=config || ${sql.json({ permissionStatus: 'sync_error' })}::jsonb where id=${source.id}`;
    }
  }
}
