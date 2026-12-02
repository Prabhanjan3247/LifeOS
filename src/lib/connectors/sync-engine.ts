import crypto from "node:crypto";
import type { AuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { decryptSecret, encryptSecret, redactSecrets } from "@/lib/security/crypto";
import { CONNECTOR_REGISTRY, getConnectorDefinition } from "@/lib/connectors/registry";
import { DEMO_MOCK_CONNECTORS } from "@/lib/connectors/mock-fixtures";
import { refreshAccessTokenIfNeeded, revokeProviderTokens } from "@/lib/connectors/oauth";
import {
  createGoogleCalendarEvent,
  createLifeOsGoogleCalendar,
  exportCsvAsGoogleSheet,
  listGoogleCalendarEvents,
  listGoogleCalendars,
  listGoogleTaskLists,
  listGoogleTasks,
  readGoogleDriveDocumentContent,
  searchGmailMessages,
  searchGoogleDriveFiles,
} from "@/lib/connectors/providers/google";
import {
  getGitHubRepositoryReadme,
  listGitHubRepositories,
  listGitHubRepositoryIssues,
} from "@/lib/connectors/providers/github";
import type {
  ConnectorProviderId,
  ConnectorResourceSelection,
  ConnectorSyncMode,
  IntegrationAuditLog,
  IntegrationConnection,
  IntegrationCredentialRecord,
  IntegrationExternalMapping,
  IntegrationSyncCursor,
  IntegrationSyncJob,
} from "@/lib/connectors/types";
import type { ApprovalRequest, CalendarEvent, KnowledgeNote, PortfolioProject, TaskItem } from "@/types/lifeos";

function stableChecksum(value: unknown): string {
  return crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 24);
}

function nowIso(): string {
  return new Date().toISOString();
}

function offsetIso(daysOffset: number, hour = 10, durationHours = 1): { start: string; end: string } {
  const base = new Date();
  base.setUTCDate(base.getUTCDate() + daysOffset);
  base.setUTCHours(hour - 5, 30, 0, 0); // Approx Asia/Kolkata wall clock in ISO
  const end = new Date(base.getTime() + Math.round(durationHours * 3600_000));
  return { start: base.toISOString(), end: end.toISOString() };
}

// ============================================================================
// Repository helpers (Demo Store + Supabase RLS)
// ============================================================================

export function isMissingIntegrationSchemaError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const code = String(error.code ?? "");
  const msg = String(error.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("could not find the table") ||
    msg.includes("does not exist") ||
    msg.includes("schema cache")
  );
}

export async function listConnectionsWithSchemaStatus(ctx: AuthContext): Promise<{
  connections: IntegrationConnection[];
  schemaPending: boolean;
}> {
  if (ctx.isDemo) {
    return {
      connections: getDemoStore(ctx).integrationConnections.filter(
        (c) => c.user_id === ctx.userId
      ),
      schemaPending: false,
    };
  }
  if (!ctx.supabase) return { connections: [], schemaPending: false };
  const { data, error } = await ctx.supabase
    .from("integration_connections")
    .select("*")
    .eq("user_id", ctx.userId)
    .order("updated_at", { ascending: false });
  if (error) {
    if (isMissingIntegrationSchemaError(error)) {
      return { connections: [], schemaPending: true };
    }
    throw new Error(`Failed loading connections: ${error.message}`);
  }
  return { connections: (data ?? []) as IntegrationConnection[], schemaPending: false };
}

export async function listConnectionsForUser(ctx: AuthContext): Promise<IntegrationConnection[]> {
  const { connections } = await listConnectionsWithSchemaStatus(ctx);
  return connections;
}

export async function getConnectionByProvider(
  ctx: AuthContext,
  providerId: ConnectorProviderId
): Promise<IntegrationConnection | null> {
  const all = await listConnectionsForUser(ctx);
  return all.find((c) => c.provider_id === providerId) ?? null;
}

export async function listSyncJobsForUser(ctx: AuthContext, limit = 30): Promise<IntegrationSyncJob[]> {
  if (ctx.isDemo) {
    return [...getDemoStore(ctx).integrationSyncJobs]
      .filter((j) => j.user_id === ctx.userId)
      .sort((a, b) => b.started_at.localeCompare(a.started_at))
      .slice(0, limit);
  }
  if (!ctx.supabase) return [];
  const { data, error } = await ctx.supabase
    .from("integration_sync_jobs")
    .select("*")
    .eq("user_id", ctx.userId)
    .order("started_at", { ascending: false })
    .limit(limit);
  if (error) {
    if (isMissingIntegrationSchemaError(error)) return [];
    throw new Error(`Failed loading sync jobs: ${error.message}`);
  }
  return (data ?? []) as IntegrationSyncJob[];
}

export async function listAuditLogsForUser(ctx: AuthContext, limit = 40): Promise<IntegrationAuditLog[]> {
  if (ctx.isDemo) {
    return [...getDemoStore(ctx).integrationAuditLogs]
      .filter((l) => l.user_id === ctx.userId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, limit);
  }
  if (!ctx.supabase) return [];
  const { data, error } = await ctx.supabase
    .from("integration_audit_logs")
    .select("*")
    .eq("user_id", ctx.userId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) {
    if (isMissingIntegrationSchemaError(error)) return [];
    throw new Error(`Failed loading audit logs: ${error.message}`);
  }
  return (data ?? []) as IntegrationAuditLog[];
}

export async function appendConnectorAuditLog(
  ctx: AuthContext,
  entry: Omit<IntegrationAuditLog, "id" | "user_id" | "created_at">
): Promise<void> {
  const row: IntegrationAuditLog = {
    id: crypto.randomUUID(),
    user_id: ctx.userId,
    connection_id: entry.connection_id ?? null,
    provider_id: entry.provider_id,
    action: entry.action,
    status: entry.status,
    details: entry.details,
    created_at: nowIso(),
  };

  if (ctx.isDemo) {
    const store = getDemoStore(ctx);
    store.integrationAuditLogs.unshift(row);
    store.integrationAuditLogs = store.integrationAuditLogs.slice(0, 120);
    return;
  }
  if (!ctx.supabase) return;
  await ctx.supabase.from("integration_audit_logs").insert(row);
}

async function saveConnection(ctx: AuthContext, connection: IntegrationConnection): Promise<IntegrationConnection> {
  if (ctx.isDemo) {
    const store = getDemoStore(ctx);
    const idx = store.integrationConnections.findIndex(
      (c) => c.user_id === connection.user_id && c.provider_id === connection.provider_id
    );
    if (idx >= 0) store.integrationConnections[idx] = connection;
    else store.integrationConnections.push(connection);
    return connection;
  }
  if (!ctx.supabase) throw new Error("Supabase client missing");
  const { data, error } = await ctx.supabase
    .from("integration_connections")
    .upsert(connection, { onConflict: "user_id,provider_id" })
    .select("*")
    .single();
  if (error) {
    if (isMissingIntegrationSchemaError(error)) {
      throw new Error(
        "Database migration supabase/migrations/0008_lifeos_connected_apps.sql has not been applied to Supabase yet."
      );
    }
    throw new Error(`Failed saving connection: ${error.message}`);
  }
  return data as IntegrationConnection;
}

async function getCredentialForConnection(
  ctx: AuthContext,
  connectionId: string
): Promise<IntegrationCredentialRecord | null> {
  if (ctx.isDemo) {
    return (
      getDemoStore(ctx).integrationCredentials.find(
        (c) => c.connection_id === connectionId && c.user_id === ctx.userId
      ) ?? null
    );
  }
  if (!ctx.supabase) return null;
  const { data } = await ctx.supabase
    .from("integration_credentials")
    .select("*")
    .eq("connection_id", connectionId)
    .eq("user_id", ctx.userId)
    .maybeSingle();
  return (data as IntegrationCredentialRecord | null) ?? null;
}

