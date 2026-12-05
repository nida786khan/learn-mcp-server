import { describe, expect, it } from "vitest";
import { mapTaskStatus } from "../src/taskTools";
import { reportBelongsToTenant, reportIdForTenant } from "../src/salesReport";

describe("plain-tool task fallback", () => {
  it("maps Workflow run records to documented TaskStatus values", () => {
    expect(mapTaskStatus("queued")).toBe("working");
    expect(mapTaskStatus("running")).toBe("working");
    expect(mapTaskStatus("running", "waiting_for_approval")).toBe("input_required");
    expect(mapTaskStatus("complete")).toBe("completed");
    expect(mapTaskStatus("errored")).toBe("failed");
    expect(mapTaskStatus("terminated")).toBe("cancelled");
  });

  it("does not allow another tenant to address a run ID", () => {
    const taskId = reportIdForTenant("company/a", "run-1");
    expect(taskId).toMatch(/^[a-zA-Z0-9_-]+$/);
    expect(reportBelongsToTenant(taskId, "company/a")).toBe(true);
    expect(reportBelongsToTenant(taskId, "company/b")).toBe(false);
  });
});
