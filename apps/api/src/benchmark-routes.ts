import { Elysia } from 'elysia';
import type postgres from 'postgres';
import { z } from 'zod';
import { CategorySchema, ClassificationSchema } from '../../../packages/contracts/src';
import { appendAudit, sql } from '../../../packages/storage-postgres/src';
import { auth } from './auth';
import { fail, parse, uid } from './shared';

const CreateRun = z
  .object({
    name: z.string().trim().min(1).max(120),
    sampleSize: z.number().int().min(1).max(500),
  })
  .strict();
const AddEdge = z.object({ contentId: z.string().min(1).max(256) }).strict();
const Label = z
  .object({
    category: CategorySchema,
    verdict: z.enum(['allow', 'delete', 'uncertain']),
    needsSecondReview: z.boolean().default(false),
  })
  .strict();
const Classification = ClassificationSchema.omit({ rationale: true })
  .extend({
    model: z.string().max(120).nullish(),
    promptVersion: z.string().max(120).nullish(),
  })
  .strip();
const Timings = z.object({
  queueMs: z.number().nonnegative().nullish(),
  processingMs: z.number().nonnegative().nullish(),
  attemptMs: z.number().nonnegative().nullish(),
});
const Provenance = z.object({
  classification: z.unknown(),
  decision: z
    .object({
      action: z.enum(['delete', 'hide', 'unhide', 'ban']).nullable(),
      ruleId: z.string().nullish(),
      ruleVersion: z.number().int().positive().nullish(),
    })
    .nullish(),
  outcome: z.enum(['classified', 'failed', 'unclassified']),
  timings: Timings.nullish(),
});
type Category = z.infer<typeof CategorySchema>;
type HumanLabel = z.infer<typeof Label>;
type StoredLabel = HumanLabel & { actorId: string };
type Cohort = 'sample' | 'edge';

interface RunRow {
  id: string;
  name: string;
  sample_size: number;
  item_count: number;
  created_at: Date;
}
interface ItemRow {
  content_id: string;
  cohort: Cohort;
  text: string;
  context: string;
  revision: number;
  received_at: Date;
  provenance: unknown;
  labels: StoredLabel[];
}

function runDto(row: RunRow) {
  return {
    id: row.id,
    name: row.name,
    sampleSize: row.sample_size,
    itemCount: row.item_count,
    createdAt: row.created_at.toISOString(),
  };
}

const runSelection = sql`
  select r.id, r.name, r.sample_size, r.created_at,
    (select count(*)::int from benchmark_items i where i.run_id=r.id and i.tenant_id=r.tenant_id)
      item_count
  from benchmark_runs r
`;

// The result and revisions are frozen at selection. Mutable operational labels, execution
// state, author identifiers and provider diagnostics do not belong in the benchmark.
const eligibleEvidence = sql`
  select c.id, c.tenant_id, jsonb_build_object(
    'revision', c.revision,
    'classification', case when c.classification is not null then jsonb_build_object(
      'category', c.classification->'category', 'score', c.classification->'score',
      'confidence', c.classification->'confidence', 'model', c.classification->'model',
      'promptVersion', c.classification->'promptVersion'
    ) end,
    'decision', case when c.decision is not null then jsonb_build_object(
      'action', c.decision->'action', 'ruleId', c.decision->'ruleId',
      'ruleVersion', c.decision->'ruleVersion'
    ) end,
    'outcome', case when c.classification is not null then 'classified'
      when j.status='failed' then 'failed' else 'unclassified' end,
    'timings', evidence.detail->'timings'
  ) provenance
  from content c
  join sources s on s.id=c.source_id and s.tenant_id=c.tenant_id
  left join jobs j on j.content_id=c.id and j.tenant_id=c.tenant_id and j.kind='classify'
  left join lateral (
    select detail from audit a
    where a.tenant_id=c.tenant_id and a.content_id=c.id
      and a.event=case when c.classification is null then 'workflow.failed' else 'classification.proposed' end
    order by a.created_at desc, a.id desc limit 1
  ) evidence on true
  where s.kind='live' and s.platform='telegram' and s.archived_at is null
`;

