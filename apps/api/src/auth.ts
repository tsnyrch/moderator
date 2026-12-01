import { Elysia } from 'elysia';
import { z } from 'zod';
import type { TransactionSql } from 'postgres';
import { sql, appendAudit } from '../../../packages/storage-postgres/src';
import { fail, parse, uid } from './shared';

type Role = 'admin' | 'moderator' | 'viewer';

interface Account {
  id: string;
  email: string;
  csrf: string;
}

interface ProjectSummary {
  id: string;
  name: string;
  role: Role;
  pending: number;
  sourceCount: number;
  sourceErrors: number;
  lastSyncAt: string | null;
}

const localDemoLoginAllowed = ['localhost', '127.0.0.1', '[::1]'].includes(
  URL.parse(process.env.UI_ORIGIN ?? 'http://localhost:19100')?.hostname ?? '',
);

function cookie(request: Request) {
  return request.headers
    .get('cookie')
    ?.split(';')
    .map((value) => value.trim())
    .find((value) => value.startsWith('tw_session='))
    ?.slice(11);
}

function origin(request: Request) {
  const value = request.headers.get('origin');
  const allowed = (
    process.env.ALLOWED_ORIGINS ??
    process.env.UI_ORIGIN ??
    'http://localhost:19100,http://127.0.0.1:19100'
  ).split(',');
  if (value && !allowed.includes(value)) fail(403, 'Nepovolený původ požadavku.');
}

async function authenticateAccount(request: Request) {
  origin(request);
  const sessionId = cookie(request);
  if (!sessionId) fail(401, 'Přihlaste se.');
  const [account] = await sql<Account[]>`
    select u.id,u.email,s.csrf from sessions s join users u on u.id=s.user_id
    where s.id=${sessionId} and s.expires_at>now() and not u.password_reset_required
      and (${localDemoLoginAllowed} or u.id<>'user-admin' or u.email<>'admin@demo.local')
  `;
  if (!account) fail(401, 'Přihlášení vypršelo.');
  if (
    !['GET', 'HEAD'].includes(request.method) &&
    request.headers.get('x-csrf-token') !== account.csrf
  )
    fail(403, 'Neplatný CSRF token.');
  return account;
}

export async function auth(request: Request, roles: Role[] = ['admin', 'moderator', 'viewer']) {
  const account = await authenticateAccount(request);
  const projectId = request.headers.get('x-project-id');
  const [membership, alternative] = await sql<{ tenant_id: string; role: Role }[]>`
    select m.project_id tenant_id,m.role from project_memberships m
    join projects p on p.id=m.project_id
    where m.user_id=${account.id}
      ${projectId === null ? sql`` : sql`and m.project_id=${projectId}`}
    order by p.created_at,p.id limit 2
  `;
  if (alternative) fail(400, 'Vyberte projekt, ve kterém chcete pracovat.');
  if (!membership || !roles.includes(membership.role))
    fail(403, 'Pro tento projekt nebo akci nemáte oprávnění.');
  return { ...account, ...membership };
}

async function lockAdministrativeMembership(
  tx: TransactionSql,
  account: Awaited<ReturnType<typeof auth>>,
) {
  // Serialize changes for this project and recheck the acting administrator after waiting.
  await tx`select id from projects where id=${account.tenant_id} for update`;
  const [administrator] = await tx`select user_id from project_memberships
    where project_id=${account.tenant_id} and user_id=${account.id} and role='admin'`;
  if (!administrator) fail(403, 'Členství může upravit jen administrátor.');
}

async function projectsFor(userId: string) {
  const rows = await sql<
    {
      id: string;
      name: string;
      role: Role;
      pending: number;
      source_count: number;
      source_errors: number;
      last_sync_at: string | null;
    }[]
  >`
    select p.id,p.name,m.role,coalesce(work.pending,0)::int pending,
           sources.source_count,sources.source_errors,sources.last_sync_at
    from project_memberships m join projects p on p.id=m.project_id
    cross join lateral (
      select count(*)::int source_count,
             count(*) filter (where s.enabled and s.config->>'permissionStatus'='sync_error')::int source_errors,
             max(s.config->>'lastSyncAt') filter (where s.enabled) last_sync_at
      from sources s where s.tenant_id=p.id and s.kind='live' and s.archived_at is null
    ) sources
    cross join lateral (
      select count(*)::int pending from actions a
      join sources s on s.id=a.source_id and s.tenant_id=a.tenant_id
      where a.tenant_id=p.id and a.status='pending' and s.kind='live' and s.archived_at is null
    ) work
    where m.user_id=${userId} order by p.created_at,p.id
  `;
  return rows.map((row): ProjectSummary => ({
    id: row.id,
    name: row.name,
    role: row.role,
    pending: row.pending,
    sourceCount: row.source_count,
    sourceErrors: row.source_errors,
    lastSyncAt: row.last_sync_at,
  }));
}

