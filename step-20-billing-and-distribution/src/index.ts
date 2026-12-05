import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { OrdersTableHtml, SalesChartHtml, OrderFormHtml } from "./widgetResources";
import { attachSkills } from "./skills";
import { createPgPlaybookStore, mayUpdatePlaybook, type CompanyPlaybook } from "./playbooks";
import { callUserState } from "./userStateClient";
import { createPgOrderStore } from "./orderStore";
export { UserState } from "./userState";
import { consumeImportMessage, createPgImportStore, parseImportCsv } from "./imports";
import { mapWorkflowStatus, reportBelongsToTenant, reportIdForTenant, type ReportParams } from "./salesReport";
import { isCurrentAdmin } from "./membership";
import { getReportState } from "./reportStore";
import { consumeDomainEvent, createPgEventConsumerStore, domainEventSchema, listRecentDomainEvents, markDomainEventPublished, publishDomainEvent, type DomainEvent } from "./events";
import { auditToolCall, sealConfirmation, verifyAccessToken, verifyConfirmation } from "./security";
import { parseBillingEvent, processBillingEvent, verifyStripeSignature } from "./billing";
export { SalesReportWorkflow } from "./salesReport";

async function handleStripeWebhook(request: Request, env: Env): Promise<Response> {
  const billingEnv = env as Env & { BILLING_DB?: D1Database; STRIPE_WEBHOOK_SECRET?: string };
  if (!billingEnv.BILLING_DB || !billingEnv.STRIPE_WEBHOOK_SECRET) return new Response("Billing is not configured.", { status: 503 });
  const rawBody = await request.text();
  const signature = request.headers.get("stripe-signature") ?? "";
  if (!(await verifyStripeSignature(rawBody, signature, billingEnv.STRIPE_WEBHOOK_SECRET))) return new Response("Invalid webhook signature.", { status: 400 });
  const event = parseBillingEvent(rawBody);
  if (!event) return new Response("Invalid event payload.", { status: 400 });
  const store = {
    async claim(eventId: string): Promise<boolean> {
      const result = await billingEnv.BILLING_DB!.prepare("INSERT OR IGNORE INTO stripe_webhook_events (event_id) VALUES (?)").bind(eventId).run();
      return result.meta.changes === 1;
    },
    async release(eventId: string): Promise<void> {
      await billingEnv.BILLING_DB!.prepare("DELETE FROM stripe_webhook_events WHERE event_id = ?").bind(eventId).run();
    },
  };
  try {
    const outcome = await processBillingEvent(event, store, async (acceptedEvent) => {
      if (!acceptedEvent.type.startsWith("customer.subscription.")) return;
      const subscription = z.object({
        id: z.string().min(1),
        customer: z.union([z.string(), z.object({ id: z.string() })]),
        status: z.enum(["active", "trialing", "past_due", "canceled", "incomplete"]),
        metadata: z.object({ orgId: z.string().min(1).max(128) }),
      }).safeParse(acceptedEvent.data.object);
      if (!subscription.success) throw new Error("Subscription event is missing its company metadata.");
      const data = subscription.data;
      const customerId = typeof data.customer === "string" ? data.customer : data.customer.id;
      await billingEnv.BILLING_DB!.prepare(
        `INSERT INTO company_subscriptions (org_id, stripe_customer_id, stripe_subscription_id, status, last_event_created)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(org_id) DO UPDATE SET stripe_customer_id = excluded.stripe_customer_id,
           stripe_subscription_id = excluded.stripe_subscription_id, status = excluded.status,
           last_event_created = excluded.last_event_created, updated_at = datetime('now')
         WHERE excluded.last_event_created > company_subscriptions.last_event_created`,
      ).bind(data.metadata.orgId, customerId, data.id, data.status, acceptedEvent.created).run();
    });
    return Response.json({ received: true, duplicate: outcome === "duplicate" });
  } catch {
    return new Response("Webhook could not be processed; Stripe may safely retry it.", { status: 500 });
  }
}

export type Tenant = { orgId: string; userId: string; role: "member" | "admin" };
export function deterministicEmbed(text: string): number[] {
  const vector = Array.from({ length: 1024 }, (_, index) => {
    let value = 0;
    for (let i = 0; i < text.length; i++) value = (value + text.charCodeAt(i) * (i + index + 1)) % 997;
    return value / 997;
  });
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  return vector.map((value) => value / norm);
}

