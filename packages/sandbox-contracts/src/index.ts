/** Future untrusted-code execution boundary. Text moderation does not execute code. */
export type SandboxRequest = {
  tenantId: string;
  jobId: string;
  approvedProgram: string;
  input: string;
  limits: { timeoutMs: number; memoryMb: number; maxOutputBytes: number };
  allowedHosts: string[];
};
export type SandboxHandle = { providerId: string; tenantId: string; jobId: string };
export interface SandboxPort {
  create(request: SandboxRequest): Promise<SandboxHandle>;
  run(handle: SandboxHandle): Promise<{ output: string; exitCode: number }>;
  status(handle: SandboxHandle): Promise<'running' | 'destroyed' | 'unknown'>;
  destroy(handle: SandboxHandle): Promise<void>;
}
export class SandboxUnavailableError extends Error {
  constructor() {
    super('SANDBOX_DISABLED: egress, lifecycle and isolation have not been runtime verified');
  }
}
