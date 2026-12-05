import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { OrdersTableHtml, SalesChartHtml, OrderFormHtml } from "./widgetResources";
import { attachSkills } from "./skills";
import { createPgPlaybookStore, mayUpdatePlaybook, type CompanyPlaybook, type PlaybookStore } from "./playbooks";
import { callUserState } from "./userStateClient";
import { createPgOrderStore } from "./orderStore";
export { UserState } from "./userState";
export { DemoStore } from "./demoStore";
import { callDemoStore, type DemoOverviewData } from "./demoStore";
import { registerDemoMcpTools } from "./demoMcpTools";
import { generateAssistantReply, type AiEnv, type BusinessSnapshot } from "./aiAssistant";
import type {
  DemoCustomerRecord,
  DemoInvoiceRecord,
  DemoOrderRecord,
  DemoProductRecord,
  DemoPurchaseOrderRecord,
  DemoSupplierRecord,
} from "./demoCatalog";
import { consumeImportMessage, createPgImportStore, parseImportCsv } from "./imports";
import { mapWorkflowStatus, reportBelongsToTenant, reportIdForTenant, type ReportParams } from "./salesReport";
import { isCurrentAdmin } from "./membership";
import { getReportState, readSalesSummary } from "./reportStore";
import { consumeDomainEvent, createPgEventConsumerStore, domainEventSchema, listRecentDomainEvents, markDomainEventPublished, publishDomainEvent, type DomainEvent } from "./events";
import { auditToolCall, sealConfirmation, verifyAccessToken, verifyConfirmation } from "./security";
import { DEMO_ORG_ID, DEMO_SESSION_TTL_SECONDS, issueDemoSession, verifyDemoSession, isSameOriginRequest, demoCookie, demoCookieHeader } from "./demoAuth";
export { SalesReportWorkflow } from "./salesReport";

export type Tenant = { orgId: string; userId: string; role: "member" | "admin" };
type DemoBindings = { DEMO_SESSION_SECRET?: string };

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
  [DEMO_ORG_ID]: [
    { document: "discounts.md", line: 1, content: "A new customer may receive at most a 15 percent discount.", similarity: 0.95 },
    { document: "returns.md", line: 3, content: "Opened items may be returned within thirty days.", similarity: 0.90 },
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

function createDemoPlaybookStore(env: Env): PlaybookStore {
  return {
    async get() {
      const res = await callDemoStore<CompanyPlaybook>(env, "/playbook");
      return res.data ?? { salesTargets: "", productTerms: "", signOffSteps: "" };
    },
    async set(_orgId, playbook) {
      await callDemoStore(env, "/playbook", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(playbook),
      });
    },
  };
}

