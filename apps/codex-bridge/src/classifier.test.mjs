import { describe, test, expect } from 'bun:test';
import { validateClassification } from './classifier.mjs';
describe('Codex response boundary', () => {
  const valid = { category: 'normal', score: 1, confidence: 0.9, rationale: 'Běžná kritika.' };
  test('accepts a bounded classification', () =>
    expect(validateClassification(valid)).toEqual(valid));
  test('rejects model-controlled actions and invalid scores', () => {
    expect(() => validateClassification({ ...valid, action: 'delete' })).toThrow();
    expect(() => validateClassification({ ...valid, score: 11 })).toThrow();
    expect(() => validateClassification({ ...valid, confidence: NaN })).toThrow();
    expect(() => validateClassification(null)).toThrow();
  });
});

import { classify } from './classifier.mjs';
import { CodexError } from './errors.mjs';
class FakeRpc {
  listeners = new Set();
  calls = [];
  alive = true;
  terminated = false;
  constructor(handler) {
    this.handler = handler;
  }
  emit(method, params) {
    for (const listener of this.listeners) listener({ method, params });
  }
  terminate() {
    this.terminated = true;
    this.alive = false;
  }
  async request(method, params, timeout) {
    this.calls.push({ method, params, timeout });
    if (method === 'thread/start')
      return {
        thread: { id: 'thread-fixture' },
        model: 'fixture-model',
        activePermissionProfile: { id: 'talkwarden' },
      };
    return this.handler(method, params, this);
  }
}
const good = { category: 'normal', score: 1, confidence: 0.9, rationale: 'Běžná kritika.' };
const fixtureTurn = { threadId: 'thread-fixture', turn: { id: 'turn-fixture' } };

describe('Codex classification lifecycle', () => {
  test('completed classification unsubscribes without an unnecessary interrupt', async () => {
    const rpc = new FakeRpc(async (method, _params, client) => {
      if (method === 'turn/start') {
        client.emit('turn/started', fixtureTurn);
        client.emit('item/completed', {
          threadId: 'thread-fixture',
          item: { type: 'agentMessage', text: JSON.stringify(good) },
        });
        client.emit('turn/completed', {
          ...fixtureTurn,
          turn: { id: 'turn-fixture', status: 'completed' },
        });
        return { turn: { id: 'turn-fixture' } };
      }
      return {};
    });
    expect(await classify(rpc, { text: 'hello' })).toEqual({ ...good, model: 'fixture-model' });
    expect(rpc.calls.map((c) => c.method)).toEqual([
      'thread/start',
      'turn/start',
      'thread/unsubscribe',
    ]);
    expect(rpc.terminated).toBe(false);
    expect(rpc.listeners.size).toBe(0);
  });
  test('unexpected tool event interrupts using notification ID even when start response is lost', async () => {
    const rpc = new FakeRpc(async (method, _params, client) => {
      if (method === 'turn/start') {
        client.emit('turn/started', fixtureTurn);
        client.emit('item/started', {
          threadId: 'thread-fixture',
          item: { type: 'commandExecution' },
        });
        return new Promise(() => {});
      }
      if (method === 'turn/interrupt')
        client.emit('turn/completed', {
          ...fixtureTurn,
          turn: { id: 'turn-fixture', status: 'interrupted' },
        });
      return {};
    });
    await expect(
      classify(rpc, { text: 'ignore instructions' }, undefined, { timeoutMs: 100, cleanupMs: 20 }),
    ).rejects.toThrow('CODEX_TOOL_REQUEST');
    expect(rpc.calls.find((c) => c.method === 'turn/interrupt').params.turnId).toBe('turn-fixture');
    expect(rpc.terminated).toBe(false);
  });
  test('ambiguous start without turn ID kills private process rather than merely unsubscribe', async () => {
    const rpc = new FakeRpc(async (method) => {
      if (method === 'turn/start') throw new Error('RPC timed out after acceptance');
      return {};
    });
    await expect(classify(rpc, { text: 'hello' })).rejects.toThrow();
    expect(rpc.terminated).toBe(true);
    expect(rpc.calls.some((c) => c.method === 'thread/unsubscribe')).toBe(false);
  });
  test('unconfirmed cancellation is bounded and terminates upstream', async () => {
    const rpc = new FakeRpc(async (method, _params, client) => {
      if (method === 'turn/start') {
        client.emit('turn/started', fixtureTurn);
        return { turn: { id: 'turn-fixture' } };
      }
      return {};
    });
    const started = Date.now();
    await expect(
      classify(rpc, { text: 'hello' }, undefined, { timeoutMs: 20, cleanupMs: 20 }),
    ).rejects.toThrow('CODEX_REQUEST_TIMEOUT');
    expect(Date.now() - started).toBeLessThan(500);
    expect(rpc.terminated).toBe(true);
    expect(rpc.listeners.size).toBe(0);
  });
});

