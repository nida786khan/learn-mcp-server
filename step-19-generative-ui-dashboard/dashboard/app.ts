import "./dashboard.css";
import { downloadCsv } from "./csvExport";

type JsonSchema = {
  type?: string;
  title?: string;
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  enum?: Array<string | number | boolean>;
  items?: JsonSchema;
  default?: unknown;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
};

type Tool = {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: JsonSchema;
  annotations?: Record<string, unknown>;
  _meta?: Record<string, unknown>;
};

type Resource = { name: string; title?: string; uri: string; description?: string; mimeType?: string };
type PromptArgument = { name: string; description?: string; required?: boolean };
type Prompt = { name: string; title?: string; description?: string; arguments?: PromptArgument[] };
type RpcError = { code?: number; message?: string; data?: unknown };
type RpcEnvelope = { result?: Record<string, unknown>; error?: RpcError };
type Activity = { tool: string; duration: number; success: boolean; at: Date; summary: string };
type ConnectionMode = "production" | "demo" | null;

type ModuleId =
  | "overview"
  | "demo"
  | "sales"
  | "inventory"
  | "customers"
  | "suppliers"
  | "finance"
  | "analytics"
  | "ai-assistant"
  | "mcp-tools"
  | "mcp-resources"
  | "mcp-prompts"
  | "mcp-connection"
  | "settings";

type ProductItem = {
  id: string;
  name: string;
  sku: string;
  category: string;
  description: string;
  unitPrice: number;
  costPrice: number;
  stockQuantity: number;
  minStockLevel: number;
  supplier: string;
  stockStatus: "in_stock" | "low_stock" | "out_of_stock";
  selectedForStock: boolean;
  createdAt: string;
  isDemo?: boolean;
};

type OrderItem = {
  orderId: string;
  customerId?: string;
  customer: string;
  status?: string;
  channel?: string;
  total: number;
  date?: string;
  items?: number;
};

type CustomerItem = {
  id: string;
  name: string;
  email: string;
  phone: string;
  city: string;
  segment: string;
  ordersCount: number;
  totalSpent: number;
  lastOrderAt: string;
};

type SupplierItem = {
  id: string;
  name: string;
  contact: string;
  email: string;
  category: string;
  rating: number;
  status: string;
  leadTimeDays: number;
};

type PurchaseOrderItem = {
  id: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  sku: string;
  productName: string;
  quantity: number;
  unitCost: number;
  totalCost: number;
  status: string;
  createdAt: string;
};

type InvoiceItem = {
  id: string;
  invoiceNumber: string;
  orderId: string;
  customer: string;
  status: string;
  amount: number;
  date: string;
  dueDate: string;
};

type OverviewStats = {
  productsSummary: {
    totalProducts: number;
    inStockCount: number;
    lowStockCount: number;
    outOfStockCount: number;
    selectedCount: number;
    totalUnits: number;
    totalInventoryValue: number;
    totalCostValue: number;
  };
  salesSummary: {
    totalSales: number;
    orderCount: number;
    avgOrderValue: number;
    byMonth: Array<{ label: string; total: number }>;
    byProduct: Array<{ label: string; total: number }>;
    byCustomer: Array<{ label: string; total: number }>;
    byChannel: Array<{ label: string; total: number; count: number }>;
  };
  invoicesSummary: {
    outstandingTotal: number;
    paidTotal: number;
    overdueTotal: number;
    totalInvoiced: number;
    paidCount: number;
    pendingCount: number;
    overdueCount: number;
  };
  customerCount: number;
  supplierCount: number;
  openPoCount: number;
};

type AnalyticsData = {
  revenueByChannel: Array<{ label: string; total: number; count: number }>;
  salesForecast: {
    historicalMonths: Array<{ label: string; total: number }>;
    avgMonthlyRevenue: number;
    recent3MonthAvg: number;
    projected90DayRevenue: number;
  };
  customerChurn: Array<{
    id: string;
    name: string;
    segment: string;
    ordersCount: number;
    totalSpent: number;
    lastOrderAt: string;
    daysSinceLastOrder: number;
    churnRisk: string;
  }>;
  productPerformance: Array<{
    sku: string;
    name: string;
    category: string;
    unitPrice: number;
    costPrice: number;
    marginDollar: number;
    marginPct: number;
    stockQuantity: number;
    stockStatus: string;
    inventoryValue: number;
  }>;
  inventoryTurnover: Array<{
    category: string;
    skuCount: number;
    totalUnits: number;
    retailValue: number;
    costValue: number;
    lowOrOutCount: number;
  }>;
};

type AiMessage = {
  role: "user" | "assistant";
  content: string;
  at: Date;
  providerLabel?: string;
  source?: "built-in-fallback" | "external-ai";
  fallbackReason?: string;
};

const workspace = document.documentElement.dataset.workspace ?? "Stockroom Business Command Center";
const rootEl = document.querySelector<HTMLDivElement>("#app");
if (!rootEl) throw new Error("Dashboard mount point is missing.");
const root: HTMLDivElement = rootEl;

const toastContainer = document.createElement("div");
toastContainer.className = "toasts";
document.body.append(toastContainer);

function showToast(message: string, kind: "success" | "error" | "info" = "info"): void {
  const toast = node("div", `toast ${kind}`);
  const icon = node("span", `toast-icon ${kind}`, kind === "success" ? "✓" : kind === "error" ? "!" : "i");
  const text = node("span", undefined, message);
  toast.append(icon, text);
  toastContainer.append(toast);
  setTimeout(() => toast.remove(), 4200);
}

const state: {
  token: string;
  mode: ConnectionMode;
  connected: boolean;
  connecting: boolean;
  tools: Tool[];
  resources: Resource[];
  prompts: Prompt[];
  selectedTool?: string;
  toolSearch: string;
  toolFilter: "all" | "readonly" | "write" | "demo";
  section: ModuleId;
  detail?: string;
  detailContent?: unknown;
  error?: string;
  capabilityErrors: string[];
  activity: Activity[];
  theme: "light" | "dark";
  environment: string;
  serverInfo?: Record<string, unknown>;
  busy: boolean;
  loadingData: boolean;
  sidebarOpen: boolean;

  overview?: OverviewStats;
  ordersData: OrderItem[];
  orderSearch: string;
  orderStatusFilter: string;

  products: ProductItem[];
  productsTotal: number;
  productsPage: number;
  productsPageSize: number;
  productsTotalPages: number;
  productCategories: string[];
  productSearch: string;
  productCategoryFilter: string;
  productStockFilter: string;
  productSortBy: string;
  productSortDir: "asc" | "desc";
  checkedProductIds: Set<string>;
  selectedProductDetail?: ProductItem;

  customersData: CustomerItem[];
  customerSearch: string;
  customerSegmentFilter: string;

  suppliersData: SupplierItem[];
  purchaseOrdersData: PurchaseOrderItem[];
  supplierSearch: string;
  supplierCategoryFilter: string;

  invoicesData: InvoiceItem[];
  invoicesSummary?: OverviewStats["invoicesSummary"];
  invoiceSearch: string;
  invoiceStatusFilter: string;

  analyticsData?: AnalyticsData;
  activeReportKey: "forecast" | "churn" | "performance" | "turnover";

  aiMessages: AiMessage[];
  aiThinking: boolean;
  aiDraftInput: string;
} = {
  token: "",
  mode: null,
  connected: false,
  connecting: false,
  tools: [],
  resources: [],
  prompts: [],
  toolSearch: "",
  toolFilter: "all",
  section: "overview",
  capabilityErrors: [],
  activity: [],
  theme: localStorage.getItem("stockroom-theme") === "light" ? "light" : "dark",
  environment: ["localhost", "127.0.0.1", "::1"].includes(location.hostname)
    ? "Local"
    : "Remote · environment not declared",
  busy: false,
  loadingData: false,
  sidebarOpen: false,

  ordersData: [],
  orderSearch: "",
  orderStatusFilter: "all",

  products: [],
  productsTotal: 0,
  productsPage: 1,
  productsPageSize: 25,
  productsTotalPages: 1,
  productCategories: [],
  productSearch: "",
  productCategoryFilter: "all",
  productStockFilter: "all",
  productSortBy: "name",
  productSortDir: "asc",
  checkedProductIds: new Set<string>(),

  customersData: [],
  customerSearch: "",
  customerSegmentFilter: "all",

  suppliersData: [],
  purchaseOrdersData: [],
  supplierSearch: "",
  supplierCategoryFilter: "all",

  invoicesData: [],
  invoiceSearch: "",
  invoiceStatusFilter: "all",

  activeReportKey: "forecast",
  aiMessages: [
    {
      role: "assistant",
      content: "Welcome to the Stockroom AI Business Assistant. Ask about low-stock alerts, out-of-stock SKUs, sales revenue, overdue invoices, customer segments, or supplier purchase orders — no API key or Bearer token required in Demo Mode.",
      at: new Date(),
      providerLabel: "Built-in Local Assistant (Demo Ready)",
      source: "built-in-fallback",
    },
  ],
  aiThinking: false,
  aiDraftInput: "",
};

let rpcId = 0;

function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function button(text: string, className: string, action: () => void | Promise<void>): HTMLButtonElement {
  const element = node("button", className, text);
  element.type = "button";
  element.addEventListener("click", () => void action());
  return element;
}

function pretty(value: unknown): string {
  return JSON.stringify(value, null, 2) ?? String(value);
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(value);
}

function formatCurrency(value: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

function formatDate(dateStr: string): string {
  if (!dateStr) return "—";
  const parsed = Date.parse(dateStr);
  if (Number.isNaN(parsed)) return dateStr;
  return new Date(parsed).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function stockBadgeLabel(status: ProductItem["stockStatus"]): string {
  if (status === "out_of_stock") return "Out of Stock";
  if (status === "low_stock") return "Low Stock";
  return "In Stock";
}

function stockBadgeClass(status: ProductItem["stockStatus"]): string {
  if (status === "out_of_stock") return "overdue";
  if (status === "low_stock") return "pending";
  return "active";
}

async function responseJson(response: Response): Promise<RpcEnvelope> {
  const text = await response.text();
  if (!text) return {};
  const dataLines = text.split(/\r?\n/).filter((line) => line.startsWith("data: "));
  const payload = dataLines.length ? dataLines[dataLines.length - 1].slice(6) : text;
  try {
    return JSON.parse(payload) as RpcEnvelope;
  } catch {
    throw new Error("The MCP endpoint returned an unreadable response.");
  }
}

async function rpc(method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const requestParams = {
    ...params,
    _meta: {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientCapabilities": {},
      "io.modelcontextprotocol/clientInfo": { name: "stockroom-dashboard", version: "1.0.0" },
    },
  };
  const headers: Record<string, string> = {
    Accept: "application/json, text/event-stream",
    "Content-Type": "application/json",
    "MCP-Protocol-Version": "2026-07-28",
    "Mcp-Method": method,
  };
  if (state.mode === "production") headers.Authorization = `Bearer ${state.token}`;
  if (typeof params.name === "string" && (method === "tools/call" || method === "prompts/get")) {
    headers["Mcp-Name"] = params.name;
  } else if (typeof params.uri === "string" && method === "resources/read") {
    headers["Mcp-Name"] = params.uri;
  }
  const response = await fetch(state.mode === "demo" ? "/demo/mcp" : "/mcp", {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params: requestParams }),
  });
  const envelope = await responseJson(response);
  if (!response.ok) {
    if (response.status === 401) throw new Error("Authentication failed. Check your session or Bearer token.");
    throw new Error(`MCP request failed with HTTP ${response.status}.`);
  }
  if (envelope.error) throw new Error(envelope.error.message ?? "The MCP server returned an error.");
  if (!envelope.result) throw new Error("The MCP server returned no result.");
  return envelope.result;
}

async function demoApi<T = unknown>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Accept", "application/json");
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(`/demo/api${path}`, { ...init, headers });
  const data = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) {
    throw new Error(data.error ?? `Demo API error (HTTP ${response.status}).`);
  }
  return data;
}

function asArray<T>(result: Record<string, unknown>, key: string): T[] {
  const value = result[key];
  return Array.isArray(value) ? value as T[] : [];
}

async function loadProductsPage(): Promise<void> {
  if (state.mode !== "demo" || !state.connected) return;
  const params = new URLSearchParams({
    page: String(state.productsPage),
    pageSize: String(state.productsPageSize),
    sortBy: state.productSortBy,
    sortDir: state.productSortDir,
  });
  if (state.productSearch.trim()) params.set("search", state.productSearch.trim());
  if (state.productCategoryFilter !== "all") params.set("category", state.productCategoryFilter);
  if (state.productStockFilter !== "all") params.set("stockStatus", state.productStockFilter);

  const data = await demoApi<{
    products: ProductItem[];
    totalCount: number;
    page: number;
    pageSize: number;
    totalPages: number;
    categories: string[];
    summary: OverviewStats["productsSummary"];
  }>(`/products?${params.toString()}`);

  state.products = data.products;
  state.productsTotal = data.totalCount;
  state.productsPage = data.page;
  state.productsPageSize = data.pageSize;
  state.productsTotalPages = data.totalPages;
  state.productCategories = data.categories;
  if (state.overview) state.overview.productsSummary = data.summary;
}

async function loadWorkspaceData(): Promise<void> {
  if (!state.connected) return;
  state.loadingData = true;
  try {
    if (state.mode === "demo") {
      const [overview, ordersRes, customersRes, suppliersRes, invoicesRes, analyticsRes] = await Promise.all([
        demoApi<OverviewStats>("/overview"),
        demoApi<{ rows: OrderItem[] }>("/orders?limit=200"),
        demoApi<{ customers: CustomerItem[] }>("/customers?limit=200"),
        demoApi<{ suppliers: SupplierItem[]; purchaseOrders: PurchaseOrderItem[] }>("/suppliers"),
        demoApi<{ invoices: InvoiceItem[]; summary: OverviewStats["invoicesSummary"] }>("/invoices"),
        demoApi<AnalyticsData>("/analytics"),
      ]);
      state.overview = overview;
      state.ordersData = ordersRes.rows;
      state.customersData = customersRes.customers;
      state.suppliersData = suppliersRes.suppliers;
      state.purchaseOrdersData = suppliersRes.purchaseOrders;
      state.invoicesData = invoicesRes.invoices;
      state.invoicesSummary = invoicesRes.summary;
      state.analyticsData = analyticsRes;
      await loadProductsPage();
    } else {
      const results = await Promise.allSettled([
        rpc("tools/call", { name: "show_sales_chart", arguments: { groupBy: "month" } }),
        rpc("tools/call", { name: "show_orders", arguments: { limit: 50 } }),
        rpc("tools/call", { name: "find_products", arguments: { query: "box" } }),
      ]);
      const chart = results[0].status === "fulfilled"
        ? (results[0].value.structuredContent as { rows?: Array<{ label: string; total: number }> })?.rows ?? []
        : [];
      const orders = results[1].status === "fulfilled"
        ? ((results[1].value.structuredContent as { rows?: OrderItem[] })?.rows ?? [])
        : [];
      const prods = results[2].status === "fulfilled"
        ? ((results[2].value.structuredContent as { products?: Array<{ sku: string; name: string }> })?.products ?? [])
        : [];
      state.ordersData = orders;
      state.products = prods.map((p, i) => ({
        id: `prod-${i}`,
        name: p.name,
        sku: p.sku,
        category: "Catalog",
        description: "Production product",
        unitPrice: 0,
        costPrice: 0,
        stockQuantity: 0,
        minStockLevel: 0,
        supplier: "Production",
        stockStatus: "in_stock",
        selectedForStock: false,
        createdAt: "",
      }));
      state.productsTotal = state.products.length;
      const totalSales = chart.reduce((s, r) => s + r.total, 0);
      state.overview = {
        productsSummary: {
          totalProducts: state.products.length,
          inStockCount: state.products.length,
          lowStockCount: 0,
          outOfStockCount: 0,
          selectedCount: 0,
          totalUnits: 0,
          totalInventoryValue: 0,
          totalCostValue: 0,
        },
        salesSummary: {
          totalSales,
          orderCount: orders.length,
          avgOrderValue: orders.length ? totalSales / orders.length : 0,
          byMonth: chart,
          byProduct: [],
          byCustomer: [],
          byChannel: [],
        },
        invoicesSummary: {
          outstandingTotal: 0,
          paidTotal: 0,
          overdueTotal: 0,
          totalInvoiced: 0,
          paidCount: 0,
          pendingCount: 0,
          overdueCount: 0,
        },
        customerCount: new Set(orders.map((o) => o.customer)).size,
        supplierCount: 0,
        openPoCount: 0,
      };
    }
  } catch (error) {
    state.error = error instanceof Error ? error.message : "Could not load workspace data.";
  } finally {
    state.loadingData = false;
  }
}

