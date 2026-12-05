import { describe, expect, it } from "vitest";
import { isSameOriginRequest, issueDemoSession, verifyDemoSession } from "../src/demoAuth";

const secret = "demo-session-test-secret-with-at-least-32-chars";

describe("Live Demo Mode sessions", () => {
  it("issues a short-lived session scoped to the demo tenant", async () => {
    const now = Date.now();
    const token = await issueDemoSession(secret, now);
    const session = await verifyDemoSession(token, secret, now + 1000);
    expect(session?.orgId).toBe("stockroom-demo");
    expect(session?.userId).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it("rejects expired, altered, and differently signed sessions", async () => {
    const now = Date.now();
    const token = await issueDemoSession(secret, now);
    expect(await verifyDemoSession(token, secret, now + (4 * 60 * 60 * 1000) + 1000)).toBeNull();
    expect(await verifyDemoSession(`${token.slice(0, -1)}x`, secret, now)).toBeNull();
    expect(await verifyDemoSession(token, `${secret}-other`, now)).toBeNull();
  });

  it("accepts only same-origin browser requests", () => {
    expect(isSameOriginRequest(new Request("https://demo.example/demo/session", {
      method: "POST",
      headers: { Origin: "https://demo.example" },
    }))).toBe(true);
    expect(isSameOriginRequest(new Request("https://demo.example/demo/session", {
      method: "POST",
      headers: { Origin: "https://attacker.example" },
    }))).toBe(false);
    expect(isSameOriginRequest(new Request("https://demo.example/demo/session", { method: "POST" }))).toBe(false);
  });
});
