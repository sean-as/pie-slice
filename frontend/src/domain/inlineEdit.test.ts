import { describe, expect, it } from "vitest";
import { buildExpenseUpdate } from "./inlineEdit";
import type { Expense } from "./types";

const base: Expense = {
  id: "e1",
  groupId: "g",
  description: "Dinner",
  amountCents: 3000,
  payerId: "a",
  date: "2026-05-01",
  splitMethod: "equal",
  splits: [
    { memberId: "a", amountCents: 1500 },
    { memberId: "b", amountCents: 1500 },
  ],
  createdByUserId: "u",
  category: "Food",
};

describe("buildExpenseUpdate", () => {
  it("rebuilds an equal split and applies the patch", () => {
    const out = buildExpenseUpdate(base, { amountCents: 4000 })!;
    expect(out.amountCents).toBe(4000);
    expect(out.splitInput).toEqual({ method: "equal", memberIds: ["a", "b"] });
    expect(out.category).toBe("Food");
  });

  it("keeps exact amounts for non-amount edits and refuses amount edits", () => {
    const exact: Expense = { ...base, splitMethod: "exact", splits: [{ memberId: "a", amountCents: 2000 }, { memberId: "b", amountCents: 1000 }] };
    const out = buildExpenseUpdate(exact, { description: "Lunch" })!;
    expect(out.splitInput).toEqual({ method: "exact", amounts: [{ memberId: "a", amountCents: 2000 }, { memberId: "b", amountCents: 1000 }] });
    expect(buildExpenseUpdate(exact, { amountCents: 5000 })).toBeNull();
  });

  it("refuses percent and shares rows", () => {
    expect(buildExpenseUpdate({ ...base, splitMethod: "percent" }, { description: "x" })).toBeNull();
    expect(buildExpenseUpdate({ ...base, splitMethod: "shares" }, { description: "x" })).toBeNull();
  });

  it("reuses an existing category spelling, blank clears it, blank description falls back", () => {
    expect(buildExpenseUpdate(base, { category: " rent " }, ["Rent"])!.category).toBe("Rent");
    expect(buildExpenseUpdate(base, { category: "  " })!.category).toBeNull();
    expect(buildExpenseUpdate(base, { description: "  " })!.description).toBe("Expense");
  });
});
