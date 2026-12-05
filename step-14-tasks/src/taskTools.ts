import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { getReportState } from "./reportStore";
import { reportBelongsToTenant, reportIdForTenant, type ReportParams } from "./salesReport";
import type { Tenant } from "./index";
import { isCurrentMember } from "./membership";

export const taskStatusSchema = z.enum(["working", "input_required", "completed", "failed", "cancelled"]);
export type TaskStatus = z.infer<typeof taskStatusSchema>;

export function mapTaskStatus(platformStatus: string, currentStep?: string): TaskStatus {
  if (platformStatus === "complete") return "completed";
  if (platformStatus === "errored") return "failed";
  if (platformStatus === "terminated") return "cancelled";
  if (currentStep === "waiting_for_approval") return "input_required";
  return "working";
}

export function attachTaskTools(server: McpServer, tenant: Tenant, env: Env): void {
  server.registerTool("start_task", {
    title: "Start Long-Running Task",
    description: "Start a durable sales-report job and return a task ID for status checks or cancellation.",
    inputSchema: z.object({}),
    outputSchema: z.object({ taskId: z.string(), status: taskStatusSchema }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }, async () => {
    const taskId = reportIdForTenant(tenant.orgId, crypto.randomUUID());
    const params: ReportParams = {
      orgId: tenant.orgId,
      userId: tenant.userId,
      requestId: crypto.randomUUID(),
      reportId: taskId,
    };
    await env.SALES_REPORT.create({ id: taskId, params });
    return {
      content: [{ type: "text", text: "Task started. Use get_task_status to check progress." }],
      structuredContent: { taskId, status: "working" as const },
    };
  });

  server.registerTool("get_task_status", {
    title: "Get Task Status",
    description: "Check a task started by your company; task IDs cannot be used across companies.",
    inputSchema: z.object({ taskId: z.string().min(1).max(128) }),
    outputSchema: z.object({ taskId: z.string(), status: taskStatusSchema, currentStep: z.string() }),
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ taskId }) => {
    if (!reportBelongsToTenant(taskId, tenant.orgId)) {
      return { isError: true, content: [{ type: "text", text: "Task not found." }] };
    }
    try {
      const instance = await env.SALES_REPORT.get(taskId);
      const run = await instance.status();
      let state: Awaited<ReturnType<typeof getReportState>>;
      try {
        state = await getReportState(env, tenant.orgId, taskId);
      } catch {
        state = undefined;
      }
      const currentStep = state?.currentStep ?? (run.status === "complete" ? "complete" : "queued");
      const status = mapTaskStatus(run.status, currentStep);
      return {
        content: [{ type: "text", text: `Task status: ${status}; current step: ${currentStep}.` }],
        structuredContent: { taskId, status, currentStep },
      };
    } catch {
      return { isError: true, content: [{ type: "text", text: "Task not found." }] };
    }
  });

  server.registerTool("cancel_task", {
    title: "Cancel Task",
    description: "Cancel your company's unfinished task. Completed or unknown tasks cannot be cancelled.",
    inputSchema: z.object({ taskId: z.string().min(1).max(128) }),
    outputSchema: z.object({ taskId: z.string(), status: z.literal("cancelled") }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  }, async ({ taskId }) => {
    if (!reportBelongsToTenant(taskId, tenant.orgId)) {
      return { isError: true, content: [{ type: "text", text: "Task not found." }] };
    }
    if (!(await isCurrentMember(env, tenant.orgId, tenant.userId))) {
      return { isError: true, content: [{ type: "text", text: "Forbidden: current company membership required." }] };
    }
    try {
      const instance = await env.SALES_REPORT.get(taskId);
      await instance.terminate();
      return {
        content: [{ type: "text", text: "Task cancelled." }],
        structuredContent: { taskId, status: "cancelled" as const },
      };
    } catch {
      return { isError: true, content: [{ type: "text", text: "Task could not be cancelled; it may already be finished." }] };
    }
  });
}
