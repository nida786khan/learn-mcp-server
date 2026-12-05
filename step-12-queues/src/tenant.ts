export type TenantContext = {
  orgId: string;
  userId: string;
  role: "member" | "admin";
  tier: "shared" | "enterprise";
};

export type TenantEnvelope = { orgId: string; userId: string; requestId: string };

export function tenantKey(ctx: TenantContext, ...parts: string[]): string {
  return ["org", ctx.orgId, ...parts].join(":");
}

export function tenantObjectName(ctx: TenantContext): string {
  return `org:${ctx.orgId}:user:${ctx.userId}`;
}

export function tenantEnvelope(ctx: TenantContext, requestId: string): TenantEnvelope {
  return { orgId: ctx.orgId, userId: ctx.userId, requestId };
}
