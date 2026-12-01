import { z } from "zod";
import { handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { loadFullSnapshot, recordAuditLog } from "@/lib/data/repository";
import { humanizeAuditAction } from "@/lib/utils";
import type { EntityLink } from "@/types/lifeos";

const CreateLinkSchema = z.object({
  source_type: z.string().min(1).max(40),
  source_id: z.string().min(1),
  target_type: z.string().min(1).max(40),
  target_id: z.string().min(1),
  relationship: z.string().min(1).max(80),
});

function resolveRecordRef(
  entityType: string,
  entityId: string | null,
  snap: Awaited<ReturnType<typeof loadFullSnapshot>>
): { label: string; href: string } {
  if (!entityId) return { label: entityType, href: "/timeline" };
  switch (entityType) {
    case "document": {
      const d = snap.documents.find((x) => x.id === entityId);
      return { label: d?.title || "Document", href: `/vault?docId=${encodeURIComponent(entityId)}` };
    }
    case "transaction": {
      const t = snap.transactions.find((x) => x.id === entityId);
      return { label: t?.merchant || "Transaction", href: `/finance?tab=transactions&txId=${encodeURIComponent(entityId)}` };
    }
    case "calendar_event": {
      const e = snap.calendarEvents.find((x) => x.id === entityId);
      return { label: e?.title || "Calendar Event", href: `/time?tab=calendar&eventId=${encodeURIComponent(entityId)}` };
    }
    case "task": {
      const t = snap.tasks.find((x) => x.id === entityId);
      return { label: t?.title || "Task", href: `/time?tab=kanban&taskId=${encodeURIComponent(entityId)}` };
    }
    case "skill":
      return { label: "Verified Skill", href: "/career?tab=skills" };
    case "job_application":
      return { label: "Job Application", href: `/career?jobId=${encodeURIComponent(entityId)}` };
    case "note":
      return { label: "BrainOS Note", href: `/brain?noteId=${encodeURIComponent(entityId)}` };
    default:
      return { label: entityType, href: "/timeline" };
  }
}

export async function GET() {
  try {
    const ctx = await requireAuthContext("timeline:get");
    const snap = await loadFullSnapshot(ctx);
    const rawLinks = ctx.isDemo || !ctx.supabase
      ? getDemoStore().entityLinks
      : (
          await ctx.supabase
            .from("entity_links")
            .select("*")
            .eq("user_id", ctx.userId)
            .order("created_at", { ascending: false })
        ).data ?? [];
    const rawLogs = ctx.isDemo || !ctx.supabase
      ? getDemoStore().auditLogs
      : (
          await ctx.supabase
            .from("audit_logs")
            .select("*")
            .eq("user_id", ctx.userId)
            .order("created_at", { ascending: false })
        ).data ?? [];

    return ok({
      timezone: snap.profile.timezone,
      locale: snap.profile.locale,
      entityLinks: (rawLinks as EntityLink[]).map((link) => {
        const src = resolveRecordRef(link.source_type, link.source_id, snap);
        const tgt = resolveRecordRef(link.target_type, link.target_id, snap);
        return {
          ...link,
          sourceLabel: src.label,
          sourceHref: src.href,
          targetLabel: tgt.label,
          targetHref: tgt.href,
        };
      }),
      auditLogs: rawLogs.map((log) => {
        const target = resolveRecordRef(log.entity_type, log.entity_id, snap);
        return {
          ...log,
          humanDescription: humanizeAuditAction(log.action),
          href: target.href,
        };
      }),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireAuthContext("timeline:post");
    const body = CreateLinkSchema.parse(await req.json());
    const link: EntityLink = {
      id: crypto.randomUUID(),
      user_id: ctx.userId,
      ...body,
      metadata: {},
      created_at: new Date().toISOString(),
    };
    if (ctx.isDemo || !ctx.supabase) {
      getDemoStore().entityLinks.unshift(link);
    } else {
      const { error } = await ctx.supabase.from("entity_links").insert(link);
      if (error) throw error;
    }
    await recordAuditLog(ctx, {
      action: "cross_module.link_created",
      entity_type: "entity_link",
      entity_id: link.id,
      metadata: { relationship: link.relationship },
    });
    return ok({ link }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