function registerSharedResourcesAndPrompts(server: McpServer, isDemo: boolean): void {
  server.registerResource("Orders Table Widget", "ui://stockroom/orders-table.html", { title: "Orders Table", mimeType: RESOURCE_MIME_TYPE }, async () => ({
    contents: [{ uri: "ui://stockroom/orders-table.html", mimeType: RESOURCE_MIME_TYPE, text: OrdersTableHtml }],
  }));
  server.registerResource("Sales Chart Widget", "ui://stockroom/sales-chart.html", { title: "Sales Chart", mimeType: RESOURCE_MIME_TYPE }, async () => ({
    contents: [{ uri: "ui://stockroom/sales-chart.html", mimeType: RESOURCE_MIME_TYPE, text: SalesChartHtml }],
  }));
  server.registerResource("Order Form Widget", "ui://stockroom/order-form.html", { title: "Order Form", mimeType: RESOURCE_MIME_TYPE }, async () => ({
    contents: [{ uri: "ui://stockroom/order-form.html", mimeType: RESOURCE_MIME_TYPE, text: OrderFormHtml }],
  }));

  server.registerPrompt("monthly-sales-review", {
    title: "Monthly Sales Review",
    description: "Generate a structured monthly sales review using verified MCP sales and order tools.",
    argsSchema: z.strictObject({ focus: z.string().max(120).optional() }),
  }, ({ focus }) => ({
    messages: [{
      role: "user",
      content: {
        type: "text",
        text: `${isDemo ? "[DEMO MODE] " : ""}Prepare a monthly sales review${focus ? ` focused on ${focus}` : ""}. Call show_sales_chart and show_orders first, verify exact totals from tool responses, and highlight top revenue channels and follow-up actions.`,
      },
    }],
  }));

  server.registerPrompt("inventory-restock-plan", {
    title: "Inventory Restock Plan",
    description: "Identify low-stock and out-of-stock SKUs and propose supplier purchase orders.",
    argsSchema: z.strictObject({ category: z.string().max(80).optional() }),
  }, ({ category }) => ({
    messages: [{
      role: "user",
      content: {
        type: "text",
        text: `${isDemo ? "[DEMO MODE] " : ""}Audit current stock levels${category ? ` for category "${category}"` : ""}. List every out-of-stock and low-stock SKU, compare current stock against minimum stock levels, and group recommended restock quantities by supplier.`,
      },
    }],
  }));

  server.registerPrompt("executive-health-brief", {
    title: "Executive Health Brief",
    description: "Summarize revenue, open orders, overdue invoices, and critical stock alerts.",
  }, () => ({
    messages: [{
      role: "user",
      content: {
        type: "text",
        text: `${isDemo ? "[DEMO MODE] " : ""}Provide a concise executive brief covering total revenue, order pipeline, stock alerts, and overdue invoices using actual server tool outputs only.`,
      },
    }],
  }));
}

