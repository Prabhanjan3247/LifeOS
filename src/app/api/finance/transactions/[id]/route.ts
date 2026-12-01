import { z } from "zod";
import { ApiError, handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { getProfile, recordAuditLog } from "@/lib/data/repository";
import { parseUserDateTimeToUtcIso } from "@/lib/utils";

const PatchTransactionSchema = z.object({
  status: z.enum(["cleared", "pending", "flagged_duplicate"]).optional(),
  type: z.enum(["expense", "income", "refund", "transfer"]).optional(),
  account_id: z.string().min(1).optional(),
  merchant: z.string().min(1).max(120).optional(),
  description: z.string().max(300).optional(),
  category_id: z.string().nullable().optional(),
  amount_minor: z.number().int().positive().optional(),
  occurred_at: z.string().optional(),
  payment_method: z.string().max(40).optional(),
  is_shared: z.boolean().optional(),
  total_people: z.number().int().min(2).max(50).optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuthContext("finance:tx:patch");
    const { id } = await context.params;
    const body = PatchTransactionSchema.parse(await req.json());

    const profile = body.occurred_at ? await getProfile(ctx) : null;
    const normalizedOccurred = body.occurred_at
      ? parseUserDateTimeToUtcIso(body.occurred_at, profile?.timezone || "Asia/Kolkata")
      : undefined;

    if (ctx.isDemo || !ctx.supabase) {
      const store = getDemoStore();
      const tx = store.transactions.find((t) => t.id === id);
      if (!tx) throw new ApiError(404, "NOT_FOUND", "Transaction not found.");

      // Reverse old balance effect if cleared
      if (tx.status === "cleared") {
        const oldDelta =
          tx.type === "income" || tx.type === "refund" ? -tx.amount_minor : tx.amount_minor;
        const oldAcc = store.accounts.find((a) => a.id === tx.account_id);
        if (oldAcc) oldAcc.balance_minor += oldDelta;
      }

      if (body.status !== undefined) tx.status = body.status;
      if (body.type !== undefined) tx.type = body.type;
      if (body.account_id !== undefined) tx.account_id = body.account_id;
      if (body.merchant !== undefined) tx.merchant = body.merchant;
      if (body.description !== undefined) tx.description = body.description;
      if (body.category_id !== undefined) tx.category_id = body.category_id;
      if (body.amount_minor !== undefined) tx.amount_minor = body.amount_minor;
      if (normalizedOccurred !== undefined) tx.occurred_at = normalizedOccurred;
      if (body.payment_method !== undefined) tx.payment_method = body.payment_method;
      if (body.is_shared !== undefined) {
        tx.is_shared = body.is_shared;
        tx.split_metadata = body.is_shared
          ? {
              total_people: body.total_people ?? tx.split_metadata?.total_people ?? 2,
              my_share_minor: Math.round(
                tx.amount_minor / (body.total_people ?? tx.split_metadata?.total_people ?? 2)
              ),
              settled: tx.split_metadata?.settled ?? false,
            }
          : null;
      }

      if (tx.status === "cleared") {
        const newDelta =
          tx.type === "income" || tx.type === "refund" ? tx.amount_minor : -tx.amount_minor;
        const newAcc = store.accounts.find((a) => a.id === tx.account_id);
        if (newAcc) newAcc.balance_minor += newDelta;
      }

      await recordAuditLog(ctx, {
        action: "finance.transaction_updated",
        entity_type: "transaction",
        entity_id: id,
      });
      return ok({ transaction: tx });
    }

    const updates: Record<string, unknown> = { ...body };
    delete updates.total_people;
    if (normalizedOccurred) updates.occurred_at = normalizedOccurred;

    const { data, error } = await ctx.supabase
      .from("transactions")
      .update(updates)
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
