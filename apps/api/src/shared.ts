import { z } from 'zod';
import { sql } from '../../../packages/storage-postgres/src';
import { capabilities } from '../../../packages/moderation-core/src';
// Raw SQL projections and JSONB are untyped at the database boundary. Keep that
// flexibility here; HTTP inputs and model outputs are validated with Zod.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Dynamic SQL projections/JSONB are normalized here; validated HTTP/model boundaries stay typed.
export type ApiRow = Record<string, any>;
export const uid = () => crypto.randomUUID();
const bridge = process.env.CODEX_BRIDGE_URL ?? 'http://codex-bridge:3002';
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function fail(status: number, message: string): never {
  throw new HttpError(status, message);
}
export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const p = schema.safeParse(value);
  if (!p.success) fail(400, 'Neplatné vstupní údaje.');
  return p.data;
}
export const camel = (r: ApiRow): ApiRow =>
  r &&
  Object.fromEntries(
    Object.entries(r).map(([k, v]) => [k.replace(/_([a-z])/g, (_, x) => x.toUpperCase()), v]),
  );
const SOURCE_SYNC_STALE_MS = 120_000;

export function sourceDTO(s: ApiRow) {
  const { config, ...r } = camel(s);
  const lastSyncAt = typeof config.lastSyncAt === 'string' ? config.lastSyncAt : null;
  const syncTime = lastSyncAt === null ? NaN : Date.parse(lastSyncAt);
  const hasSynced = Number.isFinite(syncTime);
  // Polling confirms that the Bot API responded, but does not recheck moderation rights.
  let connectionStatus = 'waiting';
  if (s.kind === 'demo') connectionStatus = 'demo';
  else if (!s.enabled) connectionStatus = 'paused';
  else if (config.permissionStatus === 'sync_error') connectionStatus = 'sync_error';
  else if (hasSynced)
    connectionStatus = Date.now() - syncTime > SOURCE_SYNC_STALE_MS ? 'stale' : 'synced';

  return {
    ...r,
    capabilities: capabilities(s.platform),
    connectionStatus,
    chatId: config.chatId ?? null,
    permissionStatus: config.permissionStatus ?? null,
    lastSyncAt: hasSynced ? lastSyncAt : null,
  };
}
export async function bridgeRequest(path: string, method = 'GET') {
  try {
    const r = await fetch(bridge + path, { method, signal: AbortSignal.timeout(12000) });
    if (!r.ok) fail(503, 'Codex momentálně není dostupný.');
    return (await r.json()) as ApiRow;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    fail(503, 'Codex momentálně není dostupný.');
  }
}
export async function sourcesFor(tenant: string) {
  return (
    await sql`select * from sources where tenant_id=${tenant} and archived_at is null order by name`
  ).map(sourceDTO);
}
