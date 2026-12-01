import { describe, test, expect } from 'bun:test';
import { AuthSession } from './auth-session.mjs';

function fixture() {
  const calls = [];
  const rpc = {
    listeners: new Set(),
    terminated: false,
    terminate() {
      this.terminated = true;
    },
    async request(method, params) {
      calls.push({ method, params });
      if (method === 'account/read') return { account: null };
      if (method === 'account/login/start')
        return {
          loginId: 'active-id',
          verificationUrl: 'https://auth.openai.com/codex/device',
          userCode: 'TEST-CODE',
        };
      return {};
    },
    emit(params) {
      for (const listener of this.listeners)
        listener({ method: 'account/login/completed', params });
    },
  };
  return { rpc, calls, auth: new AuthSession(rpc) };
}
describe('Codex account lifecycle', () => {
  test('concurrent callers share one start and public state excludes login ID', async () => {
    const { calls, auth } = fixture();
    const [a, b] = await Promise.all([auth.start(), auth.start()]);
    expect(a).toEqual(b);
    expect(a.status).toBe('pending');
    expect(a).not.toHaveProperty('loginId');
    expect(calls.filter((c) => c.method === 'account/login/start')).toHaveLength(1);
  });
  test('logout cancels exact pending login and ignores stale completion', async () => {
    const { rpc, calls, auth } = fixture();
    await auth.start();
    await auth.logout();
    expect(calls.find((c) => c.method === 'account/login/cancel').params).toEqual({
      loginId: 'active-id',
    });
    rpc.emit({ loginId: 'active-id', success: true });
    expect(auth.state.status).toBe('disconnected');
  });
  test('logout racing a start still cancels the ID revealed by that start', async () => {
    const { rpc, calls, auth } = fixture();
    const start = auth.start();
    const logout = auth.logout();
    await Promise.all([start, logout]);
    expect(calls.some((c) => c.method === 'account/login/cancel')).toBe(true);
    expect(auth.state.status).toBe('disconnected');
    rpc.emit({ loginId: 'active-id', success: true });
    expect(auth.state.status).toBe('disconnected');
  });
  test('unrecognized verification host cancels before rejecting', async () => {
    const { rpc, auth } = fixture();
    const original = rpc.request.bind(rpc);
    rpc.request = async (method, params) =>
      method === 'account/login/start'
        ? { loginId: 'active-id', userCode: 'CODE', verificationUrl: 'https://attacker.invalid/' }
        : original(method, params);
    await expect(auth.start()).rejects.toThrow('Unrecognized');
    expect(auth.loginId).toBeUndefined();
    expect(rpc.terminated).toBe(false);
  });
});
