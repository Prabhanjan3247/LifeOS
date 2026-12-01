import { handleApiError } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getProfile, listTable } from "@/lib/data/repository";
import { exportTransactionsToCsv } from "@/lib/domain/finance";
import type { Category, FinancialAccount, Transaction } from "@/types/lifeos";

export async function GET() {
  try {
    const ctx = await requireAuthContext("finance:export");
    const [profile, transactions, categories, accounts] = await Promise.all([
      getProfile(ctx),
      listTable<Transaction>(ctx, "transactions", (s) => s.transactions, { column: "occurred_at" }),
      listTable<Category>(ctx, "categories", (s) => s.categories),
      listTable<FinancialAccount>(ctx, "financial_accounts", (s) => s.accounts),
    ]);

    const csv = exportTransactionsToCsv(
      transactions,
      categories,
      accounts,
      profile.timezone || "Asia/Kolkata"
    );
    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="lifeos-transactions-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
