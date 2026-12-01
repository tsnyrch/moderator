import { z } from 'zod';
export const CategorySchema = z.enum([
  'normal',
  'insult',
  'threat',
  'profanity',
  'spam',
  'uncertain',
]);
export const ClassificationSchema = z
  .object({
    category: CategorySchema,
    score: z.number().int().min(1).max(10),
    confidence: z.number().min(0).max(1),
    rationale: z.string().min(1).max(1000),
  })
  .strict();
export type Classification = z.infer<typeof ClassificationSchema>;
export const RuleSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    categories: z.array(CategorySchema).min(1).max(6),
    minScore: z.number().int().min(1).max(10),
    action: z.enum(['hide', 'delete', 'ban']),
    enabled: z.boolean().default(true),
  })
  .strict();
export type Rule = z.infer<typeof RuleSchema>;
export type Action = 'hide' | 'unhide' | 'delete' | 'ban';
export type Mode = 'observe' | 'approval' | 'automatic';
export interface ContentItem {
  id: string;
  tenantId: string;
  sourceId: string;
  externalId: string;
  revision: number;
  author: string;
  text: string;
  context: string;
  platform?: string;
}
export interface Capability {
  action: Action;
  reversible: boolean;
}
export const SourceModeSchema = z
  .object({
    mode: z.enum(['observe', 'approval', 'automatic']),
    automaticActions: z
      .array(z.enum(['hide', 'delete', 'ban']))
      .max(3)
      .optional(),
    enabled: z.boolean().optional(),
  })
  .strict();
