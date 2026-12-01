import { z } from 'zod';

export const projectRoleSchema = z.enum(['admin', 'moderator', 'viewer']);
export const projectSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  role: projectRoleSchema,
  pending: z.number().int().nonnegative(),
  sourceCount: z.number().int().nonnegative(),
  sourceErrors: z.number().int().nonnegative(),
  lastSyncAt: z.iso.datetime().nullable(),
});
export type ProjectSummary = z.infer<typeof projectSummarySchema>;

export const projectRoleLabel: Record<z.infer<typeof projectRoleSchema>, string> = {
  admin: 'Administrátor',
  moderator: 'Moderátor',
  viewer: 'Pozorovatel',
};
