CREATE TABLE IF NOT EXISTS company_playbooks (
  org_id text PRIMARY KEY,
  settings jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE company_playbooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_playbooks FORCE ROW LEVEL SECURITY;

CREATE POLICY company_playbooks_tenant_policy ON company_playbooks
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
