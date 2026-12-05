import { SignJWT } from "jose";

const secret = new TextEncoder().encode("local-test-secret-only-not-for-deploy");
const issuer = "https://auth.example.invalid";
const audience = "https://learn-mcp-step-21.example.invalid/mcp";

export async function testBearer(orgId: "org-a" | "org-b"): Promise<string> {
  const isAdmin = orgId === "org-a";
  return new SignJWT({ orgId, role: isAdmin ? "admin" : "member" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(isAdmin ? "user-a" : "user-b")
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(secret);
}

