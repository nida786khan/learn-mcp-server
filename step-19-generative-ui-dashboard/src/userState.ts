import { DurableObject } from "cloudflare:workers";

type DraftLine = { sku: string; quantity: number };
export type Draft = { draftId: string; customerId: string; lines: DraftLine[]; updatedAt: number; submitting?: boolean };
type RateResult = { allowed: boolean; retryAfterSeconds: number };

const RATE_LIMIT = 20;
const RATE_WINDOW_MS = 60_000;
const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

export class UserState extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/rate-limit" && request.method === "POST") {
      return Response.json(await this.consumeRateLimit());
    }

    if (url.pathname === "/draft" && request.method === "GET") {
      return Response.json((await this.ctx.storage.get<Draft>("draft")) ?? { lines: [], updatedAt: Date.now() });
    }
    if (url.pathname === "/draft/add" && request.method === "POST") {
      const input = await request.json<{ customerId: string; sku: string; quantity: number }>();
      const existing = await this.ctx.storage.get<Draft>("draft");
      if (existing?.submitting) return Response.json({ error: "This draft is being submitted. Retry after the order is saved." }, { status: 409 });
      if (existing && existing.customerId !== input.customerId) {
        return Response.json({ error: "Clear the current draft before choosing a different customer." }, { status: 409 });
      }
      const draft = existing ?? { draftId: crypto.randomUUID(), customerId: input.customerId, lines: [], updatedAt: Date.now() };
      const line = draft.lines.find((entry) => entry.sku === input.sku);
      if (line) line.quantity += input.quantity;
      else draft.lines.push({ sku: input.sku, quantity: input.quantity });
      draft.updatedAt = Date.now();
      await this.ctx.storage.put("draft", draft);
      await this.ctx.storage.setAlarm(draft.updatedAt + DRAFT_TTL_MS);
      return Response.json(draft);
    }
    if (url.pathname === "/draft/clear" && request.method === "POST") {
      const existing = await this.ctx.storage.get<Draft>("draft");
      if (existing?.submitting) return Response.json({ error: "This draft is being submitted and cannot be cleared yet." }, { status: 409 });
      await this.ctx.storage.delete("draft");
      return Response.json({ cleared: true });
    }
    if (url.pathname === "/draft/clear-submitted" && request.method === "POST") {
      const input = await request.json<{ draftId: string }>();
      const existing = await this.ctx.storage.get<Draft>("draft");
      if (!existing?.submitting || existing.draftId !== input.draftId) {
        return Response.json({ error: "The submitted draft changed before it could be cleared." }, { status: 409 });
      }
      await this.ctx.storage.delete("draft");
      return Response.json({ cleared: true });
    }
    if (url.pathname === "/draft/unlock" && request.method === "POST") {
      const draft = await this.ctx.storage.get<Draft>("draft");
      if (draft) {
        draft.submitting = false;
        await this.ctx.storage.put("draft", draft);
      }
      return Response.json({ unlocked: true });
    }
    if (url.pathname === "/draft/submit" && request.method === "POST") {
      const draft = await this.ctx.storage.get<Draft>("draft");
      if (!draft) return Response.json({ error: "The draft is empty." }, { status: 400 });
      if (draft.lines.length === 0) return Response.json({ error: "The draft is empty." }, { status: 400 });
      draft.submitting = true;
      await this.ctx.storage.put("draft", draft);
      return Response.json({ submitted: true, draft });
    }
    return new Response("Not found", { status: 404 });
  }

  async alarm(): Promise<void> {
    const draft = await this.ctx.storage.get<Draft>("draft");
    if (draft && Date.now() - draft.updatedAt >= DRAFT_TTL_MS) await this.ctx.storage.delete("draft");
    else if (draft) await this.ctx.storage.setAlarm(draft.updatedAt + DRAFT_TTL_MS);
  }

  private async consumeRateLimit(): Promise<RateResult> {
    return this.ctx.storage.transaction(async (transaction) => {
      const now = Date.now();
      const existing = await transaction.get<number[]>("writeCalls") ?? [];
      const recent = existing.filter((timestamp) => now - timestamp < RATE_WINDOW_MS);
      if (recent.length >= RATE_LIMIT) {
        return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((recent[0] + RATE_WINDOW_MS - now) / 1000)) };
      }
      recent.push(now);
      await transaction.put("writeCalls", recent);
      return { allowed: true, retryAfterSeconds: 0 };
    });
  }
}
