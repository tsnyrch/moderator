import {
  pgTable,
  text,
  integer,
  boolean,
  jsonb,
  timestamp,
  primaryKey,
  unique,
  foreignKey,
} from 'drizzle-orm/pg-core';
const created = () => timestamp('created_at', { withTimezone: true }).defaultNow().notNull();
export const users = pgTable('users', {
  id: text().primaryKey(),
  tenantId: text('tenant_id'),
  email: text().notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text(),
  passwordResetRequired: boolean('password_reset_required').default(false).notNull(),
});
export const projects = pgTable('projects', {
  id: text().primaryKey(),
  name: text().notNull(),
  createdAt: created(),
});
export const projectMemberships = pgTable(
  'project_memberships',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text().notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.userId] })],
);
export const localCodexAccount = pgTable('local_codex_account', {
  singleton: boolean().primaryKey().default(true),
  ownerUserId: text('owner_user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
});
export const sessions = pgTable('sessions', {
  id: text().primaryKey(),
  userId: text('user_id')
    .references(() => users.id)
    .notNull(),
  csrf: text().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});
export const sources = pgTable(
  'sources',
  {
    id: text().primaryKey(),
    tenantId: text('tenant_id').notNull(),
    name: text().notNull(),
    platform: text().notNull(),
    kind: text().notNull(),
    mode: text().default('observe').notNull(),
    enabled: boolean().default(true).notNull(),
    automaticActions: jsonb('automatic_actions').default([]).notNull(),
    policyRevision: integer('policy_revision').default(1).notNull(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    config: jsonb().default({}).notNull(),
    createdAt: created(),
  },
  (t) => [unique().on(t.id, t.tenantId)],
);
export const rules = pgTable(
  'rules',
  {
    id: text().notNull(),
    tenantId: text('tenant_id').notNull(),
    version: integer().notNull(),
    name: text().notNull(),
    categories: jsonb().notNull(),
    minScore: integer('min_score').notNull(),
    action: text().notNull(),
    enabled: boolean().notNull(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.id, t.version] })],
);
export const content = pgTable(
  'content',
  {
    id: text().primaryKey(),
    tenantId: text('tenant_id').notNull(),
    sourceId: text('source_id').notNull(),
    externalId: text('external_id').notNull(),
    revision: integer().default(1).notNull(),
    author: text().notNull(),
    text: text().notNull(),
    context: text().default('').notNull(),
    intakeMode: text('intake_mode'),
    intakeAutomaticActions: jsonb('intake_automatic_actions').default([]).notNull(),
    intakePolicyRevision: integer('intake_policy_revision'),
    status: text().default('queued').notNull(),
    platformState: text('platform_state').default('visible').notNull(),
    classification: jsonb(),
    decision: jsonb(),
    createdAt: created(),
  },
  (t) => [
    unique().on(t.sourceId, t.externalId, t.revision),
    unique().on(t.id, t.tenantId),
    foreignKey({
      columns: [t.sourceId, t.tenantId],
      foreignColumns: [sources.id, sources.tenantId],
    }),
  ],
);
export const classificationFeedback = pgTable(
  'classification_feedback',
  {
    tenantId: text('tenant_id').notNull(),
    contentId: text('content_id').primaryKey(),
    userId: text('user_id').notNull(),
    category: text().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.contentId, table.tenantId],
      foreignColumns: [content.id, content.tenantId],
    }).onDelete('cascade'),
  ],
);
export const jobs = pgTable(
  'jobs',
  {
    id: text().primaryKey(),
    tenantId: text('tenant_id').notNull(),
    contentId: text('content_id').notNull(),
    kind: text().notNull(),
    status: text().default('queued').notNull(),
    attempts: integer().default(0).notNull(),
    availableAt: timestamp('available_at', { withTimezone: true }).defaultNow().notNull(),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    leaseOwner: text('lease_owner'),
    payload: jsonb().default({}).notNull(),
    lastError: text('last_error'),
    createdAt: created(),
  },
  (t) => [
    unique().on(t.contentId, t.kind),
    foreignKey({
      columns: [t.contentId, t.tenantId],
      foreignColumns: [content.id, content.tenantId],
    }),
  ],
);
export const actions = pgTable(
  'actions',
  {
    id: text().primaryKey(),
    tenantId: text('tenant_id').notNull(),
    contentId: text('content_id').notNull(),
    sourceId: text('source_id').notNull(),
    action: text().notNull(),
    ruleId: text('rule_id').notNull(),
    ruleVersion: integer('rule_version').notNull(),
    contentRevision: integer('content_revision').notNull(),
    status: text().notNull(),
    approvedBy: text('approved_by'),
    result: jsonb(),
    createdAt: created(),
  },
  (t) => [
    unique().on(t.contentId, t.action),
    foreignKey({
      columns: [t.contentId, t.tenantId],
      foreignColumns: [content.id, content.tenantId],
    }),
    foreignKey({
      columns: [t.sourceId, t.tenantId],
      foreignColumns: [sources.id, sources.tenantId],
    }),
  ],
);
export const audit = pgTable('audit', {
  id: text().primaryKey(),
  tenantId: text('tenant_id').notNull(),
  contentId: text('content_id'),
  event: text().notNull(),
  actor: text().notNull(),
  detail: jsonb().notNull(),
  createdAt: created(),
});
export const settings = pgTable('settings', {
  tenantId: text('tenant_id').primaryKey(),
  classifier: text().default('off').notNull(),
  model: text(),
  codexOwnerId: text('codex_owner_id').references(() => users.id, { onDelete: 'set null' }),
});
