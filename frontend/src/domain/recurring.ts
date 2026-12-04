import type { Frequency, RecurringExpense } from "./types";
import type { UpdateRecurringInput } from "../services";

export const FREQUENCY_LABEL: Record<Frequency, string> = {
  weekly: "Weekly",
  monthly: "Monthly",
  yearly: "Yearly",
};

/**
 * The update request that changes only `active` (pause/resume) on a template.
 * The server stores final cents, so the split is sent back as the same cents:
 * "equal" is re-sent as equal (same members), everything else as exact
 * amounts. A percent/shares template therefore comes back labelled "exact"
 * with identical amounts, which is all a fixed recurring amount needs.
 */
export function withActive(template: RecurringExpense, active: boolean): UpdateRecurringInput {
  const equal = template.splitMethod === "equal";
  return {
    description: template.description,
    amountCents: template.amountCents,
    payerId: template.payerId,
    category: template.category ?? null,
    frequency: template.frequency,
    endDate: template.endDate ?? null,
    active,
    splitMethod: equal ? "equal" : "exact",
    splitInput: equal
      ? { method: "equal", memberIds: template.splits.map((s) => s.memberId) }
      : { method: "exact", amounts: template.splits.map((s) => ({ memberId: s.memberId, amountCents: s.amountCents })) },
  };
}

/** One-line status for the recurring list. */
export function recurringStatus(t: RecurringExpense): string {
  if (t.needsAttention) return "Needs attention: someone in it left the group";
  if (!t.active) return t.nextDue === null && t.endDate ? `Ended ${t.endDate}` : "Paused";
  return t.nextDue ? `Next ${t.nextDue}` : "Finished";
}
