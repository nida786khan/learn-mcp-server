import { describe, expect, it } from "vitest";
import { mapWorkflowStatus, reportBelongsToTenant, reportIdForTenant } from "../src/salesReport";

describe("workflow status and tenant ownership", () => {
  it("maps platform states to concise tool states", () => {
    expect(mapWorkflowStatus("running")).toBe("working");
    expect(mapWorkflowStatus("complete")).toBe("complete");
    expect(mapWorkflowStatus("errored")).toBe("failed");
    expect(mapWorkflowStatus("terminated")).toBe("cancelled");
  });

  it("keeps report run IDs scoped to the verified company", () => {
    const id = reportIdForTenant("company/a", "run-1");
    expect(reportBelongsToTenant(id, "company/a")).toBe(true);
    expect(reportBelongsToTenant(id, "company/b")).toBe(false);
  });
});
