import { Elysia } from 'elysia';
import { z } from 'zod';
import { CategorySchema } from '../../../packages/contracts/src';
import {
  activeCodexProjects,
  appendAudit,
  projectModelDailyRequests,
  sql,
} from '../../../packages/storage-postgres/src';
import { auth } from './auth';
import { fail, parse } from './shared';

const AnalyticsQuery = z.object({
  days: z.enum(['7', '30', '90']).default('30').transform(Number),
});
const FeedbackInput = z.object({ category: CategorySchema }).strict();
type Category = z.infer<typeof CategorySchema>;

interface ContentCounts {
  received: number;
  classified: number;
  pending: number;
  review: number;
  failed: number;
  unknown: number;
}

interface AnalyticsRow {
  start_date: string;
  end_date: string;
  daily: (ContentCounts & { date: string })[];
  categories: { category: Category; count: number }[];
  outcomes: { status: 'succeeded' | 'failed' | 'unknown'; count: number }[];
  queue: {
    queued: number;
    running: number;
    failed: number;
    oldestQueuedAt: string | null;
    holdReason:
      | 'daily_limit'
      | 'rate_limited'
      | 'unavailable'
      | 'project_model_unverified'
      | 'classifier_off'
      | null;
    heldUntil: string | null;
  };
  quality: {
    eligible: number;
    reviewed: number;
    agreed: number;
    falseFlags: number;
    reviewedFlags: number;
  };
}

interface FeedbackRow {
  eligible: boolean;
  category: Category | null;
  updated_at: Date | null;
  revision: number;
}

const feedbackTarget = sql`
  select c.revision, f.category, f.updated_at,
    coalesce(
      s.kind = 'live' and s.platform = 'telegram'
      and c.classification->>'category' = any(${CategorySchema.options}::text[])
      and not exists (
        select 1 from content newer
        where newer.tenant_id = c.tenant_id and newer.source_id = c.source_id
          and newer.external_id = c.external_id and newer.revision > c.revision
      ), false
    ) eligible
  from content c
  join sources s on s.id = c.source_id and s.tenant_id = c.tenant_id
  left join classification_feedback f on f.content_id = c.id and f.tenant_id = c.tenant_id
`;

function feedbackDto(row: FeedbackRow) {
  return {
    eligible: row.eligible,
    feedback:
      row.eligible && row.category && row.updated_at
        ? { category: row.category, updatedAt: row.updated_at.toISOString() }
        : null,
  };
}

