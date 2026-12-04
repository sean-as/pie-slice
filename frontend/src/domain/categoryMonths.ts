import type { Expense } from "./types";

export const UNCATEGORISED = "Uncategorised";

export type MemberCategoryAmounts = {
  memberId: string;
  paidCents: number;
  owedCents: number;
};

export type CategoryTotal = {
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

/**
 * Spending per category per month, derived from expenses only — settlements
 * carry no category and never count. Category matching ignores case and
 * surrounding whitespace ("Food" and "food " are one bucket, shown under
 * the spelling seen first); blank goes to "Uncategorised" so every month's
 * categories always sum to its total.
 *
 * Months are newest first; categories within a month by size, largest first.
 */
export function categoryByMonth(expenses: Expense[]): MonthBreakdown[] {
  return categoryByPeriod(expenses, 7);
}

/**
 * Same breakdown per calendar year; `month` holds "YYYY". Years are newest
 * first. A year is whatever expenses exist in it — callers decide whether
 * to present the current one as year-to-date.
 */
export function categoryByYear(expenses: Expense[]): MonthBreakdown[] {
  return categoryByPeriod(expenses, 4);
}

/** Total of expenses in `year` dated on or before `monthDay` ("MM-DD"). */
export function totalThrough(expenses: Expense[], year: string, monthDay: string): number {
  return expenses
    .filter((e) => e.date.slice(0, 4) === year && e.date.slice(5) <= monthDay)
    .reduce((sum, e) => sum + e.amountCents, 0);
}

function categoryByPeriod(expenses: Expense[], keyLength: number): MonthBreakdown[] {
  type Bucket = { label: string; totalCents: number; members: Map<string, MemberCategoryAmounts> };
  const months = new Map<string, Map<string, Bucket>>();

  for (const expense of expenses) {
    const month = expense.date.slice(0, keyLength);
    const key = categoryKey(expense.category);
    const label = key === "" ? UNCATEGORISED : (expense.category ?? "").trim();

    const buckets = months.get(month) ?? new Map<string, Bucket>();
    months.set(month, buckets);
    const bucket = buckets.get(key) ?? { label, totalCents: 0, members: new Map() };
    buckets.set(key, bucket);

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
      const categories: CategoryTotal[] = [...buckets.values()]
        .map((b) => ({ category: b.label, totalCents: b.totalCents, members: [...b.members.values()] }))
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
