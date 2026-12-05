import { jwtVerify, SignJWT } from "jose";
import { z } from "zod";

export const DEMO_ORG_ID = "stockroom-demo";
export const DEMO_USER_ID = "demo-judge";
export const DEMO_COOKIE_NAME = "stockroom_demo";
export const DEMO_SESSION_TTL_SECONDS = 4 * 60 * 60;

const demoClaimsSchema = z.object({
  sub: z.string().uuid(),
  scope: z.literal("demo"),
  orgId: z.literal(DEMO_ORG_ID),
});

const encoder = new TextEncoder();
const issuer = "stockroom-demo";
const audience = "stockroom-demo-mcp";

function validateSecret(secret: string): void {
  if (secret.length < 32) throw new Error("DEMO_SESSION_SECRET must contain at least 32 characters.");
}

export async function issueDemoSession(secret: string, now = Date.now()): Promise<string> {
  validateSecret(secret);
  const issuedAt = Math.floor(now / 1000);
  return new SignJWT({ scope: "demo", orgId: DEMO_ORG_ID })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(crypto.randomUUID())
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + DEMO_SESSION_TTL_SECONDS)
    .sign(encoder.encode(secret));
}

export async function verifyDemoSession(
  token: string,
  secret: string,
  now = Date.now(),
): Promise<{ userId: string; orgId: typeof DEMO_ORG_ID } | null> {
  if (!secret || token.length > 4096) return null;
  try {
    const verified = await jwtVerify(token, encoder.encode(secret), {
      algorithms: ["HS256"],
      issuer,
      audience,
      currentDate: new Date(now),
      clockTolerance: 0,
    });
    const claims = demoClaimsSchema.safeParse(verified.payload);
    return claims.success ? { userId: claims.data.sub, orgId: claims.data.orgId } : null;
  } catch {
    return null;
  }
}

export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("Origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export function demoCookie(request: Request): string | undefined {
  const cookies = request.headers.get("Cookie") ?? "";
  const prefix = `${DEMO_COOKIE_NAME}=`;
  return cookies.split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix))?.slice(prefix.length);
}

export function demoCookieHeader(request: Request, token: string, maxAge: number): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${DEMO_COOKIE_NAME}=${token}; Path=/demo; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}