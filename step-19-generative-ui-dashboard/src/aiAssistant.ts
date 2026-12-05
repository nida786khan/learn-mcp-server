import type {
  DemoCustomerRecord,
  DemoInvoiceRecord,
  DemoOrderRecord,
  DemoProductRecord,
  DemoPurchaseOrderRecord,
  DemoSupplierRecord,
} from "./demoCatalog";
import type { DemoOverviewData } from "./demoStore";

export type AiEnv = {
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_MODEL?: string;
};

export type BusinessSnapshot = {
  mode: "demo" | "production";
  overview: DemoOverviewData;
  products: DemoProductRecord[];
  orders: DemoOrderRecord[];
  customers: DemoCustomerRecord[];
  suppliers: DemoSupplierRecord[];
  purchaseOrders: DemoPurchaseOrderRecord[];
  invoices: DemoInvoiceRecord[];
};

export type AssistantResponse = {
  answer: string;
  source: "built-in-fallback" | "external-ai";
  providerLabel: string;
  fallbackReason?: string;
  referencedTools: string[];
  isDemo: boolean;
};

function isUsableSecret(value: string | undefined): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (trimmed.length < 16) return false;
  if (/^(replace-with|placeholder|sk-placeholder|your-)/i.test(trimmed)) return false;
  return true;
}

function fmtMoney(n: number): string {
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function buildCompactContext(snapshot: BusinessSnapshot): string {
  const { overview, products, orders, invoices, customers, purchaseOrders } = snapshot;
  const lowOrOut = products.filter((p) => p.stockStatus !== "in_stock").slice(0, 15);
  const overdueInvoices = invoices.filter((i) => i.status === "Overdue");
  return JSON.stringify({
    mode: snapshot.mode,
    productsSummary: overview.productsSummary,
    salesSummary: overview.salesSummary,
    invoicesSummary: overview.invoicesSummary,
    customerCount: customers.length,
    supplierCount: overview.supplierCount,
    openPurchaseOrders: purchaseOrders.filter((p) => p.status !== "Received").length,
    sampleLowOrOutProducts: lowOrOut.map((p) => ({
      sku: p.sku,
      name: p.name,
      category: p.category,
      stock: p.stockQuantity,
      min: p.minStockLevel,
      status: p.stockStatus,
    })),
    recentOrders: orders.slice(0, 8).map((o) => ({
      orderId: o.orderId,
      customer: o.customer,
      status: o.status,
      channel: o.channel,
      total: o.total,
      date: o.date,
    })),
    overdueInvoices: overdueInvoices.map((i) => ({
      invoiceNumber: i.invoiceNumber,
      customer: i.customer,
      amount: i.amount,
      dueDate: i.dueDate,
    })),
  });
}

async function callExternalAi(
  question: string,
  snapshot: BusinessSnapshot,
  env: AiEnv,
): Promise<{ answer: string; providerLabel: string } | { errorReason: string }> {
  const contextJson = buildCompactContext(snapshot);
  const systemPrompt =
    "You are Stockroom's Business Command Center Assistant. Answer concisely using ONLY the provided business metrics and records. Do not invent numbers. If data is missing, say so.";
  const userPrompt = `Question: ${question}\n\nVerified Business Snapshot (${snapshot.mode} mode):\n${contextJson}`;

  if (isUsableSecret(env.OPENAI_API_KEY)) {
    const model = env.OPENAI_MODEL?.trim() || "gpt-4o-mini";
    try {
      const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env.OPENAI_API_KEY.trim()}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          max_tokens: 500,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
        }),
        signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok) {
        return { errorReason: `External OpenAI provider returned HTTP ${response.status}` };
      }
      const data = await response.json<{
        choices?: Array<{ message?: { content?: string } }>;
      }>();
      const text = data.choices?.[0]?.message?.content?.trim();
      if (!text) return { errorReason: "External OpenAI provider returned an empty response" };
      return { answer: text, providerLabel: `Server AI Provider · OpenAI (${model})` };
    } catch {
      return { errorReason: "External OpenAI provider request failed or timed out" };
    }
  }

  if (isUsableSecret(env.ANTHROPIC_API_KEY)) {
    const model = env.ANTHROPIC_MODEL?.trim() || "claude-haiku-4-5-20251001";
    try {
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": env.ANTHROPIC_API_KEY.trim(),
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          max_tokens: 500,
          system: systemPrompt,
          messages: [{ role: "user", content: userPrompt }],
        }),
        signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok) {
        return { errorReason: `External Anthropic provider returned HTTP ${response.status}` };
      }
      const data = await response.json<{
        content?: Array<{ type?: string; text?: string }>;
      }>();
      const text = data.content?.filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n").trim();
      if (!text) return { errorReason: "External Anthropic provider returned an empty response" };
      return { answer: text, providerLabel: `Server AI Provider · Anthropic (${model})` };
    } catch {
      return { errorReason: "External Anthropic provider request failed or timed out" };
    }
  }

  return { errorReason: "No external AI provider configured" };
}

