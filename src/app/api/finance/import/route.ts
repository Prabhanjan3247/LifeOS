import { z } from "zod";
import { ApiError, handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { getProfile, listTable, recordAuditLog } from "@/lib/data/repository";
import { detectDuplicateTransaction, parseCsvTransactions } from "@/lib/domain/finance";
import type { Transaction } from "@/types/lifeos";

const CsvImportSchema = z.object({
  csvText: z.string().min(5).max(500_000),
  account_id: z.string().min(1),
  currency: z.string().length(3).default("INR"),
  commit: z.boolean().default(false),
});

export async function POST(req: Request) {
  try {
    const ctx = await requireAuthContext("finance:import");
    const body = CsvImportSchema.parse(await req.json());
    const [profile, existing] = await Promise.all([
      getProfile(ctx),
      listTable<Transaction>(ctx, "transactions", (s) => s.transactions),
    ]);
    let parsed;
    try {
      parsed = parseCsvTransactions(body.csvText, body.currency, profile.timezone || "Asia/Kolkata");
    } catch (err) {
      throw new ApiError(400, "MALFORMED_CSV", err instanceof Error ? err.message : "Invalid CSV format.");
    }
    if (parsed.length === 0) {
      throw new ApiError(
        400,
        "MALFORMED_CSV",
        "No valid transactions found in CSV. Ensure Date and Amount (or Debit/Credit) headers are present."
      );
    }

    const rowsWithStatus = parsed.map((row) => {
      const dup = detectDuplicateTransaction(row, existing);
      return {
        ...row,
        possibleDuplicate: Boolean(dup),
        duplicateOfId: dup?.id ?? null,
      };
    });

    if (!body.commit) {
      return ok({ preview: rowsWithStatus, totalParsed: rowsWithStatus.length });
    }

    const toInsert = rowsWithStatus.filter((r) => !r.possibleDuplicate);
    const created: Transaction[] = toInsert.map((r) => ({
      id: crypto.randomUUID(),
      user_id: ctx.userId,
      account_id: body.account_id,
      category_id: null,
      type: r.type,
      amount_minor: r.amount_minor,
      currency: body.currency,
      merchant: r.merchant,
      description: r.description,
      occurred_at: r.occurred_at,
      payment_method: r.payment_method,
      status: "cleared",
      source: "csv",
      external_hash: r.external_hash,
      is_shared: false,
      tags: ["csv-import"],
      created_at: new Date().toISOString(),
    }));

    if (created.length > 0) {
      if (ctx.isDemo || !ctx.supabase) {
        const store = getDemoStore(ctx);
        store.transactions.unshift(...created);
        const acc = store.accounts.find((a) => a.id === body.account_id);
        if (acc) {
          for (const tx of created) {
            acc.balance_minor += tx.type === "income" ? tx.amount_minor : -tx.amount_minor;
          }
        }
      } else {
        const { error } = await ctx.supabase.from("transactions").insert(created);
        if (error) throw error;
      }

      await recordAuditLog(ctx, {
        action: "finance.csv_imported",
        entity_type: "transaction",
        metadata: {
          importedCount: created.length,
          skippedDuplicates: rowsWithStatus.length - created.length,
        },
      });
    }

    return ok({
      importedCount: created.length,
      skippedDuplicates: rowsWithStatus.length - created.length,
    }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
