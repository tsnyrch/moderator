import { test, expect } from 'bun:test';
import { listModels } from './models.mjs';
import { CodexError, publicErrorCode } from './errors.mjs';
test('model catalog paginates and only exposes available text picker entries', async () => {
  const calls = [];
  const rpc = {
    request: async (method, params) => {
      calls.push({ method, params });
      return params.cursor
        ? {
            data: [
              { id: 'second', model: 'model-second', displayName: 'Second', isDefault: false },
            ],
            nextCursor: null,
          }
        : {
            data: [
              { id: 'main', model: 'model-main', displayName: 'Main', isDefault: true },
              { id: 'secret', hidden: true },
              { id: 'images', inputModalities: ['image'] },
            ],
            nextCursor: 'next',
          };
    },
  };
  expect(await listModels(rpc)).toEqual({
    items: [
      { id: 'model-main', displayName: 'Main', isDefault: true },
      { id: 'model-second', displayName: 'Second', isDefault: false },
    ],
    defaultId: 'model-main',
  });
  expect(calls.map((c) => c.method)).toEqual(['model/list', 'model/list']);
  expect(calls[1].params.cursor).toBe('next');
});
test('malformed or cyclic model catalog fails closed', async () => {
  await expect(
    listModels({ request: async () => ({ data: [], nextCursor: 'repeat' }) }),
  ).rejects.toThrow('CODEX_PROTOCOL_ERROR');
  await expect(listModels({ request: async () => ({ data: [{ id: 'x' }] }) })).rejects.toThrow(
    'CODEX_PROTOCOL_ERROR',
  );
});
test('public diagnostics never expose arbitrary upstream exception text', () => {
  expect(publicErrorCode(new Error('token=private provider response'))).toBe('CODEX_TURN_FAILED');
  expect(
    publicErrorCode(
      new CodexError('CODEX_PROTOCOL_ERROR', { stage: 'turn/start', rpcCode: -32600 }),
    ),
  ).toBe('CODEX_PROTOCOL_ERROR');
});