const itemSelection = sql`
  select i.content_id, i.cohort, c.text, c.context, c.revision, c.created_at received_at, i.provenance,
    coalesce(labels.items, '[]'::jsonb) labels
  from benchmark_items i
  join content c on c.tenant_id=i.tenant_id and c.id=i.content_id
  left join lateral (
    select jsonb_agg(jsonb_build_object('actorId', l.actor_id, 'category', l.category,
      'verdict', l.verdict, 'needsSecondReview', l.needs_second_review)
      order by l.created_at, l.actor_id) items
    from benchmark_labels l where l.run_id=i.run_id and l.tenant_id=i.tenant_id and l.content_id=i.content_id
  ) labels on true
`;

async function loadItems(
  connection: typeof sql | postgres.TransactionSql,
  project: string,
  run: string,
  content?: string,
) {
  return connection<ItemRow[]>`
    ${itemSelection} where i.tenant_id=${project} and i.run_id=${run}
    ${content === undefined ? sql`` : sql`and i.content_id=${content}`}
    order by i.cohort desc, i.created_at, i.content_id
  `;
}

function reviewState(labels: StoredLabel[]) {
  const [first, second] = labels;
  if (!first) return { status: 'pending' as const, settled: null };
  const needsSecond =
    first.needsSecondReview ||
    first.category === 'threat' ||
    first.category === 'uncertain' ||
    first.verdict === 'uncertain';
  if (needsSecond && !second) return { status: 'needs_second_review' as const, settled: null };
  if (second && (first.category !== second.category || first.verdict !== second.verdict))
    return { status: 'disagreed' as const, settled: null };
  return { status: 'reviewed' as const, settled: first };
}

function canLabel(row: ItemRow, actor: string) {
  const { status } = reviewState(row.labels);
  return (
    (status === 'pending' || status === 'needs_second_review') &&
    !row.labels.some((label) => label.actorId === actor)
  );
}

function readProvenance(value: unknown) {
  const stored = Provenance.parse(value);
  const classification = Classification.safeParse(stored.classification);
  return {
    outcome: stored.outcome,
    classification: classification.success
      ? {
          category: classification.data.category,
          score: classification.data.score,
          confidence: classification.data.confidence,
          model: classification.data.model ?? null,
          promptVersion: classification.data.promptVersion ?? null,
        }
      : null,
    decision: stored.decision
      ? {
          action: stored.decision.action,
          ruleId: stored.decision.ruleId ?? null,
          ruleVersion: stored.decision.ruleVersion ?? null,
        }
      : null,
    timings: {
      queueMs: stored.timings?.queueMs ?? null,
      processingMs: stored.timings?.processingMs ?? null,
      attemptMs: stored.timings?.attemptMs ?? null,
    },
  };
}

function itemDto(row: ItemRow, actor: string) {
  const { status } = reviewState(row.labels);
  const own = row.labels.find((label) => label.actorId === actor);
  return {
    contentId: row.content_id,
    cohort: row.cohort,
    text: row.text,
    context: row.context,
    revision: row.revision,
    receivedAt: row.received_at.toISOString(),
    canLabel: canLabel(row, actor),
    ownLabel: own
      ? {
          category: own.category,
          verdict: own.verdict,
          needsSecondReview: own.needsSecondReview,
        }
      : null,
    reviewStatus: status,
    // Do not parse or spread model fields into any pre-label response, including edge creation.
    reveal:
      own && (status === 'reviewed' || status === 'disagreed')
        ? readProvenance(row.provenance)
        : null,
  };
}

function proportion(numerator: number, denominator: number) {
  if (!denominator) return { numerator, denominator, value: null, lower95: null, upper95: null };
  const z95 = 1.95996398454;
  const value = numerator / denominator;
  const scale = 1 + z95 ** 2 / denominator;
  const midpoint = (value + z95 ** 2 / (2 * denominator)) / scale;
  const error =
    (z95 * Math.sqrt((value * (1 - value)) / denominator + z95 ** 2 / (4 * denominator ** 2))) /
    scale;
  return {
    numerator,
    denominator,
    value,
    lower95: Math.max(0, midpoint - error),
    upper95: Math.min(1, midpoint + error),
  };
}

function latency(samples: (number | null)[]) {
  const ordered = samples.filter((value) => value !== null).sort((a, b) => a - b);
  const nth = (p: number) => ordered[Math.ceil(ordered.length * p) - 1] ?? null;
  return { n: ordered.length, p50Ms: nth(0.5), p95Ms: nth(0.95) };
}