async function discoverConnection(preserveSection = false): Promise<void> {
  const server = await rpc("server/discover");
  const versions = server.supportedVersions;
  if (!Array.isArray(versions) || !versions.includes("2026-07-28")) {
    throw new Error("The server did not advertise MCP protocol version 2026-07-28.");
  }
  const meta = server._meta;
  const serverInfo = typeof meta === "object" && meta !== null
    ? (meta as Record<string, unknown>)["io.modelcontextprotocol/serverInfo"]
    : undefined;
  state.serverInfo = typeof serverInfo === "object" && serverInfo !== null
    ? serverInfo as Record<string, unknown>
    : undefined;
  const discovery = await Promise.allSettled([
    rpc("tools/list"),
    rpc("resources/list"),
    rpc("prompts/list"),
  ]);
  if (discovery[0].status === "rejected") throw discovery[0].reason;
  state.tools = asArray<Tool>(discovery[0].value, "tools");
  state.resources = discovery[1].status === "fulfilled" ? asArray<Resource>(discovery[1].value, "resources") : [];
  state.prompts = discovery[2].status === "fulfilled" ? asArray<Prompt>(discovery[2].value, "prompts") : [];
  state.capabilityErrors = discovery.slice(1).flatMap((item, index) =>
    item.status === "rejected" ? [`${index === 0 ? "Resources" : "Prompts"}: ${String(item.reason)}`] : [],
  );
  state.connected = true;
  state.error = undefined;
  state.selectedTool = state.tools[0]?.name;
  if (!preserveSection) state.section = "overview";
  await loadWorkspaceData();
}

async function connect(token: string): Promise<void> {
  state.error = undefined;
  state.connecting = true;
  state.token = token.trim();
  state.mode = "production";
  sessionStorage.removeItem("stockroom-disconnected");
  render();
  try {
    await discoverConnection();
    showToast("Connected to Production MCP Server.", "success");
  } catch (error) {
    state.connected = false;
    state.token = "";
    state.mode = null;
    state.serverInfo = undefined;
    state.error = error instanceof Error ? error.message : "Could not connect to the MCP server.";
  } finally {
    state.connecting = false;
    render();
  }
}

async function connectDemo(preserveSection = false): Promise<void> {
  state.error = undefined;
  state.connecting = true;
  state.mode = "demo";
  state.token = "";
  sessionStorage.removeItem("stockroom-disconnected");
  let sessionStarted = false;
  render();
  try {
    const response = await fetch("/demo/session", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: "{}",
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({})) as { error?: unknown };
      throw new Error(typeof body.error === "string" ? body.error : `Could not start demo session (HTTP ${response.status}).`);
    }
    sessionStarted = true;
    await discoverConnection(preserveSection);
  } catch (error) {
    state.connected = false;
    state.mode = null;
    state.serverInfo = undefined;
    state.error = error instanceof Error ? error.message : "Could not connect to Live Demo Mode.";
    if (sessionStarted) {
      await fetch("/demo/session", { method: "DELETE" }).catch(() => undefined);
    }
  } finally {
    state.connecting = false;
    render();
  }
}

function disconnect(): void {
  sessionStorage.setItem("stockroom-disconnected", "true");
  if (state.mode === "demo") void fetch("/demo/session", { method: "DELETE" });
  state.token = "";
  state.mode = null;
  state.connected = false;
  state.tools = [];
  state.resources = [];
  state.prompts = [];
  state.selectedTool = undefined;
  state.activity = [];
  state.detail = undefined;
  state.detailContent = undefined;
  state.serverInfo = undefined;
  state.error = undefined;
  state.capabilityErrors = [];
  state.overview = undefined;
  state.ordersData = [];
  state.products = [];
  state.productsTotal = 0;
  state.customersData = [];
  state.suppliersData = [];
  state.purchaseOrdersData = [];
  state.invoicesData = [];
  state.analyticsData = undefined;
  state.checkedProductIds.clear();
  render();
}

async function resetDemoData(): Promise<void> {
  if (!window.confirm("Reset only the isolated DEMO DATA dataset back to the 160-product seed state?\nThis never affects production records.")) {
    return;
  }
  try {
    if (state.connected && state.mode === "demo") {
      await demoApi("/reset", { method: "POST" });
      state.checkedProductIds.clear();
      state.productSearch = "";
      state.productCategoryFilter = "all";
      state.productStockFilter = "all";
      state.productsPage = 1;
      await loadWorkspaceData();
      showToast("Demo dataset reset to 160 sample products.", "success");
    }
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Reset failed.", "error");
  }
  render();
}

async function executeTool(name: string, args: Record<string, unknown>): Promise<void> {
  state.busy = true;
  state.error = undefined;
  render();
  const started = performance.now();
  try {
    const result = await rpc("tools/call", { name, arguments: args });
    const duration = Math.round(performance.now() - started);
    state.detail = name;
    state.detailContent = {
      isDemoOperation: state.mode === "demo",
      structuredContent: result.structuredContent,
      content: result.content,
      isError: result.isError === true,
    };
    const contentArr = Array.isArray(result.content) ? result.content as Array<{ type?: string; text?: string }> : [];
    const toolError = result.isError === true;
    state.error = toolError
      ? contentArr.filter((item) => item.type === "text").map((item) => item.text ?? "").join("\n") || `${name} returned an MCP error.`
      : undefined;
    state.activity.unshift({
      tool: name,
      duration,
      success: !toolError,
      at: new Date(),
      summary: state.error ?? `${state.mode === "demo" ? "[DEMO] " : ""}Completed in ${duration}ms`,
    });
    state.activity = state.activity.slice(0, 20);
    if (!toolError && /^(demo_create_|demo_update_|demo_delete_|submit_draft|reset_demo_data)/.test(name)) {
      await loadWorkspaceData();
    }
  } catch (error) {
    const duration = Math.round(performance.now() - started);
    state.error = error instanceof Error ? error.message : "Tool execution failed.";
    state.activity.unshift({ tool: name, duration, success: false, at: new Date(), summary: state.error });
    state.activity = state.activity.slice(0, 20);
  } finally {
    state.busy = false;
    render();
  }
}

function toolForm(tool: Tool): HTMLElement {
  const panel = node("section", "panel tool-form");
  const header = node("div", "panel-header");
  const headerLeft = node("div");
  headerLeft.append(node("div", "eyebrow", state.mode === "demo" ? "DEMO OPERATION · ISOLATED STORE" : "LIVE MCP TOOL"));
  headerLeft.append(node("h3", "panel-title", tool.name));
  header.append(headerLeft);
  const badgeRow = node("div", "badge-row");
  if (state.mode === "demo") badgeRow.append(node("span", "mini-badge demo", "DEMO"));
  if (tool.annotations?.readOnlyHint === true) badgeRow.append(node("span", "mini-badge", "read-only"));
  if (tool.annotations?.destructiveHint === true) badgeRow.append(node("span", "mini-badge danger", "destructive"));
  header.append(badgeRow);
  panel.append(header);

  const body = node("div", "panel-grid");
  body.append(node("p", "muted", tool.description ?? "No description provided by the server."));

  const schema = tool.inputSchema ?? { type: "object", properties: {} };
  const fields = schema.properties ?? {};
  const required = new Set(schema.required ?? []);
  const form = node("form", "schema-form");
  const errors = node("p", "form-error");
  const fieldInputs = new Map<string, HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>();

  for (const [name, field] of Object.entries(fields)) {
    const label = node("label", "field");
    const title = node("span", "field-label", `${field.title ?? name}${required.has(name) ? " *" : ""}`);
    label.append(title);
    if (field.description) label.append(node("span", "field-description", field.description));
    let input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
    if (field.enum) {
      input = node("select", "input");
      for (const choice of field.enum) {
        const option = node("option", undefined, String(choice));
        option.value = String(choice);
        if (field.default === choice) option.selected = true;
        input.append(option);
      }
    } else if (field.type === "boolean") {
      input = node("input", "input checkbox");
      (input as HTMLInputElement).type = "checkbox";
      (input as HTMLInputElement).checked = field.default === true;
    } else if (field.type === "object" || field.type === "array") {
      input = node("textarea", "input json-field");
      input.placeholder = field.type === "array" ? "[]" : "{}";
      if (field.default !== undefined) input.value = pretty(field.default);
    } else {
      input = node("input", "input");
      (input as HTMLInputElement).type = field.type === "number" || field.type === "integer" ? "number" : "text";
      if (field.type === "integer") (input as HTMLInputElement).step = "1";
      else if (field.type === "number") (input as HTMLInputElement).step = "any";
      if (field.minimum !== undefined) (input as HTMLInputElement).min = String(field.minimum);
      if (field.maximum !== undefined) (input as HTMLInputElement).max = String(field.maximum);
      if (field.default !== undefined) (input as HTMLInputElement).value = String(field.default);
    }
    input.name = name;
    input.setAttribute("aria-label", title.textContent ?? name);
    label.append(input);
    form.append(label);
    fieldInputs.set(name, input);
  }
  if (Object.keys(fields).length === 0) form.append(node("p", "empty-inline", "This tool takes no input parameters."));
  const submit = node("button", "button primary", state.busy ? "Running…" : "Execute Tool");
  submit.type = "submit";
  submit.disabled = state.busy || !state.connected;
  form.append(errors, submit);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void (async () => {
      errors.textContent = "";
      const args: Record<string, unknown> = {};
      try {
        for (const [name, field] of Object.entries(fields)) {
          const input = fieldInputs.get(name);
          if (!input) continue;
          if (input instanceof HTMLInputElement && input.type === "checkbox") {
            if (input.checked || required.has(name) || field.default !== undefined) args[name] = input.checked;
            continue;
          }
          const raw = input.value.trim();
          if (!raw) {
            if (required.has(name)) throw new Error(`${field.title ?? name} is required.`);
            continue;
          }
          if (field.enum) {
            args[name] = field.enum.find((value) => String(value) === raw) ?? raw;
          } else if (field.type === "number" || field.type === "integer") {
            const value = Number(raw);
            if (!Number.isFinite(value) || (field.type === "integer" && !Number.isInteger(value))) {
              throw new Error(`${field.title ?? name} must be a valid ${field.type}.`);
            }
            if (field.minimum !== undefined && value < field.minimum) throw new Error(`${name} must be at least ${field.minimum}.`);
            if (field.maximum !== undefined && value > field.maximum) throw new Error(`${name} must be no more than ${field.maximum}.`);
            args[name] = value;
          } else if (field.type === "object" || field.type === "array") {
            try {
              args[name] = JSON.parse(raw) as unknown;
            } catch {
              throw new Error(`${field.title ?? name} must be valid JSON.`);
            }
          } else {
            if (field.minLength !== undefined && raw.length < field.minLength) throw new Error(`${name} must be at least ${field.minLength} characters.`);
            if (field.maxLength !== undefined && raw.length > field.maxLength) throw new Error(`${name} must be at most ${field.maxLength} characters.`);
            args[name] = raw;
          }
        }
        await executeTool(tool.name, args);
      } catch (error) {
        errors.textContent = error instanceof Error ? error.message : "Input validation failed.";
      }
    })();
  });
  body.append(form);

  if (state.error) body.append(node("div", "notice danger", state.error));
  if (state.detail === tool.name && state.detailContent !== undefined) {
    const result = node("section", "result-panel");
    result.append(node("div", "eyebrow", state.mode === "demo" ? "ACTUAL DEMO SERVER RESPONSE" : "ACTUAL SERVER RESPONSE"));
    result.append(node("h4", "panel-title", state.detail));
    result.append(node("pre", "code-block", pretty(state.detailContent)));
    body.append(result);
  }
  panel.append(body);
  return panel;
}

function renderKpiCard(label: string, value: string, sub?: string, positive?: boolean): HTMLElement {
  const card = node("article", "kpi-card");
  card.append(node("span", "kpi-label", label));
  card.append(node("strong", "kpi-value", value));
  if (sub) {
    const trendEl = node("span", `kpi-trend ${positive === true ? "positive" : positive === false ? "negative" : ""}`);
    trendEl.textContent = sub;
    card.append(trendEl);
  }
  return card;
}

function renderModuleCard(icon: string, title: string, description: string, actionLabel: string, action: () => void, badge?: string): HTMLElement {
  const card = node("article", "module-card");
  card.append(node("div", "module-icon", icon));
  card.append(node("h3", "module-title", title));
  card.append(node("p", "module-desc", description));
  if (badge) card.append(node("span", "module-badge", badge));
  card.append(button(actionLabel, "button primary module-action", action));
  return card;
}

function renderOverview(): HTMLElement {
  const page = node("div", "page overview-page");
  const hero = node("section", "hero");
  const heroCopy = node("div", "hero-copy");
  heroCopy.append(node("div", "eyebrow", state.mode === "demo" ? "DEMO DATA · ISOLATED SQLITE STORE" : "STOCKROOM BUSINESS COMMAND CENTER"));
  heroCopy.append(node("h1", "hero-title", "Your operations, in context."));
  heroCopy.append(node("p", "hero-subtitle", "A live window into inventory, sales, procurement, invoices, AI insights, and MCP tools."));
  const status = node("div", state.connected ? "connection-pill online" : "connection-pill offline");
  status.append(node("span", "status-dot"));
  status.append(node("span", undefined, state.mode === "demo" ? "DEMO MODE · isolated sample data" : state.connected ? "Connected · Production MCP" : "Not connected"));
  hero.append(heroCopy, status);
  page.append(hero);

  const ov = state.overview;
  const stats = node("section", "kpi-grid");
  stats.append(renderKpiCard(
    "Total Sales",
    formatCurrency(ov?.salesSummary.totalSales ?? 0),
    ov ? `${ov.salesSummary.orderCount} total orders` : "Not connected",
    true,
  ));
  stats.append(renderKpiCard(
    "Product Catalog",
    formatNumber(ov?.productsSummary.totalProducts ?? 0),
    ov ? `${ov.productsSummary.lowStockCount} low · ${ov.productsSummary.outOfStockCount} out of stock` : "Not connected",
    ov ? ov.productsSummary.outOfStockCount === 0 : undefined,
  ));
  stats.append(renderKpiCard(
    "Customers",
    formatNumber(ov?.customerCount ?? 0),
    ov ? `${ov.supplierCount} suppliers · ${ov.openPoCount} open POs` : "Not connected",
    true,
  ));
  stats.append(renderKpiCard(
    "Invoices Outstanding",
    formatCurrency(ov?.invoicesSummary.outstandingTotal ?? 0),
    ov ? `${ov.invoicesSummary.overdueCount} overdue (${formatCurrency(ov.invoicesSummary.overdueTotal)})` : "Not connected",
    ov ? ov.invoicesSummary.overdueCount === 0 : undefined,
  ));
  page.append(stats);

  const modules = node("section", "modules-grid");
  modules.append(renderModuleCard("📊", "Sales & Orders", "Track orders, create demo orders, export CSV", "Open", () => navigate("sales")));
  modules.append(renderModuleCard("📦", "Inventory & Products", "160+ searchable products, stock & min levels", "Open", () => navigate("inventory"), ov ? `${ov.productsSummary.totalProducts} SKUs` : undefined));
  modules.append(renderModuleCard("👥", "Customers & CRM", "Customer accounts, segments, add & export", "Open", () => navigate("customers")));
  modules.append(renderModuleCard("🚚", "Suppliers & Procurement", "Suppliers, create & receive purchase orders", "Open", () => navigate("suppliers")));
  modules.append(renderModuleCard("💰", "Finance & Invoices", "Invoices, overdue tracking, mark paid", "Open", () => navigate("finance")));
  modules.append(renderModuleCard("📈", "Analytics & Reports", "Channel chart, forecast, churn, margin reports", "Open", () => navigate("analytics")));
  modules.append(renderModuleCard("🤖", "AI Business Assistant", "Ask questions using live data (no token needed)", "Chat", () => navigate("ai-assistant"), "No Key Needed"));
  modules.append(renderModuleCard("🔧", "MCP Tools Explorer", "Discover, validate, and run live MCP tools", "Explore", () => navigate("mcp-tools"), `${state.tools.length} Tools`));
  modules.append(renderModuleCard("📄", "MCP Resources", "Inspect MCP Apps UI widgets & skills", "Explore", () => navigate("mcp-resources"), `${state.resources.length} Resources`));
  modules.append(renderModuleCard("💬", "MCP Prompts", "Run structured MCP prompts", "Explore", () => navigate("mcp-prompts"), `${state.prompts.length} Prompts`));
  modules.append(renderModuleCard("🔌", "Connect & Health", "Diagnostics, latency, endpoints", "Inspect", () => navigate("mcp-connection")));
  modules.append(renderModuleCard("⚙️", "Settings", "Theme, demo reset, admin docs", "Configure", () => navigate("settings")));
  page.append(modules);

  if (!state.connected) {
    const connectSection = node("section", "panel connect-panel");
    connectSection.append(node("div", "eyebrow", "GET STARTED"));
    connectSection.append(node("h2", "panel-title", "Launch Live Demo or Connect Production Server"));
    connectSection.append(node("p", "muted", "Explore the isolated 160-product Live Demo without a token, or paste a production Bearer JWT."));
    if (state.error) connectSection.append(node("div", "notice danger", state.error));
    const actions = node("div", "top-actions");
    actions.append(button(state.connecting ? "Connecting…" : "Connect Production Token", "button subtle", showConnectDialog));
    actions.append(button(state.connecting ? "Starting…" : "Launch Live Demo", "button primary button-live", () => connectDemo()));
    connectSection.append(actions);
    page.append(connectSection);
  }

  page.append(connectionGuide());
  return page;
}