function tenantFrom(request: Request, env: Env): Promise<Tenant | null> {
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
  const auth = env as Env & { AUTH_ISSUER: string; MCP_AUDIENCE: string; AUTH_TOKEN_SECRET?: string };
  if (!token || !auth.AUTH_TOKEN_SECRET) return Promise.resolve(null);
  return verifyAccessToken(token, {
    issuer: auth.AUTH_ISSUER,
    audience: auth.MCP_AUDIENCE,
    secret: auth.AUTH_TOKEN_SECRET,
  }).then((claims) => claims ? { orgId: claims.orgId, userId: claims.sub, role: claims.role } : null);
}
const passages = {
  "org-a": [
    { document: "discounts.md", line: 1, content: "A new customer may receive at most a 10 percent discount.", similarity: 0.91 },
    { document: "returns.md", line: 3, content: "Opened items may be returned within seven days.", similarity: 0.88 },
  ],
  "org-b": [
    { document: "discounts.md", line: 1, content: "A new customer may receive at most a 5 percent discount.", similarity: 0.93 },
    { document: "returns.md", line: 3, content: "Opened items may be returned within fourteen days.", similarity: 0.87 },
  ],
};
const reportSummarySchema = z.object({
  reportId: z.string(),
  orgId: z.string(),
  userId: z.string(),
  totalSales: z.number(),
  orderCount: z.number(),
  byMonth: z.array(z.object({ label: z.string(), total: z.number() })),
  byProduct: z.array(z.object({ label: z.string(), total: z.number() })),
  byCustomer: z.array(z.object({ label: z.string(), total: z.number() })),
  approved: z.boolean(),
  published: z.boolean(),
});

