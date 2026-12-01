import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as schema from './schema';
export const sql = postgres(
  process.env.DATABASE_URL ?? 'postgres://talkwarden:talkwarden@postgres:5432/talkwarden',
  { max: 10, connect_timeout: 10 },
);
// Drizzle installs transparent JSON serializers on its client. Sharing that
// instance with postgres.js sql.json() would send objects directly to the wire.
// Separate pools preserve each library's serialization contract.
export const ormSql = postgres(
  process.env.DATABASE_URL ?? 'postgres://talkwarden:talkwarden@postgres:5432/talkwarden',
  { max: 3, connect_timeout: 10 },
);
export const db = drizzle(ormSql, { schema });
export * from './schema';

// Both API status and worker eligibility depend on the owner's current membership.
export const activeCodexProjects = sql`
  select s.tenant_id,s.model from settings s
  join local_codex_account a on a.owner_user_id=s.codex_owner_id
  join project_memberships m on m.project_id=s.tenant_id and m.user_id=a.owner_user_id and m.role='admin'
  join users u on u.id=a.owner_user_id and not u.password_reset_required
  where s.classifier='codex'
`;

export const projectModelDailyRequests = 200;
export const configuredClassifierProjects = sql`
  select project_id from project_model_credentials where verification_status='verified'
  union all
  select c.tenant_id from (${activeCodexProjects}) c
  where not exists (select from project_model_credentials p where p.project_id=c.tenant_id)
`;

/** Rule publication and final action dispatch must share this per-rule transaction lock. */
export async function lockRule(tx: postgres.TransactionSql, ruleId: string) {
  await tx`select pg_advisory_xact_lock(hashtext(${ruleId}))`;
}
function key() {
  const value =
    process.env.ENCRYPTION_KEY ||
    readFileSync(process.env.ENCRYPTION_KEY_FILE ?? '/secrets/encryption.key', 'utf8').trim();
  const b = Buffer.from(value, 'hex');
  if (b.length !== 32) throw new Error('ENCRYPTION_KEY must contain 64 hex characters');
  return b;
}
export function encryptSecret(value: string) {
  const iv = randomBytes(12),
    c = createCipheriv('aes-256-gcm', key(), iv);
  return Buffer.concat([iv, c.update(value, 'utf8'), c.final(), c.getAuthTag()]).toString('base64');
}
export function decryptSecret(value: string) {
  const b = Buffer.from(value, 'base64'),
    d = createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(-16));
  return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString('utf8');
}
// Audit callers pass serializable metadata only; secrets and raw provider
// responses must be reduced to safe codes before reaching this persistence API.
export async function appendAudit(
  tx: typeof sql | postgres.TransactionSql,
  tenantId: string,
  event: string,
  actor: string,
  detail: Record<string, unknown> = {},
  contentId: string | null = null,
) {
  await tx`insert into audit(id,tenant_id,content_id,event,actor,detail) values(${crypto.randomUUID()},${tenantId},${contentId},${event},${actor},${tx.json(detail as postgres.JSONValue)})`;
}
