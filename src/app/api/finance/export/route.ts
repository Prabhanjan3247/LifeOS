import { handleApiError } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getProfile, listTable } from "@/lib/data/repository";
import { exportTransactionsToCsv, filterTransactions } from "@/lib/domain/finance";
import type { Category, FinancialAccount, Transaction } from "@/types/lifeos";

export async function GET(req: Request) {
  try {
    const ctx = await requireAuthContext("finance:export");
    const url = new URL(req.url);
    const monthKey = url.searchParams.get("monthKey") || undefined;
    const type = url.searchParams.get("type") || undefined;
    const categoryId = url.searchParams.get("categoryId") || undefined;
    const accountId = url.searchParams.get("accountId") || undefined;
    const search = url.searchParams.get("search") || undefined;

    const [profile, transactions, categories, accounts] = await Promise.all([
      getProfile(ctx),
      listTable<Transaction>(ctx, "transactions", (s) => s.transactions, { column: "occurred_at" }),
      listTable<Category>(ctx, "categories", (s) => s.categories),
      listTable<FinancialAccount>(ctx, "financial_accounts", (s) => s.accounts),
    ]);

    const tz = profile.timezone || "Asia/Kolkata";
    const scoped =
      monthKey || type || categoryId || accountId || search
        ? filterTransactions(transactions, { monthKey, type, categoryId, accountId, search }, tz)
        : transactions;

    const csv = exportTransactionsToCsv(scoped, categories, accounts, tz);
    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="lifeos-transactions-${monthKey || new Date().toISOString().slice(0, 10)}.csv"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
