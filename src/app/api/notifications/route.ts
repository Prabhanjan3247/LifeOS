import { z } from "zod";
import { handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { listTable, loadFullSnapshot } from "@/lib/data/repository";
import { getAuthoritativeTimetableSnapshot } from "@/lib/data/timetable";
import { formatTimeInTz } from "@/lib/utils";
import type { NotificationItem } from "@/types/lifeos";

export const dynamic = "force-dynamic";

const MarkReadSchema = z.object({
  id: z.string().optional(),
  markAll: z.boolean().optional(),
});

export async function GET() {
  try {
    const ctx = await requireAuthContext("notifications:get");
    const [notifications, snap] = await Promise.all([
      listTable<NotificationItem>(
        ctx,
        "notifications",
        (s) => s.notifications,
        { column: "created_at" }
      ),
      loadFullSnapshot(ctx),
    ]);

    const tz = snap.profile.timezone || "Asia/Kolkata";
    const tt = getAuthoritativeTimetableSnapshot(snap.calendarEvents, tz);
    const dynamicItems: NotificationItem[] = [];
    if (tt.nextClass && tt.hasTimetableImported) {
      const diffMins = Math.round(
        (new Date(tt.nextClass.start_at).getTime() - Date.now()) / 60_000
      );
      if (diffMins >= 0 && diffMins <= 120) {
        dynamicItems.push({
          id: `live-next-class-${tt.nextClass.id}`,
          user_id: ctx.userId,
          title: `Upcoming class in ${diffMins}m: ${tt.nextClass.title}`,
          body: `Starts at ${formatTimeInTz(tt.nextClass.start_at, tz)} (${tz})${tt.nextClass.location ? ` • ${tt.nextClass.location}` : ""}`,
          severity: "info",
          module: "academicos",
          action_url: "/academics?tab=timetable",
          is_read: false,
          created_at: new Date().toISOString(),
        });
      }
    }

    return ok({ notifications: [...dynamicItems, ...notifications] });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const ctx = await requireAuthContext("notifications:patch");
    const body = MarkReadSchema.parse(await req.json());

    if (ctx.isDemo || !ctx.supabase) {
      const store = getDemoStore(ctx);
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
