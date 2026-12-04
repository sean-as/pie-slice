import { describe, expect, it } from "vitest";
import { filterLedger, sortLedger } from "./ledgerTable";
import { mergeLedger } from "./ledger";
import type { Expense, Settlement } from "./types";

const names = new Map([["a", "Alex"], ["b", "Sam"]]);
const ex = (id: string, date: string, description: string, cents: number, category: string | null = null): Expense => ({
  id, groupId: "g", description, amountCents: cents, payerId: "a", date, splitMethod: "equal",
  splits: [{ memberId: "a", amountCents: cents }], createdByUserId: "u", category,
});
const settle: Settlement = { id: "s1", groupId: "g", fromMemberId: "b", toMemberId: "a", amountCents: 900, date: "2026-05-02", createdByUserId: "u" } as Settlement;
const ledger = mergeLedger([ex("1", "2026-05-01", "Rent", 100000, "Housing"), ex("2", "2026-05-03", "coffee", 400, "Food")], [settle]);
const ids = (l: ReturnType<typeof sortLedger>) => l.map((e) => (e.kind === "expense" ? e.expense.id : e.settlement.id));

describe("ledger table", () => {
  it("keeps merged order for date desc and reverses for asc", () => {
    expect(ids(sortLedger(ledger, "date", "desc", names))).toEqual(["2", "s1", "1"]);
    expect(ids(sortLedger(ledger, "date", "asc", names))).toEqual(["1", "s1", "2"]);
  });
  it("sorts by amount and description ignoring case", () => {
    expect(ids(sortLedger(ledger, "amount", "desc", names))).toEqual(["1", "s1", "2"]);
    expect(ids(sortLedger(ledger, "description", "asc", names))).toEqual(["2", "1", "s1"]);
  });
  it("filters by description, category or payer, settlements included", () => {
    expect(ids(filterLedger(ledger, "food", names) as never)).toEqual(["2"]);
    expect(ids(filterLedger(ledger, "settlement", names) as never)).toEqual(["s1"]);
    expect(filterLedger(ledger, "  ", names)).toBe(ledger);
  });
});
