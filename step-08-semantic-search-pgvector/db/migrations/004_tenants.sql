CREATE TABLE IF NOT EXISTS tenants (
  org_id text PRIMARY KEY,
  tier text NOT NULL CHECK (tier IN ('shared', 'enterprise')),
  database_binding_name text NOT NULL
);
INSERT INTO tenants(org_id, tier, database_binding_name) VALUES
  ('org-a', 'shared', 'HYPERDRIVE'),
  ('org-b', 'enterprise', 'HYPERDRIVE_ENTERPRISE')
ON CONFLICT (org_id) DO NOTHING;
