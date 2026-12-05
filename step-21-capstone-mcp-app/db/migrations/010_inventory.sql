CREATE TABLE inventory_suppliers (
  org_id text NOT NULL,
  supplier_id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  contact_email text,
  lead_time_days integer NOT NULL CHECK (lead_time_days BETWEEN 0 AND 365),
  PRIMARY KEY (org_id, supplier_id)
);

CREATE TABLE inventory_products (
  org_id text NOT NULL,
  sku text NOT NULL,
  supplier_id uuid NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  quantity_on_hand integer NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0),
  reorder_point integer NOT NULL DEFAULT 0 CHECK (reorder_point >= 0),
  unit_cost numeric(12,2) NOT NULL CHECK (unit_cost >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, sku),
  FOREIGN KEY (org_id, supplier_id) REFERENCES inventory_suppliers (org_id, supplier_id)
);

CREATE TABLE inventory_movements (
  org_id text NOT NULL,
  movement_id uuid NOT NULL DEFAULT gen_random_uuid(),
  sku text NOT NULL,
  changed_by text NOT NULL,
  quantity_delta integer NOT NULL CHECK (quantity_delta <> 0),
  note text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, movement_id),
  FOREIGN KEY (org_id, sku) REFERENCES inventory_products (org_id, sku)
);

CREATE TABLE inventory_purchase_orders (
  org_id text NOT NULL,
  purchase_order_id uuid NOT NULL,
  supplier_id uuid NOT NULL,
  created_by text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'received', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, purchase_order_id),
  FOREIGN KEY (org_id, supplier_id) REFERENCES inventory_suppliers (org_id, supplier_id)
);

CREATE TABLE inventory_purchase_order_lines (
  org_id text NOT NULL,
  purchase_order_id uuid NOT NULL,
  sku text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (org_id, purchase_order_id, sku),
  FOREIGN KEY (org_id, purchase_order_id) REFERENCES inventory_purchase_orders (org_id, purchase_order_id),
  FOREIGN KEY (org_id, sku) REFERENCES inventory_products (org_id, sku)
);

DO $$ DECLARE table_name text; BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'inventory_suppliers', 'inventory_products', 'inventory_movements',
    'inventory_purchase_orders', 'inventory_purchase_order_lines'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL TO PUBLIC USING (org_id = current_setting(''app.tenant_id'', true)) WITH CHECK (org_id = current_setting(''app.tenant_id'', true))',
      table_name || '_tenant_policy', table_name
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO stockroom_connector', table_name);
  END LOOP;
END $$;