async function saveCredentialRecord(
  ctx: AuthContext,
  cred: IntegrationCredentialRecord
): Promise<void> {
  if (ctx.isDemo) {
    const store = getDemoStore(ctx);
    const idx = store.integrationCredentials.findIndex((c) => c.connection_id === cred.connection_id);
    if (idx >= 0) store.integrationCredentials[idx] = cred;
    else store.integrationCredentials.push(cred);
    return;
  }
  if (!ctx.supabase) throw new Error("Supabase client missing");
  const { error } = await ctx.supabase
    .from("integration_credentials")
    .upsert(cred, { onConflict: "connection_id" });
  if (error) throw new Error(`Failed saving encrypted credential: ${error.message}`);
}

async function getSyncCursor(
  ctx: AuthContext,
  connectionId: string,
  resourceType: string,
  resourceId: string
): Promise<IntegrationSyncCursor | null> {
  if (ctx.isDemo) {
    return (
      getDemoStore(ctx).integrationSyncCursors.find(
        (c) =>
          c.connection_id === connectionId &&
          c.resource_type === resourceType &&
          c.resource_id === resourceId
      ) ?? null
    );
  }
  if (!ctx.supabase) return null;
  const { data } = await ctx.supabase
    .from("integration_sync_cursors")
    .select("*")
    .eq("connection_id", connectionId)
    .eq("resource_type", resourceType)
    .eq("resource_id", resourceId)
    .maybeSingle();
  return (data as IntegrationSyncCursor | null) ?? null;
}

async function saveSyncCursor(ctx: AuthContext, cursor: IntegrationSyncCursor): Promise<void> {
  if (ctx.isDemo) {
    const store = getDemoStore(ctx);
    const idx = store.integrationSyncCursors.findIndex(
      (c) =>
        c.connection_id === cursor.connection_id &&
        c.resource_type === cursor.resource_type &&
        c.resource_id === cursor.resource_id
    );
    if (idx >= 0) store.integrationSyncCursors[idx] = cursor;
    else store.integrationSyncCursors.push(cursor);
    return;
  }
  if (!ctx.supabase) return;
  await ctx.supabase
    .from("integration_sync_cursors")
    .upsert(cursor, { onConflict: "connection_id,resource_type,resource_id" });
}

async function listExternalMappings(
  ctx: AuthContext,
  connectionId: string
): Promise<IntegrationExternalMapping[]> {
  if (ctx.isDemo) {
    return getDemoStore(ctx).integrationExternalMappings.filter(
      (m) => m.connection_id === connectionId && m.user_id === ctx.userId
    );
  }
  if (!ctx.supabase) return [];
  const { data } = await ctx.supabase
    .from("integration_external_mappings")
    .select("*")
    .eq("connection_id", connectionId)
    .eq("user_id", ctx.userId);
  return (data ?? []) as IntegrationExternalMapping[];
}

async function saveExternalMapping(
  ctx: AuthContext,
  mapping: IntegrationExternalMapping
): Promise<void> {
  if (ctx.isDemo) {
    const store = getDemoStore(ctx);
    const idx = store.integrationExternalMappings.findIndex(
      (m) =>
        m.user_id === mapping.user_id &&
        m.provider_id === mapping.provider_id &&
        m.external_type === mapping.external_type &&
        m.external_id === mapping.external_id
    );
    if (idx >= 0) store.integrationExternalMappings[idx] = mapping;
    else store.integrationExternalMappings.push(mapping);
    return;
  }
  if (!ctx.supabase) return;
  await ctx.supabase
    .from("integration_external_mappings")
    .upsert(mapping, { onConflict: "user_id,provider_id,external_type,external_id" });
}

async function saveSyncJob(ctx: AuthContext, job: IntegrationSyncJob): Promise<void> {
  if (ctx.isDemo) {
    const store = getDemoStore(ctx);
    const idx = store.integrationSyncJobs.findIndex((j) => j.id === job.id);
    if (idx >= 0) store.integrationSyncJobs[idx] = job;
    else store.integrationSyncJobs.unshift(job);
    return;
  }
  if (!ctx.supabase) return;
  await ctx.supabase.from("integration_sync_jobs").upsert(job, { onConflict: "id" });
}

// ============================================================================
// Connect / OAuth Upsert / Settings / Disconnect
// ============================================================================

export async function connectDemoConnector(
  ctx: AuthContext,
  providerId: ConnectorProviderId
): Promise<IntegrationConnection> {
  if (!ctx.isDemo) {
    throw new Error("Mock connector fixtures are restricted to Demo Mode sessions.");
  }
  const def = getConnectorDefinition(providerId);
  if (!def || !def.implemented) {
    throw new Error(`Connector ${providerId} is not yet available.`);
  }
  const fixture = DEMO_MOCK_CONNECTORS[providerId];
  const existing = await getConnectionByProvider(ctx, providerId);
  const now = nowIso();
  const conn: IntegrationConnection = {
    id: existing?.id ?? crypto.randomUUID(),
    user_id: ctx.userId,
    provider_id: providerId,
    status: "connected",
    account_email: fixture?.accountEmail ?? "demo@lifeos.app",
    account_name: fixture?.accountName ?? `${def.name} (Demo)`,
    account_avatar_url: "",
    external_account_id: `demo-${providerId}`,
    granted_scopes: def.availablePermissions.filter((p) => p.defaultSelected).map((p) => p.scope),
    sync_mode: existing?.sync_mode ?? def.defaultSyncMode,
    auto_sync_enabled: existing?.auto_sync_enabled ?? true,
    sync_interval_minutes: existing?.sync_interval_minutes ?? 60,
    allow_ai_access: existing?.allow_ai_access ?? true,
    selected_resources: fixture?.resources.map((r) => ({ ...r })) ?? [],
    retention_policy: existing?.retention_policy ?? "keep_on_disconnect",
    last_synced_at: existing?.last_synced_at ?? null,
    last_error: null,
    expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    metadata: { demoFixture: true },
    created_at: existing?.created_at ?? now,
    updated_at: now,
  };
  await saveConnection(ctx, conn);
  await appendConnectorAuditLog(ctx, {
    connection_id: conn.id,
    provider_id: providerId,
    action: "demo_connected",
    status: "success",
    details: { accountEmail: conn.account_email, scopes: conn.granted_scopes },
  });
  return conn;
}

export async function upsertOAuthConnection(
  ctx: AuthContext,
  params: {
    providerId: ConnectorProviderId;
    accessToken: string;
    refreshToken?: string;
    expiresIn?: number;
    tokenType?: string;
    scope: string;
    accountEmail: string;
    accountName: string;
    accountAvatarUrl?: string;
    externalAccountId: string;
    initialResources?: ConnectorResourceSelection[];
  }
): Promise<IntegrationConnection> {
  if (ctx.isDemo) {
    throw new Error("Real OAuth tokens cannot be stored inside Demo Mode.");
  }
  const def = getConnectorDefinition(params.providerId);
  if (!def) throw new Error(`Unknown connector: ${params.providerId}`);
  const existing = await getConnectionByProvider(ctx, params.providerId);
  const now = nowIso();
  const expiresAt = params.expiresIn
    ? new Date(Date.now() + params.expiresIn * 1000).toISOString()
    : null;

  const grantedScopes = params.scope
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const conn: IntegrationConnection = {
    id: existing?.id ?? crypto.randomUUID(),
    user_id: ctx.userId,
    provider_id: params.providerId,
    status: "connected",
    account_email: params.accountEmail,
    account_name: params.accountName,
    account_avatar_url: params.accountAvatarUrl ?? "",
    external_account_id: params.externalAccountId,
    granted_scopes: grantedScopes,
    sync_mode: existing?.sync_mode ?? def.defaultSyncMode,
    auto_sync_enabled: existing?.auto_sync_enabled ?? true,
    sync_interval_minutes: existing?.sync_interval_minutes ?? 60,
    allow_ai_access: existing?.allow_ai_access ?? true,
    selected_resources:
      params.initialResources && params.initialResources.length > 0
        ? params.initialResources
        : existing?.selected_resources ?? [],
    retention_policy: existing?.retention_policy ?? "keep_on_disconnect",
    last_synced_at: existing?.last_synced_at ?? null,
    last_error: null,
    expires_at: expiresAt,
    metadata: { connectedVia: "oauth_pkce" },
    created_at: existing?.created_at ?? now,
    updated_at: now,
  };
  const saved = await saveConnection(ctx, conn);

  const encryptedAccess = encryptSecret(params.accessToken);
  const existingCred = await getCredentialForConnection(ctx, saved.id);
  const encryptedRefresh = params.refreshToken
    ? encryptSecret(params.refreshToken)
    : existingCred?.encrypted_refresh_token ?? null;

  await saveCredentialRecord(ctx, {
    id: existingCred?.id ?? crypto.randomUUID(),
    user_id: ctx.userId,
    connection_id: saved.id,
    encrypted_access_token: encryptedAccess,
    encrypted_refresh_token: encryptedRefresh,
    token_type: params.tokenType ?? "Bearer",
    scope: params.scope,
    expires_at: expiresAt,
    created_at: existingCred?.created_at ?? now,
    updated_at: now,
  });

  await appendConnectorAuditLog(ctx, {
    connection_id: saved.id,
    provider_id: params.providerId,
    action: "oauth_connected",
    status: "success",
    details: { accountEmail: saved.account_email, scopeCount: grantedScopes.length },
  });

  return saved;
}

