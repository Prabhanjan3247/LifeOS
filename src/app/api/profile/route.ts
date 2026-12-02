import { z } from "zod";
import { ApiError, handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { getProfile, loadDashboardBundle, recordAuditLog } from "@/lib/data/repository";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isServiceRoleConfigured } from "@/lib/supabase/config";

const UpdateProfileSchema = z.object({
  full_name: z.string().min(1).max(100).optional(),
  mode: z.enum(["student", "professional"]).optional(),
  currency: z.string().length(3).optional(),
  locale: z.string().min(2).max(20).optional(),
  timezone: z.string().min(2).max(60).optional(),
  ai_provider: z.enum(["none", "openai", "gemini", "anthropic"]).optional(),
  theme_preference: z.enum(["light", "dark", "system"]).optional(),
  appearance_preferences: z
    .object({
      mode: z.enum(["light", "dark", "system"]).optional(),
      lightTheme: z.enum(["horizon", "porcelain", "ivory", "mint", "arctic"]).optional(),
      darkTheme: z
        .enum(["obsidian", "midnight", "nordic", "graphite", "emerald-noir", "mocha", "amoled"])
        .optional(),
      lightAccent: z
        .enum([
          "default",
          "violet",
          "indigo",
          "blue",
          "cyan",
          "teal",
          "emerald",
          "lime",
          "amber",
          "orange",
          "rose",
          "pink",
          "slate",
          "custom",
        ])
        .optional(),
      darkAccent: z
        .enum([
          "default",
          "violet",
          "indigo",
          "blue",
          "cyan",
          "teal",
          "emerald",
          "lime",
          "amber",
          "orange",
          "rose",
          "pink",
          "slate",
          "custom",
        ])
        .optional(),
      lightCustomAccent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      darkCustomAccent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      scheduledSwitch: z
        .object({
          enabled: z.boolean(),
          lightStart: z.string().regex(/^\d{2}:\d{2}$/),
          darkStart: z.string().regex(/^\d{2}:\d{2}$/),
        })
        .optional(),
      density: z.enum(["compact", "comfortable", "spacious"]).optional(),
      fontScale: z.enum(["sm", "md", "lg"]).optional(),
      reducedMotion: z.boolean().optional(),
      sidebarCollapsed: z.boolean().optional(),
      sidebarLabels: z.boolean().optional(),
    })
    .optional(),
  enabled_modules: z.array(z.string()).min(1).max(20).optional(),
  onboarding_completed: z.boolean().optional(),
  notification_preferences: z
    .object({
      in_app: z.boolean(),
      email: z.boolean(),
      push: z.boolean(),
      subscription_reminders: z.boolean(),
      deadline_reminders: z.boolean(),
      daily_briefing: z.boolean(),
    })
    .optional(),
  dashboard_layout: z
    .object({
      widgets: z.array(z.string()).min(1).max(20),
    })
    .optional(),
});

export async function GET(req: Request) {
  try {
    const ctx = await requireAuthContext("profile:get");
    const url = new URL(req.url);
    if (url.searchParams.get("export") === "1") {
      const bundle = await loadDashboardBundle(ctx);
      await recordAuditLog(ctx, {
        action: "profile.data_exported",
        entity_type: "profile",
        entity_id: ctx.userId,
      });
      const exportPayload = {
        _exportMetadata: {
          exportedAt: new Date().toISOString(),
          userId: ctx.userId,
          isDemo: ctx.isDemo,
          includesDatabaseRecords: true,
          includesOcrExtractedText: true,
          includesBinaryAttachments: false,
          attachmentNote:
            "Original binary files uploaded to VaultOS are stored separately in private object storage and are not bundled inside this JSON archive; download individual attachments from VaultOS before account deletion.",
        },
        ...bundle,
      };
      return new Response(JSON.stringify(exportPayload, null, 2), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Content-Disposition": `attachment; filename="lifeos-export-${new Date().toISOString().slice(0, 10)}.json"`,
        },
      });
    }
    const profile = await getProfile(ctx);
    return ok({ profile, isDemo: ctx.isDemo });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const ctx = await requireAuthContext("profile:patch");
    const body = UpdateProfileSchema.parse(await req.json());

    if (ctx.isDemo || !ctx.supabase) {
      const store = getDemoStore(ctx);
      store.profile = { ...store.profile, ...body };
      await recordAuditLog(ctx, {
        action: "profile.updated",
        entity_type: "profile",
        entity_id: ctx.userId,
      });
      return ok({ profile: store.profile });
    }

    const { data, error } = await ctx.supabase
      .from("profiles")
      .upsert({ id: ctx.userId, email: ctx.email, ...body }, { onConflict: "id" })
      .select("*")
      .single();

    if (error) {
      // Fallback retry if migration 0005 columns aren't applied yet
      const cleanBody = { ...body };
      delete cleanBody.theme_preference;
      delete cleanBody.enabled_modules;
      delete cleanBody.appearance_preferences;
      const retry = await ctx.supabase
        .from("profiles")
        .upsert({ id: ctx.userId, email: ctx.email, ...cleanBody }, { onConflict: "id" })
        .select("*")
        .single();
      if (retry.error) throw retry.error;
      await recordAuditLog(ctx, {
        action: "profile.updated",
        entity_type: "profile",
        entity_id: ctx.userId,
      });
      return ok({ profile: retry.data });
    }

    await recordAuditLog(ctx, {
      action: "profile.updated",
      entity_type: "profile",
      entity_id: ctx.userId,
    });

    return ok({ profile: data });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE() {
  try {
    const ctx = await requireAuthContext("profile:delete");
    if (ctx.isDemo || !ctx.supabase) {
      throw new ApiError(400, "DEMO_MODE", "Account deletion is only available for registered Supabase accounts.");
    }
    if (!isServiceRoleConfigured()) {
      throw new ApiError(
        503,
        "SERVICE_ROLE_MISSING",
        "Account deletion requires SUPABASE_SERVICE_ROLE_KEY on the server."
      );
    }

    const admin = createSupabaseAdminClient();
    // 1. Delete queued/failed background jobs BEFORE deleting user so worker cannot recreate data
    await admin.from("background_jobs").delete().eq("user_id", ctx.userId);

    // 2. Clean up all user files in private vault storage
    const { data: files } = await admin.storage.from("vault").list(ctx.userId, { limit: 1000 });
    if (files && files.length > 0) {
      await admin.storage
        .from("vault")
        .remove(files.map((f) => `${ctx.userId}/${f.name}`));
    }

    // 3. Delete Supabase Auth user (cascades profiles & all RLS tenant tables) and clear active sessions
    const { error } = await admin.auth.admin.deleteUser(ctx.userId);
    if (error) throw error;
    await ctx.supabase.auth.signOut({ scope: "global" }).catch(() => undefined);
    const { clearSessionCookieSecret } = await import("@/lib/ai/config");
    await clearSessionCookieSecret();

    return ok({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
