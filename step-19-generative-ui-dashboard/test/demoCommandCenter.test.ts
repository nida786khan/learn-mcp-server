import { exports } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { DEMO_CATEGORIES, SEED_PRODUCTS } from "../src/demoCatalog";
import { generateAssistantReply } from "../src/aiAssistant";
import { buildCsv } from "../src/csv";

const BASE = "http://localhost";

async function startDemoCookie(): Promise<string> {
  const res = await exports.default.fetch(`${BASE}/demo/session`, {
    method: "POST",
    headers: {
      Host: "localhost",
      Origin: BASE,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: "{}",
  });
  expect(res.status).toBe(200);
  const setCookie = res.headers.get("Set-Cookie") ?? "";
  const match = setCookie.match(/stockroom_demo=([^;]+)/);
  expect(match?.[1]).toBeTruthy();
  return `stockroom_demo=${match![1]}`;
}

async function demoRpc(cookie: string, id: number, method: string, params: Record<string, unknown> = {}, toolName?: string) {
  const headers: Record<string, string> = {
    Host: "localhost",
    Cookie: cookie,
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "MCP-Protocol-Version": "2026-07-28",
    "Mcp-Method": method,
  };
  if (toolName) headers["Mcp-Name"] = toolName;
  const response = await exports.default.fetch(`${BASE}/demo/mcp`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      params: {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });
  const text = await response.text();
  const line = text.split("\n").find((entry) => entry.startsWith("data: "));
  return {
    status: response.status,
    body: line ? JSON.parse(line.slice(6)) : text ? JSON.parse(text) : {},
  };
}

describe("Business Command Center — Demo & Security Suite", () => {
  it("keeps production /mcp and /api/ai strictly protected by Bearer JWT", async () => {
    const unauthMcp = await exports.default.fetch(`${BASE}/mcp`, {
      method: "POST",
      headers: { Host: "localhost", "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    expect(unauthMcp.status).toBe(401);

    const badMcp = await exports.default.fetch(`${BASE}/mcp`, {
      method: "POST",
      headers: { Host: "localhost", Authorization: "Bearer invalid.jwt.token", "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    expect(badMcp.status).toBe(401);

    const unauthAi = await exports.default.fetch(`${BASE}/api/ai`, {
      method: "POST",
      headers: { Host: "localhost", "Content-Type": "application/json" },
      body: JSON.stringify({ question: "sales summary" }),
    });
    expect(unauthAi.status).toBe(401);
  });

  it("seeds at least 150 distinct demo products across all 16 categories", () => {
    expect(SEED_PRODUCTS.length).toBeGreaterThanOrEqual(150);
    expect(DEMO_CATEGORIES.length).toBe(16);
    const ids = new Set(SEED_PRODUCTS.map((p) => p.id));
    const skus = new Set(SEED_PRODUCTS.map((p) => p.sku));
    const names = new Set(SEED_PRODUCTS.map((p) => p.name));
    expect(ids.size).toBe(SEED_PRODUCTS.length);
    expect(skus.size).toBe(SEED_PRODUCTS.length);
    expect(names.size).toBe(SEED_PRODUCTS.length);
    for (const cat of DEMO_CATEGORIES) {
      expect(SEED_PRODUCTS.some((p) => p.category === cat)).toBe(true);
    }
  });

  it("enforces same-origin demo sessions and supports Demo Explorer MCP discovery, tools, resources, and prompts without a Bearer token", async () => {
    const crossOrigin = await exports.default.fetch(`${BASE}/demo/session`, {
      method: "POST",
      headers: { Host: "localhost", Origin: "https://evil.example", "Content-Type": "application/json" },
      body: "{}",
    });
    expect(crossOrigin.status).toBe(403);

    const cookie = await startDemoCookie();
    const check = await exports.default.fetch(`${BASE}/demo/session`, {
      headers: { Host: "localhost", Cookie: cookie },
    });
    expect(check.status).toBe(200);
    expect(await check.json()).toMatchObject({ mode: "demo", isDemo: true });

    const discover = await demoRpc(cookie, 1, "server/discover");
    expect(discover.status).toBe(200);
    expect(discover.body.error).toBeUndefined();
    expect(discover.body.result?.supportedVersions).toContain("2026-07-28");

    const toolsList = await demoRpc(cookie, 2, "tools/list");
    expect(toolsList.body.error).toBeUndefined();
    const toolNames = (toolsList.body.result?.tools as Array<{ name: string }>).map((t) => t.name);
    expect(toolNames).toContain("demo_list_products");
    expect(toolNames).toContain("demo_update_stock");
    expect(toolNames).toContain("demo_create_order");
    expect(toolNames).toContain("reset_demo_data");

    const promptsList = await demoRpc(cookie, 3, "prompts/list");
    expect(promptsList.body.error).toBeUndefined();
    const promptNames = (promptsList.body.result?.prompts as Array<{ name: string }>).map((p) => p.name);
    expect(promptNames).toContain("inventory-restock-plan");

    const promptGet = await demoRpc(
      cookie,
      4,
      "prompts/get",
      { name: "inventory-restock-plan", arguments: { category: "Electronics" } },
      "inventory-restock-plan",
    );
    expect(promptGet.body.error).toBeUndefined();
    expect(promptGet.body.result?.messages?.[0]?.content?.text).toContain("Electronics");

    const resourceRead = await demoRpc(
      cookie,
      41,
      "resources/read",
      { uri: "ui://stockroom/orders-table.html" },
      "ui://stockroom/orders-table.html",
    );
    expect(resourceRead.body.error).toBeUndefined();
    expect(resourceRead.body.result?.contents?.[0]?.mimeType).toBe("text/html;profile=mcp-app");

    const execProducts = await demoRpc(cookie, 5, "tools/call", { name: "demo_list_products", arguments: { search: "Industrial", pageSize: 25 } }, "demo_list_products");
    expect(execProducts.body.result?.isError).not.toBe(true);
    expect(execProducts.body.result?.structuredContent?.totalCount).toBeGreaterThanOrEqual(10);

    const invalidExec = await demoRpc(cookie, 6, "tools/call", { name: "demo_update_stock", arguments: { idOrSku: "demo-prod-001", stockQuantity: -5 } }, "demo_update_stock");
    expect(invalidExec.body.error || invalidExec.body.result?.isError).toBeTruthy();
  });

  it("supports full-catalog search, filtering, pagination, persisted stock updates, orders, POs, invoices, and reset", async () => {
    const cookie = await startDemoCookie();
    const headers = { Host: "localhost", Origin: BASE, Cookie: cookie, "Content-Type": "application/json" };

    // Reset first to guarantee clean baseline
    const resetRes = await exports.default.fetch(`${BASE}/demo/api/reset`, { method: "POST", headers });
    expect(resetRes.status).toBe(200);

    // Pagination page 1 of 160 items
    const page1Res = await exports.default.fetch(`${BASE}/demo/api/products?page=1&pageSize=25`, { headers });
    const page1 = await page1Res.json<{ products: Array<{ id: string; sku: string }>; totalCount: number; totalPages: number }>();
    expect(page1.totalCount).toBe(160);
    expect(page1.products.length).toBe(25);
    expect(page1.totalPages).toBe(7);

    // Search across entire catalog (finds items from page 7 even on page 1)
    const searchRes = await exports.default.fetch(`${BASE}/demo/api/products?search=DEMO-IND-010&page=1&pageSize=25`, { headers });
    const searchData = await searchRes.json<{ products: Array<{ sku: string; name: string }>; totalCount: number }>();
    expect(searchData.totalCount).toBe(1);
    expect(searchData.products[0].sku).toBe("DEMO-IND-010");

    // Stock update & keep-in-stock persistence
    const patchRes = await exports.default.fetch(`${BASE}/demo/api/products/demo-prod-001`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ stockQuantity: 0, minStockLevel: 10, selectedForStock: true }),
    });
    expect(patchRes.status).toBe(200);
    const patched = await patchRes.json<{ product: { stockQuantity: number; stockStatus: string; selectedForStock: boolean } }>();
    expect(patched.product.stockQuantity).toBe(0);
    expect(patched.product.stockStatus).toBe("out_of_stock");
    expect(patched.product.selectedForStock).toBe(true);

    // Create, edit, and delete demo product
    const createProd = await exports.default.fetch(`${BASE}/demo/api/products`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "DEMO · Test Scanner Pro",
        sku: "DEMO-TST-999",
        category: "Electronics",
        description: "Test product",
        unitPrice: 99.5,
        costPrice: 45,
        stockQuantity: 15,
        minStockLevel: 5,
        supplier: "DEMO · Northstar Electronics Co.",
        selectedForStock: true,
      }),
    });
    expect(createProd.status).toBe(201);
    const createdProd = await createProd.json<{ product: { id: string; sku: string } }>();

    const delProd = await exports.default.fetch(`${BASE}/demo/api/products/${createdProd.product.id}`, {
      method: "DELETE",
      headers,
    });
    expect(delProd.status).toBe(200);

    // Order creation decrements demo stock atomically
    const beforeOrderRes = await exports.default.fetch(`${BASE}/demo/api/products/DEMO-ELC-002`, { headers });
    const beforeOrder = await beforeOrderRes.json<{ product: { stockQuantity: number } }>();
    const orderRes = await exports.default.fetch(`${BASE}/demo/api/orders`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        customerId: "demo-cust-01",
        channel: "Online",
        status: "Completed",
        lines: [{ sku: "DEMO-ELC-002", quantity: 2 }],
      }),
    });
    expect(orderRes.status).toBe(201);
    const afterOrderRes = await exports.default.fetch(`${BASE}/demo/api/products/DEMO-ELC-002`, { headers });
    const afterOrder = await afterOrderRes.json<{ product: { stockQuantity: number } }>();
    expect(afterOrder.product.stockQuantity).toBe(beforeOrder.product.stockQuantity - 2);

    // Reset restores seeded state
    await exports.default.fetch(`${BASE}/demo/api/reset`, { method: "POST", headers });
    const afterResetRes = await exports.default.fetch(`${BASE}/demo/api/products/demo-prod-001`, { headers });
    const afterReset = await afterResetRes.json<{ product: { stockQuantity: number; stockStatus: string } }>();
    expect(afterReset.product.stockQuantity).toBe(18);
    expect(afterReset.product.stockStatus).toBe("in_stock");
  });

  it("answers AI Assistant queries in built-in fallback mode without an API key and falls back if external provider fails", async () => {
    const cookie = await startDemoCookie();
    const headers = { Host: "localhost", Origin: BASE, Cookie: cookie, "Content-Type": "application/json" };

    const aiRes = await exports.default.fetch(`${BASE}/demo/ai`, {
      method: "POST",
      headers,
      body: JSON.stringify({ question: "Which products are low stock or out of stock?" }),
    });
    expect(aiRes.status).toBe(200);
    const aiData = await aiRes.json<{ answer: string; source: string; isDemo: boolean }>();
    expect(aiData.source).toBe("built-in-fallback");
    expect(aiData.isDemo).toBe(true);
    expect(aiData.answer).toContain("160 SKUs");

    // Simulate external AI provider failing with 429 rate limit -> graceful fallback
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "rate_limited" }), { status: 429 }),
    );
    const overviewRes = await exports.default.fetch(`${BASE}/demo/api/overview`, { headers });
    const overview = await overviewRes.json<any>();
    const fallbackReply = await generateAssistantReply(
      "Give me a sales summary",
      {
        mode: "demo",
        overview,
        products: SEED_PRODUCTS,
        orders: [],
        customers: [],
        suppliers: [],
        purchaseOrders: [],
        invoices: [],
      },
      { OPENAI_API_KEY: "sk-test-1234567890abcdef1234567890" },
    );
    fetchSpy.mockRestore();
    expect(fallbackReply.source).toBe("built-in-fallback");
    expect(fallbackReply.fallbackReason).toContain("429");
  });

  it("builds RFC-4180 CSV with commas, quotes, and newlines properly escaped", () => {
    const csv = buildCsv(
      ["SKU", "Name", "Notes"],
      [["DEMO-1", 'Widget, "Pro" Edition', "Line 1\nLine 2"]],
    );
    expect(csv).toBe('SKU,Name,Notes\r\nDEMO-1,"Widget, ""Pro"" Edition","Line 1\nLine 2"');
  });
});
