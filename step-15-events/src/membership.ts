export async function currentRole(env: Env, orgId: string, userId: string): Promise<string | null> {
  const member = await env.AUTH_DB.prepare(
    "SELECT role FROM member WHERE organizationId = ? AND userId = ? LIMIT 1",
  ).bind(orgId, userId).first<{ role: string }>();
  return member?.role ?? null;
}

export async function isCurrentMember(env: Env, orgId: string, userId: string): Promise<boolean> {
  return (await currentRole(env, orgId, userId)) !== null;
}

export async function isCurrentAdmin(env: Env, orgId: string, userId: string): Promise<boolean> {
  const role = await currentRole(env, orgId, userId);
  return role === "admin" || role === "owner";
}
