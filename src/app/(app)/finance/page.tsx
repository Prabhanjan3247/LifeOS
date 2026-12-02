"use client";

import * as React from "react";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { filterTransactions } from "@/lib/domain/finance";
import {
  formatCurrencyMinor,
  formatDateTimeInTz,
  getCurrentMonthKey,
  parseToMinorUnits,
  parseUserDateTimeToUtcIso,
  toDateTimeLocalInput,
} from "@/lib/utils";
import type {
  Budget,
  Category,
  FinancialAccount,
  SavingsGoal,
  Subscription,
  Transaction,
} from "@/types/lifeos";

interface FinanceApiData {
  monthKey: string;
  currency: string;
  locale: string;
  timezone: string;
  accounts: FinancialAccount[];
  availableBalanceMinor: number;
  projectedBalanceMinor: number;
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  savingsGoals: SavingsGoal[];
  subscriptions: Subscription[];
  summary: {
    incomeMinor: number;
    scheduledIncomeMinor: number;
    netExpenseMinor: number;
    scheduledExpenseMinor: number;
    netSavingsMinor: number;
    savingsRatePct: number | null;
    overallBudgetLimitMinor: number | null;
    remainingBudgetMinor: number | null;
    budgetUtilizationPct: number | null;
    prevMonthNetExpenseMinor: number;
    monthOverMonthDeltaPct: number | null;
  };
  categoryBreakdown: Array<{
    categoryId: string | null;
    name: string;
    color: string;
    spentMinor: number;
    budgetLimitMinor: number | null;
    utilizationPct: number | null;
    isOverBudget: boolean;
    isNearLimit: boolean;
  }>;
  dailySeries: Array<{ day: string; expenseMinor: number; incomeMinor: number }>;
  merchantBreakdown: Array<{ merchant: string; count: number; totalMinor: number }>;
  forecast: {
    projectedMonthExpenseMinor: number;
    dailyAverageExpenseMinor: number;
    daysElapsed: number;
    daysInMonth: number;
    confidence: "low" | "moderate" | "high";
    explanation: string;
  };
  yearlyReport: {
    year: string;
    months: Array<{
      monthKey: string;
      label: string;
      incomeMinor: number;
      netExpenseMinor: number;
      netSavingsMinor: number;
    }>;
    totalIncomeMinor: number;
    totalExpenseMinor: number;
    netSavingsMinor: number;
  };
}