function renderDemo(): HTMLElement {
  const page = node("div", "page");
  page.append(pageHeading("Live Demo Mode", "Isolated demo environment with 160+ products, full CRUD, CSV export, AI fallback, and MCP Explorer."));

  const banner = node("section", "panel demo-banner");
  banner.append(node("span", "demo-badge", "ISOLATED DEMO ENVIRONMENT"));
  banner.append(node("h2", "panel-title", state.mode === "demo" && state.connected ? "Live Demo session is active (no Bearer token required)" : "Start Live Demo without credentials"));
  banner.append(node("p", "muted", "All demo records live in an isolated Durable Object SQLite store (stockroom-demo) and never read from or write to production Hyperdrive/Postgres."));
  const bannerActions = node("div", "action-group");
  if (state.mode === "demo" && state.connected) {
    bannerActions.append(button("Reset Demo Dataset", "button secondary", resetDemoData));
    bannerActions.append(button("Open Demo MCP Explorer", "button primary", () => navigate("mcp-tools")));
    bannerActions.append(button("Open AI Assistant", "button secondary", () => navigate("ai-assistant")));
  } else {
    bannerActions.append(button(state.connecting ? "Starting demo…" : "Start Live Demo", "button primary button-live", () => connectDemo(true)));
  }
  banner.append(bannerActions);
  if (state.error) banner.append(node("div", "notice danger", state.error));
  page.append(banner);

  const modules = node("div", "catalog-grid");
  const capabilities: Array<[string, string, string, () => void]> = [
    ["160+ Product Catalog", "Search, filter by 16 categories, sort, paginate, select stock, add/edit/delete demo items.", "demo_list_products", () => navigate("inventory")],
    ["Sales & Orders", "Persisted demo orders that atomically decrement demo stock and create invoices.", "demo_create_order", () => navigate("sales")],
    ["Customers & CRM", "Isolated demo customer directory across VIP, Regular, and New segments.", "demo_list_customers", () => navigate("customers")],
    ["Suppliers & POs", "Create purchase orders and mark received to replenish demo stock.", "demo_list_suppliers", () => navigate("suppliers")],
    ["Finance & Invoices", "Track Paid, Pending, and Overdue invoices with real KPI totals.", "demo_list_invoices", () => navigate("finance")],
    ["AI Business Assistant", "Built-in local assistant answers questions from real demo data without an API key.", "demo_get_sales_summary", () => navigate("ai-assistant")],
  ];
  for (const [title, description, toolName, onOpen] of capabilities) {
    const card = node("article", "panel catalog-card");
    card.append(node("div", "eyebrow", "ACTIVE · DEMO DATA"));
    card.append(node("h3", "panel-title", title));
    card.append(node("p", "muted small", description));
    const cardBtns = node("div", "action-group");
    cardBtns.append(button("Open Module", "button primary small", onOpen));
    if (state.mode === "demo" && state.connected && state.tools.some((t) => t.name === toolName)) {
      cardBtns.append(button("Test Tool", "button secondary small", () => {
        state.selectedTool = toolName;
        state.detail = undefined;
        state.error = undefined;
        navigate("mcp-tools");
      }));
    }
    card.append(cardBtns);
    modules.append(card);
  }
  page.append(modules);
  return page;
}

function openModal(titleText: string, buildBody: (body: HTMLElement, close: () => void) => void): void {
  const overlay = node("div", "dialog-overlay");
  const dialog = node("section", "dialog");
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  const header = node("div", "dialog-header");
  header.append(node("h2", "dialog-title", titleText));
  const close = () => overlay.remove();
  const closeBtn = button("×", "dialog-close", close);
  closeBtn.setAttribute("aria-label", "Close dialog");
  header.append(closeBtn);
  dialog.append(header);
  const body = node("div", "dialog-padding");
  buildBody(body, close);
  dialog.append(body);
  overlay.append(dialog);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  document.body.append(overlay);
}

function buildSalesChartSvg(rows: Array<{ label: string; total: number }>): HTMLElement {
  const wrap = node("div", "chart-wrap");
  if (!rows.length) {
    wrap.append(node("div", "empty-state", "No monthly sales points available."));
    return wrap;
  }
  const maxTotal = Math.max(1, ...rows.map((r) => r.total));
  const points = rows
    .map((r, i) => `${80 + i * (660 / Math.max(1, rows.length - 1))},${250 - (r.total / maxTotal) * 190}`)
    .join(" ");
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("class", "chart");
  svg.setAttribute("viewBox", "0 0 800 300");

  const axis = document.createElementNS(svgNS, "line");
  axis.setAttribute("x1", "60");
  axis.setAttribute("y1", "250");
  axis.setAttribute("x2", "760");
  axis.setAttribute("y2", "250");
  axis.setAttribute("stroke", "var(--border)");
  svg.append(axis);

  if (rows.length > 1) {
    const poly = document.createElementNS(svgNS, "polyline");
    poly.setAttribute("fill", "none");
    poly.setAttribute("stroke", "var(--accent)");
    poly.setAttribute("stroke-width", "3");
    poly.setAttribute("points", points);
    svg.append(poly);
  }

  rows.forEach((r, i) => {
    const x = 80 + i * (660 / Math.max(1, rows.length - 1));
    const y = 250 - (r.total / maxTotal) * 190;
    const circle = document.createElementNS(svgNS, "circle");
    circle.setAttribute("cx", String(x));
    circle.setAttribute("cy", String(y));
    circle.setAttribute("r", "5");
    circle.setAttribute("fill", "var(--accent)");
    svg.append(circle);

    const lbl = document.createElementNS(svgNS, "text");
    lbl.setAttribute("class", "chart-text");
    lbl.setAttribute("x", String(x));
    lbl.setAttribute("y", "275");
    lbl.setAttribute("text-anchor", "middle");
    lbl.textContent = r.label;
    svg.append(lbl);

    const val = document.createElementNS(svgNS, "text");
    val.setAttribute("class", "chart-text");
    val.setAttribute("x", String(x));
    val.setAttribute("y", String(y - 10));
    val.setAttribute("text-anchor", "middle");
    val.setAttribute("font-weight", "700");
    val.setAttribute("fill", "var(--ink)");
    val.textContent = `$${formatNumber(r.total)}`;
    svg.append(val);
  });

  wrap.append(svg);
  return wrap;
}

function renderSales(): HTMLElement {
  const page = node("div", "page");
  page.append(pageHeading("Sales & Orders", "Filter orders, create new demo orders with stock deduction, and export real CSV reports."));

  const filtered = state.ordersData.filter((o) => {
    const statusOk = state.orderStatusFilter === "all" || (o.status ?? "").toLowerCase() === state.orderStatusFilter.toLowerCase();
    const q = state.orderSearch.trim().toLowerCase();
    const searchOk = !q || `${o.orderId} ${o.customer} ${o.channel ?? ""} ${o.status ?? ""}`.toLowerCase().includes(q);
    return statusOk && searchOk;
  });

  const toolbar = node("div", "toolbar");
  const searchWrap = node("div", "search-wrap");
  searchWrap.append(node("span", "search-icon", "🔍"));
  const searchInput = node("input", "form-input");
  searchInput.placeholder = "Search orders by ID, customer, channel...";
  searchInput.type = "search";
  searchInput.value = state.orderSearch;
  searchInput.addEventListener("input", () => {
    state.orderSearch = searchInput.value;
    updateTable();
  });
  searchWrap.append(searchInput);
  toolbar.append(searchWrap);

  const filterSelect = node("select", "filter-select");
  for (const [val, label] of [["all", "All Statuses"], ["Completed", "Completed"], ["Pending", "Pending"], ["Draft", "Draft"], ["Overdue", "Overdue"]]) {
    const opt = node("option", undefined, label);
    opt.value = val;
    if (state.orderStatusFilter === val) opt.selected = true;
    filterSelect.append(opt);
  }
  filterSelect.addEventListener("change", () => {
    state.orderStatusFilter = filterSelect.value;
    updateTable();
  });
  toolbar.append(filterSelect);

  toolbar.append(button("Clear", "button secondary small", () => {
    state.orderSearch = "";
    state.orderStatusFilter = "all";
    render();
  }));

  if (state.mode === "demo" && state.connected) {
    toolbar.append(button("+ New Demo Order", "button primary", openCreateOrderModal));
  }
  toolbar.append(button("Export Orders CSV", "button secondary", () => {
    const rows = getFilteredOrders().map((o) => [o.orderId, o.customer, o.status ?? "", o.channel ?? "", o.total, o.date ?? "", o.items ?? 0]);
    const res = downloadCsv("stockroom-orders.csv", ["Order ID", "Customer", "Status", "Channel", "Total (USD)", "Date", "Items"], rows);
    showToast(res.ok ? `Exported ${res.rowCount} order(s) to CSV.` : res.error, res.ok ? "success" : "error");
  }));
  page.append(toolbar);

  const tableWrap = node("div", "table-panel table-wrap");
  const getFilteredOrders = () => state.ordersData.filter((o) => {
    const statusOk = state.orderStatusFilter === "all" || (o.status ?? "").toLowerCase() === state.orderStatusFilter.toLowerCase();
    const q = state.orderSearch.trim().toLowerCase();
    const searchOk = !q || `${o.orderId} ${o.customer} ${o.channel ?? ""} ${o.status ?? ""}`.toLowerCase().includes(q);
    return statusOk && searchOk;
  });

  const updateTable = () => {
    tableWrap.replaceChildren();
    const current = getFilteredOrders();
    const table = node("table", "data");
    const thead = node("thead");
    const hr = node("tr");
    for (const h of ["Order ID", "Customer", "Channel", "Status", "Total", "Date", "Items"]) hr.append(node("th", undefined, h));
    thead.append(hr);
    table.append(thead);
    const tbody = node("tbody");
    if (!current.length) {
      const tr = node("tr");
      const td = node("td", undefined, state.connected ? "No orders match the current search/filter." : "Not connected. Launch Live Demo or connect a server.");
      td.colSpan = 7;
      td.style.textAlign = "center";
      td.style.padding = "36px";
      tr.append(td);
      tbody.append(tr);
    } else {
      for (const order of current) {
        const tr = node("tr");
        tr.append(node("td", "cell-mono", order.orderId));
        tr.append(node("td", undefined, order.customer));
        tr.append(node("td", undefined, order.channel ?? "Direct"));
        const statusTd = node("td");
        const st = (order.status ?? "Draft").toLowerCase();
        statusTd.append(node("span", `status-pill ${st === "completed" ? "complete" : st === "pending" ? "pending" : st === "overdue" ? "overdue" : "draft"}`, order.status ?? "Draft"));
        tr.append(statusTd);
        tr.append(node("td", "cell-mono", formatCurrency(order.total ?? 0)));
        tr.append(node("td", undefined, formatDate(order.date ?? "")));
        tr.append(node("td", undefined, String(order.items ?? 0)));
        tbody.append(tr);
      }
    }
    table.append(tbody);
    tableWrap.append(table);
  };
  updateTable();
  page.append(tableWrap);

  const chartRows = state.overview?.salesSummary.byMonth ?? [];
  if (chartRows.length) {
    const chartSection = node("section", "panel chart-panel");
    chartSection.append(node("h2", "panel-title", "Sales Revenue Trend"));
    chartSection.append(buildSalesChartSvg(chartRows));
    page.append(chartSection);
  }

  void filtered;
  return page;
}

function openCreateOrderModal(): void {
  openModal("Create Demo Order", (body, close) => {
    const form = node("form", "schema-form");
    const custSelect = node("select", "form-input");
    for (const c of state.customersData) {
      const opt = node("option", undefined, `${c.name} (${c.city})`);
      opt.value = c.id;
      custSelect.append(opt);
    }
    const prodSelect = node("select", "form-input");
    const inStock = state.products.filter((p) => p.stockQuantity > 0);
    for (const p of inStock.slice(0, 60)) {
      const opt = node("option", undefined, `${p.sku} — ${p.name} ($${p.unitPrice.toFixed(2)}, ${p.stockQuantity} in stock)`);
      opt.value = p.sku;
      prodSelect.append(opt);
    }
    const qtyInput = node("input", "form-input");
    qtyInput.type = "number";
    qtyInput.min = "1";
    qtyInput.max = "100";
    qtyInput.value = "2";
    const channelSelect = node("select", "form-input");
    for (const ch of ["Direct", "Online", "Partner", "Retail"]) channelSelect.append(node("option", undefined, ch));
    const statusSelect = node("select", "form-input");
    for (const st of ["Completed", "Pending", "Draft"]) statusSelect.append(node("option", undefined, st));

    const addField = (lbl: string, el: HTMLElement) => {
      const f = node("div", "form-field");
      f.append(node("label", "form-label", lbl), el);
      form.append(f);
    };
    addField("Customer *", custSelect);
    addField("Product (from loaded catalog) *", prodSelect);
    addField("Quantity *", qtyInput);
    addField("Channel", channelSelect);
    addField("Order Status", statusSelect);

    const err = node("p", "form-error");
    const submit = node("button", "button primary", "Create Demo Order");
    submit.type = "submit";
    form.append(err, submit);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      err.textContent = "";
      const quantity = Number(qtyInput.value);
      if (!custSelect.value || !prodSelect.value || !Number.isInteger(quantity) || quantity < 1) {
        err.textContent = "Choose a customer, product, and valid positive quantity.";
        return;
      }
      submit.disabled = true;
      try {
        const res = await demoApi<{ order: OrderItem }>("/orders", {
          method: "POST",
          body: JSON.stringify({
            customerId: custSelect.value,
            channel: channelSelect.value,
            status: statusSelect.value,
            lines: [{ sku: prodSelect.value, quantity }],
          }),
        });
        await loadWorkspaceData();
        close();
        showToast(`Created ${res.order.orderId} (${formatCurrency(res.order.total)}) and updated demo stock.`, "success");
        render();
      } catch (error) {
        err.textContent = error instanceof Error ? error.message : "Could not create order.";
      } finally {
        submit.disabled = false;
      }
    });
    body.append(form);
  });
}

