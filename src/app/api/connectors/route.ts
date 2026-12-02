import { z } from "zod";
import { ApiError, handleApiError, ok } from "@/lib/api/http";
import { persistDemoSyncCookie, requireAuthContext } from "@/lib/auth/session";
import { listPublicConnectors } from "@/lib/connectors/registry";
import {
  connectDemoConnector,
  disconnectConnector,
  exportSummarySheetToDrive,
  listAuditLogsForUser,
  listConnectionsWithSchemaStatus,
  listSyncJobsForUser,
  runConnectorSync,
  updateConnectorSettings,
} from "@/lib/connectors/sync-engine";
import type { ConnectorProviderId } from "@/lib/connectors/types";

const ProviderIdSchema = z.enum([
  "google_calendar",
  "google_drive",
  "google_tasks",
  "google_docs_sheets",
  "gmail",
  "github",
  "notion",
  "todoist",
  "microsoft_outlook",
  "onedrive",
  "dropbox",
  "trello",
  "telegram",
  "google_classroom",
]);

const ConnectorActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("connect_demo"),
    providerId: ProviderIdSchema,
  }),
  z.object({
    action: z.literal("disconnect"),
    providerId: ProviderIdSchema,
    retention: z
      .enum(["keep_on_disconnect", "remove_imported_on_disconnect"])
      .default("keep_on_disconnect"),
  }),
  z.object({
    action: z.literal("sync_now"),
    providerId: ProviderIdSchema,
    exportAcademicToCalendar: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("update_settings"),
    providerId: ProviderIdSchema,
    syncMode: z.enum(["read_only", "import_only", "export_only", "two_way"]).optional(),
    autoSyncEnabled: z.boolean().optional(),
    syncIntervalMinutes: z.number().int().min(15).max(1440).optional(),
    allowAiAccess: z.boolean().optional(),
    retentionPolicy: z
      .enum(["keep_on_disconnect", "remove_imported_on_disconnect"])
      .optional(),
    selectedResources: z
      .array(
        z.object({
          id: z.string().min(1),
          name: z.string().min(1),
          kind: z.enum([
            "calendar",
            "file",
            "folder",
            "task_list",
            "repository",
            "email_label",
            "board",
          ]),
          selected: z.boolean(),
          metadata: z.record(z.string(), z.unknown()).optional(),
        })
      )
      .optional(),
  }),
  z.object({
    action: z.literal("export_sheet"),
    reportKind: z.enum(["academic", "finance"]),
  }),
]);

export async function GET() {
  try {
    const ctx = await requireAuthContext("connectors:get");
    const [connResult, syncJobs, auditLogs] = await Promise.all([
      listConnectionsWithSchemaStatus(ctx),
      listSyncJobsForUser(ctx, 25),
      listAuditLogsForUser(ctx, 35),
    ]);

    const connectors = listPublicConnectors(connResult.connections, ctx.isDemo);

    return ok({
      connectors,
      syncJobs,
      auditLogs,
      isDemo: ctx.isDemo,
      schemaPending: connResult.schemaPending,
      googlePickerAvailable: Boolean(
        process.env.GOOGLE_CLIENT_ID?.trim() && process.env.NEXT_PUBLIC_GOOGLE_PICKER_API_KEY?.trim()
      ),
      encryptionConfigured: Boolean(process.env.LIFEAI_ENCRYPTION_KEY?.trim()),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireAuthContext("connectors:post");
    const body = ConnectorActionSchema.parse(await req.json());

    if (body.action === "connect_demo") {
      if (!ctx.isDemo) {
        throw new ApiError(
          403,
          "DEMO_FIXTURE_FORBIDDEN",
          "Simulated fixture connections are only allowed in Demo Mode. Use OAuth sign-in for live accounts."
        );
      }
      const connection = await connectDemoConnector(
        ctx,
        body.providerId as ConnectorProviderId
      );
      const syncResult = await runConnectorSync({
        ctx,
        providerId: body.providerId as ConnectorProviderId,
        triggerType: "manual",
      });
      await persistDemoSyncCookie(ctx);
      return ok({
        connection: syncResult.connection ?? connection,
        job: syncResult.job,
      });
    }

    if (body.action === "disconnect") {
      const result = await disconnectConnector(
        ctx,
        body.providerId as ConnectorProviderId,
        body.retention
      );
      await persistDemoSyncCookie(ctx);
      return ok(result);
    }

    if (body.action === "update_settings") {
      const updated = await updateConnectorSettings(
        ctx,
        body.providerId as ConnectorProviderId,
        {
          syncMode: body.syncMode,
          autoSyncEnabled: body.autoSyncEnabled,
          syncIntervalMinutes: body.syncIntervalMinutes,
          allowAiAccess: body.allowAiAccess,
          selectedResources: body.selectedResources,
          retentionPolicy: body.retentionPolicy,
        }
      );
      await persistDemoSyncCookie(ctx);
      return ok({ connection: updated });
    }

    if (body.action === "sync_now") {
      const result = await runConnectorSync({
        ctx,
        providerId: body.providerId as ConnectorProviderId,
        triggerType: "manual",
        exportAcademicToCalendar: body.exportAcademicToCalendar,
      });
      await persistDemoSyncCookie(ctx);
      return ok(result);
    }

    if (body.action === "export_sheet") {
      const sheet = await exportSummarySheetToDrive(ctx, body.reportKind);
      await persistDemoSyncCookie(ctx);
      return ok({ sheet });
    }

    throw new ApiError(400, "UNSUPPORTED_ACTION", "Unsupported connector action.");
  } catch (err) {
    return handleApiError(err);
  }
}