export async function updateConnectorSettings(
  ctx: AuthContext,
  providerId: ConnectorProviderId,
  updates: {
    syncMode?: ConnectorSyncMode;
    autoSyncEnabled?: boolean;
    syncIntervalMinutes?: number;
    allowAiAccess?: boolean;
    selectedResources?: ConnectorResourceSelection[];
    retentionPolicy?: "keep_on_disconnect" | "remove_imported_on_disconnect";
  }
): Promise<IntegrationConnection> {
  const existing = await getConnectionByProvider(ctx, providerId);
  if (!existing) throw new Error(`Connector ${providerId} is not connected.`);

  const def = getConnectorDefinition(providerId);
  if (updates.syncMode && def && !def.supportedSyncModes.includes(updates.syncMode)) {
    throw new Error(`Sync mode ${updates.syncMode} is not supported by ${def.name}.`);
  }

  const next: IntegrationConnection = {
    ...existing,
    sync_mode: updates.syncMode ?? existing.sync_mode,
    auto_sync_enabled: updates.autoSyncEnabled ?? existing.auto_sync_enabled,
    sync_interval_minutes: updates.syncIntervalMinutes ?? existing.sync_interval_minutes,
    allow_ai_access: updates.allowAiAccess ?? existing.allow_ai_access,
    selected_resources: updates.selectedResources ?? existing.selected_resources,
    retention_policy: updates.retentionPolicy ?? existing.retention_policy,
    updated_at: nowIso(),
  };

  const saved = await saveConnection(ctx, next);
  await appendConnectorAuditLog(ctx, {
    connection_id: saved.id,
    provider_id: providerId,
    action: "permissions_updated",
    status: "success",
    details: {
      sync_mode: saved.sync_mode,
      allow_ai_access: saved.allow_ai_access,
      auto_sync_enabled: saved.auto_sync_enabled,
    },
  });
  return saved;
}

export async function disconnectConnector(
  ctx: AuthContext,
  providerId: ConnectorProviderId,
  retention: "keep_on_disconnect" | "remove_imported_on_disconnect" = "keep_on_disconnect"
): Promise<{
  disconnected: boolean;
  revokedUpstream: boolean;
  removedImportedCount: number;
}> {
  const existing = await getConnectionByProvider(ctx, providerId);
  if (!existing) {
    return { disconnected: false, revokedUpstream: false, removedImportedCount: 0 };
  }

  let revokedUpstream = false;
  if (!ctx.isDemo) {
    const cred = await getCredentialForConnection(ctx, existing.id);
    if (cred) {
      await revokeProviderTokens(existing, cred);
      revokedUpstream = true;
    }
    await ctx.supabase
      ?.from("integration_credentials")
      .delete()
      .eq("connection_id", existing.id)
      .eq("user_id", ctx.userId);
  } else {
    const store = getDemoStore(ctx);
    store.integrationCredentials = store.integrationCredentials.filter(
      (c) => c.connection_id !== existing.id
    );
  }

  let removedImportedCount = 0;
  if (retention === "remove_imported_on_disconnect") {
    const mappings = await listExternalMappings(ctx, existing.id);
    if (ctx.isDemo) {
      const store = getDemoStore(ctx);
      for (const map of mappings) {
        if (map.local_table === "calendar_events") {
          const before = store.calendarEvents.length;
          store.calendarEvents = store.calendarEvents.filter((e) => e.id !== map.local_id);
          if (store.calendarEvents.length < before) removedImportedCount += 1;
        } else if (map.local_table === "tasks") {
          const before = store.tasks.length;
          store.tasks = store.tasks.filter((t) => t.id !== map.local_id);
          if (store.tasks.length < before) removedImportedCount += 1;
        } else if (map.local_table === "knowledge_notes") {
          const before = store.notes.length;
          store.notes = store.notes.filter((n) => n.id !== map.local_id);
          if (store.notes.length < before) removedImportedCount += 1;
        } else if (map.local_table === "portfolio_projects") {
          const before = store.portfolioProjects.length;
          store.portfolioProjects = store.portfolioProjects.filter((p) => p.id !== map.local_id);
          if (store.portfolioProjects.length < before) removedImportedCount += 1;
        } else if (map.local_table === "approval_requests") {
          const before = store.approvalRequests.length;
          store.approvalRequests = store.approvalRequests.filter(
            (a) => a.id !== map.local_id || a.status !== "pending"
          );
          if (store.approvalRequests.length < before) removedImportedCount += 1;
        }
      }
      store.integrationExternalMappings = store.integrationExternalMappings.filter(
        (m) => m.connection_id !== existing.id
      );
      store.integrationSyncCursors = store.integrationSyncCursors.filter(
        (c) => c.connection_id !== existing.id
      );
    } else if (ctx.supabase) {
      const byTable = new Map<string, string[]>();
      for (const m of mappings) {
        const list = byTable.get(m.local_table) ?? [];
        list.push(m.local_id);
        byTable.set(m.local_table, list);
      }
      for (const [table, ids] of byTable.entries()) {
        if (ids.length === 0) continue;
        const { count } = await ctx.supabase
          .from(table)
          .delete({ count: "exact" })
          .eq("user_id", ctx.userId)
          .in("id", ids);
        removedImportedCount += count ?? ids.length;
      }
      await ctx.supabase
        .from("integration_external_mappings")
        .delete()
        .eq("connection_id", existing.id)
        .eq("user_id", ctx.userId);
      await ctx.supabase
        .from("integration_sync_cursors")
        .delete()
        .eq("connection_id", existing.id)
        .eq("user_id", ctx.userId);
    }
  }

  await saveConnection(ctx, {
    ...existing,
    status: "disconnected",
    retention_policy: retention,
    auto_sync_enabled: false,
    updated_at: nowIso(),
  });

  await appendConnectorAuditLog(ctx, {
    connection_id: existing.id,
    provider_id: providerId,
    action: "disconnected",
    status: "success",
    details: { retention, revokedUpstream, removedImportedCount },
  });

  return { disconnected: true, revokedUpstream, removedImportedCount };
}

// ============================================================================
// Validated Access Token Retrieval (Authenticated mode only)
// ============================================================================