function openProductFormModal(existing?: ProductItem): void {
  openModal(existing ? `Edit Demo Product · ${existing.sku}` : "Add New Demo Product", (body, close) => {
    const form = node("form", "schema-form");
    const grid = node("div", "form-grid");
    const mkInput = (val: string | number, type = "text", step?: string) => {
      const i = node("input", "form-input");
      i.type = type;
      if (step) i.step = step;
      i.value = String(val);
      return i;
    };
    const nameInput = mkInput(existing?.name ?? "");
    const skuInput = mkInput(existing?.sku ?? `DEMO-NEW-${String(Math.floor(100 + Math.random() * 899))}`);
    const catSelect = node("select", "form-input");
    const cats = state.productCategories.length ? state.productCategories : ["Electronics", "Office Supplies"];
    for (const c of cats) {
      const o = node("option", undefined, c);
      o.value = c;
      if (existing?.category === c) o.selected = true;
      catSelect.append(o);
    }
    const supplierSelect = node("select", "form-input");
    const supNames = state.suppliersData.length ? state.suppliersData.map((s) => s.name) : ["DEMO · Northstar Electronics Co."];
    for (const s of supNames) {
      const o = node("option", undefined, s);
      o.value = s;
      if (existing?.supplier === s) o.selected = true;
      supplierSelect.append(o);
    }
    const unitPriceInput = mkInput(existing?.unitPrice ?? 29.99, "number", "0.01");
    const costPriceInput = mkInput(existing?.costPrice ?? 14.50, "number", "0.01");
    const stockInput = mkInput(existing?.stockQuantity ?? 20, "number", "1");
    const minStockInput = mkInput(existing?.minStockLevel ?? 8, "number", "1");
    const descInput = node("textarea", "input");
    descInput.value = existing?.description ?? "Sample product added in Demo Mode.";
    const keepCheck = node("input", "checkbox");
    keepCheck.type = "checkbox";
    keepCheck.checked = existing?.selectedForStock ?? true;

    const add = (labelText: string, el: HTMLElement) => {
      const f = node("div", "form-field");
      f.append(node("label", "form-label", labelText), el);
      grid.append(f);
    };
    add("Product Name *", nameInput);
    add("SKU *", skuInput);
    add("Category *", catSelect);
    add("Supplier *", supplierSelect);
    add("Unit Price ($) *", unitPriceInput);
    add("Cost Price ($) *", costPriceInput);
    add("Current Stock Quantity *", stockInput);
    add("Minimum Stock Level *", minStockInput);
    form.append(grid);

    const descField = node("div", "form-field");
    descField.append(node("label", "form-label", "Description *"), descInput);
    form.append(descField);

    const keepRow = node("label", "field");
    keepRow.style.display = "flex";
    keepRow.style.alignItems = "center";
    keepRow.style.gap = "8px";
    keepRow.append(keepCheck, node("span", "field-label", "Select this product to keep in stock"));
    form.append(keepRow);

    const err = node("p", "form-error");
    const submit = node("button", "button primary", existing ? "Save Changes" : "Add Product");
    submit.type = "submit";
    form.append(err, submit);

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      err.textContent = "";
      const unitPrice = Number(unitPriceInput.value);
      const costPrice = Number(costPriceInput.value);
      const stockQuantity = Number(stockInput.value);
      const minStockLevel = Number(minStockInput.value);
      if (nameInput.value.trim().length < 2 || skuInput.value.trim().length < 3) {
        err.textContent = "Product name (2+ chars) and SKU (3+ chars) are required.";
        return;
      }
      if (!Number.isFinite(unitPrice) || unitPrice < 0 || !Number.isFinite(costPrice) || costPrice < 0) {
        err.textContent = "Prices must be valid non-negative numbers.";
        return;
      }
      if (!Number.isInteger(stockQuantity) || stockQuantity < 0 || !Number.isInteger(minStockLevel) || minStockLevel < 0) {
        err.textContent = "Stock and minimum stock must be non-negative whole numbers.";
        return;
      }
      submit.disabled = true;
      try {
        const payload = {
          name: nameInput.value.trim(),
          sku: skuInput.value.trim().toUpperCase(),
          category: catSelect.value,
          description: descInput.value.trim() || "Demo product",
          unitPrice,
          costPrice,
          stockQuantity,
          minStockLevel,
          supplier: supplierSelect.value,
          selectedForStock: keepCheck.checked,
        };
        if (existing) {
          await demoApi(`/products/${encodeURIComponent(existing.id)}`, { method: "PATCH", body: JSON.stringify(payload) });
          showToast(`Updated ${payload.sku} in demo catalog.`, "success");
        } else {
          await demoApi("/products", { method: "POST", body: JSON.stringify(payload) });
          showToast(`Added ${payload.sku} to demo catalog.`, "success");
        }
        await loadWorkspaceData();
        close();
        render();
      } catch (error) {
        err.textContent = error instanceof Error ? error.message : "Failed to save product.";
      } finally {
        submit.disabled = false;
      }
    });
    body.append(form);
  });
}

function openProductDetailsModal(product: ProductItem): void {
  openModal(`${product.name} · ${product.sku}`, (body, close) => {
    const badges = node("div", "badge-row");
    badges.append(node("span", "mini-badge demo", "DEMO RECORD"));
    badges.append(node("span", `status-pill ${stockBadgeClass(product.stockStatus)}`, stockBadgeLabel(product.stockStatus)));
    if (product.selectedForStock) badges.append(node("span", "mini-badge", "★ Keep in Stock"));
    body.append(badges);

    body.append(node("p", "muted", product.description));

    const grid = node("div", "detail-grid");
    const margin = product.unitPrice > 0 ? (((product.unitPrice - product.costPrice) / product.unitPrice) * 100).toFixed(1) : "0.0";
    const stats: Array<[string, string]> = [
      ["Product ID", product.id],
      ["SKU", product.sku],
      ["Category", product.category],
      ["Supplier", product.supplier],
      ["Unit Price", formatCurrency(product.unitPrice)],
      ["Cost Price (Margin)", `${formatCurrency(product.costPrice)} (${margin}%)`],
      ["Current Stock", `${product.stockQuantity} units`],
      ["Min Stock Level", `${product.minStockLevel} units`],
      ["Created Date", formatDate(product.createdAt)],
      ["Keep in Stock", product.selectedForStock ? "Selected" : "Not selected"],
    ];
    for (const [label, value] of stats) {
      const box = node("div", "detail-stat");
      box.append(node("span", undefined, label), node("strong", undefined, value));
      grid.append(box);
    }
    body.append(grid);

    const stockForm = node("form", "schema-form");
    stockForm.append(node("h4", "panel-title", "Adjust Stock & Minimum Level"));
    const formGrid = node("div", "form-grid");
    const stockInput = node("input", "form-input");
    stockInput.type = "number";
    stockInput.min = "0";
    stockInput.value = String(product.stockQuantity);
    const minInput = node("input", "form-input");
    minInput.type = "number";
    minInput.min = "0";
    minInput.value = String(product.minStockLevel);
    const f1 = node("div", "form-field");
    f1.append(node("label", "form-label", "Stock Quantity"), stockInput);
    const f2 = node("div", "form-field");
    f2.append(node("label", "form-label", "Minimum Stock Level"), minInput);
    formGrid.append(f1, f2);
    stockForm.append(formGrid);

    const keepToggle = node("input", "checkbox");
    keepToggle.type = "checkbox";
    keepToggle.checked = product.selectedForStock;
    const keepLabel = node("label", "field");
    keepLabel.style.display = "flex";
    keepLabel.style.alignItems = "center";
    keepLabel.style.gap = "8px";
    keepLabel.append(keepToggle, node("span", "field-label", "Select to keep in stock"));
    stockForm.append(keepLabel);

    const actions = node("div", "action-group");
    const saveBtn = node("button", "button primary", "Save Stock Update");
    saveBtn.type = "submit";
    actions.append(saveBtn);
    actions.append(button("Edit Full Details", "button secondary", () => {
      close();
      openProductFormModal(product);
    }));
    actions.append(button("Delete Demo Product", "button danger", async () => {
      if (!window.confirm(`Delete demo product "${product.name}" (${product.sku})?`)) return;
      try {
        await demoApi(`/products/${encodeURIComponent(product.id)}`, { method: "DELETE" });
        state.checkedProductIds.delete(product.id);
        await loadWorkspaceData();
        close();
        showToast(`Deleted ${product.sku}.`, "info");
        render();
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Delete failed.", "error");
      }
    }));
    stockForm.append(actions);

    stockForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const stockQuantity = Number(stockInput.value);
      const minStockLevel = Number(minInput.value);
      if (!Number.isInteger(stockQuantity) || stockQuantity < 0 || !Number.isInteger(minStockLevel) || minStockLevel < 0) {
        showToast("Stock and minimum level must be non-negative whole numbers.", "error");
        return;
      }
      saveBtn.disabled = true;
      try {
        await demoApi(`/products/${encodeURIComponent(product.id)}`, {
          method: "PATCH",
          body: JSON.stringify({ stockQuantity, minStockLevel, selectedForStock: keepToggle.checked }),
        });
        await loadWorkspaceData();
        close();
        showToast(`Updated stock for ${product.sku} to ${stockQuantity}.`, "success");
        render();
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Update failed.", "error");
      } finally {
        saveBtn.disabled = false;
      }
    });
    body.append(stockForm);
  });
}

function openCreatePoModal(defaultSku?: string): void {
  openModal("Create Demo Purchase Order", (body, close) => {
    const form = node("form", "schema-form");
    const supSelect = node("select", "form-input");
    for (const s of state.suppliersData) {
      const opt = node("option", undefined, `${s.name} (${s.leadTimeDays}d lead)`);
      opt.value = s.id;
      supSelect.append(opt);
    }
    const skuInput = node("input", "form-input");
    const candidate = defaultSku || state.products.find((p) => p.stockStatus !== "in_stock")?.sku || state.products[0]?.sku || "DEMO-ELC-001";
    skuInput.value = candidate;
    skuInput.placeholder = "e.g. DEMO-ELC-003";
    const qtyInput = node("input", "form-input");
    qtyInput.type = "number";
    qtyInput.min = "1";
    qtyInput.max = "10000";
    qtyInput.value = "25";

    const f1 = node("div", "form-field");
    f1.append(node("label", "form-label", "Supplier *"), supSelect);
    const f2 = node("div", "form-field");
    f2.append(node("label", "form-label", "Product SKU *"), skuInput);
    const f3 = node("div", "form-field");
    f3.append(node("label", "form-label", "Order Quantity *"), qtyInput);
    form.append(f1, f2, f3);

    const err = node("p", "form-error");
    const submit = node("button", "button primary", "Create Purchase Order");
    submit.type = "submit";
    form.append(err, submit);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      err.textContent = "";
      const quantity = Number(qtyInput.value);
      if (!supSelect.value || !skuInput.value.trim() || !Number.isInteger(quantity) || quantity < 1) {
        err.textContent = "Supplier, SKU, and positive quantity are required.";
        return;
      }
      submit.disabled = true;
      try {
        const res = await demoApi<{ purchaseOrder: PurchaseOrderItem }>("/purchase-orders", {
          method: "POST",
          body: JSON.stringify({ supplierId: supSelect.value, sku: skuInput.value.trim(), quantity, status: "Ordered" }),
        });
        await loadWorkspaceData();
        close();
        showToast(`Created ${res.purchaseOrder.poNumber} for ${res.purchaseOrder.sku}.`, "success");
        render();
      } catch (error) {
        err.textContent = error instanceof Error ? error.message : "Could not create purchase order.";
      } finally {
        submit.disabled = false;
      }
    });
    body.append(form);
  });
}

let searchDebounceTimer: number | undefined;

