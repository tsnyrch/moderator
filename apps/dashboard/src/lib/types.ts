/** Read-only browser projections. Credentials and provider request bodies are excluded. */
export interface User {
  id: string;
  email: string;
  role: 'admin' | 'moderator' | 'viewer';
  tenantId: string;
}
export interface Session {
  user: User;
  csrf: string;
}
export type SourceConnectionStatus = 'paused' | 'waiting' | 'synced' | 'stale' | 'sync_error';
export interface Source {
  id: string;
  name: string;
  platform: string;
  kind: 'demo' | 'live';
  mode: string;
  enabled: boolean;
  automaticActions: string[];
  chatId: string | null;
  connectionStatus: SourceConnectionStatus;
  lastSyncAt: string | null;
}
export interface SourceDraft extends Source {
  draftMode: string;
  draftActions: string[];
}
export interface CatalogEntry {
  platform: string;
  status: string;
  note: string;
}
export interface Classification {
  category: string;
  score: number;
  confidence: number;
  rationale: string;
  model?: string;
  promptVersion?: string;
  runId?: string;
}
export interface Decision {
  action: string | null;
  reason: string;
  ruleId?: string;
  ruleVersion?: number;
}
export interface Content {
  id: string;
  sourceId: string;
  externalId: string;
  revision: number;
  author: string;
  text: string;
  context: string;
  sourceName: string;
  platform: string;
  kind: 'demo' | 'live';
  status: string;
  platformState: string;
  createdAt: string;
  classification: Classification | null;
  decision: Decision | null;
}
export interface AuditEvent {
  id: string;
  event: string;
  actor: string;
  detail: unknown;
  contentId?: string;
  createdAt: string;
}
export interface Action {
  id: string;
  action: string;
  status: string;
  ruleVersion: number;
  contentRevision: number;
  approvedBy?: string;
  result?: unknown;
}
export interface ContentDetail {
  item: Content;
  actions: Action[];
  audit: AuditEvent[];
}
export interface ContentList {
  items: Content[];
  sources: Source[];
}
export interface SourceList {
  items: Source[];
  catalog: CatalogEntry[];
}
export interface Dashboard {
  metrics: Record<string, number>;
  recent: Content[];
  sources: Source[];
}
export interface Rule {
  id: string;
  version: number;
  name: string;
  categories: string[];
  minScore: number;
  action: string;
  enabled: boolean;
}
export interface CodexStatus {
  status: 'disconnected' | 'pending' | 'connected' | 'error';
  verificationUri?: string;
  userCode?: string;
  message?: string;
}
export interface Settings {
  classifier: 'off' | 'codex';
  model: string | null;
  canManageCodex: boolean;
  codex: CodexStatus;
}
export interface Digest {
  date: string;
  counts: Record<string, number>;
  note: string;
  recommendations: Array<{
    author: string;
    sourceName: string;
    count: number;
    quotes: Array<string | { text: string }>;
  }>;
}

export interface CodexModel {
  id: string;
  displayName: string;
  description?: string;
  isDefault: boolean;
}
export interface CodexModelList {
  items: CodexModel[];
  defaultId?: string;
}