async function authDTO(account: Account) {
  const projects = await projectsFor(account.id);
  return {
    user: {
      id: account.id,
      email: account.email,
      tenantId: projects[0]?.id ?? null,
      role: projects[0]?.role ?? null,
    },
    csrf: account.csrf,
    projects,
  };
}

const attempts = new Map<string, { count: number; time: number }>();
const secureCookie = process.env.UI_ORIGIN?.startsWith('https://') ? '; Secure' : '';
export const authRoutes = new Elysia()
  .post('/api/auth/login', async ({ request, body, set }) => {
    origin(request);
    const input = parse(
      z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) }),
      body,
    );
    const email = input.email.toLowerCase();
    const attempt = attempts.get(email);
    if (attempt && Date.now() - attempt.time < 60000 && attempt.count >= 10)
      fail(429, 'Příliš mnoho pokusů. Počkejte minutu.');
    attempts.set(email, {
      count: attempt && Date.now() - attempt.time < 60000 ? attempt.count + 1 : 1,
      time: Date.now(),
    });
    const [user] = await sql<{ id: string; email: string; password_hash: string }[]>`
      select id,email,password_hash from users where email=${email} and not password_reset_required
        and (${localDemoLoginAllowed} or id<>'user-admin' or email<>'admin@demo.local')
    `;
    if (!user || !(await Bun.password.verify(input.password, user.password_hash)))
      fail(401, 'E-mail nebo heslo není správné.');
    attempts.delete(email);
    const id = uid();
    const csrf = uid();
    await sql`insert into sessions(id,user_id,csrf,expires_at)
      values(${id},${user.id},${csrf},now()+interval '12 hours')`;
    set.headers['set-cookie'] =
      `tw_session=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${secureCookie}`;
    return authDTO({ id: user.id, email: user.email, csrf });
  })
  .get('/api/auth/me', async ({ request }) => authDTO(await authenticateAccount(request)))
  .post('/api/auth/logout', async ({ request, set }) => {
    await authenticateAccount(request);
    await sql`delete from sessions where id=${cookie(request) ?? ''}`;
    set.headers['set-cookie'] =
      `tw_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secureCookie}`;
    return { ok: true };
  })
  .get('/api/projects', async ({ request }) => {
    const account = await authenticateAccount(request);
    return { items: await projectsFor(account.id) };
  })
  .post('/api/projects', async ({ request, body }) => {
    const account = await authenticateAccount(request);
    const { name } = parse(z.object({ name: z.string().trim().min(1).max(120) }).strict(), body);
    const id = uid();
    await sql.begin(async (tx) => {
      await tx`insert into projects (id,name) values (${id},${name})`;
      await tx`insert into project_memberships (project_id,user_id,role) values (${id},${account.id},'admin')`;
      await tx`insert into settings (tenant_id) values (${id})`;
      await appendAudit(tx, id, 'project.created', account.id, { name });
    });
    const item: ProjectSummary = {
      id,
      name,
      role: 'admin',
      pending: 0,
      sourceCount: 0,
      sourceErrors: 0,
      lastSyncAt: null,
    };
    return { item };
  })
  .get('/api/project/members', async ({ request }) => {
    const account = await auth(request, ['admin']);
    const items = await sql`
      select u.id,u.email,m.role from project_memberships m join users u on u.id=m.user_id
      where m.project_id=${account.tenant_id} and not u.password_reset_required order by u.email
    `;
    return { items };
  })
  .put('/api/project/members', async ({ request, body }) => {
    const account = await auth(request, ['admin']);
    const { email, role } = parse(
      z
        .object({
          email: z.string().trim().email().max(200),
          role: z.enum(['admin', 'moderator', 'viewer']),
        })
        .strict(),
      body,
    );
    await sql.begin(async (tx) => {
      await lockAdministrativeMembership(tx, account);
      const [target] = await tx`select id from users
        where email=${email.toLowerCase()} and not password_reset_required`;
      if (!target) fail(404, 'Účet s tímto e-mailem nebyl nalezen.');
      if (target.id === account.id) fail(409, 'Vlastní roli tímto způsobem změnit nelze.');
      await tx`insert into project_memberships(project_id,user_id,role)
        values(${account.tenant_id},${target.id},${role})
        on conflict(project_id,user_id) do update set role=excluded.role`;
      await appendAudit(tx, account.tenant_id, 'project.member_updated', account.id, {
        userId: target.id,
        role,
      });
    });
    return { ok: true };
  })
  .delete('/api/project/members/:id', async ({ request, params }) => {
    const account = await auth(request, ['admin']);
    if (params.id === account.id) fail(409, 'Vlastní členství tímto způsobem odebrat nelze.');
    await sql.begin(async (tx) => {
      await lockAdministrativeMembership(tx, account);
      const [removed] = await tx`delete from project_memberships
        where project_id=${account.tenant_id} and user_id=${params.id} returning user_id`;
      if (!removed) fail(404, 'Členství nebylo nalezeno.');
      await appendAudit(tx, account.tenant_id, 'project.member_removed', account.id, {
        userId: removed.user_id,
      });
    });
    return { ok: true };
  });
