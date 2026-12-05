import { jwtVerify, SignJWT } from "jose";
import { z } from "zod";

const confirmationPayloadSchema = z.object({
  orgId: z.string().min(1).max(128),
  userId: z.string().min(1).max(128),
  tool: z.string().min(1).max(128),
  arguments: z.record(z.string(), z.unknown()),
  expiresAt: z.number().int().positive(),
});

const tenantClaimsSchema = z.object({
  sub: z.string().min(1).max(128),
  orgId: z.string().min(1).max(128),
  role: z.enum(["member", "admin"]),
});

export type ConfirmationPayload = z.infer<typeof confirmationPayloadSchema>;
export type VerifiedTenant = z.infer<typeof tenantClaimsSchema>;

const encoder = new TextEncoder();

export async function verifyAccessToken(
  token: string,
  config: { issuer: string; audience: string; secret: string },
): Promise<VerifiedTenant | null> {
  if (!config.secret || token.length > 8192) return null;
  try {
    const verified = await jwtVerify(token, encoder.encode(config.secret), {
      algorithms: ["HS256"],
      issuer: config.issuer,
      audience: config.audience,
      clockTolerance: 5,
    });
    const claims = tenantClaimsSchema.safeParse(verified.payload);
    return claims.success ? claims.data : null;
  } catch {
    return null;
  }
}

export async function issueTestAccessToken(
  claims: VerifiedTenant,
  config: { issuer: string; audience: string; secret: string },
  expiresInSeconds = 300,
): Promise<string> {
  return new SignJWT({ orgId: claims.orgId, role: claims.role })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(claims.sub)
    .setIssuer(config.issuer)
    .setAudience(config.audience)
    .setIssuedAt()
    .setExpirationTime(`${expiresInSeconds}s`)
    .sign(encoder.encode(config.secret));
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function encode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decode(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  if (secret.length < 32) throw new Error("Confirmation key must contain at least 32 characters.");
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function sealConfirmation(
  payload: Omit<ConfirmationPayload, "expiresAt">,
  secret: string,
  now = Date.now(),
  ttlSeconds = 300,
): Promise<string> {
  const validated = confirmationPayloadSchema.parse({ ...payload, expiresAt: Math.floor(now / 1000) + ttlSeconds });
  const body = encode(encoder.encode(stableJson(validated)));
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(body));
  return `${body}.${encode(new Uint8Array(signature))}`;
}

export async function verifyConfirmation(
  token: string,
  expected: Omit<ConfirmationPayload, "expiresAt">,
  secret: string,
  now = Date.now(),
): Promise<boolean> {
  if (token.length > 16_384) return false;
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra !== undefined) return false;
  try {
    const key = await hmacKey(secret);
    const valid = await crypto.subtle.verify("HMAC", key, decode(signature).buffer as ArrayBuffer, encoder.encode(body));
    if (!valid) return false;
    const parsed: unknown = JSON.parse(new TextDecoder().decode(decode(body)));
    const payload = confirmationPayloadSchema.safeParse(parsed);
    if (!payload.success || payload.data.expiresAt <= Math.floor(now / 1000)) return false;
    return stableJson(payload.data) === stableJson({ ...expected, expiresAt: payload.data.expiresAt });
  } catch {
    return false;
  }
}

export function auditToolCall(input: {
  tool: string;
  orgId: string;
  userId: string;
  durationMs: number;
  outcome: "success" | "error";
}): void {
  console.log(JSON.stringify({
    event: "mcp.tool",
    tool: input.tool,
    orgId: input.orgId,
    userId: input.userId,
    durationMs: Math.max(0, Math.round(input.durationMs)),
    outcome: input.outcome,
  }));
}