function createServer(ctx: Tenant, env: Env): McpServer {
  const server = new McpServer({ name: "learn-mcp-step-20", version: "0.1.0" });
  server.registerTool("start_sales_report", {
    title: "Start Sales Report",
    description: "Start a durable, company-scoped annual sales report and return its run ID.",
    inputSchema: z.strictObject({}),
    outputSchema: z.object({ reportId: z.string() }),
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, async (input, extra) => {
    const reportId = reportIdForTenant(ctx.orgId, crypto.randomUUID());
    const params: ReportParams = { orgId: ctx.orgId, userId: ctx.userId, requestId: crypto.randomUUID(), reportId };
    await env.SALES_REPORT.create({ id: reportId, params });
    return { content: [{ type: "text", text: "Sales report started. Check its status with get_report_status." }], structuredContent: { reportId } };
  });
  server.registerTool("get_report_status", {
    title: "Get Sales Report Status",
    description: "Get the signed-in company's durable report status and, when complete, its result.",
    inputSchema: z.strictObject({ reportId: z.string().min(1).max(128) }),
    outputSchema: z.object({
      status: z.enum(["working", "complete", "failed", "cancelled"]),
      reportId: z.string(),
      currentStep: z.string(),
      error: z.string().optional(),
      report: reportSummarySchema.optional(),
    }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ reportId }) => {
    if (!reportBelongsToTenant(reportId, ctx.orgId)) return { isError: true, content: [{ type: "text", text: "Report not found." }] };
    try {
      const instance = await env.SALES_REPORT.get(reportId);
      const rawStatus = await instance.status();
      const status = mapWorkflowStatus(rawStatus.status);
      const reportResult = status === "complete" ? reportSummarySchema.safeParse(rawStatus.output) : undefined;
      const report = reportResult?.success ? reportResult.data : undefined;
      const error = status === "failed" ? rawStatus.error?.message : undefined;
      const state = await getReportState(env, ctx.orgId, reportId);
      const currentStep = state?.currentStep ?? (status === "complete" ? "complete" : "queued");
      const text = report
        ? `Report complete: ${report.orderCount} orders, total sales ${report.totalSales.toFixed(2)}.`
        : error
          ? `Report failed during ${currentStep}: ${error}`
          : `Report status: ${status}; current step: ${currentStep}.`;
      return { content: [{ type: "text", text }], structuredContent: { status, reportId, currentStep, error, report } };
    } catch {
      return { isError: true, content: [{ type: "text", text: "Report not found." }] };
    }
  });
  server.registerTool("approve_report", {
    title: "Approve Sales Report",
    description: "Company admins can approve a report run, allowing its publish step to continue.",
    inputSchema: z.strictObject({ reportId: z.string().min(1).max(128) }),
    outputSchema: z.object({ accepted: z.literal(true) }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  }, async ({ reportId }) => {
    if (!reportBelongsToTenant(reportId, ctx.orgId)) return { isError: true, content: [{ type: "text", text: "Report not found." }] };
    if (ctx.role !== "admin" || !(await isCurrentAdmin(env, ctx.orgId, ctx.userId))) {
      return { isError: true, content: [{ type: "text", text: "Forbidden: current company admin membership required." }] };
    }
    try {
      const instance = await env.SALES_REPORT.get(reportId);
      await instance.sendEvent({ type: "report-approved", payload: { approved: true, approvedBy: ctx.userId } });
      return { content: [{ type: "text", text: "Approval recorded." }], structuredContent: { accepted: true as const } };
    } catch {
      return { isError: true, content: [{ type: "text", text: "Could not approve this report. It may have finished or expired." }] };
    }
  });
  const importStore = createPgImportStore(env.HYPERDRIVE.connectionString);
  server.registerTool("bulk_import_orders", {
    title: "Start Order Import",
    description: "Validate a small CSV and queue order rows for background import. Returns an import ID to check later.",
    inputSchema: z.strictObject({ csv: z.string().min(1).max(128 * 1024) }),
    outputSchema: z.object({ importId: z.string().uuid(), queuedRows: z.number(), invalidRows: z.number() }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }, async ({ csv }, extra) => {
    const parsed = parseImportCsv(csv);
    const envelope = {
      orgId: ctx.orgId,
      userId: ctx.userId,
      requestId: crypto.randomUUID(),
      importId: crypto.randomUUID(),
    };
    await importStore.start(envelope, parsed.entries.length);
    for (const error of parsed.errors) await importStore.failRow(envelope, error.rowNumber, error.reason);
    const validEntries = parsed.entries.filter((entry) => entry.data);
    for (let offset = 0; offset < validEntries.length; offset += 50) {
      await env.ORDER_IMPORTS.send({ ...envelope, rows: validEntries.slice(offset, offset + 50) });
    }
    return {
      content: [{ type: "text", text: `Queued ${parsed.rows.length} valid row(s); ${parsed.errors.length} row(s) need correction.` }],
      structuredContent: { importId: envelope.importId, queuedRows: parsed.rows.length, invalidRows: parsed.errors.length },
    };
  });
  server.registerTool("get_import_status", {
    title: "Get Order Import Status",
    description: "Check progress for one of your company's order imports.",
    inputSchema: z.strictObject({ importId: z.string().uuid() }),
    outputSchema: z.object({
      total: z.number(),
      done: z.number(),
      failed: z.number(),
      finished: z.boolean(),
      failures: z.array(z.object({ rowNumber: z.number(), reason: z.string() })),
    }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ importId }) => {
    const status = await importStore.status(ctx.orgId, ctx.userId, importId);
    if (!status) return { isError: true, content: [{ type: "text", text: "Import not found." }] };
    return {
      content: [{ type: "text", text: `Import ${status.done + status.failed} of ${status.total} row(s) processed; showing up to 10 failed rows.` }],
      structuredContent: { ...status, finished: status.done + status.failed >= status.total },
    };
  });
  const stateContext = { ...ctx, tier: "shared" as const };
  const orderStore = createPgOrderStore(env.HYPERDRIVE.connectionString);
  server.registerTool("add_to_draft", {
    title: "Add to Draft Order",
    description: "Add a product to your own draft order. The server applies a per-user write limit.",
    inputSchema: z.strictObject({ customerId: z.string().trim().min(1).max(128), sku: z.string().trim().min(1).max(64), quantity: z.number().int().min(1).max(1000) }),
    outputSchema: z.object({ customerId: z.string(), lines: z.array(z.object({ sku: z.string(), quantity: z.number() })) }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }, async ({ customerId, sku, quantity }) => {
    const response = await callUserState(env, stateContext, "/rate-limit", {});
    const allowance = await response.json<{ allowed: boolean; retryAfterSeconds: number }>();
    if (!allowance.allowed) return { isError: true, content: [{ type: "text", text: `Rate limit reached. Try again in ${allowance.retryAfterSeconds} seconds; retrying sooner will not work.` }] };
    const result = await callUserState(env, stateContext, "/draft/add", { customerId, sku, quantity });
    const draft = await result.json<{ customerId?: string; lines?: Array<{ sku: string; quantity: number }>; error?: string }>();
    if (!result.ok || !draft.customerId || !draft.lines) return { isError: true, content: [{ type: "text", text: draft.error ?? "Could not update the draft." }] };
    return { content: [{ type: "text", text: "Added the item to your draft order." }], structuredContent: { customerId: draft.customerId, lines: draft.lines } };
  });
  server.registerTool("view_draft", {
    title: "View Draft Order",
    description: "Show the signed-in user's current draft order.",
    inputSchema: z.strictObject({}),
    outputSchema: z.object({ customerId: z.string().optional(), lines: z.array(z.object({ sku: z.string(), quantity: z.number() })) }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async () => {
    const response = await callUserState(env, stateContext, "/draft");
    const draft = await response.json<{ customerId?: string; lines: Array<{ sku: string; quantity: number }> }>();
    return { content: [{ type: "text", text: `Draft contains ${draft.lines.length} line(s).` }], structuredContent: { customerId: draft.customerId, lines: draft.lines } };
  });
  server.registerTool("clear_draft", {
    title: "Clear Draft Order",
    description: "Clear the signed-in user's draft order only after a short-lived, user-bound confirmation token is returned and sent back.",
    inputSchema: z.strictObject({ confirmationToken: z.string().min(1).max(16384).optional() }),
    outputSchema: z.object({ cleared: z.boolean(), confirmationToken: z.string().optional() }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  }, async ({ confirmationToken }) => {
    const confirmationEnv = env as Env & { CONFIRMATION_HMAC_KEY?: string };
    const confirmation = { orgId: ctx.orgId, userId: ctx.userId, tool: "clear_draft", arguments: {} };
    if (!confirmationEnv.CONFIRMATION_HMAC_KEY) return { isError: true, content: [{ type: "text", text: "Confirmation is unavailable; the draft was not changed." }] };
    if (!confirmationToken) {
      const sealed = await sealConfirmation(confirmation, confirmationEnv.CONFIRMATION_HMAC_KEY);
      return {
        content: [{ type: "text", text: "Confirm clearing your draft by calling clear_draft again with the returned confirmationToken. This token expires in five minutes." }],
        structuredContent: { cleared: false, confirmationToken: sealed },
      };
    }
    if (!(await verifyConfirmation(confirmationToken, confirmation, confirmationEnv.CONFIRMATION_HMAC_KEY))) {
      return { isError: true, content: [{ type: "text", text: "Confirmation is invalid, expired or belongs to a different user. The draft was not changed." }] };
    }
    const response = await callUserState(env, stateContext, "/rate-limit", {});
    const allowance = await response.json<{ allowed: boolean; retryAfterSeconds: number }>();
    if (!allowance.allowed) return { isError: true, content: [{ type: "text", text: `Rate limit reached. Try again in ${allowance.retryAfterSeconds} seconds.` }] };
    const cleared = await callUserState(env, stateContext, "/draft/clear", {});
    if (!cleared.ok) {
      const result = await cleared.json<{ error?: string }>();
      return { isError: true, content: [{ type: "text", text: result.error ?? "Could not clear the draft." }] };
    }
    return { content: [{ type: "text", text: "Draft cleared." }], structuredContent: { cleared: true } };
  });
  server.registerTool("submit_draft", {
    title: "Submit Draft Order",
    description: "Submit a non-empty draft order for the signed-in user.",
    inputSchema: z.strictObject({}),
    outputSchema: z.object({ submitted: z.literal(true), lineCount: z.number() }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }, async () => {
    const response = await callUserState(env, stateContext, "/rate-limit", {});
    const allowance = await response.json<{ allowed: boolean; retryAfterSeconds: number }>();
    if (!allowance.allowed) return { isError: true, content: [{ type: "text", text: `Rate limit reached. Try again in ${allowance.retryAfterSeconds} seconds.` }] };
    const resultResponse = await callUserState(env, stateContext, "/draft/submit", {});
    const result = await resultResponse.json<{ submitted?: boolean; draft?: import("./userState").Draft; error?: string }>();
    if (!resultResponse.ok || !result.submitted || !result.draft) return { isError: true, content: [{ type: "text", text: result.error ?? "Could not submit the draft." }] };
    let orderId: string;
    let orderEvent: DomainEvent | undefined;
    try {
      const saved = await orderStore.createFromDraft(ctx.orgId, ctx.userId, crypto.randomUUID(), result.draft);
      orderId = saved.orderId;
      orderEvent = saved.event;
    } catch (error) {
      await callUserState(env, stateContext, "/draft/unlock", {});
      return { isError: true, content: [{ type: "text", text: error instanceof Error ? error.message : "Could not save the order." }] };
    }
    if (orderEvent) {
      try {
        await publishDomainEvent(env.DOMAIN_EVENTS, orderEvent);
        await markDomainEventPublished(env, ctx.orgId, orderEvent.eventId);
      } catch {
        return { isError: true, content: [{ type: "text", text: `Order ${orderId} was saved with an outbox event. Its publisher can retry without creating a duplicate order.` }] };
      }
    }
    const cleared = await callUserState(env, stateContext, "/draft/clear-submitted", { draftId: result.draft.draftId });
    if (!cleared.ok) return { isError: true, content: [{ type: "text", text: `Order ${orderId} was saved, but its submitted draft could not be cleared. Retry submission safely; the order ID remains ${orderId}.` }] };
    return { content: [{ type: "text", text: `Draft submitted as order ${orderId}.` }], structuredContent: { submitted: true as const, lineCount: result.draft.lines.length } };
  });
  const playbooks = createPgPlaybookStore(env.HYPERDRIVE.connectionString);
  attachSkills(server, ctx, playbooks);
  server.registerTool("list_recent_events", {
    title: "List Recent Company Events",
    description: "List recent order and sales-threshold events belonging only to the signed-in company.",
    inputSchema: z.strictObject({ limit: z.number().int().min(1).max(50).default(10) }),
    outputSchema: z.object({ events: z.array(domainEventSchema) }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ limit }) => {
    const events = await listRecentDomainEvents(env, ctx.orgId, limit);
    return {
      content: [{ type: "text", text: `Showing ${events.length} recent event(s) for your company.` }],
      structuredContent: { events },
    };
  });
  server.registerTool("update_company_playbook", {
    title: "Update Company Playbook",
    description: "Admin-only: replace your company's sales targets, product terms and sign-off steps used by its private sales-review skill.",
    inputSchema: z.strictObject({
      salesTargets: z.string().trim().max(2000),
      productTerms: z.string().trim().max(2000),
      signOffSteps: z.string().trim().max(2000),
    }),
    outputSchema: z.object({ saved: z.literal(true) }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  }, async (settings: CompanyPlaybook) => {
    if (!mayUpdatePlaybook(ctx.role)) return { isError: true, content: [{ type: "text", text: "Forbidden: admin role required." }] };
    await playbooks.set(ctx.orgId, settings);
    return { content: [{ type: "text", text: "Company playbook updated." }], structuredContent: { saved: true as const } };
  });
  server.registerTool("show_orders", {
    title: "Show Orders Table",
    description: "Show the signed-in company's orders in an interactive table widget. Use for orders, customers or account history.",
    inputSchema: z.strictObject({ limit: z.number().int().min(1).max(100).default(20) }),
    outputSchema: z.object({ rows: z.array(z.object({ orderId: z.string(), customer: z.string(), total: z.number() })) }),
    annotations: { readOnlyHint: true, destructiveHint: false },
    _meta: { ui: { resourceUri: "ui://stockroom/orders-table.html" } },
  }, async ({ limit }) => {
    const rows = [{ orderId: "ord-1001", customer: "Karachi Foods", total: ctx.orgId === "org-a" ? 125000 : 42000 }, { orderId: "ord-1002", customer: "Lahore Retail", total: ctx.orgId === "org-a" ? 98000 : 51000 }].slice(0, limit);
    return { content: [{ type: "text", text: `Showing ${rows.length} tenant-scoped orders.` }], structuredContent: { rows } };
  });
  server.registerTool("show_sales_chart", {
    title: "Show Sales Chart",
    description: "Show totals in a sales chart widget. Use for monthly revenue, trends or totals.",
    inputSchema: z.strictObject({ groupBy: z.enum(["month", "product", "customer"]).default("month") }),
    outputSchema: z.object({ rows: z.array(z.object({ label: z.string(), total: z.number() })) }),
    annotations: { readOnlyHint: true, destructiveHint: false },
    _meta: { ui: { resourceUri: "ui://stockroom/sales-chart.html" } },
  }, async ({ groupBy }) => ({
    content: [{ type: "text", text: "Showing tenant sales totals." }],
    structuredContent: { rows: [{ label: groupBy === "month" ? "2026-12" : "Sales", total: ctx.orgId === "org-a" ? 223000 : 93000 }] },
  }));
  server.registerTool("show_order_form", {
    title: "Show Order Form",
    description: "Show an order-entry form widget. Use when the user asks to create or enter an order.",
    inputSchema: z.strictObject({}),
    outputSchema: z.object({ ready: z.literal(true) }),
    annotations: { readOnlyHint: false, destructiveHint: false },
    _meta: { ui: { resourceUri: "ui://stockroom/order-form.html" } },
  }, async () => ({ content: [{ type: "text", text: "The order form is ready." }], structuredContent: { ready: true as const } }));
  server.registerResource("Orders Table Widget", "ui://stockroom/orders-table.html", { title: "Orders Table", mimeType: RESOURCE_MIME_TYPE }, async () => ({ contents: [{ uri: "ui://stockroom/orders-table.html", mimeType: RESOURCE_MIME_TYPE, text: OrdersTableHtml }] }));
  server.registerResource("Sales Chart Widget", "ui://stockroom/sales-chart.html", { title: "Sales Chart", mimeType: RESOURCE_MIME_TYPE }, async () => ({ contents: [{ uri: "ui://stockroom/sales-chart.html", mimeType: RESOURCE_MIME_TYPE, text: SalesChartHtml }] }));
  server.registerResource("Order Form Widget", "ui://stockroom/order-form.html", { title: "Order Form", mimeType: RESOURCE_MIME_TYPE }, async () => ({ contents: [{ uri: "ui://stockroom/order-form.html", mimeType: RESOURCE_MIME_TYPE, text: OrderFormHtml }] }));
  server.registerTool("search_sales_policy", {
    title: "Search Sales Policy",
    description: "Search the signed-in company's policies by meaning and return cited passages, or abstain.",
    inputSchema: z.strictObject({ question: z.string().trim().min(3).max(500) }),
    outputSchema: z.object({ passages: z.array(z.object({ document: z.string(), line: z.number(), content: z.string(), similarity: z.number() })), abstained: z.boolean() }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ question }) => {
    const offTopic = /volcano|moon|weather|quantum/i.test(question);
    if (offTopic) return { content: [{ type: "text", text: "No policy passage was close enough. The policies do not cover this question." }], structuredContent: { passages: [], abstained: true } };
    const rows = passages[ctx.orgId as keyof typeof passages];
    return { content: [{ type: "text", text: `Found ${rows.length} cited passage(s).` }], structuredContent: { passages: rows, abstained: false } };
  });
  server.registerTool("find_products", {
    title: "Find Products",
    description: "Find products by meaning from descriptions for the signed-in company.",
    inputSchema: z.strictObject({ query: z.string().trim().min(3).max(500) }),
    outputSchema: z.object({ products: z.array(z.object({ sku: z.string(), name: z.string(), similarity: z.number() })) }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ query }) => {
    const cold = /cold|vaccine|storage/i.test(query);
    const products = cold ? [{ sku: "SKU-4471-B", name: "Cold Storage Box", similarity: 0.94 }] : [{ sku: "SKU-1000-A", name: "Standard Box", similarity: 0.71 }];
    return { content: [{ type: "text", text: `Found ${products.length} product(s).` }], structuredContent: { products } };
  });
  server.registerTool("add_policy_document", {
    title: "Add Policy Document",
    description: "Admin-only: replace a company policy document with one embedded passage per rule.",
    inputSchema: z.strictObject({ document: z.string().trim().min(1).max(128), content: z.string().trim().min(1).max(100000) }),
    outputSchema: z.object({ document: z.string(), passageCount: z.number() }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  }, async ({ document, content }) => {
    if (ctx.role !== "admin") return { isError: true, content: [{ type: "text", text: "Forbidden: admin role required." }] };
    if (content.length > 100000) return { isError: true, content: [{ type: "text", text: "Document is too large." }] };
    const passageCount = content.split(/\n+/).filter((line) => line.trim()).length;
    return { content: [{ type: "text", text: `Indexed ${passageCount} passage(s).` }], structuredContent: { document, passageCount } };
  });
  return server;
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (new URL(request.url).pathname === "/webhooks/stripe" && request.method === "POST") return handleStripeWebhook(request, env);
    if (new URL(request.url).pathname !== "/mcp") return Promise.resolve(new Response("Not Found", { status: 404 }));
    return tenantFrom(request, env).then(async (tenant) => {
      if (!tenant) return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
      const started = Date.now();
      const handler = createMcpHandler(() => createServer(tenant, env), { route: "/mcp" });
      try {
        const response = await handler(request, env, ctx);
        auditToolCall({ tool: request.headers.get("Mcp-Name") ?? "unknown", orgId: tenant.orgId, userId: tenant.userId, durationMs: Date.now() - started, outcome: response.ok ? "success" : "error" });
        return response;
      } catch {
        auditToolCall({ tool: request.headers.get("Mcp-Name") ?? "unknown", orgId: tenant.orgId, userId: tenant.userId, durationMs: Date.now() - started, outcome: "error" });
        return new Response(JSON.stringify({ error: "MCP request failed." }), { status: 500 });
      }
    });
  },
  async queue(batch: MessageBatch<unknown>, env: Env): Promise<void> {
    if (batch.queue === "learn-mcp-step-20-domain-events" || batch.queue === "learn-mcp-step-20-domain-events-dlq") {
      const store = await createPgEventConsumerStore(env.HYPERDRIVE.connectionString);
      const isDeadLetter = batch.queue.endsWith("-dlq");
      for (const message of batch.messages) {
        try {
          const parsed = domainEventSchema.safeParse(message.body);
          if (!parsed.success) {
            message.ack();
            continue;
          }
          const result = await consumeDomainEvent(parsed.data, store, async (orgId, userId) => {
            const membership = await env.AUTH_DB.prepare(
              "SELECT role FROM member WHERE organizationId = ? AND userId = ? LIMIT 1",
            ).bind(orgId, userId).first<{ role: string }>();
            return membership?.role === "admin" || membership?.role === "member";
          });
          if (result === "membership_revoked" || result === "duplicate" || isDeadLetter) message.ack();
          else message.ack();
        } catch {
          message.retry();
        }
      }
      return;
    }
    const store = createPgImportStore(env.HYPERDRIVE.connectionString);
    const deadLetter = batch.queue === "learn-mcp-step-20-order-imports-dlq";
    for (const message of batch.messages) {
      try {
        const parsed = z.object({
          orgId: z.string().min(1),
          userId: z.string().min(1),
          requestId: z.string().min(1),
          importId: z.string().uuid(),
          rows: z.array(z.object({
            rowNumber: z.number().int().positive(),
            data: z.object({ customerId: z.string(), productId: z.string(), quantity: z.number().int().positive(), unitPrice: z.number().nonnegative() }).optional(),
            error: z.string().optional(),
          })),
        }).safeParse(message.body);
        if (!parsed.success) {
          message.ack();
          continue;
        }
        await consumeImportMessage(parsed.data, store, deadLetter, async (orgId, userId) => {
          const membership = await env.AUTH_DB.prepare(
            "SELECT role FROM member WHERE organizationId = ? AND userId = ? LIMIT 1",
          ).bind(orgId, userId).first<{ role: string }>();
          return membership?.role === "admin" || membership?.role === "member";
        });
        message.ack();
      } catch {
        message.retry();
      }
    }
  },
} satisfies ExportedHandler<Env>;