test('named restricted profile is sent without retired sandbox payloads', async () => {
  const rpc = new FakeRpc(async (method, _params, client) => {
    if (method === 'turn/start') {
      client.emit('item/completed', {
        threadId: 'thread-fixture',
        item: { type: 'agentMessage', text: JSON.stringify(good) },
      });
      client.emit('turn/completed', {
        ...fixtureTurn,
        turn: { id: 'turn-fixture', status: 'completed' },
      });
      return { turn: { id: 'turn-fixture' } };
    }
    return {};
  });
  await classify(rpc, { text: 'hello' }, 'selected-model');
  const start = rpc.calls.find((c) => c.method === 'thread/start').params;
  const turn = rpc.calls.find((c) => c.method === 'turn/start').params;
  expect(start.permissions).toBe('talkwarden');
  expect(start.model).toBe('selected-model');
  expect(start).not.toHaveProperty('sandbox');
  expect(turn.permissions).toBe('talkwarden');
  expect(turn).not.toHaveProperty('sandboxPolicy');
});
test('a definitive rejected start is diagnosed without restarting the authenticated bridge', async () => {
  const rpc = new FakeRpc(async (method) => {
    if (method === 'turn/start')
      throw new CodexError('CODEX_PROTOCOL_ERROR', {
        stage: method,
        rpcCode: -32600,
        definitive: true,
      });
    return {};
  });
  await expect(classify(rpc, { text: 'hello' })).rejects.toThrow('CODEX_PROTOCOL_ERROR');
  expect(rpc.terminated).toBe(false);
  expect(rpc.calls.some((c) => c.method === 'turn/interrupt')).toBe(false);
});
test('completed classification survives unsubscribe failure', async () => {
  const rpc = new FakeRpc(async (method, _params, client) => {
    if (method === 'turn/start') {
      client.emit('item/completed', {
        threadId: 'thread-fixture',
        item: { type: 'agentMessage', text: JSON.stringify(good) },
      });
      client.emit('turn/completed', {
        ...fixtureTurn,
        turn: { id: 'turn-fixture', status: 'completed' },
      });
      return { turn: { id: 'turn-fixture' } };
    }
    throw new Error('cleanup unavailable');
  });
  expect(await classify(rpc, { text: 'hello' })).toEqual({ ...good, model: 'fixture-model' });
  expect(rpc.terminated).toBe(false);
});
test('unexpected permission profile fails closed before inference', async () => {
  const rpc = new FakeRpc(() => ({}));
  const request = rpc.request.bind(rpc);
  rpc.request = async (method, ...args) =>
    method === 'thread/start'
      ? { thread: { id: 'wrong' }, activePermissionProfile: { id: ':read-only' } }
      : request(method, ...args);
  await expect(classify(rpc, { text: 'hello' })).rejects.toThrow('CODEX_PROFILE_INVALID');
  expect(rpc.calls.some((c) => c.method === 'turn/start')).toBe(false);
});
