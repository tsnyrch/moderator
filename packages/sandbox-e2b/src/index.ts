import { E2BSandbox } from '@mastra/e2b';
import { SandboxUnavailableError } from '../../sandbox-contracts/src/index';
/** S1 import/type compatibility only. No instance is created; no cloud calls. */
export const upstreamSandboxType: typeof E2BSandbox = E2BSandbox;
export type VerifiedDestroySignature = E2BSandbox['destroy'];
export const sandboxStatus = {
  enabled: false,
  provider: '@mastra/e2b',
  verified: ['sdk-import'],
  unverified: ['network-egress', 'microvm-isolation', 'resource-limits', 'destroy-cleanup'],
} as const;
export function createSandbox(): never {
  throw new SandboxUnavailableError();
}
