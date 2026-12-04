import type { Expense } from "./types";
import type { AddExpenseInput } from "../services";
import { resolveCategory } from "./categoryMonths";

export type ExpensePatch = Partial<{
  description: string;
  category: string;
  date: string;
  payerId: string;
  amountCents: number;
}>;

/**
 * The update request for changing one field of an expense in place, or null
 * when the change can't be made faithfully without the full split editor.
 *
 * Splits are stored as cents, so only methods whose input can be rebuilt
 * from them are safe: "equal" (same members) and "exact" (same amounts).
 * Percent and shares rows can't be reconstructed, and changing the amount of
 * an exact split would break its sum — those go to the form.
 */
export function buildExpenseUpdate(
  expense: Expense,
  patch: ExpensePatch,
  knownCategories: string[] = []
): AddExpenseInput | null {
  const method = expense.splitMethod;
  if (method !== "equal" && method !== "exact") return null;
  if (method === "exact" && patch.amountCents !== undefined && patch.amountCents !== expense.amountCents) return null;

  const splitInput: AddExpenseInput["splitInput"] =
    method === "equal"
      ? { method: "equal", memberIds: expense.splits.map((s) => s.memberId) }
      : { method: "exact", amounts: expense.splits.map((s) => ({ memberId: s.memberId, amountCents: s.amountCents })) };

  return {
    description: (patch.description ?? expense.description).trim() || "Expense",
    amountCents: patch.amountCents ?? expense.amountCents,
    payerId: patch.payerId ?? expense.payerId,
    date: patch.date ?? expense.date,
    splitMethod: method,
    splitInput,
    category:
      patch.category !== undefined
        ? resolveCategory(patch.category, knownCategories)
        : (expense.category ?? null),
  };
}
