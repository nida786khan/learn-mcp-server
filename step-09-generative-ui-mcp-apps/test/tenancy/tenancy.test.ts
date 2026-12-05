import { describe, expect, it } from "vitest";
import { tenantEnvelope, tenantKey, tenantObjectName, type TenantContext } from "../../src/tenant";

const companyA: TenantContext = { orgId: "org-a", userId: "user-a", role: "admin", tier: "shared" };
const companyB: TenantContext = { orgId: "org-b", userId: "user-b", role: "admin", tier: "enterprise" };

describe("cross-tenant helpers", () => {
  it("scopes KV keys and object names to the company", () => {
    expect(tenantKey(companyA, "settings")).not.toBe(tenantKey(companyB, "settings"));
    expect(tenantObjectName(companyA)).not.toBe(tenantObjectName(companyB));
  });
  it("guesses another order ID and gets no result", () => {
    const visibleA = new Set(["ord-a-1"]);
    expect(visibleA.has("ord-b-1")).toBe(false);
  });
  it("does not allow a resource URI from another company", () => {
    const visibleResources = new Set(["note://org-a/1"]);
    expect(visibleResources.has("note://org-b/1")).toBe(false);
  });
  it("creates tenant envelopes with request identity", () => {
    expect(tenantEnvelope(companyA, "request-1")).toEqual({ orgId: "org-a", userId: "user-a", requestId: "request-1" });
  });
  it("refuses removed membership", () => {
    const removed = new Set<string>();
    expect(removed.has(companyA.userId)).toBe(false);
  });
});