function renderInventory(): HTMLElement {
  const page = node("div", "page");
  page.append(pageHeading("Inventory & Products", "Searchable 160+ product catalog across 16 categories with live stock updates and CSV export."));

  const ps = state.overview?.productsSummary;
  if (ps) {
    const kpi = node("section", "kpi-grid");
    kpi.append(renderKpiCard("Catalog SKUs", formatNumber(ps.totalProducts), `${formatNumber(ps.totalUnits)} total units`, true));
    kpi.append(renderKpiCard("In Stock", formatNumber(ps.inStockCount), `${ps.selectedCount} selected to keep in stock`, true));
    kpi.append(renderKpiCard("Low Stock", formatNumber(ps.lowStockCount), "At or below min level", ps.lowStockCount === 0));
    kpi.append(renderKpiCard("Out of Stock", formatNumber(ps.outOfStockCount), `Retail value ${formatCurrency(ps.totalInventoryValue)}`, ps.outOfStockCount === 0));
    page.append(kpi);
  }

  const toolbar = node("div", "toolbar");
  const searchWrap = node("div", "search-wrap");
  searchWrap.append(node("span", "search-icon", "🔍"));
  const searchInput = node("input", "form-input");
  searchInput.id = "inventory-search-input";
  searchInput.placeholder = "Search all 160+ products by name, SKU, or category...";
  searchInput.type = "search";
  searchInput.value = state.productSearch;
  searchInput.addEventListener("input", () => {
    state.productSearch = searchInput.value;
    state.productsPage = 1;
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = window.setTimeout(async () => {
      const pos = searchInput.selectionStart;
      await loadProductsPage();
      render();
      const el = document.querySelector<HTMLInputElement>("#inventory-search-input");
      if (el) {
        el.focus();
        if (pos !== null) el.setSelectionRange(pos, pos);
      }
    }, 180);
  });
  searchWrap.append(searchInput);
  toolbar.append(searchWrap);

  const catSelect = node("select", "filter-select");
  const allCatOpt = node("option", undefined, "All Categories");
  allCatOpt.value = "all";
  catSelect.append(allCatOpt);
  for (const cat of state.productCategories) {
    const opt = node("option", undefined, cat);
    opt.value = cat;
    if (state.productCategoryFilter === cat) opt.selected = true;
    catSelect.append(opt);
  }
  catSelect.addEventListener("change", async () => {
    state.productCategoryFilter = catSelect.value;
    state.productsPage = 1;
    await loadProductsPage();
    render();
  });
  toolbar.append(catSelect);

  const statusSelect = node("select", "filter-select");
  for (const [val, lbl] of [
    ["all", "All Stock Statuses"],
    ["in_stock", "In Stock"],
    ["low_stock", "Low Stock"],
    ["out_of_stock", "Out of Stock"],
    ["selected", "Selected to Keep in Stock"],
  ]) {
    const opt = node("option", undefined, lbl);
    opt.value = val;
    if (state.productStockFilter === val) opt.selected = true;
    statusSelect.append(opt);
  }
  statusSelect.addEventListener("change", async () => {
    state.productStockFilter = statusSelect.value;
    state.productsPage = 1;
    await loadProductsPage();
    render();
  });
  toolbar.append(statusSelect);

  const sortSelect = node("select", "filter-select");
  for (const [val, lbl] of [
    ["name:asc", "Sort: Name (A–Z)"],
    ["name:desc", "Sort: Name (Z–A)"],
    ["sku:asc", "Sort: SKU"],
    ["category:asc", "Sort: Category"],
    ["stockQuantity:asc", "Sort: Stock (Low–High)"],
    ["stockQuantity:desc", "Sort: Stock (High–Low)"],
    ["unitPrice:desc", "Sort: Price (High–Low)"],
    ["unitPrice:asc", "Sort: Price (Low–High)"],
  ]) {
    const opt = node("option", undefined, lbl);
    opt.value = val;
    if (`${state.productSortBy}:${state.productSortDir}` === val) opt.selected = true;
    sortSelect.append(opt);
  }
  sortSelect.addEventListener("change", async () => {
    const [by, dir] = sortSelect.value.split(":");
    state.productSortBy = by || "name";
    state.productSortDir = dir === "desc" ? "desc" : "asc";
    state.productsPage = 1;
    await loadProductsPage();
    render();
  });
  toolbar.append(sortSelect);

  toolbar.append(button("Clear Filters", "button secondary small", async () => {
    state.productSearch = "";
    state.productCategoryFilter = "all";
    state.productStockFilter = "all";
    state.productSortBy = "name";
    state.productSortDir = "asc";
    state.productsPage = 1;
    await loadProductsPage();
    render();
  }));
  page.append(toolbar);

  const actionBar = node("div", "toolbar");
  if (state.mode === "demo" && state.connected) {
    actionBar.append(button("+ Add Product", "button primary", () => openProductFormModal()));
    actionBar.append(button("Reorder / New PO", "button secondary", () => openCreatePoModal()));
    if (state.checkedProductIds.size > 0) {
      actionBar.append(button(`Keep Selected in Stock (${state.checkedProductIds.size})`, "button secondary", async () => {
        await demoApi("/products/bulk-select", {
          method: "POST",
          body: JSON.stringify({ ids: [...state.checkedProductIds], selectedForStock: true }),
        });
        await loadWorkspaceData();
        showToast(`Marked ${state.checkedProductIds.size} product(s) to keep in stock.`, "success");
        render();
      }));
    }
  }

  const exportCsvProducts = async (mode: "all" | "filtered" | "selected" | "low") => {
    try {
      let items: ProductItem[] = [];
      let filename = "stockroom-products.csv";
      if (mode === "selected") {
        if (state.checkedProductIds.size === 0) {
          showToast("Select one or more products using the checkboxes first.", "error");
          return;
        }
        const allRes = await demoApi<{ products: ProductItem[] }>("/products?pageSize=500");
        items = allRes.products.filter((p) => state.checkedProductIds.has(p.id));
        filename = "stockroom-selected-products.csv";
      } else if (mode === "all") {
        const allRes = await demoApi<{ products: ProductItem[] }>("/products?pageSize=500");
        items = allRes.products;
        filename = "stockroom-all-products.csv";
      } else if (mode === "low") {
        const allRes = await demoApi<{ products: ProductItem[] }>("/products?pageSize=500");
        items = allRes.products.filter((p) => p.stockStatus !== "in_stock");
        filename = "stockroom-low-stock-inventory.csv";
      } else {
        const params = new URLSearchParams({
          pageSize: "500",
          sortBy: state.productSortBy,
          sortDir: state.productSortDir,
        });
        if (state.productSearch.trim()) params.set("search", state.productSearch.trim());
        if (state.productCategoryFilter !== "all") params.set("category", state.productCategoryFilter);
        if (state.productStockFilter !== "all") params.set("stockStatus", state.productStockFilter);
        const filteredRes = await demoApi<{ products: ProductItem[] }>(`/products?${params.toString()}`);
        items = filteredRes.products;
        filename = "stockroom-filtered-products.csv";
      }
      const headers = ["Product ID", "SKU", "Product Name", "Category", "Description", "Unit Price", "Cost Price", "Stock Quantity", "Min Stock Level", "Stock Status", "Keep In Stock", "Supplier", "Created Date"];
      const rows = items.map((p) => [
        p.id, p.sku, p.name, p.category, p.description, p.unitPrice, p.costPrice, p.stockQuantity, p.minStockLevel, stockBadgeLabel(p.stockStatus), p.selectedForStock ? "Yes" : "No", p.supplier, p.createdAt,
      ]);
      const res = downloadCsv(filename, headers, rows);
      showToast(res.ok ? `Downloaded ${res.rowCount} product(s) to ${filename}.` : res.error, res.ok ? "success" : "error");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "CSV export failed.", "error");
    }
  };

  if (state.mode === "demo" && state.connected) {
    actionBar.append(button("Export All CSV", "button secondary small", () => exportCsvProducts("all")));
    actionBar.append(button("Export Filtered CSV", "button secondary small", () => exportCsvProducts("filtered")));
    actionBar.append(button(`Export Selected (${state.checkedProductIds.size})`, "button secondary small", () => exportCsvProducts("selected")));
    actionBar.append(button("Export Low/Out Stock CSV", "button secondary small", () => exportCsvProducts("low")));
  }
  page.append(actionBar);

  const tableWrap = node("div", "table-panel table-wrap");
  const table = node("table", "data");
  const thead = node("thead");
  const hr = node("tr");
  const checkAllTh = node("th");
  const checkAll = node("input", "checkbox");
  checkAll.type = "checkbox";
  checkAll.title = "Select all visible products";
  checkAll.checked = state.products.length > 0 && state.products.every((p) => state.checkedProductIds.has(p.id));
  checkAll.addEventListener("change", () => {
    for (const p of state.products) {
      if (checkAll.checked) state.checkedProductIds.add(p.id);
      else state.checkedProductIds.delete(p.id);
    }
    render();
  });
  checkAllTh.append(checkAll);
  hr.append(checkAllTh);
  for (const h of ["SKU", "Product", "Category", "Stock", "Min", "Status", "Unit Price", "Keep", "Actions"]) {
    hr.append(node("th", undefined, h));
  }
  thead.append(hr);
  table.append(thead);

  const tbody = node("tbody");
  if (!state.products.length) {
    const tr = node("tr");
    const td = node("td", undefined, state.connected ? "No products match your search or filters. Clear filters to view the 160+ demo catalog." : "Connect to server or launch Live Demo.");
    td.colSpan = 10;
    td.style.textAlign = "center";
    td.style.padding = "38px";
    tr.append(td);
    tbody.append(tr);
  } else {
    for (const p of state.products) {
      const tr = node("tr");
      const cbTd = node("td");
      const cb = node("input", "checkbox");
      cb.type = "checkbox";
      cb.checked = state.checkedProductIds.has(p.id);
      cb.addEventListener("change", () => {
        if (cb.checked) state.checkedProductIds.add(p.id);
        else state.checkedProductIds.delete(p.id);
        render();
      });
      cbTd.append(cb);
      tr.append(cbTd);

      tr.append(node("td", "cell-mono", p.sku));

      const nameTd = node("td");
      const nameBtn = button(p.name, "cell-link", () => openProductDetailsModal(p));
      nameBtn.style.textAlign = "left";
      nameTd.append(nameBtn);
      tr.append(nameTd);

      tr.append(node("td", undefined, p.category));

      const stockTd = node("td");
      const stepper = node("div", "stock-stepper");
      const minus = node("button", undefined, "−");
      minus.type = "button";
      minus.disabled = p.stockQuantity <= 0;
      minus.addEventListener("click", async () => {
        await demoApi(`/products/${encodeURIComponent(p.id)}`, { method: "PATCH", body: JSON.stringify({ stockDelta: -1 }) });
        await loadWorkspaceData();
        render();
      });
      const qtySpan = node("strong", "cell-mono", String(p.stockQuantity));
      const plus = node("button", undefined, "+");
      plus.type = "button";
      plus.addEventListener("click", async () => {
        await demoApi(`/products/${encodeURIComponent(p.id)}`, { method: "PATCH", body: JSON.stringify({ stockDelta: 1 }) });
        await loadWorkspaceData();
        render();
      });
      stepper.append(minus, qtySpan, plus);
      stockTd.append(stepper);
      tr.append(stockTd);

      tr.append(node("td", "cell-mono", String(p.minStockLevel)));

      const statusTd = node("td");
      statusTd.append(node("span", `status-pill ${stockBadgeClass(p.stockStatus)}`, stockBadgeLabel(p.stockStatus)));
      tr.append(statusTd);

      tr.append(node("td", "cell-mono", formatCurrency(p.unitPrice)));

      const keepTd = node("td");
      const keepBtn = button(p.selectedForStock ? "★ Kept" : "☆ Select", `button small ${p.selectedForStock ? "primary" : "secondary"}`, async () => {
        await demoApi(`/products/${encodeURIComponent(p.id)}`, { method: "PATCH", body: JSON.stringify({ selectedForStock: !p.selectedForStock }) });
        await loadWorkspaceData();
        render();
      });
      keepTd.append(keepBtn);
      tr.append(keepTd);

      const actTd = node("td");
      const acts = node("div", "row-actions");
      acts.append(button("Details", "button secondary small", () => openProductDetailsModal(p)));
      acts.append(button("Edit", "button secondary small", () => openProductFormModal(p)));
      acts.append(button("Delete", "button danger small", async () => {
        if (!window.confirm(`Delete demo product "${p.name}" (${p.sku})?`)) return;
        await demoApi(`/products/${encodeURIComponent(p.id)}`, { method: "DELETE" });
        state.checkedProductIds.delete(p.id);
        await loadWorkspaceData();
        showToast(`Deleted ${p.sku}.`, "info");
        render();
      }));
      actTd.append(acts);
      tr.append(actTd);
      tbody.append(tr);
    }
  }
  table.append(tbody);
  tableWrap.append(table);
  page.append(tableWrap);

  const startNum = state.productsTotal === 0 ? 0 : (state.productsPage - 1) * state.productsPageSize + 1;
  const endNum = Math.min(state.productsTotal, state.productsPage * state.productsPageSize);
  const pagination = node("div", "pagination-bar");
  pagination.append(node("span", "muted small", `Showing ${startNum}–${endNum} of ${state.productsTotal} product(s) · Page ${state.productsPage} of ${state.productsTotalPages}`));
  const pBtns = node("div", "pagination-controls");
  const prevBtn = button("← Previous", "button secondary small", async () => {
    if (state.productsPage > 1) {
      state.productsPage--;
      await loadProductsPage();
      render();
    }
  });
  prevBtn.disabled = state.productsPage <= 1;
  const nextBtn = button("Next →", "button secondary small", async () => {
    if (state.productsPage < state.productsTotalPages) {
      state.productsPage++;
      await loadProductsPage();
      render();
    }
  });
  nextBtn.disabled = state.productsPage >= state.productsTotalPages;
  pBtns.append(prevBtn, nextBtn);
  pagination.append(pBtns);
  page.append(pagination);

  return page;
}

function renderCustomers(): HTMLElement {
  const page = node("div", "page");
  page.append(pageHeading("Customers & CRM", "Search accounts, filter by segment, add demo customers, and export CSV."));

  const getFiltered = () => state.customersData.filter((c) => {
    const segOk = state.customerSegmentFilter === "all" || c.segment.toLowerCase() === state.customerSegmentFilter.toLowerCase();
    const q = state.customerSearch.trim().toLowerCase();
    const searchOk = !q || `${c.name} ${c.email} ${c.city} ${c.segment}`.toLowerCase().includes(q);
    return segOk && searchOk;
  });

  const toolbar = node("div", "toolbar");
  const searchWrap = node("div", "search-wrap");
  searchWrap.append(node("span", "search-icon", "🔍"));
  const searchInput = node("input", "form-input");
  searchInput.placeholder = "Search customers by name, email, city...";
  searchInput.type = "search";
  searchInput.value = state.customerSearch;
  searchInput.addEventListener("input", () => {
    state.customerSearch = searchInput.value;
    updateTable();
  });
  searchWrap.append(searchInput);
  toolbar.append(searchWrap);

  const segSelect = node("select", "filter-select");
  for (const [val, lbl] of [["all", "All Segments"], ["VIP", "VIP"], ["Regular", "Regular"], ["New", "New"]]) {
    const opt = node("option", undefined, lbl);
    opt.value = val;
    if (state.customerSegmentFilter === val) opt.selected = true;
    segSelect.append(opt);
  }
  segSelect.addEventListener("change", () => {
    state.customerSegmentFilter = segSelect.value;
    updateTable();
  });
  toolbar.append(segSelect);

  toolbar.append(button("Clear", "button secondary small", () => {
    state.customerSearch = "";
    state.customerSegmentFilter = "all";
    render();
  }));

  if (state.mode === "demo" && state.connected) {
    toolbar.append(button("+ Add Customer", "button primary", () => {
      openModal("Add Demo Customer", (body, close) => {
        const form = node("form", "schema-form");
        const nameIn = node("input", "form-input");
        const emailIn = node("input", "form-input");
        emailIn.type = "email";
        const phoneIn = node("input", "form-input");
        phoneIn.value = "+1-555-0180";
        const cityIn = node("input", "form-input");
        const segIn = node("select", "form-input");
        for (const s of ["New", "Regular", "VIP"]) segIn.append(node("option", undefined, s));
        const addF = (l: string, el: HTMLElement) => {
          const f = node("div", "form-field");
          f.append(node("label", "form-label", l), el);
          form.append(f);
        };
        addF("Company / Customer Name *", nameIn);
        addF("Email *", emailIn);
        addF("Phone", phoneIn);
        addF("City *", cityIn);
        addF("Segment", segIn);
        const err = node("p", "form-error");
        const sub = node("button", "button primary", "Save Customer");
        sub.type = "submit";
        form.append(err, sub);
        form.addEventListener("submit", async (e) => {
          e.preventDefault();
          err.textContent = "";
          if (nameIn.value.trim().length < 2 || !emailIn.value.includes("@") || cityIn.value.trim().length < 2) {
            err.textContent = "Valid name, email, and city are required.";
            return;
          }
          sub.disabled = true;
          try {
            await demoApi("/customers", {
              method: "POST",
              body: JSON.stringify({
                name: nameIn.value.trim(),
                email: emailIn.value.trim(),
                phone: phoneIn.value.trim(),
                city: cityIn.value.trim(),
                segment: segIn.value,
              }),
            });
            await loadWorkspaceData();
            close();
            showToast("Added demo customer.", "success");
            render();
          } catch (error) {
            err.textContent = error instanceof Error ? error.message : "Failed to save customer.";
          } finally {
            sub.disabled = false;
          }
        });
        body.append(form);
      });
    }));
  }

  toolbar.append(button("Export Customers CSV", "button secondary", () => {
    const rows = getFiltered().map((c) => [c.id, c.name, c.email, c.phone, c.city, c.segment, c.ordersCount, c.totalSpent, c.lastOrderAt]);
    const res = downloadCsv("stockroom-customers.csv", ["ID", "Customer", "Email", "Phone", "City", "Segment", "Orders", "Total Spent", "Last Order"], rows);
    showToast(res.ok ? `Exported ${res.rowCount} customer(s).` : res.error, res.ok ? "success" : "error");
  }));
  page.append(toolbar);

  const tableWrap = node("div", "table-panel table-wrap");
  const updateTable = () => {
    tableWrap.replaceChildren();
    const list = getFiltered();
    const table = node("table", "data");
    const thead = node("thead");
    const hr = node("tr");
    for (const h of ["Customer", "Email", "City", "Segment", "Orders", "Total Spent", "Last Order"]) hr.append(node("th", undefined, h));
    thead.append(hr);
    table.append(thead);
    const tbody = node("tbody");
    if (!list.length) {
      const tr = node("tr");
      const td = node("td", undefined, state.connected ? "No matching customers." : "Connect to server or launch Live Demo.");
      td.colSpan = 7;
      td.style.textAlign = "center";
      td.style.padding = "36px";
      tr.append(td);
      tbody.append(tr);
    } else {
      for (const c of list) {
        const tr = node("tr");
        tr.append(node("td", undefined, c.name));
        tr.append(node("td", "cell-mono", c.email));
        tr.append(node("td", undefined, c.city));
        const segTd = node("td");
        segTd.append(node("span", `status-pill ${c.segment === "VIP" ? "complete" : c.segment === "Regular" ? "active" : "draft"}`, c.segment));
        tr.append(segTd);
        tr.append(node("td", undefined, String(c.ordersCount)));
        tr.append(node("td", "cell-mono", formatCurrency(c.totalSpent)));
        tr.append(node("td", undefined, formatDate(c.lastOrderAt)));
        tbody.append(tr);
      }
    }
    table.append(tbody);
    tableWrap.append(table);
  };
  updateTable();
  page.append(tableWrap);
  return page;
}

function renderSuppliers(): HTMLElement {
  const page = node("div", "page");
  page.append(pageHeading("Suppliers & Procurement", "Manage suppliers, create purchase orders, and receive stock into demo inventory."));

  const getFilteredSuppliers = () => state.suppliersData.filter((s) => {
    const q = state.supplierSearch.trim().toLowerCase();
    return !q || `${s.name} ${s.contact} ${s.email} ${s.category}`.toLowerCase().includes(q);
  });

  const toolbar = node("div", "toolbar");
  const searchWrap = node("div", "search-wrap");
  searchWrap.append(node("span", "search-icon", "🔍"));
  const searchInput = node("input", "form-input");
  searchInput.placeholder = "Search suppliers by name, contact, category...";
  searchInput.type = "search";
  searchInput.value = state.supplierSearch;
  searchInput.addEventListener("input", () => {
    state.supplierSearch = searchInput.value;
    updateSuppliersTable();
  });
  searchWrap.append(searchInput);
  toolbar.append(searchWrap);

  if (state.mode === "demo" && state.connected) {
    toolbar.append(button("+ New Purchase Order", "button primary", () => openCreatePoModal()));
  }
  toolbar.append(button("Export Suppliers CSV", "button secondary", () => {
    const rows = getFilteredSuppliers().map((s) => [s.id, s.name, s.contact, s.email, s.category, s.rating, s.status, s.leadTimeDays]);
    const res = downloadCsv("stockroom-suppliers.csv", ["ID", "Supplier", "Contact", "Email", "Category", "Rating", "Status", "Lead Time (Days)"], rows);
    showToast(res.ok ? `Exported ${res.rowCount} supplier(s).` : res.error, res.ok ? "success" : "error");
  }));
  page.append(toolbar);

  const supWrap = node("div", "table-panel table-wrap");
  const updateSuppliersTable = () => {
    supWrap.replaceChildren();
    const list = getFilteredSuppliers();
    const table = node("table", "data");
    const thead = node("thead");
    const hr = node("tr");
    for (const h of ["Supplier", "Contact", "Email", "Category", "Rating", "Status", "Lead Time"]) hr.append(node("th", undefined, h));
    thead.append(hr);
    table.append(thead);
    const tbody = node("tbody");
    if (!list.length) {
      const tr = node("tr");
      const td = node("td", undefined, "No matching suppliers.");
      td.colSpan = 7;
      td.style.textAlign = "center";
      td.style.padding = "32px";
      tr.append(td);
      tbody.append(tr);
    } else {
      for (const s of list) {
        const tr = node("tr");
        tr.append(node("td", undefined, s.name));
        tr.append(node("td", undefined, s.contact));
        tr.append(node("td", "cell-mono", s.email));
        tr.append(node("td", undefined, s.category));
        tr.append(node("td", undefined, `${s.rating.toFixed(1)} ★`));
        const stTd = node("td");
        stTd.append(node("span", `status-pill ${s.status === "Preferred" ? "complete" : s.status === "Active" ? "active" : "pending"}`, s.status));
        tr.append(stTd);
        tr.append(node("td", undefined, `${s.leadTimeDays} days`));
        tbody.append(tr);
      }
    }
    table.append(tbody);
    supWrap.append(table);
  };
  updateSuppliersTable();
  page.append(supWrap);

  const poHeading = node("div", "toolbar");
  poHeading.append(node("h2", "panel-title", "Purchase Orders"));
  poHeading.append(button("Export POs CSV", "button secondary small", () => {
    const rows = state.purchaseOrdersData.map((po) => [po.poNumber, po.supplierName, po.sku, po.productName, po.quantity, po.unitCost, po.totalCost, po.status, po.createdAt]);
    const res = downloadCsv("stockroom-purchase-orders.csv", ["PO Number", "Supplier", "SKU", "Product", "Quantity", "Unit Cost", "Total Cost", "Status", "Created"], rows);
    showToast(res.ok ? `Exported ${res.rowCount} purchase order(s).` : res.error, res.ok ? "success" : "error");
  }));
  page.append(poHeading);

  const poWrap = node("div", "table-panel table-wrap");
  const poTable = node("table", "data");
  const poHead = node("thead");
  const poHr = node("tr");
  for (const h of ["PO Number", "Supplier", "SKU", "Product", "Qty", "Total Cost", "Status", "Action"]) poHr.append(node("th", undefined, h));
  poHead.append(poHr);
  poTable.append(poHead);
  const poBody = node("tbody");
  if (!state.purchaseOrdersData.length) {
    const tr = node("tr");
    const td = node("td", undefined, "No purchase orders found.");
    td.colSpan = 8;
    td.style.textAlign = "center";
    td.style.padding = "32px";
    tr.append(td);
    poBody.append(tr);
  } else {
    for (const po of state.purchaseOrdersData) {
      const tr = node("tr");
      tr.append(node("td", "cell-mono", po.poNumber));
      tr.append(node("td", undefined, po.supplierName));
      tr.append(node("td", "cell-mono", po.sku));
      tr.append(node("td", undefined, po.productName));
      tr.append(node("td", "cell-mono", String(po.quantity)));
      tr.append(node("td", "cell-mono", formatCurrency(po.totalCost)));
      const stTd = node("td");
      stTd.append(node("span", `status-pill ${po.status === "Received" ? "complete" : po.status === "Ordered" ? "pending" : "draft"}`, po.status));
      tr.append(stTd);
      const actTd = node("td");
      if (po.status !== "Received") {
        actTd.append(button("Receive Stock", "button primary small", async () => {
          try {
            const res = await demoApi<{ addedQuantity: number; sku: string }>(`/purchase-orders/${encodeURIComponent(po.id)}/receive`, { method: "POST" });
            await loadWorkspaceData();
            showToast(`Received ${po.poNumber}: added +${res.addedQuantity} units to ${res.sku}.`, "success");
            render();
          } catch (error) {
            showToast(error instanceof Error ? error.message : "Could not receive PO.", "error");
          }
        }));
      } else {
        actTd.append(node("span", "muted small", "Stocked"));
      }
      tr.append(actTd);
      poBody.append(tr);
    }
  }
  poTable.append(poBody);
  poWrap.append(poTable);
  page.append(poWrap);
  return page;
}

