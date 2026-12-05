CREATE TABLE IF NOT EXISTS imports (
  org_id text NOT NULL,
  import_id text NOT NULL,
  user_id text NOT NULL,
  request_id text NOT NULL,
  total_rows integer NOT NULL CHECK (total_rows >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, import_id)
);

CREATE TABLE IF NOT EXISTS import_rows (
  org_id text NOT NULL,
  import_id text NOT NULL,
  row_number integer NOT NULL CHECK (row_number > 0),
  status text NOT NULL CHECK (status IN ('done', 'failed')),
  payload jsonb,
  error text,
  PRIMARY KEY (org_id, import_id, row_number),
  FOREIGN KEY (org_id, import_id) REFERENCES imports(org_id, import_id)
);

ALTER TABLE imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE imports FORCE ROW LEVEL SECURITY;
ALTER TABLE import_rows ENABLE ROW LEVEL SECURITY;
ALTER TABLE import_rows FORCE ROW LEVEL SECURITY;

CREATE POLICY imports_tenant_policy ON imports
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
CREATE POLICY import_rows_tenant_policy ON import_rows
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
