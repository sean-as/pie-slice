import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import type { BalancesResult, Expense, Group, RecurringExpense, Settlement } from "../domain/types";
import { expenseService } from "../services";
import { ExpenseForm } from "../components/ExpenseForm";
import { mergeLedger } from "../domain/ledger";
import { categoryOptions } from "../domain/categoryMonths";
import { BalancesView } from "../components/BalancesView";
import { LedgerTable } from "../components/LedgerTable";
import { Modal } from "../components/Modal";
import { CsvImportPanel } from "../components/CsvImportPanel";
import { RecurringPanel } from "../components/RecurringPanel";
import { withActive } from "../domain/recurring";
import { useCurrentUser } from "../hooks/useCurrentUser";

export function GroupPage() {
  const { user, loading: userLoading } = useCurrentUser();
  const { groupId } = useParams<{ groupId: string }>();
  const [group, setGroup] = useState<Group | null | undefined>(undefined);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [balances, setBalances] = useState<BalancesResult | null>(null);
  const [recurring, setRecurring] = useState<RecurringExpense[]>([]);

  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [addMode, setAddMode] = useState<"manual" | "csv">("manual");

  const refresh = useCallback(async () => {
    if (!groupId || !user) return;
    const [g, exps, settles, bals, recs] = await Promise.all([
      expenseService.getGroup(groupId),
      expenseService.listExpenses(groupId).catch(() => []),
      expenseService.listSettlements(groupId).catch(() => []),
      expenseService.getBalances(groupId).catch(() => null),
      expenseService.listRecurring(groupId).catch(() => []),
    ]);
    setGroup(g);
    setExpenses(exps);
    setSettlements(settles);
    setBalances(bals);
    setRecurring(recs);
  }, [groupId, user]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  if (userLoading) {
    return <p>Loading…</p>;
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (group === undefined) {
    return <p>Loading…</p>;
  }
  if (group === null) {
    return (
      <div>
        <h1>Group not found</h1>
        <p>This group doesn't exist, or you're not a member of it.</p>
      </div>
    );
  }


  async function handleDeleteExpense(expenseId: string) {
    if (!groupId) return;
    await expenseService.deleteExpense(groupId, expenseId);
    await refresh();
  }

  async function handleDeleteSettlement(settlementId: string) {
    if (!groupId) return;
    await expenseService.deleteSettlement(groupId, settlementId);
    await refresh();
  }

  const ledger = mergeLedger(expenses, settlements);
  const memberCount = group.members.length;
  const editingExpense = editingExpenseId ? expenses.find((e) => e.id === editingExpenseId) : undefined;

  return (
    <div>
      <h1>{group.name}</h1>
      {group.description && <p>{group.description}</p>}
      <p className="meta">
        <Link to={`/group/${group.id}/members`}>
          {memberCount} member{memberCount === 1 ? "" : "s"}
        </Link>
        {" · "}
        <Link to={`/group/${group.id}/spending`}>Spending by category</Link>
      </p>

      {balances && (
        <BalancesView
          balances={balances}
          members={group.members}
          settlements={settlements}
          currentUserId={user.id}
          onRecord={async (input) => {
            await expenseService.addSettlement(groupId!, input);
            await refresh();
          }}
          onUpdate={async (settlementId, input) => {
            await expenseService.updateSettlement(groupId!, settlementId, input);
            await refresh();
          }}
          onDelete={handleDeleteSettlement}
        />
      )}

      <RecurringPanel
        items={recurring}
        members={group.members}
        currentUserId={user.id}
        onSetActive={async (item, active) => {
          await expenseService.updateRecurring(groupId!, item.id, withActive(item, active));
          await refresh();
        }}
        onDelete={async (item) => {
          await expenseService.deleteRecurring(groupId!, item.id);
          await refresh();
        }}
      />

      <LedgerTable
        title="Expenses"
        action={
          <button type="button" className="button-link" onClick={() => setAdding(true)}>
            + Add expense
          </button>
        }
        entries={ledger}
        members={group.members}
        currentUserId={user.id}
        categories={categoryOptions(expenses)}
        onSave={async (expenseId, input) => {
          await expenseService.updateExpense(groupId!, expenseId, input);
          await refresh();
        }}
        onOpenForm={setEditingExpenseId}
        onDeleteExpense={handleDeleteExpense}
        onDeleteSettlement={handleDeleteSettlement}
      />

      {adding && (
        <Modal title="Add expense" onClose={() => setAdding(false)}>
          <div className="actions">
            <button type="button" className={addMode === "manual" ? "" : "secondary"} onClick={() => setAddMode("manual")}>
              Enter manually
            </button>
            <button type="button" className={addMode === "csv" ? "" : "secondary"} onClick={() => setAddMode("csv")}>
              Import from CSV
            </button>
          </div>
          {addMode === "manual" ? (
            <ExpenseForm
              members={group.members}
              categories={categoryOptions(expenses)}
              onCancel={() => setAdding(false)}
              onSubmit={async (input, repeat) => {
                const created = await expenseService.addExpense(groupId!, input);
                if (repeat) await expenseService.makeExpenseRecurring(groupId!, created.id, repeat);
                setAdding(false);
                await refresh();
              }}
            />
          ) : (
            <CsvImportPanel groupId={group.id} onImported={refresh} />
          )}
        </Modal>
      )}

      {editingExpense && (
        <Modal title="Edit expense" onClose={() => setEditingExpenseId(null)}>
          <ExpenseForm
            members={group.members}
            categories={categoryOptions(expenses)}
            initial={editingExpense}
            onCancel={() => setEditingExpenseId(null)}
            onSubmit={async (input, repeat) => {
              await expenseService.updateExpense(groupId!, editingExpense.id, input);
              if (repeat) await expenseService.makeExpenseRecurring(groupId!, editingExpense.id, repeat);
              setEditingExpenseId(null);
              await refresh();
            }}
          />
        </Modal>
      )}
    </div>
  );
}
