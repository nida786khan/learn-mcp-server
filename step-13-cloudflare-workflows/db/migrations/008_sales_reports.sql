CREATE TABLE IF NOT EXISTS sales_reports (
  org_id text NOT NULL,
  report_id text NOT NULL,
  user_id text NOT NULL,
  total_sales numeric(14, 2) NOT NULL,
  order_count integer NOT NULL CHECK (order_count >= 0),
  summary jsonb NOT NULL,
  approved boolean NOT NULL DEFAULT false,
  published boolean NOT NULL DEFAULT false,
  current_step text NOT NULL DEFAULT 'queued',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, report_id)
);

GRANT SELECT, INSERT, UPDATE ON sales_reports TO stockroom_connector;
ALTER TABLE sales_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_reports FORCE ROW LEVEL SECURITY;
CREATE POLICY sales_reports_tenant_policy ON sales_reports FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