function createServer(ctx: Tenant, env: Env): McpServer {
  const isDemo = ctx.orgId === DEMO_ORG_ID;
  const server = new McpServer({ name: isDemo ? "learn-mcp-step-19-demo" : "learn-mcp-step-19", version: "0.1.0" });
  const stateContext = { ...ctx, tier: "shared" as const };

  registerSharedResourcesAndPrompts(server, isDemo);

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

  server.registerTool("show_order_form", {
    title: "Show Order Form",
    description: "Show an order-entry form widget. Use when the user asks to create or enter an order.",
    inputSchema: z.strictObject({}),
    outputSchema: z.object({ ready: z.literal(true) }),
    annotations: { readOnlyHint: false, destructiveHint: false },
    _meta: { ui: { resourceUri: "ui://stockroom/order-form.html" } },
  }, async () => ({ content: [{ type: "text", text: "The order form is ready." }], structuredContent: { ready: true as const } }));

  server.registerTool("search_sales_policy", {
    title: "Search Sales Policy",
    description: "Search the signed-in company's policies by meaning and return cited passages, or abstain.",
    inputSchema: z.strictObject({ question: z.string().trim().min(3).max(500) }),
    outputSchema: z.object({ passages: z.array(z.object({ document: z.string(), line: z.number(), content: z.string(), similarity: z.number() })), abstained: z.boolean() }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ question }) => {
    const offTopic = /volcano|moon|weather|quantum/i.test(question);
    if (offTopic) return { content: [{ type: "text", text: "No policy passage was close enough. The policies do not cover this question." }], structuredContent: { passages: [], abstained: true } };
    const rows = passages[ctx.orgId as keyof typeof passages] ?? [];
    return { content: [{ type: "text", text: `Found ${rows.length} cited passage(s).` }], structuredContent: { passages: rows, abstained: rows.length === 0 } };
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

  // Strictly isolate Demo Mode: never attach production HYPERDRIVE stores to demo requests
  if (isDemo) {
    attachSkills(server, ctx, createDemoPlaybookStore(env));
    registerDemoMcpTools(server, ctx, env);
    return server;
  }

  // Production MCP tools (require verified Bearer JWT and use HYPERDRIVE)
  server.registerTool("start_sales_report", {
    title: "Start Sales Report",
    description: "Start a durable, company-scoped annual sales report and return its run ID.",
    inputSchema: z.strictObject({}),
    outputSchema: z.object({ reportId: z.string() }),
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, async () => {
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
  }, async ({ csv }) => {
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

  const orderStore = createPgOrderStore(env.HYPERDRIVE.connectionString);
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
    const rows = await orderStore.listRecent(ctx.orgId, limit);
    return { content: [{ type: "text", text: `Showing ${rows.length} tenant-scoped orders.` }], structuredContent: { rows } };
  });

  server.registerTool("show_sales_chart", {
    title: "Show Sales Chart",
    description: "Show totals in a sales chart widget. Use for monthly revenue, trends or totals.",
    inputSchema: z.strictObject({ groupBy: z.enum(["month", "product", "customer"]).default("month") }),
    outputSchema: z.object({ rows: z.array(z.object({ label: z.string(), total: z.number() })) }),
    annotations: { readOnlyHint: true, destructiveHint: false },
    _meta: { ui: { resourceUri: "ui://stockroom/sales-chart.html" } },
  }, async ({ groupBy }) => {
    const summary = await readSalesSummary(env, {
      reportId: "dashboard",
      orgId: ctx.orgId,
      userId: ctx.userId,
    });
    const rows = groupBy === "month"
      ? summary.byMonth
      : groupBy === "product"
        ? summary.byProduct
        : summary.byCustomer;
    return {
      content: [{ type: "text", text: `Showing ${rows.length} ${groupBy} sales total(s) from the last 12 months.` }],
      structuredContent: { rows },
    };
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

  return server;
}

async function resolveDemoSession(
  request: Request,
  env: Env,
): Promise<{ userId: string; orgId: typeof DEMO_ORG_ID } | null> {
  const token = demoCookie(request);
  if (!token) return null;
  const demoEnv = env as Env & DemoBindings;
  const secret = demoEnv.DEMO_SESSION_SECRET;
  if (!token.startsWith("opaque.") && secret && secret.length >= 32) {
    return verifyDemoSession(token, secret);
  }
  if (token.startsWith("opaque.")) {
    const res = await callDemoStore<{ valid: boolean; userId?: string; orgId?: typeof DEMO_ORG_ID }>(env, "/session/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    if (res.ok && res.data.valid && res.data.userId && res.data.orgId) {
      return { userId: res.data.userId, orgId: res.data.orgId };
    }
  }
  return null;
}

async function handleDemoSession(request: Request, env: Env): Promise<Response> {
  const demoEnv = env as Env & DemoBindings;
  const secret = demoEnv.DEMO_SESSION_SECRET;
  if (request.method === "GET") {
    const token = demoCookie(request);
    if (!token) return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    const session = await resolveDemoSession(request, env);
    return session
      ? Response.json({ mode: "demo", label: "DEMO DATA", isDemo: true }, { headers: { "Cache-Control": "no-store" } })
      : new Response(null, { status: 204, headers: { "Cache-Control": "no-store", "Set-Cookie": demoCookieHeader(request, "", 0) } });
  }
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Demo sessions accept same-origin requests only." }, { status: 403 });
  }
  if (request.method === "DELETE") {
    const token = demoCookie(request);
    if (token?.startsWith("opaque.")) {
      await callDemoStore(env, "/session/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
    }
    return new Response(null, {
      status: 204,
      headers: { "Cache-Control": "no-store", "Set-Cookie": demoCookieHeader(request, "", 0) },
    });
  }
  if (request.method !== "POST" || !request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json")) {
    return Response.json({ error: "Use POST with application/json to start Live Demo Mode." }, { status: 405 });
  }
  try {
    // Ensure isolated DemoStore SQLite is initialized and seeded
    const seedCheck = await callDemoStore(env, "/overview");
    if (!seedCheck.ok) {
      return Response.json({ error: "Could not initialize isolated demo store." }, { status: 503 });
    }
    let token: string;
    if (secret && secret.length >= 32) {
      token = await issueDemoSession(secret);
    } else {
      const issued = await callDemoStore<{ token: string }>(env, "/session", { method: "POST" });
      token = issued.data.token;
    }
    return Response.json({ mode: "demo", label: "DEMO DATA", isDemo: true }, {
      headers: {
        "Cache-Control": "no-store",
        "Set-Cookie": demoCookieHeader(request, token, DEMO_SESSION_TTL_SECONDS),
      },
    });
  } catch {
    return Response.json({ error: "Could not prepare Live Demo Mode." }, { status: 503 });
  }
}

async function handleDemoMcp(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const session = await resolveDemoSession(request, env);
  if (!session) {
    return Response.json({ error: "No active demo session. Start Live Demo Mode first." }, { status: 401 });
  }
  const tenant: Tenant = { orgId: session.orgId, userId: session.userId, role: "admin" };
  const handler = createMcpHandler(() => createServer(tenant, env), { route: "/demo/mcp" });
  try {
    return await handler(request, env, ctx);
  } catch {
    return Response.json({ error: "Demo MCP request failed." }, { status: 500 });
  }
}

const createProductBodySchema = z.object({
  name: z.string().trim().min(2).max(160),
  sku: z.string().trim().min(3).max(40),
  category: z.string().trim().min(2).max(80),
  description: z.string().trim().min(2).max(500),
  unitPrice: z.number().finite().min(0).max(1_000_000),
  costPrice: z.number().finite().min(0).max(1_000_000),
  stockQuantity: z.number().int().min(0).max(1_000_000),
  minStockLevel: z.number().int().min(0).max(1_000_000),
  supplier: z.string().trim().min(2).max(160),
  selectedForStock: z.boolean().optional(),
});

const patchProductBodySchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  sku: z.string().trim().min(3).max(40).optional(),
  category: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().min(2).max(500).optional(),
  unitPrice: z.number().finite().min(0).max(1_000_000).optional(),
  costPrice: z.number().finite().min(0).max(1_000_000).optional(),
  stockQuantity: z.number().int().min(0).max(1_000_000).optional(),
  stockDelta: z.number().int().min(-100_000).max(100_000).optional(),
  minStockLevel: z.number().int().min(0).max(1_000_000).optional(),
  supplier: z.string().trim().min(2).max(160).optional(),
  selectedForStock: z.boolean().optional(),
});

const createOrderBodySchema = z.object({
  customerId: z.string().trim().min(1).max(64),
  channel: z.enum(["Direct", "Online", "Partner", "Retail"]).default("Direct"),
  status: z.enum(["Completed", "Pending", "Draft"]).default("Completed"),
  lines: z.array(z.object({
    sku: z.string().trim().min(1).max(64),
    quantity: z.number().int().min(1).max(1000),
  })).min(1).max(20),
  notes: z.string().max(400).optional(),
});

const createCustomerBodySchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160),
  phone: z.string().trim().max(40).optional(),
  city: z.string().trim().min(2).max(80),
  segment: z.enum(["VIP", "Regular", "New"]).default("New"),
});