export async function getValidConnectorAccessToken(
  ctx: AuthContext,
  connection: IntegrationConnection
): Promise<string | null> {
  if (ctx.isDemo) return null;
  const cred = await getCredentialForConnection(ctx, connection.id);
  if (!cred) return null;

  return refreshAccessTokenIfNeeded({
    connection,
    credential: cred,
    onRefreshed: async (nextCred) => {
      const nextExpiresAt = nextCred.expiresAt ?? cred.expires_at ?? null;
      await saveCredentialRecord(ctx, {
        ...cred,
        encrypted_access_token: nextCred.encryptedAccessToken,
        encrypted_refresh_token: cred.encrypted_refresh_token ?? null,
        expires_at: nextExpiresAt,
        updated_at: nowIso(),
      });
      await saveConnection(ctx, {
        ...connection,
        expires_at: nextExpiresAt,
        status: "connected",
        last_error: null,
        updated_at: nowIso(),
      });
    },
    onRevoked: async (reason) => {
      await saveConnection(ctx, {
        ...connection,
        status: "expired",
        last_error: redactSecrets(reason),
        updated_at: nowIso(),
      });
      await appendConnectorAuditLog(ctx, {
        connection_id: connection.id,
        provider_id: connection.provider_id,
        action: "token_refresh_failed",
        status: "error",
        details: { reason: redactSecrets(reason) },
      });
    },
  });
}

// ============================================================================
// Local Entity Idempotent Upsert Helpers
// ============================================================================

async function upsertCalendarEventFromConnector(
  ctx: AuthContext,
  connection: IntegrationConnection,
  existingMapping: IntegrationExternalMapping | undefined,
  externalId: string,
  payload: Omit<CalendarEvent, "id" | "user_id">,
  externalUpdatedAt?: string | null
): Promise<"created" | "updated" | "skipped"> {
  const checksum = stableChecksum(payload);
  if (existingMapping && existingMapping.checksum === checksum) {
    return "skipped";
  }
  const now = nowIso();

  if (ctx.isDemo) {
    const store = getDemoStore(ctx);
    if (existingMapping) {
      const idx = store.calendarEvents.findIndex((e) => e.id === existingMapping.local_id);
      if (idx >= 0) {
        store.calendarEvents[idx] = { ...store.calendarEvents[idx], ...payload };
        await saveExternalMapping(ctx, {
          ...existingMapping,
          checksum,
          external_updated_at: externalUpdatedAt ?? now,
          updated_at: now,
        });
        return "updated";
      }
    }
    const id = crypto.randomUUID();
    store.calendarEvents.push({ id, user_id: ctx.userId, ...payload });
    await saveExternalMapping(ctx, {
      id: existingMapping?.id ?? crypto.randomUUID(),
      user_id: ctx.userId,
      connection_id: connection.id,
      provider_id: connection.provider_id,
      external_id: externalId,
      external_type: "calendar_event",
      local_table: "calendar_events",
      local_id: id,
      external_updated_at: externalUpdatedAt ?? now,
      checksum,
      metadata: {},
      created_at: existingMapping?.created_at ?? now,
      updated_at: now,
    });
    return "created";
  }

  if (!ctx.supabase) return "skipped";
  if (existingMapping) {
    const { data, error } = await ctx.supabase
      .from("calendar_events")
      .update(payload)
      .eq("id", existingMapping.local_id)
      .eq("user_id", ctx.userId)
      .select("id")
      .maybeSingle();
    if (!error && data) {
      await saveExternalMapping(ctx, {
        ...existingMapping,
        checksum,
        external_updated_at: externalUpdatedAt ?? now,
        updated_at: now,
      });
      return "updated";
    }
  }
  const id = crypto.randomUUID();
  const { error } = await ctx.supabase
    .from("calendar_events")
    .insert({ id, user_id: ctx.userId, ...payload });
  if (error) throw new Error(`Failed creating synced calendar event: ${error.message}`);
  await saveExternalMapping(ctx, {
    id: existingMapping?.id ?? crypto.randomUUID(),
    user_id: ctx.userId,
    connection_id: connection.id,
    provider_id: connection.provider_id,
    external_id: externalId,
    external_type: "calendar_event",
    local_table: "calendar_events",
    local_id: id,
    external_updated_at: externalUpdatedAt ?? now,
    checksum,
    metadata: {},
    created_at: existingMapping?.created_at ?? now,
    updated_at: now,
  });
  return "created";
}

async function upsertTaskFromConnector(
  ctx: AuthContext,
  connection: IntegrationConnection,
  existingMapping: IntegrationExternalMapping | undefined,
  externalId: string,
  externalType: string,
  payload: Omit<TaskItem, "id" | "user_id" | "created_at">,
  externalUpdatedAt?: string | null
): Promise<"created" | "updated" | "skipped"> {
  const checksum = stableChecksum(payload);
  if (existingMapping && existingMapping.checksum === checksum) return "skipped";
  const now = nowIso();

  if (ctx.isDemo) {
    const store = getDemoStore(ctx);
    if (existingMapping) {
      const idx = store.tasks.findIndex((t) => t.id === existingMapping.local_id);
      if (idx >= 0) {
        store.tasks[idx] = { ...store.tasks[idx], ...payload };
        await saveExternalMapping(ctx, {
          ...existingMapping,
          checksum,
          external_updated_at: externalUpdatedAt ?? now,
          updated_at: now,
        });
        return "updated";
      }
    }
    const id = crypto.randomUUID();
    store.tasks.push({ id, user_id: ctx.userId, ...payload, created_at: now });
    await saveExternalMapping(ctx, {
      id: existingMapping?.id ?? crypto.randomUUID(),
      user_id: ctx.userId,
      connection_id: connection.id,
      provider_id: connection.provider_id,
      external_id: externalId,
      external_type: externalType,
      local_table: "tasks",
      local_id: id,
      external_updated_at: externalUpdatedAt ?? now,
      checksum,
      metadata: {},
      created_at: existingMapping?.created_at ?? now,
      updated_at: now,
    });
    return "created";
  }

  if (!ctx.supabase) return "skipped";
  if (existingMapping) {
    const { data, error } = await ctx.supabase
      .from("tasks")
      .update(payload)
      .eq("id", existingMapping.local_id)
      .eq("user_id", ctx.userId)
      .select("id")
      .maybeSingle();
    if (!error && data) {
      await saveExternalMapping(ctx, {
        ...existingMapping,
        checksum,
        external_updated_at: externalUpdatedAt ?? now,
        updated_at: now,
      });
      return "updated";
    }
  }
  const id = crypto.randomUUID();
  const { error } = await ctx.supabase
    .from("tasks")
    .insert({ id, user_id: ctx.userId, ...payload, created_at: now });
  if (error) throw new Error(`Failed creating synced task: ${error.message}`);
  await saveExternalMapping(ctx, {
    id: existingMapping?.id ?? crypto.randomUUID(),
    user_id: ctx.userId,
    connection_id: connection.id,
    provider_id: connection.provider_id,
    external_id: externalId,
    external_type: externalType,
    local_table: "tasks",
    local_id: id,
    external_updated_at: externalUpdatedAt ?? now,
    checksum,
    metadata: {},
    created_at: existingMapping?.created_at ?? now,
    updated_at: now,
  });
  return "created";
}

