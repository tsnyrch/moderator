import type { Classification } from '../../../packages/contracts/src/index';

/** postgres.js returns snake_case rows; these stay internal to the worker. */
export interface JobRow {
  id: string;
  tenant_id: string;
  content_id: string;
  kind: 'classify' | 'execute';
  status: 'queued' | 'running' | 'done' | 'failed' | 'unknown';
  attempts: number;
  claimed_at: Date | null;
  created_at: Date;
  lease_owner: string | null;
  payload: { actionId?: string; classificationOnly?: boolean };
}
export interface SourceRow {
  id: string;
  tenant_id: string;
  platform: 'facebook' | 'telegram';
  kind: 'demo' | 'live';
  enabled: boolean;
  mode: 'observe' | 'approval' | 'automatic';
  automatic_actions: string[];
  policy_revision: number;
  config: {
    chatId?: string;
    tokenEncrypted?: string;
    botId?: number;
    verified?: boolean;
    offset?: number;
    permissionStatus?: string;
    lastSyncAt?: string;
  };
}
export interface ContentRow {
  id: string;
  tenant_id: string;
  source_id: string;
  external_id: string;
  revision: number;
  text: string;
  context: string;
  intake_mode: SourceRow['mode'] | null;
  intake_automatic_actions: string[];
  intake_policy_revision: number | null;
  platform_state: string;
  classification: (Classification & { model: string; runId: string; promptVersion: string }) | null;
}
export interface RuleRow {
  id: string;
  version: number;
  tenant_id: string;
  enabled: boolean;
  categories: string[];
  min_score: number;
  action: string;
}
export interface ActionRow {
  id: string;
  tenant_id: string;
  content_id: string;
  source_id: string;
  action: string;
  rule_id: string;
  rule_version: number;
  content_revision: number;
  status: string;
  approved_by: string | null;
}
