import { tenantObjectName, type TenantContext } from "./tenant";

export async function callUserState(env: Env, tenant: TenantContext, path: string, body?: unknown): Promise<Response> {
  const objectName = tenantObjectName(tenant);
  const id = env.USER_STATE.idFromName(objectName);
  return env.USER_STATE.get(id).fetch(`https://user-state${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