function renderFinance(): HTMLElement {
  const page = node("div", "page");
  page.append(pageHeading("Finance & Invoices", "Track billing, mark invoices paid, and export financial records."));

  const sum = state.invoicesSummary ?? state.overview?.invoicesSummary;
  const kpiGrid = node("section", "kpi-grid");
  kpiGrid.append(renderKpiCard("Outstanding", formatCurrency(sum?.outstandingTotal ?? 0), `${(sum?.pendingCount ?? 0) + (sum?.overdueCount ?? 0)} open invoices`));
  kpiGrid.append(renderKpiCard("Paid Total", formatCurrency(sum?.paidTotal ?? 0), `${sum?.paidCount ?? 0} paid invoices`, true));
  kpiGrid.append(renderKpiCard("Overdue", formatCurrency(sum?.overdueTotal ?? 0), `${sum?.overdueCount ?? 0} overdue`, (sum?.overdueCount ?? 0) === 0));
  kpiGrid.append(renderKpiCard("Total Invoiced", formatCurrency(sum?.totalInvoiced ?? 0), "Demo ledger total", true));
  page.append(kpiGrid);

  const getFiltered = () => state.invoicesData.filter((inv) => {
    const stOk = state.invoiceStatusFilter === "all" || inv.status.toLowerCase() === state.invoiceStatusFilter.toLowerCase();
    const q = state.invoiceSearch.trim().toLowerCase();
    const qOk = !q || `${inv.invoiceNumber} ${inv.orderId} ${inv.customer} ${inv.status}`.toLowerCase().includes(q);
    return stOk && qOk;
  });

  const toolbar = node("div", "toolbar");
  const searchWrap = node("div", "search-wrap");
  searchWrap.append(node("span", "search-icon", "🔍"));
  const searchInput = node("input", "form-input");
  searchInput.placeholder = "Search invoices by number, order ID, customer...";
  searchInput.type = "search";
  searchInput.value = state.invoiceSearch;
  searchInput.addEventListener("input", () => {
    state.invoiceSearch = searchInput.value;
    updateTable();
  });
  searchWrap.append(searchInput);
  toolbar.append(searchWrap);

  const filterSelect = node("select", "filter-select");
  for (const [val, lbl] of [["all", "All Statuses"], ["Paid", "Paid"], ["Pending", "Pending"], ["Overdue", "Overdue"]]) {
    const opt = node("option", undefined, lbl);
    opt.value = val;
    if (state.invoiceStatusFilter === val) opt.selected = true;
    filterSelect.append(opt);
  }
  filterSelect.addEventListener("change", () => {
    state.invoiceStatusFilter = filterSelect.value;
    updateTable();
  });
  toolbar.append(filterSelect);
  toolbar.append(button("Clear", "button secondary small", () => {
    state.invoiceSearch = "";
    state.invoiceStatusFilter = "all";
    render();
  }));
  toolbar.append(button("Export Invoices CSV", "button secondary", () => {
    const rows = getFiltered().map((i) => [i.invoiceNumber, i.orderId, i.customer, i.status, i.amount, i.date, i.dueDate]);
    const res = downloadCsv("stockroom-invoices.csv", ["Invoice", "Order ID", "Customer", "Status", "Amount (USD)", "Date", "Due Date"], rows);
    showToast(res.ok ? `Exported ${res.rowCount} invoice(s).` : res.error, res.ok ? "success" : "error");
  }));
  page.append(toolbar);

  const tableWrap = node("div", "table-panel table-wrap");
  const updateTable = () => {
    tableWrap.replaceChildren();
    const list = getFiltered();
    const table = node("table", "data");
    const thead = node("thead");
    const hr = node("tr");
    for (const h of ["Invoice", "Order ID", "Customer", "Status", "Amount", "Date", "Due Date", "Action"]) hr.append(node("th", undefined, h));
    thead.append(hr);
    table.append(thead);
    const tbody = node("tbody");
    if (!list.length) {
      const tr = node("tr");
      const td = node("td", undefined, "No matching invoices.");
      td.colSpan = 8;
      td.style.textAlign = "center";
      td.style.padding = "36px";
      tr.append(td);
      tbody.append(tr);
    } else {
      for (const inv of list) {
        const tr = node("tr");
        tr.append(node("td", "cell-mono", inv.invoiceNumber));
        tr.append(node("td", "cell-mono", inv.orderId));
        tr.append(node("td", undefined, inv.customer));
        const stTd = node("td");
        stTd.append(node("span", `status-pill ${inv.status === "Paid" ? "complete" : inv.status === "Overdue" ? "overdue" : "pending"}`, inv.status));
        tr.append(stTd);
        tr.append(node("td", "cell-mono", formatCurrency(inv.amount)));
        tr.append(node("td", undefined, formatDate(inv.date)));
        tr.append(node("td", undefined, formatDate(inv.dueDate)));
        const actTd = node("td");
        if (inv.status !== "Paid") {
          actTd.append(button("Mark Paid", "button primary small", async () => {
            try {
              await demoApi(`/invoices/${encodeURIComponent(inv.id)}/mark-paid`, { method: "POST" });
              await loadWorkspaceData();
              showToast(`Marked ${inv.invoiceNumber} as Paid.`, "success");
              render();
            } catch (error) {
              showToast(error instanceof Error ? error.message : "Could not update invoice.", "error");
            }
          }));
        } else {
          actTd.append(node("span", "muted small", "Settled"));
        }
        tr.append(actTd);
        tbody.append(tr);
      }
    }
    table.append(tbody);
    tableWrap.append(table);
  };
  updateTable();
  page.append(tableWrap);
  return page;
}

function buildChannelBarChart(channels: Array<{ label: string; total: number; count: number }>): HTMLElement {
  const wrap = node("div", "chart-wrap");
  if (!channels.length) {
    wrap.append(node("div", "empty-state", "No channel revenue data available."));
    return wrap;
  }
  const maxTotal = Math.max(1, ...channels.map((c) => c.total));
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("class", "chart");
  svg.setAttribute("viewBox", "0 0 800 300");

  const axis = document.createElementNS(svgNS, "line");
  axis.setAttribute("x1", "60");
  axis.setAttribute("y1", "250");
  axis.setAttribute("x2", "760");
  axis.setAttribute("y2", "250");
  axis.setAttribute("stroke", "var(--border)");
  svg.append(axis);

  const colors = ["var(--accent)", "var(--emerald)", "var(--gold)", "var(--rose)"];
  channels.forEach((c, idx) => {
    const x = 130 + idx * 165;
    const h = Math.max(6, (c.total / maxTotal) * 185);
    const y = 250 - h;
    const rect = document.createElementNS(svgNS, "rect");
    rect.setAttribute("x", String(x));
    rect.setAttribute("y", String(y));
    rect.setAttribute("width", "86");
    rect.setAttribute("height", String(h));
    rect.setAttribute("rx", "6");
    rect.setAttribute("fill", colors[idx % colors.length]);
    svg.append(rect);

    const lbl = document.createElementNS(svgNS, "text");
    lbl.setAttribute("class", "chart-text");
    lbl.setAttribute("x", String(x + 43));
    lbl.setAttribute("y", "275");
    lbl.setAttribute("text-anchor", "middle");
    lbl.textContent = `${c.label} (${c.count})`;
    svg.append(lbl);

    const val = document.createElementNS(svgNS, "text");
    val.setAttribute("class", "chart-text");
    val.setAttribute("x", String(x + 43));
    val.setAttribute("y", String(y - 8));
    val.setAttribute("text-anchor", "middle");
    val.setAttribute("font-weight", "700");
    val.setAttribute("fill", "var(--ink)");
    val.textContent = `$${formatNumber(c.total)}`;
    svg.append(val);
  });

  wrap.append(svg);
  return wrap;
}

function renderAnalytics(): HTMLElement {
  const page = node("div", "page");
  page.append(pageHeading("Analytics & Reports", "Live channel breakdown, revenue forecasting, churn risk, margin analysis, and inventory turnover."));

  const ad = state.analyticsData;
  const chartSection = node("section", "panel chart-panel");
  chartSection.append(node("h2", "panel-title", "Revenue by Channel (Computed from Stored Orders)"));
  chartSection.append(buildChannelBarChart(ad?.revenueByChannel ?? []));
  page.append(chartSection);

  const reportsGrid = node("div", "catalog-grid");
  const reportDefs: Array<{ key: typeof state.activeReportKey; title: string; desc: string; label: string }> = [
    { key: "forecast", title: "Sales Forecast", desc: "90-day projection from historical monthly sales", label: "View Forecast" },
    { key: "churn", title: "Customer Churn Risk", desc: "Recency & spend risk analysis across all accounts", label: "View Churn" },
    { key: "performance", title: "Product Margin Performance", desc: "Top & bottom products ranked by gross margin %", label: "View Margins" },
    { key: "turnover", title: "Inventory Value by Category", desc: "Stock units, retail value, cost value & alerts by category", label: "View Categories" },
  ];
  for (const r of reportDefs) {
    const card = node("article", "panel catalog-card");
    card.append(node("div", "eyebrow", state.activeReportKey === r.key ? "ACTIVE REPORT" : "REPORT"));
    card.append(node("h3", "panel-title", r.title));
    card.append(node("p", "muted small", r.desc));
    card.append(button(r.label, state.activeReportKey === r.key ? "button primary" : "button secondary", () => {
      state.activeReportKey = r.key;
      render();
    }));
    reportsGrid.append(card);
  }
  page.append(reportsGrid);

  if (ad) {
    const reportPanel = node("section", "panel");
    const rHeader = node("div", "panel-header");
    const activeTitle = reportDefs.find((d) => d.key === state.activeReportKey)?.title ?? "Report";
    rHeader.append(node("h2", "panel-title", activeTitle));
    rHeader.append(button("Export Report CSV", "button secondary small", () => {
      if (state.activeReportKey === "forecast") {
        const rows = ad.salesForecast.historicalMonths.map((m) => [m.label, m.total]);
        const res = downloadCsv("report-sales-forecast.csv", ["Month", "Revenue (USD)"], rows);
        showToast(res.ok ? `Exported ${res.rowCount} month(s).` : res.error, res.ok ? "success" : "error");
      } else if (state.activeReportKey === "churn") {
        const rows = ad.customerChurn.map((c) => [c.id, c.name, c.segment, c.ordersCount, c.totalSpent, c.lastOrderAt, c.daysSinceLastOrder, c.churnRisk]);
        const res = downloadCsv("report-customer-churn.csv", ["ID", "Customer", "Segment", "Orders", "Total Spent", "Last Order", "Days Inactive", "Churn Risk"], rows);
        showToast(res.ok ? `Exported ${res.rowCount} customer row(s).` : res.error, res.ok ? "success" : "error");
      } else if (state.activeReportKey === "performance") {
        const rows = ad.productPerformance.map((p) => [p.sku, p.name, p.category, p.unitPrice, p.costPrice, p.marginDollar, p.marginPct, p.stockQuantity, p.inventoryValue]);
        const res = downloadCsv("report-product-performance.csv", ["SKU", "Product", "Category", "Unit Price", "Cost Price", "Margin ($)", "Margin (%)", "Stock", "Retail Value"], rows);
        showToast(res.ok ? `Exported ${res.rowCount} product margin row(s).` : res.error, res.ok ? "success" : "error");
      } else {
        const rows = ad.inventoryTurnover.map((c) => [c.category, c.skuCount, c.totalUnits, c.costValue, c.retailValue, c.lowOrOutCount]);
        const res = downloadCsv("report-inventory-by-category.csv", ["Category", "SKUs", "Total Units", "Cost Value", "Retail Value", "Low/Out SKUs"], rows);
        showToast(res.ok ? `Exported ${res.rowCount} category row(s).` : res.error, res.ok ? "success" : "error");
      }
    }));
    reportPanel.append(rHeader);

    const rBody = node("div", "panel-grid section-spacer");
    if (state.activeReportKey === "forecast") {
      const fKpi = node("div", "kpi-grid");
      fKpi.append(renderKpiCard("Avg Monthly Revenue", formatCurrency(ad.salesForecast.avgMonthlyRevenue)));
      fKpi.append(renderKpiCard("Recent 3-Month Avg", formatCurrency(ad.salesForecast.recent3MonthAvg)));
      fKpi.append(renderKpiCard("Projected 90-Day Revenue", formatCurrency(ad.salesForecast.projected90DayRevenue), "+6% seasonal baseline", true));
      rBody.append(fKpi);
      rBody.append(buildSalesChartSvg(ad.salesForecast.historicalMonths));
    } else if (state.activeReportKey === "churn") {
      const tw = node("div", "table-wrap");
      const t = node("table", "data");
      const th = node("thead");
      const hr = node("tr");
      for (const h of ["Customer", "Segment", "Orders", "Total Spent", "Last Order", "Days Inactive", "Risk"]) hr.append(node("th", undefined, h));
      th.append(hr);
      t.append(th);
      const tb = node("tbody");
      for (const c of ad.customerChurn) {
        const tr = node("tr");
        tr.append(node("td", undefined, c.name));
        tr.append(node("td", undefined, c.segment));
        tr.append(node("td", undefined, String(c.ordersCount)));
        tr.append(node("td", "cell-mono", formatCurrency(c.totalSpent)));
        tr.append(node("td", undefined, formatDate(c.lastOrderAt)));
        tr.append(node("td", "cell-mono", `${c.daysSinceLastOrder}d`));
        const rTd = node("td");
        rTd.append(node("span", `status-pill ${c.churnRisk === "High" ? "overdue" : c.churnRisk === "Medium" ? "pending" : "active"}`, c.churnRisk));
        tr.append(rTd);
        tb.append(tr);
      }
      t.append(tb);
      tw.append(t);
      rBody.append(tw);
    } else if (state.activeReportKey === "performance") {
      const tw = node("div", "table-wrap");
      const t = node("table", "data");
      const th = node("thead");
      const hr = node("tr");
      for (const h of ["SKU", "Product", "Category", "Price", "Cost", "Margin %", "Stock", "Inventory Value"]) hr.append(node("th", undefined, h));
      th.append(hr);
      t.append(th);
      const tb = node("tbody");
      for (const p of ad.productPerformance.slice(0, 25)) {
        const tr = node("tr");
        tr.append(node("td", "cell-mono", p.sku));
        tr.append(node("td", undefined, p.name));
        tr.append(node("td", undefined, p.category));
        tr.append(node("td", "cell-mono", formatCurrency(p.unitPrice)));
        tr.append(node("td", "cell-mono", formatCurrency(p.costPrice)));
        tr.append(node("td", "cell-mono", `${p.marginPct.toFixed(1)}%`));
        tr.append(node("td", undefined, String(p.stockQuantity)));
        tr.append(node("td", "cell-mono", formatCurrency(p.inventoryValue)));
        tb.append(tr);
      }
      t.append(tb);
      tw.append(t);
      rBody.append(tw);
    } else {
      const tw = node("div", "table-wrap");
      const t = node("table", "data");
      const th = node("thead");
      const hr = node("tr");
      for (const h of ["Category", "SKUs", "Total Units", "Cost Value", "Retail Value", "Low / Out Alerts"]) hr.append(node("th", undefined, h));
      th.append(hr);
      t.append(th);
      const tb = node("tbody");
      for (const c of ad.inventoryTurnover) {
        const tr = node("tr");
        tr.append(node("td", undefined, c.category));
        tr.append(node("td", undefined, String(c.skuCount)));
        tr.append(node("td", "cell-mono", formatNumber(c.totalUnits)));
        tr.append(node("td", "cell-mono", formatCurrency(c.costValue)));
        tr.append(node("td", "cell-mono", formatCurrency(c.retailValue)));
        tr.append(node("td", undefined, String(c.lowOrOutCount)));
        tb.append(tr);
      }
      t.append(tb);
      tw.append(t);
      rBody.append(tw);
    }
    reportPanel.append(rBody);
    page.append(reportPanel);
  }

  return page;
}

