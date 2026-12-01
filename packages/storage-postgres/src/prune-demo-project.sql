-- This cleanup also runs against the legacy schema. The project ID 'demo'
-- holds the real pilot, so the source kind is the authority for removing data.
DO $$
DECLARE
  demo_sources text[];
  demo_content text[];
  deleted_rules text[];
  source_count integer;
  content_count integer;
  audit_count integer;
  rule_audit_count integer;
BEGIN
  SELECT coalesce(array_agg(id), '{}') INTO demo_sources
  FROM (
    SELECT id FROM sources WHERE tenant_id='demo' AND kind='demo' ORDER BY id FOR UPDATE
  ) sources_to_prune;

  SELECT coalesce(array_agg(id), '{}') INTO demo_content
  FROM content WHERE tenant_id='demo' AND source_id=ANY(demo_sources);

  DELETE FROM audit a
  WHERE a.tenant_id='demo' AND (
    a.content_id=ANY(demo_content)
    OR (a.content_id IS NULL AND a.detail->>'sourceId'=ANY(demo_sources))
    OR a.event IN ('demo.import','demo.reset')
  );
  GET DIAGNOSTICS audit_count = ROW_COUNT;

  -- Jobs, action attempts and classification feedback reference content with ON DELETE CASCADE.
  DELETE FROM content WHERE tenant_id='demo' AND id=ANY(demo_content);
  GET DIAGNOSTICS content_count = ROW_COUNT;
  DELETE FROM sources WHERE tenant_id='demo' AND kind='demo' AND id=ANY(demo_sources);
  GET DIAGNOSTICS source_count = ROW_COUNT;

  WITH candidates AS (
    SELECT r.id,r.version FROM rules r
    WHERE r.tenant_id='demo' AND r.id='demo-hide' AND r.version=1
      AND r.action='hide' AND r.name='Závažná porušení · hide'
      AND NOT EXISTS (SELECT FROM rules newer WHERE newer.id=r.id AND newer.version>1)
      AND NOT EXISTS (SELECT FROM sources s WHERE s.tenant_id=r.tenant_id AND s.kind='live' AND s.platform='facebook')
    UNION ALL
    SELECT r.id,r.version FROM rules r
    WHERE r.tenant_id='demo' AND r.id='demo-delete' AND r.version=1
      AND r.action='delete' AND r.name='Závažná porušení · delete'
      AND NOT EXISTS (SELECT FROM rules newer WHERE newer.id=r.id AND newer.version>1)
      AND NOT EXISTS (SELECT FROM sources s WHERE s.tenant_id=r.tenant_id AND s.kind='live' AND s.platform='telegram')
    UNION ALL
    SELECT r.id,r.version FROM rules r
    WHERE r.tenant_id='demo' AND r.name ~ '^browser-[0-9]{13}-disabled-rule$'
      AND NOT r.enabled AND r.action='delete' AND r.categories='["spam"]'
      AND ((r.version=1 AND r.min_score=10) OR (r.version=2 AND r.min_score=9))
      AND NOT EXISTS (
        SELECT FROM rules other WHERE other.id=r.id AND (
          other.name<>r.name OR other.enabled OR other.action<>'delete' OR other.categories<>'["spam"]'
          OR NOT ((other.version=1 AND other.min_score=10) OR (other.version=2 AND other.min_score=9))
        )
      )
  ), removed AS (
    DELETE FROM rules r USING candidates c
    WHERE r.tenant_id='demo' AND r.id=c.id AND r.version=c.version
      AND NOT EXISTS (SELECT FROM actions a WHERE a.rule_id=r.id)
    RETURNING r.id
  )
  SELECT coalesce(array_agg(DISTINCT id), '{}') INTO deleted_rules FROM removed;

  DELETE FROM audit a
  WHERE a.tenant_id='demo' AND a.event IN ('rule.created','rule.updated')
    AND a.detail->>'ruleId'=ANY(deleted_rules);
  GET DIAGNOSTICS rule_audit_count = ROW_COUNT;

  RAISE NOTICE 'Demo cleanup: % sources, % messages, % rule sets, % audit events.',
    source_count, content_count, cardinality(deleted_rules), audit_count+rule_audit_count;
END;
$$;
