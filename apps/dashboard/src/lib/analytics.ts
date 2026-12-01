import { z } from 'zod';
import { CategorySchema } from '../../../../packages/contracts/src';

export const reportPeriods = [7, 30, 90] as const;
export type ReportPeriod = (typeof reportPeriods)[number];

const count = z.number().int().nonnegative();
const contentCounts = z.object({
  received: count,
  classified: count,
  pending: count,
  review: count,
  failed: count,
  unknown: count,
});

export const projectAnalyticsSchema = z.object({
  days: z.union([z.literal(7), z.literal(30), z.literal(90)]),
  startDate: z.iso.date(),
  endDate: z.iso.date(),
  summary: contentCounts,
  queue: z.object({
    queued: count,
    running: count,
    failed: count,
    oldestQueuedAt: z.iso.datetime().nullable(),
    holdReason: z
      .enum([
        'daily_limit',
        'rate_limited',
        'unavailable',
        'project_model_unverified',
        'classifier_off',
      ])
      .nullable(),
    heldUntil: z.iso.datetime().nullable(),
  }),
  daily: z.array(contentCounts.extend({ date: z.iso.date() })),
  categories: z.array(z.object({ category: CategorySchema, count })),
  outcomes: z.array(z.object({ status: z.enum(['succeeded', 'failed', 'unknown']), count })),
  quality: z.object({
    eligible: count,
    reviewed: count,
    agreed: count,
    falseFlags: count,
    reviewedFlags: count,
  }),
});
export type ProjectAnalytics = z.infer<typeof projectAnalyticsSchema>;

export const feedbackStateSchema = z.object({
  eligible: z.boolean(),
  feedback: z.object({ category: CategorySchema, updatedAt: z.iso.datetime() }).nullable(),
});
export type FeedbackState = z.infer<typeof feedbackStateSchema>;
