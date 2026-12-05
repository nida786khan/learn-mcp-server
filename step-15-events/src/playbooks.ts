import type { Pool, PoolClient } from "pg";

export type CompanyPlaybook = {
  salesTargets: string;
  productTerms: string;
  signOffSteps: string;
};

export interface PlaybookStore {
  get(orgId: string): Promise<CompanyPlaybook>;
  set(orgId: string, playbook: CompanyPlaybook): Promise<void>;
}

export function mayUpdatePlaybook(role: string): boolean {
  return role === "admin";
}

export function createPgPlaybookStore(connectionString: string): PlaybookStore {
  let poolPromise: Promise<Pool> | undefined;

  function getPool(): Promise<Pool> {
    poolPromise ??= import("pg").then(({ Pool: PoolConstructor }) => new PoolConstructor({ connectionString, max: 1 }));
    return poolPromise;
  }

  async function withTenant<T>(orgId: string, operation: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await (await getPool()).connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
      const result = await operation(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  return {
    async get(orgId) {
      return withTenant(orgId, async (client) => {
        const result = await client.query<{ settings: CompanyPlaybook }>(
          "SELECT settings FROM company_playbooks WHERE org_id = $1",
          [orgId],
        );
        return result.rows[0]?.settings ?? { salesTargets: "", productTerms: "", signOffSteps: "" };
      });
    },
    async set(orgId, playbook) {
      await withTenant(orgId, async (client) => {
        await client.query(
          `INSERT INTO company_playbooks (org_id, settings)
           VALUES ($1, $2::jsonb)
           ON CONFLICT (org_id) DO UPDATE SET settings = EXCLUDED.settings`,
          [orgId, JSON.stringify(playbook)],
        );
      });
    },
  };
}
