import { describe, expect, it } from "vitest";
import { recurringStatus, withActive } from "./recurring";
import type { RecurringExpense } from "./types";

const t: RecurringExpense = {
  id: "r1", groupId: "g", description: "Rent", amountCents: 90000, payerId: "a", splitMethod: "equal",
  splits: [{ memberId: "a", amountCents: 45000 }, { memberId: "b", amountCents: 45000 }],
  category: "Housing", frequency: "monthly", startDate: "2026-01-01", endDate: null, nextDue: "2026-02-01",
  active: true, needsAttention: false, createdByUserId: "u",
};

describe("withActive", () => {
  it("keeps equal splits equal", () => {
    const out = withActive(t, false);
    expect(out.active).toBe(false);
    expect(out.splitInput).toEqual({ method: "equal", memberIds: ["a", "b"] });
    expect(out.amountCents).toBe(90000);
  });
  it("sends other methods back as the same cents", () => {
    const out = withActive({ ...t, splitMethod: "percent", splits: [{ memberId: "a", amountCents: 60000 }, { memberId: "b", amountCents: 30000 }] }, true);
    expect(out.splitMethod).toBe("exact");
    expect(out.splitInput).toEqual({ method: "exact", amounts: [{ memberId: "a", amountCents: 60000 }, { memberId: "b", amountCents: 30000 }] });
  });
});

describe("recurringStatus", () => {
  it("describes each state", () => {
    expect(recurringStatus(t)).toBe("Next 2026-02-01");
    expect(recurringStatus({ ...t, active: false, nextDue: null })).toBe("Paused");
    expect(recurringStatus({ ...t, active: false, nextDue: null, endDate: "2026-06-01" })).toBe("Ended 2026-06-01");
    expect(recurringStatus({ ...t, needsAttention: true })).toMatch(/Needs attention/);
  });
});