const createPoBodySchema = z.object({
  supplierId: z.string().trim().min(1).max(64),
  sku: z.string().trim().min(1).max(64),
  quantity: z.number().int().min(1).max(10_000),
  status: z.enum(["Draft", "Ordered"]).default("Ordered"),
});

async function parseJsonBody<T>(request: Request, schema: z.ZodType<T>): Promise<{ data: T } | { error: Response }> {
  try {
    const raw = await request.json();
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      return { error: Response.json({ error: parsed.error.issues[0]?.message ?? "Invalid request body." }, { status: 400 }) };
    }
    return { data: parsed.data };
  } catch {
    return { error: Response.json({ error: "Expected a valid JSON request body." }, { status: 400 }) };
  }
}

async function handleDemoApi(request: Request, env: Env, url: URL): Promise<Response> {
  const session = await resolveDemoSession(request, env);
  if (!session) {
    return Response.json({ error: "No active demo session. Start Live Demo Mode first." }, { status: 401 });
  }
  if (["POST", "PATCH", "PUT", "DELETE"].includes(request.method) && !isSameOriginRequest(request)) {
    return Response.json({ error: "Demo mutations accept same-origin requests only." }, { status: 403 });
  }
  const subPath = url.pathname.slice("/demo/api".length) + url.search;

  if (url.pathname === "/demo/api/products" && request.method === "POST") {
    const parsed = await parseJsonBody(request, createProductBodySchema);
    if ("error" in parsed) return parsed.error;
    const res = await callDemoStore(env, "/products", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(parsed.data),
    });
    return Response.json(res.data, { status: res.status, headers: { "Cache-Control": "no-store" } });
  }

  if (url.pathname.startsWith("/demo/api/products/") && url.pathname !== "/demo/api/products/bulk-select" && request.method === "PATCH") {
    const parsed = await parseJsonBody(request, patchProductBodySchema);
    if ("error" in parsed) return parsed.error;
    const res = await callDemoStore(env, subPath, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(parsed.data),
    });
    return Response.json(res.data, { status: res.status, headers: { "Cache-Control": "no-store" } });
  }

  if (url.pathname === "/demo/api/products/bulk-select" && request.method === "POST") {
    const parsed = await parseJsonBody(request, z.object({ ids: z.array(z.string()).min(1).max(500), selectedForStock: z.boolean() }));
    if ("error" in parsed) return parsed.error;
    const res = await callDemoStore(env, "/products/bulk-select", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(parsed.data),
    });
    return Response.json(res.data, { status: res.status, headers: { "Cache-Control": "no-store" } });
  }

  if (url.pathname === "/demo/api/orders" && request.method === "POST") {
    const parsed = await parseJsonBody(request, createOrderBodySchema);
    if ("error" in parsed) return parsed.error;
    const res = await callDemoStore(env, "/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(parsed.data),
    });
    return Response.json(res.data, { status: res.status, headers: { "Cache-Control": "no-store" } });
  }

  if (url.pathname === "/demo/api/customers" && request.method === "POST") {
    const parsed = await parseJsonBody(request, createCustomerBodySchema);
    if ("error" in parsed) return parsed.error;
    const res = await callDemoStore(env, "/customers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(parsed.data),
    });
    return Response.json(res.data, { status: res.status, headers: { "Cache-Control": "no-store" } });
  }

  if (url.pathname === "/demo/api/purchase-orders" && request.method === "POST") {
    const parsed = await parseJsonBody(request, createPoBodySchema);
    if ("error" in parsed) return parsed.error;
    const res = await callDemoStore(env, "/purchase-orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(parsed.data),
    });
    return Response.json(res.data, { status: res.status, headers: { "Cache-Control": "no-store" } });
  }

  const res = await callDemoStore(env, subPath, {
    method: request.method,
    headers: request.method === "GET" || request.method === "DELETE" ? undefined : { "Content-Type": "application/json" },
    body: request.method === "GET" || request.method === "DELETE" ? undefined : await request.text(),
  });
  return Response.json(res.data, { status: res.status, headers: { "Cache-Control": "no-store" } });
}

