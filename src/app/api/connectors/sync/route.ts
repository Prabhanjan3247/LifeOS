import { ApiError, handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { runConnectorSync, runScheduledSyncForUser } from "@/lib/connectors/sync-engine";
import type { ConnectorProviderId } from "@/lib/connectors/types";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

async function handleScheduledSync(req: Request) {
  try {
    const authHeader = req.headers.get("authorization") ?? "";
    const cronSecret = process.env.CRON_SECRET?.trim();

    if (authHeader.startsWith("Bearer ")) {
      const provided = authHeader.slice("Bearer ".length).trim();
      if (!cronSecret || provided !== cronSecret) {
        throw new ApiError(401, "INVALID_CRON_SECRET", "Unauthorized cron sync request.");
      }
      const admin = createSupabaseAdminClient();
      if (!admin) {
        return ok({ mode: "cron", skipped: true, reason: "Supabase service role not configured." });
      }
      const { data: activeConns, error } = await admin
        .from("integration_connections")
        .select("user_id,provider_id,last_synced_at,sync_interval_minutes")
        .eq("status", "connected")
        .eq("auto_sync_enabled", true)
        .limit(100);
      if (error) {
        throw new ApiError(500, "CRON_QUERY_FAILED", error.message);
      }
      const synced: Array<{ userId: string; providerId: string }> = [];
      const failures: Array<{ userId: string; providerId: string; error: string }> = [];

      for (const row of activeConns ?? []) {
        const lastMs = row.last_synced_at ? new Date(row.last_synced_at).getTime() : 0;
        const intervalMs = Math.max(Number(row.sync_interval_minutes || 60), 15) * 60_000;
        if (lastMs && Date.now() - lastMs < intervalMs) continue;
        try {
          await runConnectorSync({
            ctx: {
              userId: row.user_id,
              email: "",
              isDemo: false,
              supabase: admin,
            },
            providerId: row.provider_id as ConnectorProviderId,
            triggerType: "cron",
          });
          synced.push({ userId: row.user_id, providerId: row.provider_id });
        } catch (err) {
          failures.push({
            userId: row.user_id,
            providerId: row.provider_id,
            error: err instanceof Error ? err.message : "Sync failed",
          });
        }
      }
      return ok({ mode: "cron", synced, failures });
    }

    const ctx = await requireAuthContext("connectors:sync");
    const result = await runScheduledSyncForUser(ctx);
    return ok({ mode: "user", ...result });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function GET(req: Request) {
  return handleScheduledSync(req);
}

export async function POST(req: Request) {
  return handleScheduledSync(req);
}
