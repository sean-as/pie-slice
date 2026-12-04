import { useState } from "react";
import type { Expense, Member, SplitMethod } from "../domain/types";
import { parseDollarsToCents, formatCents } from "../domain/money";
import type { AddExpenseInput, RepeatInput } from "../services";
import type { Frequency } from "../domain/types";
import { FREQUENCY_LABEL } from "../domain/recurring";
import { resolveCategory } from "../domain/categoryMonths";

// Option values: "" = none, "cat:<name>" = an existing category, NEW_CATEGORY = the add-new entry.
const NEW_CATEGORY = "new";

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function ExpenseForm({
  members,
  initial,
  categories = [],
  onSubmit,
  onCancel,
}: {
  members: Member[];
  initial?: Expense;
  /** Categories already used in this group, offered in the dropdown. */
  categories?: string[];
  /** `repeat` is set when the user chose to make this expense recurring. */
  onSubmit: (input: AddExpenseInput, repeat?: RepeatInput) => Promise<void>;
  onCancel?: () => void;
}) {
  const [description, setDescription] = useState(initial?.description ?? "");
  // Keep the expense's own spelling when editing; it is added to the list below if missing.
  const initialCategory = (initial?.category ?? "").trim();
  const [category, setCategory] = useState(initialCategory);
  const [newCategory, setNewCategory] = useState(false);
  const categoryChoices =
    initialCategory && !categories.includes(initialCategory) ? [...categories, initialCategory] : categories;
  const [amount, setAmount] = useState(initial ? (initial.amountCents / 100).toFixed(2) : "");
  const [payerId, setPayerId] = useState(initial?.payerId ?? members[0]?.id ?? "");
  const [date, setDate] = useState(initial?.date ?? todayIso());
  const [splitMethod, setSplitMethod] = useState<SplitMethod>(initial?.splitMethod ?? "equal");
  const [selected, setSelected] = useState<Set<string>>(
    new Set(initial ? initial.splits.map((s) => s.memberId) : members.map((m) => m.id))
  );
  const [perMemberValue, setPerMemberValue] = useState<Record<string, string>>(() => {
    if (!initial) return {};
    if (initial.splitMethod === "exact") {
      return Object.fromEntries(initial.splits.map((s) => [s.memberId, (s.amountCents / 100).toFixed(2)]));
    }
    return {};
  });
  // Offered unless this expense is already part of a recurring series.
  const canRepeat = !initial?.recurringId;
  const [repeat, setRepeat] = useState<Frequency | "">("");
  const [repeatEnd, setRepeatEnd] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function toggleMember(memberId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(memberId)) next.delete(memberId);
      else next.add(memberId);
      return next;
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (newCategory && !category.trim()) {
      setError("Enter a name for the new category, or choose No category.");
      return;
    }

    const amountCents = parseDollarsToCents(amount);
    if (amountCents === null || amountCents <= 0) {
      setError("Enter a valid amount greater than $0.");
      return;
    }
    if (!payerId) {
      setError("Choose who paid.");
      return;
    }
    const selectedIds = Array.from(selected);
    if (selectedIds.length === 0) {
      setError("Select at least one person to split with.");
      return;
    }

    let splitInput: AddExpenseInput["splitInput"];
    if (splitMethod === "equal") {
      splitInput = { method: "equal", memberIds: selectedIds };
    } else if (splitMethod === "exact") {
      const amounts = selectedIds.map((memberId) => {
        const cents = parseDollarsToCents(perMemberValue[memberId] ?? "");
        return { memberId, amountCents: cents ?? -1 };
      });
      if (amounts.some((a) => a.amountCents < 0)) {
        setError("Enter a valid dollar amount for every selected person.");
        return;
      }
      splitInput = { method: "exact", amounts };
    } else if (splitMethod === "percent") {
      const percentages = selectedIds.map((memberId) => ({
        memberId,
        percent: Number(perMemberValue[memberId] ?? NaN),
      }));
      if (percentages.some((p) => Number.isNaN(p.percent) || p.percent < 0)) {
        setError("Enter a valid percentage for every selected person.");
        return;
      }
      splitInput = { method: "percent", percentages };
    } else {
      const shares = selectedIds.map((memberId) => ({
        memberId,
        shares: Number(perMemberValue[memberId] ?? NaN),
      }));
      if (shares.some((s) => !Number.isInteger(s.shares) || s.shares <= 0)) {
        setError("Enter a positive whole number of shares for every selected person.");
        return;
      }
      splitInput = { method: "shares", shares };
    }

    if (repeat && repeatEnd && repeatEnd < date) {
      setError("The repeat end date is before the expense date.");
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit(
        {
        description: description.trim() || "Expense",
        amountCents,
        payerId,
        date,
        splitMethod,
        splitInput,
        category: resolveCategory(category, categories),
        },
        repeat ? { frequency: repeat, endDate: repeatEnd || null } : undefined
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the expense.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <div className="field">
        <label htmlFor="expense-description">Description</label>
        <input
          id="expense-description"
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Groceries"
        />
      </div>

      <div className="field">
        <label id="expense-category-label" htmlFor="expense-category">Category (optional)</label>
        <select
          id="expense-category"
          value={newCategory ? NEW_CATEGORY : category ? `cat:${category}` : ""}
          onChange={(e) => {
            if (e.target.value === NEW_CATEGORY) {
              setNewCategory(true);
              setCategory("");
            } else {
              setNewCategory(false);
              setCategory(e.target.value.replace(/^cat:/, ""));
            }
          }}
        >
          <option value="">No category</option>
          {categoryChoices.map((c) => (
            <option key={c} value={`cat:${c}`}>
              {c}
            </option>
          ))}
          <option value={NEW_CATEGORY}>+ New category…</option>
        </select>
        {newCategory && (
          <input
            id="expense-new-category"
            type="text"
            aria-label="New category name"
            aria-describedby="expense-category-label"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="Utilities"
            maxLength={100}
            autoFocus
          />
        )}
      </div>

      <div className="field">
        <label htmlFor="expense-amount">Amount ($)</label>
        <input
          id="expense-amount"
          type="text"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="42.50"
        />
      </div>

      <div className="field">
        <label htmlFor="expense-payer">Paid by</label>
        <select id="expense-payer" value={payerId} onChange={(e) => setPayerId(e.target.value)}>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.displayName}
            </option>
          ))}
        </select>
      </div>

      <div className="field">
        <label htmlFor="expense-date">Date</label>
        <input id="expense-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>

      {canRepeat && (
        <div className="field">
          <label htmlFor="expense-repeat">Repeats</label>
          <select id="expense-repeat" value={repeat} onChange={(e) => setRepeat(e.target.value as Frequency | "")}>
            <option value="">Does not repeat</option>
            {(Object.keys(FREQUENCY_LABEL) as Frequency[]).map((f) => (
              <option key={f} value={f}>
                {FREQUENCY_LABEL[f]}
              </option>
            ))}
          </select>
          {repeat && (
            <>
              <label htmlFor="expense-repeat-end">Stop after (optional)</label>
              <input id="expense-repeat-end" type="date" value={repeatEnd} onChange={(e) => setRepeatEnd(e.target.value)} />
              <p className="meta">The amount and split stay fixed. Later ones are added automatically.</p>
            </>
          )}
        </div>
      )}

      <div className="field">
        <label htmlFor="expense-split-method">Split method</label>
        <select
          id="expense-split-method"
          value={splitMethod}
          onChange={(e) => setSplitMethod(e.target.value as SplitMethod)}
        >
          <option value="equal">Equal</option>
          <option value="exact">Exact amounts</option>
          <option value="percent">Percentages</option>
          <option value="shares">Shares</option>
        </select>
      </div>

      <div className="field">
        <label>Split with</label>
        {members.map((m) => (
          <div key={m.id} className="split-row">
            <input
              type="checkbox"
              id={`member-${m.id}`}
              checked={selected.has(m.id)}
              onChange={() => toggleMember(m.id)}
            />
            <label htmlFor={`member-${m.id}`}>{m.displayName}</label>
            {splitMethod !== "equal" && selected.has(m.id) && (
              <input
                type="text"
                className="split-value"
                inputMode="decimal"
                value={perMemberValue[m.id] ?? ""}
                onChange={(e) => setPerMemberValue((prev) => ({ ...prev, [m.id]: e.target.value }))}
                placeholder={
                  splitMethod === "exact" ? "$" : splitMethod === "percent" ? "%" : "shares"
                }
              />
            )}
          </div>
        ))}
        {amount && parseDollarsToCents(amount) !== null && (
          <p className="meta">Total to split: {formatCents(parseDollarsToCents(amount)!)}</p>
        )}
      </div>

      {error && <p className="error">{error}</p>}

      <div className="actions">
        <button type="submit" disabled={submitting}>
          {submitting ? "Saving…" : initial ? "Save changes" : "Add expense"}
        </button>
        {onCancel && (
          <button type="button" className="secondary" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
