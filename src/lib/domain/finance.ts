import Papa from "papaparse";
import {
  formatDateKeyInTz,
  getCurrentMonthKey,
  parseToMinorUnits,
  parseUserDateTimeToUtcIso,
} from "@/lib/utils";
import type { Budget, Category, FinancialAccount, Transaction } from "@/types/lifeos";

export interface MonthlyFinanceSummary {
  monthKey: string;
  incomeMinor: number;
  scheduledIncomeMinor: number;
  expenseMinor: number;
  scheduledExpenseMinor: number;
  refundMinor: number;
  netExpenseMinor: number;
  netSavingsMinor: number;
  savingsRatePct: number | null;
  overallBudgetLimitMinor: number | null;
  remainingBudgetMinor: number | null;
  budgetUtilizationPct: number | null;
  prevMonthNetExpenseMinor: number;
  monthOverMonthDeltaPct: number | null;
}

export function getMonthKeyFromIso(iso: string, timezone?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  if (timezone) {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone,
        year: "numeric",
        month: "2-digit",
      }).formatToParts(d);
      const y = parts.find((p) => p.type === "year")?.value;
      const m = parts.find((p) => p.type === "month")?.value;
      if (y && m) return `${y}-${m}`;
    } catch {
      // fall through
    }
  }
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function getPreviousMonthKey(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  if (!y || !m) return monthKey;
  const prev = new Date(Date.UTC(y, m - 2, 1));
  return `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * Computes deterministic personal share using integer minor units only.
 */
export function effectiveTransactionAmountMinor(tx: Transaction): number {
  if (tx.is_shared && tx.split_metadata?.my_share_minor && tx.split_metadata.my_share_minor > 0) {
    return Math.round(tx.split_metadata.my_share_minor);
  }
  return Math.round(tx.amount_minor);
}

export function isFutureDatedTransaction(tx: Transaction, asOfDate: Date = new Date()): boolean {
  const txTime = new Date(tx.occurred_at).getTime();
  return !Number.isNaN(txTime) && txTime > asOfDate.getTime();
}

export function computeMonthlySummary(
  transactions: Transaction[],
  budgets: Budget[],
  monthKey: string,
  asOfDate: Date = new Date(),
  timezone: string = "Asia/Kolkata"
): MonthlyFinanceSummary {
  const prevKey = getPreviousMonthKey(monthKey);
  let incomeMinor = 0;
  let scheduledIncomeMinor = 0;
  let expenseMinor = 0;
  let scheduledExpenseMinor = 0;
  let refundMinor = 0;
  let prevExpenseMinor = 0;
  let prevRefundMinor = 0;

  for (const tx of transactions) {
    if (tx.status === "flagged_duplicate") continue;
    const txMonth = getMonthKeyFromIso(tx.occurred_at, timezone);
    const amt = effectiveTransactionAmountMinor(tx);
    const isFuture = isFutureDatedTransaction(tx, asOfDate) || tx.status === "pending";

    if (txMonth === monthKey) {
      if (isFuture) {
        if (tx.type === "income") scheduledIncomeMinor += amt;
        else if (tx.type === "expense") scheduledExpenseMinor += amt;
        continue;
      }
      if (tx.type === "income") incomeMinor += amt;
      else if (tx.type === "expense") expenseMinor += amt;
      else if (tx.type === "refund") refundMinor += amt;
    } else if (txMonth === prevKey && !isFuture) {
      if (tx.type === "expense") prevExpenseMinor += amt;
      else if (tx.type === "refund") prevRefundMinor += amt;
    }
  }

  const netExpenseMinor = Math.max(0, expenseMinor - refundMinor);
  const prevMonthNetExpenseMinor = Math.max(0, prevExpenseMinor - prevRefundMinor);
  const netSavingsMinor = incomeMinor - netExpenseMinor;
  const savingsRatePct =
    incomeMinor > 0 ? Math.round(((incomeMinor - netExpenseMinor) * 1000) / incomeMinor) / 10 : null;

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
    scheduledIncomeMinor,
    expenseMinor,
    scheduledExpenseMinor,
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

export function filterTransactions(
  transactions: Transaction[],
  filters: {
    monthKey?: string | null;
    startDate?: string | null;
    endDate?: string | null;
    type?: string;
    categoryId?: string;
    accountId?: string;
    search?: string;
  },
  timezone: string = "Asia/Kolkata"
): Transaction[] {
  return transactions.filter((tx) => {
    const txDateKey = formatDateKeyInTz(tx.occurred_at, timezone);
    if (filters.monthKey && getMonthKeyFromIso(tx.occurred_at, timezone) !== filters.monthKey) {
      return false;
    }
    if (filters.startDate && txDateKey < filters.startDate) {
      return false;
    }
    if (filters.endDate && txDateKey > filters.endDate) {
      return false;
    }
    if (filters.type && filters.type !== "all" && tx.type !== filters.type) {
      return false;
    }
    if (filters.categoryId && filters.categoryId !== "all" && tx.category_id !== filters.categoryId) {
      return false;
    }
    if (filters.accountId && filters.accountId !== "all" && tx.account_id !== filters.accountId) {
      return false;
    }
    if (filters.search && filters.search.trim()) {
      const q = filters.search.toLowerCase();
      return (
        tx.merchant.toLowerCase().includes(q) ||
        tx.description.toLowerCase().includes(q) ||
        tx.payment_method.toLowerCase().includes(q) ||
        String(tx.amount_minor / 100).includes(q)
      );
    }
    return true;
  });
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
  monthKey: string,
  asOfDate: Date = new Date(),
  timezone: string = "Asia/Kolkata"
): CategorySpendItem[] {
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const spentMap = new Map<string, number>();

  for (const tx of transactions) {
    if (tx.status === "flagged_duplicate" || isFutureDatedTransaction(tx, asOfDate) || tx.status === "pending") {
      continue;
    }
    if (getMonthKeyFromIso(tx.occurred_at, timezone) !== monthKey) continue;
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

export function computeDailySpendingSeries(
  transactions: Transaction[],
  monthKey: string,
  asOfDate: Date = new Date(),
  timezone: string = "Asia/Kolkata"
) {
  const [y, m] = monthKey.split("-").map(Number);
  const daysInMonth = y && m ? new Date(Date.UTC(y, m, 0)).getUTCDate() : 30;
  const daily = Array.from({ length: daysInMonth }, (_, i) => ({
    day: String(i + 1).padStart(2, "0"),
    expenseMinor: 0,
    incomeMinor: 0,
  }));

  for (const tx of transactions) {
    if (tx.status === "flagged_duplicate" || isFutureDatedTransaction(tx, asOfDate) || tx.status === "pending") {
      continue;
    }
    if (getMonthKeyFromIso(tx.occurred_at, timezone) !== monthKey) continue;
    const dateKey = formatDateKeyInTz(tx.occurred_at, timezone);
    const idx = Number(dateKey.split("-")[2]) - 1;
    if (idx < 0 || idx >= daily.length) continue;
    const amt = effectiveTransactionAmountMinor(tx);
    if (tx.type === "expense") daily[idx].expenseMinor += amt;
    if (tx.type === "income") daily[idx].incomeMinor += amt;
  }

  return daily;
}

export function computeMerchantBreakdown(
  transactions: Transaction[],
  monthKey: string,
  asOfDate: Date = new Date(),
  timezone: string = "Asia/Kolkata"
) {
  const map = new Map<string, { merchant: string; count: number; totalMinor: number }>();
  for (const tx of transactions) {
    if (
      tx.status === "flagged_duplicate" ||
      tx.type !== "expense" ||
      isFutureDatedTransaction(tx, asOfDate) ||
      tx.status === "pending"
    ) {
      continue;
    }
    if (getMonthKeyFromIso(tx.occurred_at, timezone) !== monthKey) continue;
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
  confidence: "low" | "moderate" | "high";
  explanation: string;
}

/**
 * Computes explainable monthly spend projection using exact minor-unit scaling
 * and blending prior-month baseline during the first 5 days of a month to avoid day-1 spikes.
 */
export function computeSpendingForecast(
  transactions: Transaction[],
  monthKey: string,
  referenceDate: Date = new Date(),
  timezone: string = "Asia/Kolkata"
): SpendingForecast {
  const [y, m] = monthKey.split("-").map(Number);
  const daysInMonth = y && m ? new Date(Date.UTC(y, m, 0)).getUTCDate() : 30;
  const currentMonthKey = getCurrentMonthKey(referenceDate, timezone);
  const isCurrentMonth = monthKey === currentMonthKey;
  const refDayInTz = Number(formatDateKeyInTz(referenceDate, timezone).split("-")[2]) || 1;
  const daysElapsed = isCurrentMonth ? Math.max(1, refDayInTz) : daysInMonth;

  let spentSoFar = 0;
  const prevKey = getPreviousMonthKey(monthKey);
  let prevMonthSpend = 0;

  for (const tx of transactions) {
    if (
      tx.status === "flagged_duplicate" ||
      tx.type !== "expense" ||
      isFutureDatedTransaction(tx, referenceDate) ||
      tx.status === "pending"
    ) {
      continue;
    }
    const txMonth = getMonthKeyFromIso(tx.occurred_at, timezone);
    if (txMonth === monthKey) {
      spentSoFar += effectiveTransactionAmountMinor(tx);
    } else if (txMonth === prevKey) {
      prevMonthSpend += effectiveTransactionAmountMinor(tx);
    }
  }

  // Exact single-division projection avoids cumulative rounding drift
  const runRateProjection = Math.round((spentSoFar * daysInMonth) / daysElapsed);

  let projectedMonthExpenseMinor = runRateProjection;
  let confidence: SpendingForecast["confidence"] = "high";
  let explanation = `Calculated from ${daysElapsed} elapsed day(s) of ${daysInMonth} (${spentSoFar} minor units spent).`;

  if (isCurrentMonth && daysElapsed < 5) {
    confidence = "low";
    if (prevMonthSpend > 0) {
      // Blend early-month run rate (30%) with prior month baseline (70%)
      projectedMonthExpenseMinor = Math.round(runRateProjection * 0.3 + prevMonthSpend * 0.7);
      explanation = `Early-month estimate (day ${daysElapsed}/${daysInMonth}, low confidence): blended 30% current run-rate with 70% prior-month spend.`;
    } else {
      explanation = `Early-month run-rate estimate (day ${daysElapsed}/${daysInMonth}, low confidence due to limited data).`;
    }
  } else if (isCurrentMonth && daysElapsed < 15) {
    confidence = "moderate";
  }

  const dailyAverageExpenseMinor = Math.round(spentSoFar / daysElapsed);

  return {
    projectedMonthExpenseMinor,
    dailyAverageExpenseMinor,
    daysElapsed,
    daysInMonth,
    confidence,
    explanation,
  };
}

export function computeYearlyReport(
  transactions: Transaction[],
  year: string,
  asOfDate: Date = new Date(),
  timezone: string = "Asia/Kolkata"
) {
  const months = Array.from({ length: 12 }, (_, idx) => {
    const mk = `${year}-${String(idx + 1).padStart(2, "0")}`;
    const summary = computeMonthlySummary(transactions, [], mk, asOfDate, timezone);
    return {
      monthKey: mk,
      label: new Date(Date.UTC(Number(year), idx, 1)).toLocaleString("en-US", {
        month: "short",
        timeZone: "UTC",
      }),
      incomeMinor: summary.incomeMinor,
      netExpenseMinor: summary.netExpenseMinor,
      netSavingsMinor: summary.netSavingsMinor,
    };
  });

  const totalIncomeMinor = months.reduce((a, b) => a + b.incomeMinor, 0);
  const totalExpenseMinor = months.reduce((a, b) => a + b.netExpenseMinor, 0);
  return {
    year,
    months,
    totalIncomeMinor,
    totalExpenseMinor,
    netSavingsMinor: totalIncomeMinor - totalExpenseMinor,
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
  defaultCurrency: string = "INR",
  timezone: string = "Asia/Kolkata"
): ParsedCsvTransaction[] {
  const parsed = Papa.parse<Record<string, string>>(csvText.trim(), {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim().toLowerCase(),
  });

  if (parsed.errors.length > 0 && parsed.data.length === 0) {
    throw new Error(`Malformed CSV: ${parsed.errors[0]?.message || "Invalid CSV syntax"}`);
  }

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
          typeRaw === "income" || typeRaw === "credit" || (signed > 0 && typeRaw.includes("cr"))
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

    const isoDate = dateRaw ? parseUserDateTimeToUtcIso(dateRaw, timezone) : new Date().toISOString();
    const dateKey = formatDateKeyInTz(isoDate, timezone);
    const merchantClean = narration.split(/[\/|-]/)[0].trim().slice(0, 80) || "Imported Entry";
    const externalHash = `${dateKey}:${amountMinor}:${merchantClean.toLowerCase()}`;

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
  accounts: FinancialAccount[],
  timezone: string = "Asia/Kolkata"
): string {
  const catMap = new Map(categories.map((c) => [c.id, c.name]));
  const accMap = new Map(accounts.map((a) => [a.id, a.name]));

  const rows = transactions.map((t) => ({
    Date: formatDateKeyInTz(t.occurred_at, timezone),
    Type: t.type,
    Merchant: t.merchant,
    Description: t.description,
    Category: t.category_id ? catMap.get(t.category_id) ?? "Uncategorized" : "Uncategorized",
    Account: accMap.get(t.account_id) ?? "Account",
    TotalAmountMajor: (t.amount_minor / 100).toFixed(2),
    MyShareMajor: (effectiveTransactionAmountMinor(t) / 100).toFixed(2),
    AmountMinor: t.amount_minor,
    Currency: t.currency,
    PaymentMethod: t.payment_method,
    Status: t.status,
  }));

  return Papa.unparse(rows);
}
