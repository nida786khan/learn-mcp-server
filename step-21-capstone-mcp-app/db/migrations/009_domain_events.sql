CREATE TABLE IF NOT EXISTS domain_event_outbox (
  event_id uuid PRIMARY KEY,
  org_id text NOT NULL,
  actor_user_id text NOT NULL,
  request_id uuid NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('order.created', 'sales.threshold_reached')),
  aggregate_id text NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  processed_at timestamptz,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  UNIQUE (org_id, aggregate_id, event_type)
);

CREATE INDEX IF NOT EXISTS domain_event_outbox_recent
  ON domain_event_outbox (org_id, created_at DESC, event_id DESC);

ALTER TABLE domain_event_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE domain_event_outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY domain_event_outbox_tenant_isolation ON domain_event_outbox
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT, UPDATE ON domain_event_outbox TO stockroom_connector;