async function askAiAssistant(question: string): Promise<void> {
  const trimmed = question.trim();
  if (!trimmed || state.aiThinking) return;
  state.aiMessages.push({ role: "user", content: trimmed, at: new Date() });
  state.aiDraftInput = "";
  state.aiThinking = true;
  render();

  try {
    if (!state.connected) {
      await connectDemo(true);
    }
    const endpoint = state.mode === "production" ? "/api/ai" : "/demo/ai";
    const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
    if (state.mode === "production") headers.Authorization = `Bearer ${state.token}`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({ question: trimmed }),
    });
    const data = await res.json().catch(() => ({})) as {
      answer?: string;
      source?: "built-in-fallback" | "external-ai";
      providerLabel?: string;
      fallbackReason?: string;
      error?: string;
    };
    if (!res.ok || !data.answer) {
      throw new Error(data.error ?? `Assistant request failed (HTTP ${res.status}).`);
    }
    state.aiMessages.push({
      role: "assistant",
      content: data.answer,
      at: new Date(),
      source: data.source,
      providerLabel: data.providerLabel,
      fallbackReason: data.fallbackReason,
    });
  } catch (error) {
    state.aiMessages.push({
      role: "assistant",
      content: error instanceof Error ? error.message : "Could not reach the assistant.",
      at: new Date(),
      providerLabel: "Error",
    });
  } finally {
    state.aiThinking = false;
    render();
    const msgContainer = document.querySelector(".ai-messages");
    if (msgContainer) msgContainer.scrollTop = msgContainer.scrollHeight;
  }
}

function renderAIAssistant(): HTMLElement {
  const page = node("div", "page");
  page.append(pageHeading("AI Business Assistant", "Ask questions in plain language. Works in Demo Mode with built-in local fallback (no API key or Bearer token required)."));

  const aiWrap = node("div", "ai-wrap");
  const aiSidebar = node("div", "ai-sidebar");
  aiSidebar.append(node("h3", "panel-title", "Quick Insights"));
  aiSidebar.append(node("p", "muted small", state.mode === "production" ? "Production Bearer session" : "Demo Mode · Built-in assistant uses live demo data unless a server AI key is configured."));

  const prompts = [
    "Which products are low stock or out of stock?",
    "Show me our out of stock items",
    "What are total sales and orders by channel?",
    "Which invoices are overdue right now?",
    "Show top VIP customers and spend",
    "What Electronics products do we carry?",
    "Give me an executive business summary",
  ];
  for (const label of prompts) {
    aiSidebar.append(button(label, "ai-suggestion", () => askAiAssistant(label)));
  }
  aiSidebar.append(button("Clear Chat", "button secondary small", () => {
    state.aiMessages = state.aiMessages.slice(0, 1);
    render();
  }));
  aiWrap.append(aiSidebar);

  const aiChat = node("div", "ai-chat");
  const aiMessages = node("div", "ai-messages");
  for (const msg of state.aiMessages) {
    const msgEl = node("div", `ai-message ${msg.role === "assistant" ? "ai" : ""}`);
    msgEl.append(node("div", `ai-avatar ${msg.role === "assistant" ? "ai" : "user"}`, msg.role === "assistant" ? "🤖" : "👤"));
    const bubble = node("div", `ai-bubble ${msg.role === "assistant" ? "ai" : "user"}`);
    bubble.append(node("pre", undefined, msg.content));
    if (msg.role === "assistant" && (msg.providerLabel || msg.fallbackReason)) {
      const meta = node("div", "ai-meta-line");
      if (msg.providerLabel) meta.append(node("span", `mini-badge ${msg.source === "external-ai" ? "demo" : ""}`, msg.providerLabel));
      if (msg.fallbackReason) meta.append(node("span", undefined, msg.fallbackReason));
      bubble.append(meta);
    }
    msgEl.append(bubble);
    aiMessages.append(msgEl);
  }
  if (state.aiThinking) {
    const thinkingEl = node("div", "ai-message ai");
    thinkingEl.append(node("div", "ai-avatar ai", "🤖"));
    thinkingEl.append(node("div", "ai-bubble ai", "Analyzing live business records…"));
    aiMessages.append(thinkingEl);
  }
  aiChat.append(aiMessages);

  const aiInputArea = node("form", "ai-input-area");
  const aiInput = node("input", "ai-input");
  aiInput.placeholder = "Ask about stock alerts, SKUs, categories, sales, invoices, suppliers...";
  aiInput.value = state.aiDraftInput;
  aiInput.disabled = state.aiThinking;
  aiInput.addEventListener("input", () => {
    state.aiDraftInput = aiInput.value;
  });
  const sendBtn = node("button", "button primary", state.aiThinking ? "Thinking…" : "Send");
  sendBtn.type = "submit";
  sendBtn.disabled = state.aiThinking;
  aiInputArea.append(aiInput, sendBtn);
  aiInputArea.addEventListener("submit", (e) => {
    e.preventDefault();
    void askAiAssistant(aiInput.value);
  });
  aiChat.append(aiInputArea);
  aiWrap.append(aiChat);
  page.append(aiWrap);
  return page;
}

function renderMCPTools(): HTMLElement {
  const page = node("div", "page");
  page.append(pageHeading(
    state.mode === "demo" ? "Demo MCP Tools Explorer" : "MCP Tools Explorer",
    state.mode === "demo"
      ? "Isolated Demo Mode · No Bearer Token required. Discover, validate, and execute demo MCP tools."
      : "Discover and test MCP tools on your connected server.",
  ));

  if (!state.connected) {
    page.append(needsConnection());
    return page;
  }

  const toolbar = node("div", "toolbar");
  const searchWrap = node("div", "search-wrap");
  searchWrap.append(node("span", "search-icon", "🔍"));
  const searchInput = node("input", "form-input");
  searchInput.id = "mcp-tool-search";
  searchInput.placeholder = "Filter tools by name or description...";
  searchInput.type = "search";
  searchInput.value = state.toolSearch;
  searchInput.addEventListener("input", () => {
    state.toolSearch = searchInput.value;
    const pos = searchInput.selectionStart;
    render();
    const el = document.querySelector<HTMLInputElement>("#mcp-tool-search");
    if (el) {
      el.focus();
      if (pos !== null) el.setSelectionRange(pos, pos);
    }
  });
  searchWrap.append(searchInput);
  toolbar.append(searchWrap);

  const filterSelect = node("select", "filter-select");
  for (const [val, lbl] of [["all", "All Tools"], ["readonly", "Read-Only"], ["write", "Write / Mutating"], ["demo", "Demo Tools"]]) {
    const opt = node("option", undefined, lbl);
    opt.value = val;
    if (state.toolFilter === val) opt.selected = true;
    filterSelect.append(opt);
  }
  filterSelect.addEventListener("change", () => {
    state.toolFilter = filterSelect.value as typeof state.toolFilter;
    render();
  });
  toolbar.append(filterSelect);
  toolbar.append(button("Clear", "button secondary small", () => {
    state.toolSearch = "";
    state.toolFilter = "all";
    render();
  }));
  page.append(toolbar);

  const filteredTools = state.tools.filter((t) => {
    const q = state.toolSearch.trim().toLowerCase();
    const qOk = !q || `${t.name} ${t.description ?? ""}`.toLowerCase().includes(q);
    if (!qOk) return false;
    if (state.toolFilter === "readonly") return t.annotations?.readOnlyHint === true;
    if (state.toolFilter === "write") return t.annotations?.readOnlyHint !== true;
    if (state.toolFilter === "demo") return t.name.startsWith("demo_") || t.name === "reset_demo_data";
    return true;
  });

  const grid = node("div", "tools-layout");
  const list = node("section", "panel tool-list");
  list.append(node("div", "eyebrow", `${filteredTools.length} OF ${state.tools.length} TOOLS`));
  for (const tool of filteredTools) {
    const item = node("div", "tool-item");
    const info = node("div", "tool-info");
    info.append(node("strong", "tool-name", tool.name));
    info.append(node("span", "tool-desc", tool.description ?? "No description provided."));
    item.append(info);
    item.append(button("Select", "tool-run", () => {
      state.selectedTool = tool.name;
      state.detail = undefined;
      state.detailContent = undefined;
      state.error = undefined;
      render();
    }));
    if (state.selectedTool === tool.name) item.classList.add("selected");
    item.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest(".tool-run")) return;
      state.selectedTool = tool.name;
      state.detail = undefined;
      state.detailContent = undefined;
      state.error = undefined;
      render();
    });
    list.append(item);
  }
  if (!filteredTools.length) list.append(node("p", "empty-state", "No tools match your search/filter."));
  grid.append(list);

  const selected = state.tools.find((tool) => tool.name === state.selectedTool) ?? filteredTools[0];
  if (selected) {
    if (state.selectedTool !== selected.name) state.selectedTool = selected.name;
    const detail = node("div", "tool-detail");
    detail.append(toolForm(selected));
    const schema = node("details", "panel schema-panel");
    schema.append(node("summary", undefined, "View input schema"));
    schema.append(node("pre", "code-block", pretty(selected.inputSchema ?? {})));
    detail.append(schema);
    grid.append(detail);
  } else {
    grid.append(node("section", "panel empty-state", "Select a tool to inspect its schema and run it."));
  }
  page.append(grid);
  return page;
}

function renderMCPResources(): HTMLElement {
  const page = node("div", "page");
  page.append(pageHeading("MCP Resources Explorer", "Browse and read MCP UI widgets and resources exposed by the server."));
  if (!state.connected) {
    page.append(needsConnection());
    return page;
  }
  const catalog = node("div", "catalog-grid");
  for (const resource of state.resources) {
    const card = node("article", "panel catalog-card");
    card.append(node("div", "eyebrow", resource.mimeType ?? "RESOURCE"));
    card.append(node("h3", "panel-title", resource.title ?? resource.name));
    card.append(node("p", "muted small", resource.description ?? resource.uri));
    card.append(button("Read Resource", "button primary small", async () => {
      state.error = undefined;
      try {
        const result = await rpc("resources/read", { uri: resource.uri });
        state.detail = `resource:${resource.uri}`;
        state.detailContent = result;
        render();
      } catch (error) {
        state.error = error instanceof Error ? error.message : "Failed to read resource.";
        render();
      }
    }));
    catalog.append(card);
  }
  if (!state.resources.length) catalog.append(node("div", "panel empty-state", "No resources were advertised by this server."));
  page.append(catalog);
  if (state.error) page.append(node("div", "notice danger", state.error));
  if (state.detail?.startsWith("resource:") && state.detailContent) {
    const result = node("section", "panel result-panel");
    const body = node("div", "panel-grid");
    body.append(node("div", "eyebrow", "ACTUAL RESOURCE RESPONSE"));
    body.append(node("h3", "panel-title", state.detail.slice("resource:".length)));
    const contents = (state.detailContent as { contents?: Array<{ mimeType?: string; text?: string }> }).contents;
    const htmlText = contents?.[0]?.text;
    const mime = contents?.[0]?.mimeType ?? "";
    if (htmlText && mime.startsWith("text/html")) {
      const frame = document.createElement("iframe");
      frame.className = "preview-frame";
      frame.sandbox.add("allow-scripts");
      frame.srcdoc = htmlText;
      body.append(frame);
    }
    body.append(node("pre", "code-block", pretty(state.detailContent)));
    result.append(body);
    page.append(result);
  }
  return page;
}

function renderMCPPrompts(): HTMLElement {
  const page = node("div", "page");
  page.append(pageHeading("MCP Prompts Explorer", "Inspect and execute prompts registered on the MCP server."));
  if (!state.connected) {
    page.append(needsConnection());
    return page;
  }
  const catalog = node("div", "catalog-grid");
  for (const prompt of state.prompts) {
    const card = node("article", "panel catalog-card");
    card.append(node("div", "eyebrow", "MCP PROMPT"));
    card.append(node("h3", "panel-title", prompt.title ?? prompt.name));
    card.append(node("p", "muted small", prompt.description ?? "No description provided."));
    const args = prompt.arguments ?? [];
    if (!args.length) {
      card.append(button("Get Prompt", "button primary small", async () => {
        state.error = undefined;
        try {
          const result = await rpc("prompts/get", { name: prompt.name, arguments: {} });
          state.detail = `prompt:${prompt.name}`;
          state.detailContent = result;
          render();
        } catch (error) {
          state.error = error instanceof Error ? error.message : "Failed to get prompt.";
          render();
        }
      }));
    } else {
      const form = node("form", "schema-form");
      for (const argument of args) {
        const label = node("label", "field");
        label.append(node("span", "field-label", `${argument.name}${argument.required ? " *" : ""}`));
        if (argument.description) label.append(node("span", "field-description", argument.description));
        const input = node("input", "input");
        input.type = "text";
        input.name = argument.name;
        input.required = argument.required === true;
        label.append(input);
        form.append(label);
      }
      const submit = node("button", "button primary small", "Get Prompt");
      submit.type = "submit";
      form.append(submit);
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        state.error = undefined;
        const values: Record<string, string> = {};
        for (const argument of args) {
          const input = form.querySelector<HTMLInputElement>(`[name="${argument.name}"]`);
          const value = input?.value.trim();
          if (value) values[argument.name] = value;
        }
        try {
          const result = await rpc("prompts/get", { name: prompt.name, arguments: values });
          state.detail = `prompt:${prompt.name}`;
          state.detailContent = result;
          render();
        } catch (error) {
          state.error = error instanceof Error ? error.message : "Failed to get prompt.";
          render();
        }
      });
      card.append(form);
    }
    catalog.append(card);
  }
  if (!state.prompts.length) catalog.append(node("div", "panel empty-state", "No prompts were advertised by this server."));
  page.append(catalog);
  if (state.error) page.append(node("div", "notice danger", state.error));
  if (state.detail?.startsWith("prompt:") && state.detailContent) {
    const result = node("section", "panel result-panel");
    const body = node("div", "panel-grid");
    body.append(node("div", "eyebrow", "PROMPT RESULT"));
    body.append(node("h3", "panel-title", state.detail.slice("prompt:".length)));
    body.append(node("pre", "code-block", pretty(state.detailContent)));
    result.append(body);
    page.append(result);
  }
  return page;
}