export function runRuleBasedAssistant(question: string, snapshot: BusinessSnapshot): Omit<AssistantResponse, "fallbackReason"> {
  const q = question.trim().toLowerCase();
  const { overview, products, orders, customers, suppliers, purchaseOrders, invoices } = snapshot;
  const { productsSummary, salesSummary, invoicesSummary } = overview;
  const tag = snapshot.mode === "demo" ? "[DEMO DATA] " : "";

  // 1. Out of stock / Low stock / Reorder / Keep in stock
  if (/low[- ]?stock|out[- ]?of[- ]?stock|reorder|restock|shortage|stock alert|keep in stock|selected/.test(q)) {
    const outOfStock = products.filter((p) => p.stockStatus === "out_of_stock");
    const lowStock = products.filter((p) => p.stockStatus === "low_stock");
    const selected = products.filter((p) => p.selectedForStock);

    if (/out[- ]?of[- ]?stock/.test(q) && !/low/.test(q)) {
      const sample = outOfStock.slice(0, 8).map((p) => `• ${p.sku} — ${p.name} (${p.category}, Min: ${p.minStockLevel}, Supplier: ${p.supplier})`);
      return {
        answer: `${tag}Out-of-Stock Report: ${outOfStock.length} of ${productsSummary.totalProducts} products currently have 0 units.\n\n${sample.join("\n")}${outOfStock.length > 8 ? `\n…and ${outOfStock.length - 8} more in Inventory & Products.` : ""}`,
        source: "built-in-fallback",
        providerLabel: "Built-in Local Assistant (Rule-Based Fallback)",
        referencedTools: ["demo_list_products"],
        isDemo: snapshot.mode === "demo",
      };
    }

    const critical = [...outOfStock.slice(0, 5), ...lowStock.slice(0, 5)];
    const lines = critical.map(
      (p) => `• ${p.sku} — ${p.name}: ${p.stockQuantity} in stock (min ${p.minStockLevel}) [${p.stockStatus === "out_of_stock" ? "OUT OF STOCK" : "LOW STOCK"}]`,
    );
    return {
      answer: `${tag}Stock Health Summary (${productsSummary.totalProducts} SKUs):\n• In Stock: ${productsSummary.inStockCount}\n• Low Stock: ${productsSummary.lowStockCount}\n• Out of Stock: ${productsSummary.outOfStockCount}\n• Selected to Keep in Stock: ${selected.length}\n\nPriority items needing attention:\n${lines.join("\n")}`,
      source: "built-in-fallback",
      providerLabel: "Built-in Local Assistant (Rule-Based Fallback)",
      referencedTools: ["demo_list_products"],
      isDemo: snapshot.mode === "demo",
    };
  }

  // 2. Specific SKU or product/category lookup
  const skuMatch = question.match(/DEMO-[A-Z]{3}-\d{3}/i);
  if (skuMatch) {
    const found = products.find((p) => p.sku.toLowerCase() === skuMatch[0].toLowerCase());
    if (found) {
      const margin = found.unitPrice > 0 ? (((found.unitPrice - found.costPrice) / found.unitPrice) * 100).toFixed(1) : "0.0";
      return {
        answer: `${tag}${found.name} (${found.sku})\n• Category: ${found.category}\n• Stock: ${found.stockQuantity} units (Min level: ${found.minStockLevel}, Status: ${found.stockStatus})\n• Unit Price: ${fmtMoney(found.unitPrice)} | Cost: ${fmtMoney(found.costPrice)} (${margin}% margin)\n• Supplier: ${found.supplier}\n• Keep in Stock: ${found.selectedForStock ? "Yes" : "No"}`,
        source: "built-in-fallback",
        providerLabel: "Built-in Local Assistant (Rule-Based Fallback)",
        referencedTools: ["demo_get_product"],
        isDemo: snapshot.mode === "demo",
      };
    }
  }

  // 3. Finance & Invoices
  if (/invoice|billing|finance|overdue|paid|outstanding|cash|payment/.test(q)) {
    const overdueList = invoices.filter((i) => i.status === "Overdue");
    const overdueLines = overdueList.length
      ? overdueList.map((i) => `• ${i.invoiceNumber} (${i.customer}): ${fmtMoney(i.amount)}, due ${i.dueDate}`).join("\n")
      : "• No overdue invoices.";
    return {
      answer: `${tag}Finance & Invoices Summary:\n• Paid (${invoicesSummary.paidCount}): ${fmtMoney(invoicesSummary.paidTotal)}\n• Pending (${invoicesSummary.pendingCount}): ${fmtMoney(invoicesSummary.outstandingTotal - invoicesSummary.overdueTotal)}\n• Overdue (${invoicesSummary.overdueCount}): ${fmtMoney(invoicesSummary.overdueTotal)}\n• Total Outstanding: ${fmtMoney(invoicesSummary.outstandingTotal)}\n\nOverdue Invoices:\n${overdueLines}`,
      source: "built-in-fallback",
      providerLabel: "Built-in Local Assistant (Rule-Based Fallback)",
      referencedTools: ["demo_list_invoices"],
      isDemo: snapshot.mode === "demo",
    };
  }

  // 4. Suppliers & Purchase Orders
  if (/supplier|vendor|purchase order|\bpo\b|procurement|lead time/.test(q)) {
    const openPos = purchaseOrders.filter((po) => po.status !== "Received");
    const openValue = openPos.reduce((s, po) => s + po.totalCost, 0);
    const poLines = openPos.slice(0, 6).map((po) => `• ${po.poNumber} — ${po.productName} x${po.quantity} (${fmtMoney(po.totalCost)}, ${po.status})`);
    return {
      answer: `${tag}Suppliers & Procurement Overview:\n• Active Suppliers: ${suppliers.length} (${suppliers.filter((s) => s.status === "Preferred").length} Preferred)\n• Open Purchase Orders: ${openPos.length} totaling ${fmtMoney(openValue)}\n\nOpen POs:\n${poLines.join("\n") || "• None"}`,
      source: "built-in-fallback",
      providerLabel: "Built-in Local Assistant (Rule-Based Fallback)",
      referencedTools: ["demo_list_suppliers"],
      isDemo: snapshot.mode === "demo",
    };
  }

  // 5. Customers & CRM
  if (/customer|crm|vip|buyer|churn|client/.test(q)) {
    const vips = customers.filter((c) => c.segment === "VIP");
    const topCustomers = [...customers].sort((a, b) => b.totalSpent - a.totalSpent).slice(0, 5);
    return {
      answer: `${tag}Customers & CRM Summary (${customers.length} accounts):\n• VIP: ${vips.length} | Regular: ${customers.filter((c) => c.segment === "Regular").length} | New: ${customers.filter((c) => c.segment === "New").length}\n\nTop Accounts by Spend:\n${topCustomers.map((c) => `• ${c.name} (${c.city}) — ${fmtMoney(c.totalSpent)} across ${c.ordersCount} orders`).join("\n")}`,
      source: "built-in-fallback",
      providerLabel: "Built-in Local Assistant (Rule-Based Fallback)",
      referencedTools: ["demo_list_customers"],
      isDemo: snapshot.mode === "demo",
    };
  }

  // 6. Sales, Revenue, Orders, Forecast
  if (/sales|revenue|order|chart|trend|channel|forecast|month/.test(q)) {
    const topCh = [...salesSummary.byChannel].sort((a, b) => b.total - a.total)[0];
    const recent = orders.slice(0, 5).map((o) => `• ${o.orderId} — ${o.customer}: ${fmtMoney(o.total)} (${o.status}, ${o.channel})`);
    return {
      answer: `${tag}Sales & Orders Performance:\n• Total Revenue: ${fmtMoney(salesSummary.totalSales)} across ${salesSummary.orderCount} orders\n• Average Order Value: ${fmtMoney(salesSummary.avgOrderValue)}\n• Top Channel: ${topCh ? `${topCh.label} (${fmtMoney(topCh.total)} from ${topCh.count} orders)` : "N/A"}\n\nLatest Orders:\n${recent.join("\n")}`,
      source: "built-in-fallback",
      providerLabel: "Built-in Local Assistant (Rule-Based Fallback)",
      referencedTools: ["show_sales_chart", "show_orders"],
      isDemo: snapshot.mode === "demo",
    };
  }

  // 7. Category or general product search by keywords in question
  const stopWords = new Set(["what", "which", "show", "find", "list", "about", "with", "have", "many", "much", "products", "product", "items", "item", "inventory", "catalog", "catalogue", "price", "stock", "the", "are", "for", "and", "our", "all", "how", "can", "you", "tell", "me"]);
  const tokens = q.replace(/[^a-z0-9\s-]/g, " ").split(/\s+/).filter((t) => t.length >= 3 && !stopWords.has(t));
  if (tokens.length > 0 && !/overview|summary|health|business|help|attention|today|margin|value|valuation/.test(q)) {
    const scored = products
      .map((p) => {
        const hay = `${p.name} ${p.sku} ${p.category} ${p.description}`.toLowerCase();
        const score = tokens.reduce((acc, tok) => acc + (hay.includes(tok) ? 1 : 0), 0);
        return { p, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);

    if (scored.length > 0) {
      const top = scored.slice(0, 8).map(
        ({ p }) => `• ${p.sku} — ${p.name} (${p.category}): ${fmtMoney(p.unitPrice)}, Stock ${p.stockQuantity} [${p.stockStatus}]`,
      );
      return {
        answer: `${tag}Found ${scored.length} matching product(s) for "${tokens.join(" ")}":\n\n${top.join("\n")}${scored.length > 8 ? `\n…and ${scored.length - 8} more. Use Inventory & Products search to view all.` : ""}`,
        source: "built-in-fallback",
        providerLabel: "Built-in Local Assistant (Rule-Based Fallback)",
        referencedTools: ["find_products", "demo_list_products"],
        isDemo: snapshot.mode === "demo",
      };
    }
  }

  // 8. Default Executive Business Snapshot (also handles "valuation", "summary", "overview", "attention", "help")
  const topMargins = [...products]
    .map((p) => ({ name: p.name, sku: p.sku, pct: p.unitPrice > 0 ? ((p.unitPrice - p.costPrice) / p.unitPrice) * 100 : 0 }))
    .sort((a, b) => b.pct - a.pct)
    .slice(0, 3);

  return {
    answer: `${tag}Executive Business Snapshot:\n• Catalog: ${productsSummary.totalProducts} products (${productsSummary.totalUnits.toLocaleString()} total units)\n• Inventory Retail Value: ${fmtMoney(productsSummary.totalInventoryValue)} (Cost: ${fmtMoney(productsSummary.totalCostValue)})\n• Stock Alerts: ${productsSummary.lowStockCount} low stock, ${productsSummary.outOfStockCount} out of stock\n• Sales: ${fmtMoney(salesSummary.totalSales)} across ${salesSummary.orderCount} orders (Avg ${fmtMoney(salesSummary.avgOrderValue)})\n• Invoices: ${fmtMoney(invoicesSummary.paidTotal)} paid, ${fmtMoney(invoicesSummary.overdueTotal)} overdue\n• Highest-Margin SKUs: ${topMargins.map((m) => `${m.sku} (${m.pct.toFixed(1)}%)`).join(", ")}\n\nTry asking about: low stock, out of stock, electronics, overdue invoices, top customers, open purchase orders, or sales by channel.`,
    source: "built-in-fallback",
    providerLabel: "Built-in Local Assistant (Rule-Based Fallback)",
    referencedTools: ["demo_get_sales_summary", "demo_list_products", "demo_list_invoices"],
    isDemo: snapshot.mode === "demo",
  };
}

export async function generateAssistantReply(
  question: string,
  snapshot: BusinessSnapshot,
  env: AiEnv,
): Promise<AssistantResponse> {
  const hasProvider = isUsableSecret(env.OPENAI_API_KEY) || isUsableSecret(env.ANTHROPIC_API_KEY);
  if (hasProvider) {
    const external = await callExternalAi(question, snapshot, env);
    if ("answer" in external) {
      return {
        answer: external.answer,
        source: "external-ai",
        providerLabel: external.providerLabel,
        referencedTools: ["server_ai_provider"],
        isDemo: snapshot.mode === "demo",
      };
    }
    const fallback = runRuleBasedAssistant(question, snapshot);
    return {
      ...fallback,
      fallbackReason: `${external.errorReason}; fell back gracefully to the built-in assistant.`,
    };
  }

  return runRuleBasedAssistant(question, snapshot);
}
