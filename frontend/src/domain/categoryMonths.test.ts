import { describe, expect, it } from "vitest";
import { categoryByMonth, categoryByYear, categoryOptions, previousMonth, resolveCategory, transactionsFor, totalThrough, UNCATEGORISED } from "./categoryMonths";
import type { Expense } from "./types";

function exp(date: string, amountCents: number, category: string | null, payerId = "a", splits = [
  { memberId: "a", amountCents: Math.ceil(amountCents / 2) },
  { memberId: "b", amountCents: Math.floor(amountCents / 2) },
]): Expense {
  return {
    id: `${date}-${amountCents}-${category}`,
    groupId: "g",
    description: "x",
    amountCents,
    payerId,
    date,
    splitMethod: "equal",
    splits,
    createdByUserId: "u",
    category,
  };
}

describe("categoryByMonth", () => {
  it("splits on month boundaries", () => {
    const out = categoryByMonth([exp("2026-07-31", 100, "Food"), exp("2026-08-01", 200, "Food")]);
    expect(out.map((m) => [m.month, m.totalCents])).toEqual([
      ["2026-08", 200],
      ["2026-07", 100],
    ]);
  });

  it("puts blank/missing categories in Uncategorised and totals reconcile", () => {
    const [aug] = categoryByMonth([
      exp("2026-08-01", 500, "Food"),
      exp("2026-08-02", 300, ""),
      exp("2026-08-03", 200, null),
    ]);
    expect(aug.categories.map((c) => [c.category, c.totalCents])).toEqual([
      ["Food", 500],
      [UNCATEGORISED, 500],
    ]);
    expect(aug.categories.reduce((s, c) => s + c.totalCents, 0)).toBe(aug.totalCents);
  });

  it("normalises case and whitespace, keeping the first spelling", () => {
    const [aug] = categoryByMonth([exp("2026-08-01", 100, "Food"), exp("2026-08-02", 100, " food ")]);
    expect(aug.categories).toHaveLength(1);
    expect(aug.categories[0]).toMatchObject({ category: "Food", totalCents: 200 });
  });

  it("sums uneven splits exactly into per-member owed and paid", () => {
    const [aug] = categoryByMonth([exp("2026-08-01", 101, "Food"), exp("2026-08-02", 101, "Food")]);
    const food = aug.categories[0];
    const owed = food.members.reduce((s, m) => s + m.owedCents, 0);
    const paid = food.members.reduce((s, m) => s + m.paidCents, 0);
    expect(owed).toBe(202);
    expect(paid).toBe(202);
    expect(food.members.find((m) => m.memberId === "a")).toMatchObject({ paidCents: 202, owedCents: 102 });
  });

  it("returns nothing for no expenses", () => {
    expect(categoryByMonth([])).toEqual([]);
  });
});

describe("previousMonth", () => {
  it("steps back one calendar month, across year boundaries", () => {
    expect(previousMonth("2026-08")).toBe("2026-07");
    expect(previousMonth("2026-01")).toBe("2025-12");
  });
});

describe("categoryByYear", () => {
  it("rolls months into years, newest first, categories summing to the year", () => {
    const out = categoryByYear([
      exp("2025-12-31", 100, "Food"),
      exp("2026-01-01", 200, "Food"),
      exp("2026-06-15", 300, "food "),
      exp("2026-06-16", 50, null),
    ]);
    expect(out.map((y) => [y.month, y.totalCents])).toEqual([
      ["2026", 550],
      ["2025", 100],
    ]);
    expect(out[0].categories.map((c) => [c.category, c.totalCents])).toEqual([
      ["Food", 500],
      [UNCATEGORISED, 50],
    ]);
  });
});

describe("totalThrough", () => {
  it("counts only same-year expenses up to the month-day, inclusive", () => {
    const e = [exp("2025-03-01", 100, null), exp("2025-03-02", 200, null), exp("2026-01-01", 400, null)];
    expect(totalThrough(e, "2025", "03-01")).toBe(100);
    expect(totalThrough(e, "2025", "12-31")).toBe(300);
  });
});

