import { describe, test, expect } from 'bun:test';
import { decide, capabilities } from './index';
import { ClassificationSchema, RuleSchema } from '../../contracts/src';
const classification = {
  category: 'spam',
  score: 8,
  confidence: 0.95,
  rationale: 'Repeated commercial spam.',
};
const rule = {
  id: 'r',
  version: 2,
  categories: ['spam'],
  min_score: 5,
  action: 'delete',
  enabled: true,
};
const source = { platform: 'telegram', enabled: true, mode: 'observe', automatic_actions: [] };
describe('deterministic execution boundary', () => {
  test('observe never authorizes an action', () =>
    expect(decide({ classification, source, rules: [rule] }).status).toBe('observed'));
  test('approval requires a human', () =>
    expect(
      decide({ classification, source: { ...source, mode: 'approval' }, rules: [rule] }).status,
    ).toBe('pending'));
  test('automatic requires explicit supported capability', () => {
    expect(
      decide({ classification, source: { ...source, mode: 'automatic' }, rules: [rule] }).status,
    ).toBe('pending');
    expect(
      decide({
        classification,
        source: { ...source, mode: 'automatic', automatic_actions: ['delete'] },
        rules: [rule],
      }).status,
    ).toBe('approved');
  });
  test('hide never becomes delete on Telegram', () => {
    expect(capabilities('telegram')).not.toContain('hide');
    expect(
      decide({
        classification,
        source: { ...source, mode: 'automatic', automatic_actions: ['delete'] },
        rules: [{ ...rule, action: 'hide' }],
      }).action,
    ).toBeNull();
  });
  test('uncertain and malformed classification fail closed', () => {
    for (const c of [
      { ...classification, score: 11 },
      { ...classification, confidence: 0.2 },
      { ...classification, category: 'uncertain' },
      { ...classification, action: 'delete' },
      { ...classification, tenantId: 'other' },
    ])
      expect(
        decide({
          classification: c,
          source: { ...source, mode: 'automatic', automatic_actions: ['delete'] },
          rules: [rule],
        }).status,
      ).toBe('review');
  });
  test('disabled source cannot authorize', () =>
    expect(
      decide({
        classification,
        source: { ...source, enabled: false, mode: 'automatic', automatic_actions: ['delete'] },
        rules: [rule],
      }).action,
    ).toBeNull());
  test('severity integer bounds and no executable rules', () => {
    expect(ClassificationSchema.safeParse({ ...classification, score: 1.2 }).success).toBe(false);
    expect(
      RuleSchema.safeParse({
        name: 'Script',
        categories: ['spam'],
        minScore: 5,
        action: 'delete',
        enabled: true,
        javascript: 'return true',
      }).success,
    ).toBe(false);
  });
});