function metrics(cohort: Cohort, rows: ItemRow[]) {
  const evaluated = rows
    .filter((row) => row.cohort === cohort)
    .map((row) => ({
      review: reviewState(row.labels),
      model: readProvenance(row.provenance),
    }));
  const settled = evaluated.flatMap(({ review, model }) =>
    review.settled ? [{ human: review.settled, model }] : [],
  );
  const decisions = settled.filter(({ human }) => human.verdict !== 'uncertain');
  const predictedDelete = ({ model }: (typeof decisions)[number]) =>
    model.classification !== null && model.decision?.action === 'delete';
  const truePositives = decisions.filter(
    (item) => predictedDelete(item) && item.human.verdict === 'delete',
  ).length;
  const falsePositives = decisions.filter(
    (item) => predictedDelete(item) && item.human.verdict === 'allow',
  ).length;
  const falseNegatives = decisions.filter(
    (item) => !predictedDelete(item) && item.human.verdict === 'delete',
  ).length;
  const trueNegatives = decisions.length - truePositives - falsePositives - falseNegatives;
  const humanNormal = decisions.filter(
    ({ human }) => human.category === 'normal' && human.verdict === 'allow',
  );
  const flaggedNormal = humanNormal.filter(predictedDelete).length;
  return {
    cohort,
    n: evaluated.length,
    settled: settled.length,
    excluded: evaluated.length - decisions.length,
    unclassified: evaluated.filter(({ model }) => !model.classification).length,
    disagreed: evaluated.filter(({ review }) => review.status === 'disagreed').length,
    pending: evaluated.filter(({ review }) => review.status === 'pending').length,
    needsSecondReview: evaluated.filter(({ review }) => review.status === 'needs_second_review')
      .length,
    ambiguous: settled.length - decisions.length,
    truePositives,
    falsePositives,
    falseNegatives,
    trueNegatives,
    // Failing to classify creates no delete proposal. It remains visible in both coverage and recall.
    agreement: proportion(
      settled.filter(({ human, model }) => human.category === model.classification?.category)
        .length,
      settled.length,
    ),
    precision: proportion(truePositives, truePositives + falsePositives),
    recall: proportion(truePositives, truePositives + falseNegatives),
    falsePositiveRate: proportion(flaggedNormal, humanNormal.length),
    categories: CategorySchema.options.map((category: Category) => {
      const expected = settled.filter(({ human }) => human.category === category);
      const matched = expected.filter(
        ({ model }) => model.classification?.category === category,
      ).length;
      return {
        category,
        n: expected.length,
        matched,
        recall: proportion(matched, expected.length),
      };
    }),
    timing: {
      queue: latency(evaluated.map(({ model }) => model.timings.queueMs)),
      processing: latency(evaluated.map(({ model }) => model.timings.processingMs)),
      attempt: latency(evaluated.map(({ model }) => model.timings.attemptMs)),
    },
  };
}

