import { sql } from './index';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';
const p = process.env.ENCRYPTION_KEY_FILE ?? '/secrets/encryption.key';
if (!process.env.ENCRYPTION_KEY && !existsSync(p)) {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
}
await sql.begin(async (tx) => {
  await tx`select pg_advisory_xact_lock(191001)`;
  await tx.unsafe(await Bun.file(new URL('./migration.sql', import.meta.url)).text());
  const [prune] =
    await tx`insert into applied_data_migrations(id) values('prune-legacy-demo-project')
    on conflict do nothing returning id`;
  if (prune)
    await tx.unsafe(await Bun.file(new URL('./prune-demo-project.sql', import.meta.url)).text());
});
console.info('Domain migration complete');
await sql.end();
