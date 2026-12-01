import Papa from "papaparse";
import { parseToMinorUnits } from "@/lib/utils";
import type { Budget, Category, FinancialAccount, Transaction } from "@/types/lifeos";

export interface MonthlyFinanceSummary {
  monthKey: string;
  incomeMinor: number;
  expenseMinor: number;
  refundMinor: number;
  netExpenseMinor: number;
  netSavingsMinor: number;
  savingsRatePct: number;
  overallBudgetLimitMinor: number | null;
  remainingBudgetMinor: number | null;
  budgetUtilizationPct: number | null;
  prevMonthNetExpenseMinor: number;
  monthOverMonthDeltaPct: number | null;
}

export function getMonthKeyFromIso(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function getPreviousMonthKey(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  if (!y || !m) return monthKey;
  const prev = new Date(Date.UTC(y, m - 2, 1));
  return `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * Computes deterministic monthly totals using integer minor units only.
 * Shared expenses use `split_metadata.my_share_minor` when present.
 */
export function effectiveTransactionAmountMinor(tx: Transaction): number {
  if (tx.is_shared && tx.split_metadata?.my_share_minor && tx.split_metadata.my_share_minor > 0) {
    return Math.round(tx.split_metadata.my_share_minor);
  }
  return Math.round(tx.amount_minor);
}

export function computeMonthlySummary(
  transactions: Transaction[],
  budgets: Budget[],
  monthKey: string
): MonthlyFinanceSummary {
  const prevKey = getPreviousMonthKey(monthKey);
  let incomeMinor = 0;
  let expenseMinor = 0;
  let refundMinor = 0;
  let prevExpenseMinor = 0;
  let prevRefundMinor = 0;

  for (const tx of transactions) {
    if (tx.status === "flagged_duplicate") continue;
    const txMonth = getMonthKeyFromIso(tx.occurred_at);
    const amt = effectiveTransactionAmountMinor(tx);

    if (txMonth === monthKey) {
      if (tx.type === "income") incomeMinor += amt;
      else if (tx.type === "expense") expenseMinor += amt;
      else if (tx.type === "refund") refundMinor += amt;
    } else if (txMonth === prevKey) {
      if (tx.type === "expense") prevExpenseMinor += amt;
      else if (tx.type === "refund") prevRefundMinor += amt;
    }
  }

  const netExpenseMinor = Math.max(0, expenseMinor - refundMinor);
  const prevMonthNetExpenseMinor = Math.max(0, prevExpenseMinor - prevRefundMinor);
  const netSavingsMinor = incomeMinor - netExpenseMinor;
  const savingsRatePct =
    incomeMinor > 0 ? Math.round(((incomeMinor - netExpenseMinor) * 1000) / incomeMinor) / 10 : 0;

  const overallBudget = budgets.find((b) => b.month_key === monthKey && b.category_id === null);
  const categoryBudgetSum = budgets
    .filter((b) => b.month_key === monthKey && b.category_id !== null)
    .reduce((acc, b) => acc + b.limit_minor, 0);

  const overallBudgetLimitMinor = overallBudget
    ? overallBudget.limit_minor
    : categoryBudgetSum > 0
      ? categoryBudgetSum
      : null;

  const remainingBudgetMinor =
    overallBudgetLimitMinor !== null ? overallBudgetLimitMinor - netExpenseMinor : null;
  const budgetUtilizationPct =
    overallBudgetLimitMinor && overallBudgetLimitMinor > 0
      ? Math.round((netExpenseMinor * 1000) / overallBudgetLimitMinor) / 10
      : null;

  const monthOverMonthDeltaPct =
    prevMonthNetExpenseMinor > 0
      ? Math.round(((netExpenseMinor - prevMonthNetExpenseMinor) * 1000) / prevMonthNetExpenseMinor) /
        10
      : null;

  return {
    monthKey,
    incomeMinor,
    expenseMinor,
    refundMinor,
    netExpenseMinor,
    netSavingsMinor,
    savingsRatePct,
    overallBudgetLimitMinor,
    remainingBudgetMinor,
    budgetUtilizationPct,
    prevMonthNetExpenseMinor,
    monthOverMonthDeltaPct,
  };
}

export interface CategorySpendItem {
  categoryId: string | null;
  name: string;
  color: string;
  spentMinor: number;
  budgetLimitMinor: number | null;
  utilizationPct: number | null;
  alertThresholdPct: number;
  isOverBudget: boolean;
  isNearLimit: boolean;
}

export function computeCategoryBreakdown(
  transactions: Transaction[],
  categories: Category[],
  budgets: Budget[],
  monthKey: string
): CategorySpendItem[] {
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const spentMap = new Map<string, number>();

  for (const tx of transactions) {
    if (tx.status === "flagged_duplicate") continue;
    if (getMonthKeyFromIso(tx.occurred_at) !== monthKey) continue;
    if (tx.type !== "expense") continue;
    const key = tx.category_id ?? "uncategorized";
    spentMap.set(key, (spentMap.get(key) ?? 0) + effectiveTransactionAmountMinor(tx));
  }

  const budgetMap = new Map<string, Budget>();
  for (const b of budgets) {
    if (b.month_key === monthKey && b.category_id) {
      budgetMap.set(b.category_id, b);
    }
  }

  const allKeys = new Set<string>([...spentMap.keys(), ...budgetMap.keys()]);
  const result: CategorySpendItem[] = [];

  for (const key of allKeys) {
    const cat = key === "uncategorized" ? null : catMap.get(key);
    const spentMinor = spentMap.get(key) ?? 0;
    const budget = budgetMap.get(key);
    const limit = budget?.limit_minor ?? null;
    const threshold = budget?.alert_threshold_pct ?? 80;
    const utilizationPct =
      limit && limit > 0 ? Math.round((spentMinor * 1000) / limit) / 10 : null;

    result.push({
      categoryId: key === "uncategorized" ? null : key,
      name: cat?.name ?? "Uncategorized",
      color: cat?.color ?? "#64748b",
      spentMinor,
      budgetLimitMinor: limit,
      utilizationPct,
      alertThresholdPct: threshold,
      isOverBudget: limit !== null && spentMinor > limit,
      isNearLimit: utilizationPct !== null && utilizationPct >= threshold && spentMinor <= (limit ?? 0),
    });
  }

  return result.sort((a, b) => b.spentMinor - a.spentMinor);
}

export function computeDailySpendingSeries(transactions: Transaction[], monthKey: string) {
  const [y, m] = monthKey.split("-").map(Number);
  const daysInMonth = y && m ? new Date(Date.UTC(y, m, 0)).getUTCDate() : 30;
  const daily = Array.from({ length: daysInMonth }, (_, i) => ({
    day: String(i + 1).padStart(2, "0"),
    expenseMinor: 0,
    incomeMinor: 0,
  }));

  for (const tx of transactions) {
    if (tx.status === "flagged_duplicate") continue;
    if (getMonthKeyFromIso(tx.occurred_at) !== monthKey) continue;
    const d = new Date(tx.occurred_at);
    const idx = d.getUTCDate() - 1;
    if (idx < 0 || idx >= daily.length) continue;
    const amt = effectiveTransactionAmountMinor(tx);
    if (tx.type === "expense") daily[idx].expenseMinor += amt;
    if (tx.type === "income") daily[idx].incomeMinor += amt;
  }

  return daily;
}

export function computeMerchantBreakdown(transactions: Transaction[], monthKey: string) {
  const map = new Map<string, { merchant: string; count: number; totalMinor: number }>();
  for (const tx of transactions) {
    if (tx.status === "flagged_duplicate" || tx.type !== "expense") continue;
    if (getMonthKeyFromIso(tx.occurred_at) !== monthKey) continue;
    const name = (tx.merchant || "Unknown Merchant").trim();
    const prev = map.get(name.toLowerCase()) ?? { merchant: name, count: 0, totalMinor: 0 };
    prev.count += 1;
    prev.totalMinor += effectiveTransactionAmountMinor(tx);
    map.set(name.toLowerCase(), prev);
  }
  return Array.from(map.values()).sort((a, b) => b.totalMinor - a.totalMinor).slice(0, 10);
}

export interface SpendingForecast {
  projectedMonthExpenseMinor: number;
  dailyAverageExpenseMinor: number;
  daysElapsed: number;
  daysInMonth: number;
  explanation: string;
}

export function computeSpendingForecast(
  transactions: Transaction[],
  monthKey: string,
  referenceDate: Date = new Date()
): SpendingForecast {
  const [y, m] = monthKey.split("-").map(Number);
  const daysInMonth = y && m ? new Date(Date.UTC(y, m, 0)).getUTCDate() : 30;
  const currentMonthKey = `${referenceDate.getFullYear()}-${String(referenceDate.getMonth() + 1).padStart(2, "0")}`;
  const daysElapsed =
    monthKey === currentMonthKey ? Math.max(1, referenceDate.getDate()) : daysInMonth;

  let spentSoFar = 0;
  for (const tx of transactions) {
    if (tx.status === "flagged_duplicate" || tx.type !== "expense") continue;
    if (getMonthKeyFromIso(tx.occurred_at) !== monthKey) continue;
    spentSoFar += effectiveTransactionAmountMinor(tx);
  }

  const dailyAverageExpenseMinor = Math.round(spentSoFar / daysElapsed);
  const projectedMonthExpenseMinor = dailyAverageExpenseMinor * daysInMonth;

  return {
    projectedMonthExpenseMinor,
    dailyAverageExpenseMinor,
    daysElapsed,
    daysInMonth,
    explanation: `Calculated from ${daysElapsed} elapsed day(s) out of ${daysInMonth} using integer daily run-rate (${dailyAverageExpenseMinor} minor units/day).`,
  };
}

export function detectDuplicateTransaction(
  candidate: {
    amount_minor: number;
    merchant: string;
    occurred_at: string;
    type: string;
    external_hash?: string | null;
  },
  existing: Transaction[]
): Transaction | null {
  const candidateTime = new Date(candidate.occurred_at).getTime();
  const candidateMerchant = candidate.merchant.trim().toLowerCase();

  for (const tx of existing) {
    if (candidate.external_hash && tx.external_hash && candidate.external_hash === tx.external_hash) {
      return tx;
    }
    if (tx.amount_minor !== candidate.amount_minor || tx.type !== candidate.type) continue;
    const txTime = new Date(tx.occurred_at).getTime();
    const hoursDiff = Math.abs(candidateTime - txTime) / (1000 * 60 * 60);
    if (hoursDiff <= 48) {
      const existingMerchant = tx.merchant.trim().toLowerCase();
      if (
        !candidateMerchant ||
        !existingMerchant ||
        existingMerchant.includes(candidateMerchant) ||
        candidateMerchant.includes(existingMerchant)
      ) {
        return tx;
      }
    }
  }
  return null;
}

export interface ParsedCsvTransaction {
  occurred_at: string;
  merchant: string;
  description: string;
  amount_minor: number;
  type: "expense" | "income";
  payment_method: string;
  external_hash: string;
}

export function parseCsvTransactions(
  csvText: string,
  defaultCurrency: string = "INR"
): ParsedCsvTransaction[] {
  const parsed = Papa.parse<Record<string, string>>(csvText.trim(), {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim().toLowerCase(),
  });

  const rows: ParsedCsvTransaction[] = [];

  for (const row of parsed.data) {
    const dateRaw =
      row["date"] || row["transaction date"] || row["txn date"] || row["occurred_at"] || "";
    const narration =
      row["merchant"] ||
      row["narration"] ||
      row["description"] ||
      row["particulars"] ||
      row["remarks"] ||
      "Imported Transaction";

    const debitRaw = row["debit"] || row["withdrawal"] || row["withdrawal amt."] || "";
    const creditRaw = row["credit"] || row["deposit"] || row["deposit amt."] || "";
    const amountRaw = row["amount"] || "";
    const typeRaw = (row["type"] || "").toLowerCase();

    let amountMinor = 0;
    let txType: "expense" | "income" = "expense";

    try {
      if (debitRaw && parseToMinorUnits(debitRaw, defaultCurrency) > 0) {
        amountMinor = Math.abs(parseToMinorUnits(debitRaw, defaultCurrency));
        txType = "expense";
      } else if (creditRaw && parseToMinorUnits(creditRaw, defaultCurrency) > 0) {
        amountMinor = Math.abs(parseToMinorUnits(creditRaw, defaultCurrency));
        txType = "income";
      } else if (amountRaw) {
        const signed = parseToMinorUnits(amountRaw, defaultCurrency);
        amountMinor = Math.abs(signed);
        txType =
          typeRaw === "income" || typeRaw === "credit" || signed > 0 && typeRaw.includes("cr")
            ? "income"
            : signed < 0
              ? "expense"
              : typeRaw === "income"
                ? "income"
                : "expense";
      }
    } catch {
      continue;
    }

    if (amountMinor <= 0) continue;

    const parsedDate = dateRaw ? new Date(dateRaw) : new Date();
    const isoDate = Number.isNaN(parsedDate.getTime())
      ? new Date().toISOString()
      : parsedDate.toISOString();

    const merchantClean = narration.split(/[\/|-]/)[0].trim().slice(0, 80) || "Imported Entry";
    const externalHash = `${isoDate.slice(0, 10)}:${amountMinor}:${merchantClean.toLowerCase()}`;

    rows.push({
      occurred_at: isoDate,
      merchant: merchantClean,
      description: narration.trim().slice(0, 240),
      amount_minor: amountMinor,
      type: txType,
      payment_method: narration.toLowerCase().includes("upi") ? "upi" : "bank",
      external_hash: externalHash,
    });
  }

  return rows;
}

export function exportTransactionsToCsv(
  transactions: Transaction[],
  categories: Category[],
  accounts: FinancialAccount[]
): string {
  const catMap = new Map(categories.map((c) => [c.id, c.name]));
  const accMap = new Map(accounts.map((a) => [a.id, a.name]));

  const rows = transactions.map((t) => ({
    Date: t.occurred_at.slice(0, 10),
    Type: t.type,
    Merchant: t.merchant,
    Description: t.description,
    Category: t.category_id ? catMap.get(t.category_id) ?? "Uncategorized" : "Uncategorized",
    Account: accMap.get(t.account_id) ?? "Account",
    AmountMajor: (t.amount_minor / 100).toFixed(2),
    AmountMinor: t.amount_minor,
    Currency: t.currency,
    PaymentMethod: t.payment_method,
    Status: t.status,
  }));

  return Papa.unparse(rows);
}