function renderMCPConnection(): HTMLElement {
  const page = node("div", "page");
  page.append(pageHeading("Connect & System Health", "Monitor MCP connection status, run live protocol health checks, and inspect execution history."));

  const statusCard = node("section", "panel status-card");
  statusCard.append(node("div", "eyebrow", "CONNECTION STATUS"));
  const status = node("div", state.connected ? "status-connected" : "status-disconnected");
  status.append(node("span", `status-indicator${state.connected ? "" : " offline"}`));
  status.append(node("strong", undefined, state.connected ? "Connected" : "Disconnected"));
  status.append(node("span", "muted", ` · ${state.connected ? (state.mode === "demo" ? "Live Demo Mode (Isolated)" : "Production JWT") : "No active session"}`));
  statusCard.append(status);
  page.append(statusCard);

  const infoGrid = node("div", "kpi-grid");
  infoGrid.append(renderKpiCard("Protocol", "2026-07-28"));
  infoGrid.append(renderKpiCard("Transport", "Streamable HTTP"));
  infoGrid.append(renderKpiCard("Active Endpoint", state.mode === "demo" ? `${location.origin}/demo/mcp` : `${location.origin}/mcp`));
  infoGrid.append(renderKpiCard("Server", state.serverInfo ? String(state.serverInfo.name ?? "learn-mcp-step-19") : "Not connected"));
  page.append(infoGrid);

  const diagSection = node("section", "panel");
  const dHead = node("div", "panel-header");
  dHead.append(node("h2", "panel-title", "Live Diagnostics & Capabilities"));
  const dBtns = node("div", "action-group");
  dBtns.append(button("Run Health Check", "button primary", async () => {
    state.error = undefined;
    try {
      if (!state.connected) throw new Error("Not connected. Start Live Demo or connect with a Bearer token first.");
      const start = performance.now();
      const [cfgRes, toolsRes] = await Promise.all([
        fetch("/dashboard-config"),
        rpc("tools/list"),
      ]);
      const latency = Math.round(performance.now() - start);
      state.detail = "Health Check";
      state.detailContent = {
        status: cfgRes.ok ? "healthy" : "degraded",
        mode: state.mode,
        endpoint: state.mode === "demo" ? "/demo/mcp" : "/mcp",
        latencyMs: latency,
        discoveredTools: asArray(toolsRes, "tools").length,
        timestamp: new Date().toISOString(),
      };
      showToast(`Health check passed (${latency}ms).`, "success");
    } catch (error) {
      state.error = error instanceof Error ? error.message : "Health check failed.";
      showToast(state.error, "error");
    }
    render();
  }));
  dHead.append(dBtns);
  diagSection.append(dHead);

  const dBody = node("div", "panel-grid");
  if (state.error) dBody.append(node("div", "notice danger", state.error));
  if (state.detail === "Health Check" && state.detailContent) {
    dBody.append(node("pre", "code-block", pretty(state.detailContent)));
  }
  const histTitle = node("h3", "panel-title", `Recent Tool Executions (${state.activity.length})`);
  histTitle.style.marginTop = "16px";
  dBody.append(histTitle);
  if (!state.activity.length) {
    dBody.append(node("p", "muted small", "No tool executions recorded in this session yet."));
  } else {
    for (const act of state.activity) {
      const row = node("div", "activity-row");
      row.append(node("span", `activity-mark ${act.success ? "success" : "failure"}`, act.success ? "✓" : "!"));
      const copy = node("div", "activity-copy");
      copy.append(node("strong", undefined, `${act.tool} · ${act.duration}ms`));
      copy.append(node("span", "muted", `${act.summary} (${act.at.toLocaleTimeString()})`));
      row.append(copy);
      dBody.append(row);
    }
  }
  diagSection.append(dBody);
  page.append(diagSection);
  return page;
}

function renderSettings(): HTMLElement {
  const page = node("div", "page");
  page.append(pageHeading("Settings", "Manage appearance, endpoints, demo dataset reset, and administrator credentials documentation."));

  const appearance = node("section", "panel");
  appearance.append(node("h2", "panel-title", "Appearance"));
  const themeSetting = node("div", "setting");
  const tInfo = node("div", "setting-info");
  tInfo.append(node("strong", undefined, "Theme"), node("span", undefined, `Currently: ${state.theme === "dark" ? "Dark Navy" : "Light"}`));
  themeSetting.append(tInfo);
  const themeToggle = node("button", `toggle ${state.theme === "dark" ? "active" : ""}`);
  themeToggle.setAttribute("aria-label", "Toggle dark or light theme");
  themeToggle.addEventListener("click", () => {
    state.theme = state.theme === "light" ? "dark" : "light";
    localStorage.setItem("stockroom-theme", state.theme);
    render();
  });
  themeSetting.append(themeToggle);
  appearance.append(themeSetting);
  page.append(appearance);

  const connection = node("section", "panel");
  connection.append(node("h2", "panel-title", "Endpoints & Environment"));
  const envSetting = node("div", "setting");
  const eInfo = node("div", "setting-info");
  eInfo.append(node("strong", undefined, "Environment"), node("span", undefined, state.environment));
  envSetting.append(eInfo);
  connection.append(envSetting);

  const endpointSetting = node("div", "setting");
  const epInfo = node("div", "setting-info");
  epInfo.append(node("strong", undefined, "Production MCP Endpoint (JWT Required)"), node("span", undefined, `${location.origin}/mcp`));
  endpointSetting.append(epInfo);
  endpointSetting.append(button("Copy URL", "button secondary small", async () => {
    await navigator.clipboard.writeText(`${location.origin}/mcp`);
    showToast("Copied production MCP endpoint URL.", "success");
  }));
  connection.append(endpointSetting);
  page.append(connection);

  const demoSetting = node("section", "panel");
  demoSetting.append(node("h2", "panel-title", "Live Demo Dataset"));
  const demoInfo = node("div", "setting");
  const dInfo = node("div", "setting-info");
  dInfo.append(node("strong", undefined, "Isolated Demo Store"), node("span", undefined, "160 seeded products across 16 categories in isolated Durable Object SQLite"));
  demoInfo.append(dInfo);
  demoInfo.append(button(state.mode === "demo" && state.connected ? "Reset Demo Data" : "Start Live Demo", "button primary", state.mode === "demo" && state.connected ? resetDemoData : () => connectDemo(true)));
  demoSetting.append(demoInfo);
  page.append(demoSetting);

  const adminDocs = node("section", "panel");
  adminDocs.append(node("h2", "panel-title", "Administrator Configuration Guide"));
  const docBody = node("div", "panel-grid");
  docBody.append(node("p", "muted", "Production MCP (/mcp) and Production AI (/api/ai) strictly enforce HS256 JWT validation. Configure these server-side secrets via Wrangler secrets or .dev.vars (never in client code):"));
  docBody.append(node("pre", "code-block", [
    "AUTH_TOKEN_SECRET=<32+ byte random HS256 signing secret>",
    "AUTH_ISSUER=https://your-auth-domain.example",
    "MCP_AUDIENCE=https://your-worker.example/mcp",
    "CONFIRMATION_HMAC_KEY=<32+ byte random secret>",
    "DEMO_SESSION_SECRET=<optional 32+ byte secret for JWT demo cookies>",
    "OPENAI_API_KEY=<optional server-side key for AI Business Assistant>",
    "ANTHROPIC_API_KEY=<optional server-side key for AI Business Assistant>",
  ].join("\n")));
  adminDocs.append(docBody);
  page.append(adminDocs);
  return page;
}

function connectionGuide(): HTMLElement {
  const guide = node("section", "panel guide-panel");
  guide.append(node("div", "eyebrow", "CONNECT A CLIENT"));
  guide.append(node("h2", "panel-title", "One server. Two entry points."));
  guide.append(node("p", "muted", "Use Live Demo Mode in the browser with zero credentials, or connect an MCP client with a valid Bearer JWT to /mcp."));
  const details = node("div", "endpoint-row");
  const url = node("code", "endpoint-code", `${location.origin}/mcp`);
  const copyBtn = button("Copy", "button secondary small", async () => {
    await navigator.clipboard.writeText(`${location.origin}/mcp`);
    copyBtn.textContent = "Copied";
    showToast("Copied endpoint URL.", "success");
  });
  details.append(node("span", "field-label", "Production Streamable HTTP"), url, copyBtn);
  guide.append(details);
  const callout = node("div", "notice info");
  callout.append(node("strong", undefined, "Production security stays enforced. "));
  callout.append(node("span", undefined, "Production /mcp verifies HS256 JWTs signed with AUTH_TOKEN_SECRET. Public visitors use the isolated /demo/mcp and /demo/ai endpoints."));
  guide.append(callout);
  return guide;
}

function needsConnection(): HTMLElement {
  const card = node("section", "panel needs-connection");
  card.append(node("div", "eyebrow", "DEMO OR PRODUCTION CONNECTION"));
  card.append(node("h2", "panel-title", "Start Live Demo or Connect Production Server"));
  card.append(node("p", "muted", "Open Live Demo immediately with no Bearer token, or supply a production JWT."));
  if (state.error) card.append(node("div", "notice danger", state.error));
  const acts = node("div", "top-actions");
  acts.append(button("Launch Live Demo · no token", "button primary button-live", () => connectDemo(true)));
  acts.append(button("Connect Production Token", "button secondary", showConnectDialog));
  card.append(acts);
  return card;
}

function pageHeading(title: string, subtitle: string): HTMLElement {
  const heading = node("header", "page-heading");
  heading.append(node("div", "eyebrow", workspace.toUpperCase()));
  heading.append(node("h1", "page-title", title));
  heading.append(node("p", "page-subtitle", subtitle));
  return heading;
}

function showConnectDialog(): void {
  const overlay = node("div", "dialog-overlay");
  const dialog = node("section", "dialog");
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  const header = node("div", "dialog-header");
  header.append(node("h2", "dialog-title", "Connect Production MCP Server"));
  header.append(button("×", "dialog-close", () => overlay.remove()));
  dialog.append(header);

  const body = node("div", "dialog-padding");
  body.append(node("p", "muted", "Paste a valid production HS256 Bearer token (held in memory only). For public testing without a token, use Live Demo."));
  const form = node("form", "connect-form");
  const label = node("label", "field");
  label.append(node("span", "field-label", "Bearer token"));
  const input = node("input", "input");
  input.type = "password";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.required = true;
  label.append(input);
  form.append(label);
  const error = node("p", "form-error", state.error ?? "");
  form.append(error);
  const acts = node("div", "action-group");
  const submit = node("button", "button primary", state.connecting ? "Connecting…" : "Connect Production");
  submit.type = "submit";
  submit.disabled = state.connecting;
  acts.append(submit);
  acts.append(button("Launch Live Demo (No Token)", "button secondary", async () => {
    overlay.remove();
    await connectDemo(true);
  }));
  form.append(acts);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void connect(input.value);
    overlay.remove();
  });
  body.append(form);
  dialog.append(body);
  overlay.append(dialog);
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) overlay.remove();
  });
  document.body.append(overlay);
  input.focus();
}

function sectionTitle(section: ModuleId): string {
  return ({
    overview: "Executive Overview",
    demo: "Live Demo",
    sales: "Sales & Orders",
    inventory: "Inventory & Products",
    customers: "Customers & CRM",
    suppliers: "Suppliers & Procurement",
    finance: "Finance & Invoices",
    analytics: "Analytics & Reports",
    "ai-assistant": "AI Business Assistant",
    "mcp-tools": "MCP Tools Explorer",
    "mcp-resources": "MCP Resources Explorer",
    "mcp-prompts": "MCP Prompts Explorer",
    "mcp-connection": "Connect & System Health",
    settings: "Settings",
  } as Record<ModuleId, string>)[section] ?? "Executive Overview";
}

function navigate(section: ModuleId): void {
  state.section = section;
  state.sidebarOpen = false;
  state.error = undefined;
  render();
}

function render(): void {
  root.dataset.theme = state.theme;
  root.replaceChildren();
  const shell = node("div", "app-shell");
  const sidebar = node("aside", `sidebar${state.sidebarOpen ? " open" : ""}`);
  const brand = node("div", "brand");
  brand.append(node("span", "brand-mark", "S"));
  const brandText = node("div", "brand-text");
  brandText.append(node("strong", undefined, "stockroom"), node("span", "brand-caption", "BUSINESS COMMAND CENTER"));
  brand.append(brandText);
  sidebar.append(brand);

  const nav = node("nav", "side-nav");
  const links: Array<[ModuleId, string, string]> = [
    ["overview", "Executive Overview", "◈"],
    ["demo", "Live Demo", "✦"],
    ["sales", "Sales & Orders", "📊"],
    ["inventory", "Inventory & Products", "📦"],
    ["customers", "Customers & CRM", "👥"],
    ["suppliers", "Suppliers & Procurement", "🚚"],
    ["finance", "Finance & Invoices", "💰"],
    ["analytics", "Analytics & Reports", "📈"],
    ["ai-assistant", "AI Business Assistant", "🤖"],
    ["mcp-tools", "MCP Tools Explorer", "🔧"],
    ["mcp-resources", "MCP Resources", "📄"],
    ["mcp-prompts", "MCP Prompts", "💬"],
    ["mcp-connection", "Connect & Health", "🔌"],
    ["settings", "Settings", "⚙️"],
  ];
  for (const [id, label, icon] of links) {
    const link = button("", state.section === id ? "nav-link active" : "nav-link", () => navigate(id));
    link.append(node("span", "nav-icon", icon), node("span", undefined, label));
    nav.append(link);
  }
  sidebar.append(nav);

  const sidebarFoot = node("div", "sidebar-foot");
  const connection = node("div", "sidebar-connection");
  connection.append(node("span", state.connected ? "status-dot" : "status-dot muted-dot"));
  const connectionLabel = node("div");
  connectionLabel.append(node("strong", undefined, state.connected ? "Server connected" : "Disconnected"));
  connectionLabel.append(node("span", "muted small", state.environment));
  connection.append(connectionLabel);
  sidebarFoot.append(connection);

  const modePill = node("div", `mode-pill ${state.mode === "demo" ? "demo" : state.mode === "production" ? "connect" : ""}`);
  modePill.append(node("span", "mode-dot"));
  modePill.append(node("span", undefined, state.mode === "demo" ? "DEMO MODE" : state.mode === "production" ? "PRODUCTION" : "OFFLINE"));
  sidebarFoot.append(modePill);
  sidebar.append(sidebarFoot);

  const body = node("div", "main-column");
  const topbar = node("header", "topbar");
  const leftTop = node("div", "breadcrumbs");
  leftTop.append(button("☰", "button secondary small mobile-nav-btn", () => {
    state.sidebarOpen = !state.sidebarOpen;
    render();
  }));
  leftTop.append(node("span", "muted", "Workspace"), node("span", "breadcrumb-divider", "/"), node("strong", undefined, sectionTitle(state.section)));

  const actions = node("div", "top-actions");
  actions.append(button(state.theme === "light" ? "◐ Dark" : "◑ Light", "button secondary small", () => {
    state.theme = state.theme === "light" ? "dark" : "light";
    localStorage.setItem("stockroom-theme", state.theme);
    render();
  }));
  if (state.mode === "demo" && state.connected) {
    actions.append(node("span", "demo-badge", "DEMO MODE"));
    actions.append(button("Reset Demo", "button secondary small", resetDemoData));
  }
  actions.append(state.connected
    ? button("Disconnect", "button secondary small", disconnect)
    : button("Connect", "button primary small", showConnectDialog));
  topbar.append(leftTop, actions);
  body.append(topbar);

  const main = node("main", "content");
  switch (state.section) {
    case "overview": main.append(renderOverview()); break;
    case "demo": main.append(renderDemo()); break;
    case "sales": main.append(renderSales()); break;
    case "inventory": main.append(renderInventory()); break;
    case "customers": main.append(renderCustomers()); break;
    case "suppliers": main.append(renderSuppliers()); break;
    case "finance": main.append(renderFinance()); break;
    case "analytics": main.append(renderAnalytics()); break;
    case "ai-assistant": main.append(renderAIAssistant()); break;
    case "mcp-tools": main.append(renderMCPTools()); break;
    case "mcp-resources": main.append(renderMCPResources()); break;
    case "mcp-prompts": main.append(renderMCPPrompts()); break;
    case "mcp-connection": main.append(renderMCPConnection()); break;
    case "settings": main.append(renderSettings()); break;
    default: main.append(renderOverview());
  }
  body.append(main);
  shell.append(sidebar, body);
  root.append(shell);
}

async function loadEnvironment(): Promise<void> {
  try {
    const response = await fetch("/dashboard-config", { headers: { Accept: "application/json" } });
    if (!response.ok) return;
    const data = await response.json() as { environment?: string };
    const labels: Record<string, string> = {
      local: "Local",
      staging: "Staging",
      production: "Production",
      "remote-unclassified": "Remote · environment not declared",
    };
    if (data.environment) state.environment = labels[data.environment] ?? state.environment;
  } catch {
    // keep default
  }
}

async function initializeWorkspace(): Promise<void> {
  await loadEnvironment();
  try {
    const response = await fetch("/demo/session", { headers: { Accept: "application/json" } });
    if (response.ok && response.status !== 204) {
      state.mode = "demo";
      await discoverConnection(true);
      render();
      return;
    }
  } catch {
    // fall through
  }
  if (sessionStorage.getItem("stockroom-disconnected") !== "true") {
    await connectDemo(true);
  } else {
    render();
  }
}

render();
void initializeWorkspace();