export const routes = new Elysia()
  .get('/api/benchmarks', async ({ request }) => {
    const user = await auth(request);
    const rows = await sql<RunRow[]>`
      ${runSelection} where r.tenant_id=${user.tenant_id} order by r.created_at desc, r.id desc
    `;
    return { items: rows.map(runDto) };
  })
  .post('/api/benchmarks', async ({ request, body }) => {
    const user = await auth(request, ['admin']);
    const input = parse(CreateRun, body);
    const run = await sql.begin(async (tx) => {
      const id = uid();
      const seed = uid();
      await tx`insert into benchmark_runs(id,tenant_id,name,seed,sample_size)
        values(${id},${user.tenant_id},${input.name},${seed},${input.sampleSize})`;
      const selected = await tx`
        insert into benchmark_items(run_id,tenant_id,content_id,cohort,provenance)
        select ${id}, eligible.tenant_id, eligible.id,'sample',eligible.provenance
        from (
          ${eligibleEvidence} and c.tenant_id=${user.tenant_id}
            and not exists (
              select 1 from content newer where newer.tenant_id=c.tenant_id and newer.source_id=c.source_id
                and newer.external_id=c.external_id and newer.revision>c.revision
            )
        ) eligible
        order by md5(${seed} || eligible.id), eligible.id limit ${input.sampleSize}
        returning content_id
      `;
      if (!selected.length) fail(409, 'Projekt zatím nemá přijaté zprávy z Telegramu.');
      await appendAudit(tx, user.tenant_id, 'benchmark.created', user.id, {
        runId: id,
        sampleSize: selected.length,
      });
      const [created] = await tx<
        RunRow[]
      >`${runSelection} where r.tenant_id=${user.tenant_id} and r.id=${id}`;
      return runDto(created);
    });
    return { run };
  })
  .get('/api/benchmarks/:id', async ({ request, params }) => {
    const user = await auth(request, ['admin', 'moderator']);
    const [[run], rows] = await Promise.all([
      sql<RunRow[]>`${runSelection} where r.tenant_id=${user.tenant_id} and r.id=${params.id}`,
      loadItems(sql, user.tenant_id, params.id),
    ]);
    if (!run) fail(404, 'Benchmark nebyl nalezen.');
    return { run: runDto(run), items: rows.map((row) => itemDto(row, user.id)) };
  })
  .post('/api/benchmarks/:id/items', async ({ request, params, body }) => {
    const user = await auth(request, ['admin']);
    const { contentId } = parse(AddEdge, body);
    const item = await sql.begin(async (tx) => {
      const [run] = await tx`select id from benchmark_runs where id=${params.id}
        and tenant_id=${user.tenant_id} for update`;
      if (!run) fail(404, 'Benchmark nebyl nalezen.');
      const [count] = await tx<{ count: number }[]>`select count(*)::int count from benchmark_items
        where run_id=${params.id} and tenant_id=${user.tenant_id} and cohort='edge'`;
      if (count.count >= 500) fail(409, 'Benchmark už obsahuje 500 ručně přidaných případů.');
      const [added] = await tx`
        insert into benchmark_items(run_id,tenant_id,content_id,cohort,provenance)
        select ${params.id}, eligible.tenant_id, eligible.id,'edge',eligible.provenance
        from (${eligibleEvidence} and c.tenant_id=${user.tenant_id} and c.id=${contentId}) eligible
        on conflict(run_id,content_id) do nothing returning content_id
      `;
      if (!added) fail(409, 'Zpráva už v benchmarku je nebo nemá dostupný výsledek.');
      await appendAudit(
        tx,
        user.tenant_id,
        'benchmark.edge_added',
        user.id,
        { runId: params.id },
        contentId,
      );
      const [row] = await loadItems(tx, user.tenant_id, params.id, contentId);
      return itemDto(row, user.id);
    });
    return { item };
  })
  .post('/api/benchmarks/:id/items/:contentId/labels', async ({ request, params, body }) => {
    const user = await auth(request, ['admin', 'moderator']);
    const input = parse(Label, body);
    const item = await sql.begin(async (tx) => {
      // Ordering and eligibility of independent reviews are consistent under simultaneous submissions.
      const [locked] = await tx`select content_id from benchmark_items where run_id=${params.id}
        and tenant_id=${user.tenant_id} and content_id=${params.contentId} for update`;
      if (!locked) fail(404, 'Položka benchmarku nebyla nalezena.');
      const [row] = await loadItems(tx, user.tenant_id, params.id, params.contentId);
      if (!canLabel(row, user.id)) fail(409, 'Tuto položku už nemůžete hodnotit.');
      await tx`
        insert into benchmark_labels(run_id,tenant_id,content_id,actor_id,category,verdict,needs_second_review,created_at)
        values(${params.id},${user.tenant_id},${params.contentId},${user.id},${input.category},
          ${input.verdict},${input.needsSecondReview},clock_timestamp())
      `;
      await appendAudit(
        tx,
        user.tenant_id,
        'benchmark.review_recorded',
        user.id,
        { runId: params.id },
        params.contentId,
      );
      return itemDto({ ...row, labels: [...row.labels, { ...input, actorId: user.id }] }, user.id);
    });
    return { item };
  })
  .get('/api/benchmarks/:id/metrics', async ({ request, params }) => {
    const user = await auth(request);
    const [run] =
      await sql`select id from benchmark_runs where tenant_id=${user.tenant_id} and id=${params.id}`;
    if (!run) fail(404, 'Benchmark nebyl nalezen.');
    const rows = await loadItems(sql, user.tenant_id, params.id);
    if (user.role !== 'viewer' && rows.some((row) => canLabel(row, user.id)))
      return { available: false, cohorts: [] };
    return { available: true, cohorts: [metrics('sample', rows), metrics('edge', rows)] };
  });
