import { z } from 'zod';
import { CategorySchema } from '../../../../packages/contracts/src';

const cohortSchema = z.enum(['sample', 'edge']);
const reviewStatusSchema = z.enum(['pending', 'needs_second_review', 'reviewed', 'disagreed']);
const count = z.number().int().nonnegative();
const duration = z.number().nonnegative().nullable();
const ratio = z.number().min(0).max(1).nullable();

export const benchmarkVerdictSchema = z.enum(['allow', 'delete', 'uncertain']);
export type BenchmarkVerdict = z.infer<typeof benchmarkVerdictSchema>;
export type BenchmarkCategory = z.infer<typeof CategorySchema>;

const runSchema = z.object({
  id: z.string(),
  name: z.string(),
  sampleSize: count,
  itemCount: count,
  createdAt: z.iso.datetime(),
});

const itemSchema = z.object({
  contentId: z.string(),
  cohort: cohortSchema,
  text: z.string(),
  context: z.string().nullable(),
  revision: z.number().int().positive(),
  receivedAt: z.iso.datetime(),
  canLabel: z.boolean(),
  ownLabel: z
    .object({
      category: CategorySchema,
      verdict: benchmarkVerdictSchema,
      needsSecondReview: z.boolean(),
    })
    .nullable(),
  reviewStatus: reviewStatusSchema,
  reveal: z
    .object({
      classification: z
        .object({
          category: CategorySchema,
          score: z.number(),
          confidence: z.number().min(0).max(1),
          model: z.string().nullable(),
          promptVersion: z.string().nullable(),
        })
        .nullable(),
      decision: z
        .object({
          action: z.string().nullable(),
          ruleId: z.string().nullable(),
          ruleVersion: count.nullable(),
        })
        .nullable(),
      outcome: z.enum(['classified', 'failed', 'unclassified']),
      timings: z.object({ queueMs: duration, processingMs: duration, attemptMs: duration }),
    })
    .nullable(),
});

const rateSchema = z.object({
  numerator: count,
  denominator: count,
  value: ratio,
  lower95: ratio,
  upper95: ratio,
});
const latencySchema = z.object({ n: count, p50Ms: duration, p95Ms: duration });
const cohortMetricsSchema = z.object({
  cohort: cohortSchema,
  n: count,
  settled: count,
  excluded: count,
  unclassified: count,
  disagreed: count,
  ambiguous: count,
  pending: count,
  needsSecondReview: count,
  truePositives: count,
  falsePositives: count,
  falseNegatives: count,
  trueNegatives: count,
  agreement: rateSchema,
  precision: rateSchema,
  recall: rateSchema,
  falsePositiveRate: rateSchema,
  categories: z.array(
    z.object({ category: CategorySchema, n: count, matched: count, recall: rateSchema }),
  ),
  timing: z.object({ queue: latencySchema, processing: latencySchema, attempt: latencySchema }),
});

export const benchmarkListSchema = z.object({ items: z.array(runSchema) });
export const benchmarkCreatedSchema = z.object({ run: runSchema });
export const benchmarkDetailSchema = z.object({ run: runSchema, items: z.array(itemSchema) });
export const benchmarkItemResultSchema = z.object({ item: itemSchema });
export const benchmarkMetricsSchema = z.discriminatedUnion('available', [
  z.object({ available: z.literal(false) }),
  z.object({ available: z.literal(true), cohorts: z.array(cohortMetricsSchema) }),
]);

export type BenchmarkRun = z.infer<typeof runSchema>;
export type BenchmarkItem = z.infer<typeof itemSchema>;
export type BenchmarkRate = z.infer<typeof rateSchema>;
export type BenchmarkCohortMetrics = z.infer<typeof cohortMetricsSchema>;
export type BenchmarkMetrics = z.infer<typeof benchmarkMetricsSchema>;
export type BenchmarkLabel = NonNullable<BenchmarkItem['ownLabel']>;

export const benchmarkCohortLabels: Record<BenchmarkItem['cohort'], string> = {
  sample: 'Náhodný vzorek',
  edge: 'Hraniční případy',
};
export const benchmarkReviewLabels: Record<BenchmarkItem['reviewStatus'], string> = {
  pending: 'Čeká na posouzení',
  needs_second_review: 'Čeká na druhé posouzení',
  reviewed: 'Posouzeno',
  disagreed: 'Posuzovatelé se neshodli',
};
export const benchmarkVerdictLabels: Record<BenchmarkVerdict, string> = {
  allow: 'Ponechat zprávu',
  delete: 'Navrhnout smazání',
  uncertain: 'Verdikt nelze určit',
};
