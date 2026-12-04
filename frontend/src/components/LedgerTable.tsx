import { useRef, useState, type ReactNode } from "react";
import type { Expense, Member, Settlement } from "../domain/types";
import type { LedgerEntry } from "../domain/ledger";
import { formatCents, parseDollarsToCents } from "../domain/money";
import { buildExpenseUpdate, type ExpensePatch } from "../domain/inlineEdit";
import { filterLedger, sortLedger, type SortDir, type SortKey } from "../domain/ledgerTable";
import type { AddExpenseInput } from "../services";
import { pageOf, pageWindow } from "../domain/pagination";

const PAGE_SIZE = 10;

/** Sort choices for the phone layout, where the column headers are hidden. */
const SORT_CHOICES: { label: string; key: SortKey; dir: SortDir }[] = [
  { label: "Newest first", key: "date", dir: "desc" },
  { label: "Oldest first", key: "date", dir: "asc" },
  { label: "Amount: high to low", key: "amount", dir: "desc" },
  { label: "Amount: low to high", key: "amount", dir: "asc" },
  { label: "Description A–Z", key: "description", dir: "asc" },
  { label: "Paid by A–Z", key: "payer", dir: "asc" },
];

const icon = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

function SearchIcon() {
  return (
    <svg {...icon}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}
function EditIcon() {
  return (
    <svg {...icon}>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}
function TrashIcon() {
  return (
    <svg {...icon}>
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M19 6l-1 14H6L5 6" />
    </svg>
  );
}
function SortIcon() {
  return (
    <svg {...icon} width={14} height={14}>
      <path d="m8 9 4-4 4 4" />
      <path d="m8 15 4 4 4-4" />
    </svg>
  );
}

type Field = "description" | "category" | "date" | "payerId" | "amountCents";

const COLUMNS: { key: SortKey; label: string; className?: string }[] = [
  { key: "date", label: "Date" },
  { key: "description", label: "Description" },
  { key: "category", label: "Category", className: "col-optional" },
  { key: "payer", label: "Paid by" },
  { key: "amount", label: "Amount" },
];

/**
 * The group ledger as a table: sortable columns, a filter box, and click-to-
 * edit cells on expenses you created. Changes that can't be made faithfully
 * in place (see buildExpenseUpdate) open the full form instead.
 */
export function LedgerTable({
  title,
  action,
  entries,
  members,
  currentUserId,
  categories,
  formExpenseId,
  renderForm,
  onSave,
  onOpenForm,
  onDeleteExpense,
  onDeleteSettlement,
}: {
  title: string;
  /** Primary button shown top right (e.g. "Add expense"). */
  action?: ReactNode;
  entries: LedgerEntry[];
  members: Member[];
  currentUserId: string;
  categories: string[];
  /** Expense whose row is replaced by the full form, if any. */
  formExpenseId: string | null;
  renderForm: (expense: Expense) => ReactNode;
  onSave: (expenseId: string, input: AddExpenseInput) => Promise<void>;
  onOpenForm: (expenseId: string) => void;
  onDeleteExpense: (expenseId: string) => void;
  onDeleteSettlement: (settlementId: string) => void;
}) {
  const [sortKey, setSortKey] = useState<SortKey>("date");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<{ id: string; field: Field } | null>(null);
  const [draft, setDraft] = useState("");
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);
  const settled = useRef(false);
  // Row whose save (and refresh) is in flight: its cells stay read-only so a second
  // edit can't be built from the stale row and overwrite the first.
  const [saving, setSaving] = useState<string | null>(null);

  const names = new Map(members.map((m) => [m.id, m.displayName]));
  const myMemberId = members.find((m) => m.userId === currentUserId)?.id;
  const rows = sortLedger(filterLedger(entries, filter, names), sortKey, sortDir, names);
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageRows = pageOf(rows, currentPage, PAGE_SIZE);
  const visibleTotal = rows.reduce((t, r) => t + (r.kind === "expense" ? r.expense.amountCents : 0), 0);

  function sortBy(key: SortKey) {
    setPage(1);
    if (key === sortKey) setSortDir(sortDir === "asc" ? "desc" : "asc");
    else {
      setSortKey(key);
      setSortDir(key === "date" || key === "amount" ? "desc" : "asc");
    }
  }

  function startEdit(expense: Expense, field: Field) {
    if (saving) return;
    settled.current = false;
    setRowError(null);
    setEditing({ id: expense.id, field });
    setDraft(
      field === "amountCents"
        ? (expense.amountCents / 100).toFixed(2)
        : field === "payerId"
          ? expense.payerId
          : field === "category"
            ? (expense.category ?? "")
            : String(expense[field])
    );
  }

  function cancel() {
    settled.current = true;
    setEditing(null);
  }

  async function commit(expense: Expense, field: Field, value: string) {
    if (settled.current) return;
    settled.current = true;
    setEditing(null);

    // Put the cell back in edit mode with what was typed, so a rejected value isn't lost.
    const reject = (message: string) => {
      setRowError({ id: expense.id, message });
      settled.current = false;
      setEditing({ id: expense.id, field });
      setDraft(value);
    };

    const patch: ExpensePatch = {};
    if (field === "amountCents") {
      const cents = parseDollarsToCents(value);
      if (cents === null || cents <= 0) {
        reject("Enter a valid amount greater than $0.");
        return;
      }
      if (cents === expense.amountCents) return;
      patch.amountCents = cents;
    } else if (field === "payerId") {
      if (value === expense.payerId) return;
      patch.payerId = value;
    } else if (field === "category") {
      if (value.trim() === (expense.category ?? "").trim()) return;
      patch.category = value;
    } else if (field === "date") {
      if (value === expense.date) return;
      if (!value) {
        reject("Enter a valid date.");
        return;
      }
      patch.date = value;
    } else {
      if (value.trim() === expense.description) return;
      if (!value.trim()) {
        reject("The description can't be blank.");
        return;
      }
      patch.description = value;
    }

    const input = buildExpenseUpdate(expense, patch, categories);
    if (!input) {
      onOpenForm(expense.id);
      return;
    }
    setSaving(expense.id);
    try {
      await onSave(expense.id, input);
    } catch (err) {
      reject(err instanceof Error ? err.message : "Could not save the change.");
    } finally {
      setSaving(null);
    }
  }

  function cell(expense: Expense, field: Field, display: ReactNode, label: string, mine: boolean, className?: string) {
    const isEditing = editing?.id === expense.id && editing.field === field;
    if (!isEditing) {
      return (
        <td className={className}>
          {mine ? (
            <button type="button" className="cell-edit" disabled={saving === expense.id} onClick={() => startEdit(expense, field)}>
              <span className="visually-hidden">Edit {label}: </span>
              {display || <span className="meta">—</span>}
            </button>
          ) : (
            display
          )}
        </td>
      );
    }
    const common = {
      "aria-label": label,
      autoFocus: true,
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing) commit(expense, field, draft);
        else if (e.key === "Escape") cancel();
      },
    };
    return (
      <td className={className}>
        {field === "payerId" ? (
          <select
            {...common}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => commit(expense, field, draft)}
          >
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.displayName}
              </option>
            ))}
          </select>
        ) : (
          <input
            {...common}
            type={field === "date" ? "date" : "text"}
            list={field === "category" ? "ledger-categories" : undefined}
            maxLength={field === "category" ? 100 : field === "description" ? 500 : undefined}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => commit(expense, field, draft)}
          />
        )}
      </td>
    );
  }

  function settlementRow(s: Settlement) {
    return (
      <tr key={`s-${s.id}`} className="ledger-row settlement-row">
        <td className="cell-date">{s.date}</td>
        <td className="cell-description">
          {names.get(s.fromMemberId) ?? "Unknown"} paid {names.get(s.toMemberId) ?? "Unknown"}{" "}
          <span className="pill pill-settlement">Settlement{s.method ? ` · ${s.method}` : ""}</span>
        </td>
        <td className="col-optional cell-category" />
        <td className="cell-payer">{names.get(s.fromMemberId) ?? "Unknown"}</td>
        <td className="cell-amount">{formatCents(s.amountCents)}</td>
        <td className="col-optional col-share">—</td>
        <td className="col-actions">
          {s.createdByUserId === currentUserId && (
            <button type="button" className="icon-button danger" aria-label="Remove settlement" onClick={() => onDeleteSettlement(s.id)}>
              <TrashIcon />
            </button>
          )}
        </td>
      </tr>
    );
  }

  return (
    <div className="ledger-card">
      <div className="ledger-title">
        <h2>{title}</h2>
      </div>
      <div className="ledger-toolbar">
        <label className="ledger-search">
          <SearchIcon />
          <span className="visually-hidden">Filter</span>
          <input
            id="ledger-filter"
            type="search"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(1);
            }}
            placeholder="Search"
          />
        </label>
        <label className="ledger-sort-select">
          <span className="visually-hidden">Sort by</span>
          <select
            value={SORT_CHOICES.findIndex((c) => c.key === sortKey && c.dir === sortDir)}
            onChange={(e) => {
              const choice = SORT_CHOICES[Number(e.target.value)];
              setSortKey(choice.key);
              setSortDir(choice.dir);
              setPage(1);
            }}
          >
            {SORT_CHOICES.findIndex((c) => c.key === sortKey && c.dir === sortDir) === -1 && (
              <option value={-1}>Custom order</option>
            )}
            {SORT_CHOICES.map((c, i) => (
              <option key={c.label} value={i}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        {action}
      </div>
      <datalist id="ledger-categories">
        {categories.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>

      {rows.length === 0 ? (
        <p className="meta">{entries.length === 0 ? "No expenses yet." : "No rows match the filter."}</p>
      ) : (
        <div className="ledger-scroll">
          <table className="ledger-table">
            <thead>
              <tr>
                {COLUMNS.map((c) => (
                  <th
                    key={c.key}
                    scope="col"
                    className={c.className}
                    aria-sort={sortKey === c.key ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                  >
                    <button type="button" className="sort-button" onClick={() => sortBy(c.key)}>
                      {c.label}
                      <span className={sortKey === c.key ? "sort-icon active" : "sort-icon"} aria-hidden="true">
                        <SortIcon />
                      </span>
                    </button>
                  </th>
                ))}
                <th scope="col" className="col-optional">
                  Your share
                </th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((entry) => {
                if (entry.kind === "settlement") return settlementRow(entry.settlement);
                const e = entry.expense;
                if (formExpenseId === e.id) {
                  return (
                    <tr key={`e-${e.id}`}>
                      <td colSpan={7}>{renderForm(e)}</td>
                    </tr>
                  );
                }
                const mine = e.createdByUserId === currentUserId;
                const share = myMemberId
                  ? e.splits.filter((s) => s.memberId === myMemberId).reduce((t, s) => t + s.amountCents, 0)
                  : 0;
                return (
                  <tr key={`e-${e.id}`} className="ledger-row">
                    {cell(e, "date", e.date, "date", mine, "cell-date")}
                    {cell(
                      e,
                      "description",
                      e.recurringId ? (
                        <>
                          {e.description} <span className="pill pill-recurring" title="Recurring">↻ Recurring</span>
                        </>
                      ) : (
                        e.description
                      ),
                      "description",
                      mine,
                      "cell-description"
                    )}
                    {cell(e, "category", e.category ? <span className="pill">{e.category}</span> : "", "category", mine, "col-optional cell-category")}
                    {cell(e, "payerId", names.get(e.payerId) ?? "Unknown", "payer", mine, "cell-payer")}
                    {cell(e, "amountCents", formatCents(e.amountCents), "amount", mine, "cell-amount")}
                    <td className="col-optional col-share">{myMemberId ? formatCents(share) : "—"}</td>
                    <td className="col-actions">
                      {mine && (
                        <>
                          <button type="button" className="icon-button" aria-label={`Edit ${e.description}`} onClick={() => onOpenForm(e.id)}>
                            <EditIcon />
                          </button>
                          <button
                            type="button"
                            className="icon-button danger"
                            aria-label={`Delete ${e.description}`}
                            onClick={() => {
                              if (window.confirm(`Delete "${e.description}"?`)) onDeleteExpense(e.id);
                            }}
                          >
                            <TrashIcon />
                          </button>
                        </>
                      )}
                      {rowError?.id === e.id && (
                        <div role="alert" className="error">
                          {rowError.message}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" colSpan={2}>
                  Expenses total{filter.trim() ? " (filtered)" : ""}
                </th>
                <td className="col-optional" />
                <td />
                <td>{formatCents(visibleTotal)}</td>
                <td className="col-optional" />
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <nav className="pager" aria-label="Pages">
          <button type="button" className="pager-step" aria-label="Previous page" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>
            ‹
          </button>
          <span className="pager-pages">
            {pageWindow(currentPage, totalPages).map((p, i) =>
              p === "…" ? (
                <span key={`gap-${i}`} className="pager-gap" aria-hidden="true">
                  …
                </span>
              ) : (
                <button
                  key={p}
                  type="button"
                  className={p === currentPage ? "pager-page current" : "pager-page"}
                  aria-current={p === currentPage ? "page" : undefined}
                  onClick={() => setPage(p)}
                >
                  {p}
                </button>
              )
            )}
          </span>
          <button type="button" className="pager-step" aria-label="Next page" disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)}>
            ›
          </button>
        </nav>
      )}
    </div>
  );
}
