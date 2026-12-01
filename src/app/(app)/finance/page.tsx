"use client";

import * as React from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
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
import { formatCurrencyMinor, getCurrentMonthKey, parseToMinorUnits } from "@/lib/utils";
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
  accounts: FinancialAccount[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  savingsGoals: SavingsGoal[];
  subscriptions: Subscription[];
  summary: {
    incomeMinor: number;
    netExpenseMinor: number;
    netSavingsMinor: number;
    savingsRatePct: number;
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
    explanation: string;
  };
}

export default function FinancePage() {
  const [monthKey, setMonthKey] = React.useState(getCurrentMonthKey());
  const [data, setData] = React.useState<FinanceApiData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [tab, setTab] = React.useState<"overview" | "transactions" | "budgets" | "subscriptions">(
    "overview"
  );
  const [search, setSearch] = React.useState("");
  const [typeFilter, setTypeFilter] = React.useState("all");

  // Modals
  const [txModalOpen, setTxModalOpen] = React.useState(false);
  const [csvModalOpen, setCsvModalOpen] = React.useState(false);
  const [accountModalOpen, setAccountModalOpen] = React.useState(false);
  const [budgetModalOpen, setBudgetModalOpen] = React.useState(false);
  const [subModalOpen, setSubModalOpen] = React.useState(false);

  // New Tx Form
  const [txType, setTxType] = React.useState<"expense" | "income" | "refund" | "transfer">("expense");
  const [txAccountId, setTxAccountId] = React.useState("");
  const [txToAccountId, setTxToAccountId] = React.useState("");
  const [txCategoryId, setTxCategoryId] = React.useState("");
  const [txAmount, setTxAmount] = React.useState("");
  const [txMerchant, setTxMerchant] = React.useState("");
  const [txDesc, setTxDesc] = React.useState("");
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

  // New Account
  const [accName, setAccName] = React.useState("");
  const [accType, setAccType] = React.useState<"bank" | "upi" | "cash" | "card" | "wallet">("bank");
  const [accBalance, setAccBalance] = React.useState("0");

  // Budget Form
  const [budgetCatId, setBudgetCatId] = React.useState("");
  const [budgetLimit, setBudgetLimit] = React.useState("");

  // Subscription Form
  const [subName, setSubName] = React.useState("");
  const [subAmount, setSubAmount] = React.useState("");
  const [subCycle, setSubCycle] = React.useState<"monthly" | "yearly" | "weekly" | "quarterly">("monthly");
  const [subDate, setSubDate] = React.useState(new Date().toISOString().slice(0, 10));

  const loadFinance = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/finance?month=${encodeURIComponent(monthKey)}`);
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

  async function handleCreateTransaction(e: React.FormEvent) {
    e.preventDefault();
    if (!data) return;
    try {
      const amountMinor = parseToMinorUnits(txAmount, data.currency);
      const res = await fetch("/api/finance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "transaction",
          account_id: txAccountId || data.accounts[0]?.id,
          to_account_id: txType === "transfer" ? txToAccountId : null,
          category_id: txCategoryId || null,
          type: txType,
          amount_minor: amountMinor,
          currency: data.currency,
          merchant: txMerchant,
          description: txDesc,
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
        toast.warning("Flagged as potential duplicate transaction. Approve in Transactions tab if intentional.");
      } else {
        toast.success("Transaction recorded!");
      }
      setTxModalOpen(false);
      setTxAmount("");
      setTxMerchant("");
      setTxDesc("");
      void loadFinance();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Invalid amount");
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
    if (json.ok) {
      setCsvPreview(json.data.preview || []);
    }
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

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!data) return;
    const res = await fetch("/api/finance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "account",
        name: accName,
        account_type: accType,
        currency: data.currency,
        balance_minor: parseToMinorUnits(accBalance || "0", data.currency),
      }),
    });
    if (res.ok) {
      toast.success("Account added");
      setAccountModalOpen(false);
      setAccName("");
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

  async function handleContributeGoal(goalId: string) {
    if (!data) return;
    const res = await fetch("/api/finance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "contribute_goal",
        goal_id: goalId,
        amount_minor: 100000, // ₹1,000 quick contribution
      }),
    });
    if (res.ok) {
      toast.success(`Added ${formatCurrencyMinor(100000, data.currency, data.locale)} to goal!`);
      void loadFinance();
    }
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

  const { currency, locale } = data;
  const catMap = new Map(data.categories.map((c) => [c.id, c]));
  const accMap = new Map(data.accounts.map((a) => [a.id, a]));

  const filteredTx = data.transactions.filter((tx) => {
    if (typeFilter !== "all" && tx.type !== typeFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        tx.merchant.toLowerCase().includes(q) ||
        tx.description.toLowerCase().includes(q) ||
        String(tx.amount_minor / 100).includes(q)
      );
    }
    return true;
  });

  const overBudgetItems = data.categoryBreakdown.filter((c) => c.isOverBudget || c.isNearLimit);
  const dailyChartData = data.dailySeries.map((d) => ({
    day: d.day,
    Expense: Math.round(d.expenseMinor / 100),
    Income: Math.round(d.incomeMinor / 100),
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">FinanceOS</h1>
          <p className="text-xs text-muted-foreground">
            Integer minor-unit ledger, multi-account tracking, budgets, CSV import &amp; explainable forecasts
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="month"
            value={monthKey}
            onChange={(e) => setMonthKey(e.target.value)}
            className="w-36"
            aria-label="Filter month"
          />
          <Button variant="outline" size="sm" onClick={() => setCsvModalOpen(true)}>
            <Upload className="h-3.5 w-3.5" />
            Import CSV
          </Button>
          <Button variant="outline" size="sm" asChild>
            <a href="/api/finance/export">
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </a>
          </Button>
          <Button size="sm" onClick={() => setTxModalOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Add Transaction
          </Button>
        </div>
      </div>

      {overBudgetItems.length > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <strong>Budget Alert:</strong>{" "}
            {overBudgetItems
              .map((c) => `${c.name} (${c.utilizationPct}% used)`)
              .join(", ")}
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">Monthly Income</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
              {formatCurrencyMinor(data.summary.incomeMinor, currency, locale)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Savings rate: {data.summary.savingsRatePct}%
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">Net Expenditure</CardTitle>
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
            <CardTitle className="text-xs text-muted-foreground">Projected Month Spend</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-indigo-600 dark:text-indigo-400">
              {formatCurrencyMinor(data.forecast.projectedMonthExpenseMinor, currency, locale)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Run-rate: {formatCurrencyMinor(data.forecast.dailyAverageExpenseMinor, currency, locale)}/day
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap gap-2 border-b border-border pb-2">
        {[
          { id: "overview", label: "Analytics & Accounts" },
          { id: "transactions", label: `Transactions (${data.transactions.length})` },
          { id: "budgets", label: "Budgets & Goals" },
          { id: "subscriptions", label: `Subscriptions (${data.subscriptions.length})` },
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
                <CardDescription>Breakdown for {monthKey}</CardDescription>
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
                        formatter={(val) =>
                          formatCurrencyMinor(Number(val), currency, locale)
                        }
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
                  <CardDescription>Manually maintained Cash, UPI, Bank &amp; Cards</CardDescription>
                </div>
                <Button size="sm" variant="outline" onClick={() => setAccountModalOpen(true)}>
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
                    <div className="font-mono font-semibold">
                      {formatCurrencyMinor(acc.balance_minor, acc.currency, locale)}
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
              <CardTitle>Transaction Ledger</CardTitle>
              <CardDescription>Search, filter, approve flagged duplicates, or delete</CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search merchant or amount..."
                  className="pl-8 w-52"
                />
              </div>
              <Select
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
                    className="flex flex-col gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium">
                          {tx.merchant || tx.description || "Transaction"}
                        </span>
                        <Badge variant="secondary">{cat?.name || tx.type}</Badge>
                        {tx.is_shared && tx.split_metadata && (
                          <Badge variant="outline">
                            Split 1/{tx.split_metadata.total_people} (Your share:{" "}
                            {formatCurrencyMinor(tx.split_metadata.my_share_minor, currency, locale)})
                          </Badge>
                        )}
                        {tx.status === "flagged_duplicate" && (
                          <Badge variant="warning">Possible Duplicate</Badge>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {tx.occurred_at.slice(0, 10)} • {acc?.name || "Account"} • {tx.payment_method.toUpperCase()}
                        {tx.description ? ` • ${tx.description}` : ""}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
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
                      {tx.status === "flagged_duplicate" && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void handleApproveDuplicate(tx.id)}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approve
                        </Button>
                      )}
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
            <CardHeader>
              <CardTitle>Savings Goals</CardTitle>
              <CardDescription>Track targets and log quick contributions</CardDescription>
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
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void handleContributeGoal(goal.id)}
                      >
                        + Contribute {formatCurrencyMinor(100000, currency, locale)}
                      </Button>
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
              <CardDescription>Automated renewal tracking and reminder alerts</CardDescription>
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
                  <div className="font-medium">{sub.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {sub.billing_cycle} • Next renewal: {sub.next_renewal_date}
                  </div>
                </div>
                <div className="font-mono font-semibold">
                  {formatCurrencyMinor(sub.amount_minor, sub.currency, locale)}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Add Transaction Modal */}
      <Dialog open={txModalOpen} onOpenChange={setTxModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record Transaction</DialogTitle>
            <DialogDescription>All amounts convert safely to integer minor units.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateTransaction} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <Select
                value={txType}
                onChange={(e) => setTxType(e.target.value as typeof txType)}
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
                <option value="refund">Refund</option>
                <option value="transfer">Transfer</option>
              </Select>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                placeholder="Amount"
                value={txAmount}
                onChange={(e) => setTxAmount(e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Select value={txAccountId} onChange={(e) => setTxAccountId(e.target.value)}>
                {data.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>

              {txType === "transfer" ? (
                <Select value={txToAccountId} onChange={(e) => setTxToAccountId(e.target.value)}>
                  <option value="">Destination account...</option>
                  {data.accounts
                    .filter((a) => a.id !== txAccountId)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </Select>
              ) : (
                <Select value={txCategoryId} onChange={(e) => setTxCategoryId(e.target.value)}>
                  <option value="">Category (optional)</option>
                  {data.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Input
                placeholder="Merchant / Counterparty"
                value={txMerchant}
                onChange={(e) => setTxMerchant(e.target.value)}
                required
              />
              <Select value={txMethod} onChange={(e) => setTxMethod(e.target.value)}>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
                <option value="bank">Bank Transfer</option>
                <option value="cash">Cash</option>
              </Select>
            </div>

            <Input
              placeholder="Notes / description (optional)"
              value={txDesc}
              onChange={(e) => setTxDesc(e.target.value)}
            />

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
                  aria-label="Number of people"
                />
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setTxModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Save Transaction</Button>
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
            <Textarea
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

      {/* Add Account Modal */}
      <Dialog open={accountModalOpen} onOpenChange={setAccountModalOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Add Ledger Account</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateAccount} className="space-y-3">
            <Input
              placeholder="Account name (e.g. ICICI Card)"
              value={accName}
              onChange={(e) => setAccName(e.target.value)}
              required
            />
            <Select value={accType} onChange={(e) => setAccType(e.target.value as typeof accType)}>
              <option value="bank">Bank Account</option>
              <option value="upi">UPI Wallet</option>
              <option value="card">Credit/Debit Card</option>
              <option value="cash">Cash</option>
              <option value="wallet">Digital Wallet</option>
            </Select>
            <Input
              type="number"
              step="0.01"
              placeholder="Opening balance"
              value={accBalance}
              onChange={(e) => setAccBalance(e.target.value)}
            />
            <Button type="submit" className="w-full">
              Create Account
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
            <Select value={budgetCatId} onChange={(e) => setBudgetCatId(e.target.value)}>
              <option value="">Overall Monthly Budget</option>
              {data.categories
                .filter((c) => c.kind !== "income")
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </Select>
            <Input
              type="number"
              min="1"
              placeholder="Limit amount"
              value={budgetLimit}
              onChange={(e) => setBudgetLimit(e.target.value)}
              required
            />
            <Button type="submit" className="w-full">
              Save Budget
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
            <Input
              placeholder="Service name (e.g. Notion Plus)"
              value={subName}
              onChange={(e) => setSubName(e.target.value)}
              required
            />
            <Input
              type="number"
              step="0.01"
              min="1"
              placeholder="Amount"
              value={subAmount}
              onChange={(e) => setSubAmount(e.target.value)}
              required
            />
            <Select value={subCycle} onChange={(e) => setSubCycle(e.target.value as typeof subCycle)}>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
              <option value="quarterly">Quarterly</option>
              <option value="weekly">Weekly</option>
            </Select>
            <Input
              type="date"
              value={subDate}
              onChange={(e) => setSubDate(e.target.value)}
              required
            />
            <Button type="submit" className="w-full">
              Add Subscription
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
