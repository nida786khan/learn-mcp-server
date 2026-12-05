import { describe, expect, it } from "vitest";
import { makeSkillEntries, makeSkillSource } from "../src/skills";
import { mayUpdatePlaybook, type CompanyPlaybook, type PlaybookStore } from "../src/playbooks";
import type { Tenant } from "../src/index";

const tenantA: Tenant = { orgId: "org-a", userId: "user-a", role: "admin" };
const tenantB: Tenant = { orgId: "org-b", userId: "user-b", role: "member" };

function storeFor(values: Record<string, CompanyPlaybook>): PlaybookStore {
  return {
    async get(orgId) {
      return values[orgId] ?? { salesTargets: "", productTerms: "", signOffSteps: "" };
    },
    async set(orgId, playbook) {
      values[orgId] = playbook;
    },
  };
}

describe("tenant-scoped Skills extension source", () => {
  it("allows only company admins to update playbook settings", () => {
    expect(mayUpdatePlaybook(tenantA.role)).toBe(true);
    expect(mayUpdatePlaybook(tenantB.role)).toBe(false);
  });

  it("lists the shared skill and only the caller's company skill", async () => {
    const store = storeFor({
      "org-a": { salesTargets: "100", productTerms: "A terms", signOffSteps: "A approval" },
      "org-b": { salesTargets: "200", productTerms: "B terms", signOffSteps: "B approval" },
    });
    const [a, b] = await Promise.all([makeSkillEntries(tenantA, store), makeSkillEntries(tenantB, store)]);
    expect(a.map((entry) => entry.uri)).toHaveLength(2);
    expect(a[0].uri).toBe(b[0].uri);
    expect(a[1].uri).not.toBe(b[1].uri);
    expect(JSON.stringify(a)).not.toContain("B terms");
    expect(JSON.stringify(b)).not.toContain("A terms");
  });

  it("references the tools this server actually exposes", async () => {
    const source = makeSkillSource(tenantA, storeFor({}));
    const shared = (await source.list({}, {} as never)).skills[0];
    if (shared.resources === "dynamic") throw new Error("Expected an inline shared Skill resource.");
    const text = await source.read(shared.resources[0].uri, {} as never);
    expect(text && "text" in text ? text.text : "").toContain("show_sales_chart");
    expect(text && "text" in text ? text.text : "").toContain("show_orders");
    expect(text && "text" in text ? text.text : "").not.toContain("get_sales_summary");
    expect(text && "text" in text ? text.text : "").not.toContain("list_orders");
  });

  it("serves only the tenant's file for skills/get and resources/read", async () => {
    const store = storeFor({
      "org-a": { salesTargets: "100", productTerms: "A terms", signOffSteps: "A approval" },
      "org-b": { salesTargets: "200", productTerms: "B terms", signOffSteps: "B approval" },
    });
    const sourceA = makeSkillSource(tenantA, store);
    const sourceB = makeSkillSource(tenantB, store);
    const skillA = (await sourceA.list({}, {} as never)).skills[1];
    expect(await sourceA.get(skillA.uri, {} as never)).toEqual(skillA);
    expect(await sourceB.get(skillA.uri, {} as never)).toBeUndefined();
    const fileA = skillA.resources === "dynamic" ? undefined : skillA.resources[0]?.uri;
    expect(fileA).toBeDefined();
    const readA = await sourceA.read(fileA as string, {} as never);
    expect(readA && "text" in readA ? readA.text : "").toContain("A terms");
    expect(await sourceB.read(fileA as string, {} as never)).toBeUndefined();
  });

  it("changes the generated company skill digest when settings change", async () => {
    const values: Record<string, CompanyPlaybook> = {
      "org-a": { salesTargets: "100", productTerms: "A terms", signOffSteps: "A approval" },
    };
    const store = storeFor(values);
    const before = (await makeSkillEntries(tenantA, store))[1];
    values["org-a"] = { salesTargets: "101", productTerms: "A terms", signOffSteps: "A approval" };
    const after = (await makeSkillEntries(tenantA, store))[1];
    expect(before.resources).not.toEqual(after.resources);
  });
});
