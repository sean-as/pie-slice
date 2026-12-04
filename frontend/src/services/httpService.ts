import type {
  BalancesResult,
  ColumnMapping,
  Expense,
  FileShape,
  Group,
  ImportPreview,
  RecurringExpense,
  Settlement,
  User,
} from "../domain/types";
import type {
  AddExpenseInput,
  AddSettlementInput,
  CreateGroupInput,
  ExpenseServiceApi,
  LoginInput,
  RepeatInput,
  SignupInput,
  UpdateRecurringInput,
  UpdateExpenseInput,
  UpdateGroupInput,
  UpdateSettlementInput,
} from "./types";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:8000/api";

/**
 * The session lives in an HttpOnly cookie the browser manages; page scripts
 * never see the token. Earlier versions kept it in localStorage, so drop any
 * leftover copy.
 */
function dropLegacyToken(): void {
  try {
    localStorage.removeItem("pie-slice:token");
  } catch {
    // no localStorage (private mode, tests): nothing to clean up
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    // A FormData body must set its own Content-Type: the browser adds the
    // multipart boundary, which we can't know here — forcing JSON would
    // make the server unable to find the file part.
    ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
    ...(options.headers as Record<string, string> | undefined),
  };

  // "include" sends the session cookie on the cross-origin dev setup too
  // (Vite on :5173, API on :8000); in production the API is same-origin.
  const response = await fetch(`${API_BASE}${path}`, { ...options, headers, credentials: "include" });

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  const body: unknown = text ? JSON.parse(text) : null;

  if (!response.ok) {
    const detail = (body as { detail?: string } | null)?.detail ?? `Request failed (${response.status}).`;
    throw new ApiError(response.status, detail);
  }

  return body as T;
}

type AuthResponse = { user: User }; // the session is the HttpOnly cookie, never in the body

/**
 * Talks to the FastAPI backend (../../backend) over HTTP, implementing the
 * exact same ExpenseServiceApi as services/mockService.ts. The two request/
 * response shapes were designed to match ../../openapi.yaml's schemas
 * field-for-field, so request bodies here are passed straight through with
 * no translation layer.
 */
