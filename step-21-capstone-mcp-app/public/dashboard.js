// dashboard/app.ts
var workspace = document.documentElement.dataset.workspace ?? "Stockroom";
var root = document.querySelector("#app");
if (!root) throw new Error("Dashboard mount point is missing.");
var state = {
  token: "",
  mode: null,
  connected: false,
  connecting: false,
  tools: [],
  resources: [],
  prompts: [],
  section: "overview",
  catalog: "resources",
  capabilityErrors: [],
  activity: [],
  theme: localStorage.getItem("stockroom-theme") === "dark" ? "dark" : "light",
  environment: ["localhost", "127.0.0.1", "::1"].includes(location.hostname) ? "Local" : "Remote \xB7 environment not declared",
  busy: false
};
var rpcId = 0;
function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== void 0) element.textContent = text;
  return element;
}
function button(text, className, action) {
  const element = node("button", className, text);
  element.type = "button";
  element.addEventListener("click", () => void action());
  return element;
}
function pretty(value) {
  return JSON.stringify(value, null, 2) ?? String(value);
}
async function responseJson(response) {
  const text = await response.text();
  if (!text) return {};
  const dataLines = text.split(/\r?\n/).filter((line) => line.startsWith("data: "));
  const payload = dataLines.length ? dataLines[dataLines.length - 1].slice(6) : text;
  try {
    return JSON.parse(payload);
  } catch {
    throw new Error("The MCP endpoint returned an unreadable response.");
  }
}
async function rpc(method, params = {}) {
  const requestParams = {
    ...params,
    _meta: {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientCapabilities": {},
      "io.modelcontextprotocol/clientInfo": { name: "stockroom-dashboard", version: "1.0.0" }
    }
  };
  const headers = {
    Accept: "application/json, text/event-stream",
    "Content-Type": "application/json",
    "MCP-Protocol-Version": "2026-07-28",
    "Mcp-Method": method
  };
  if (state.mode === "production") headers.Authorization = `Bearer ${state.token}`;
  if (typeof params.name === "string" && method === "tools/call") headers["Mcp-Name"] = params.name;
  const response = await fetch(state.mode === "demo" ? "/demo/mcp" : "/mcp", {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params: requestParams })
  });
  const envelope = await responseJson(response);
  if (!response.ok) {
    if (response.status === 401) throw new Error("Authentication failed. Check that the supplied token is valid for this server.");
    throw new Error(`MCP request failed with HTTP ${response.status}.`);
  }
  if (envelope.error) throw new Error(envelope.error.message ?? "The MCP server returned an error.");
  if (!envelope.result) throw new Error("The MCP server returned no result.");
  return envelope.result;
}
function asArray(result, key) {
  const value = result[key];
  return Array.isArray(value) ? value : [];
}
async function discoverConnection() {
  const server = await rpc("server/discover");
  const versions = server.supportedVersions;
  if (!Array.isArray(versions) || !versions.includes("2026-07-28")) {
    throw new Error("The server did not advertise MCP protocol version 2026-07-28.");
  }
  const meta = server._meta;
  const serverInfo = typeof meta === "object" && meta !== null ? meta["io.modelcontextprotocol/serverInfo"] : void 0;
  state.serverInfo = typeof serverInfo === "object" && serverInfo !== null ? serverInfo : void 0;
  const discovery = await Promise.allSettled([
    rpc("tools/list"),
    rpc("resources/list"),
    rpc("prompts/list")
  ]);
  if (discovery[0].status === "rejected") throw discovery[0].reason;
  state.tools = asArray(discovery[0].value, "tools");
  state.resources = discovery[1].status === "fulfilled" ? asArray(discovery[1].value, "resources") : [];
  state.prompts = discovery[2].status === "fulfilled" ? asArray(discovery[2].value, "prompts") : [];
  state.capabilityErrors = discovery.slice(1).flatMap(
    (item, index) => item.status === "rejected" ? [`${index === 0 ? "Resources" : "Prompts"}: ${String(item.reason)}`] : []
  );
  state.connected = true;
  state.error = void 0;
  state.selectedTool = state.tools[0]?.name;
  state.selectedPrompt = void 0;
  state.section = "overview";
}
async function connect(token) {
  state.error = void 0;
  state.connecting = true;
  state.token = token.trim();
  state.mode = "production";
  render();
  try {
    await discoverConnection();
  } catch (error) {
    state.connected = false;
    state.token = "";
    state.mode = null;
    state.serverInfo = void 0;
    state.error = error instanceof Error ? error.message : "Could not connect to the MCP server.";
  } finally {
    state.connecting = false;
    render();
  }
}
async function connectDemo() {
  state.error = void 0;
  state.connecting = true;
  state.mode = "demo";
  state.token = "";
  let sessionStarted = false;
  render();
  try {
    const response = await fetch("/demo/session", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: "{}"
    });
    if (!response.ok) {
      const body = await response.json();
      throw new Error(typeof body.error === "string" ? body.error : `Could not start demo session (HTTP ${response.status}).`);
    }
    sessionStarted = true;
    await discoverConnection();
  } catch (error) {
    state.connected = false;
    state.mode = null;
    state.serverInfo = void 0;
    state.error = error instanceof Error ? error.message : "Could not connect to Live Demo Mode.";
    if (sessionStarted) {
      try {
        const cleanup = await fetch("/demo/session", { method: "DELETE" });
        if (!cleanup.ok) state.error += " The demo session could not be cleared.";
      } catch {
        state.error += " The demo session cookie will expire automatically.";
      }
    }
  } finally {
    state.connecting = false;
    render();
  }
}
function disconnect() {
  if (state.mode === "demo") void fetch("/demo/session", { method: "DELETE" });
  state.token = "";
  state.mode = null;
  state.connected = false;
  state.tools = [];
  state.resources = [];
  state.prompts = [];
  state.selectedTool = void 0;
  state.selectedPrompt = void 0;
  state.activity = [];
  state.detail = void 0;
  state.detailContent = void 0;
  state.serverInfo = void 0;
  state.error = void 0;
  state.capabilityErrors = [];
  render();
}
function toolForm(tool) {
  const panel = node("section", "panel tool-form");
  panel.append(node("div", "eyebrow", "LIVE MCP TOOL"));
  panel.append(node("h3", "panel-title", tool.name));
  panel.append(node("p", "muted", tool.description ?? "No description provided by the server."));
  const schema = tool.inputSchema ?? { type: "object", properties: {} };
  const fields = schema.properties ?? {};
  const required = new Set(schema.required ?? []);
  const form = node("form", "schema-form");
  const errors = node("p", "form-error");
  const fieldInputs = /* @__PURE__ */ new Map();
  for (const [name, field] of Object.entries(fields)) {
    const label = node("label", "field");
    const title = node("span", "field-label", `${field.title ?? name}${required.has(name) ? " *" : ""}`);
    label.append(title);
    if (field.description) label.append(node("span", "field-description", field.description));
    let input;
    if (field.enum) {
      input = node("select", "input");
      for (const choice of field.enum) {
        const option = node("option", void 0, String(choice));
        option.value = String(choice);
        input.append(option);
      }
    } else if (field.type === "boolean") {
      input = node("input", "input checkbox");
      input.type = "checkbox";
      input.checked = field.default === true;
    } else if (field.type === "object" || field.type === "array") {
      input = node("textarea", "input json-field");
      input.placeholder = field.type === "array" ? "[]" : "{}";
      if (field.default !== void 0) input.value = pretty(field.default);
    } else {
      input = node("input", "input");
      input.type = field.type === "number" || field.type === "integer" ? "number" : "text";
      if (field.type === "integer") input.step = "1";
      if (field.minimum !== void 0) input.min = String(field.minimum);
      if (field.maximum !== void 0) input.max = String(field.maximum);
      if (field.default !== void 0) input.value = String(field.default);
    }
    input.name = name;
    input.setAttribute("aria-label", title.textContent ?? name);
    label.append(input);
    form.append(label);
    fieldInputs.set(name, input);
  }
  if (Object.keys(fields).length === 0) form.append(node("p", "empty-inline", "This tool takes no input."));
  const submit = node("button", "button primary", state.busy ? "Running\u2026" : "Run tool");
  submit.type = "submit";
  submit.disabled = state.busy || !state.connected;
  form.append(errors, submit);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void (async () => {
      errors.textContent = "";
      const args = {};
      try {
        for (const [name, field] of Object.entries(fields)) {
          const input = fieldInputs.get(name);
          if (!input) continue;
          if (input instanceof HTMLInputElement && input.type === "checkbox") {
            if (input.checked || required.has(name)) args[name] = input.checked;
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
            if (!Number.isFinite(value) || field.type === "integer" && !Number.isInteger(value)) {
              throw new Error(`${field.title ?? name} must be a valid ${field.type}.`);
            }
            if (field.minimum !== void 0 && value < field.minimum) throw new Error(`${name} must be at least ${field.minimum}.`);
            if (field.maximum !== void 0 && value > field.maximum) throw new Error(`${name} must be no more than ${field.maximum}.`);
            args[name] = value;
          } else if (field.type === "object" || field.type === "array") {
            args[name] = JSON.parse(raw);
          } else {
            if (field.minLength !== void 0 && raw.length < field.minLength) throw new Error(`${name} is too short.`);
            if (field.maxLength !== void 0 && raw.length > field.maxLength) throw new Error(`${name} is too long.`);
            args[name] = raw;
          }
        }
        await executeTool(tool.name, args);
      } catch (error) {
        errors.textContent = error instanceof Error ? error.message : "Input validation failed.";
      }
    })();
  });
  panel.append(form);
  if (state.detail) {
    const result = node("section", "result-panel");
    result.append(node("div", "eyebrow", "ACTUAL SERVER RESPONSE"));
    result.append(node("h4", "panel-title", state.detail));
    result.append(node("pre", "code-block", pretty(state.detailContent)));
    panel.append(result);
  }
  if (state.error) panel.append(node("div", "notice danger", state.error));
  return panel;
}
async function executeTool(name, args) {
  state.busy = true;
  state.error = void 0;
  render();
  const started = performance.now();
  try {
    const result = await rpc("tools/call", { name, arguments: args });
    const duration = Math.round(performance.now() - started);
    state.detail = name;
    state.detailContent = {
      structuredContent: result.structuredContent,
      content: result.content,
      isError: result.isError
    };
    const toolError = result.isError === true;
    state.error = toolError ? result.content?.filter((item) => item.type === "text").map((item) => item.text).join("\n") || `${name} returned an MCP error.` : void 0;
    state.activity.unshift({ tool: name, duration, success: !toolError, at: /* @__PURE__ */ new Date(), summary: state.error ?? "Completed by the MCP server." });
    state.activity = state.activity.slice(0, 20);
  } catch (error) {
    const duration = Math.round(performance.now() - started);
    state.error = error instanceof Error ? error.message : "Tool execution failed.";
    state.activity.unshift({ tool: name, duration, success: false, at: /* @__PURE__ */ new Date(), summary: state.error });
    state.activity = state.activity.slice(0, 20);
  } finally {
    state.busy = false;
    render();
  }
}
async function resetDemoData() {
  if (!window.confirm("Reset only the isolated DEMO DATA dataset?\nThis cannot affect production records.")) return;
  await executeTool("reset_demo_data", {});
  if (!state.error) await executeTool("demo_get_sales_summary", {});
}
function environmentLabel() {
  return state.environment;
}
async function loadEnvironment() {
  try {
    const response = await fetch("/dashboard-config", { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`Environment lookup returned HTTP ${response.status}.`);
    const data = await response.json();
    const labels = {
      local: "Local",
      staging: "Staging",
      production: "Production",
      "remote-unclassified": "Remote \xB7 environment not declared"
    };
    state.environment = typeof data.environment === "string" ? labels[data.environment] ?? "Remote \xB7 environment not declared" : "Remote \xB7 environment not declared";
  } catch {
    state.environment = ["localhost", "127.0.0.1", "::1"].includes(location.hostname) ? "Local" : "Remote \xB7 status unavailable";
  }
  render();
}
function renderOverview() {
  const page = node("div", "page overview-page");
  const hero = node("section", "hero");
  const heroCopy = node("div", "hero-copy");
  heroCopy.append(node("div", "eyebrow", state.mode === "demo" ? "DEMO DATA \xB7 ISOLATED DATABASE" : "STOCKROOM \xB7 MCP WORKSPACE"));
  heroCopy.append(node("h1", "hero-title", "Your operations, in context."));
  heroCopy.append(node("p", "hero-subtitle", "A live window into the tools and data your MCP server actually exposes."));
  const status = node("div", state.connected ? "connection-pill online" : "connection-pill offline");
  status.append(node("span", "status-dot"));
  status.append(node("span", void 0, state.mode === "demo" ? "DEMO MODE \xB7 isolated sample data" : state.connected ? "Connected \xB7 discovery succeeded" : "Not connected"));
  hero.append(heroCopy, status);
  page.append(hero);
  const stats = node("section", "stats-grid");
  const statData = [
    ["Tools", state.connected ? String(state.tools.length) : "\u2014", "Discovered from this server"],
    ["Resources", state.connected ? String(state.resources.length) : "\u2014", "Available to inspect"],
    ["Prompts", state.connected ? String(state.prompts.length) : "\u2014", "Available to run"]
  ];
  for (const [label, value, caption] of statData) {
    const card = node("article", "stat-card");
    card.append(node("span", "stat-label", label), node("strong", "stat-value", value), node("span", "stat-caption", caption));
    stats.append(card);
  }
  const env = node("article", "stat-card environment-card");
  env.append(node("span", "stat-label", "Environment"), node("strong", "stat-value env-value", environmentLabel()), node("span", "stat-caption", "Worker-reported; remote environments require configuration."));
  stats.append(env);
  page.append(stats);
  const columns = node("section", "overview-columns");
  const live = node("article", "panel live-panel");
  live.append(node("div", "eyebrow", "SERVER SNAPSHOT"));
  live.append(node("h2", "panel-title", "Capability overview"));
  if (state.connected) {
    live.append(node("p", "muted", "Counts above came from MCP discovery on this connection. Business data is loaded only when you run a read tool."));
    if (state.capabilityErrors.length) {
      const warning = node("div", "notice warning");
      warning.append(node("strong", void 0, "Some capabilities could not be listed."));
      warning.append(node("p", void 0, state.capabilityErrors.join(" ")));
      live.append(warning);
    }
    live.append(button("Explore tools", "button primary", () => navigate("tools")));
  } else {
    live.append(node("p", "muted", "Connect with a valid access token to discover this server\u2019s tools, resources and prompts. No server status or business metrics are assumed."));
    if (state.error) live.append(node("div", "notice danger", state.error));
    const actions = node("div", "top-actions");
    actions.append(button(state.connecting ? "Connecting\u2026" : "Connect to server", "button subtle", showConnectDialog));
    actions.append(button(state.connecting ? "Starting\u2026" : "Explore Live Demo", "button primary", connectDemo));
    live.append(actions);
  }
  columns.append(live);
  const history = node("article", "panel history-panel");
  history.append(node("div", "eyebrow", "THIS BROWSER SESSION"));
  history.append(node("h2", "panel-title", "Recent executions"));
  if (state.activity.length) {
    for (const item of state.activity.slice(0, 4)) {
      const row = node("div", "activity-row");
      row.append(node("span", item.success ? "activity-mark success" : "activity-mark failure", item.success ? "\u2713" : "!"));
      const copy = node("div", "activity-copy");
      copy.append(node("strong", void 0, item.tool), node("span", "muted small", `${item.summary} ${item.duration} ms`));
      row.append(copy);
      history.append(row);
    }
  } else {
    history.append(node("div", "empty-state", "No tool calls have been made from this browser session."));
  }
  columns.append(history);
  page.append(columns);
  page.append(connectionGuide());
  return page;
}
function connectionGuide() {
  const guide = node("section", "panel guide-panel");
  guide.append(node("div", "eyebrow", "CONNECT A CLIENT"));
  guide.append(node("h2", "panel-title", "One server. Two entry points."));
  guide.append(node("p", "muted", "Use the web workspace to inspect the live server, or connect an MCP-compatible client directly to the protocol endpoint."));
  const details = node("div", "endpoint-row");
  const url = node("code", "endpoint-code", `${location.origin}/mcp`);
  details.append(node("span", "field-label", "Streamable HTTP endpoint"), url, button("Copy", "button subtle small-button", async () => {
    await navigator.clipboard.writeText(`${location.origin}/mcp`);
    const copyButton = details.querySelector("button");
    if (copyButton) copyButton.textContent = "Copied";
  }));
  guide.append(details);
  const callout = node("div", "notice warning");
  callout.append(node("strong", void 0, "Production access needs a configured token issuer."));
  callout.append(node("p", void 0, "The current Worker verifies signed bearer tokens but this repository does not issue production tokens. Use Live Demo Mode to explore the isolated sample database without pasting credentials."));
  guide.append(callout);
  return guide;
}
function renderDemo() {
  const page = node("div", "page");
  page.append(pageHeading("Live Demo Mode", "Explore persisted sample orders and inventory through the same MCP tools used by the dashboard."));
  const banner = node("section", "panel demo-banner");
  banner.append(node("span", "demo-badge", "DEMO DATA"));
  banner.append(node("h2", "panel-title", state.mode === "demo" ? "You are in the isolated demo workspace" : "A safe, no-token product tour"));
  banner.append(node("p", "muted", "Demo records live in a dedicated database and are never read from or written to the production database. Sample figures are not real business activity."));
  if (state.mode === "demo" && state.connected) {
    banner.append(button("Reset demo dataset", "button subtle", resetDemoData));
    banner.append(button("Explore MCP tools", "button primary", () => navigate("tools")));
  } else {
    if (state.error) banner.append(node("div", "notice danger", state.error));
    banner.append(button(state.connecting ? "Starting demo\u2026" : "Start Live Demo", "button primary", connectDemo));
  }
  page.append(banner);
  if (state.error) page.append(node("div", "notice danger", state.error));
  const modules = node("div", "catalog-grid");
  const supported = [
    ["Sales & orders", "Persisted sample orders and totals calculated from their order lines.", "demo_list_orders"],
    ["Create a sample order", "Use sample customer and product IDs; the order total and demo stock update are persisted.", "demo_create_order"],
    ["Inventory", "Sample SKUs, stock levels, reorder points, and reasoned stock adjustments.", "list_inventory"],
    ["Customers", "Isolated sample customer records, labeled DEMO DATA.", "demo_list_customers"],
    ["Suppliers & procurement", "Sample suppliers and purchase-order drafts; no supplier is contacted.", "list_suppliers"],
    ["Analytics", "Sales summary is calculated from persisted sample orders.", "demo_get_sales_summary"]
  ];
  for (const [title, description, toolName] of supported) {
    const card = node("article", "panel catalog-card");
    card.append(node("div", "eyebrow", "SUPPORTED \xB7 DEMO DATA"));
    card.append(node("h3", "panel-title", title));
    card.append(node("p", "muted small", description));
    if (state.mode === "demo" && state.connected && state.tools.some((tool) => tool.name === toolName)) {
      card.append(button("Open in tool explorer", "button subtle", () => {
        state.selectedTool = toolName;
        navigate("tools");
      }));
    } else if (state.mode !== "demo") {
      card.append(button("Start demo to explore", "button subtle", connectDemo));
    }
    modules.append(card);
  }
  for (const [title, description] of [
    ["AI Business Assistant", "No AI provider or model is configured; this workspace will not fabricate answers."],
    ["Invoices & payments", "The current Step 21 database has no invoice or payment schema, so these records are not simulated."]
  ]) {
    const card = node("article", "panel catalog-card unsupported-card");
    card.append(node("div", "eyebrow", "NOT AVAILABLE"));
    card.append(node("h3", "panel-title", title));
    card.append(node("p", "muted small", description));
    modules.append(card);
  }
  page.append(modules);
  return page;
}
function renderTools() {
  const page = node("div", "page");
  page.append(pageHeading("Tools explorer", "Inspect the server\u2019s actual tool descriptions and input schemas, then run a tool against the authenticated MCP endpoint."));
  if (!state.connected) {
    page.append(needsConnection());
    return page;
  }
  const grid = node("div", "tools-layout");
  const list = node("section", "panel tool-list");
  list.append(node("div", "eyebrow", `${state.tools.length} DISCOVERED`));
  for (const tool of state.tools) {
    const item = button("", state.selectedTool === tool.name ? "tool-item selected" : "tool-item", () => {
      state.selectedTool = tool.name;
      state.detail = void 0;
      state.detailContent = void 0;
      render();
      void loadEnvironment();
    });
    item.append(node("strong", void 0, tool.name));
    item.append(node("span", "muted small", tool.description ?? "No description provided."));
    list.append(item);
  }
  if (!state.tools.length) list.append(node("p", "empty-state", "The server reported no tools."));
  grid.append(list);
  const selected = state.tools.find((tool) => tool.name === state.selectedTool);
  if (selected) {
    const detail = node("div", "tool-detail");
    detail.append(toolForm(selected));
    const schema = node("details", "panel schema-panel");
    schema.append(node("summary", void 0, "View input schema"));
    schema.append(node("pre", "code-block", pretty(selected.inputSchema ?? {})));
    detail.append(schema);
    grid.append(detail);
  } else {
    grid.append(node("section", "panel empty-state", "Select a discovered tool to inspect its schema."));
  }
  page.append(grid);
  return page;
}
function renderCatalog() {
  const page = node("div", "page");
  page.append(pageHeading("Resources & prompts", "Read resources and run prompts only when the connected server advertises them."));
  if (!state.connected) {
    page.append(needsConnection());
    return page;
  }
  const tabs = node("div", "segmented");
  tabs.append(button(`Resources \xB7 ${state.resources.length}`, state.catalog === "resources" ? "segment active" : "segment", () => {
    state.catalog = "resources";
    render();
  }));
  tabs.append(button(`Prompts \xB7 ${state.prompts.length}`, state.catalog === "prompts" ? "segment active" : "segment", () => {
    state.catalog = "prompts";
    render();
  }));
  page.append(tabs);
  const items = state.catalog === "resources" ? state.resources : state.prompts;
  const catalog = node("div", "catalog-grid");
  for (const item of items) {
    const card = node("article", "panel catalog-card");
    card.append(node("div", "eyebrow", state.catalog === "resources" ? "RESOURCE" : "PROMPT"));
    card.append(node("h3", "panel-title", item.name));
    card.append(node("p", "muted small", item.description ?? (state.catalog === "resources" ? item.uri : "No description provided.")));
    if (state.catalog === "resources") {
      card.append(button("Read resource", "button subtle", async () => {
        await inspectCatalogItem(item.name, "resources/read", { uri: item.uri });
      }));
    } else {
      const prompt = item;
      const args = prompt.arguments ?? [];
      if (!args.length) {
        card.append(button("Get prompt", "button subtle", async () => {
          await inspectCatalogItem(prompt.name, "prompts/get", { name: prompt.name, arguments: {} });
        }));
      } else {
        const form = node("form", "schema-form");
        const promptInputs = /* @__PURE__ */ new Map();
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
          promptInputs.set(argument.name, input);
        }
        const submit = node("button", "button subtle", "Get prompt");
        submit.type = "submit";
        form.append(submit);
        form.addEventListener("submit", (event) => {
          event.preventDefault();
          const values = {};
          for (const argument of args) {
            const value = promptInputs.get(argument.name)?.value.trim();
            if (value) values[argument.name] = value;
          }
          void inspectCatalogItem(prompt.name, "prompts/get", { name: prompt.name, arguments: values });
        });
        card.append(form);
      }
    }
    catalog.append(card);
  }
  async function inspectCatalogItem(name, method, params) {
    state.error = void 0;
    try {
      const result = await rpc(method, params);
      state.detail = name;
      state.detailContent = result;
    } catch (error) {
      state.error = error instanceof Error ? error.message : "The request failed.";
    }
    render();
  }
  if (!items.length) catalog.append(node("div", "panel empty-state", `No ${state.catalog} were advertised by this server.`));
  page.append(catalog);
  if (state.error) page.append(node("div", "notice danger", state.error));
  if (state.detail) {
    const result = node("section", "panel result-panel");
    result.append(node("div", "eyebrow", "ACTUAL SERVER RESPONSE"));
    result.append(node("h3", "panel-title", state.detail));
    result.append(node("pre", "code-block", pretty(state.detailContent)));
    page.append(result);
  }
  return page;
}
function renderActivity() {
  const page = node("div", "page");
  page.append(pageHeading("Execution history", "A local-only record of calls made in this browser session. It is not server-side audit history."));
  const panel = node("section", "panel history-full");
  panel.append(node("div", "eyebrow", "SESSION-LOCAL \xB7 NOT PERSISTED"));
  if (state.activity.length) {
    const table = node("div", "activity-list");
    for (const item of state.activity) {
      const row = node("div", "activity-row");
      row.append(node("span", item.success ? "activity-mark success" : "activity-mark failure", item.success ? "\u2713" : "!"));
      const copy = node("div", "activity-copy");
      copy.append(node("strong", void 0, item.tool), node("span", "muted small", `${item.at.toLocaleTimeString()} \xB7 ${item.duration} ms \xB7 ${item.summary}`));
      row.append(copy);
      table.append(row);
    }
    panel.append(table);
  } else {
    panel.append(node("div", "empty-state", "No calls have been made during this session."));
  }
  page.append(panel);
  return page;
}
function renderGuide() {
  const page = node("div", "page");
  page.append(pageHeading("Connection guide", "Connect an MCP client using the server\u2019s actual endpoint and transport."));
  page.append(connectionGuide());
  const grid = node("div", "guide-grid");
  const transport = node("article", "panel");
  transport.append(node("div", "eyebrow", "PROTOCOL"));
  transport.append(node("h3", "panel-title", "Streamable HTTP"));
  transport.append(node("p", "muted", "The MCP protocol is served separately at /mcp. The root route is this browser dashboard; it is not the protocol endpoint."));
  const auth = node("article", "panel");
  auth.append(node("div", "eyebrow", "ACCESS"));
  auth.append(node("h3", "panel-title", "Production identity is not yet issuable"));
  auth.append(node("p", "muted", "The Worker accepts only signed HS256 tokens with the configured issuer, audience, subject, company and role claims. No production token issuer is implemented here, so do not use test tokens."));
  const demo = node("article", "panel");
  demo.append(node("div", "eyebrow", "JUDGE ACCESS"));
  demo.append(node("h3", "panel-title", "Live Demo Mode"));
  demo.append(node("p", "muted", "Starts a short-lived, HTTP-only demo session and uses a separate database. No token is pasted or stored in browser JavaScript."));
  demo.append(button("Explore Live Demo", "button primary", connectDemo));
  grid.append(transport, auth, demo);
  page.append(grid);
  return page;
}
function needsConnection() {
  const card = node("section", "panel needs-connection");
  card.append(node("div", "eyebrow", "AUTHENTICATION REQUIRED"));
  card.append(node("h2", "panel-title", "Connect to load live capabilities"));
  card.append(node("p", "muted", "A valid bearer token is required by the MCP server. The dashboard does not store it on disk."));
  if (state.error) card.append(node("div", "notice danger", state.error));
  card.append(button("Connect", "button primary", showConnectDialog));
  card.append(button("Explore Live Demo \xB7 no token", "button subtle", connectDemo));
  return card;
}
function pageHeading(title, subtitle) {
  const heading = node("header", "page-heading");
  heading.append(node("div", "eyebrow", workspace.toUpperCase()));
  heading.append(node("h1", "page-title", title));
  heading.append(node("p", "page-subtitle", subtitle));
  return heading;
}
function showConnectDialog() {
  const overlay = node("div", "dialog-overlay");
  const dialog = node("section", "dialog");
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-labelledby", "connect-title");
  const close = button("\xD7", "dialog-close", () => overlay.remove());
  close.setAttribute("aria-label", "Close connection dialog");
  dialog.append(close);
  dialog.append(node("div", "eyebrow", "SECURE SESSION"));
  const title = node("h2", "panel-title", "Connect your MCP server");
  title.id = "connect-title";
  dialog.append(title);
  dialog.append(node("p", "muted", "Paste a valid bearer token for this server. It is held in memory only and sent over this same-origin HTTPS connection."));
  const form = node("form", "connect-form");
  const label = node("label", "field");
  label.append(node("span", "field-label", "Bearer token"));
  const input = node("input", "input");
  input.type = "password";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.required = true;
  input.setAttribute("aria-label", "Bearer token");
  label.append(input);
  form.append(label);
  const error = node("p", "form-error", state.error ?? "");
  form.append(error);
  const submit = node("button", "button primary", state.connecting ? "Connecting\u2026" : "Connect");
  submit.type = "submit";
  submit.disabled = state.connecting;
  form.append(submit);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void connect(input.value);
    overlay.remove();
  });
  dialog.append(form);
  dialog.append(node("div", "eyebrow demo-dialog-label", "JUDGE ACCESS \xB7 NO TOKEN REQUIRED"));
  dialog.append(button("Explore Live Demo", "button subtle", async () => {
    overlay.remove();
    await connectDemo();
  }));
  overlay.append(dialog);
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) overlay.remove();
  });
  document.body.append(overlay);
  input.focus();
}
function render() {
  root.dataset.theme = state.theme;
  root.replaceChildren();
  const shell = node("div", "app-shell");
  const sidebar = node("aside", "sidebar");
  const brand = node("div", "brand");
  brand.append(node("span", "brand-mark", "S"));
  const brandText = node("div", "brand-text");
  brandText.append(node("strong", void 0, "stockroom"), node("span", "brand-caption", "MCP WORKSPACE"));
  brand.append(brandText);
  sidebar.append(brand);
  const nav = node("nav", "side-nav");
  const links = [
    ["overview", "Overview", "\u25C8"],
    ["demo", "Live Demo", "\u2726"],
    ["tools", "Tools explorer", "\u2318"],
    ["catalog", "Resources & prompts", "\u25A4"],
    ["activity", "Execution history", "\u2197"],
    ["guide", "Connection guide", "\u25CE"]
  ];
  for (const [id, label, icon] of links) {
    const link = button("", state.section === id ? "nav-link active" : "nav-link", () => navigate(id));
    link.append(node("span", "nav-icon", icon), node("span", void 0, label));
    nav.append(link);
  }
  sidebar.append(nav);
  const sidebarFoot = node("div", "sidebar-foot");
  const connection = node("div", "sidebar-connection");
  connection.append(node("span", state.connected ? "status-dot" : "status-dot muted-dot"));
  const connectionLabel = node("div");
  connectionLabel.append(node("strong", void 0, state.connected ? "Server connected" : "No active connection"));
  connectionLabel.append(node("span", "muted small", environmentLabel()));
  connection.append(connectionLabel);
  sidebarFoot.append(connection);
  sidebar.append(sidebarFoot);
  const body = node("div", "main-column");
  const topbar = node("header", "topbar");
  const breadcrumb = node("div", "breadcrumbs");
  breadcrumb.append(node("span", "muted", "Workspace"), node("span", "breadcrumb-divider", "/"), node("strong", void 0, sectionTitle(state.section)));
  const actions = node("div", "top-actions");
  actions.append(button(state.theme === "light" ? "\u25D0 Theme" : "\u25D1 Theme", "button subtle", () => {
    state.theme = state.theme === "light" ? "dark" : "light";
    localStorage.setItem("stockroom-theme", state.theme);
    render();
  }));
  if (state.mode === "demo" && state.connected) {
    actions.append(node("span", "demo-badge", "DEMO MODE"));
    actions.append(button("Reset demo", "button subtle", resetDemoData));
  }
  actions.append(state.connected ? button("Disconnect", "button subtle", disconnect) : button("Connect", "button primary", showConnectDialog));
  topbar.append(breadcrumb, actions);
  body.append(topbar);
  const main = node("main", "content");
  if (state.section === "overview") main.append(renderOverview());
  else if (state.section === "demo") main.append(renderDemo());
  else if (state.section === "tools") main.append(renderTools());
  else if (state.section === "catalog") main.append(renderCatalog());
  else if (state.section === "activity") main.append(renderActivity());
  else main.append(renderGuide());
  body.append(main);
  shell.append(sidebar, body);
  root.append(shell);
}
function sectionTitle(section) {
  return {
    overview: "Overview",
    demo: "Live Demo",
    tools: "Tools explorer",
    catalog: "Resources & prompts",
    activity: "Execution history",
    guide: "Connection guide"
  }[section] ?? "Overview";
}
function navigate(section) {
  state.section = section;
  render();
}
async function restoreDemoSession() {
  try {
    const response = await fetch("/demo/session", { headers: { Accept: "application/json" } });
    if (response.status === 204) return;
    if (!response.ok) return;
    state.mode = "demo";
    await discoverConnection();
    render();
  } catch {
    state.mode = null;
  }
}
render();
void restoreDemoSession();
