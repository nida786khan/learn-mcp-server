import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import { isCurrentAdmin, isCurrentMember } from "./membership";
import { readSalesSummary, saveReport, summarizeSales, type ReportSummary } from "./reportStore";

export type ReportParams = {
  orgId: string;
  userId: string;
  requestId: string;
  reportId: string;
};

export type SalesReport = ReportSummary & {
  approved: boolean;
  published: boolean;
};

export function reportIdForTenant(orgId: string, id: string): string {
  const tenantKey = Array.from(new TextEncoder().encode(orgId), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `org_${tenantKey}_${id}`;
}

export function reportBelongsToTenant(reportId: string, orgId: string): boolean {
  const tenantKey = Array.from(new TextEncoder().encode(orgId), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return reportId.startsWith(`org_${tenantKey}_`);
}

export function mapWorkflowStatus(status: string): "working" | "complete" | "failed" | "cancelled" {
  if (status === "complete") return "complete";
  if (status === "errored") return "failed";
  if (status === "terminated") return "cancelled";
  return "working";
}

export class SalesReportWorkflow extends WorkflowEntrypoint<Env, ReportParams> {
  async run(event: Readonly<WorkflowEvent<ReportParams>>, step: WorkflowStep): Promise<SalesReport> {
    const params = event.payload;
    if (!(await isCurrentMember(this.env, params.orgId, params.userId))) {
      throw new Error("Report refused because the starter no longer has company membership.");
    }
    await step.do("open-report", async () => {
      if (!(await isCurrentMember(this.env, params.orgId, params.userId))) {
        throw new Error("Report creation refused because the starter no longer has company membership.");
      }
      await saveReport(this.env, summarizeSales(params, []), false, "reading_sales");
      return true;
    });
    const sales = await step.do("read-sales-pages", async () => {
      if (!(await isCurrentMember(this.env, params.orgId, params.userId))) {
        throw new Error("Report read refused because the starter no longer has company membership.");
      }
      return readSalesSummary(this.env, params);
    });
    const report = await step.do("compute-report", async () => sales);
    await step.do("save-report", async () => {
      if (!(await isCurrentMember(this.env, params.orgId, params.userId))) {
        throw new Error("Report save refused because the starter no longer has company membership.");
      }
      await saveReport(this.env, report, false, "waiting_for_approval");
      return true;
    });
    const approval = await step.waitForEvent<{ approved: boolean; approvedBy: string }>("manager-approval", {
      type: "report-approved",
      timeout: "24 hours",
    });
    if (!approval.payload.approved) {
      await step.do("record-decline", async () => {
        if (!(await isCurrentMember(this.env, params.orgId, params.userId))) {
          throw new Error("Report update refused because the starter no longer has company membership.");
        }
        await saveReport(this.env, report, false, "approval_declined");
        return true;
      });
      return { ...report, approved: false, published: false };
    }
    return step.do("publish-report", async () => {
      const approverIsAdmin = await isCurrentAdmin(this.env, params.orgId, approval.payload.approvedBy);
      const starterIsMember = await isCurrentMember(this.env, params.orgId, params.userId);
      if (!approverIsAdmin || !starterIsMember) {
        throw new Error("Report publication refused because the approver or report starter no longer has the required company membership.");
      }
      const published = { ...report, approved: true, published: true };
      await saveReport(this.env, report, true, "complete");
      return published;
    });
  }
}
