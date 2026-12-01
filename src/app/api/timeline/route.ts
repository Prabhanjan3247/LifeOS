import { z } from "zod";
import { handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { getProfile, listTable, recordAuditLog } from "@/lib/data/repository";
import { humanizeAuditAction } from "@/lib/utils";
import type { AuditLogItem, EntityLink } from "@/types/lifeos";

const CreateLinkSchema = z.object({
  source_type: z.string().min(1).max(40),
  source_id: z.string().min(1),
  target_type: z.string().min(1).max(40),
  target_id: z.string().min(1),
  relationship: z.string().min(1).max(80),
});

export async function GET() {
  try {
    const ctx = await requireAuthContext("timeline:get");
    const [profile, entityLinks, auditLogs] = await Promise.all([
      getProfile(ctx),
      listTable<EntityLink>(ctx, "entity_links", (s) => s.entityLinks, { column: "created_at" }),
      listTable<AuditLogItem>(ctx, "audit_logs", (s) => s.auditLogs, { column: "created_at" }),
    ]);
    return ok({
      timezone: profile.timezone,
      locale: profile.locale,
      entityLinks,
      auditLogs: auditLogs.map((log) => ({
        ...log,
        humanDescription: humanizeAuditAction(log.action),
      })),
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
