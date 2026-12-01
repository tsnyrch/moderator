/** Public diagnostics are fixed codes; upstream bodies and account details stay private. */
export const errorCodes = new Set([
  'CODEX_PROTOCOL_ERROR',
  'CODEX_REQUEST_TIMEOUT',
  'CODEX_PROCESS_UNAVAILABLE',
  'CODEX_TURN_FAILED',
  'CODEX_OUTPUT_INVALID',
  'CODEX_TOOL_REQUEST',
  'CODEX_MODEL_UNAVAILABLE',
  'CODEX_AUTH_REQUIRED',
  'CODEX_BUSY',
  'CODEX_PROFILE_INVALID',
]);

export class CodexError extends Error {
  constructor(code, { stage, rpcCode, definitive = false } = {}) {
    super(code);
    this.code = errorCodes.has(code) ? code : 'CODEX_TURN_FAILED';
    this.stage = stage;
    this.rpcCode = rpcCode;
    this.definitive = definitive;
  }
}

export function publicErrorCode(error) {
  return error instanceof CodexError ? error.code : 'CODEX_TURN_FAILED';
}
