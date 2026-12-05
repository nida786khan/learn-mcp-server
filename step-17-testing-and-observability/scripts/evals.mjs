import { readFile, writeFile } from "node:fs/promises";

const evalUrl = new URL("../evals/prompts.json", import.meta.url);
const cases = JSON.parse((await readFile(evalUrl, "utf8")).replace(/^\uFEFF/, ""));

if (!Array.isArray(cases) || cases.length !== 30) throw new Error("Expected exactly 30 prompt cases.");

const ids = new Set();
for (const item of cases) {
  if (!item.id || !item.prompt || !item.expectedTool || !("expectedWidget" in item) || !item.expectedArguments) {
    throw new Error("Every eval needs an id, prompt, expected tool, expected arguments and expected widget.");
  }
  if (typeof item.expectedArguments !== "object" || Array.isArray(item.expectedArguments)) {
    throw new Error(`Eval ${item.id} has invalid expectedArguments.`);
  }
  if (ids.has(item.id)) throw new Error(`Duplicate eval id: ${item.id}`);
  ids.add(item.id);
}
console.log(`Validated ${cases.length} tool-choice eval cases.`);

async function loadDevVars() {
  try {
    const text = await readFile(new URL("../.dev.vars", import.meta.url), "utf8");
    for (const line of text.split(/\r?\n/)) {
      const match = line.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/);
      if (match && process.env[match[1]] === undefined) {
        process.env[match[1]] = match[2].replace(/^"(.*)"$/, "$1");
      }
    }
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
}

await loadDevVars();

function jsonRpcData(text) {
  const eventLine = text.split(/\r?\n/).find((line) => line.startsWith("data: "));
  return JSON.parse(eventLine ? eventLine.slice(6) : text);
}

async function listStagingTools() {
  const stagingUrl = process.env.MCP_STAGING_URL;
  if (!stagingUrl) return null;

  const headers = {
    accept: "application/json, text/event-stream",
    "content-type": "application/json",
    "mcp-protocol-version": "2026-07-28",
  };
  if (process.env.MCP_AUTHORIZATION_TOKEN) {
    headers.authorization = `Bearer ${process.env.MCP_AUTHORIZATION_TOKEN}`;
  }

  const response = await fetch(stagingUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: {},
    }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Staging tools/list failed (${response.status}): ${text}`);

  const payload = jsonRpcData(text);
  if (payload.error) throw new Error(`Staging tools/list returned: ${JSON.stringify(payload.error)}`);
  if (!Array.isArray(payload.result?.tools)) throw new Error("Staging tools/list returned no tool array.");
  return payload.result.tools;
}

async function callAnthropic(apiKey, model, body) {
  const beta = body.betacontent;
  const payload = { ...body };
  delete payload.betacontent;
  const headers = {
    "content-type": "application/json",
    "x-api-key": apiKey,
    "anthropic-version": process.env.ANTHROPIC_API_VERSION ?? "2026-10-21",
  };
  if (beta) headers["anthropic-beta"] = beta;
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Claude API failed (${response.status}): ${text}`);
  return JSON.parse(text);
}

function toolCallBlocks(response, blockType) {
  return (response.content ?? []).filter((block) => block.type === blockType);
}

function stable(value) {
  return JSON.stringify(value, Object.keys(value ?? {}).sort());
}

function argumentsMatch(actual, expected) {
  if (!actual || typeof actual !== "object") return false;
  return stable(actual) === stable(expected);
}

async function runChoiceOnly(stagingTools) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return { status: "skipped", reason: "ANTHROPIC_API_KEY is not set." };
  }
  if (!process.env.MCP_STAGING_URL) {
    return { status: "skipped", reason: "MCP_STAGING_URL is not set." };
  }

  const model = process.env.ANTHROPIC_MODEL ?? "claude-haiku-4-5-20251001";
  const anthropicTools = stagingTools.map((tool) => ({
    name: tool.name,
    description: tool.description ?? "",
    input_schema: tool.inputSchema,
  }));
  const rows = [];

  for (const item of cases) {
    const response = await callAnthropic(apiKey, model, {
      model,
      max_tokens: 500,
      messages: [{ role: "user", content: item.prompt }],
      tools: anthropicTools,
      betacontent: undefined,
    });
    const block = toolCallBlocks(response, "tool_use")[0];
    const passed = block?.name === item.expectedTool && argumentsMatch(block.input, item.expectedArguments);
    rows.push({
      id: item.id,
      prompt: item.prompt,
      expectedTool: item.expectedTool,
      actualTool: block?.name ?? null,
      expectedArguments: item.expectedArguments,
      actualArguments: block?.input ?? null,
      passed,
    });
  }
  return { status: "complete", rows };
}