export class HttpExpenseService implements ExpenseServiceApi {
  async signup(input: SignupInput): Promise<User> {
    const { user } = await request<AuthResponse>("/auth/signup", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return user;
  }

  async login(input: LoginInput): Promise<User> {
    const { user } = await request<AuthResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return user;
  }

  async logout(): Promise<void> {
    await request<void>("/auth/logout", { method: "POST" });
  }

  async getCurrentUser(): Promise<User | null> {
    dropLegacyToken();
    try {
      return await request<User>("/auth/me");
    } catch {
      // Covers no/expired session (401) and any other failure — this is a
      // "can I confirm you're logged in" check, not meant to throw.
      return null;
    }
  }

  async listGroups(): Promise<Group[]> {
    return request<Group[]>("/groups");
  }

  async createGroup(input: CreateGroupInput): Promise<Group> {
    return request<Group>("/groups", { method: "POST", body: JSON.stringify(input) });
  }

  async getGroup(groupId: string): Promise<Group | null> {
    try {
      return await request<Group>(`/groups/${groupId}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return null;
      throw err;
    }
  }

  async addLinkedMember(groupId: string, email: string): Promise<Group> {
    return request<Group>(`/groups/${groupId}/members/linked`, {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  }

  async addPlaceholderMember(groupId: string, displayName: string): Promise<Group> {
    return request<Group>(`/groups/${groupId}/members/placeholder`, {
      method: "POST",
      body: JSON.stringify({ displayName }),
    });
  }

  async updateGroup(groupId: string, input: UpdateGroupInput): Promise<Group> {
    return request<Group>(`/groups/${groupId}`, { method: "PUT", body: JSON.stringify(input) });
  }

  async renameMember(groupId: string, memberId: string, displayName: string): Promise<Group> {
    return request<Group>(`/groups/${groupId}/members/${memberId}`, {
      method: "PUT",
      body: JSON.stringify({ displayName }),
    });
  }

  async removeMember(groupId: string, memberId: string): Promise<Group> {
    return request<Group>(`/groups/${groupId}/members/${memberId}`, { method: "DELETE" });
  }

  async listExpenses(groupId: string): Promise<Expense[]> {
    return request<Expense[]>(`/groups/${groupId}/expenses`);
  }

  async addExpense(groupId: string, input: AddExpenseInput): Promise<Expense> {
    return request<Expense>(`/groups/${groupId}/expenses`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async updateExpense(groupId: string, expenseId: string, input: UpdateExpenseInput): Promise<Expense> {
    return request<Expense>(`/groups/${groupId}/expenses/${expenseId}`, {
      method: "PUT",
      body: JSON.stringify(input),
    });
  }

  async deleteExpense(groupId: string, expenseId: string): Promise<void> {
    await request<void>(`/groups/${groupId}/expenses/${expenseId}`, { method: "DELETE" });
  }

  async listRecurring(groupId: string): Promise<RecurringExpense[]> {
    return request<RecurringExpense[]>(`/groups/${groupId}/recurring`);
  }

  async makeExpenseRecurring(groupId: string, expenseId: string, repeat: RepeatInput): Promise<RecurringExpense> {
    return request<RecurringExpense>(`/groups/${groupId}/expenses/${expenseId}/recurring`, {
      method: "POST",
      body: JSON.stringify(repeat),
    });
  }

  async updateRecurring(groupId: string, recurringId: string, input: UpdateRecurringInput): Promise<RecurringExpense> {
    return request<RecurringExpense>(`/groups/${groupId}/recurring/${recurringId}`, {
      method: "PUT",
      body: JSON.stringify(input),
    });
  }

  async deleteRecurring(groupId: string, recurringId: string): Promise<void> {
    await request<void>(`/groups/${groupId}/recurring/${recurringId}`, { method: "DELETE" });
  }

  async listSettlements(groupId: string): Promise<Settlement[]> {
    return request<Settlement[]>(`/groups/${groupId}/settlements`);
  }

  async addSettlement(groupId: string, input: AddSettlementInput): Promise<Settlement> {
    return request<Settlement>(`/groups/${groupId}/settlements`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async updateSettlement(
    groupId: string,
    settlementId: string,
    input: UpdateSettlementInput
  ): Promise<Settlement> {
    return request<Settlement>(`/groups/${groupId}/settlements/${settlementId}`, {
      method: "PUT",
      body: JSON.stringify(input),
    });
  }

  async deleteSettlement(groupId: string, settlementId: string): Promise<void> {
    await request<void>(`/groups/${groupId}/settlements/${settlementId}`, { method: "DELETE" });
  }

  async getBalances(groupId: string): Promise<BalancesResult> {
    return request<BalancesResult>(`/groups/${groupId}/balances`);
  }

  async inspectCsv(groupId: string, file: File): Promise<FileShape> {
    const body = new FormData();
    body.append("file", file);
    return request<FileShape>(`/groups/${groupId}/imports/inspect`, { method: "POST", body });
  }

  async uploadCsv(groupId: string, file: File, mapping?: ColumnMapping): Promise<ImportPreview> {
    const body = new FormData();
    body.append("file", file);
    if (mapping) {
      // The three column names travel together — the server rejects a
      // partial mapping rather than half-guessing.
      body.append("dateColumn", mapping.dateColumn);
      body.append("descriptionColumn", mapping.descriptionColumn);
      body.append("amountColumn", mapping.amountColumn);
      body.append("dateFormat", mapping.dateFormat);
      body.append("amountSign", mapping.amountSign);
      // Optional, and omitted rather than sent blank — but it must be sent
      // when set, or the category the user mapped is silently dropped here
      // and never reaches the expense.
      if (mapping.categoryColumn) body.append("categoryColumn", mapping.categoryColumn);
    }
    return request<ImportPreview>(`/groups/${groupId}/imports`, { method: "POST", body });
  }

  async confirmImport(groupId: string, importId: string, rowIds: string[]): Promise<Expense[]> {
    const result = await request<{ imported: Expense[] }>(
      `/groups/${groupId}/imports/${importId}/confirm`,
      { method: "POST", body: JSON.stringify({ rowIds }) }
    );
    return result.imported;
  }
}
