import { z } from "zod";
import { handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { listTable } from "@/lib/data/repository";
import type { NotificationItem } from "@/types/lifeos";

const MarkReadSchema = z.object({
  id: z.string().optional(),
  markAll: z.boolean().optional(),
});

export async function GET() {
  try {
    const ctx = await requireAuthContext("notifications:get");
    const notifications = await listTable<NotificationItem>(
      ctx,
      "notifications",
      (s) => s.notifications,
      { column: "created_at" }
    );
    return ok({ notifications });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const ctx = await requireAuthContext("notifications:patch");
    const body = MarkReadSchema.parse(await req.json());

    if (ctx.isDemo || !ctx.supabase) {
      const store = getDemoStore();
      store.notifications = store.notifications.map((n) =>
        body.markAll || n.id === body.id ? { ...n, is_read: true } : n
      );
      return ok({ notifications: store.notifications });
    }

    if (body.markAll) {
      await ctx.supabase
        .from("notifications")
        .update({ is_read: true })
        .eq("user_id", ctx.userId);
    } else if (body.id) {
      await ctx.supabase
        .from("notifications")
        .update({ is_read: true })
        .eq("user_id", ctx.userId)
        .eq("id", body.id);
    }

    const notifications = await listTable<NotificationItem>(
      ctx,
      "notifications",
      (s) => s.notifications,
      { column: "created_at" }
    );
    return ok({ notifications });
  } catch (err) {
    return handleApiError(err);
  }
}
