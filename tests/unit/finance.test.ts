import { describe, expect, it } from "vitest";
import {
  computeCategoryBreakdown,
  computeMonthlySummary,
  computeSpendingForecast,
  computeYearlyReport,
  detectDuplicateTransaction,
  parseCsvTransactions,
} from "@/lib/domain/finance";
import { formatCurrencyMinor, parseToMinorUnits } from "@/lib/utils";
import type { Budget, Category, Transaction } from "@/types/lifeos";

describe("FinanceOS integer minor-unit calculations & future-date separation", () => {
  it("parses and formats INR accurately without floating point drift", () => {
    expect(parseToMinorUnits("19.99", "INR")).toBe(1999);
    expect(parseToMinorUnits("1,25,000.50", "INR")).toBe(12500050);
    expect(formatCurrencyMinor(12500050, "INR", "en-IN")).toContain("1,25,000.50");
  });

  it("separates received income from future-dated scheduled income", () => {
    const refDate = new Date("2026-12-01T12:00:00Z");
    const txs: Transaction[] = [
      {
        id: "t1",
        user_id: "u1",
        account_id: "a1",
        type: "income",
        amount_minor: 5000000, // Dec 1 received
        currency: "INR",
        merchant: "Salary",
        description: "",
        occurred_at: "2026-12-01T09:00:00Z",
        payment_method: "bank",
        status: "cleared",
        source: "manual",
        is_shared: false,
        tags: [],
        created_at: "2026-12-01T09:00:00Z",
      },
      {
        id: "t-future",
        user_id: "u1",
        account_id: "a1",
        type: "income",
        amount_minor: 1500000, // Dec 2 future-dated!
        currency: "INR",
        merchant: "Future Stipend",
        description: "",
        occurred_at: "2026-12-02T09:00:00Z",
        payment_method: "bank",
        status: "cleared",
        source: "manual",
        is_shared: false,
        tags: [],
        created_at: "2026-12-01T09:00:00Z",
      },
      {
        id: "t2",
        user_id: "u1",
        account_id: "a1",
        category_id: "c1",
        type: "expense",
        amount_minor: 100000,
        currency: "INR",
        merchant: "Dinner",
        description: "",
        occurred_at: "2026-12-01T10:00:00Z",
        payment_method: "upi",
        status: "cleared",
        source: "manual",
        is_shared: true,
        split_metadata: { total_people: 2, my_share_minor: 50000 },
        tags: [],
        created_at: "2026-12-01T10:00:00Z",
      },
    ];

    const budgets: Budget[] = [
      { id: "b1", user_id: "u1", category_id: null, month_key: "2026-12", limit_minor: 200000, alert_threshold_pct: 80 },
    ];

    const summary = computeMonthlySummary(txs, budgets, "2026-12", refDate);
    expect(summary.incomeMinor).toBe(5000000);
    expect(summary.scheduledIncomeMinor).toBe(1500000);
    expect(summary.netExpenseMinor).toBe(50000);
    expect(summary.remainingBudgetMinor).toBe(150000);
  });

  it("detects duplicate transactions and parses bank CSVs cleanly", () => {
    const existing: Transaction[] = [
      {
        id: "t1",
        user_id: "u1",
        account_id: "a1",
        type: "expense",
        amount_minor: 45000,
        currency: "INR",
        merchant: "Swiggy",
        description: "",
        occurred_at: "2026-12-01T12:00:00Z",
        payment_method: "upi",
        status: "cleared",
        source: "manual",
        is_shared: false,
        tags: [],
        created_at: "2026-12-01T12:00:00Z",
      },
    ];

    const dup = detectDuplicateTransaction(
      {
        amount_minor: 45000,
        merchant: "Swiggy Order",
        occurred_at: "2026-12-01T18:00:00Z",
        type: "expense",
      },
      existing
    );
    expect(dup?.id).toBe("t1");

    const parsed = parseCsvTransactions(
      "Date,Narration,Debit,Credit\n2026-12-02,UPI/Zomato,325.50,\n2026-12-03,Stipend,,25000.00",
      "INR"
    );
    expect(parsed).toHaveLength(2);
    expect(parsed[0].amount_minor).toBe(32550);
    expect(parsed[0].type).toBe("expense");
    expect(parsed[1].amount_minor).toBe(2500000);
    expect(parsed[1].type).toBe("income");
  });

  it("computes category breakdown, yearly report and blended early-month forecast without rounding drift", () => {
    const categories: Category[] = [
      { id: "c1", user_id: "u1", name: "Food", kind: "expense", color: "#f97316", icon: "utensils", is_system: true },
    ];
    const txs: Transaction[] = [
      {
        id: "t-prev",
        user_id: "u1",
        account_id: "a1",
        category_id: "c1",
        type: "expense",
        amount_minor: 500000, // ₹5,000 in Nov
        currency: "INR",
        merchant: "Mess",
        description: "",
        occurred_at: "2026-11-15T10:00:00Z",
        payment_method: "upi",
        status: "cleared",
        source: "manual",
        is_shared: false,
        tags: [],
        created_at: "2026-11-15T10:00:00Z",
      },
      {
        id: "t1",
        user_id: "u1",
        account_id: "a1",
        category_id: "c1",
        type: "expense",
        amount_minor: 90000, // ₹900 in Dec (day 3)
        currency: "INR",
        merchant: "Cafe",
        description: "",
        occurred_at: "2026-12-03T10:00:00Z",
        payment_method: "upi",
        status: "cleared",
        source: "manual",
        is_shared: false,
        tags: [],
        created_at: "2026-12-03T10:00:00Z",
      },
    ];
    const budgets: Budget[] = [
      { id: "b1", user_id: "u1", category_id: "c1", month_key: "2026-12", limit_minor: 100000, alert_threshold_pct: 80 },
    ];
    const breakdown = computeCategoryBreakdown(
      txs,
      categories,
      budgets,
      "2026-12",
      new Date("2026-12-03T12:00:00Z")
    );
    expect(breakdown[0].isNearLimit).toBe(true);
    expect(breakdown[0].utilizationPct).toBe(90);

    const forecast = computeSpendingForecast(txs, "2026-12", new Date("2026-12-03T12:00:00Z"));
    expect(forecast.confidence).toBe("low");
    // Blended: 30% of 930000 (279000) + 70% of 500000 (350000) = 629000
    expect(forecast.projectedMonthExpenseMinor).toBe(629000);

    const yearly = computeYearlyReport(txs, "2026", new Date("2026-12-03T12:00:00Z"));
    expect(yearly.totalExpenseMinor).toBe(590000);
  });
});
