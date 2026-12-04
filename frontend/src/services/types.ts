import type {
  BalancesResult,
  ColumnMapping,
  Expense,
  FileShape,
  Frequency,
  Group,
  ImportPreview,
  RecurringExpense,
  Settlement,
  SplitMethod,
  User,
} from "../domain/types";

export type SignupInput = {
  email: string;
  password: string;
  displayName: string;
  /** Needed only when the server requires one. */
  inviteCode?: string;
};

export type LoginInput = {
  email: string;
  password: string;
};

export type CreateGroupInput = {
  name: string;
  description?: string | null;
};

export type UpdateGroupInput = {
  name: string;
  /** Blank clears it. */
  description?: string | null;
};

export type AddExpenseInput = {
  description: string;
  amountCents: number;
  payerId: string;
  date: string;
  splitMethod: SplitMethod;
  /** Per-method raw input the service resolves into final cents (see domain/splitting.ts). */
  splitInput:
    | { method: "equal"; memberIds: string[] }
    | { method: "exact"; amounts: { memberId: string; amountCents: number }[] }
    | { method: "percent"; percentages: { memberId: string; percent: number }[] }
    | { method: "shares"; shares: { memberId: string; shares: number }[] };
  /** Optional free text. Blank is stored as no category. */
  category?: string | null;
};

export type UpdateExpenseInput = AddExpenseInput;

/** How an expense repeats; used when making one recurring. */
export type RepeatInput = { frequency: Frequency; endDate?: string | null };

export type UpdateRecurringInput = Omit<AddExpenseInput, "date"> & {
  frequency: Frequency;
  endDate?: string | null;
  active: boolean;
};

export type AddSettlementInput = {
  fromMemberId: string;
  toMemberId: string;
  amountCents: number;
  date: string;
  method?: string;
};

export type UpdateSettlementInput = AddSettlementInput;

/**
 * The one boundary every backend call crosses. All UI code talks to this
 * interface only — never to a specific transport (mock, HTTP, etc.) directly.
 * See services/mockService.ts for the no-backend implementation and
 * services/index.ts for which one is active.
 *
 * Every group/expense/settlement method requires an active session (see
 * signup/login) — the mock throws "Not authenticated." otherwise, matching
 * the real backend's requirement that every write derive "who did this"
 * from the session, never from client input. `createdByUserId` is never
 * accepted as an input field for this reason — it's always derived
 * server-side (mock-side) from the current session.
 */
export interface ExpenseServiceApi {
  signup(input: SignupInput): Promise<User>;
  login(input: LoginInput): Promise<User>;
  logout(): Promise<void>;
  getCurrentUser(): Promise<User | null>;

  /** Groups the current user is a linked member of. */
  listGroups(): Promise<Group[]>;
  createGroup(input: CreateGroupInput): Promise<Group>;
  /** Returns null if the group doesn't exist OR the current user isn't a linked member (same response either way — no leaking existence). */
  getGroup(groupId: string): Promise<Group | null>;
  /** Adds an existing user (looked up by email) as a linked member. */
  addLinkedMember(groupId: string, email: string): Promise<Group>;
  /** Adds a name-only member with no account. */
  addPlaceholderMember(groupId: string, displayName: string): Promise<Group>;
  /** Renames the group and/or edits its description. Any member may. */
  updateGroup(groupId: string, input: UpdateGroupInput): Promise<Group>;
  /** Only members without an account can be renamed. */
  renameMember(groupId: string, memberId: string, displayName: string): Promise<Group>;
  /** Throws if the member is you, or appears in any expense or settlement. */
  removeMember(groupId: string, memberId: string): Promise<Group>;

  listExpenses(groupId: string): Promise<Expense[]>;
  addExpense(groupId: string, input: AddExpenseInput): Promise<Expense>;
  /** Throws if the current user did not create this expense. */
  updateExpense(groupId: string, expenseId: string, input: UpdateExpenseInput): Promise<Expense>;
  /** Throws if the current user did not create this expense. */
  deleteExpense(groupId: string, expenseId: string): Promise<void>;

  listRecurring(groupId: string): Promise<RecurringExpense[]>;
  /** The expense stays as the first occurrence; later ones are generated server-side. */
  makeExpenseRecurring(groupId: string, expenseId: string, repeat: RepeatInput): Promise<RecurringExpense>;
  /** Future occurrences only. `active: false` pauses. Throws unless you created it. */
  updateRecurring(groupId: string, recurringId: string, input: UpdateRecurringInput): Promise<RecurringExpense>;
  /** Generated expenses are kept. Throws unless you created it. */
  deleteRecurring(groupId: string, recurringId: string): Promise<void>;

  listSettlements(groupId: string): Promise<Settlement[]>;
  addSettlement(groupId: string, input: AddSettlementInput): Promise<Settlement>;
  /** Throws if the current user did not create this settlement. */
  updateSettlement(
    groupId: string,
    settlementId: string,
    input: UpdateSettlementInput
  ): Promise<Settlement>;
  /** Throws if the current user did not create this settlement. */
  deleteSettlement(groupId: string, settlementId: string): Promise<void>;

  getBalances(groupId: string): Promise<BalancesResult>;

  /**
   * Reads a CSV's shape — its columns, a few sample rows, and a suggested
   * mapping — without interpreting a single transaction. **Creates
   * nothing and stores nothing.** The suggestion is seeded from whatever
   * mapping this user last used for this group, so a returning user
   * usually just confirms it.
   */
  inspectCsv(groupId: string, file: File): Promise<FileShape>;
  /**
   * Parses a CSV of the current user's card transactions through `mapping`
   * and returns every row for review. **Creates nothing** —
   * `confirmImport` does that. Transactions from merchants this user has
   * imported into this group before come back `preselected`;
   * already-imported ones are left out entirely and only counted in
   * `duplicateCount`. A mapping that parses is remembered for next time.
   */
  uploadCsv(groupId: string, file: File, mapping?: ColumnMapping): Promise<ImportPreview>;
  /**
   * Turns exactly the given review rows into expenses (empty list = import
   * nothing) and remembers their merchants for this user in this group.
   * Consumes the import — confirming the same one twice throws.
   */
  confirmImport(groupId: string, importId: string, rowIds: string[]): Promise<Expense[]>;
}
