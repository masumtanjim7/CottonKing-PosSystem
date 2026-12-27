"use client";

import { FormEvent, Fragment, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FolderKanban,
  Loader2,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Scale,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";

import AppShell from "@/components/layout/AppShell";
import api, { extractApiError, fetchAllPages } from "@/lib/api";
import { exportToCsv } from "@/lib/exportCsv";
import { formatBDT } from "@/lib/format";
import { useAuthStore } from "@/store/authStore";
import type {
  AccountAPI,
  AccountType,
  ExpenseAPI,
  ExpenseCategoryAPI,
  ExpensePaymentMethod,
  JournalEntryAPI,
  PaginatedResponse,
  ProfitLossResponse,
  TrialBalanceResponse,
} from "@/types/pos";

type AccountingTab =
  | "pnl"
  | "expenses"
  | "trial-balance"
  | "journals"
  | "accounts";

const EXPENSE_METHODS: Array<{ value: ExpensePaymentMethod; label: string }> = [
  { value: "CASH", label: "Cash" },
  { value: "BANK_TRANSFER", label: "Bank Transfer" },
  { value: "BKASH", label: "bKash" },
  { value: "NAGAD", label: "Nagad" },
  { value: "CARD", label: "Card" },
];

interface ToastState {
  id: number;
  message: string;
  tone: "success" | "error";
}

interface JournalLineDraft {
  id: string;
  account: string;
  debit: string;
  credit: string;
  notes: string;
}

const ACCOUNT_TYPES: AccountType[] = [
  "ASSET",
  "LIABILITY",
  "EQUITY",
  "INCOME",
  "EXPENSE",
];

const ACCOUNT_TYPE_STYLES: Record<AccountType, string> = {
  ASSET: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300",
  LIABILITY: "border-rose-500/30 bg-rose-500/15 text-rose-300",
  EQUITY: "border-purple-500/30 bg-purple-500/15 text-purple-300",
  INCOME: "border-sky-500/30 bg-sky-500/15 text-sky-300",
  EXPENSE: "border-amber-500/30 bg-amber-500/15 text-amber-300",
};

const REF_BADGE_STYLES: Record<string, string> = {
  SALE: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300",
  PURCHASE: "border-sky-500/30 bg-sky-500/15 text-sky-300",
  SALE_RETURN: "border-rose-500/30 bg-rose-500/15 text-rose-300",
  MANUAL: "border-amber-500/30 bg-amber-500/15 text-amber-300",
};

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const emptySubscribe = () => () => {};
function getClientToday(): string {
  return todayIso();
}
function getServerToday(): string {
  return "";
}

export default function AccountingPage() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const hasHydrated = useAuthStore((s) => s.hasHydrated);
  const selectedBranch = useAuthStore((s) => s.selectedBranch);
  const branchId = selectedBranch?.id ?? "";

  const [activeTab, setActiveTab] = useState<AccountingTab>("pnl");
  const [refreshing, setRefreshing] = useState(false);

  // Shared report filters (client-safe for Next.js 16 prerendering)
  const clientToday = useSyncExternalStore(
    emptySubscribe,
    getClientToday,
    getServerToday
  );
  const [customStartDate, setCustomStartDate] = useState<string | null>(null);
  const [customEndDate, setCustomEndDate] = useState<string | null>(null);
  const startDate =
    customStartDate ?? (clientToday ? `${clientToday.slice(0, 7)}-01` : "");
  const endDate = customEndDate ?? clientToday;

  // Profit & Loss state
  const [pnl, setPnl] = useState<ProfitLossResponse | null>(null);
  const [pnlLoading, setPnlLoading] = useState(true);

  // Trial Balance state
  const [trialBalance, setTrialBalance] = useState<TrialBalanceResponse | null>(
    null
  );
  const [tbLoading, setTbLoading] = useState(false);

  // Journals state
  const [journals, setJournals] = useState<JournalEntryAPI[]>([]);
  const [journalsLoading, setJournalsLoading] = useState(false);
  const [expandedJournals, setExpandedJournals] = useState<
    Record<string, boolean>
  >({});

  // Chart of Accounts state
  const [accounts, setAccounts] = useState<AccountAPI[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [accountTypeFilter, setAccountTypeFilter] = useState<string>("");

  // Operating Expenses state
  const [expenseCategories, setExpenseCategories] = useState<
    ExpenseCategoryAPI[]
  >([]);
  const [expenses, setExpenses] = useState<ExpenseAPI[]>([]);
  const [expensesLoading, setExpensesLoading] = useState(false);
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState("");
  const [expModalOpen, setExpModalOpen] = useState(false);
  const [expCategory, setExpCategory] = useState("");
  const [expAmount, setExpAmount] = useState("");
  const [expMethod, setExpMethod] = useState<ExpensePaymentMethod>("CASH");
  const [expDate, setExpDate] = useState("");
  const [expRef, setExpRef] = useState("");
  const [expNotes, setExpNotes] = useState("");
  const [expSaving, setExpSaving] = useState(false);
  const [expError, setExpError] = useState<string | null>(null);

  // Manual Journal Entry Modal
  const [jeModalOpen, setJeModalOpen] = useState(false);
  const [jeDate, setJeDate] = useState("");
  const [jeDescription, setJeDescription] = useState("");
  const [jeRefId, setJeRefId] = useState("");
  const [jeLines, setJeLines] = useState<JournalLineDraft[]>([
    { id: "jl-1", account: "", debit: "", credit: "", notes: "" },
    { id: "jl-2", account: "", debit: "", credit: "", notes: "" },
  ]);
  const [jeSaving, setJeSaving] = useState(false);
  const [jeError, setJeError] = useState<string | null>(null);

  // New Account Modal
  const [accModalOpen, setAccModalOpen] = useState(false);
  const [accCode, setAccCode] = useState("");
  const [accName, setAccName] = useState("");
  const [accType, setAccType] = useState<AccountType>("EXPENSE");
  const [accParent, setAccParent] = useState("");
  const [accSaving, setAccSaving] = useState(false);
  const [accError, setAccError] = useState<string | null>(null);

  // Toast
  const [toast, setToast] = useState<ToastState | null>(null);
  const showToast = useCallback(
    (message: string, tone: "success" | "error" = "success") => {
      const id = Date.now();
      setToast({ id, message, tone });
      window.setTimeout(() => {
        setToast((cur) => (cur?.id === id ? null : cur));
      }, 4500);
    },
    []
  );

  // Load Chart of Accounts once so it's available for both Accounts tab & Manual JE modal
  const fetchAccounts = useCallback(async () => {
    const list = await fetchAllPages<AccountAPI>("/accounting/accounts/");
    setAccounts(list);
  }, []);

  const fetchPnl = useCallback(async () => {
    const params: Record<string, string> = {};
    if (startDate) params.start_date = startDate;
    if (endDate) params.end_date = endDate;
    if (branchId) params.branch = branchId;
    const { data } = await api.get<ProfitLossResponse>("/reports/profit-loss/", {
      params,
    });
    setPnl(data);
  }, [startDate, endDate, branchId]);

  const fetchTrialBalance = useCallback(async () => {
    const params: Record<string, string> = {};
    if (startDate) params.start_date = startDate;
    if (endDate) params.end_date = endDate;
    if (branchId) params.branch = branchId;
    const { data } = await api.get<TrialBalanceResponse>(
      "/reports/trial-balance/",
      { params }
    );
    setTrialBalance(data);
  }, [startDate, endDate, branchId]);

  const fetchJournals = useCallback(async () => {
    const params: Record<string, string> = {};
    if (branchId) params.branch = branchId;
    const { data } = await api.get<PaginatedResponse<JournalEntryAPI>>(
      "/accounting/journals/",
      { params }
    );
    setJournals(data.results || []);
  }, [branchId]);

  useEffect(() => {
    if (!hasHydrated || !accessToken) return;
    let active = true;
    fetchAllPages<AccountAPI>("/accounting/accounts/")
      .then((list) => {
        if (active) setAccounts(list);
      })
      .catch(() => {
        // handled on accounts tab if needed
      });
    return () => {
      active = false;
    };
  }, [hasHydrated, accessToken]);

  useEffect(() => {
    if (!hasHydrated || !accessToken || activeTab !== "pnl") return;
    let active = true;
    const params: Record<string, string> = {};
    if (startDate) params.start_date = startDate;
    if (endDate) params.end_date = endDate;
    if (branchId) params.branch = branchId;

    api
      .get<ProfitLossResponse>("/reports/profit-loss/", { params })
      .then(({ data }) => {
        if (active) setPnl(data);
      })
      .catch((err) => {
        if (active) {
          showToast(
            extractApiError(err, "Failed to load Profit & Loss report."),
            "error"
          );
        }
      })
      .finally(() => {
        if (active) setPnlLoading(false);
      });

    return () => {
      active = false;
    };
  }, [hasHydrated, accessToken, activeTab, startDate, endDate, branchId, showToast]);

  useEffect(() => {
    if (!hasHydrated || !accessToken || activeTab !== "trial-balance") return;
    let active = true;
    const params: Record<string, string> = {};
    if (startDate) params.start_date = startDate;
    if (endDate) params.end_date = endDate;
    if (branchId) params.branch = branchId;

    api
      .get<TrialBalanceResponse>("/reports/trial-balance/", { params })
      .then(({ data }) => {
        if (active) setTrialBalance(data);
      })
      .catch((err) => {
        if (active) {
          showToast(
            extractApiError(err, "Failed to load Trial Balance."),
            "error"
          );
        }
      })
      .finally(() => {
        if (active) setTbLoading(false);
      });

    return () => {
      active = false;
    };
  }, [hasHydrated, accessToken, activeTab, startDate, endDate, branchId, showToast]);

  useEffect(() => {
    if (!hasHydrated || !accessToken || activeTab !== "journals") return;
    let active = true;
    const params: Record<string, string> = {};
    if (branchId) params.branch = branchId;

    api
      .get<PaginatedResponse<JournalEntryAPI>>("/accounting/journals/", { params })
      .then(({ data }) => {
        if (active) setJournals(data.results || []);
      })
      .catch((err) => {
        if (active) {
          showToast(
            extractApiError(err, "Failed to load journal entries."),
            "error"
          );
        }
      })
      .finally(() => {
        if (active) setJournalsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [hasHydrated, accessToken, activeTab, branchId, showToast]);

  const fetchExpensesData = useCallback(async () => {
    const params: Record<string, string> = {};
    if (branchId) params.branch = branchId;
    if (expenseCategoryFilter) params.category = expenseCategoryFilter;
    if (startDate) params.start_date = startDate;
    if (endDate) params.end_date = endDate;

    const [cats, list] = await Promise.all([
      fetchAllPages<ExpenseCategoryAPI>("/accounting/expense-categories/", {
        is_active: true,
      }),
      fetchAllPages<ExpenseAPI>("/accounting/expenses/", params),
    ]);
    setExpenseCategories(cats);
    setExpenses(list);
  }, [branchId, expenseCategoryFilter, startDate, endDate]);

  useEffect(() => {
    if (!hasHydrated || !accessToken || activeTab !== "expenses") return;
    let active = true;
    const params: Record<string, string> = {};
    if (branchId) params.branch = branchId;
    if (expenseCategoryFilter) params.category = expenseCategoryFilter;
    if (startDate) params.start_date = startDate;
    if (endDate) params.end_date = endDate;

    Promise.all([
      fetchAllPages<ExpenseCategoryAPI>("/accounting/expense-categories/", {
        is_active: true,
      }),
      fetchAllPages<ExpenseAPI>("/accounting/expenses/", params),
    ])
      .then(([cats, list]) => {
        if (!active) return;
        setExpenseCategories(cats);
        setExpenses(list);
      })
      .catch((err) => {
        if (active) {
          showToast(
            extractApiError(err, "Failed to load operating expenses."),
            "error"
          );
        }
      })
      .finally(() => {
        if (active) setExpensesLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    hasHydrated,
    accessToken,
    activeTab,
    branchId,
    expenseCategoryFilter,
    startDate,
    endDate,
    showToast,
  ]);

  const expenseKpis = useMemo(() => {
    const monthPrefix = clientToday ? clientToday.slice(0, 7) : "";
    let todayTotal = 0;
    let monthTotal = 0;
    let filteredTotal = 0;
    for (const exp of expenses) {
      const amt = Number(exp.amount) || 0;
      filteredTotal += amt;
      if (clientToday && exp.expense_date === clientToday) {
        todayTotal += amt;
      }
      if (monthPrefix && exp.expense_date.startsWith(monthPrefix)) {
        monthTotal += amt;
      }
    }
    return { todayTotal, monthTotal, filteredTotal };
  }, [expenses, clientToday]);

  function openAddExpenseModal() {
    setExpCategory(expenseCategories[0]?.id || "");
    setExpAmount("");
    setExpMethod("CASH");
    setExpDate(todayIso());
    setExpRef("");
    setExpNotes("");
    setExpError(null);
    setExpModalOpen(true);
  }

  async function handleSaveExpense(e: FormEvent) {
    e.preventDefault();
    setExpError(null);
    const amt = Number(expAmount);
    if (!expCategory) {
      setExpError("Select an expense category.");
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      setExpError("Enter a valid expense amount greater than zero.");
      return;
    }

    setExpSaving(true);
    try {
      const { data } = await api.post<ExpenseAPI>("/accounting/expenses/", {
        ...(branchId ? { branch: branchId } : {}),
        category: expCategory,
        amount: amt.toFixed(2),
        payment_method: expMethod,
        expense_date: expDate || todayIso(),
        reference_no: expRef.trim(),
        notes: expNotes.trim(),
      });
      setExpModalOpen(false);
      showToast(
        `Recorded expense ${data.expense_number} (${formatBDT(
          data.amount
        )}) and auto-posted to Profit & Loss.`
      );
      await fetchExpensesData();
    } catch (err) {
      setExpError(extractApiError(err, "Failed to record operating expense."));
    } finally {
      setExpSaving(false);
    }
  }

  function handleExportPnlCsv() {
    if (!pnl) return;
    const rows: Array<Array<string | number>> = [
      ["SECTION", "CODE", "ACCOUNT / LINE ITEM", "AMOUNT (৳)"],
      ...pnl.income_breakdown.map((l) => ["INCOME", l.code, l.name, l.amount]),
      ["SUMMARY", "", "Total Income", pnl.income],
      ["SUMMARY", "5000", "Cost of Goods Sold (COGS)", pnl.cogs],
      ["SUMMARY", "", "Gross Profit", pnl.gross_profit],
      ...pnl.expense_breakdown.map((l) => [
        "OPERATING EXPENSE",
        l.code,
        l.name,
        l.amount,
      ]),
      ["SUMMARY", "", "Total Operating Expenses", pnl.operating_expenses],
      ["SUMMARY", "", "Net Profit", pnl.net_profit],
    ];
    exportToCsv(
      `cottonking-profit-loss-${startDate || "all"}-to-${endDate || "today"}.csv`,
      rows[0].map(String),
      rows.slice(1)
    );
  }

  function handleExportExpensesCsv() {
    exportToCsv(
      `cottonking-operating-expenses-${startDate || "all"}-to-${endDate || "today"}.csv`,
      [
        "Expense #",
        "Date",
        "Category",
        "GL Account",
        "Payment Method",
        "Reference No",
        "Notes",
        "Recorded By",
        "Amount (৳)",
      ],
      expenses.map((e) => [
        e.expense_number,
        e.expense_date,
        e.category_name,
        `${e.account_code} - ${e.account_name}`,
        e.payment_method,
        e.reference_no,
        e.notes,
        e.recorded_by_username || "",
        e.amount,
      ])
    );
  }

  async function handleRefresh() {
    setRefreshing(true);
    try {
      if (activeTab === "pnl") await fetchPnl();
      if (activeTab === "expenses") await fetchExpensesData();
      if (activeTab === "trial-balance") await fetchTrialBalance();
      if (activeTab === "journals") await fetchJournals();
      if (activeTab === "accounts") await fetchAccounts();
    } catch (err) {
      showToast(extractApiError(err, "Refresh failed."), "error");
    } finally {
      setRefreshing(false);
    }
  }

  // ---- Manual Journal Entry Helpers ----
  function openManualJeModal() {
    setJeDate(todayIso());
    setJeDescription("");
    setJeRefId("");
    setJeLines([
      {
        id: `jl-${Date.now()}-1`,
        account: accounts.find((a) => a.code === "5100")?.id || "",
        debit: "",
        credit: "",
        notes: "",
      },
      {
        id: `jl-${Date.now()}-2`,
        account: accounts.find((a) => a.code === "1000")?.id || "",
        debit: "",
        credit: "",
        notes: "",
      },
    ]);
    setJeError(null);
    setJeModalOpen(true);
  }

  function addJeLine() {
    setJeLines((prev) => [
      ...prev,
      { id: `jl-${Date.now()}-${prev.length}`, account: "", debit: "", credit: "", notes: "" },
    ]);
  }

  function updateJeLine(id: string, patch: Partial<JournalLineDraft>) {
    setJeLines((prev) =>
      prev.map((row) => (row.id === id ? { ...row, ...patch } : row))
    );
  }

  function removeJeLine(id: string) {
    setJeLines((prev) =>
      prev.length > 2 ? prev.filter((row) => row.id !== id) : prev
    );
  }

  const jeTotalDebit = useMemo(
    () =>
      jeLines.reduce((sum, l) => {
        const val = Number(l.debit);
        return sum + (Number.isFinite(val) && val > 0 ? val : 0);
      }, 0),
    [jeLines]
  );

  const jeTotalCredit = useMemo(
    () =>
      jeLines.reduce((sum, l) => {
        const val = Number(l.credit);
        return sum + (Number.isFinite(val) && val > 0 ? val : 0);
      }, 0),
    [jeLines]
  );

  const jeIsBalanced =
    jeTotalDebit > 0 && Math.abs(jeTotalDebit - jeTotalCredit) < 0.005;

  async function handleSaveJournal(e: FormEvent) {
    e.preventDefault();
    setJeError(null);

    if (!jeIsBalanced) {
      setJeError("Total Debits must equal Total Credits and be greater than zero.");
      return;
    }

    const formattedLines = jeLines
      .map((l) => ({
        account: l.account,
        debit: (Number(l.debit) || 0).toFixed(2),
        credit: (Number(l.credit) || 0).toFixed(2),
        notes: l.notes.trim(),
      }))
      .filter((l) => l.account && (Number(l.debit) > 0 || Number(l.credit) > 0));

    if (formattedLines.length < 2) {
      setJeError("Provide at least 2 valid account lines.");
      return;
    }

    setJeSaving(true);
    try {
      const { data } = await api.post<JournalEntryAPI>("/accounting/journals/", {
        date: jeDate,
        branch: branchId || null,
        reference_type: "MANUAL",
        reference_id: jeRefId.trim(),
        description: jeDescription.trim(),
        lines: formattedLines,
      });
      setJeModalOpen(false);
      showToast(`Posted balanced journal entry ${data.entry_number}.`);
      await fetchJournals();
    } catch (err) {
      setJeError(extractApiError(err, "Failed to post journal entry."));
    } finally {
      setJeSaving(false);
    }
  }

  // ---- New Account ----
  async function handleCreateAccount(e: FormEvent) {
    e.preventDefault();
    setAccError(null);
    if (!accCode.trim() || !accName.trim()) {
      setAccError("Account code and name are required.");
      return;
    }
    setAccSaving(true);
    try {
      const { data } = await api.post<AccountAPI>("/accounting/accounts/", {
        code: accCode.trim(),
        name: accName.trim(),
        account_type: accType,
        parent: accParent || null,
        is_active: true,
      });
      setAccModalOpen(false);
      setAccCode("");
      setAccName("");
      setAccParent("");
      showToast(`Created account ${data.code} — ${data.name}.`);
      await fetchAccounts();
    } catch (err) {
      setAccError(extractApiError(err, "Failed to create account."));
    } finally {
      setAccSaving(false);
    }
  }

  const filteredAccounts = useMemo(() => {
    if (!accountTypeFilter) return accounts;
    return accounts.filter((a) => a.account_type === accountTypeFilter);
  }, [accounts, accountTypeFilter]);

  const netProfitNum = Number(pnl?.net_profit ?? 0);

  return (
    <AppShell
      title="Accounting & Financial Reports"
      subtitle="Double-entry general ledger, Profit & Loss statement, Trial Balance, and Chart of Accounts"
    >
      {/* Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed top-20 right-5 z-50 flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-medium shadow-2xl backdrop-blur-xl max-w-md ${
            toast.tone === "success"
              ? "border-emerald-500/40 bg-emerald-950/95 text-emerald-100"
              : "border-rose-500/40 bg-rose-950/95 text-rose-100"
          }`}
        >
          {toast.tone === "success" ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Tabs & Primary Actions */}
      <div className="mb-6 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-2xl border border-slate-800 bg-slate-900/80 p-1 self-start">
          <button
            type="button"
            onClick={() => setActiveTab("pnl")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "pnl"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <TrendingUp className="h-3.5 w-3.5" />
            <span>Profit &amp; Loss</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setExpensesLoading(true);
              setActiveTab("expenses");
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "expenses"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <Receipt className="h-3.5 w-3.5" />
            <span>Operating Expenses</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTbLoading(true);
              setActiveTab("trial-balance");
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "trial-balance"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <Scale className="h-3.5 w-3.5" />
            <span>Trial Balance</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setJournalsLoading(true);
              setActiveTab("journals");
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "journals"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Journal Entries</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setAccountsLoading(false);
              setActiveTab("accounts");
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
              activeTab === "accounts"
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                : "text-slate-400 hover:text-slate-100 border border-transparent"
            }`}
          >
            <FolderKanban className="h-3.5 w-3.5" />
            <span>Chart of Accounts ({accounts.length})</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-emerald-400 ${
                refreshing ? "animate-spin" : ""
              }`}
            />
            <span>Refresh</span>
          </button>

          {activeTab === "pnl" && (
            <button
              type="button"
              disabled={!pnl}
              onClick={handleExportPnlCsv}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 px-3.5 py-2 text-xs font-semibold text-emerald-300 disabled:opacity-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export Excel (CSV)</span>
            </button>
          )}

          {activeTab === "expenses" && (
            <>
              <button
                type="button"
                disabled={expenses.length === 0}
                onClick={handleExportExpensesCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 px-3.5 py-2 text-xs font-semibold text-emerald-300 disabled:opacity-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export Excel (CSV)</span>
              </button>
              <button
                type="button"
                onClick={openAddExpenseModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Expense</span>
              </button>
            </>
          )}

          {(activeTab === "pnl" || activeTab === "trial-balance") && (
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5 text-emerald-400" />
              <span>Print / Export</span>
            </button>
          )}

          {activeTab === "journals" && (
            <button
              type="button"
              onClick={openManualJeModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Manual Journal Entry</span>
            </button>
          )}

          {activeTab === "accounts" && (
            <button
              type="button"
              onClick={() => {
                setAccError(null);
                setAccModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Account</span>
            </button>
          )}
        </div>
      </div>

      {/* Date Range Picker for P&L, Expenses, and Trial Balance */}
      {(activeTab === "pnl" ||
        activeTab === "expenses" ||
        activeTab === "trial-balance") && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4">
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-slate-400">From:</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setCustomStartDate(e.target.value)}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-white outline-none focus:border-emerald-400"
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-slate-400">To:</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setCustomEndDate(e.target.value)}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-white outline-none focus:border-emerald-400"
            />
          </div>
          {activeTab === "expenses" && (
            <select
              aria-label="Filter expenses by category"
              value={expenseCategoryFilter}
              onChange={(e) => setExpenseCategoryFilter(e.target.value)}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white outline-none focus:border-emerald-400"
            >
              <option value="">All Expense Categories</option>
              {expenseCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          <span className="text-xs text-slate-400 ml-auto">
            Scope:{" "}
            <strong className="text-slate-200">
              {selectedBranch
                ? `${selectedBranch.code} — ${selectedBranch.name}`
                : "CottonKing Main Warehouse"}
            </strong>
          </span>
        </div>
      )}

      {/* TAB: OPERATING EXPENSES */}
      {activeTab === "expenses" && (
        <div className="space-y-5">
          {/* KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-amber-500/30 bg-slate-900/80 p-5">
              <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                Today&apos;s Expenses
              </p>
              <p className="mt-2 font-mono text-2xl font-extrabold text-amber-300">
                {formatBDT(expenseKpis.todayTotal)}
              </p>
            </div>
            <div className="rounded-2xl border border-rose-500/30 bg-slate-900/80 p-5">
              <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                This Month&apos;s Expenses
              </p>
              <p className="mt-2 font-mono text-2xl font-extrabold text-rose-300">
                {formatBDT(expenseKpis.monthTotal)}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
              <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                Filtered Period Total ({expenses.length} entries)
              </p>
              <p className="mt-2 font-mono text-2xl font-extrabold text-white">
                {formatBDT(expenseKpis.filteredTotal)}
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
            {expensesLoading ? (
              <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
                <span>Loading operating expenses...</span>
              </div>
            ) : expenses.length === 0 ? (
              <div className="p-12 text-center text-slate-400">
                <Receipt className="mx-auto h-9 w-9 text-slate-600 mb-2" />
                <p className="text-sm font-medium text-slate-300">
                  No operating expenses recorded for this period
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Click &ldquo;Add Expense&rdquo; to log rent, transport fare,
                  utilities, salary, or office costs directly into your P&amp;L.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="py-3 px-4">Expense #</th>
                      <th className="py-3 px-3">Date</th>
                      <th className="py-3 px-3">Category &amp; GL</th>
                      <th className="py-3 px-3">Payment &amp; Ref</th>
                      <th className="py-3 px-3">Notes</th>
                      <th className="py-3 px-3">Recorded By</th>
                      <th className="py-3 px-4 text-right">Amount (&#2547;)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 text-xs">
                    {expenses.map((exp) => (
                      <tr
                        key={exp.id}
                        className="hover:bg-slate-800/40 transition"
                      >
                        <td className="py-3.5 px-4 font-mono font-bold text-amber-300">
                          {exp.expense_number}
                        </td>
                        <td className="py-3.5 px-3 font-mono text-slate-300 whitespace-nowrap">
                          {exp.expense_date}
                        </td>
                        <td className="py-3.5 px-3">
                          <p className="font-semibold text-white">
                            {exp.category_name}
                          </p>
                          <p className="font-mono text-[10px] text-slate-400">
                            {exp.account_code} — {exp.account_name}
                          </p>
                        </td>
                        <td className="py-3.5 px-3">
                          <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-200">
                            {exp.payment_method}
                          </span>
                          {exp.reference_no && (
                            <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                              {exp.reference_no}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-slate-300 max-w-xs truncate">
                          {exp.notes || "—"}
                        </td>
                        <td className="py-3.5 px-3 text-slate-400">
                          {exp.recorded_by_username || "—"}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-bold text-rose-300">
                          {formatBDT(exp.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 1: PROFIT & LOSS */}
      {activeTab === "pnl" && (
        <div id="financial-report-print-area" className="space-y-5">
          {pnlLoading && !pnl ? (
            <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
              <span>Generating Profit &amp; Loss statement...</span>
            </div>
          ) : (
            <>
              {/* Financial Summary Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
                <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
                  <p className="text-xs text-slate-400">Total Net Income</p>
                  <p className="mt-2 font-mono text-2xl font-bold text-sky-400">
                    {formatBDT(pnl?.income)}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
                  <p className="text-xs text-slate-400">Cost of Goods Sold</p>
                  <p className="mt-2 font-mono text-2xl font-bold text-amber-300">
                    {formatBDT(pnl?.cogs)}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
                  <p className="text-xs text-slate-400">Gross Profit</p>
                  <p className="mt-2 font-mono text-2xl font-bold text-white">
                    {formatBDT(pnl?.gross_profit)}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
                  <p className="text-xs text-slate-400">Operating Expenses</p>
                  <p className="mt-2 font-mono text-2xl font-bold text-rose-300">
                    {formatBDT(pnl?.operating_expenses)}
                  </p>
                </div>
                <div
                  className={`rounded-2xl border p-5 ${
                    netProfitNum >= 0
                      ? "border-emerald-500/40 bg-emerald-500/10"
                      : "border-rose-500/40 bg-rose-500/10"
                  }`}
                >
                  <p className="text-xs font-semibold text-slate-300">
                    Net Profit / (Loss)
                  </p>
                  <p
                    className={`mt-2 font-mono text-2xl font-extrabold ${
                      netProfitNum >= 0 ? "text-emerald-400" : "text-rose-400"
                    }`}
                  >
                    {formatBDT(pnl?.net_profit)}
                  </p>
                </div>
              </div>

              {/* Statement Breakdown Table */}
              <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 p-6 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div>
                    <h2 className="text-base font-bold text-white">
                      CottonKing Income Statement (Profit &amp; Loss)
                    </h2>
                    <p className="text-xs text-slate-400">
                      Period: {startDate || "Start"} to {endDate || "Present"}
                    </p>
                  </div>
                  <FileSpreadsheet className="h-5 w-5 text-emerald-400" />
                </div>

                <div className="space-y-3 text-sm">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-sky-400 mb-2">
                      Revenue &amp; Income
                    </p>
                    {pnl?.income_breakdown.length ? (
                      pnl.income_breakdown.map((line) => (
                        <div
                          key={line.code}
                          className="flex justify-between py-1.5 border-b border-slate-800/60 text-xs"
                        >
                          <span className="text-slate-300">
                            <span className="font-mono text-slate-500 mr-2">
                              {line.code}
                            </span>
                            {line.name}
                          </span>
                          <span className="font-mono text-slate-100">
                            {formatBDT(line.amount)}
                          </span>
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-slate-500 py-1">
                        No posted revenue in this period.
                      </p>
                    )}
                    <div className="flex justify-between pt-2 font-semibold text-xs text-white">
                      <span>Total Net Income</span>
                      <span className="font-mono text-sky-300">
                        {formatBDT(pnl?.income)}
                      </span>
                    </div>
                  </div>

                  <div className="pt-2">
                    <div className="flex justify-between py-1.5 text-xs text-amber-300">
                      <span>Less: Cost of Goods Sold (5000)</span>
                      <span className="font-mono">
                        ({formatBDT(pnl?.cogs)})
                      </span>
                    </div>
                    <div className="flex justify-between py-2 border-y border-slate-800 font-bold text-sm text-white">
                      <span>Gross Profit</span>
                      <span className="font-mono">
                        {formatBDT(pnl?.gross_profit)}
                      </span>
                    </div>
                  </div>

                  <div className="pt-2">
                    <p className="text-xs font-bold uppercase tracking-wider text-rose-400 mb-2">
                      Operating Expenses
                    </p>
                    {pnl?.expense_breakdown.length ? (
                      pnl.expense_breakdown.map((line) => (
                        <div
                          key={line.code}
                          className="flex justify-between py-1.5 border-b border-slate-800/60 text-xs"
                        >
                          <span className="text-slate-300">
                            <span className="font-mono text-slate-500 mr-2">
                              {line.code}
                            </span>
                            {line.name}
                          </span>
                          <span className="font-mono text-slate-100">
                            {formatBDT(line.amount)}
                          </span>
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-slate-500 py-1">
                        No operating expenses posted in this period.
                      </p>
                    )}
                  </div>

                  <div className="flex justify-between items-center border-t-2 border-slate-700 pt-3">
                    <span className="text-base font-bold text-white">
                      Net Profit
                    </span>
                    <span
                      className={`font-mono text-xl font-extrabold ${
                        netProfitNum >= 0 ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {formatBDT(pnl?.net_profit)}
                    </span>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: TRIAL BALANCE */}
      {activeTab === "trial-balance" && (
        <div
          id="financial-report-print-area"
          className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden"
        >
          {tbLoading ? (
            <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
              <span>Calculating Trial Balance...</span>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <th className="py-3 px-4">Code</th>
                    <th className="py-3 px-4">Account Name</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4 text-right">Total Debit</th>
                    <th className="py-3 px-4 text-right">Total Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-xs">
                  {!trialBalance || trialBalance.accounts.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="py-10 text-center text-slate-500"
                      >
                        No posted journal entries in this date range.
                      </td>
                    </tr>
                  ) : (
                    trialBalance.accounts.map((row) => (
                      <tr
                        key={row.account_id}
                        className="hover:bg-slate-800/40 transition"
                      >
                        <td className="py-3 px-4 font-mono font-bold text-emerald-300">
                          {row.code}
                        </td>
                        <td className="py-3 px-4 font-medium text-white">
                          {row.name}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                              ACCOUNT_TYPE_STYLES[row.account_type]
                            }`}
                          >
                            {row.account_type}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-200">
                          {formatBDT(row.total_debit)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-200">
                          {formatBDT(row.total_credit)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {trialBalance && (
                  <tfoot>
                    <tr className="border-t-2 border-slate-700 bg-slate-950/90 text-sm font-bold">
                      <td colSpan={3} className="py-3.5 px-4 text-white">
                        <span>Totals</span>
                        <span
                          className={`ml-3 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                            trialBalance.is_balanced
                              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                              : "border-rose-500/40 bg-rose-500/15 text-rose-300"
                          }`}
                        >
                          {trialBalance.is_balanced
                            ? "BALANCED (DR = CR)"
                            : "OUT OF BALANCE"}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-emerald-400">
                        {formatBDT(trialBalance.total_debit)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-emerald-400">
                        {formatBDT(trialBalance.total_credit)}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: JOURNAL ENTRIES */}
      {activeTab === "journals" && (
        <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
          {journalsLoading ? (
            <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
              <span>Loading journal entries...</span>
            </div>
          ) : journals.length === 0 ? (
            <div className="p-12 text-center text-slate-400">
              <BookOpen className="mx-auto h-9 w-9 text-slate-600 mb-2" />
              <p className="text-sm font-medium text-slate-300">
                No journal entries posted yet
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <th className="py-3 pl-4 pr-2 w-9" />
                    <th className="py-3 px-3">Entry #</th>
                    <th className="py-3 px-3">Date / Branch</th>
                    <th className="py-3 px-3">Reference</th>
                    <th className="py-3 px-3">Description</th>
                    <th className="py-3 px-3 text-right">Debit</th>
                    <th className="py-3 px-4 text-right">Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-xs">
                  {journals.map((je) => {
                    const expanded = Boolean(expandedJournals[je.id]);
                    const refStyle =
                      REF_BADGE_STYLES[je.reference_type] ||
                      "border-slate-700 bg-slate-800 text-slate-300";

                    return (
                      <Fragment key={je.id}>
                        <tr className="hover:bg-slate-800/40 transition">
                          <td className="py-3 pl-4 pr-2">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedJournals((prev) => ({
                                  ...prev,
                                  [je.id]: !prev[je.id],
                                }))
                              }
                              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
                            >
                              {expanded ? (
                                <ChevronDown className="h-4 w-4 text-emerald-400" />
                              ) : (
                                <ChevronRight className="h-4 w-4" />
                              )}
                            </button>
                          </td>
                          <td className="py-3 px-3 font-mono font-bold text-white">
                            {je.entry_number}
                          </td>
                          <td className="py-3 px-3 font-mono text-slate-300 whitespace-nowrap">
                            {je.date}
                            {je.branch_code ? ` • ${je.branch_code}` : ""}
                          </td>
                          <td className="py-3 px-3">
                            <span
                              className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${refStyle}`}
                            >
                              {je.reference_type || "MANUAL"}
                            </span>
                            {je.reference_id && (
                              <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                                {je.reference_id}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-slate-300 max-w-[260px] truncate">
                            {je.description || "—"}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-semibold text-emerald-300">
                            {formatBDT(je.total_debit)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold text-sky-300">
                            {formatBDT(je.total_credit)}
                          </td>
                        </tr>

                        {expanded && (
                          <tr className="bg-slate-950/60">
                            <td colSpan={7} className="px-6 py-3">
                              <div className="rounded-xl border border-slate-800 overflow-hidden">
                                <table className="w-full text-left border-collapse text-xs">
                                  <thead>
                                    <tr className="bg-slate-900 border-b border-slate-800 text-[10px] uppercase text-slate-400">
                                      <th className="py-2 px-3">Account</th>
                                      <th className="py-2 px-3">Notes</th>
                                      <th className="py-2 px-3 text-right">
                                        Debit
                                      </th>
                                      <th className="py-2 px-3 text-right">
                                        Credit
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-800/60">
                                    {je.lines.map((line) => (
                                      <tr key={line.id}>
                                        <td className="py-2 px-3 font-medium text-slate-200">
                                          <span className="font-mono text-emerald-300 mr-2">
                                            {line.account_code}
                                          </span>
                                          {line.account_name}
                                        </td>
                                        <td className="py-2 px-3 text-slate-400">
                                          {line.notes || "—"}
                                        </td>
                                        <td className="py-2 px-3 text-right font-mono text-slate-200">
                                          {Number(line.debit) > 0
                                            ? formatBDT(line.debit)
                                            : "—"}
                                        </td>
                                        <td className="py-2 px-3 text-right font-mono text-slate-200">
                                          {Number(line.credit) > 0
                                            ? formatBDT(line.credit)
                                            : "—"}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: CHART OF ACCOUNTS */}
      {activeTab === "accounts" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-800/90 bg-slate-900/75 p-3">
            <button
              type="button"
              onClick={() => setAccountTypeFilter("")}
              className={`rounded-full border px-3 py-1 text-xs font-semibold cursor-pointer ${
                !accountTypeFilter
                  ? "border-emerald-500/40 bg-emerald-500/20 text-emerald-300"
                  : "border-slate-800 bg-slate-950 text-slate-400"
              }`}
            >
              All ({accounts.length})
            </button>
            {ACCOUNT_TYPES.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setAccountTypeFilter(t)}
                className={`rounded-full border px-3 py-1 text-xs font-semibold cursor-pointer ${
                  accountTypeFilter === t
                    ? ACCOUNT_TYPE_STYLES[t]
                    : "border-slate-800 bg-slate-950 text-slate-400"
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 overflow-hidden">
            {accountsLoading ? (
              <div className="p-10 text-center text-slate-400">Loading...</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="py-3 px-4">Code</th>
                      <th className="py-3 px-4">Account Name</th>
                      <th className="py-3 px-4">Type</th>
                      <th className="py-3 px-4">Parent</th>
                      <th className="py-3 px-4">Origin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 text-xs">
                    {filteredAccounts.map((acc) => (
                      <tr
                        key={acc.id}
                        className="hover:bg-slate-800/40 transition"
                      >
                        <td className="py-3 px-4 font-mono font-bold text-emerald-300">
                          {acc.code}
                        </td>
                        <td className="py-3 px-4 font-semibold text-white">
                          {acc.name}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                              ACCOUNT_TYPE_STYLES[acc.account_type]
                            }`}
                          >
                            {acc.account_type}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-400">
                          {acc.parent_code
                            ? `${acc.parent_code} — ${acc.parent_name}`
                            : "—"}
                        </td>
                        <td className="py-3 px-4">
                          <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">
                            {acc.is_system ? "System" : "Custom"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: NEW MANUAL JOURNAL ENTRY */}
      {jeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-white">
                  New Manual Journal Entry
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Double-entry validation enforces Total Debit = Total Credit
                </p>
              </div>
              <button
                type="button"
                onClick={() => setJeModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {jeError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{jeError}</span>
              </div>
            )}

            <form onSubmit={handleSaveJournal} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Entry Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={jeDate}
                    onChange={(e) => setJeDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Reference ID
                  </label>
                  <input
                    type="text"
                    value={jeRefId}
                    onChange={(e) => setJeRefId(e.target.value)}
                    placeholder="e.g. EXP-RENT-DEC"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Description *
                </label>
                <input
                  type="text"
                  required
                  value={jeDescription}
                  onChange={(e) => setJeDescription(e.target.value)}
                  placeholder="Monthly shop rent, electricity bill, petty cash replenishment..."
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>

              {/* Dynamic Journal Lines */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Journal Lines
                  </label>
                  <button
                    type="button"
                    onClick={addJeLine}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-semibold text-emerald-300 hover:bg-slate-700 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Line</span>
                  </button>
                </div>

                {jeLines.map((line) => (
                  <div
                    key={line.id}
                    className="grid grid-cols-12 gap-2 items-center rounded-xl border border-slate-800 bg-slate-950/60 p-2.5"
                  >
                    <div className="col-span-5">
                      <select
                        required
                        value={line.account}
                        onChange={(e) =>
                          updateJeLine(line.id, { account: e.target.value })
                        }
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white outline-none focus:border-emerald-400"
                      >
                        <option value="">Select account...</option>
                        {accounts.map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.code} — {acc.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-3">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={line.debit}
                        onChange={(e) =>
                          updateJeLine(line.id, {
                            debit: e.target.value,
                            credit: e.target.value ? "" : line.credit,
                          })
                        }
                        placeholder="Debit ৳"
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 font-mono text-xs text-emerald-300 outline-none focus:border-emerald-400"
                      />
                    </div>
                    <div className="col-span-3">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={line.credit}
                        onChange={(e) =>
                          updateJeLine(line.id, {
                            credit: e.target.value,
                            debit: e.target.value ? "" : line.debit,
                          })
                        }
                        placeholder="Credit ৳"
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 font-mono text-xs text-sky-300 outline-none focus:border-emerald-400"
                      />
                    </div>
                    <div className="col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => removeJeLine(line.id)}
                        disabled={jeLines.length <= 2}
                        className="rounded p-1 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Balance Indicator */}
              <div
                className={`flex items-center justify-between rounded-xl border px-4 py-3 text-xs ${
                  jeIsBalanced
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                    : "border-amber-500/35 bg-amber-500/10 text-amber-200"
                }`}
              >
                <div className="flex items-center gap-4 font-mono">
                  <span>Debit: {formatBDT(jeTotalDebit)}</span>
                  <span>Credit: {formatBDT(jeTotalCredit)}</span>
                </div>
                <span className="font-bold">
                  {jeIsBalanced
                    ? "Balanced ✓"
                    : `Difference: ${formatBDT(Math.abs(jeTotalDebit - jeTotalCredit))}`}
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setJeModalOpen(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={jeSaving || !jeIsBalanced}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  {jeSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Post Journal Entry</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: NEW ACCOUNT */}
      {accModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                Add Chart of Accounts Entry
              </h2>
              <button
                type="button"
                onClick={() => setAccModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {accError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{accError}</span>
              </div>
            )}
            <form onSubmit={handleCreateAccount} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Account Code *
                  </label>
                  <input
                    type="text"
                    required
                    value={accCode}
                    onChange={(e) => setAccCode(e.target.value)}
                    placeholder="e.g. 5120"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Account Type *
                  </label>
                  <select
                    value={accType}
                    onChange={(e) => setAccType(e.target.value as AccountType)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  >
                    {ACCOUNT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Account Name *
                </label>
                <input
                  type="text"
                  required
                  value={accName}
                  onChange={(e) => setAccName(e.target.value)}
                  placeholder="e.g. Store Rent Expense"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Parent Account
                </label>
                <select
                  value={accParent}
                  onChange={(e) => setAccParent(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                >
                  <option value="">None (Top-level)</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAccModalOpen(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={accSaving}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  {accSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Create Account</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD OPERATING EXPENSE */}
      {expModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-white">
                  Record Operating Expense
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Auto-posts balanced Journal Entry to Profit &amp; Loss
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExpModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {expError && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{expError}</span>
              </div>
            )}

            <form onSubmit={handleSaveExpense} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Expense Category *
                </label>
                <select
                  required
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                >
                  <option value="">Select category...</option>
                  {expenseCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.account_code})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Amount (&#2547;) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm font-bold text-white outline-none focus:border-emerald-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Expense Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Payment Method *
                  </label>
                  <select
                    value={expMethod}
                    onChange={(e) =>
                      setExpMethod(e.target.value as ExpensePaymentMethod)
                    }
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                  >
                    {EXPENSE_METHODS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Reference / Voucher #
                  </label>
                  <input
                    type="text"
                    value={expRef}
                    onChange={(e) => setExpRef(e.target.value)}
                    placeholder="e.g. VCH-102"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={expNotes}
                  onChange={(e) => setExpNotes(e.target.value)}
                  placeholder="e.g. December Tongi warehouse rent / courier fare..."
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-400"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setExpModalOpen(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={expSaving}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                >
                  {expSaving && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  <span>Save Expense</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
