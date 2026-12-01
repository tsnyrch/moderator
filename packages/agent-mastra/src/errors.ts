/** Only these public machine codes may cross the classifier/worker boundary. */
export const CLASSIFIER_ERROR_CODES = [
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
  'PROJECT_MODEL_AUTH_FAILED',
  'PROJECT_MODEL_RATE_LIMITED',
  'PROJECT_MODEL_TIMEOUT',
  'PROJECT_MODEL_UNAVAILABLE',
  'PROJECT_MODEL_INVALID_RESPONSE',
  'PROJECT_MODEL_NOT_FOUND',
] as const;
export type ClassifierErrorCode = (typeof CLASSIFIER_ERROR_CODES)[number];

export function isClassifierErrorCode(value: unknown): value is ClassifierErrorCode {
  return typeof value === 'string' && CLASSIFIER_ERROR_CODES.some((code) => code === value);
}

export class ClassifierError extends Error {
  constructor(readonly code: ClassifierErrorCode) {
    super(code);
    this.name = 'ClassifierError';
  }
}

export function classifierErrorCode(error: unknown): ClassifierErrorCode | undefined {
  return error instanceof ClassifierError && isClassifierErrorCode(error.code)
    ? error.code
    : undefined;
}
