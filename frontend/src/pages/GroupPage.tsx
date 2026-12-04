import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import type { BalancesResult, Expense, Group, RecurringExpense, Settlement } from "../domain/types";
import { expenseService } from "../services";
import { ExpenseForm } from "../components/ExpenseForm";
import { mergeLedger } from "../domain/ledger";
import { categoryOptions } from "../domain/categoryMonths";
import { BalancesView } from "../components/BalancesView";
import { LedgerTable } from "../components/LedgerTable";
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

      <div className="section-header">
        <h2>Expenses</h2>
        <Link to={`/group/${group.id}/add`} className="button-link">
          + Add expense
        </Link>
      </div>
      <LedgerTable
        entries={ledger}
        members={group.members}
        currentUserId={user.id}
        categories={categoryOptions(expenses)}
        formExpenseId={editingExpenseId}
        renderForm={(exp) => (
          <ExpenseForm
            members={group.members}
            categories={categoryOptions(expenses)}
            initial={exp}
            onCancel={() => setEditingExpenseId(null)}
            onSubmit={async (input, repeat) => {
              await expenseService.updateExpense(groupId!, exp.id, input);
              if (repeat) await expenseService.makeExpenseRecurring(groupId!, exp.id, repeat);
              setEditingExpenseId(null);
              await refresh();
            }}
          />
        )}
        onSave={async (expenseId, input) => {
          await expenseService.updateExpense(groupId!, expenseId, input);
          await refresh();
        }}
        onOpenForm={setEditingExpenseId}
        onDeleteExpense={handleDeleteExpense}
        onDeleteSettlement={handleDeleteSettlement}
      />
    </div>
  );
}