function FinanceContent() {
  const searchParams = useSearchParams();
  const initialTab = (searchParams.get("tab") as "overview" | "transactions" | "budgets" | "subscriptions" | "reports") || "overview";
  const initialMonth = searchParams.get("month") || getCurrentMonthKey();
  const highlightedTxId = searchParams.get("txId");

  const [monthKey, setMonthKey] = React.useState(initialMonth);
  const [data, setData] = React.useState<FinanceApiData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [tab, setTab] = React.useState<"overview" | "transactions" | "budgets" | "subscriptions" | "reports">(initialTab);
  const [ledgerScope, setLedgerScope] = React.useState<"month" | "range" | "all">("month");
  const [rangeStart, setRangeStart] = React.useState("");
  const [rangeEnd, setRangeEnd] = React.useState("");
  const [search, setSearch] = React.useState("");
  const [typeFilter, setTypeFilter] = React.useState("all");

  // Modals
  const [txModalOpen, setTxModalOpen] = React.useState(false);
  const [savingTx, setSavingTx] = React.useState(false);
  const [editingTx, setEditingTx] = React.useState<Transaction | null>(null);
  const [csvModalOpen, setCsvModalOpen] = React.useState(false);
  const [accountModalOpen, setAccountModalOpen] = React.useState(false);
  const [editingAccount, setEditingAccount] = React.useState<FinancialAccount | null>(null);
  const [categoryModalOpen, setCategoryModalOpen] = React.useState(false);
  const [budgetModalOpen, setBudgetModalOpen] = React.useState(false);
  const [goalModalOpen, setGoalModalOpen] = React.useState(false);
  const [subModalOpen, setSubModalOpen] = React.useState(false);

  // Transaction Form (Create & Edit)
  const [txType, setTxType] = React.useState<"expense" | "income" | "refund" | "transfer">("expense");
  const [txAccountId, setTxAccountId] = React.useState("");
  const [txToAccountId, setTxToAccountId] = React.useState("");
  const [txCategoryId, setTxCategoryId] = React.useState("");
  const [txParentId, setTxParentId] = React.useState("");
  const [txAmount, setTxAmount] = React.useState("");
  const [txMerchant, setTxMerchant] = React.useState("");
  const [txDesc, setTxDesc] = React.useState("");
  const [txDateTime, setTxDateTime] = React.useState(() => toDateTimeLocalInput(new Date().toISOString()));
  const [txMethod, setTxMethod] = React.useState("upi");
  const [txShared, setTxShared] = React.useState(false);
  const [txSplitCount, setTxSplitCount] = React.useState("2");

  // CSV Import
  const [csvText, setCsvText] = React.useState(
    "Date,Narration,Debit,Credit\n2026-12-01,UPI/Zomato/Dinner,480.00,\n2026-12-01,Metro Card Topup,300.00,"
  );
  const [csvPreview, setCsvPreview] = React.useState<
    Array<{ merchant: string; amount_minor: number; type: string; possibleDuplicate: boolean; occurred_at: string }>
  >([]);

  // Account Form
  const [accName, setAccName] = React.useState("");
  const [accType, setAccType] = React.useState<"bank" | "upi" | "cash" | "card" | "wallet">("bank");
  const [accInstitution, setAccInstitution] = React.useState("");
  const [accBalance, setAccBalance] = React.useState("0");

  // Category Form
  const [catName, setCatName] = React.useState("");
  const [catKind, setCatKind] = React.useState<"expense" | "income" | "both">("expense");
  const [catColor, setCatColor] = React.useState("#6366f1");

  // Budget Form
  const [budgetCatId, setBudgetCatId] = React.useState("");
  const [budgetLimit, setBudgetLimit] = React.useState("");

  // Goal Form + Custom Contribution
  const [goalName, setGoalName] = React.useState("");
  const [goalTarget, setGoalTarget] = React.useState("");
  const [goalDate, setGoalDate] = React.useState("");
  const [goalContribAmounts, setGoalContribAmounts] = React.useState<Record<string, string>>({});

  // Subscription Form
  const [subName, setSubName] = React.useState("");
  const [subAmount, setSubAmount] = React.useState("");
  const [subCycle, setSubCycle] = React.useState<"monthly" | "yearly" | "weekly" | "quarterly">("monthly");
  const [subDate, setSubDate] = React.useState(new Date().toISOString().slice(0, 10));

  const loadFinance = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/finance?month=${encodeURIComponent(monthKey)}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (json.ok) {
        setData(json.data);
        if (!txAccountId && json.data.accounts?.[0]?.id) {
          setTxAccountId(json.data.accounts[0].id);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [monthKey, txAccountId]);

  React.useEffect(() => {
    void loadFinance();
  }, [loadFinance]);

  React.useEffect(() => {
    const onDataUpdated = () => {
      void loadFinance();
    };
    window.addEventListener("lifeos:data-updated", onDataUpdated);
    return () => window.removeEventListener("lifeos:data-updated", onDataUpdated);
  }, [loadFinance]);

  const actionHandledRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const action = new URLSearchParams(window.location.search).get("action");
    if (action === "add" && actionHandledRef.current !== "add") {
      actionHandledRef.current = "add";
      setTxModalOpen(true);
    }
  }, [setTxModalOpen]);

  function openNewTransactionModal() {
    setEditingTx(null);
    setTxType("expense");
    setTxAmount("");
    setTxMerchant("");
    setTxDesc("");
    setTxParentId("");
    setTxShared(false);
    setTxDateTime(toDateTimeLocalInput(new Date().toISOString(), data?.timezone || "Asia/Kolkata"));
    setTxModalOpen(true);
  }

  function openEditTransactionModal(tx: Transaction) {
    setEditingTx(tx);
    setTxType(tx.type);
    setTxAccountId(tx.account_id);
    setTxCategoryId(tx.category_id || "");
    setTxAmount((tx.amount_minor / 100).toFixed(2));
    setTxMerchant(tx.merchant);
    setTxDesc(tx.description);
    setTxMethod(tx.payment_method);
    setTxShared(tx.is_shared);
    setTxSplitCount(String(tx.split_metadata?.total_people || 2));
    setTxDateTime(toDateTimeLocalInput(tx.occurred_at, data?.timezone || "Asia/Kolkata"));
    setTxModalOpen(true);
  }

  async function handleSaveTransaction(e: React.FormEvent) {
    e.preventDefault();
    if (!data || savingTx) return;
    setSavingTx(true);
    try {
      const amountMinor = parseToMinorUnits(txAmount, data.currency);
      if (amountMinor <= 0) {
        toast.error("Amount must be greater than zero.");
        return;
      }
      const occurredIso = parseUserDateTimeToUtcIso(txDateTime, data.timezone || "Asia/Kolkata");

      if (editingTx) {
        const res = await fetch(`/api/finance/transactions/${editingTx.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: txType,
            account_id: txAccountId,
            category_id: txCategoryId || null,
            amount_minor: amountMinor,
            merchant: txMerchant,
            description: txDesc,
            occurred_at: occurredIso,
            payment_method: txMethod,
            is_shared: txShared,
            total_people: txShared ? Number(txSplitCount) : undefined,
          }),
        });
        const json = await res.json();
        if (!json.ok) {
          toast.error(json.error?.message || "Could not update transaction");
          return;
        }
        toast.success("Transaction updated");
      } else {
        const res = await fetch("/api/finance", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "transaction",
            account_id: txAccountId || data.accounts[0]?.id,
            to_account_id: txType === "transfer" ? txToAccountId : null,
            category_id: txCategoryId || null,
            parent_transaction_id: txType === "refund" && txParentId ? txParentId : null,
            type: txType,
            amount_minor: amountMinor,
            currency: data.currency,
            merchant: txMerchant,
            description: txDesc,
            occurred_at: occurredIso,
            payment_method: txMethod,
            is_shared: txShared,
            total_people: txShared ? Number(txSplitCount) : undefined,
          }),
        });
        const json = await res.json();
        if (!json.ok) {
          toast.error(json.error?.message || "Failed to add transaction");
          return;
        }
        if (json.data.duplicateWarning) {
          toast.warning("Flagged as potential duplicate. Approve in Transactions if intentional.");
        } else {
          toast.success("Transaction recorded!");
        }
      }

      setTxModalOpen(false);
      void loadFinance();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Invalid amount");
    } finally {
      setSavingTx(false);
    }
  }

  async function handleApproveDuplicate(id: string) {
    const res = await fetch(`/api/finance/transactions/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "cleared" }),
    });
    if (res.ok) {
      toast.success("Transaction approved and cleared");
      void loadFinance();
    }
  }

  async function handleToggleSplitSettled(tx: Transaction) {
    const next = !tx.split_metadata?.settled;
    const res = await fetch("/api/finance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "settle_split", transaction_id: tx.id, settled: next }),
    });
    if (res.ok) {
      toast.success(next ? "Marked split as settled" : "Marked split unsettled");
      void loadFinance();
    }
  }

  async function handleDeleteTx(id: string) {
    const res = await fetch(`/api/finance/transactions/${id}`, { method: "DELETE" });
    if (res.ok) {
      toast.success("Transaction deleted");
      void loadFinance();
    }
  }

  async function handlePreviewCsv() {
    if (!data?.accounts[0]?.id) {
      toast.error("Create an account first.");
      return;
    }
    const res = await fetch("/api/finance/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        csvText,
        account_id: txAccountId || data.accounts[0].id,
        currency: data.currency,
        commit: false,
      }),
    });
    const json = await res.json();
    if (json.ok) setCsvPreview(json.data.preview || []);
  }

  async function handleCommitCsv() {
    if (!data?.accounts[0]?.id) return;
    const res = await fetch("/api/finance/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        csvText,
        account_id: txAccountId || data.accounts[0].id,
        currency: data.currency,
        commit: true,
      }),
    });
    const json = await res.json();
    if (json.ok) {
      toast.success(
        `Imported ${json.data.importedCount} transaction(s); skipped ${json.data.skippedDuplicates} duplicate(s).`
      );
      setCsvModalOpen(false);
      setCsvPreview([]);
      void loadFinance();
    }
  }

  async function handleSaveAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!data) return;
    const balanceMinor = parseToMinorUnits(accBalance || "0", data.currency);
    const res = await fetch("/api/finance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        editingAccount
          ? {
              kind: "update_account",
              id: editingAccount.id,
              name: accName,
              account_type: accType,
              institution: accInstitution,
              balance_minor: balanceMinor,
            }
          : {
              kind: "account",
              name: accName,
              account_type: accType,
              institution: accInstitution,
              currency: data.currency,
              balance_minor: balanceMinor,
            }
      ),
    });
    if (res.ok) {
      toast.success(editingAccount ? "Account updated" : "Account added");
      setAccountModalOpen(false);
      setEditingAccount(null);
      setAccName("");
      void loadFinance();
    }
  }

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/finance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "category",
        name: catName,
        category_kind: catKind,
        color: catColor,
      }),
    });
    if (res.ok) {
      toast.success("Custom category created");
      setCategoryModalOpen(false);
      setCatName("");
      void loadFinance();
    }
  }

  async function handleCreateBudget(e: React.FormEvent) {
    e.preventDefault();
    if (!data) return;
    const res = await fetch("/api/finance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "budget",
        category_id: budgetCatId || null,
        month_key: monthKey,
        limit_minor: parseToMinorUnits(budgetLimit, data.currency),
      }),
    });
    if (res.ok) {
      toast.success("Budget saved");
      setBudgetModalOpen(false);
      setBudgetLimit("");
      void loadFinance();
    }
  }

  async function handleCreateGoal(e: React.FormEvent) {
    e.preventDefault();
    if (!data) return;
    const res = await fetch("/api/finance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "savings_goal",
        name: goalName,
        target_minor: parseToMinorUnits(goalTarget, data.currency),
        target_date: goalDate || null,
      }),
    });
    if (res.ok) {
      toast.success("Savings goal created");
      setGoalModalOpen(false);
      setGoalName("");
      setGoalTarget("");
      void loadFinance();
    }
  }

  async function handleContributeGoal(goalId: string) {
    if (!data) return;
    const raw = goalContribAmounts[goalId] || "1000";
    try {
      const amountMinor = parseToMinorUnits(raw, data.currency);
      if (amountMinor <= 0) return;
      const res = await fetch("/api/finance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "contribute_goal",
          goal_id: goalId,
          amount_minor: amountMinor,
        }),
      });
      if (res.ok) {
        toast.success(`Added ${formatCurrencyMinor(amountMinor, data.currency, data.locale)} to goal!`);
        void loadFinance();
      }
    } catch {
      toast.error("Enter a valid contribution amount.");
    }
  }

  async function handleCreateSubscription(e: React.FormEvent) {
    e.preventDefault();
    if (!data) return;
    const res = await fetch("/api/finance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "subscription",
        name: subName,
        amount_minor: parseToMinorUnits(subAmount, data.currency),
        currency: data.currency,
        billing_cycle: subCycle,
        next_renewal_date: subDate,
      }),
    });
    if (res.ok) {
      toast.success("Subscription tracked");
      setSubModalOpen(false);
      setSubName("");
      setSubAmount("");
      void loadFinance();
    }
  }

  async function handleToggleSub(sub: Subscription) {
    const res = await fetch("/api/finance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "toggle_subscription", id: sub.id, is_active: !sub.is_active }),
    });
    if (res.ok) void loadFinance();
  }

  if (loading || !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-4 sm:grid-cols-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
        <Skeleton className="h-72" />
      </div>
    );
  }

  const { currency, locale, timezone } = data;
  const catMap = new Map(data.categories.map((c) => [c.id, c]));
  const accMap = new Map(data.accounts.map((a) => [a.id, a]));

  const filteredTx = filterTransactions(
    data.transactions,
    {
      monthKey: ledgerScope === "month" ? monthKey : null,
      startDate: ledgerScope === "range" ? rangeStart || null : null,
      endDate: ledgerScope === "range" ? rangeEnd || null : null,
      type: typeFilter,
      search,
    },
    timezone
  );

  const overBudgetItems = data.categoryBreakdown.filter((c) => c.isOverBudget || c.isNearLimit);
  const dailyChartData = data.dailySeries.map((d) => ({
    day: d.day,
    Expense: Math.round(d.expenseMinor / 100),
    Income: Math.round(d.incomeMinor / 100),
  }));
  const yearlyChartData = data.yearlyReport.months.map((m) => ({
    month: m.label,
    Income: Math.round(m.incomeMinor / 100),
    Expense: Math.round(m.netExpenseMinor / 100),
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">FinanceOS</h1>
          <p className="text-xs text-muted-foreground">
            Track your spending, manage your budgets, and stay in control of your money
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="finance-month-picker" className="sr-only">
            Select month
          </label>
          <Input
            id="finance-month-picker"
            type="month"
            value={monthKey}
            onChange={(e) => setMonthKey(e.target.value)}
            className="w-36"
          />
          <Button variant="outline" size="sm" onClick={() => setCategoryModalOpen(true)}>
            <Plus className="h-3.5 w-3.5" /> Category
          </Button>
          <Button variant="outline" size="sm" onClick={() => setCsvModalOpen(true)}>
            <Upload className="h-3.5 w-3.5" /> Import CSV
          </Button>
          <Button variant="outline" size="sm" asChild>
            <a href={`/api/finance/export?monthKey=${encodeURIComponent(monthKey)}`}>
              <Download className="h-3.5 w-3.5" /> Export Month CSV
            </a>
          </Button>
          <Button variant="ghost" size="sm" asChild>
            <a href="/api/finance/export">
              <Download className="h-3.5 w-3.5" /> All CSV
            </a>
          </Button>
          <Button size="sm" onClick={openNewTransactionModal}>
            <Plus className="h-3.5 w-3.5" /> Add Transaction
          </Button>
        </div>
      </div>

      {overBudgetItems.length > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <strong>Budget Alert:</strong>{" "}
            {overBudgetItems.map((c) => `${c.name} (${c.utilizationPct}% used)`).join(", ")}
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">Received Income</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
              {formatCurrencyMinor(data.summary.incomeMinor, currency, locale)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {data.summary.scheduledIncomeMinor > 0
                ? `+ ${formatCurrencyMinor(data.summary.scheduledIncomeMinor, currency, locale)} scheduled later`
                : `Savings rate: ${data.summary.savingsRatePct !== null ? `${data.summary.savingsRatePct}%` : "N/A"}`}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">Net Personal Spend</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {formatCurrencyMinor(data.summary.netExpenseMinor, currency, locale)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {data.summary.monthOverMonthDeltaPct !== null
                ? `${data.summary.monthOverMonthDeltaPct > 0 ? "+" : ""}${data.summary.monthOverMonthDeltaPct}% vs last month`
                : "No prior month spend"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">Remaining Budget</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {data.summary.remainingBudgetMinor !== null
                ? formatCurrencyMinor(data.summary.remainingBudgetMinor, currency, locale)
                : "No budget"}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {data.summary.budgetUtilizationPct !== null
                ? `${data.summary.budgetUtilizationPct}% of limit`
                : "Set limit in Budgets tab"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <div className="flex items-center justify-between">
              <CardTitle className="text-xs text-muted-foreground">Projected Month Spend</CardTitle>
              <Badge variant={data.forecast.confidence === "low" ? "warning" : "secondary"}>
                {data.forecast.confidence} conf.
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-indigo-600 dark:text-indigo-400">
              {formatCurrencyMinor(data.forecast.projectedMonthExpenseMinor, currency, locale)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Available balance: {formatCurrencyMinor(data.availableBalanceMinor, currency, locale)}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap gap-2 border-b border-border pb-2">
        {[
          { id: "overview", label: "Analytics & Accounts" },
          { id: "transactions", label: `Transactions (${filteredTx.length})` },
          { id: "budgets", label: "Budgets & Goals" },
          { id: "subscriptions", label: `Subscriptions (${data.subscriptions.length})` },
          { id: "reports", label: "Yearly Report" },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id as typeof tab)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === item.id
                ? "bg-indigo-600 text-white"
                : "bg-muted text-muted-foreground hover:text-foreground"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <div className="space-y-6">
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>Daily Cashflow ({monthKey})</CardTitle>
                <CardDescription>{data.forecast.explanation}</CardDescription>
              </CardHeader>
              <CardContent className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dailyChartData}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                    <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="Expense" fill="#6366f1" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Income" fill="#10b981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Category Spending</CardTitle>
                <CardDescription>Personal share breakdown for {monthKey}</CardDescription>
              </CardHeader>
              <CardContent className="h-72">
                {data.categoryBreakdown.length === 0 ? (
                  <p className="py-12 text-center text-xs text-muted-foreground">
                    No categorized expenses in {monthKey}.
                  </p>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={data.categoryBreakdown}
                        dataKey="spentMinor"
                        nameKey="name"
                        innerRadius={50}
                        outerRadius={82}
                        paddingAngle={3}
                      >
                        {data.categoryBreakdown.map((entry, idx) => (
                          <Cell key={idx} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(val) => formatCurrencyMinor(Number(val), currency, locale)}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <div>
                  <CardTitle>Ledger Accounts</CardTitle>
                  <CardDescription>
                    Available: {formatCurrencyMinor(data.availableBalanceMinor, currency, locale)}
                    {data.projectedBalanceMinor !== data.availableBalanceMinor &&
                      ` • Projected: ${formatCurrencyMinor(data.projectedBalanceMinor, currency, locale)}`}
                  </CardDescription>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setEditingAccount(null);
                    setAccName("");
                    setAccInstitution("");
                    setAccBalance("0");
                    setAccountModalOpen(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> Add Account
                </Button>
              </CardHeader>
              <CardContent className="space-y-2">
                {data.accounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="flex items-center justify-between rounded-lg border border-border p-3 text-sm"
                  >
                    <div>
                      <div className="font-medium">{acc.name}</div>
                      <div className="text-xs text-muted-foreground uppercase">
                        {acc.account_type} {acc.institution ? `• ${acc.institution}` : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold">
                        {formatCurrencyMinor(acc.balance_minor, acc.currency, locale)}
                      </span>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Edit ${acc.name}`}
                        onClick={() => {
                          setEditingAccount(acc);
                          setAccName(acc.name);
                          setAccType(acc.account_type);
                          setAccInstitution(acc.institution);
                          setAccBalance((acc.balance_minor / 100).toFixed(2));
                          setAccountModalOpen(true);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
                      </Button>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Top Merchants ({monthKey})</CardTitle>
                <CardDescription>Highest merchant spend concentration</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {data.merchantBreakdown.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No expenses recorded this month.</p>
                ) : (
                  data.merchantBreakdown.map((m) => (
                    <div
                      key={m.merchant}
                      className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-medium">{m.merchant}</span>
                        <span className="ml-2 text-muted-foreground">({m.count} txn)</span>
                      </div>
                      <span className="font-mono font-semibold">
                        {formatCurrencyMinor(m.totalMinor, currency, locale)}
                      </span>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {tab === "transactions" && (
        <Card>
          <CardHeader className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Transaction Ledger ({filteredTx.length})</CardTitle>
              <CardDescription>
                {ledgerScope === "month"
                  ? `Showing transactions for ${monthKey}`
                  : ledgerScope === "range"
                    ? "Showing custom date range"
                    : "Showing all-time ledger"}
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Select
                aria-label="Ledger date scope"
                value={ledgerScope}
                onChange={(e) => setLedgerScope(e.target.value as typeof ledgerScope)}
                className="w-36"
              >
                <option value="month">Selected Month</option>
                <option value="range">Custom Range</option>
                <option value="all">All Time</option>
              </Select>
              {ledgerScope === "range" && (
                <>
                  <Input
                    aria-label="Start date"
                    type="date"
                    value={rangeStart}
                    onChange={(e) => setRangeStart(e.target.value)}
                    className="w-36"
                  />
                  <Input
                    aria-label="End date"
                    type="date"
                    value={rangeEnd}
                    onChange={(e) => setRangeEnd(e.target.value)}
                    className="w-36"
                  />
                </>
              )}
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  aria-label="Search transactions"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search merchant or amount..."
                  className="pl-8 w-48"
                />
              </div>
              <Select
                aria-label="Filter transaction type"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="w-32"
              >
                <option value="all">All types</option>
                <option value="expense">Expense</option>
                <option value="income">Income</option>
                <option value="refund">Refund</option>
                <option value="transfer">Transfer</option>
              </Select>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {filteredTx.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                No transactions match your filters.
              </p>
            ) : (
              filteredTx.map((tx) => {
                const cat = tx.category_id ? catMap.get(tx.category_id) : null;
                const acc = accMap.get(tx.account_id);
                return (
                  <div
                    key={tx.id}
                    className={`flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between ${
                      highlightedTxId === tx.id ? "border-indigo-500 bg-indigo-500/5" : "border-border"
                    }`}
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium">
                          {tx.merchant || tx.description || "Transaction"}
                        </span>
                        <Badge variant="secondary">{cat?.name || tx.type}</Badge>
                        {tx.status === "pending" && <Badge variant="warning">Scheduled</Badge>}
                        {tx.status === "flagged_duplicate" && (
                          <Badge variant="warning">Possible Duplicate</Badge>
                        )}
                        {tx.is_shared && tx.split_metadata && (
                          <Badge variant={tx.split_metadata.settled ? "success" : "outline"}>
                            Your share:{" "}
                            {formatCurrencyMinor(tx.split_metadata.my_share_minor, currency, locale)} /{" "}
                            Total {formatCurrencyMinor(tx.amount_minor, currency, locale)} (
                            {tx.split_metadata.settled ? "Settled" : "Unsettled"})
                          </Badge>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {formatDateTimeInTz(tx.occurred_at, timezone, locale)} • {acc?.name || "Account"} •{" "}
                        {tx.payment_method.toUpperCase()}
                        {tx.description ? ` • ${tx.description}` : ""}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span
                        className={`font-mono text-sm font-semibold ${
                          tx.type === "income" || tx.type === "refund"
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-foreground"
                        }`}
                      >
                        {tx.type === "income" || tx.type === "refund" ? "+" : "-"}
                        {formatCurrencyMinor(tx.amount_minor, tx.currency, locale)}
                      </span>
                      {tx.is_shared && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void handleToggleSplitSettled(tx)}
                        >
                          {tx.split_metadata?.settled ? "Unsettle" : "Settle"}
                        </Button>
                      )}
                      {tx.status === "flagged_duplicate" && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void handleApproveDuplicate(tx.id)}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                        </Button>
                      )}
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Edit transaction ${tx.merchant}`}
                        onClick={() => openEditTransactionModal(tx)}
                      >
                        <Pencil className="h-4 w-4 text-muted-foreground" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Delete transaction"
                        onClick={() => void handleDeleteTx(tx.id)}
                      >
                        <Trash2 className="h-4 w-4 text-muted-foreground hover:text-red-500" />
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      )}

      {tab === "budgets" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <div>
                <CardTitle>Category Budgets ({monthKey})</CardTitle>
                <CardDescription>Track utilization against monthly limits</CardDescription>
              </div>
              <Button size="sm" onClick={() => setBudgetModalOpen(true)}>
                <Plus className="h-3.5 w-3.5" /> Set Budget
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {data.categoryBreakdown.map((item) => (
                <div key={item.name} className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">{item.name}</span>
                    <span className="font-mono">
                      {formatCurrencyMinor(item.spentMinor, currency, locale)}
                      {item.budgetLimitMinor
                        ? ` / ${formatCurrencyMinor(item.budgetLimitMinor, currency, locale)}`
                        : ""}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className={`h-full rounded-full ${
                        item.isOverBudget
                          ? "bg-red-500"
                          : item.isNearLimit
                            ? "bg-amber-500"
                            : "bg-indigo-600"
                      }`}
                      style={{ width: `${Math.min(100, item.utilizationPct ?? 35)}%` }}
                    />
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <div>
                <CardTitle>Savings Goals</CardTitle>
                <CardDescription>Create goals and contribute any custom amount</CardDescription>
              </div>
              <Button size="sm" variant="outline" onClick={() => setGoalModalOpen(true)}>
                <Plus className="h-3.5 w-3.5" /> New Goal
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {data.savingsGoals.length === 0 ? (
                <p className="text-xs text-muted-foreground">No savings goals created yet.</p>
              ) : (
                data.savingsGoals.map((goal) => {
                  const pct = Math.min(100, Math.round((goal.current_minor / goal.target_minor) * 100));
                  return (
                    <div key={goal.id} className="rounded-lg border border-border p-3 space-y-2">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-medium">{goal.name}</span>
                        <Badge>{pct}%</Badge>
                      </div>
                      <div className="text-xs text-muted-foreground font-mono">
                        {formatCurrencyMinor(goal.current_minor, currency, locale)} /{" "}
                        {formatCurrencyMinor(goal.target_minor, currency, locale)}
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                        <div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} />
                      </div>
                      <div className="flex items-center gap-2">
                        <Input
                          aria-label={`Contribution amount for ${goal.name}`}
                          type="number"
                          min="1"
                          step="1"
                          placeholder="Amount"
                          value={goalContribAmounts[goal.id] ?? "1000"}
                          onChange={(e) =>
                            setGoalContribAmounts((prev) => ({
                              ...prev,
                              [goal.id]: e.target.value,
                            }))
                          }
                          className="h-8 w-28 text-xs"
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void handleContributeGoal(goal.id)}
                        >
                          Contribute
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "subscriptions" && (
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Recurring Subscriptions</CardTitle>
              <CardDescription>Automated renewal tracking and pause/resume controls</CardDescription>
            </div>
            <Button size="sm" onClick={() => setSubModalOpen(true)}>
              <Plus className="h-3.5 w-3.5" /> Add Subscription
            </Button>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.subscriptions.map((sub) => (
              <div
                key={sub.id}
                className="flex items-center justify-between rounded-lg border border-border p-3 text-sm"
              >
                <div>
                  <div className="flex items-center gap-2 font-medium">
                    <span>{sub.name}</span>
                    <Badge variant={sub.is_active ? "success" : "secondary"}>
                      {sub.is_active ? "Active" : "Paused"}
                    </Badge>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {sub.billing_cycle} • Next renewal: {sub.next_renewal_date}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono font-semibold">
                    {formatCurrencyMinor(sub.amount_minor, sub.currency, locale)}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void handleToggleSub(sub)}
                  >
                    {sub.is_active ? "Pause" : "Resume"}
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {tab === "reports" && (
        <Card>
          <CardHeader>
            <CardTitle>Yearly Financial Report ({data.yearlyReport.year})</CardTitle>
            <CardDescription>
              Total Income: {formatCurrencyMinor(data.yearlyReport.totalIncomeMinor, currency, locale)} •
              Total Expense: {formatCurrencyMinor(data.yearlyReport.totalExpenseMinor, currency, locale)} •
              Net Savings: {formatCurrencyMinor(data.yearlyReport.netSavingsMinor, currency, locale)}
            </CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={yearlyChartData}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="Income" fill="#10b981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Expense" fill="#6366f1" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      )}

      {/* Add / Edit Transaction Modal */}
      <Dialog open={txModalOpen} onOpenChange={setTxModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingTx ? "Edit Transaction" : "Record Transaction"}</DialogTitle>
            <DialogDescription>
              Exact date, time, account, and split-share tracking.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveTransaction} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="tx-type" className="text-xs font-medium">Type</label>
                <Select
                  id="tx-type"
                  value={txType}
                  onChange={(e) => {
                    const next = e.target.value as typeof txType;
                    setTxType(next);
                    if (next !== "expense") setTxShared(false);
                  }}
                >
                  <option value="expense">Expense</option>
                  <option value="income">Income</option>
                  <option value="refund">Refund</option>
                  <option value="transfer">Transfer</option>
                </Select>
              </div>
              <div>
                <label htmlFor="tx-amount" className="text-xs font-medium">Amount ({currency})</label>
                <Input
                  id="tx-amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  placeholder="Amount"
                  value={txAmount}
                  onChange={(e) => setTxAmount(e.target.value)}
                  required
                />
              </div>
            </div>

            <div>
              <label htmlFor="tx-datetime" className="text-xs font-medium">Date &amp; Time</label>
              <Input
                id="tx-datetime"
                type="datetime-local"
                value={txDateTime}
                onChange={(e) => setTxDateTime(e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="tx-account" className="text-xs font-medium">Account</label>
                <Select
                  id="tx-account"
                  value={txAccountId}
                  onChange={(e) => setTxAccountId(e.target.value)}
                >
                  {data.accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </Select>
              </div>

              {txType === "transfer" ? (
                <div>
                  <label htmlFor="tx-to-account" className="text-xs font-medium">To Account</label>
                  <Select
                    id="tx-to-account"
                    value={txToAccountId}
                    onChange={(e) => setTxToAccountId(e.target.value)}
                  >
                    <option value="">Destination account...</option>
                    {data.accounts
                      .filter((a) => a.id !== txAccountId)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                  </Select>
                </div>
              ) : (
                <div>
                  <label htmlFor="tx-category" className="text-xs font-medium">Category</label>
                  <Select
                    id="tx-category"
                    value={txCategoryId}
                    onChange={(e) => setTxCategoryId(e.target.value)}
                  >
                    <option value="">Uncategorized</option>
                    {data.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
            </div>

            {txType === "refund" && !editingTx && (
              <div>
                <label htmlFor="tx-parent-ref" className="text-xs font-medium">
                  Link to Original Expense (optional)
                </label>
                <Select
                  id="tx-parent-ref"
                  value={txParentId}
                  onChange={(e) => setTxParentId(e.target.value)}
                >
                  <option value="">Standalone refund</option>
                  {data.transactions
                    .filter((t) => t.type === "expense")
                    .slice(0, 20)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.merchant} ({formatCurrencyMinor(t.amount_minor, t.currency, locale)})
                      </option>
                    ))}
                </Select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="tx-merchant" className="text-xs font-medium">Merchant / Counterparty</label>
                <Input
                  id="tx-merchant"
                  placeholder="Merchant / Counterparty"
                  value={txMerchant}
                  onChange={(e) => setTxMerchant(e.target.value)}
                  required
                />
              </div>
              <div>
                <label htmlFor="tx-method" className="text-xs font-medium">Payment Method</label>
                <Select
                  id="tx-method"
                  value={txMethod}
                  onChange={(e) => setTxMethod(e.target.value)}
                >
                  <option value="upi">UPI</option>
                  <option value="card">Card</option>
                  <option value="bank">Bank Transfer</option>
                  <option value="cash">Cash</option>
                </Select>
              </div>
            </div>

            <div>
              <label htmlFor="tx-desc" className="text-xs font-medium">Notes / Description</label>
              <Input
                id="tx-desc"
                placeholder="Notes / description (optional)"
                value={txDesc}
                onChange={(e) => setTxDesc(e.target.value)}
              />
            </div>

            {txType === "expense" && (
              <div className="flex items-center justify-between rounded-lg border border-border p-2.5 text-xs">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={txShared}
                    onChange={(e) => setTxShared(e.target.checked)}
                  />
                  <span>Shared / split expense</span>
                </label>
                {txShared && (
                  <Input
                    type="number"
                    min={2}
                    max={20}
                    value={txSplitCount}
                    onChange={(e) => setTxSplitCount(e.target.value)}
                    className="w-20 h-7 text-xs"
                    aria-label="Number of people splitting"
                  />
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setTxModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingTx}>
                {savingTx ? "Saving..." : editingTx ? "Update Transaction" : "Save Transaction"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* CSV Import Modal */}
      <Dialog open={csvModalOpen} onOpenChange={setCsvModalOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Import Bank / UPI CSV Statement</DialogTitle>
            <DialogDescription>
              Preview parsed transactions and duplicate checks before committing.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <label htmlFor="csv-import-textarea" className="text-xs font-medium">
              Paste CSV Content
            </label>
            <Textarea
              id="csv-import-textarea"
              rows={6}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="font-mono text-xs"
            />
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => void handlePreviewCsv()}>
                Preview &amp; Detect Duplicates
              </Button>
              {csvPreview.length > 0 && (
                <Button type="button" onClick={() => void handleCommitCsv()}>
                  Import {csvPreview.filter((r) => !r.possibleDuplicate).length} Clean Row(s)
                </Button>
              )}
            </div>
            {csvPreview.length > 0 && (
              <div className="max-h-48 space-y-1.5 overflow-y-auto text-xs">
                {csvPreview.map((row, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between rounded border border-border px-2.5 py-1.5"
                  >
                    <span>
                      {row.occurred_at.slice(0, 10)} • {row.merchant}
                    </span>
                    <div className="flex items-center gap-2">
                      {row.possibleDuplicate && <Badge variant="warning">Duplicate</Badge>}
                      <span className="font-mono">
                        {formatCurrencyMinor(row.amount_minor, currency, locale)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Add / Edit Account Modal */}
      <Dialog open={accountModalOpen} onOpenChange={setAccountModalOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{editingAccount ? "Edit Account" : "Add Ledger Account"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveAccount} className="space-y-3">
            <div>
              <label htmlFor="acc-name" className="text-xs font-medium">Account Name</label>
              <Input
                id="acc-name"
                placeholder="e.g. ICICI Card"
                value={accName}
                onChange={(e) => setAccName(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="acc-type" className="text-xs font-medium">Account Type</label>
              <Select
                id="acc-type"
                value={accType}
                onChange={(e) => setAccType(e.target.value as typeof accType)}
              >
                <option value="bank">Bank Account</option>
                <option value="upi">UPI Wallet</option>
                <option value="card">Credit/Debit Card</option>
                <option value="cash">Cash</option>
                <option value="wallet">Digital Wallet</option>
              </Select>
            </div>
            <div>
              <label htmlFor="acc-inst" className="text-xs font-medium">Institution</label>
              <Input
                id="acc-inst"
                placeholder="e.g. HDFC Bank"
                value={accInstitution}
                onChange={(e) => setAccInstitution(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="acc-bal" className="text-xs font-medium">Balance ({currency})</label>
              <Input
                id="acc-bal"
                type="number"
                step="0.01"
                value={accBalance}
                onChange={(e) => setAccBalance(e.target.value)}
              />
            </div>
            <Button type="submit" className="w-full">
              {editingAccount ? "Save Account" : "Create Account"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Custom Category Modal */}
      <Dialog open={categoryModalOpen} onOpenChange={setCategoryModalOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Create Custom Category</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateCategory} className="space-y-3">
            <div>
              <label htmlFor="cat-name" className="text-xs font-medium">Category Name</label>
              <Input
                id="cat-name"
                placeholder="e.g. Hostel Mess"
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="cat-kind" className="text-xs font-medium">Type</label>
                <Select
                  id="cat-kind"
                  value={catKind}
                  onChange={(e) => setCatKind(e.target.value as typeof catKind)}
                >
                  <option value="expense">Expense</option>
                  <option value="income">Income</option>
                  <option value="both">Both</option>
                </Select>
              </div>
              <div>
                <label htmlFor="cat-color" className="text-xs font-medium">Color</label>
                <Input
                  id="cat-color"
                  type="color"
                  value={catColor}
                  onChange={(e) => setCatColor(e.target.value)}
                />
              </div>
            </div>
            <Button type="submit" className="w-full">
              Create Category
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Set Budget Modal */}
      <Dialog open={budgetModalOpen} onOpenChange={setBudgetModalOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Set Monthly Budget ({monthKey})</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateBudget} className="space-y-3">
            <div>
              <label htmlFor="budget-cat" className="text-xs font-medium">Category</label>
              <Select
                id="budget-cat"
                value={budgetCatId}
                onChange={(e) => setBudgetCatId(e.target.value)}
              >
                <option value="">Overall Monthly Budget</option>
                {data.categories
                  .filter((c) => c.kind !== "income")
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </Select>
            </div>
            <div>
              <label htmlFor="budget-limit" className="text-xs font-medium">Limit ({currency})</label>
              <Input
                id="budget-limit"
                type="number"
                min="1"
                placeholder="Limit amount"
                value={budgetLimit}
                onChange={(e) => setBudgetLimit(e.target.value)}
                required
              />
            </div>
            <Button type="submit" className="w-full">
              Save Budget
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* New Savings Goal Modal */}
      <Dialog open={goalModalOpen} onOpenChange={setGoalModalOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Create Savings Goal</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateGoal} className="space-y-3">
            <div>
              <label htmlFor="goal-name" className="text-xs font-medium">Goal Name</label>
              <Input
                id="goal-name"
                placeholder="e.g. Europe Trip Fund"
                value={goalName}
                onChange={(e) => setGoalName(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="goal-target" className="text-xs font-medium">Target Amount ({currency})</label>
              <Input
                id="goal-target"
                type="number"
                min="1"
                value={goalTarget}
                onChange={(e) => setGoalTarget(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="goal-date" className="text-xs font-medium">Target Date (optional)</label>
              <Input
                id="goal-date"
                type="date"
                value={goalDate}
                onChange={(e) => setGoalDate(e.target.value)}
              />
            </div>
            <Button type="submit" className="w-full">
              Create Goal
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add Subscription Modal */}
      <Dialog open={subModalOpen} onOpenChange={setSubModalOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Track Subscription</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateSubscription} className="space-y-3">
            <div>
              <label htmlFor="sub-name" className="text-xs font-medium">Service Name</label>
              <Input
                id="sub-name"
                placeholder="e.g. Notion Plus"
                value={subName}
                onChange={(e) => setSubName(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="sub-amount" className="text-xs font-medium">Amount ({currency})</label>
              <Input
                id="sub-amount"
                type="number"
                step="0.01"
                min="1"
                value={subAmount}
                onChange={(e) => setSubAmount(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="sub-cycle" className="text-xs font-medium">Billing Cycle</label>
              <Select
                id="sub-cycle"
                value={subCycle}
                onChange={(e) => setSubCycle(e.target.value as typeof subCycle)}
              >
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
                <option value="quarterly">Quarterly</option>
                <option value="weekly">Weekly</option>
              </Select>
            </div>
            <div>
              <label htmlFor="sub-date" className="text-xs font-medium">Next Renewal Date</label>
              <Input
                id="sub-date"
                type="date"
                value={subDate}
                onChange={(e) => setSubDate(e.target.value)}
                required
              />
            </div>
            <Button type="submit" className="w-full">
              Add Subscription
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function FinancePage() {
  return (
    <Suspense fallback={<Skeleton className="h-72" />}>
      <FinanceContent />
    </Suspense>
  );
}