export const routes = new Elysia()
  .get('/api/analytics', async ({ request, query }) => {
    const user = await auth(request);
    const { days } = parse(AnalyticsQuery, query);
    // Attribute a logical message to its first intake, while using only its latest revision
    // for the classification, state and human label. An edit shouldn't inflate volume.
    const [report] = await sql<AnalyticsRow[]>`
      with utc_today as (
        select (now() at time zone 'UTC')::date as today
      ), period as (
        select today - (${days}::int - 1) start_date, today end_date from utc_today
      ), day_buckets as (
        select p.start_date + series.day_offset as bucket_day
        from period p cross join generate_series(0, ${days}::int - 1) as series(day_offset)
      ), live_sources as (
        select id, tenant_id from sources
        where tenant_id = ${user.tenant_id} and kind = 'live' and platform = 'telegram'
          and archived_at is null
      ), intakes as (
        select c.tenant_id, c.source_id, c.external_id,
          (c.created_at at time zone 'UTC')::date as bucket_day
        from content c
        join live_sources s on s.id = c.source_id and s.tenant_id = c.tenant_id
        cross join period p
        where c.tenant_id = ${user.tenant_id}
          and c.created_at >= (p.start_date::timestamp at time zone 'UTC')
          and c.created_at < ((p.end_date + 1)::timestamp at time zone 'UTC')
          and not exists (
            select 1 from content older
            where older.tenant_id = c.tenant_id and older.source_id = c.source_id
              and older.external_id = c.external_id and older.revision < c.revision
          )
      ), latest as (
        select i.bucket_day, c.status, c.classification->>'category' category, f.category feedback
        from intakes i
        cross join lateral (
          select id, status, classification from content
          where tenant_id = i.tenant_id and source_id = i.source_id and external_id = i.external_id
          order by revision desc limit 1
        ) c
        left join classification_feedback f on f.content_id = c.id and f.tenant_id = i.tenant_id
      ), messages as (
        select bucket_day, status,
          case when category = any(${CategorySchema.options}::text[]) then category end category,
          feedback
        from latest
      ), daily as (
        select d.bucket_day::text as date, count(m.bucket_day)::int received, count(m.category)::int classified,
          count(*) filter (where status = 'pending')::int pending,
          count(*) filter (where status = 'review')::int review,
          count(*) filter (where status = 'failed')::int failed,
          count(*) filter (where status = 'unknown')::int unknown
        from day_buckets d left join messages m on m.bucket_day = d.bucket_day
        group by d.bucket_day
      ), categories as (
        select category, count(*)::int count from messages
        where category is not null group by category
      ), outcomes as (
        select split_part(a.event, '.', 2) status, count(*)::int count
        from audit a
        join content c on c.id = a.content_id and c.tenant_id = a.tenant_id
        join live_sources s on s.id = c.source_id and s.tenant_id = c.tenant_id
        cross join period p
        where a.tenant_id = ${user.tenant_id}
          and a.created_at >= (p.start_date::timestamp at time zone 'UTC')
          and a.created_at < ((p.end_date + 1)::timestamp at time zone 'UTC')
          and a.event in ('action.succeeded', 'action.failed', 'action.unknown')
        group by a.event
      ), queue as (
        -- Queue state spans all dates; superseded revisions no longer need operator attention.
        select count(*) filter (where j.status = 'queued')::int queued,
          count(*) filter (where j.status = 'running')::int running,
          count(*) filter (where j.status = 'failed')::int failed,
          to_char((min(j.created_at) filter (where j.status = 'queued')) at time zone 'UTC',
            'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') "oldestQueuedAt"
        from jobs j
        join content c on c.id = j.content_id and c.tenant_id = j.tenant_id
        join live_sources s on s.id = c.source_id and s.tenant_id = c.tenant_id
        where j.tenant_id = ${user.tenant_id} and j.kind = 'classify'
          and j.status in ('queued', 'running', 'failed')
          and not exists (
            select 1 from content newer
            where newer.tenant_id = c.tenant_id and newer.source_id = c.source_id
              and newer.external_id = c.external_id and newer.revision > c.revision
          )
      ), queue_hold as (
        select
          case
            when p.project_id is null then case when c.tenant_id is null then 'classifier_off' end
            when p.verification_status<>'verified' then 'project_model_unverified'
            when r.usage_day=(now() at time zone 'UTC')::date
              and r.request_count>=${projectModelDailyRequests} then 'daily_limit'
            when r.held_until>now() then r.hold_reason
          end as reason,
          case
            when p.verification_status='verified' and r.usage_day=(now() at time zone 'UTC')::date
              and r.request_count>=${projectModelDailyRequests}
              then ((r.usage_day + 1)::timestamp at time zone 'UTC')
            when p.verification_status='verified' and r.held_until>now() then r.held_until
          end as until
        from (select ${user.tenant_id}::text id) t
        left join project_model_credentials p on p.project_id=t.id
        left join project_model_runtime r on r.project_id=t.id
        left join (${activeCodexProjects}) c on c.tenant_id=t.id
      ), quality as (
        select count(category)::int eligible, count(feedback)::int reviewed,
          count(*) filter (where category = feedback)::int agreed,
          count(*) filter (
            where category in ('insult', 'threat', 'profanity', 'spam') and feedback = 'normal'
          )::int "falseFlags",
          count(*) filter (
            where category in ('insult', 'threat', 'profanity', 'spam') and feedback <> 'uncertain'
          )::int "reviewedFlags"
        from messages where category is not null
      )
      select p.start_date::text start_date, p.end_date::text end_date,
        (select jsonb_agg(to_jsonb(d) order by d.date) from daily d) daily,
        (select coalesce(jsonb_agg(to_jsonb(c) order by c.count desc, c.category), '[]') from categories c) categories,
        (select coalesce(jsonb_agg(to_jsonb(o) order by o.status), '[]') from outcomes o) outcomes,
        (select to_jsonb(q) || jsonb_build_object(
          'holdReason', case when q.queued>0 then h.reason end,
          'heldUntil', case when q.queued>0 then
            to_char(h.until at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end
        ) from queue q cross join queue_hold h) queue,
        (select to_jsonb(q) from quality q) quality
      from period p
    `;
    const summary = report.daily.reduce<ContentCounts>(
      (total, day) => ({
        received: total.received + day.received,
        classified: total.classified + day.classified,
        pending: total.pending + day.pending,
        review: total.review + day.review,
        failed: total.failed + day.failed,
        unknown: total.unknown + day.unknown,
      }),
      { received: 0, classified: 0, pending: 0, review: 0, failed: 0, unknown: 0 },
    );
    return {
      days,
      startDate: report.start_date,
      endDate: report.end_date,
      summary,
      daily: report.daily,
      categories: report.categories,
      outcomes: report.outcomes,
      queue: report.queue,
      quality: report.quality,
    };
  })
  .get('/api/content/:id/feedback', async ({ request, params }) => {
    const user = await auth(request);
    const [target] = await sql<FeedbackRow[]>`
      ${feedbackTarget} where c.tenant_id = ${user.tenant_id} and c.id = ${params.id}
    `;
    if (!target) fail(404, 'Obsah nenalezen.');
    return feedbackDto(target);
  })
  .put('/api/content/:id/feedback', async ({ request, params, body }) => {
    const user = await auth(request, ['admin', 'moderator']);
    const { category } = parse(FeedbackInput, body);
    return sql.begin(async (tx) => {
      // Intake takes a shared lock on this row. Holding it through the write keeps a
      // concurrent Telegram edit from superseding this revision after validation.
      const [source] = await tx`
        select s.id from sources s
        join content c on c.source_id = s.id and c.tenant_id = s.tenant_id
        where s.tenant_id = ${user.tenant_id} and c.id = ${params.id}
        for update of s
      `;
      if (!source) fail(404, 'Obsah nenalezen.');
      const [target] = await tx<FeedbackRow[]>`
        ${feedbackTarget} where c.tenant_id = ${user.tenant_id} and c.id = ${params.id}
      `;
      if (!target) fail(404, 'Obsah nenalezen.');
      if (!target.eligible) fail(409, 'Hodnotit lze aktuální vyhodnocenou živou zprávu.');
      if (target.category === category) return feedbackDto(target);
      const [saved] = await tx<{ updated_at: Date }[]>`
        insert into classification_feedback (tenant_id, content_id, user_id, category)
        values (${user.tenant_id}, ${params.id}, ${user.id}, ${category})
        on conflict (content_id) do update
          set user_id = excluded.user_id, category = excluded.category, updated_at = now()
          where classification_feedback.tenant_id = excluded.tenant_id
        returning updated_at
      `;
      await appendAudit(
        tx,
        user.tenant_id,
        'classification.feedback',
        user.id,
        { category, revision: target.revision },
        params.id,
      );
      return feedbackDto({ ...target, category, updated_at: saved.updated_at });
    });
  });