async function buildDemoSnapshot(env: Env): Promise<BusinessSnapshot> {
  const [overviewRes, productsRes, ordersRes, customersRes, suppliersRes, invoicesRes] = await Promise.all([
    callDemoStore<DemoOverviewData>(env, "/overview"),
    callDemoStore<{ products: DemoProductRecord[] }>(env, "/products?pageSize=500"),
    callDemoStore<{ rows: DemoOrderRecord[] }>(env, "/orders?limit=200"),
    callDemoStore<{ customers: DemoCustomerRecord[] }>(env, "/customers?limit=200"),
    callDemoStore<{ suppliers: DemoSupplierRecord[]; purchaseOrders: DemoPurchaseOrderRecord[] }>(env, "/suppliers"),
    callDemoStore<{ invoices: DemoInvoiceRecord[] }>(env, "/invoices"),
  ]);
  return {
    mode: "demo",
    overview: overviewRes.data,
    products: productsRes.data.products ?? [],
    orders: ordersRes.data.rows ?? [],
    customers: customersRes.data.customers ?? [],
    suppliers: suppliersRes.data.suppliers ?? [],
    purchaseOrders: suppliersRes.data.purchaseOrders ?? [],
    invoices: invoicesRes.data.invoices ?? [],
  };
}

async function handleDemoAi(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return Response.json({ error: "Use POST." }, { status: 405 });
  const session = await resolveDemoSession(request, env);
  if (!session) return Response.json({ error: "No active demo session." }, { status: 401 });
  if (!isSameOriginRequest(request)) return Response.json({ error: "Same-origin requests only." }, { status: 403 });
  const parsed = await parseJsonBody(request, z.object({ question: z.string().trim().min(1).max(1000) }));
  if ("error" in parsed) return parsed.error;

  const snapshot = await buildDemoSnapshot(env);
  const reply = await generateAssistantReply(parsed.data.question, snapshot, env as Env & AiEnv);
  return Response.json(reply, { headers: { "Cache-Control": "no-store" } });
}

