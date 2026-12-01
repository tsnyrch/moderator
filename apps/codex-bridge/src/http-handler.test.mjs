import { describe, test, expect } from 'bun:test';
import { createServer, request } from 'node:http';
import { createHandler } from './http-handler.mjs';

describe('Codex HTTP concurrency boundary', () => {
  test('partial body holds exclusivity against classification and logout', async () => {
    const server = createServer(
      createHandler({
        rpc: { alive: true },
        auth: {
          status: async () => ({ status: 'disconnected' }),
          logout: async () => ({ status: 'disconnected' }),
        },
        isReady: () => true,
      }),
    );
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    let releaseBody;
    const first = new Promise((resolve, reject) => {
      const req = request(
        base + '/classify',
        { method: 'POST', headers: { 'content-type': 'application/json' } },
        (response) => {
          response.resume();
          response.on('end', () => resolve(response.statusCode));
        },
      );
      req.on('error', reject);
      req.write('{"text":');
      releaseBody = () => req.end('"hello"}');
    });
    try {
      // Wait until the server has consumed the partial body, not for inference.
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(
        (await fetch(base + '/classify', { method: 'POST', body: '{"text":"second"}' })).status,
      ).toBe(429);
      expect((await fetch(base + '/logout', { method: 'POST' })).status).toBe(409);
      releaseBody();
      expect(await first).toBe(401);
      expect((await fetch(base + '/logout', { method: 'POST' })).status).toBe(200);
    } finally {
      releaseBody();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });
  test('health reflects child liveness', async () => {
    const server = createServer(
      createHandler({ rpc: { alive: false }, auth: {}, isReady: () => true }),
    );
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      expect((await fetch(`http://127.0.0.1:${server.address().port}/health`)).status).toBe(503);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
