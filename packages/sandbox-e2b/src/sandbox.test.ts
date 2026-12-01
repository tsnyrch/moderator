import { expect, test } from 'bun:test';
import { upstreamSandboxType, sandboxStatus, createSandbox } from './index';
test('upstream E2B adapter imports, but unverified sandbox cannot run', () => {
  expect(typeof upstreamSandboxType).toBe('function');
  expect(sandboxStatus.enabled).toBe(false);
  expect(createSandbox).toThrow('SANDBOX_DISABLED');
});
