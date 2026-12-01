import { z } from "zod";
import { ApiError, handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { recordAuditLog } from "@/lib/data/repository";

const PatchTransactionSchema = z.object({
  status: z.enum(["cleared", "pending", "flagged_duplicate"]).optional(),
  merchant: z.string().min(1).max(120).optional(),
  description: z.string().max(300).optional(),
  category_id: z.string().nullable().optional(),
  amount_minor: z.number().int().positive().optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuthContext("finance:tx:patch");
    const { id } = await context.params;
    const body = PatchTransactionSchema.parse(await req.json());

    if (ctx.isDemo || !ctx.supabase) {
      const store = getDemoStore();
      const tx = store.transactions.find((t) => t.id === id);
      if (!tx) throw new ApiError(404, "NOT_FOUND", "Transaction not found.");
      const wasFlagged = tx.status === "flagged_duplicate";
      Object.assign(tx, body);
      if (wasFlagged && tx.status === "cleared") {
        const delta = tx.type === "income" || tx.type === "refund" ? tx.amount_minor : -tx.amount_minor;
        const acc = store.accounts.find((a) => a.id === tx.account_id);
        if (acc) acc.balance_minor += delta;
      }
      await recordAuditLog(ctx, {
        action: "finance.transaction_updated",
        entity_type: "transaction",
        entity_id: id,
      });
      return ok({ transaction: tx });
    }

    const { data, error } = await ctx.supabase
      .from("transactions")
      .update(body)
      .eq("id", id)
      .eq("user_id", ctx.userId)
      .select("*")
      .single();
    if (error || !data) throw new ApiError(404, "NOT_FOUND", "Transaction not found.");
    await recordAuditLog(ctx, {
      action: "finance.transaction_updated",
      entity_type: "transaction",
      entity_id: id,
    });
    return ok({ transaction: data });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuthContext("finance:tx:delete");
    const { id } = await context.params;

    if (ctx.isDemo || !ctx.supabase) {
      const store = getDemoStore();
      const idx = store.transactions.findIndex((t) => t.id === id);
      if (idx < 0) throw new ApiError(404, "NOT_FOUND", "Transaction not found.");
      const [removed] = store.transactions.splice(idx, 1);
      if (removed.status === "cleared") {
        const reverseDelta =
          removed.type === "income" || removed.type === "refund"
            ? -removed.amount_minor
            : removed.amount_minor;
        const acc = store.accounts.find((a) => a.id === removed.account_id);
        if (acc) acc.balance_minor += reverseDelta;
      }
      await recordAuditLog(ctx, {
        action: "finance.transaction_deleted",
        entity_type: "transaction",
        entity_id: id,
      });
      return ok({ deleted: true });
    }

    const { data: tx } = await ctx.supabase
      .from("transactions")
      .select("*")
      .eq("id", id)
      .eq("user_id", ctx.userId)
      .single();
    if (!tx) throw new ApiError(404, "NOT_FOUND", "Transaction not found.");

    const { error } = await ctx.supabase
      .from("transactions")
      .delete()
      .eq("id", id)
      .eq("user_id", ctx.userId);
    if (error) throw error;

    await recordAuditLog(ctx, {
      action: "finance.transaction_deleted",
      entity_type: "transaction",
      entity_id: id,
    });
    return ok({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