async function upsertNoteFromConnector(
  ctx: AuthContext,
  connection: IntegrationConnection,
  existingMapping: IntegrationExternalMapping | undefined,
  externalId: string,
  payload: Omit<KnowledgeNote, "id" | "user_id">,
  externalUpdatedAt?: string | null
): Promise<"created" | "updated" | "skipped"> {
  const checksum = stableChecksum({ title: payload.title, content_md: payload.content_md, folder: payload.folder });
  if (existingMapping && existingMapping.checksum === checksum) return "skipped";
  const now = nowIso();

  if (ctx.isDemo) {
    const store = getDemoStore(ctx);
    if (existingMapping) {
      const idx = store.notes.findIndex((n) => n.id === existingMapping.local_id);
      if (idx >= 0) {
        store.notes[idx] = { ...store.notes[idx], ...payload };
        await saveExternalMapping(ctx, {
          ...existingMapping,
          checksum,
          external_updated_at: externalUpdatedAt ?? now,
          updated_at: now,
        });
        return "updated";
      }
    }
    const id = crypto.randomUUID();
    store.notes.push({ id, user_id: ctx.userId, ...payload });
    await saveExternalMapping(ctx, {
      id: existingMapping?.id ?? crypto.randomUUID(),
      user_id: ctx.userId,
      connection_id: connection.id,
      provider_id: connection.provider_id,
      external_id: externalId,
      external_type: "drive_file",
      local_table: "knowledge_notes",
      local_id: id,
      external_updated_at: externalUpdatedAt ?? now,
      checksum,
      metadata: {},
      created_at: existingMapping?.created_at ?? now,
      updated_at: now,
    });
    return "created";
  }

  if (!ctx.supabase) return "skipped";
  if (existingMapping) {
    const { data, error } = await ctx.supabase
      .from("knowledge_notes")
      .update(payload)
      .eq("id", existingMapping.local_id)
      .eq("user_id", ctx.userId)
      .select("id")
      .maybeSingle();
    if (!error && data) {
      await saveExternalMapping(ctx, {
        ...existingMapping,
        checksum,
        external_updated_at: externalUpdatedAt ?? now,
        updated_at: now,
      });
      return "updated";
    }
  }
  const id = crypto.randomUUID();
  const { error } = await ctx.supabase
    .from("knowledge_notes")
    .insert({ id, user_id: ctx.userId, ...payload });
  if (error) throw new Error(`Failed creating synced note: ${error.message}`);
  await saveExternalMapping(ctx, {
    id: existingMapping?.id ?? crypto.randomUUID(),
    user_id: ctx.userId,
    connection_id: connection.id,
    provider_id: connection.provider_id,
    external_id: externalId,
    external_type: "drive_file",
    local_table: "knowledge_notes",
    local_id: id,
    external_updated_at: externalUpdatedAt ?? now,
    checksum,
    metadata: {},
    created_at: existingMapping?.created_at ?? now,
    updated_at: now,
  });
  return "created";
}

async function upsertPortfolioProjectFromConnector(
  ctx: AuthContext,
  connection: IntegrationConnection,
  existingMapping: IntegrationExternalMapping | undefined,
  externalId: string,
  payload: Omit<PortfolioProject, "id" | "user_id">,
  externalUpdatedAt?: string | null
): Promise<"created" | "updated" | "skipped"> {
  const checksum = stableChecksum(payload);
  if (existingMapping && existingMapping.checksum === checksum) return "skipped";
  const now = nowIso();

  if (ctx.isDemo) {
    const store = getDemoStore(ctx);
    if (existingMapping) {
      const idx = store.portfolioProjects.findIndex((p) => p.id === existingMapping.local_id);
      if (idx >= 0) {
        store.portfolioProjects[idx] = { ...store.portfolioProjects[idx], ...payload };
        await saveExternalMapping(ctx, {
          ...existingMapping,
          checksum,
          external_updated_at: externalUpdatedAt ?? now,
          updated_at: now,
        });
        return "updated";
      }
    }
    const id = crypto.randomUUID();
    store.portfolioProjects.push({ id, user_id: ctx.userId, ...payload });
    await saveExternalMapping(ctx, {
      id: existingMapping?.id ?? crypto.randomUUID(),
      user_id: ctx.userId,
      connection_id: connection.id,
      provider_id: connection.provider_id,
      external_id: externalId,
      external_type: "github_repo",
      local_table: "portfolio_projects",
      local_id: id,
      external_updated_at: externalUpdatedAt ?? now,
      checksum,
      metadata: {},
      created_at: existingMapping?.created_at ?? now,
      updated_at: now,
    });
    return "created";
  }

  if (!ctx.supabase) return "skipped";
  if (existingMapping) {
    const { data, error } = await ctx.supabase
      .from("portfolio_projects")
      .update(payload)
      .eq("id", existingMapping.local_id)
      .eq("user_id", ctx.userId)
      .select("id")
      .maybeSingle();
    if (!error && data) {
      await saveExternalMapping(ctx, {
        ...existingMapping,
        checksum,
        external_updated_at: externalUpdatedAt ?? now,
        updated_at: now,
      });
      return "updated";
    }
  }
  const id = crypto.randomUUID();
  const { error } = await ctx.supabase
    .from("portfolio_projects")
    .insert({ id, user_id: ctx.userId, ...payload });
  if (error) throw new Error(`Failed creating synced portfolio project: ${error.message}`);
  await saveExternalMapping(ctx, {
    id: existingMapping?.id ?? crypto.randomUUID(),
    user_id: ctx.userId,
    connection_id: connection.id,
    provider_id: connection.provider_id,
    external_id: externalId,
    external_type: "github_repo",
    local_table: "portfolio_projects",
    local_id: id,
    external_updated_at: externalUpdatedAt ?? now,
    checksum,
    metadata: {},
    created_at: existingMapping?.created_at ?? now,
    updated_at: now,
  });
  return "created";
}

async function upsertPendingApprovalFromConnector(
  ctx: AuthContext,
  connection: IntegrationConnection,
  existingMapping: IntegrationExternalMapping | undefined,
  externalId: string,
  proposal: {
    action_type: string;
    title: string;
    summary: string;
    payload: Record<string, unknown>;
  }
): Promise<"created" | "skipped"> {
  if (existingMapping) return "skipped";
  const now = nowIso();
  const approvalId = crypto.randomUUID();
  const idempotencyKey = `conn:${connection.provider_id}:${externalId}`;

  const row: ApprovalRequest = {
    id: approvalId,
    user_id: ctx.userId,
    source: "life_ai",
    action_type: proposal.action_type,
    title: proposal.title,
    summary: proposal.summary,
    payload: proposal.payload,
    proposed_links: [],
    status: "pending",
    idempotency_key: idempotencyKey,
    created_at: now,
  };

  if (ctx.isDemo) {
    const store = getDemoStore(ctx);
    if (store.approvalRequests.some((a) => a.idempotency_key === idempotencyKey)) {
      return "skipped";
    }
    store.approvalRequests.unshift(row);
  } else if (ctx.supabase) {
    const { data: existing } = await ctx.supabase
      .from("approval_requests")
      .select("id")
      .eq("user_id", ctx.userId)
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    if (existing) return "skipped";
    const { error } = await ctx.supabase.from("approval_requests").insert(row);
    if (error) throw new Error(`Failed staging connector proposal: ${error.message}`);
  }

  await saveExternalMapping(ctx, {
    id: crypto.randomUUID(),
    user_id: ctx.userId,
    connection_id: connection.id,
    provider_id: connection.provider_id,
    external_id: externalId,
    external_type: "gmail_proposal",
    local_table: "approval_requests",
    local_id: approvalId,
    external_updated_at: now,
    checksum: stableChecksum(proposal),
    metadata: {},
    created_at: now,
    updated_at: now,
  });

  return "created";
}

// ============================================================================
// Reusable Sync Runner
// ============================================================================

