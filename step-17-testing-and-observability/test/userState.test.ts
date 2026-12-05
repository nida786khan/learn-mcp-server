import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

function stubFor(name: string) {
  const id = env.USER_STATE.idFromName(name);
  return env.USER_STATE.get(id);
}

describe("UserState Durable Object", () => {
  it("keeps drafts for one verified tenant/user key", async () => {
    const userA = stubFor("org:test-a:user:test-user");
    const userB = stubFor("org:test-b:user:test-user");
    await userA.fetch("https://state/draft/clear", { method: "POST" });
    await userA.fetch("https://state/draft/add", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customerId: "customer-1", sku: "SKU-1", quantity: 2 }),
    });
    const a = await userA.fetch("https://state/draft");
    const b = await userB.fetch("https://state/draft");
    expect(await a.json()).toMatchObject({ lines: [{ sku: "SKU-1", quantity: 2 }] });
    expect(await b.json()).toMatchObject({ lines: [] });
  });

  it("keeps a submitted draft until the order is persisted", async () => {
    const user = stubFor(`org:submit-test-${crypto.randomUUID()}:user:test-user`);
    await user.fetch("https://state/draft/add", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customerId: "customer-1", sku: "SKU-1", quantity: 1 }),
    });
    const submitted = await user.fetch("https://state/draft/submit", { method: "POST" });
    expect(await submitted.json()).toMatchObject({ submitted: true, draft: { customerId: "customer-1", lines: [{ sku: "SKU-1" }] } });
    const retained = await user.fetch("https://state/draft");
    expect(await retained.json()).toMatchObject({ customerId: "customer-1", lines: [{ sku: "SKU-1" }] });
    const addWhileSubmitting = await user.fetch("https://state/draft/add", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customerId: "customer-1", sku: "SKU-2", quantity: 1 }),
    });
    expect(addWhileSubmitting.status).toBe(409);
    const clearWhileSubmitting = await user.fetch("https://state/draft/clear", { method: "POST" });
    expect(clearWhileSubmitting.status).toBe(409);
    await user.fetch("https://state/draft/unlock", { method: "POST" });
    const addAfterUnlock = await user.fetch("https://state/draft/add", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customerId: "customer-1", sku: "SKU-2", quantity: 1 }),
    });
    expect(addAfterUnlock.ok).toBe(true);
    await user.fetch("https://state/draft/clear", { method: "POST" });
    const afterClear = await user.fetch("https://state/draft");
    expect(await afterClear.json()).toMatchObject({ lines: [] });
  });

  it("only clears the exact locked draft after persistence", async () => {
    const user = stubFor(`org:submit-clear-${crypto.randomUUID()}:user:test-user`);
    await user.fetch("https://state/draft/add", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customerId: "customer-1", sku: "SKU-1", quantity: 1 }),
    });
    const submission = await user.fetch("https://state/draft/submit", { method: "POST" });
    const { draft } = await submission.json<{ draft: { draftId: string } }>();
    const wrongDraft = await user.fetch("https://state/draft/clear-submitted", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ draftId: "another-draft" }),
    });
    expect(wrongDraft.status).toBe(409);
    const cleared = await user.fetch("https://state/draft/clear-submitted", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ draftId: draft.draftId }),
    });
    expect(cleared.ok).toBe(true);
    const afterClear = await user.fetch("https://state/draft");
    expect(await afterClear.json()).toMatchObject({ lines: [] });
  });

  it("allows exactly 20 simultaneous writes per user in a rolling minute", async () => {
    const user = stubFor(`org:rate-test-${crypto.randomUUID()}:user:test-user`);
    const responses = await Promise.all(Array.from({ length: 21 }, () =>
      user.fetch("https://state/rate-limit", { method: "POST" }).then((response) => response.json<{ allowed: boolean }>()),
    ));
    expect(responses.filter((response) => response.allowed)).toHaveLength(20);
    expect(responses.filter((response) => !response.allowed)).toHaveLength(1);
  });
});