async function runLiveReadOnly(stagingTools) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  const stagingUrl = process.env.MCP_STAGING_URL;
  if (!apiKey) return { status: "skipped", reason: "ANTHROPIC_API_KEY is not set." };
  if (!stagingUrl) return { status: "skipped", reason: "MCP_STAGING_URL is not set." };

  const readOnlyNames = new Set(
    stagingTools
      .filter((tool) => tool.annotations?.readOnlyHint === true)
      .map((tool) => tool.name),
  );
  const liveCases = cases.filter((item) => readOnlyNames.has(item.expectedTool)).slice(0, 10);
  if (liveCases.length === 0) return { status: "skipped", reason: "No read-only staging tools matched the eval fixtures." };

  const model = process.env.ANTHROPIC_MODEL ?? "claude-haiku-4-5-20251001";
  const mcpServer = {
    type: "url",
    url: stagingUrl,
    name: "stockroom-staging",
  };
  if (process.env.MCP_AUTHORIZATION_TOKEN) {
    mcpServer.authorization_token = process.env.MCP_AUTHORIZATION_TOKEN;
  }

  const configs = Object.fromEntries(
    [...readOnlyNames].map((name) => [name, { enabled: true }]),
  );
  const toolset = {
    type: "mcp_toolset",
    mcp_server_name: "stockroom-staging",
    default_config: { enabled: false },
    configs,
  };
  const rows = [];

  for (const item of liveCases) {
    const response = await callAnthropic(apiKey, model, {
      model,
      max_tokens: 700,
      messages: [{ role: "user", content: item.prompt }],
      mcp_servers: [mcpServer],
      tools: [toolset],
      betacontent: "mcp-client-2025-11-20",
    });
    const block = toolCallBlocks(response, "mcp_tool_use")[0];
    const passed = block?.name === item.expectedTool && argumentsMatch(block.input, item.expectedArguments);
    rows.push({
      id: item.id,
      prompt: item.prompt,
      expectedTool: item.expectedTool,
      actualTool: block?.name ?? null,
      expectedArguments: item.expectedArguments,
      actualArguments: block?.input ?? null,
      passed,
    });
  }
  return { status: "complete", rows };
}

const stagingTools = await listStagingTools();
const choiceOnly = stagingTools ? await runChoiceOnly(stagingTools) : {
  status: "skipped",
  reason: "MCP_STAGING_URL is not set.",
};
const liveReadOnly = stagingTools ? await runLiveReadOnly(stagingTools) : {
  status: "skipped",
  reason: "MCP_STAGING_URL is not set.",
};

const result = {
  generatedAt: new Date().toISOString(),
  choiceOnly,
  liveReadOnly,
};

await writeFile(new URL("../evals/results.json", import.meta.url), `${JSON.stringify(result, null, 2)}\n`);

function percent(rows) {
  if (!rows?.length) return "not run";
  return `${rows.filter((row) => row.passed).length}/${rows.length}`;
}

const choiceRows = choiceOnly.rows ?? [];
const liveRows = liveReadOnly.rows ?? [];
const table = [
  "# Step 17 Evaluation Results",
  "",
  `Generated: ${result.generatedAt}`,
  "",
  "## Choice-only Claude API eval",
  "",
  `Status: ${choiceOnly.status}${choiceOnly.reason ? ` — ${choiceOnly.reason}` : ""}`,
  `Passed: ${percent(choiceRows)}`,
  "",
  "| Case | Expected tool | Actual tool | Arguments | Result |",
  "|---|---|---|---|---|",
  ...choiceRows.map((row) => `| ${row.id} | ${row.expectedTool} | ${row.actualTool ?? "none"} | ${JSON.stringify(row.actualArguments ?? {})} | ${row.passed ? "PASS" : "FAIL"} |`),
  "",
  "## Live read-only MCP connector eval",
  "",
  `Status: ${liveReadOnly.status}${liveReadOnly.reason ? ` — ${liveReadOnly.reason}` : ""}`,
  `Passed: ${percent(liveRows)}`,
  "",
  "| Case | Expected tool | Actual tool | Arguments | Result |",
  "|---|---|---|---|---|",
  ...liveRows.map((row) => `| ${row.id} | ${row.expectedTool} | ${row.actualTool ?? "none"} | ${JSON.stringify(row.actualArguments ?? {})} | ${row.passed ? "PASS" : "FAIL"} |`),
  "",
  "## Manual client pass",
  "",
  "Not run by this script. Record first-pass and final results for claude.ai or Claude Desktop and ChatGPT in this table.",
  "",
  "| Client | First pass | Final pass | Notes |",
  "|---|---|---|---|",
  "| claude.ai / Claude Desktop | Not run | Not run | |",
  "| ChatGPT | Not run | Not run | |",
  "",
].join("\n");
await writeFile(new URL("../evals/results.md", import.meta.url), table);

if (choiceOnly.status === "complete") {
  console.log(`Choice-only: ${choiceRows.filter((row) => row.passed).length}/${choiceRows.length} passed.`);
}
if (liveReadOnly.status === "complete") {
  console.log(`Live read-only MCP: ${liveRows.filter((row) => row.passed).length}/${liveRows.length} passed.`);
}