export async function runConnectorSync(params: {
  ctx: AuthContext;
  providerId: ConnectorProviderId;
  triggerType: "manual" | "cron" | "webhook" | "ai";
  exportAcademicToCalendar?: boolean;
}): Promise<{
  job: IntegrationSyncJob;
  connection: IntegrationConnection;
  exportedCount: number;
}> {
  const { ctx, providerId, triggerType, exportAcademicToCalendar } = params;
  const conn = await getConnectionByProvider(ctx, providerId);
  if (!conn || conn.status === "disconnected") {
    throw new Error(`${providerId} is not connected.`);
  }

  const startedAt = nowIso();
  const job: IntegrationSyncJob = {
    id: crypto.randomUUID(),
    user_id: ctx.userId,
    connection_id: conn.id,
    provider_id: providerId,
    trigger_type: triggerType,
    status: "running",
    items_read: 0,
    items_created: 0,
    items_updated: 0,
    items_skipped: 0,
    conflicts_count: 0,
    error_message: null,
    summary: {},
    started_at: startedAt,
    completed_at: null,
  };
  await saveSyncJob(ctx, job);

  const mappings = await listExternalMappings(ctx, conn.id);
  const mappingByKey = new Map(mappings.map((m) => [`${m.external_type}:${m.external_id}`, m]));
  let exportedCount = 0;

  try {
    if (ctx.isDemo) {
      // Strictly isolated deterministic mock fixture sync
      const fixture = DEMO_MOCK_CONNECTORS[providerId];
      if (!fixture) throw new Error(`No demo fixture available for ${providerId}`);
      const selectedIds = new Set(
        conn.selected_resources.filter((r) => r.selected).map((r) => r.id)
      );

      if (providerId === "google_calendar") {
        if (conn.sync_mode !== "export_only") {
          for (const ev of fixture.calendarEvents) {
            job.items_read += 1;
            const { start, end } = offsetIso(ev.startOffsetDays, ev.startHour, ev.durationHours);
            const outcome = await upsertCalendarEventFromConnector(
              ctx,
              conn,
              mappingByKey.get(`calendar_event:${ev.externalId}`),
              ev.externalId,
              {
                title: ev.title,
                description: ev.description,
                start_at: start,
                end_at: end,
                all_day: false,
                location: ev.location,
                category: ev.category,
                external_provider: "google_calendar",
                external_event_id: ev.externalId,
                source: "google_calendar",
              }
            );
            if (outcome === "created") job.items_created += 1;
            else if (outcome === "updated") job.items_updated += 1;
            else job.items_skipped += 1;
          }
        }
        if (
          exportAcademicToCalendar &&
          (conn.sync_mode === "export_only" || conn.sync_mode === "two_way")
        ) {
          const academicEvents = getDemoStore(ctx).calendarEvents.filter(
            (e) => e.source === "academic_import" || e.category === "exam"
          );
          exportedCount = Math.min(academicEvents.length, 25);
        }
      } else if (providerId === "google_drive" || providerId === "google_docs_sheets") {
        for (const file of fixture.driveFiles) {
          if (selectedIds.size > 0 && !selectedIds.has(file.externalId)) continue;
          job.items_read += 1;
          const outcome = await upsertNoteFromConnector(
            ctx,
            conn,
            mappingByKey.get(`drive_file:${file.externalId}`),
            file.externalId,
            {
              title: file.title,
              content_md: `**Google Drive Source:** [${file.title}](${file.url})\n\n${file.extractedText}\n\n> ${file.summary}`,
              folder: `Google Drive / ${file.folder}`,
              tags: ["google-drive", providerId],
              linked_note_ids: [],
              is_pinned: false,
              updated_at: nowIso(),
            }
          );
          if (outcome === "created") job.items_created += 1;
          else if (outcome === "updated") job.items_updated += 1;
          else job.items_skipped += 1;
        }
      } else if (providerId === "google_tasks") {
        for (const t of fixture.tasks) {
          job.items_read += 1;
          const dueIso = offsetIso(t.dueOffsetDays, 18, 1).start;
          const outcome = await upsertTaskFromConnector(
            ctx,
            conn,
            mappingByKey.get(`google_task:${t.externalId}`),
            t.externalId,
            "google_task",
            {
              title: t.title,
              description: t.description,
              status: t.completed ? "done" : "todo",
              priority: t.priority,
              due_at: dueIso,
              estimated_minutes: 45,
              tags: ["google-tasks"],
              completed_at: t.completed ? nowIso() : null,
            }
          );
          if (outcome === "created") job.items_created += 1;
          else if (outcome === "updated") job.items_updated += 1;
          else job.items_skipped += 1;
        }
      } else if (providerId === "github") {
        for (const repo of fixture.githubRepos) {
          if (selectedIds.size > 0 && !selectedIds.has(repo.externalId)) continue;
          job.items_read += 1;
          const repoOutcome = await upsertPortfolioProjectFromConnector(
            ctx,
            conn,
            mappingByKey.get(`github_repo:${repo.externalId}`),
            repo.externalId,
            {
              title: repo.name,
              summary: `${repo.description} (${repo.stars} stars) — ${repo.readmeExcerpt.slice(0, 140)}`,
              tech_stack: [repo.language].filter(Boolean),
              repo_url: repo.url,
              live_url: "",
              highlights: [repo.readmeExcerpt],
              status: "shipped",
            }
          );
          if (repoOutcome === "created") job.items_created += 1;
          else if (repoOutcome === "updated") job.items_updated += 1;
          else job.items_skipped += 1;

          for (const issue of repo.openIssues) {
            job.items_read += 1;
            const issueOutcome = await upsertTaskFromConnector(
              ctx,
              conn,
              mappingByKey.get(`github_issue:${issue.externalId}`),
              issue.externalId,
              "github_issue",
              {
                title: `[${repo.name} #${issue.number}] ${issue.title}`,
                description: `GitHub issue synced from ${repo.fullName}: ${issue.url}`,
                status: "todo",
                priority: "high",
                due_at: offsetIso(issue.dueOffsetDays, 19, 1).start,
                estimated_minutes: 60,
                tags: ["github", repo.name.toLowerCase()],
              }
            );
            if (issueOutcome === "created") job.items_created += 1;
            else if (issueOutcome === "updated") job.items_updated += 1;
            else job.items_skipped += 1;
          }
        }
      } else if (providerId === "gmail") {
        for (const msg of fixture.gmailMessages) {
          job.items_read += 1;
          if (msg.kind === "interview" && msg.extractedCompany) {
            const out = await upsertPendingApprovalFromConnector(
              ctx,
              conn,
              mappingByKey.get(`gmail_proposal:${msg.externalId}`),
              msg.externalId,
              {
                action_type: "create_job_application",
                title: `Stage interview detected: ${msg.extractedCompany}`,
                summary: `From Gmail "${msg.subject}" — ${msg.snippet.slice(0, 120)}`,
                payload: {
                  company: msg.extractedCompany,
                  role: msg.extractedRole ?? "Software Engineer Intern",
                  stage: "interview",
                  notes: `Source email: ${msg.subject}`,
                },
              }
            );
            if (out === "created") job.items_created += 1;
            else job.items_skipped += 1;
          } else if (msg.kind === "receipt" && msg.proposedAmountMinor) {
            const out = await upsertPendingApprovalFromConnector(
              ctx,
              conn,
              mappingByKey.get(`gmail_proposal:${msg.externalId}`),
              msg.externalId,
              {
                action_type: "create_transaction",
                title: `Log email receipt: ${msg.subject.slice(0, 48)}`,
                summary: `Detected receipt from ${msg.from}`,
                payload: {
                  type: "expense",
                  amount_minor: msg.proposedAmountMinor,
                  merchant: msg.from.split("<")[0].trim(),
                  notes: msg.subject,
                },
              }
            );
            if (out === "created") job.items_created += 1;
            else job.items_skipped += 1;
          } else {
            const { start, end } = offsetIso(msg.proposedDateOffsetDays ?? 10, 9, 3);
            const out = await upsertPendingApprovalFromConnector(
              ctx,
              conn,
              mappingByKey.get(`gmail_proposal:${msg.externalId}`),
              msg.externalId,
              {
                action_type: "create_calendar_event",
                title: `Add exam from email: ${msg.subject.slice(0, 42)}`,
                summary: msg.snippet.slice(0, 140),
                payload: {
                  title: msg.subject,
                  start_at: start,
                  end_at: end,
                  category: "exam",
                },
              }
            );
            if (out === "created") job.items_created += 1;
            else job.items_skipped += 1;
          }
        }
      }
    } else {
      // Real authenticated provider sync
      const accessToken = await getValidConnectorAccessToken(ctx, conn);
      if (!accessToken) {
        throw new Error("OAuth token expired or revoked. Please reconnect this account.");
      }

      if (providerId === "google_calendar") {
        let resources = conn.selected_resources;
        if (resources.length === 0) {
          const cals = await listGoogleCalendars(accessToken);
          resources = cals.map((c) => ({
            id: c.id,
            name: c.summary,
            kind: "calendar",
            selected: Boolean(c.primary || c.summary.toLowerCase().includes("lifeos")),
          }));
        }

        const activeCalendars = resources.filter((r) => r.selected);
        if (conn.sync_mode !== "export_only") {
          for (const cal of activeCalendars.slice(0, 4)) {
            const cursor = await getSyncCursor(ctx, conn.id, "calendar", cal.id);
            const { events, nextSyncToken } = await listGoogleCalendarEvents(accessToken, {
              calendarId: cal.id,
              syncToken: cursor?.cursor_token || undefined,
              timeMin: new Date(Date.now() - 14 * 86_400_000).toISOString(),
              timeMax: new Date(Date.now() + 90 * 86_400_000).toISOString(),
            });

            for (const ev of events) {
              if (!ev.id || ev.status === "cancelled") continue;
              const startAt =
                ev.start?.dateTime ?? (ev.start?.date ? `${ev.start.date}T00:00:00Z` : null);
              const endAt =
                ev.end?.dateTime ?? (ev.end?.date ? `${ev.end.date}T23:59:59Z` : null);
              if (!startAt || !endAt) continue;

              job.items_read += 1;
              const outcome = await upsertCalendarEventFromConnector(
                ctx,
                conn,
                mappingByKey.get(`calendar_event:${ev.id}`),
                ev.id,
                {
                  title: ev.summary || "(Untitled Google Event)",
                  description: ev.description || "",
                  start_at: startAt,
                  end_at: endAt,
                  all_day: Boolean(ev.start?.date && !ev.start?.dateTime),
                  location: ev.location || "",
                  category: "general",
                  external_provider: "google_calendar",
                  external_event_id: ev.id,
                  source: "google_calendar",
                },
                ev.updated ?? null
              );
              if (outcome === "created") job.items_created += 1;
              else if (outcome === "updated") job.items_updated += 1;
              else job.items_skipped += 1;
            }

            if (nextSyncToken) {
              await saveSyncCursor(ctx, {
                id: cursor?.id ?? crypto.randomUUID(),
                user_id: ctx.userId,
                connection_id: conn.id,
                resource_type: "calendar",
                resource_id: cal.id,
                cursor_token: nextSyncToken,
                etag: "",
                last_synced_at: nowIso(),
              });
            }
          }
        }

        if (
          exportAcademicToCalendar &&
          (conn.sync_mode === "export_only" || conn.sync_mode === "two_way") &&
          ctx.supabase
        ) {
          let lifeOsCal = resources.find((r) => r.name.toLowerCase().includes("lifeos"));
          if (!lifeOsCal) {
            const createdCal = await createLifeOsGoogleCalendar(accessToken, "LifeOS Schedule");
            lifeOsCal = {
              id: createdCal.id,
              name: createdCal.summary,
              kind: "calendar",
              selected: true,
            };
            resources = [...resources, lifeOsCal];
          }
          const { data: localEvents } = await ctx.supabase
            .from("calendar_events")
            .select("id,title,description,location,start_at,end_at")
            .eq("user_id", ctx.userId)
            .in("source", ["academic_import"])
            .gte("start_at", new Date().toISOString())
            .limit(20);

          for (const localEv of localEvents ?? []) {
            const mapKey = `exported_event:${localEv.id}`;
            if (mappingByKey.has(mapKey)) continue;
            const created = await createGoogleCalendarEvent(accessToken, lifeOsCal.id, {
              summary: localEv.title,
              description: localEv.description ?? "Exported from LifeOS",
              location: localEv.location ?? "",
              startTime: localEv.start_at,
              endTime: localEv.end_at,
            });
            exportedCount += 1;
            await saveExternalMapping(ctx, {
              id: crypto.randomUUID(),
              user_id: ctx.userId,
              connection_id: conn.id,
              provider_id: "google_calendar",
              external_id: localEv.id,
              external_type: "exported_event",
              local_table: "calendar_events",
              local_id: localEv.id,
              external_updated_at: nowIso(),
              checksum: stableChecksum({ googleId: created.id }),
              metadata: { googleEventId: created.id, googleCalendarId: lifeOsCal.id },
              created_at: nowIso(),
              updated_at: nowIso(),
            });
          }
        }
        conn.selected_resources = resources;
      } else if (providerId === "google_drive" || providerId === "google_docs_sheets") {
        const files = await searchGoogleDriveFiles(accessToken, { maxResults: 12 });
        if (conn.selected_resources.length === 0) {
          conn.selected_resources = files.map((f) => ({
            id: f.id,
            name: f.name,
            kind: "file",
            selected: true,
            metadata: { mimeType: f.mimeType },
          }));
        }
        const selected = new Set(
          conn.selected_resources.filter((r) => r.selected).map((r) => r.id)
        );
        for (const f of files.slice(0, 8)) {
          if (selected.size > 0 && !selected.has(f.id)) continue;
          job.items_read += 1;
          const content = await readGoogleDriveDocumentContent(accessToken, f.id, f.mimeType);
          const outcome = await upsertNoteFromConnector(
            ctx,
            conn,
            mappingByKey.get(`drive_file:${f.id}`),
            f.id,
            {
              title: f.name,
              content_md: `${f.webViewLink ? `**Google Drive:** [${f.name}](${f.webViewLink})\n\n` : ""}${content}`,
              folder: "Google Drive",
              tags: ["google-drive", providerId],
              linked_note_ids: [],
              is_pinned: false,
              updated_at: f.modifiedTime ?? nowIso(),
            },
            f.modifiedTime ?? null
          );
          if (outcome === "created") job.items_created += 1;
          else if (outcome === "updated") job.items_updated += 1;
          else job.items_skipped += 1;
        }
      } else if (providerId === "google_tasks") {
        const lists = await listGoogleTaskLists(accessToken);
        if (conn.selected_resources.length === 0) {
          conn.selected_resources = lists.map((l, idx) => ({
            id: l.id,
            name: l.title,
            kind: "task_list",
            selected: idx < 2,
          }));
        }
        for (const tl of conn.selected_resources.filter((r) => r.selected).slice(0, 3)) {
          const tasks = await listGoogleTasks(accessToken, tl.id);
          for (const t of tasks) {
            if (!t.title) continue;
            job.items_read += 1;
            const outcome = await upsertTaskFromConnector(
              ctx,
              conn,
              mappingByKey.get(`google_task:${t.id}`),
              t.id,
              "google_task",
              {
                title: t.title,
                description: t.notes ?? "",
                status: t.status === "completed" ? "done" : "todo",
                priority: "medium",
                due_at: t.due ?? null,
                estimated_minutes: 30,
                tags: ["google-tasks", tl.name.toLowerCase()],
                completed_at: t.status === "completed" ? nowIso() : null,
              },
              t.updated ?? null
            );
            if (outcome === "created") job.items_created += 1;
            else if (outcome === "updated") job.items_updated += 1;
            else job.items_skipped += 1;
          }
        }
      } else if (providerId === "github") {
        const { repos, rateLimitRemaining } = await listGitHubRepositories(accessToken, 15);
        job.summary.rateLimitRemaining = rateLimitRemaining;
        if (conn.selected_resources.length === 0) {
          conn.selected_resources = repos.slice(0, 8).map((r) => ({
            id: String(r.id),
            name: r.full_name,
            kind: "repository",
            selected: true,
          }));
        }
        const selectedIds = new Set(
          conn.selected_resources.filter((r) => r.selected).map((r) => r.id)
        );
        for (const repo of repos) {
          if (selectedIds.size > 0 && !selectedIds.has(String(repo.id))) continue;
          job.items_read += 1;
          const readme = await getGitHubRepositoryReadme(accessToken, repo.full_name);
          const repoOut = await upsertPortfolioProjectFromConnector(
            ctx,
            conn,
            mappingByKey.get(`github_repo:${repo.id}`),
            String(repo.id),
            {
              title: repo.name,
              summary:
                repo.description ||
                (readme ? readme.slice(0, 220) : `GitHub repository ${repo.full_name}`),
              tech_stack: repo.language ? [repo.language] : [],
              repo_url: repo.html_url,
              live_url: "",
              highlights: readme ? [readme.slice(0, 320)] : [],
              status: "shipped",
            },
            repo.updated_at
          );
          if (repoOut === "created") job.items_created += 1;
          else if (repoOut === "updated") job.items_updated += 1;
          else job.items_skipped += 1;

          const issues = await listGitHubRepositoryIssues(accessToken, repo.full_name, {
            state: "open",
            maxResults: 6,
          });
          for (const issue of issues) {
            job.items_read += 1;
            const issueOut = await upsertTaskFromConnector(
              ctx,
              conn,
              mappingByKey.get(`github_issue:${issue.id}`),
              String(issue.id),
              "github_issue",
              {
                title: `[${repo.name} #${issue.number}] ${issue.title}`,
                description: `GitHub issue in ${repo.full_name}: ${issue.html_url}`,
                status: issue.state === "closed" ? "done" : "todo",
                priority: "high",
                due_at: issue.milestone?.due_on ?? null,
                estimated_minutes: 60,
                tags: ["github", repo.name.toLowerCase()],
              },
              issue.updated_at
            );
            if (issueOut === "created") job.items_created += 1;
            else if (issueOut === "updated") job.items_updated += 1;
            else job.items_skipped += 1;
          }
        }
      } else if (providerId === "gmail") {
        // Selective search only: placement interviews, exam halls, receipts — staged into Approval Inbox
        const msgs = await searchGmailMessages(accessToken, {
          query: "(interview OR placement OR exam OR hall ticket OR invoice OR receipt) newer_than:30d",
          maxResults: 6,
        });
        for (const msg of msgs) {
          job.items_read += 1;
          const lower = `${msg.subject} ${msg.snippet}`.toLowerCase();
          const isInterview = lower.includes("interview") || lower.includes("placement");
          const out = await upsertPendingApprovalFromConnector(
            ctx,
            conn,
            mappingByKey.get(`gmail_proposal:${msg.id}`),
            msg.id,
            {
              action_type: isInterview ? "create_job_application" : "create_task",
              title: `Gmail alert: ${msg.subject.slice(0, 56)}`,
              summary: `${msg.from} — ${msg.snippet.slice(0, 120)}`,
              payload: isInterview
                ? {
                    company: msg.from.split("<")[0].trim() || "Recruiter",
                    role: msg.subject,
                    stage: "interview",
                    notes: msg.snippet,
                  }
                : {
                    title: `Review email: ${msg.subject}`,
                    description: `${msg.from}: ${msg.snippet}`,
                    priority: "medium",
                  },
            }
          );
          if (out === "created") job.items_created += 1;
          else job.items_skipped += 1;
        }
      }
    }

    job.status = "completed";
    job.completed_at = nowIso();
    job.summary = { ...job.summary, exportedCount };
    await saveSyncJob(ctx, job);

    const updatedConn = await saveConnection(ctx, {
      ...conn,
      status: "connected",
      last_synced_at: job.completed_at,
      last_error: null,
      updated_at: job.completed_at,
    });

    await appendConnectorAuditLog(ctx, {
      connection_id: conn.id,
      provider_id: providerId,
      action: `sync_${triggerType}`,
      status: "success",
      details: {
        items_read: job.items_read,
        items_created: job.items_created,
        items_updated: job.items_updated,
        items_skipped: job.items_skipped,
        exportedCount,
      },
    });

    return { job, connection: updatedConn, exportedCount };
  } catch (err) {
    const safeMsg = redactSecrets(err instanceof Error ? err.message : "Sync failed");
    job.status = "failed";
    job.error_message = safeMsg;
    job.completed_at = nowIso();
    await saveSyncJob(ctx, job);

    await saveConnection(ctx, {
      ...conn,
      last_error: safeMsg,
      updated_at: nowIso(),
    });

    await appendConnectorAuditLog(ctx, {
      connection_id: conn.id,
      provider_id: providerId,
      action: `sync_${triggerType}`,
      status: "error",
      details: { error: safeMsg },
    });

    throw new Error(safeMsg);
  }
}