describe("categoryOptions", () => {
  const mk = (category: string | null) => ({ category }) as Expense;

  it("dedupes case and whitespace variants, keeping the most common spelling", () => {
    const list = categoryOptions([mk("groceries"), mk("Groceries"), mk("Groceries "), mk("Rent")]);
    expect(list).toEqual(["Groceries", "Rent"]);
  });

  it("ignores empty and null categories and sorts alphabetically", () => {
    expect(categoryOptions([mk(null), mk(""), mk("  "), mk("utilities"), mk("Fun")])).toEqual(["Fun", "utilities"]);
  });

  it("returns an empty list when nothing is categorised", () => {
    expect(categoryOptions([])).toEqual([]);
  });
});

describe("resolveCategory", () => {
  it("reuses the existing spelling for a case variant", () => {
    expect(resolveCategory(" groceries ", ["Groceries", "Rent"])).toBe("Groceries");
  });
  it("keeps a genuinely new name, trimmed", () => {
    expect(resolveCategory("  Pets ", ["Groceries"])).toBe("Pets");
  });
  it("returns null for blank input", () => {
    expect(resolveCategory("   ", ["Groceries"])).toBeNull();
  });
});

describe("merchant grouping and transactionsFor", () => {
  const e = (id: string, date: string, description: string, cents: number, category: string | null = null): Expense => ({
    id,
    groupId: "g",
    description,
    amountCents: cents,
    payerId: "a",
    date,
    splitMethod: "equal",
    splits: [{ memberId: "a", amountCents: cents }],
    createdByUserId: "a",
    category,
  });
  const list = [
    e("1", "2026-03-02", "STARBUCKS  #12", 500, "Coffee"),
    e("2", "2026-03-09", "starbucks #12", 700, "coffee "),
    e("3", "2026-03-09", "Rent", 100000),
    e("4", "2026-04-01", "starbucks #12", 300, "Coffee"),
  ];

  it("groups merchant variants together in a month", () => {
    const march = categoryByMonth(list, "merchant").find((m) => m.month === "2026-03")!;
    const sb = march.categories.find((c) => c.key === "starbucks #12")!;
    expect(sb.totalCents).toBe(1200);
    // Whitespace collapsed; a tie goes to the first spelling seen.
    expect(sb.category).toBe("STARBUCKS #12");
    const april = categoryByMonth(list, "merchant").find((m) => m.month === "2026-04")!;
    expect(april.categories[0].category).toBe("starbucks #12");
    const year = categoryByYear(list, "merchant")[0];
    expect(year.categories.find((c) => c.key === "starbucks #12")!.category).toBe("starbucks #12");
    expect(march.categories).toHaveLength(2);
  });

  it("transactionsFor rows sum to the bucket total, newest first", () => {
    const march = categoryByMonth(list, "category").find((m) => m.month === "2026-03")!;
    const coffee = march.categories.find((c) => c.key === "coffee")!;
    const rows = transactionsFor(list, "category", "2026-03", coffee.key);
    expect(rows.map((r) => r.id)).toEqual(["2", "1"]);
    expect(rows.reduce((t, r) => t + r.amountCents, 0)).toBe(coffee.totalCents);
  });

  it("merchant transactions sum to the merchant total", () => {
    const march = categoryByMonth(list, "merchant").find((m) => m.month === "2026-03")!;
    for (const c of march.categories) {
      const rows = transactionsFor(list, "merchant", "2026-03", c.key);
      expect(rows.reduce((t, r) => t + r.amountCents, 0)).toBe(c.totalCents);
    }
  });

  it("works for a whole year and for uncategorised", () => {
    expect(transactionsFor(list, "merchant", "2026", "starbucks #12").map((r) => r.id)).toEqual(["4", "2", "1"]);
    expect(transactionsFor(list, "category", "2026-03", "").map((r) => r.id)).toEqual(["3"]);
  });
});