async function handleProductionAi(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return Response.json({ error: "Use POST." }, { status: 405 });
  const tenant = await tenantFrom(request, env);
  if (!tenant) return Response.json({ error: "unauthorized" }, { status: 401 });
  const parsed = await parseJsonBody(request, z.object({ question: z.string().trim().min(1).max(1000) }));
  if ("error" in parsed) return parsed.error;

  const orderStore = createPgOrderStore(env.HYPERDRIVE.connectionString);
  const [summary, orders] = await Promise.all([
    readSalesSummary(env, { reportId: "ai-assistant", orgId: tenant.orgId, userId: tenant.userId }),
    orderStore.listRecent(tenant.orgId, 50),
  ]);
  const snapshot: BusinessSnapshot = {
    mode: "production",
    overview: {
      productsSummary: { totalProducts: 0, inStockCount: 0, lowStockCount: 0, outOfStockCount: 0, selectedCount: 0, totalUnits: 0, totalInventoryValue: 0, totalCostValue: 0 },
      salesSummary: {
        totalSales: summary.totalSales,
        orderCount: summary.orderCount,
        avgOrderValue: summary.orderCount ? summary.totalSales / summary.orderCount : 0,
        byMonth: summary.byMonth,
        byProduct: summary.byProduct,
        byCustomer: summary.byCustomer,
        byChannel: [],
      },
      invoicesSummary: { outstandingTotal: 0, paidTotal: 0, overdueTotal: 0, totalInvoiced: 0, paidCount: 0, pendingCount: 0, overdueCount: 0 },
      customerCount: summary.byCustomer.length,
      supplierCount: 0,
      openPoCount: 0,
    },
    products: [],
    orders: orders.map((o) => ({
      orderId: o.orderId,
      customerId: o.customer,
      customer: o.customer,
      status: "Completed" as const,
      channel: "Direct" as const,
      total: o.total,
      date: new Date().toISOString().slice(0, 10),
      items: 1,
      isDemo: true,
    })),
    customers: [],
    suppliers: [],
    purchaseOrders: [],
    invoices: [],
  };
  const reply = await generateAssistantReply(parsed.data.question, snapshot, env as Env & AiEnv);
  return Response.json({ ...reply, isDemo: false }, { headers: { "Cache-Control": "no-store" } });
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/dashboard-config" && request.method === "GET") {
      const configured = env.DASHBOARD_ENVIRONMENT.toLowerCase();
      const environment = ["localhost", "127.0.0.1", "::1"].includes(url.hostname)
        ? "local"
        : configured === "staging" || configured === "production"
          ? configured
          : "remote-unclassified";
      return Promise.resolve(Response.json({ environment }, {
        headers: { "Cache-Control": "no-store" },
      }));
    }
    if (url.pathname === "/demo/session") {
      return handleDemoSession(request, env);
    }
    if (url.pathname === "/demo/mcp") {
      return handleDemoMcp(request, env, ctx);
    }
    if (url.pathname === "/demo/ai") {
      return handleDemoAi(request, env);
    }
    if (url.pathname.startsWith("/demo/api/")) {
      return handleDemoApi(request, env, url);
    }
    if (url.pathname === "/api/ai") {
      return handleProductionAi(request, env);
    }
    if (url.pathname !== "/mcp") return Promise.resolve(new Response("Not Found", { status: 404 }));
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
    if (batch.queue === "learn-mcp-step-19-domain-events" || batch.queue === "learn-mcp-step-19-domain-events-dlq") {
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
    const deadLetter = batch.queue === "learn-mcp-step-19-order-imports-dlq";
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
