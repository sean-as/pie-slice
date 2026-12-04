import { useState } from "react";
import type { Member, RecurringExpense } from "../domain/types";
import { formatCents } from "../domain/money";
import { FREQUENCY_LABEL, recurringStatus } from "../domain/recurring";

/** The group's recurring expenses: pause/resume and delete (creator only). */
export function RecurringPanel({
  items,
  members,
  currentUserId,
  onSetActive,
  onDelete,
}: {
  items: RecurringExpense[];
  members: Member[];
  currentUserId: string;
  onSetActive: (item: RecurringExpense, active: boolean) => Promise<void>;
  onDelete: (item: RecurringExpense) => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const names = new Map(members.map((m) => [m.id, m.displayName]));

  if (items.length === 0) return null;

  async function run(id: string, action: () => Promise<void>) {
    setError(null);
    setBusy(id);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="recurring-heading">
      <div className="section-header">
        <h2 id="recurring-heading">Recurring</h2>
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <ul className="list">
        {items.map((t) => (
          <li key={t.id} className="card">
            <span>
              {t.description} — {formatCents(t.amountCents)} · {FREQUENCY_LABEL[t.frequency].toLowerCase()}
              <br />
              <span className="meta">
                paid by {names.get(t.payerId) ?? "Unknown"}
                {t.category ? ` · ${t.category}` : ""} · {recurringStatus(t)}
              </span>
            </span>
            {t.createdByUserId === currentUserId && (
              <span className="actions">
                <button
                  type="button"
                  className="secondary"
                  disabled={busy === t.id}
                  onClick={() => run(t.id, () => onSetActive(t, !t.active))}
                >
                  {t.active ? "Pause" : "Resume"}
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={busy === t.id}
                  onClick={() => {
                    if (window.confirm(`Delete the recurring "${t.description}"? Expenses already created are kept.`)) {
                      run(t.id, () => onDelete(t));
                    }
                  }}
                >
                  Delete
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
