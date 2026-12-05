import { describe, expect, it } from "vitest";
import { validStockAdjustment } from "../src/inventory";

describe("inventory safeguards", () => {
  it("accepts bounded non-zero whole-unit movements only", () => {
    expect(validStockAdjustment(1)).toBe(true);
    expect(validStockAdjustment(-10000)).toBe(true);
    expect(validStockAdjustment(0)).toBe(false);
    expect(validStockAdjustment(1.5)).toBe(false);
    expect(validStockAdjustment(10001)).toBe(false);
  });
});
