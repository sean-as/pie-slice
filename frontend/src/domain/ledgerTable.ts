import type { LedgerEntry } from "./ledger";

export type SortKey = "date" | "description" | "category" | "payer" | "amount";
export type SortDir = "asc" | "desc";

type Names = Map<string, string>;

function describe(entry: LedgerEntry, names: Names): { description: string; category: string; payer: string; amount: number } {
  if (entry.kind === "expense") {
    const e = entry.expense;
    return {
      description: e.description,
      category: (e.category ?? "").trim(),
      payer: names.get(e.payerId) ?? "Unknown",
      amount: e.amountCents,
    };
  }
  const s = entry.settlement;
  const from = names.get(s.fromMemberId) ?? "Unknown";
  const to = names.get(s.toMemberId) ?? "Unknown";
  return { description: `Settlement: ${from} paid ${to}`, category: "", payer: from, amount: s.amountCents };
}

/** Rows whose description, category or payer contain `text` (case-insensitive). Blank keeps all. */
export function filterLedger(entries: LedgerEntry[], text: string, names: Names): LedgerEntry[] {
  const needle = text.trim().toLowerCase();
  if (!needle) return entries;
  return entries.filter((entry) => {
    const d = describe(entry, names);
    return [d.description, d.category, d.payer].some((v) => v.toLowerCase().includes(needle));
  });
}

/**
 * Sorts by a column. The input is already date-descending with stable
 * same-day ties (see mergeLedger), so that order is the default and the tie
 * break for every other sort; ascending date is its exact reverse.
 */
export function sortLedger(entries: LedgerEntry[], key: SortKey, dir: SortDir, names: Names): LedgerEntry[] {
  if (key === "date") return dir === "desc" ? entries : [...entries].reverse();
  const indexed = entries.map((entry, i) => ({ entry, i, d: describe(entry, names) }));
  const sign = dir === "asc" ? 1 : -1;
  indexed.sort((a, b) => {
    let c: number;
    if (key === "amount") c = a.d.amount - b.d.amount;
    else {
      const av = key === "payer" ? a.d.payer : key === "category" ? a.d.category : a.d.description;
      const bv = key === "payer" ? b.d.payer : key === "category" ? b.d.category : b.d.description;
      c = av.localeCompare(bv, undefined, { sensitivity: "base" });
    }
    return c !== 0 ? sign * c : a.i - b.i;
  });
  return indexed.map((x) => x.entry);
}