export async function exportSummarySheetToDrive(
  ctx: AuthContext,
  reportKind: "academic" | "finance"
): Promise<{ title: string; url: string; demo: boolean }> {
  const conn =
    (await getConnectionByProvider(ctx, "google_docs_sheets")) ??
    (await getConnectionByProvider(ctx, "google_drive"));
  if (!conn || conn.status !== "connected") {
    throw new Error("Connect Google Docs & Sheets or Google Drive before exporting reports.");
  }

  const title =
    reportKind === "academic"
      ? `LifeOS Academic Summary (${new Date().toISOString().slice(0, 10)})`
      : `LifeOS Finance Report (${new Date().toISOString().slice(0, 10)})`;

  if (ctx.isDemo) {
    const note: KnowledgeNote = {
      id: crypto.randomUUID(),
      user_id: ctx.userId,
      title: `${title}.gsheet`,
      content_md: `Simulated Demo Google Sheet export (**${title}**). No external Google account was modified.`,
      folder: "Google Drive / Exports",
      tags: ["google-sheets", "export"],
      linked_note_ids: [],
      is_pinned: false,
      updated_at: nowIso(),
    };
    getDemoStore(ctx).notes.unshift(note);
    await appendConnectorAuditLog(ctx, {
      connection_id: conn.id,
      provider_id: conn.provider_id,
      action: "export_sheet_demo",
      status: "success",
      details: { title },
    });
    return { title, url: "#demo-google-sheet", demo: true };
  }

  const accessToken = await getValidConnectorAccessToken(ctx, conn);
  if (!accessToken) throw new Error("OAuth token expired. Reconnect Google first.");

  let csvContent = "Metric,Value\n";
  if (ctx.supabase) {
    if (reportKind === "academic") {
      const { data: courses } = await ctx.supabase
        .from("courses")
        .select("code,title,credits")
        .eq("user_id", ctx.userId);
      csvContent = [
        "Code,Title,Credits",
        ...(courses ?? []).map((c) => `"${c.code}","${c.title.replace(/"/g, '""')}",${c.credits}`),
      ].join("\n");
    } else {
      const { data: txns } = await ctx.supabase
        .from("transactions")
        .select("occurred_on,type,merchant,amount_minor")
        .eq("user_id", ctx.userId)
        .limit(100);
      csvContent = [
        "Date,Type,Merchant,Amount",
        ...(txns ?? []).map(
          (t) =>
            `${t.occurred_on},${t.type},"${String(t.merchant ?? "").replace(/"/g, '""')}",${(Number(t.amount_minor ?? 0) / 100).toFixed(2)}`
        ),
      ].join("\n");
    }
  }

  const created = await exportCsvAsGoogleSheet(accessToken, { title, csvContent });
  await appendConnectorAuditLog(ctx, {
    connection_id: conn.id,
    provider_id: conn.provider_id,
    action: "export_sheet",
    status: "success",
    details: { title, fileId: created.id },
  });
  return {
    title,
    url: created.webViewLink ?? `https://docs.google.com/spreadsheets/d/${created.id}`,
    demo: false,
  };
}

