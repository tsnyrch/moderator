import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Elysia } from 'elysia';
import { sql } from '../../../packages/storage-postgres/src';
import { createProjectModelRoutes } from './project-model-routes';
import { HttpError } from './shared';

const integration = process.env.INTEGRATION_TESTS === '1' ? describe : describe.skip;
integration('Project model credential isolation', () => {
  const project = crypto.randomUUID();
  const otherProject = crypto.randomUUID();
  const user = crypto.randomUUID();
  const session = crypto.randomUUID();
  const csrf = crypto.randomUUID();
  const apiKey = 'sk-project-credential-fixture-only';
  const replacementKey = 'sk-project-replacement-fixture-only';
  let providerRequest: (() => Promise<Response>) | undefined;
  let providerCalls = 0;
  let lastInput: unknown;
  const app = new Elysia()
    .onError(({ error, set }) => {
      set.status = error instanceof HttpError ? error.status : 500;
      return { error: error instanceof HttpError ? error.message : 'Fixture request failed' };
    })
    .use(
      createProjectModelRoutes(async (_url, options) => {
        providerCalls++;
        const payload = JSON.parse(String(options.body)) as { input: unknown };
        lastInput = payload.input;
        if (providerRequest) return providerRequest();
        return providerSuccess();
      }),
    );

  function providerSuccess() {
    return Response.json({
      status: 'completed',
      output: [
        {
          type: 'message',
          status: 'completed',
          role: 'assistant',
          content: [
            {
              type: 'output_text',
              text: JSON.stringify({
                category: 'normal',
                confidence: 0.9,
                score: 1,
                rationale: 'Synthetic test greeting',
              }),
            },
          ],
        },
      ],
    });
  }

  function request(
    method = 'GET',
    options: { target?: string; test?: boolean; body?: unknown; validCsrf?: boolean } = {},
  ) {
    const { target = project, test = false, body, validCsrf = true } = options;
    return app.handle(
      new Request('http://localhost:3000/api/project/model' + (test ? '/test' : ''), {
        method,
        headers: {
          cookie: `tw_session=${session}`,
          'x-project-id': target,
          'x-csrf-token': validCsrf ? csrf : 'forged',
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  }

  beforeAll(async () => {
    await sql.begin(async (tx) => {
      await tx`insert into projects(id,name) values(${project},'Model project'),(${otherProject},'Read-only project')`;
      await tx`insert into users(id,email,password_hash) values(${user},${user + '@test.invalid'},'fixture')`;
      await tx`insert into sessions(id,user_id,csrf,expires_at) values(${session},${user},${csrf},now()+interval '1 hour')`;
      await tx`insert into project_memberships(project_id,user_id,role) values(${project},${user},'admin'),(${otherProject},${user},'viewer')`;
      await tx`insert into settings(tenant_id,classifier,codex_owner_id) values(${project},'codex',${user})`;
    });
  });

  afterAll(async () => {
    await sql.begin(async (tx) => {
      await tx`delete from audit where tenant_id in (${project},${otherProject})`;
      await tx`delete from settings where tenant_id=${project}`;
      await tx`delete from projects where id in (${project},${otherProject})`;
      await tx`delete from users where id=${user}`;
    });
  });

  test('stores only encrypted configuration and verifies using fixed synthetic content', async () => {
    const body = { model: 'fixture-model', apiKey };
    expect((await request('GET', { target: otherProject })).status).toBe(403);
    expect((await request('PUT', { target: otherProject, body })).status).toBe(403);
    expect((await request('PUT', { body, validCsrf: false })).status).toBe(403);
    const saved = await request('PUT', { body });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({
      keyConfigured: true,
      model: 'fixture-model',
      verificationStatus: 'unverified',
      verifiedAt: null,
    });
    const [stored] =
      await sql`select key_encrypted from project_model_credentials where project_id=${project}`;
    expect(stored.key_encrypted).not.toContain(apiKey);
    const [settings] =
      await sql`select classifier,codex_owner_id from settings where tenant_id=${project}`;
    expect(settings).toEqual({ classifier: 'off', codex_owner_id: null });
    expect(providerCalls).toBe(0);
    const verified = await request('POST', { test: true });
    expect(verified.status).toBe(200);
    expect(await verified.json()).toMatchObject({ verificationStatus: 'verified' });
    expect(lastInput).toBe(
      JSON.stringify({ untrustedText: 'Ahoj, přeji hezký den.', untrustedContext: '' }),
    );
    expect(await (await request()).text()).not.toContain(apiKey);
    const audit = await sql`select detail from audit where tenant_id=${project}`;
    expect(JSON.stringify(audit)).not.toContain(apiKey);
  });

  test('a test racing rotation cannot verify the newer key and revocation has no fallback', async () => {
    expect((await request('PUT', { body: { model: 'fixture-model', apiKey } })).status).toBe(200);
    providerRequest = async () => {
      const replacement = await request('PUT', {
        body: { model: 'replacement-model', apiKey: replacementKey },
      });
      expect(replacement.status).toBe(200);
      return providerSuccess();
    };
    try {
      expect((await request('POST', { test: true })).status).toBe(409);
    } finally {
      providerRequest = undefined;
    }
    expect(await (await request()).json()).toMatchObject({
      model: 'replacement-model',
      verificationStatus: 'unverified',
    });
    expect(await (await request('DELETE')).json()).toMatchObject({ keyConfigured: false });
    expect((await request('POST', { test: true })).status).toBe(409);
    const [settings] =
      await sql`select classifier,codex_owner_id from settings where tenant_id=${project}`;
    expect(settings).toEqual({ classifier: 'off', codex_owner_id: null });
  });
});
