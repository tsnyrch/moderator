import { z } from 'zod';
import { sql, appendAudit } from './index';

const input = z
  .object({
    email: z
      .string()
      .trim()
      .email()
      .max(200)
      .transform((email) => email.toLowerCase()),
    password: z.string().min(12).max(200),
    recoverPilot: z.boolean().default(false),
  })
  .strict();

try {
  const parsed = input.safeParse(await Bun.stdin.json());
  if (!parsed.success || parsed.data.email.endsWith('@demo.local'))
    throw new Error('Provide a real email and a password of at least 12 characters.');
  const { email, password, recoverPilot } = parsed.data;
  const hash = await Bun.password.hash(password, { algorithm: 'argon2id' });

  await sql.begin(async (tx) => {
    // Preserve the old account ID when recovering the pilot, including its audit and Codex ownership.
    if (recoverPilot) {
      const [account] = await tx`update users
        set email=${email},password_hash=${hash},password_reset_required=false
        where id='user-admin' and (password_reset_required or email='admin@demo.local') returning id`;
      if (!account) throw new Error('There is no legacy pilot administrator to recover.');
      for (const row of await tx`select project_id from project_memberships where user_id=${account.id}`)
        await appendAudit(tx, row.project_id, 'account.recovered', account.id);
      return;
    }
    const inserted = await tx`insert into users (id,email,password_hash)
      values (${crypto.randomUUID()},${email},${hash}) on conflict (email) do nothing returning id`;
    if (!inserted.length) throw new Error('An account already exists for this email.');
  });
  console.info('Local account provisioned.');
} catch (error) {
  // Input and database errors can contain sensitive parameters.
  const message =
    error instanceof Error &&
    [
      'Provide a real email and a password of at least 12 characters.',
      'There is no legacy pilot administrator to recover.',
      'An account already exists for this email.',
    ].includes(error.message)
      ? error.message
      : 'Account provisioning failed.';
  console.error(message);
  process.exitCode = 1;
} finally {
  await sql.end();
}
