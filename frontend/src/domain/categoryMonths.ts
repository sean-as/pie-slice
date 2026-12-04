import type { Expense } from "./types";
import { normalizeMerchant } from "./csvImport";

export const UNCATEGORISED = "Uncategorised";

export type MemberCategoryAmounts = {
  memberId: string;
  paidCents: number;
  owedCents: number;
};

/** What spending is bucketed by: the category field, or the normalized description ("merchant"). */
export type GroupBy = "category" | "merchant";

export const UNKNOWN_MERCHANT = "Unknown";

export type CategoryTotal = {
  /** Case/whitespace-folded identity of the bucket; pass to transactionsFor. */
  key: string;
  /** Display name (for merchants, the spelling seen first). */
  category: string;
  totalCents: number;
  members: MemberCategoryAmounts[];
};

export type MonthBreakdown = {
  /** "YYYY-MM" */
  month: string;
  totalCents: number;
  categories: CategoryTotal[];
};

function categoryKey(category: string | null | undefined): string {
  return (category ?? "").trim().toLowerCase();
}

function bucketOf(expense: Expense, groupBy: GroupBy): { key: string; label: string } {
  if (groupBy === "merchant") {
    const key = normalizeMerchant(expense.description);
    return { key, label: key === "" ? UNKNOWN_MERCHANT : expense.description.trim().replace(/\s+/g, " ") };
  }
  const key = categoryKey(expense.category);
  return { key, label: key === "" ? UNCATEGORISED : (expense.category ?? "").trim() };
}

/**
 * Spending per category per month, derived from expenses only — settlements
 * carry no category and never count. Category matching ignores case and
 * surrounding whitespace ("Food" and "food " are one bucket, shown under
 * the spelling seen first); blank goes to "Uncategorised" so every month's
 * categories always sum to its total.
 *
 * Months are newest first; categories within a month by size, largest first.
 */
export function categoryByMonth(expenses: Expense[], groupBy: GroupBy = "category"): MonthBreakdown[] {
  return categoryByPeriod(expenses, 7, groupBy);
}

/**
 * Same breakdown per calendar year; `month` holds "YYYY". Years are newest
 * first. A year is whatever expenses exist in it — callers decide whether
 * to present the current one as year-to-date.
 */
export function categoryByYear(expenses: Expense[], groupBy: GroupBy = "category"): MonthBreakdown[] {
  return categoryByPeriod(expenses, 4, groupBy);
}

/** Total of expenses in `year` dated on or before `monthDay` ("MM-DD"). */
export function totalThrough(expenses: Expense[], year: string, monthDay: string): number {
  return expenses
    .filter((e) => e.date.slice(0, 4) === year && e.date.slice(5) <= monthDay)
    .reduce((sum, e) => sum + e.amountCents, 0);
}

function categoryByPeriod(expenses: Expense[], keyLength: number, groupBy: GroupBy): MonthBreakdown[] {
  type Bucket = {
    label: string;
    spellings: Map<string, number>;
    totalCents: number;
    members: Map<string, MemberCategoryAmounts>;
  };
  const months = new Map<string, Map<string, Bucket>>();

  for (const expense of expenses) {
    const month = expense.date.slice(0, keyLength);
    const { key, label } = bucketOf(expense, groupBy);

    const buckets = months.get(month) ?? new Map<string, Bucket>();
    months.set(month, buckets);
    const bucket = buckets.get(key) ?? { label, spellings: new Map(), totalCents: 0, members: new Map() };
    buckets.set(key, bucket);
    bucket.spellings.set(label, (bucket.spellings.get(label) ?? 0) + 1);

    bucket.totalCents += expense.amountCents;
    const forMember = (memberId: string) => {
      const existing = bucket.members.get(memberId) ?? { memberId, paidCents: 0, owedCents: 0 };
      bucket.members.set(memberId, existing);
      return existing;
    };
    forMember(expense.payerId).paidCents += expense.amountCents;
    for (const split of expense.splits) forMember(split.memberId).owedCents += split.amountCents;
  }

  return [...months.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([month, buckets]) => {
      const categories: CategoryTotal[] = [...buckets.entries()]
        .map(([key, b]) => ({ key, category: groupBy === "merchant" ? mostCommon(b.spellings) : b.label, totalCents: b.totalCents, members: [...b.members.values()] }))
        .sort((a, b) => b.totalCents - a.totalCents || a.category.localeCompare(b.category));
      return { month, totalCents: categories.reduce((sum, c) => sum + c.totalCents, 0), categories };
    });
}

/** The calendar month before `month` ("2026-01" → "2025-12"). */
export function previousMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

/**
 * Distinct categories already used in a group, for the expense form's
 * dropdown. Variants that differ only in case or surrounding whitespace
 * collapse to one entry, shown in the spelling used most often (ties go to
 * the first seen). Sorted alphabetically, ignoring case.
 */
export function categoryOptions(expenses: Expense[]): string[] {
  const groups = new Map<string, Map<string, number>>();
  for (const e of expenses) {
    const trimmed = (e.category ?? "").trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    const spellings = groups.get(key) ?? new Map<string, number>();
    spellings.set(trimmed, (spellings.get(trimmed) ?? 0) + 1);
    groups.set(key, spellings);
  }
  const names: string[] = [];
  for (const spellings of groups.values()) {
    let best = "";
    let bestCount = 0;
    for (const [name, count] of spellings) {
      if (count > bestCount) {
        best = name;
        bestCount = count;
      }
    }
    names.push(best);
  }
  return names.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

/**
 * The category string to save: trimmed, null when blank, and — when it
 * matches an existing category apart from case — that category's spelling,
 * so a retyped "groceries" doesn't split the "Groceries" slice.
 */
export function resolveCategory(typed: string, existing: string[]): string | null {
  const trimmed = typed.trim();
  if (!trimmed) return null;
  return existing.find((c) => c.toLowerCase() === trimmed.toLowerCase()) ?? trimmed;
}

/**
 * The expenses behind one bucket of the spending breakdown: those dated in
 * `period` ("YYYY" or "YYYY-MM") whose bucket key equals `key`. Newest
 * first; same-day ties keep list order. Uses the same bucketing as
 * categoryByMonth/Year, so the rows always sum to the bucket's total.
 */
export function transactionsFor(expenses: Expense[], groupBy: GroupBy, period: string, key: string): Expense[] {
  return expenses
    .filter((e) => e.date.startsWith(period) && bucketOf(e, groupBy).key === key)
    .map((e, i) => ({ e, i }))
    .sort((a, b) => (a.e.date < b.e.date ? 1 : a.e.date > b.e.date ? -1 : a.i - b.i))
    .map(({ e }) => e);
}

function mostCommon(counts: Map<string, number>): string {
  let best = "";
  let bestCount = 0;
  for (const [name, count] of counts) {
    if (count > bestCount) {
      best = name;
      bestCount = count;
    }
  }
  return best;
}
