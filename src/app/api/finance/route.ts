import { z } from "zod";
import { ApiError, handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { getProfile, listTable, recordAuditLog } from "@/lib/data/repository";
import {
  computeCategoryBreakdown,
  computeDailySpendingSeries,
  computeMerchantBreakdown,
  computeMonthlySummary,
  computeSpendingForecast,
  computeYearlyReport,
  detectDuplicateTransaction,
  filterTransactions,
  isFutureDatedTransaction,
} from "@/lib/domain/finance";
import { getCurrentMonthKey, parseUserDateTimeToUtcIso } from "@/lib/utils";
import type {
  Budget,
  Category,
  FinancialAccount,
  SavingsGoal,
  Subscription,
  Transaction,
} from "@/types/lifeos";

const CreateTransactionSchema = z.object({
  kind: z.literal("transaction"),
  account_id: z.string().min(1),
  to_account_id: z.string().optional().nullable(),
  category_id: z.string().optional().nullable(),
  parent_transaction_id: z.string().optional().nullable(),
  type: z.enum(["expense", "income", "refund", "transfer"]),
  amount_minor: z.number().int().positive(),
  currency: z.string().length(3).default("INR"),
  merchant: z.string().max(120).default(""),
  description: z.string().max(300).default(""),
  occurred_at: z.string().optional(),
  payment_method: z.string().max(40).default("upi"),
  is_shared: z.boolean().default(false),
  total_people: z.number().int().min(2).max(50).optional(),
  my_share_minor: z.number().int().positive().optional(),
  tags: z.array(z.string()).default([]),
  force_create: z.boolean().optional(),
});

const CreateAccountSchema = z.object({
  kind: z.literal("account"),
  name: z.string().min(1).max(80),
  account_type: z.enum(["cash", "upi", "bank", "card", "wallet"]),
  institution: z.string().max(80).default(""),
  currency: z.string().length(3).default("INR"),
  balance_minor: z.number().int().default(0),
});

const UpdateAccountSchema = z.object({
  kind: z.literal("update_account"),
  id: z.string().min(1),
  name: z.string().min(1).max(80).optional(),
  account_type: z.enum(["cash", "upi", "bank", "card", "wallet"]).optional(),
  institution: z.string().max(80).optional(),
  balance_minor: z.number().int().optional(),
});

const CreateCategorySchema = z.object({
  kind: z.literal("category"),
  name: z.string().min(1).max(60),
  category_kind: z.enum(["expense", "income", "both"]).default("expense"),
  color: z.string().default("#6366f1"),
});

const CreateBudgetSchema = z.object({
  kind: z.literal("budget"),
  category_id: z.string().nullable().default(null),
  month_key: z.string().regex(/^\d{4}-\d{2}$/),
  limit_minor: z.number().int().positive(),
  alert_threshold_pct: z.number().int().min(1).max(100).default(80),
});

const CreateGoalSchema = z.object({
  kind: z.literal("savings_goal"),
  name: z.string().min(1).max(100),
  target_minor: z.number().int().positive(),
  current_minor: z.number().int().min(0).default(0),
  target_date: z.string().optional().nullable(),
  notes: z.string().max(300).default(""),
});

const UpdateGoalSchema = z.object({
  kind: z.literal("update_goal"),
  id: z.string().min(1),
  name: z.string().min(1).max(100).optional(),
  target_minor: z.number().int().positive().optional(),
  current_minor: z.number().int().min(0).optional(),
  target_date: z.string().nullable().optional(),
  notes: z.string().max(300).optional(),
});

const ContributeGoalSchema = z.object({
  kind: z.literal("contribute_goal"),
  goal_id: z.string().min(1),
  amount_minor: z.number().int().positive(),
});

const CreateSubscriptionSchema = z.object({
  kind: z.literal("subscription"),
  name: z.string().min(1).max(100),
  amount_minor: z.number().int().positive(),
  currency: z.string().length(3).default("INR"),
  billing_cycle: z.enum(["weekly", "monthly", "quarterly", "yearly"]),
  next_renewal_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reminder_days_before: z.number().int().min(0).max(60).default(3),
  account_id: z.string().optional().nullable(),
  category_id: z.string().optional().nullable(),
});

const ToggleSubscriptionSchema = z.object({
  kind: z.literal("toggle_subscription"),
  id: z.string().min(1),
  is_active: z.boolean(),
});

const SettleSplitSchema = z.object({
  kind: z.literal("settle_split"),
  transaction_id: z.string().min(1),
  settled: z.boolean(),
});

const FinancePostSchema = z.discriminatedUnion("kind", [
  CreateTransactionSchema,
  CreateAccountSchema,
  UpdateAccountSchema,
  CreateCategorySchema,
  CreateBudgetSchema,
  CreateGoalSchema,
  UpdateGoalSchema,
  ContributeGoalSchema,
  CreateSubscriptionSchema,
  ToggleSubscriptionSchema,
  SettleSplitSchema,
]);

export async function GET(req: Request) {
  try {
    const ctx = await requireAuthContext("finance:get");
    const url = new URL(req.url);
    const profile = await getProfile(ctx);
    const tz = profile.timezone || "Asia/Kolkata";
    const monthKey = url.searchParams.get("month") || getCurrentMonthKey(new Date(), tz);
    const startDate = url.searchParams.get("startDate");
    const endDate = url.searchParams.get("endDate");
    const scope = url.searchParams.get("scope") || "month"; // "month" | "all" | "range"

    const [accounts, categories, transactions, budgets, savingsGoals, subscriptions] =
      await Promise.all([
        listTable<FinancialAccount>(ctx, "financial_accounts", (s) => s.accounts),
        listTable<Category>(ctx, "categories", (s) => s.categories),
        listTable<Transaction>(ctx, "transactions", (s) => s.transactions, {
          column: "occurred_at",
        }),
        listTable<Budget>(ctx, "budgets", (s) => s.budgets),
        listTable<SavingsGoal>(ctx, "savings_goals", (s) => s.savingsGoals),
        listTable<Subscription>(ctx, "subscriptions", (s) => s.subscriptions),
      ]);

    const summary = computeMonthlySummary(transactions, budgets, monthKey, new Date(), tz);
    const categoryBreakdown = computeCategoryBreakdown(
      transactions,
      categories,
      budgets,
      monthKey,
      new Date(),
      tz
    );
    const dailySeries = computeDailySpendingSeries(transactions, monthKey, new Date(), tz);
    const merchantBreakdown = computeMerchantBreakdown(transactions, monthKey, new Date(), tz);
    const forecast = computeSpendingForecast(transactions, monthKey, new Date(), tz);
    const yearlyReport = computeYearlyReport(transactions, monthKey.slice(0, 4), new Date(), tz);

    const scopedTransactions =
      scope === "all"
        ? transactions
        : scope === "range"
          ? filterTransactions(transactions, { startDate, endDate }, tz)
          : filterTransactions(transactions, { monthKey }, tz);

    const availableBalanceMinor = accounts.reduce((acc, a) => acc + a.balance_minor, 0);
    const projectedBalanceMinor =
      availableBalanceMinor + summary.scheduledIncomeMinor - summary.scheduledExpenseMinor;

    return ok({
      monthKey,
      currency: profile.currency,
      locale: profile.locale,
      timezone: profile.timezone,
      accounts,
      availableBalanceMinor,
      projectedBalanceMinor,
      categories,
      transactions,
      scopedTransactions,
      budgets,
      savingsGoals,
      subscriptions,
      summary,
      categoryBreakdown,
      dailySeries,
      merchantBreakdown,
      forecast,
      yearlyReport,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireAuthContext("finance:post");
    const body = FinancePostSchema.parse(await req.json());

    if (body.kind === "account") {
      const record: FinancialAccount = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        name: body.name,
        account_type: body.account_type,
        institution: body.institution,
        currency: body.currency,
        balance_minor: body.balance_minor,
        is_archived: false,
        created_at: new Date().toISOString(),
      };
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore(ctx).accounts.push(record);
      } else {
        const { error } = await ctx.supabase.from("financial_accounts").insert(record);
        if (error) throw error;
      }
      await recordAuditLog(ctx, {
        action: "finance.account_created",
        entity_type: "financial_account",
        entity_id: record.id,
        metadata: { name: record.name, type: record.account_type },
      });
      return ok({ account: record }, 201);
    }

    if (body.kind === "update_account") {
      const updates: Partial<FinancialAccount> = {};
      if (body.name !== undefined) updates.name = body.name;
      if (body.account_type !== undefined) updates.account_type = body.account_type;
      if (body.institution !== undefined) updates.institution = body.institution;
      if (body.balance_minor !== undefined) updates.balance_minor = body.balance_minor;

      if (ctx.isDemo || !ctx.supabase) {
        const acc = getDemoStore(ctx).accounts.find((a) => a.id === body.id);
        if (!acc) throw new ApiError(404, "NOT_FOUND", "Account not found.");
        Object.assign(acc, updates);
        await recordAuditLog(ctx, {
          action: "finance.account_updated",
          entity_type: "financial_account",
          entity_id: body.id,
        });
        return ok({ account: acc });
      }
      const { data, error } = await ctx.supabase
        .from("financial_accounts")
        .update(updates)
        .eq("id", body.id)
        .eq("user_id", ctx.userId)
        .select("*")
        .single();
      if (error || !data) throw new ApiError(404, "NOT_FOUND", "Account not found.");
      await recordAuditLog(ctx, {
        action: "finance.account_updated",
        entity_type: "financial_account",
        entity_id: body.id,
      });
      return ok({ account: data });
    }

    if (body.kind === "category") {
      const category: Category = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        name: body.name,
        kind: body.category_kind,
        color: body.color,
        icon: "tag",
        is_system: false,
      };
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore(ctx).categories.push(category);
      } else {
        const { error } = await ctx.supabase.from("categories").insert(category);
        if (error) throw error;
      }
      return ok({ category }, 201);
    }

    if (body.kind === "transaction") {
      if (body.type === "transfer" && (!body.to_account_id || body.to_account_id === body.account_id)) {
        throw new ApiError(400, "INVALID_TRANSFER", "Transfers require a distinct destination account.");
      }

      const [profile, existing] = await Promise.all([
        getProfile(ctx),
        listTable<Transaction>(ctx, "transactions", (s) => s.transactions),
      ]);
      const occurredAt = parseUserDateTimeToUtcIso(body.occurred_at, profile.timezone || "Asia/Kolkata");
      const duplicateMatch = !body.force_create
        ? detectDuplicateTransaction(
            {
              amount_minor: body.amount_minor,
              merchant: body.merchant,
              occurred_at: occurredAt,
              type: body.type,
            },
            existing
          )
        : null;

      const splitMetadata =
        body.is_shared && (body.total_people || body.my_share_minor)
          ? {
              total_people: body.total_people ?? 2,
              my_share_minor:
                body.my_share_minor ?? Math.round(body.amount_minor / (body.total_people ?? 2)),
              settled: false,
            }
          : null;

      const isFuture = isFutureDatedTransaction({ occurred_at: occurredAt } as Transaction);
      const initialStatus: Transaction["status"] = duplicateMatch
        ? "flagged_duplicate"
        : isFuture
          ? "pending"
          : "cleared";

      const tx: Transaction = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        account_id: body.account_id,
        to_account_id: body.to_account_id ?? null,
        category_id: body.category_id ?? null,
        parent_transaction_id: body.parent_transaction_id ?? null,
        type: body.type,
        amount_minor: body.amount_minor,
        currency: body.currency,
        merchant: body.merchant,
        description: body.description,
        occurred_at: occurredAt,
        payment_method: body.payment_method,
        status: initialStatus,
        source: "manual",
        is_shared: body.is_shared,
        split_metadata: splitMetadata,
        tags: body.tags,
        created_at: new Date().toISOString(),
      };

      const deltaFrom =
        body.type === "income" || body.type === "refund"
          ? body.amount_minor
          : -body.amount_minor;

      if (ctx.isDemo || !ctx.supabase) {
        const store = getDemoStore(ctx);
        store.transactions.unshift(tx);
        if (tx.status === "cleared") {
          const fromAcc = store.accounts.find((a) => a.id === tx.account_id);
          if (fromAcc) fromAcc.balance_minor += deltaFrom;
          if (tx.type === "transfer" && tx.to_account_id) {
            const toAcc = store.accounts.find((a) => a.id === tx.to_account_id);
            if (toAcc) toAcc.balance_minor += tx.amount_minor;
          }
        }
      } else {
        const { error } = await ctx.supabase.from("transactions").insert(tx);
        if (error) throw error;
        if (tx.status === "cleared") {
          const { data: acc } = await ctx.supabase
            .from("financial_accounts")
            .select("balance_minor")
            .eq("id", tx.account_id)
            .eq("user_id", ctx.userId)
            .single();
          if (acc) {
            await ctx.supabase
              .from("financial_accounts")
              .update({ balance_minor: Number(acc.balance_minor) + deltaFrom })
              .eq("id", tx.account_id)
              .eq("user_id", ctx.userId);
          }
          if (tx.type === "transfer" && tx.to_account_id) {
            const { data: toAcc } = await ctx.supabase
              .from("financial_accounts")
              .select("balance_minor")
              .eq("id", tx.to_account_id)
              .eq("user_id", ctx.userId)
              .single();
            if (toAcc) {
              await ctx.supabase
                .from("financial_accounts")
                .update({ balance_minor: Number(toAcc.balance_minor) + tx.amount_minor })
                .eq("id", tx.to_account_id)
                .eq("user_id", ctx.userId);
            }
          }
        }
      }

      await recordAuditLog(ctx, {
        action: "finance.transaction_created",
        entity_type: "transaction",
        entity_id: tx.id,
        metadata: {
          type: tx.type,
          amount_minor: tx.amount_minor,
          duplicateFlagged: Boolean(duplicateMatch),
          scheduled: isFuture,
        },
      });

      return ok({ transaction: tx, duplicateWarning: duplicateMatch }, 201);
    }

    if (body.kind === "budget") {
      const budget: Budget = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        category_id: body.category_id,
        month_key: body.month_key,
        limit_minor: body.limit_minor,
        alert_threshold_pct: body.alert_threshold_pct,
      };
      if (ctx.isDemo || !ctx.supabase) {
        const store = getDemoStore(ctx);
        const idx = store.budgets.findIndex(
          (b) => b.month_key === body.month_key && b.category_id === body.category_id
        );
        if (idx >= 0) store.budgets[idx] = { ...store.budgets[idx], ...body };
        else store.budgets.push(budget);
      } else {
        const { data: existing } = await ctx.supabase
          .from("budgets")
          .select("id")
          .eq("user_id", ctx.userId)
          .eq("month_key", body.month_key)
          .is("category_id", body.category_id)
          .maybeSingle();

        if (existing) {
          await ctx.supabase
            .from("budgets")
            .update({ limit_minor: body.limit_minor, alert_threshold_pct: body.alert_threshold_pct })
            .eq("id", existing.id)
            .eq("user_id", ctx.userId);
        } else {
          const { error } = await ctx.supabase.from("budgets").insert(budget);
          if (error) throw error;
        }
      }
      return ok({ budget }, 201);
    }

    if (body.kind === "savings_goal") {
      const goal: SavingsGoal = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        name: body.name,
        target_minor: body.target_minor,
        current_minor: body.current_minor,
        target_date: body.target_date ?? null,
        notes: body.notes,
      };
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore(ctx).savingsGoals.push(goal);
      } else {
        const { error } = await ctx.supabase.from("savings_goals").insert(goal);
        if (error) throw error;
      }
      return ok({ goal }, 201);
    }

    if (body.kind === "update_goal") {
      const updates: Partial<SavingsGoal> = {};
      if (body.name !== undefined) updates.name = body.name;
      if (body.target_minor !== undefined) updates.target_minor = body.target_minor;
      if (body.current_minor !== undefined) updates.current_minor = body.current_minor;
      if (body.target_date !== undefined) updates.target_date = body.target_date;
      if (body.notes !== undefined) updates.notes = body.notes;

      if (ctx.isDemo || !ctx.supabase) {
        const goal = getDemoStore(ctx).savingsGoals.find((g) => g.id === body.id);
        if (!goal) throw new ApiError(404, "NOT_FOUND", "Savings goal not found.");
        Object.assign(goal, updates);
        return ok({ goal });
      }
      const { data, error } = await ctx.supabase
        .from("savings_goals")
        .update(updates)
        .eq("id", body.id)
        .eq("user_id", ctx.userId)
        .select("*")
        .single();
      if (error || !data) throw new ApiError(404, "NOT_FOUND", "Savings goal not found.");
      return ok({ goal: data });
    }

    if (body.kind === "contribute_goal") {
      if (ctx.isDemo || !ctx.supabase) {
        const goal = getDemoStore(ctx).savingsGoals.find((g) => g.id === body.goal_id);
        if (!goal) throw new ApiError(404, "NOT_FOUND", "Savings goal not found.");
        goal.current_minor += body.amount_minor;
        return ok({ goal });
      }
      const { data: goal, error: fetchErr } = await ctx.supabase
        .from("savings_goals")
        .select("*")
        .eq("id", body.goal_id)
        .eq("user_id", ctx.userId)
        .single();
      if (fetchErr || !goal) throw new ApiError(404, "NOT_FOUND", "Savings goal not found.");
      const nextAmount = Number(goal.current_minor) + body.amount_minor;
      const { data: updated, error } = await ctx.supabase
        .from("savings_goals")
        .update({ current_minor: nextAmount })
        .eq("id", body.goal_id)
        .eq("user_id", ctx.userId)
        .select("*")
        .single();
      if (error) throw error;
      return ok({ goal: updated });
    }

    if (body.kind === "toggle_subscription") {
      if (ctx.isDemo || !ctx.supabase) {
        const sub = getDemoStore(ctx).subscriptions.find((s) => s.id === body.id);
        if (!sub) throw new ApiError(404, "NOT_FOUND", "Subscription not found.");
        sub.is_active = body.is_active;
        return ok({ subscription: sub });
      }
      const { data, error } = await ctx.supabase
        .from("subscriptions")
        .update({ is_active: body.is_active })
        .eq("id", body.id)
        .eq("user_id", ctx.userId)
        .select("*")
        .single();
      if (error || !data) throw new ApiError(404, "NOT_FOUND", "Subscription not found.");
      return ok({ subscription: data });
    }

    if (body.kind === "settle_split") {
      if (ctx.isDemo || !ctx.supabase) {
        const tx = getDemoStore(ctx).transactions.find((t) => t.id === body.transaction_id);
        if (!tx || !tx.split_metadata) throw new ApiError(404, "NOT_FOUND", "Shared transaction not found.");
        tx.split_metadata = {
          ...tx.split_metadata,
          settled: body.settled,
          settled_at: body.settled ? new Date().toISOString() : null,
        };
        return ok({ transaction: tx });
      }
      const { data: tx } = await ctx.supabase
        .from("transactions")
        .select("*")
        .eq("id", body.transaction_id)
        .eq("user_id", ctx.userId)
        .single();
      if (!tx) throw new ApiError(404, "NOT_FOUND", "Transaction not found.");
      const nextSplit = {
        ...(tx.split_metadata || {}),
        settled: body.settled,
        settled_at: body.settled ? new Date().toISOString() : null,
      };
      const { data: updated, error } = await ctx.supabase
        .from("transactions")
        .update({ split_metadata: nextSplit })
        .eq("id", body.transaction_id)
        .eq("user_id", ctx.userId)
        .select("*")
        .single();
      if (error) throw error;
      return ok({ transaction: updated });
    }

    // subscription
    const sub: Subscription = {
      id: crypto.randomUUID(),
      user_id: ctx.userId,
      name: body.name,
      amount_minor: body.amount_minor,
      currency: body.currency,
      billing_cycle: body.billing_cycle,
      next_renewal_date: body.next_renewal_date,
      reminder_days_before: body.reminder_days_before,
      account_id: body.account_id ?? null,
      category_id: body.category_id ?? null,
      is_active: true,
      auto_create_transaction: false,
    };
    if (ctx.isDemo || !ctx.supabase) {
      getDemoStore(ctx).subscriptions.push(sub);
    } else {
      const { error } = await ctx.supabase.from("subscriptions").insert(sub);
      if (error) throw error;
    }
    return ok({ subscription: sub }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
