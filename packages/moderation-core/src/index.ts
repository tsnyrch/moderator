import { ClassificationSchema } from '../../contracts/src';
export function capabilities(platform: string): string[] {
  return platform === 'facebook' ? ['hide', 'unhide'] : platform === 'telegram' ? ['delete'] : [];
}
export interface PolicySource {
  platform: string;
  kind?: string;
  enabled?: boolean;
  mode: string;
  automaticActions?: string[];
  automatic_actions?: string[];
}
export interface PolicyRule {
  id: string;
  version: number;
  enabled: boolean;
  categories: string[];
  action: string;
  minScore?: number;
  min_score?: number;
}
// Models only describe content. This deterministic boundary owns the decision
// and never treats severity as a substitute for classification confidence.
export function decide({
  classification,
  source,
  rules,
}: {
  classification: unknown;
  source: PolicySource;
  rules: PolicyRule[];
}) {
  const parsed = ClassificationSchema.safeParse(classification);
  const base = {
    action: null as string | null,
    status: 'review',
    reason: 'Výsledek vyžaduje kontrolu.',
  };
  if (!parsed.success) return { ...base, reason: 'Nevalidní klasifikace.' };
  const c = parsed.data;
  if (c.category === 'uncertain' || c.confidence < 0.8)
    return { ...base, reason: 'Nejistá klasifikace; automatický zásah zakázán.' };
  if (source.enabled === false) return { ...base, reason: 'Zdroj je pozastaven.' };
  const r = rules.find(
    (r) =>
      r.enabled &&
      r.categories.includes(c.category) &&
      c.score >= (r.minScore ?? r.min_score ?? 10) &&
      capabilities(source.platform).includes(r.action),
  );
  if (!r) return { ...base, status: 'observed', reason: 'Žádné podporované pravidlo neodpovídá.' };
  const explicit = source.automaticActions ?? source.automatic_actions ?? [];
  const status =
    source.mode === 'observe'
      ? 'observed'
      : source.mode === 'automatic' && explicit.includes(r.action) && r.action !== 'ban'
        ? 'approved'
        : 'pending';
  return {
    action: r.action as string | null,
    ruleId: r.id,
    ruleVersion: r.version,
    status,
    reason:
      status === 'observed'
        ? 'Režim sledování: bez zásahu.'
        : status === 'approved'
          ? 'Explicitně povolená automatická akce.'
          : 'Akce vyžaduje schválení.',
  };
}
