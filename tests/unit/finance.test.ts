import { describe, expect, it } from "vitest";
import {
  computeCategoryBreakdown,
  computeMonthlySummary,
  computeSpendingForecast,
  detectDuplicateTransaction,
  parseCsvTransactions,
} from "@/lib/domain/finance";
import { formatCurrencyMinor, parseToMinorUnits } from "@/lib/utils";
import type { Budget, Category, Transaction } from "@/types/lifeos";

describe("FinanceOS integer minor-unit calculations", () => {
  it("parses and formats INR accurately without floating point drift", () => {
    expect(parseToMinorUnits("19.99", "INR")).toBe(1999);
    expect(parseToMinorUnits("1,25,000.50", "INR")).toBe(12500050);
    expect(formatCurrencyMinor(12500050, "INR", "en-IN")).toContain("1,25,000.50");
  });

  it("computes monthly income, net expense, shared splits, refunds and remaining budget", () => {
    const txs: Transaction[] = [
      {
        id: "t1",
        user_id: "u1",
        account_id: "a1",
        type: "income",
        amount_minor: 5000000, // ₹50,000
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
        id: "t2",
        user_id: "u1",
        account_id: "a1",
        category_id: "c1",
        type: "expense",
        amount_minor: 100000, // ₹1,000 shared 2 ways => ₹500
        currency: "INR",
        merchant: "Dinner",
        description: "",
        occurred_at: "2026-12-05T19:00:00Z",
        payment_method: "upi",
        status: "cleared",
        source: "manual",
        is_shared: true,
        split_metadata: { total_people: 2, my_share_minor: 50000 },
        tags: [],
        created_at: "2026-12-05T19:00:00Z",
      },
      {
        id: "t3",
        user_id: "u1",
        account_id: "a1",
        category_id: "c1",
        type: "refund",
        amount_minor: 10000, // ₹100 refund
        currency: "INR",
        merchant: "Dinner Refund",
        description: "",
        occurred_at: "2026-12-06T12:00:00Z",
        payment_method: "upi",
        status: "cleared",
        source: "manual",
        is_shared: false,
        tags: [],
        created_at: "2026-12-06T12:00:00Z",
      },
      {
        id: "t4",
        user_id: "u1",
        account_id: "a1",
        type: "expense",
        amount_minor: 200000,
        currency: "INR",
        merchant: "Flagged Dup",
        description: "",
        occurred_at: "2026-12-06T12:00:00Z",
        payment_method: "upi",
        status: "flagged_duplicate",
        source: "manual",
        is_shared: false,
        tags: [],
        created_at: "2026-12-06T12:00:00Z",
      },
    ];

    const budgets: Budget[] = [
      { id: "b1", user_id: "u1", category_id: null, month_key: "2026-12", limit_minor: 200000, alert_threshold_pct: 80 },
    ];

    const summary = computeMonthlySummary(txs, budgets, "2026-12");
    expect(summary.incomeMinor).toBe(5000000);
    expect(summary.expenseMinor).toBe(50000);
    expect(summary.refundMinor).toBe(10000);
    expect(summary.netExpenseMinor).toBe(40000);
    expect(summary.remainingBudgetMinor).toBe(160000);
    expect(summary.budgetUtilizationPct).toBe(20);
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

  it("computes category breakdown and explainable forecast", () => {
    const categories: Category[] = [
      { id: "c1", user_id: "u1", name: "Food", kind: "expense", color: "#f97316", icon: "utensils", is_system: true },
    ];
    const txs: Transaction[] = [
      {
        id: "t1",
        user_id: "u1",
        account_id: "a1",
        category_id: "c1",
        type: "expense",
        amount_minor: 90000,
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
    const breakdown = computeCategoryBreakdown(txs, categories, budgets, "2026-12");
    expect(breakdown[0].isNearLimit).toBe(true);
    expect(breakdown[0].utilizationPct).toBe(90);

    const forecast = computeSpendingForecast(txs, "2026-12", new Date("2026-12-03T12:00:00Z"));
    expect(forecast.dailyAverageExpenseMinor).toBe(30000);
    expect(forecast.projectedMonthExpenseMinor).toBe(930000);
  });
});
