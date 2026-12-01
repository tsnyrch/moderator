import { z } from 'zod';
import { sql, appendAudit } from '../packages/storage-postgres/src/index';

const input = z
  .object({
    BROWSER_TEST_PROJECT_XY: z.uuid(),
    BROWSER_TEST_PROJECT_ABC: z.uuid(),
    BROWSER_TEST_CONTENT_ID: z.uuid(),
    BROWSER_TEST_EMAIL: z.email().endsWith('@browser.test'),
    BROWSER_TEST_PASSWORD: z.string().min(20),
    BROWSER_TEST_XY_NAME: z.string().min(1),
    BROWSER_TEST_ABC_NAME: z.string().min(1),
  })
  .parse(process.env);

const accountId = `browser-fixture:${input.BROWSER_TEST_PROJECT_XY}`;
const start = process.argv[2];

try {
  if (start === 'create') {
    const passwordHash = await Bun.password.hash(input.BROWSER_TEST_PASSWORD, {
      algorithm: 'argon2id',
    });
    await sql.begin(async (tx) => {
      await tx`insert into users(id,email,password_hash) values(${accountId},${input.BROWSER_TEST_EMAIL},${passwordHash})`;
      for (const project of [
        {
          id: input.BROWSER_TEST_PROJECT_XY,
          name: input.BROWSER_TEST_XY_NAME,
          role: 'admin',
          category: 'spam',
        },
        {
          id: input.BROWSER_TEST_PROJECT_ABC,
          name: input.BROWSER_TEST_ABC_NAME,
          role: 'viewer',
          category: 'normal',
        },
      ]) {
        const sourceId = crypto.randomUUID();
        const lastSyncAt = project.role === 'admin' ? '2026-01-01T12:00:00.000Z' : null;
        const contentId =
          project.role === 'admin' ? input.BROWSER_TEST_CONTENT_ID : crypto.randomUUID();
        const text =
          project.role === 'admin' ? 'Podezřelá testovací nabídka XY' : 'Běžný testovací dotaz ABC';
        const classification = {
          category: project.category,
          score: project.category === 'spam' ? 7 : 1,
          confidence: 0.9,
          rationale: 'Izolovaný test',
          model: 'test-fixture',
          runId: crypto.randomUUID(),
          promptVersion: 'test',
        };
        await tx`insert into projects (id,name) values(${project.id},${project.name})`;
        await tx`insert into project_memberships (project_id,user_id,role) values(${project.id},${accountId},${project.role})`;
        await tx`insert into settings (tenant_id) values(${project.id})`;
        // The fixture has no provider credentials, even when enabled to exercise session dates.
        await tx`insert into sources (id,tenant_id,name,kind,platform,enabled,config)
          values(${sourceId},${project.id},${'Telegram ' + project.name},'live','telegram',${lastSyncAt !== null},${tx.json({ lastSyncAt })})`;
        await tx`insert into content (id,tenant_id,source_id,external_id,author,text,status,classification)
          values(${contentId},${project.id},${sourceId},'1','Autor testu',${text},'observed',${tx.json(classification)})`;
        await appendAudit(
          tx,
          project.id,
          'classification.proposed',
          'browser-fixture',
          { category: project.category },
          contentId,
        );
      }
    });
    console.info('Isolated browser fixture created.');
  } else if (start === 'cleanup') {
    await sql.begin(async (tx) => {
      const projects = await tx<{ project_id: string }[]>`
        select m.project_id from project_memberships m
        join users u on u.id=m.user_id
        where u.id=${accountId} and u.email=${input.BROWSER_TEST_EMAIL}
          and not exists (
            select from project_memberships other where other.project_id=m.project_id and other.user_id<>m.user_id
          )
      `;
      for (const { project_id: id } of projects) {
        await tx`delete from content where tenant_id=${id}`;
        await tx`delete from sources where tenant_id=${id}`;
        await tx`delete from rules where tenant_id=${id}`;
        await tx`delete from audit where tenant_id=${id}`;
        await tx`delete from settings where tenant_id=${id}`;
        await tx`delete from projects where id=${id}`;
      }
      await tx`delete from users where id=${accountId} and email=${input.BROWSER_TEST_EMAIL}`;
    });
    console.info('Isolated browser fixture removed.');
  } else {
    throw new Error('Expected create or cleanup.');
  }
} finally {
  await sql.end();
}
