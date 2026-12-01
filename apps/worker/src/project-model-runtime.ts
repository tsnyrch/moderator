import type { TransactionSql } from 'postgres';
import type { ClassifierErrorCode } from '../../../packages/agent-mastra/src/errors';
import { projectModelDailyRequests, sql } from '../../../packages/storage-postgres/src/index';

export const availableProjectModel = sql`
  select p.project_id
  from project_model_credentials p
  left join project_model_runtime r on r.project_id=p.project_id
  where p.verification_status='verified'
    and (r.busy_until is null or r.busy_until<=clock_timestamp())
    and (r.held_until is null or r.held_until<=clock_timestamp())
    and (r.usage_day is distinct from (now() at time zone 'UTC')::date or r.request_count<${projectModelDailyRequests})
`;

export async function reserveProjectModel(tx: TransactionSql, projectId: string) {
  const dispatchId = crypto.randomUUID();
  // The reservation counts a request across crashes, and allows only one outbound call at a time.
  // The HTTP deadline is 30 seconds, shorter than this crash-recovery lease.
  const [reserved] = await tx<{ dispatch_id: string }[]>`
    insert into project_model_runtime(project_id,usage_day,request_count,dispatch_id,busy_until)
    values (${projectId},(now() at time zone 'UTC')::date,1,${dispatchId},now()+interval '60 seconds')
    on conflict (project_id) do update set
      usage_day=excluded.usage_day,
      request_count=case when project_model_runtime.usage_day=excluded.usage_day
        then project_model_runtime.request_count+1 else 1 end,
      dispatch_id=excluded.dispatch_id,busy_until=excluded.busy_until,
      hold_reason=null,held_until=null
    where (project_model_runtime.busy_until is null or project_model_runtime.busy_until<=clock_timestamp())
      and (project_model_runtime.held_until is null or project_model_runtime.held_until<=clock_timestamp())
      and (project_model_runtime.usage_day<>excluded.usage_day or project_model_runtime.request_count<${projectModelDailyRequests})
    returning dispatch_id
  `;
  return reserved?.dispatch_id;
}

export async function finishProjectModel(
  projectId: string,
  dispatchId: string,
  error?: ClassifierErrorCode,
) {
  // Release only this invocation. A timed-out worker never clears a later invocation's lease.
  const rateLimited = error === 'PROJECT_MODEL_RATE_LIMITED';
  const unavailable = error === 'PROJECT_MODEL_TIMEOUT' || error === 'PROJECT_MODEL_UNAVAILABLE';
  const delay = rateLimited ? 60 : unavailable ? 20 : 0;
  await sql`
    update project_model_runtime set dispatch_id=null,busy_until=null,
      hold_reason=${delay ? (rateLimited ? 'rate_limited' : 'unavailable') : null},
      held_until=case when ${delay}::int>0 then now()+${delay}::int*interval '1 second' else null end
    where project_id=${projectId} and dispatch_id=${dispatchId}
  `;
}
