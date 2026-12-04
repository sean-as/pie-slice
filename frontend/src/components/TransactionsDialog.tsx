import { useEffect, useRef } from "react";
import type { Expense, Member } from "../domain/types";
import { formatCents } from "../domain/money";

/**
 * Modal list of the expenses behind one spending bucket. Uses the native
 * <dialog>, which supplies the focus trap, Esc to close, and returns focus
 * to the button that opened it.
 */
export function TransactionsDialog({
  title,
  subtitle,
  expenses,
  members,
  onClose,
}: {
  title: string;
  subtitle: string;
  expenses: Expense[];
  members: Member[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const nameById = new Map(members.map((m) => [m.id, m.displayName]));
  const total = expenses.reduce((sum, e) => sum + e.amountCents, 0);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className="txn-dialog"
      aria-labelledby="txn-dialog-title"
      aria-describedby="txn-dialog-subtitle"
      onClose={onClose}
      onClick={(e) => {
        // A click on the backdrop lands on the dialog element itself.
        if (e.target === ref.current) ref.current?.close();
      }}
    >
      <div className="txn-body">
      <div className="txn-head">
        <div>
          <h2 id="txn-dialog-title">{title}</h2>
          <p className="meta" id="txn-dialog-subtitle">{subtitle}</p>
        </div>
        <button type="button" className="secondary" onClick={() => ref.current?.close()}>
          Close
        </button>
      </div>
      <div className="txn-scroll">
        <table className="txn-table">
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Description</th>
              <th scope="col">Paid by</th>
              <th scope="col">Amount</th>
            </tr>
          </thead>
          <tbody>
            {expenses.map((e) => (
              <tr key={e.id}>
                <td>{e.date}</td>
                <td>{e.description}</td>
                <td>{nameById.get(e.payerId) ?? "Unknown"}</td>
                <td>{formatCents(e.amountCents)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" colSpan={3}>
                Total
              </th>
              <td>{formatCents(total)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      </div>
    </dialog>
  );
}
