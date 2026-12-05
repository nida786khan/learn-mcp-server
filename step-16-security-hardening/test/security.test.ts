import { describe, expect, it } from "vitest";
import { issueTestAccessToken, sealConfirmation, verifyAccessToken, verifyConfirmation } from "../src/security";

const config = {
  issuer: "https://auth.example.invalid",
  audience: "https://stockroom.example.invalid/mcp",
  secret: "local-test-secret-only-not-for-deploy",
};
const identity = { orgId: "org-a", userId: "user-a", tool: "clear_draft", arguments: { draftId: "draft-1" } };

describe("security guards", () => {
  it("accepts only signed access tokens for this issuer and audience", async () => {
    const token = await issueTestAccessToken({ sub: "user-a", orgId: "org-a", role: "admin" }, config);
    expect(await verifyAccessToken(token, config)).toMatchObject({ sub: "user-a", orgId: "org-a" });
    expect(await verifyAccessToken(token, { ...config, audience: "https://other.example.invalid" })).toBeNull();
    expect(await verifyAccessToken(token, { ...config, issuer: "https://other.example.invalid" })).toBeNull();
    const expired = await issueTestAccessToken({ sub: "user-a", orgId: "org-a", role: "admin" }, config, -10);
    expect(await verifyAccessToken(expired, config)).toBeNull();
  });

  it("seals confirmation state to identity, action, arguments and a short expiry", async () => {
    const token = await sealConfirmation(identity, config.secret, 1_000_000, 30);
    expect(await verifyConfirmation(token, identity, config.secret, 1_000_001)).toBe(true);
    expect(await verifyConfirmation(token, { ...identity, orgId: "org-b" }, config.secret, 1_000_001)).toBe(false);
    expect(await verifyConfirmation(token, { ...identity, arguments: { draftId: "draft-2" } }, config.secret, 1_000_001)).toBe(false);
    expect(await verifyConfirmation(token, identity, config.secret, 1_031_000)).toBe(false);
    expect(await verifyConfirmation(`${token}x`, identity, config.secret, 1_000_001)).toBe(false);
  });
});