export async function runScheduledSyncForUser(ctx: AuthContext): Promise<{
  syncedProviders: ConnectorProviderId[];
  failures: Array<{ providerId: ConnectorProviderId; error: string }>;
}> {
  const connections = await listConnectionsForUser(ctx);
  const eligible = connections.filter((c) => c.status === "connected" && c.auto_sync_enabled);
  const syncedProviders: ConnectorProviderId[] = [];
  const failures: Array<{ providerId: ConnectorProviderId; error: string }> = [];

  for (const conn of eligible) {
    const lastMs = conn.last_synced_at ? new Date(conn.last_synced_at).getTime() : 0;
    const intervalMs = Math.max(conn.sync_interval_minutes || 60, 15) * 60_000;
    if (lastMs && Date.now() - lastMs < intervalMs) {
      continue;
    }
    try {
      await runConnectorSync({ ctx, providerId: conn.provider_id, triggerType: "cron" });
      syncedProviders.push(conn.provider_id);
    } catch (err) {
      failures.push({
        providerId: conn.provider_id,
        error: redactSecrets(err instanceof Error ? err.message : "Sync failed"),
      });
    }
  }

  return { syncedProviders, failures };
}

// Helper for tests & adapters to read decrypted token cleanly inside server boundaries
export function decryptStoredToken(encrypted: string): string {
  return decryptSecret(encrypted);
}

export function listAllDefinitionsCount(): number {
  return CONNECTOR_REGISTRY.length;
}
