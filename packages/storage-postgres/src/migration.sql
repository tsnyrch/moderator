CREATE TABLE IF NOT EXISTS users(id text PRIMARY KEY,tenant_id text NOT NULL,email text UNIQUE NOT NULL,password_hash text NOT NULL,role text NOT NULL CHECK(role IN ('admin','moderator','viewer')));
CREATE TABLE IF NOT EXISTS sessions(id text PRIMARY KEY,user_id text REFERENCES users(id) ON DELETE CASCADE,csrf text NOT NULL,expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS sources(id text PRIMARY KEY,tenant_id text NOT NULL,name text NOT NULL,platform text NOT NULL CHECK(platform IN ('facebook','telegram')),kind text NOT NULL CHECK(kind IN ('demo','live')),mode text NOT NULL DEFAULT 'observe' CHECK(mode IN ('observe','approval','automatic')),enabled boolean NOT NULL DEFAULT true,automatic_actions jsonb NOT NULL DEFAULT '[]',config jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(id,tenant_id));
CREATE TABLE IF NOT EXISTS rules(id text NOT NULL,tenant_id text NOT NULL,version integer NOT NULL,name text NOT NULL,categories jsonb NOT NULL,min_score integer NOT NULL CHECK(min_score BETWEEN 1 AND 10),action text NOT NULL CHECK(action IN ('hide','delete','ban')),enabled boolean NOT NULL DEFAULT true,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(id,version));
CREATE TABLE IF NOT EXISTS content(id text PRIMARY KEY,tenant_id text NOT NULL,source_id text NOT NULL,external_id text NOT NULL,revision integer NOT NULL DEFAULT 1,author text NOT NULL,text text NOT NULL,context text NOT NULL DEFAULT '',status text NOT NULL DEFAULT 'queued',platform_state text NOT NULL DEFAULT 'visible',classification jsonb,decision jsonb,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(source_id,external_id,revision),UNIQUE(id,tenant_id),FOREIGN KEY(source_id,tenant_id) REFERENCES sources(id,tenant_id));
CREATE TABLE IF NOT EXISTS jobs(id text PRIMARY KEY,tenant_id text NOT NULL,content_id text NOT NULL,kind text NOT NULL CHECK(kind IN ('classify','execute')),status text NOT NULL DEFAULT 'queued',attempts integer NOT NULL DEFAULT 0,available_at timestamptz NOT NULL DEFAULT now(),lease_until timestamptz,lease_owner text,payload jsonb NOT NULL DEFAULT '{}',last_error text,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(content_id,kind),FOREIGN KEY(content_id,tenant_id) REFERENCES content(id,tenant_id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS actions(id text PRIMARY KEY,tenant_id text NOT NULL,content_id text NOT NULL,source_id text NOT NULL,action text NOT NULL,rule_id text NOT NULL,rule_version integer NOT NULL,content_revision integer NOT NULL,status text NOT NULL,approved_by text,result jsonb,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(content_id,action),FOREIGN KEY(content_id,tenant_id) REFERENCES content(id,tenant_id) ON DELETE CASCADE,FOREIGN KEY(source_id,tenant_id) REFERENCES sources(id,tenant_id),FOREIGN KEY(rule_id,rule_version) REFERENCES rules(id,version));
CREATE TABLE IF NOT EXISTS audit(id text PRIMARY KEY,tenant_id text NOT NULL,content_id text,event text NOT NULL,actor text NOT NULL,detail jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS settings(tenant_id text PRIMARY KEY,classifier text NOT NULL DEFAULT 'demo' CHECK(classifier IN ('demo','codex')));
CREATE INDEX IF NOT EXISTS jobs_claim ON jobs(status,available_at);
CREATE INDEX IF NOT EXISTS content_tenant ON content(tenant_id,created_at DESC);
CREATE INDEX IF NOT EXISTS audit_tenant ON audit(tenant_id,created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS live_bot_unique ON sources ((config->>'botId')) WHERE kind='live' AND enabled=true;

-- Additive migration: existing pilot selections keep the provider default.
ALTER TABLE settings ADD COLUMN IF NOT EXISTS model text;

ALTER TABLE sources ADD COLUMN IF NOT EXISTS policy_revision integer NOT NULL DEFAULT 1;
ALTER TABLE content ADD COLUMN IF NOT EXISTS intake_mode text
  CHECK (intake_mode IN ('observe', 'approval', 'automatic'));
ALTER TABLE content ADD COLUMN IF NOT EXISTS intake_automatic_actions jsonb NOT NULL DEFAULT '[]';
ALTER TABLE content ADD COLUMN IF NOT EXISTS intake_policy_revision integer;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS claimed_at timestamptz;

-- A restriction invalidates earlier authority even after the source is expanded or resumed.
CREATE OR REPLACE FUNCTION revise_source_policy() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.enabled AND NOT NEW.enabled)
    OR (OLD.mode <> 'observe' AND NEW.mode = 'observe')
    OR (OLD.mode = 'automatic' AND (
      NEW.mode <> 'automatic' OR NOT (NEW.automatic_actions @> OLD.automatic_actions)
    ))
  THEN
    NEW.policy_revision := OLD.policy_revision + 1;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER source_policy_revision
  BEFORE UPDATE OF mode, enabled, automatic_actions ON sources
  FOR EACH ROW EXECUTE FUNCTION revise_source_policy();

-- Every intake path uses the same snapshot, including the demo and an edited Telegram message.
CREATE OR REPLACE FUNCTION capture_intake_policy() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT CASE WHEN enabled THEN mode ELSE 'observe' END,
         CASE WHEN enabled AND mode = 'automatic' THEN automatic_actions ELSE '[]'::jsonb END,
         policy_revision
  INTO NEW.intake_mode, NEW.intake_automatic_actions, NEW.intake_policy_revision
  FROM sources
  WHERE id = NEW.source_id AND tenant_id = NEW.tenant_id
  FOR SHARE;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER content_intake_policy
  BEFORE INSERT ON content
  FOR EACH ROW EXECUTE FUNCTION capture_intake_policy();

-- Earlier live rows have no reliable evidence for which policy was active at intake.
WITH invalidated AS (
  UPDATE actions a
  SET status = 'cancelled', result = '{"status":"cancelled","code":"MISSING_INTAKE_POLICY"}'
  FROM content c, sources s
  WHERE c.id = a.content_id AND s.id = a.source_id
    AND c.tenant_id = a.tenant_id AND s.tenant_id = a.tenant_id
    AND s.kind = 'live' AND c.intake_policy_revision IS NULL
    AND a.status IN ('pending', 'approved')
  RETURNING a.id, a.tenant_id, a.content_id
), updated_content AS (
  UPDATE content c SET status = 'cancelled'
  FROM invalidated a WHERE c.id = a.content_id AND c.tenant_id = a.tenant_id
    AND c.status IN ('pending', 'approved')
)
INSERT INTO audit (id, tenant_id, content_id, event, actor, detail)
SELECT gen_random_uuid()::text, tenant_id, content_id, 'action.cancelled', 'migration',
       jsonb_build_object('actionId', id, 'code', 'MISSING_INTAKE_POLICY')
FROM invalidated;

CREATE TABLE IF NOT EXISTS projects (
  id text PRIMARY KEY,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE users ALTER COLUMN tenant_id DROP NOT NULL;
ALTER TABLE users ALTER COLUMN role DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_reset_required boolean NOT NULL DEFAULT false;
ALTER TABLE sources ADD COLUMN IF NOT EXISTS archived_at timestamptz;
ALTER TABLE rules ADD COLUMN IF NOT EXISTS archived_at timestamptz;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS codex_owner_id text REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS project_memberships (
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('admin', 'moderator', 'viewer')),
  PRIMARY KEY (project_id, user_id)
);
CREATE INDEX IF NOT EXISTS project_memberships_user ON project_memberships(user_id);

CREATE TABLE IF NOT EXISTS local_codex_account (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  owner_user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS classification_feedback (
  tenant_id text NOT NULL,
  content_id text PRIMARY KEY,
  user_id text NOT NULL,
  category text NOT NULL CHECK (category IN ('normal', 'insult', 'threat', 'profanity', 'spam', 'uncertain')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (content_id, tenant_id) REFERENCES content(id, tenant_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS benchmark_runs (
  id text PRIMARY KEY,
  tenant_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  seed text NOT NULL,
  sample_size integer NOT NULL CHECK (sample_size BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, tenant_id)
);
CREATE TABLE IF NOT EXISTS benchmark_items (
  run_id text NOT NULL,
  tenant_id text NOT NULL,
  content_id text NOT NULL,
  cohort text NOT NULL CHECK (cohort IN ('sample','edge')),
  provenance jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run_id, content_id),
  UNIQUE (run_id, content_id, tenant_id),
  FOREIGN KEY (run_id, tenant_id) REFERENCES benchmark_runs(id, tenant_id) ON DELETE CASCADE,
  FOREIGN KEY (content_id, tenant_id) REFERENCES content(id, tenant_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS benchmark_labels (
  run_id text NOT NULL,
  tenant_id text NOT NULL,
  content_id text NOT NULL,
  actor_id text NOT NULL,
  category text NOT NULL CHECK (category IN ('normal','insult','threat','profanity','spam','uncertain')),
  verdict text NOT NULL CHECK (verdict IN ('allow','delete','uncertain')),
  needs_second_review boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run_id, content_id, actor_id),
  FOREIGN KEY (run_id, content_id, tenant_id)
    REFERENCES benchmark_items(run_id, content_id, tenant_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS project_model_credentials (
  project_id text PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  model text NOT NULL,
  key_encrypted text NOT NULL,
  revision text NOT NULL,
  verification_status text NOT NULL DEFAULT 'unverified'
    CHECK (verification_status IN ('unverified','verified','auth_failed','rate_limited','unavailable','invalid_response','model_unavailable')),
  verified_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS project_model_runtime (
  project_id text PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  usage_day date NOT NULL DEFAULT ((now() AT TIME ZONE 'UTC')::date),
  request_count integer NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  dispatch_id text,
  busy_until timestamptz,
  held_until timestamptz,
  hold_reason text,
  CHECK ((dispatch_id IS NULL) = (busy_until IS NULL))
);

CREATE TABLE IF NOT EXISTS project_billing (
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  stripe_livemode boolean NOT NULL DEFAULT false,
  stripe_customer_id text UNIQUE,
  customer_attempted_at timestamptz,
  stripe_subscription_id text UNIQUE,
  stripe_price_id text,
  subscription_status text,
  current_period_end timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  checkout_session_id text,
  checkout_url text,
  checkout_expires_at timestamptz,
  checkout_attempt_id text,
  checkout_attempted_at timestamptz,
  checkout_price_id text,
  last_invoice_status text,
  last_invoice_at timestamptz,
  last_risk_event text,
  last_risk_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, stripe_livemode)
);
CREATE TABLE IF NOT EXISTS stripe_billing_events (
  id text PRIMARY KEY,
  received_at timestamptz NOT NULL DEFAULT now()
);

-- Transfer historical workspaces once. A revoked membership must never be restored on startup.
CREATE TABLE IF NOT EXISTS applied_data_migrations (id text PRIMARY KEY);

DO $$
BEGIN
  INSERT INTO applied_data_migrations (id) VALUES ('projects-and-live-data')
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN; END IF;

  -- Existing synthetic records are archived together with their source. Keeping the
  -- rows preserves historical referential integrity and leaves the live data intact.
  UPDATE sources SET archived_at=now(), enabled=false WHERE kind='demo' AND archived_at IS NULL;

  UPDATE rules r SET archived_at=now()
  WHERE r.id IN ('demo-delete','demo-hide','second-delete','second-hide')
    AND r.version=1 AND r.name='Závažná porušení · ' || r.action
    AND NOT (r.id='demo-delete' AND EXISTS (
      SELECT FROM sources s WHERE s.tenant_id=r.tenant_id AND s.kind='live' AND s.platform='telegram'
    ))
    AND NOT EXISTS (SELECT FROM rules newer WHERE newer.id=r.id AND newer.version>1);

  WITH cancelled AS (
    UPDATE actions a SET status='cancelled',
      result='{"status":"cancelled","code":"LEGACY_RULE_ARCHIVED"}'
    FROM rules r, sources s
    WHERE a.rule_id=r.id AND a.rule_version=r.version AND a.source_id=s.id
      AND a.tenant_id=r.tenant_id AND a.tenant_id=s.tenant_id
      AND r.archived_at IS NOT NULL AND s.kind='live' AND a.status IN ('pending','approved')
    RETURNING a.id,a.tenant_id,a.content_id
  ), updated_content AS (
    UPDATE content c SET status='cancelled' FROM cancelled a
    WHERE c.id=a.content_id AND c.tenant_id=a.tenant_id AND c.status IN ('pending','approved')
  )
  INSERT INTO audit(id,tenant_id,content_id,event,actor,detail)
  SELECT gen_random_uuid()::text,tenant_id,content_id,'action.cancelled','migration',
         jsonb_build_object('actionId',id,'code','LEGACY_RULE_ARCHIVED')
  FROM cancelled;

  INSERT INTO projects(id, name)
  SELECT DISTINCT tenant_id, CASE tenant_id WHEN 'demo' THEN 'Telegram pilot' ELSE left(tenant_id, 120) END
  FROM (
    SELECT tenant_id FROM sources WHERE kind='live'
    UNION
    SELECT tenant_id FROM settings WHERE classifier='codex'
    UNION
    SELECT tenant_id FROM users WHERE id='user-admin' AND email='admin@demo.local' AND tenant_id='demo'
    UNION
    SELECT tenant_id FROM users WHERE tenant_id IS NOT NULL
      AND email NOT IN ('admin@demo.local', 'moderator@demo.local', 'viewer@demo.local', 'second@demo.local')
  ) existing
  ON CONFLICT DO NOTHING;

  INSERT INTO project_memberships(project_id, user_id, role)
  SELECT p.id,u.id,u.role FROM users u JOIN projects p ON p.id=u.tenant_id
  WHERE u.role IS NOT NULL
  ON CONFLICT DO NOTHING;

  UPDATE users SET password_reset_required=true
  WHERE email IN ('admin@demo.local', 'moderator@demo.local', 'viewer@demo.local', 'second@demo.local')
    AND NOT (id='user-admin' AND email='admin@demo.local' AND tenant_id='demo');
  DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE password_reset_required);

  -- A connected historical pilot keeps its existing provider pairing and model.
  INSERT INTO local_codex_account (owner_user_id)
  SELECT m.user_id FROM project_memberships m
  WHERE m.project_id='demo' AND m.user_id='user-admin' AND m.role='admin'
  ON CONFLICT DO NOTHING;
  UPDATE settings SET codex_owner_id='user-admin'
  WHERE tenant_id='demo' AND classifier='codex'
    AND EXISTS (SELECT FROM local_codex_account WHERE owner_user_id='user-admin');
END;
$$;

DO $$
BEGIN
  INSERT INTO applied_data_migrations (id) VALUES ('retain-local-demo-admin')
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN; END IF;

  -- Installations that ran the earlier migration still have the same account and hash.
  UPDATE users SET password_reset_required=false
  WHERE id='user-admin' AND email='admin@demo.local' AND tenant_id='demo';

  WITH restored_project AS (
    INSERT INTO projects(id,name)
    SELECT 'demo','Telegram pilot' FROM users
    WHERE id='user-admin' AND email='admin@demo.local' AND tenant_id='demo'
    ON CONFLICT DO NOTHING RETURNING id
  )
  INSERT INTO project_memberships(project_id,user_id,role)
  SELECT id,'user-admin','admin' FROM restored_project;

  -- The old migration also archived the active default of a live Telegram pilot.
  UPDATE rules r SET archived_at=NULL
  WHERE r.id='demo-delete' AND r.tenant_id='demo' AND r.version=1
    AND r.name='Závažná porušení · delete' AND r.action='delete'
    AND r.archived_at IS NOT NULL
    AND NOT EXISTS (SELECT FROM rules newer WHERE newer.id=r.id AND newer.version>1)
    AND EXISTS (
      SELECT FROM sources s WHERE s.tenant_id=r.tenant_id AND s.kind='live' AND s.platform='telegram'
    );
END;
$$;

DO $$
BEGIN
  INSERT INTO applied_data_migrations (id) VALUES ('disable-demo-classifier')
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN; END IF;
  ALTER TABLE settings DROP CONSTRAINT IF EXISTS settings_classifier_check;
  UPDATE settings SET classifier='off' WHERE classifier='demo';
  ALTER TABLE settings ALTER COLUMN classifier SET DEFAULT 'off';
  ALTER TABLE settings ADD CONSTRAINT settings_classifier_check CHECK (classifier IN ('off','codex'));
END;
$$;
