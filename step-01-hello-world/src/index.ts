import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

const greetInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .describe("The name of the person to greet."),
});

const greetOutputSchema = z.object({
  greeting: z.string(),
});

const getTimeInputSchema = z.object({
  timezone: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe(
      "Optional IANA timezone name (for example 'UTC', 'Asia/Karachi', or 'America/New_York'). Defaults to 'UTC'.",
    ),
});

const getTimeOutputSchema = z.object({
  timezone: z.string(),
  isoTime: z.string(),
  formattedTime: z.string(),
});

/**
 * Builds a fresh stateless McpServer instance for a single request.
 * Keeping construction and tool registration per-request ensures concurrent callers never share state.
 */
function createServer(): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-01",
    version: "0.1.0",
  });

  server.registerTool(
    "greet",
    {
      title: "Greet",
      description:
        "Return a friendly greeting for a person by name. Use this when the user asks to greet or welcome someone, not for checking the time.",
      inputSchema: greetInputSchema,
      outputSchema: greetOutputSchema,
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ name }) => {
      const greeting = `Hello, ${name}! Welcome to Stockroom.`;
      return {
        content: [{ type: "text", text: greeting }],
        structuredContent: { greeting },
      };
    },
  );

  server.registerTool(
    "get_time",
    {
      title: "Get Current Time",
      description:
        "Return the current date and time, optionally formatted for a specific IANA timezone such as 'Asia/Karachi' or 'UTC'. Use this whenever the user asks what time or date it is.",
      inputSchema: getTimeInputSchema,
      outputSchema: getTimeOutputSchema,
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ timezone }) => {
      const targetTimezone = timezone ?? "UTC";
      const now = new Date();

      let formattedTime: string;
      try {
        formattedTime = new Intl.DateTimeFormat("en-US", {
          timeZone: targetTimezone,
          dateStyle: "full",
          timeStyle: "long",
        }).format(now);
      } catch {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Invalid IANA timezone "${targetTimezone}". Pass a valid IANA timezone such as "UTC", "Asia/Karachi", or "America/New_York".`,
            },
          ],
        };
      }

      const output = {
        timezone: targetTimezone,
        isoTime: now.toISOString(),
        formattedTime,
      };

      return {
        content: [
          {
            type: "text",
            text: `Current time in ${targetTimezone}: ${formattedTime}`,
          },
        ],
        structuredContent: output,
      };
    },
  );

  return server;
}

// Create the stateless handler once at module level; it invokes createServer() on each request.
const mcpHandler = createMcpHandler(createServer, {
  route: "/mcp",
});

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/mcp") {
      return mcpHandler(request, env, ctx);
    }
    return Promise.resolve(new Response("Not Found", { status: 404 }));
  },
} satisfies ExportedHandler<Env>;
