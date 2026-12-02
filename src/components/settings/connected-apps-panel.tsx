"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  FolderGit2,
  HardDrive,
  HelpCircle,
  KeyRound,
  Mail,
  PlugZap,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Trash2,
  Unplug,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/input";
import type {
  ConnectorAvailabilityStatus,
  ConnectorCategory,
  ConnectorProviderId,
  ConnectorResourceSelection,
  ConnectorSyncMode,
  IntegrationAuditLog,
  IntegrationSyncJob,
  PublicConnectorSummary,
} from "@/lib/connectors/types";

type CenterTab = "apps" | "files" | "history" | "permissions";

interface ConnectorsPayload {
  connectors: PublicConnectorSummary[];
  syncJobs: IntegrationSyncJob[];
  auditLogs: IntegrationAuditLog[];
  isDemo: boolean;
  schemaPending?: boolean;
  googlePickerAvailable: boolean;
  encryptionConfigured: boolean;
}

const CATEGORIES: Array<"All" | ConnectorCategory> = [
  "All",
  "Calendar & Scheduling",
  "Cloud Storage",
  "Productivity",
  "Communication",
  "Developer Tools",
  "Education",
];

const STATUS_FILTERS: Array<{ value: "all" | ConnectorAvailabilityStatus; label: string }> = [
  { value: "all", label: "All" },
  { value: "connected", label: "Connected" },
  { value: "available", label: "Available" },
  { value: "setup_required", label: "Setup Required" },
  { value: "coming_soon", label: "Coming Soon" },
];

function ProviderIcon({ providerId }: { providerId: ConnectorProviderId }) {
  switch (providerId) {
    case "google_calendar":
      return <Calendar className="h-4 w-4 text-primary" />;
    case "google_drive":
    case "onedrive":
    case "dropbox":
      return <HardDrive className="h-4 w-4 text-primary" />;
    case "google_docs_sheets":
      return <FileSpreadsheet className="h-4 w-4 text-primary" />;
    case "github":
      return <FolderGit2 className="h-4 w-4 text-primary" />;
    case "gmail":
    case "microsoft_outlook":
    case "telegram":
      return <Mail className="h-4 w-4 text-primary" />;
    default:
      return <PlugZap className="h-4 w-4 text-primary" />;
  }
}

function statusBadgeVariant(
  status: ConnectorAvailabilityStatus
): "success" | "secondary" | "warning" | "outline" {
  if (status === "connected") return "success";
  if (status === "available") return "secondary";
  if (status === "setup_required") return "warning";
  return "outline";
}

function statusLabel(status: ConnectorAvailabilityStatus): string {
  if (status === "connected") return "Connected";
  if (status === "available") return "Available";
  if (status === "setup_required") return "Setup Required";
  return "Coming Soon";
}

function syncModeLabel(mode: ConnectorSyncMode): string {
  if (mode === "read_only") return "Read Only";
  if (mode === "import_only") return "Import Into LifeOS";
  if (mode === "export_only") return "Export From LifeOS";
  return "Two-Way Sync";
}

export function ConnectedAppsPanel({
  initialSearchNotice,
  initialSearchError,
}: {
  initialSearchNotice?: string | null;
  initialSearchError?: string | null;
}) {
  const [tab, setTab] = React.useState<CenterTab>("apps");
  const [loading, setLoading] = React.useState(true);
  const [data, setData] = React.useState<ConnectorsPayload | null>(null);
  const [search, setSearch] = React.useState("");
  const [categoryFilter, setCategoryFilter] = React.useState<"All" | ConnectorCategory>("All");
  const [statusFilter, setStatusFilter] = React.useState<"all" | ConnectorAvailabilityStatus>("all");
  const [showGuide, setShowGuide] = React.useState(false);
  const [busyProvider, setBusyProvider] = React.useState<string | null>(null);

  const [configTarget, setConfigTarget] = React.useState<PublicConnectorSummary | null>(null);
  const [draftResources, setDraftResources] = React.useState<ConnectorResourceSelection[]>([]);
  const [draftSyncMode, setDraftSyncMode] = React.useState<ConnectorSyncMode>("read_only");
  const [draftAutoSync, setDraftAutoSync] = React.useState(true);
  const [draftAiAccess, setDraftAiAccess] = React.useState(true);

  const [disconnectTarget, setDisconnectTarget] = React.useState<PublicConnectorSummary | null>(null);

  const loadConnectors = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/connectors", { cache: "no-store" });
      const json = await res.json();
      if (json.ok) {
        setData(json.data);
      } else {
        toast.error(json.error?.message || "Failed loading connected apps.");
      }
    } catch {
      toast.error("Failed loading connected apps.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadConnectors();
  }, [loadConnectors]);

  React.useEffect(() => {
    if (initialSearchNotice) {
      toast.success(`Connected ${initialSearchNotice.replace(/_/g, " ")} successfully.`);
    }
    if (initialSearchError) {
      toast.error(initialSearchError);
    }
  }, [initialSearchNotice, initialSearchError]);

  const handleDemoConnect = async (providerId: ConnectorProviderId) => {
    setBusyProvider(providerId);
    try {
      const res = await fetch("/api/connectors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "connect_demo", providerId }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error?.message || "Failed connecting demo fixture");
      }
      toast.success(
        `Connected ${providerId.replace(/_/g, " ")} (Demo Sandbox): ${json.data.job?.items_created ?? 0} item(s) synced.`
      );
      await loadConnectors();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed connecting");
    } finally {
      setBusyProvider(null);
    }
  };

  const handleSyncNow = async (
    providerId: ConnectorProviderId,
    exportAcademicToCalendar?: boolean
  ) => {
    setBusyProvider(providerId);
    try {
      const res = await fetch("/api/connectors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sync_now",
          providerId,
          exportAcademicToCalendar,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error?.message || "Sync failed");
      }
      const j = json.data.job as IntegrationSyncJob;
      toast.success(
        `Synced ${providerId.replace(/_/g, " ")}: ${j.items_created} new, ${j.items_updated} updated, ${j.items_skipped} unchanged.`
      );
      await loadConnectors();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setBusyProvider(null);
    }
  };

  const handleExportSheet = async (reportKind: "academic" | "finance") => {
    setBusyProvider(`export-${reportKind}`);
    try {
      const res = await fetch("/api/connectors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "export_sheet", reportKind }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error?.message || "Sheet export failed");
      }
      toast.success(`Exported "${json.data.sheet.title}".`);
      await loadConnectors();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export failed");
    } finally {
      setBusyProvider(null);
    }
  };

  const handleQuickPermissionUpdate = async (
    providerId: ConnectorProviderId,
    patch: {
      syncMode?: ConnectorSyncMode;
      autoSyncEnabled?: boolean;
      allowAiAccess?: boolean;
      selectedResources?: ConnectorResourceSelection[];
    }
  ) => {
    setBusyProvider(providerId);
    try {
      const res = await fetch("/api/connectors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_settings",
          providerId,
          ...patch,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error?.message || "Failed updating permissions");
      }
      toast.success("Integration permissions saved.");
      await loadConnectors();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusyProvider(null);
    }
  };

  const handleDisconnect = async (
    providerId: ConnectorProviderId,
    retention: "keep_on_disconnect" | "remove_imported_on_disconnect"
  ) => {
    setBusyProvider(providerId);
    try {
      const res = await fetch("/api/connectors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "disconnect",
          providerId,
          retention,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error?.message || "Disconnect failed");
      }
      toast.success(
        retention === "remove_imported_on_disconnect"
          ? `Disconnected and removed ${json.data.removedImportedCount} imported item(s).`
          : "Disconnected cleanly; previously imported records kept in LifeOS."
      );
      setDisconnectTarget(null);
      await loadConnectors();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Disconnect failed");
    } finally {
      setBusyProvider(null);
    }
  };

  const openConfigureDialog = (item: PublicConnectorSummary) => {
    setConfigTarget(item);
    setDraftResources(item.connection?.selected_resources ?? []);
    setDraftSyncMode(item.connection?.sync_mode ?? item.definition.defaultSyncMode);
    setDraftAutoSync(item.connection?.auto_sync_enabled ?? true);
    setDraftAiAccess(item.connection?.allow_ai_access ?? true);
  };

  const saveConfigureDialog = async () => {
    if (!configTarget) return;
    await handleQuickPermissionUpdate(configTarget.definition.providerId, {
      syncMode: draftSyncMode,
      autoSyncEnabled: draftAutoSync,
      allowAiAccess: draftAiAccess,
      selectedResources: draftResources,
    });
    setConfigTarget(null);
  };

  const filteredConnectors = React.useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.connectors.filter((c) => {
      if (categoryFilter !== "All" && c.definition.category !== categoryFilter) return false;
      if (statusFilter !== "all" && c.availability !== statusFilter) return false;
      if (
        q &&
        !c.definition.name.toLowerCase().includes(q) &&
        !c.definition.description.toLowerCase().includes(q) &&
        !c.definition.category.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [data, search, categoryFilter, statusFilter]);

  const connectedItems = React.useMemo(
    () => (data?.connectors ?? []).filter((c) => c.availability === "connected"),
    [data]
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <PlugZap className="h-4 w-4 text-primary" />
                Imports &amp; Integrations Center
              </CardTitle>
              <CardDescription>
                Connect Google Workspace and GitHub with explicit least-privilege scopes, or use
                privacy-first document/screenshot imports.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowGuide((v) => !v)}
              >
                <HelpCircle className="h-3.5 w-3.5" />
                {showGuide ? "Hide Guide" : "Setup & Privacy Guide"}
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => void loadConnectors()}>
                <RefreshCw className="h-3.5 w-3.5" /> Refresh
              </Button>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {(
              [
                ["apps", `Connected Apps (${connectedItems.length} active)`],
                ["files", "File Imports & Exports"],
                ["history", `Synchronization History (${data?.syncJobs.length ?? 0})`],
                ["permissions", "Integration Permissions"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  tab === id
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {showGuide && (
            <div className="rounded-xl border border-primary/25 bg-primary/5 p-3.5 text-xs space-y-1.5">
              <p className="font-semibold text-foreground">
                How LifeOS External Connectors Work Safely
              </p>
              <ul className="list-disc pl-4 space-y-1 text-muted-foreground">
                <li>
                  <strong>OAuth 2.0 + PKCE + Encrypted Tokens:</strong> Tokens are encrypted on the
                  server with AES-256-GCM (<code className="font-mono">LIFEAI_ENCRYPTION_KEY</code>)
                  and never exposed to client JavaScript.
                </li>
                <li>
                  <strong>Zero University Credentials:</strong> PESU Academy stays screenshot-only via{" "}
                  <Link href="/academics?tab=smart_import" className="text-primary underline">
                    Academic Smart Import
                  </Link>{" "}
                  — LifeOS never asks for or automates university portal logins.
                </li>
                <li>
                  <strong>Approval-Gated Writes:</strong> External emails (Gmail) and LifeAI proposals
                  always land in the Approval Inbox for confirmation before creating tasks, calendar
                  events, job records, or transactions.
                </li>
                <li>
                  <strong>Demo Mode Isolation:</strong> In Demo Sandbox, connectors use realistic local
                  fixtures and never read or modify real Google or GitHub accounts.
                </li>
              </ul>
            </div>
          )}

          {data?.isDemo && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              <span>
                <strong>Demo Sandbox Mode:</strong> Connecting an app simulates local sync fixtures so you
                can test TimeOS, BrainOS, CareerOS, and LifeAI safely without real OAuth tokens.
              </span>
              <Badge variant="warning">Sandbox Fixtures</Badge>
            </div>
          )}

          {!data?.isDemo && !data?.encryptionConfigured && data !== null && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                Server env <code className="font-mono">LIFEAI_ENCRYPTION_KEY</code> is not set. Add
                a 32-byte key in Vercel environment variables before storing production OAuth tokens.
              </span>
            </div>
          )}

          {data?.schemaPending && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                Run <code className="font-mono">supabase/migrations/0008_lifeos_connected_apps.sql</code>{" "}
                in your Supabase SQL Editor to persist live OAuth connections &amp; sync history. All
                available apps &amp; plugins are displayed below.
              </span>
            </div>
          )}

          {tab === "apps" && (
            <div className="space-y-4">
              {/* Filter Bar */}
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <Input
                  aria-label="Search integrations"
                  placeholder="Search Google Calendar, Drive, GitHub, Gmail..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="sm:max-w-xs h-8 text-xs"
                />
                <div className="flex flex-wrap gap-1.5">
                  {STATUS_FILTERS.map((f) => (
                    <button
                      key={f.value}
                      type="button"
                      onClick={() => setStatusFilter(f.value)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium border transition-colors ${
                        statusFilter === f.value
                          ? "border-primary bg-primary/15 text-primary"
                          : "border-border text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] border transition-colors ${
                      categoryFilter === cat
                        ? "border-primary bg-primary/10 text-primary font-medium"
                        : "border-border/70 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              {loading ? (
                <div className="text-xs text-muted-foreground py-6">Loading integrations catalog...</div>
              ) : filteredConnectors.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                  No integrations match your current filters.
                </div>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {filteredConnectors.map((item) => {
                    const { definition: def, availability, missingEnvVars, connection } = item;
                    const busy = busyProvider === def.providerId;
                    const connected = availability === "connected";

                    return (
                      <div
                        key={def.providerId}
                        data-testid={`connector-card-${def.providerId}`}
                        className="flex flex-col justify-between rounded-xl border border-border bg-card/60 p-4 space-y-3"
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <div className="rounded-lg bg-primary/10 p-2">
                                <ProviderIcon providerId={def.providerId} />
                              </div>
                              <div>
                                <div className="flex items-center gap-1.5">
                                  <h3 className="text-sm font-semibold">{def.name}</h3>
                                  <Badge variant={statusBadgeVariant(availability)}>
                                    {statusLabel(availability)}
                                  </Badge>
                                </div>
                                <p className="text-[11px] text-muted-foreground">{def.category}</p>
                              </div>
                            </div>
                          </div>

                          <p className="text-xs text-muted-foreground leading-relaxed">
                            {def.description}
                          </p>

                          <div className="flex flex-wrap gap-1">
                            {def.connectedModules.map((mod) => (
                              <span
                                key={mod}
                                className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
                              >
                                {mod}
                              </span>
                            ))}
                          </div>

                          {connected && connection && (
                            <div className="rounded-lg bg-emerald-500/5 border border-emerald-500/20 p-2 text-[11px] space-y-0.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium text-emerald-400 truncate">
                                  {connection.account_email || connection.account_name}
                                </span>
                                <span className="text-[10px] text-muted-foreground">
                                  {syncModeLabel(connection.sync_mode)}
                                </span>
                              </div>
                              <div className="text-[10px] text-muted-foreground flex items-center justify-between">
                                <span>
                                  AI Access: {connection.allow_ai_access ? "Allowed" : "Blocked"}
                                </span>
                                <span>
                                  {connection.last_synced_at
                                    ? `Synced ${new Date(connection.last_synced_at).toLocaleString()}`
                                    : "Ready to sync"}
                                </span>
                              </div>
                            </div>
                          )}

                          {availability === "setup_required" && (
                            <div className="rounded-lg bg-amber-500/10 border border-amber-500/25 p-2 text-[11px] text-amber-300">
                              <span className="font-semibold">Setup required:</span> Configure{" "}
                              <code className="font-mono">{missingEnvVars.join(", ")}</code> in{" "}
                              <code className="font-mono">.env.local</code> / Vercel. See{" "}
                              <code className="font-mono">docs/INTEGRATIONS_SETUP.md</code>.
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-border/60">
                          {connected && (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                disabled={busy}
                                onClick={() => void handleSyncNow(def.providerId)}
                                className="h-7 text-[11px]"
                              >
                                <RefreshCw className={`h-3 w-3 ${busy ? "animate-spin" : ""}`} />
                                Sync Now
                              </Button>
                              {(def.providerId === "google_docs_sheets" ||
                                def.providerId === "google_drive") && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={busyProvider !== null}
                                  onClick={() => void handleExportSheet("academic")}
                                  className="h-7 text-[11px]"
                                >
                                  <FileSpreadsheet className="h-3 w-3" /> Export Sheet
                                </Button>
                              )}
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => openConfigureDialog(item)}
                                className="h-7 text-[11px]"
                              >
                                <Sliders className="h-3 w-3" /> Configure
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => setDisconnectTarget(item)}
                                className="h-7 text-[11px] text-rose-400 hover:text-rose-300 ml-auto"
                              >
                                <Unplug className="h-3 w-3" /> Disconnect
                              </Button>
                            </>
                          )}

                          {availability === "available" && data?.isDemo && (
                            <Button
                              type="button"
                              size="sm"
                              disabled={busy}
                              onClick={() => void handleDemoConnect(def.providerId)}
                              className="h-7 text-[11px]"
                            >
                              <PlugZap className="h-3 w-3" />
                              {busy ? "Connecting..." : "Connect (Demo Sandbox)"}
                            </Button>
                          )}

                          {availability === "available" && !data?.isDemo && (
                            <a
                              href={`/api/connectors/oauth/${def.providerId}/start`}
                              className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-primary px-3 text-[11px] font-medium text-primary-foreground hover:opacity-90"
                            >
                              <ExternalLink className="h-3 w-3" /> Connect OAuth
                            </a>
                          )}

                          {availability === "setup_required" && (
                            <Button type="button" size="sm" variant="outline" disabled className="h-7 text-[11px]">
                              <KeyRound className="h-3 w-3" /> Env Credentials Needed
                            </Button>
                          )}

                          {availability === "coming_soon" && (
                            <Button type="button" size="sm" variant="outline" disabled className="h-7 text-[11px]">
                              <Clock className="h-3 w-3" /> Roadmap Adapter
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === "files" && (
            <div className="grid gap-3 sm:grid-cols-2 text-xs">
              <div className="rounded-xl border border-border p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm">Academic Smart Import</span>
                  <Badge variant="success">Screenshot-Only</Badge>
                </div>
                <p className="text-muted-foreground">
                  Upload PESU Academy My Courses, Timetable, Attendance, and Results screenshots.
                  No portal credentials ever requested.
                </p>
                <Link href="/academics?tab=smart_import">
                  <Button size="sm" variant="outline" className="h-7 text-xs">
                    Open Smart Import Wizard
                  </Button>
                </Link>
              </div>

              <div className="rounded-xl border border-border p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm">Calendar ICS &amp; Google Export</span>
                  <Badge variant="secondary">TimeOS</Badge>
                </div>
                <p className="text-muted-foreground">
                  Import or subscribe via `.ics`, or connect Google Calendar for incremental sync
                  and approved event push-back.
                </p>
                <Link href="/time">
                  <Button size="sm" variant="outline" className="h-7 text-xs">
                    Manage in TimeOS
                  </Button>
                </Link>
              </div>

              <div className="rounded-xl border border-border p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm">VaultOS Document Analyzer</span>
                  <Badge variant="secondary">Encrypted</Badge>
                </div>
                <p className="text-muted-foreground">
                  Import PDFs, certificates, resumes, receipts, and notes locally with approval-gated
                  cross-module actions.
                </p>
                <Link href="/vault">
                  <Button size="sm" variant="outline" className="h-7 text-xs">
                    Open VaultOS
                  </Button>
                </Link>
              </div>

              <div className="rounded-xl border border-border p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm">FinanceOS CSV &amp; Sheets Export</span>
                  <Badge variant="secondary">INR / Exact</Badge>
                </div>
                <p className="text-muted-foreground">
                  Export exact minor-unit transactions to CSV or push summaries directly to Google
                  Sheets when Drive is connected.
                </p>
                <div className="flex gap-2">
                  <Link href="/finance">
                    <Button size="sm" variant="outline" className="h-7 text-xs">
                      Open FinanceOS
                    </Button>
                  </Link>
                  {connectedItems.some(
                    (c) =>
                      c.definition.providerId === "google_docs_sheets" ||
                      c.definition.providerId === "google_drive"
                  ) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => void handleExportSheet("finance")}
                      className="h-7 text-xs"
                    >
                      Export Finance Sheet
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === "history" && (
            <div className="space-y-4">
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Recent Sync Runs
                </h4>
                {(data?.syncJobs.length ?? 0) === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No connector sync runs recorded yet. Connect an app and click Sync Now.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {data?.syncJobs.map((job) => (
                      <div
                        key={job.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-2.5 text-xs"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold">
                              {job.provider_id.replace(/_/g, " ")}
                            </span>
                            <Badge variant={job.status === "completed" ? "success" : "warning"}>
                              {job.status}
                            </Badge>
                            <span className="text-[11px] text-muted-foreground">
                              Trigger: {job.trigger_type}
                            </span>
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            Read {job.items_read} · Created {job.items_created} · Updated{" "}
                            {job.items_updated} · Skipped {job.items_skipped}
                            {job.error_message ? ` — ${job.error_message}` : ""}
                          </p>
                        </div>
                        <span className="text-[11px] text-muted-foreground">
                          {new Date(job.started_at).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {(data?.auditLogs.length ?? 0) > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Integration Security &amp; Audit Events
                  </h4>
                  <div className="space-y-1.5 max-h-60 overflow-y-auto">
                    {data?.auditLogs.map((log) => (
                      <div
                        key={log.id}
                        className="flex items-center justify-between rounded border border-border/60 px-2.5 py-1.5 text-[11px]"
                      >
                        <span>
                          <strong>{log.provider_id}</strong> · {log.action}
                        </span>
                        <span className="text-muted-foreground">
                          {new Date(log.created_at).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "permissions" && (
            <div className="space-y-3">
              {connectedItems.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4">
                  Connect an integration first to configure per-app Sync Mode, Auto-Sync, and LifeAI
                  authorization controls.
                </p>
              ) : (
                connectedItems.map((item) => {
                  const conn = item.connection!;
                  return (
                    <div
                      key={conn.id}
                      className="rounded-xl border border-border p-3.5 space-y-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <ShieldCheck className="h-4 w-4 text-emerald-400" />
                          <div>
                            <span className="font-semibold">{item.definition.name}</span>
                            <span className="text-muted-foreground ml-2">
                              {conn.account_email || conn.account_name}
                            </span>
                          </div>
                        </div>
                        <Badge variant="success">Connected</Badge>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-3">
                        <label className="space-y-1">
                          <span className="text-[11px] font-medium text-muted-foreground">
                            Sync Direction
                          </span>
                          <Select
                            aria-label={`Sync mode for ${item.definition.providerId}`}
                            value={conn.sync_mode}
                            onChange={(e) =>
                              void handleQuickPermissionUpdate(item.definition.providerId, {
                                syncMode: e.target.value as ConnectorSyncMode,
                              })
                            }
                            className="h-8 text-xs"
                          >
                            {item.definition.supportedSyncModes.map((mode) => (
                              <option key={mode} value={mode}>
                                {syncModeLabel(mode)}
                              </option>
                            ))}
                          </Select>
                        </label>

                        <label className="flex items-center gap-2 pt-5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={conn.allow_ai_access}
                            onChange={(e) =>
                              void handleQuickPermissionUpdate(item.definition.providerId, {
                                allowAiAccess: e.target.checked,
                              })
                            }
                            className="h-4 w-4 rounded border-border"
                          />
                          <span>Allow LifeAI to read authorized content</span>
                        </label>

                        <label className="flex items-center gap-2 pt-5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={conn.auto_sync_enabled}
                            onChange={(e) =>
                              void handleQuickPermissionUpdate(item.definition.providerId, {
                                autoSyncEnabled: e.target.checked,
                              })
                            }
                            className="h-4 w-4 rounded border-border"
                          />
                          <span>Enable background scheduled sync</span>
                        </label>
                      </div>

                      {conn.granted_scopes.length > 0 && (
                        <div className="text-[11px] text-muted-foreground">
                          Granted scopes:{" "}
                          <span className="font-mono text-foreground">
                            {conn.granted_scopes.join(", ")}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Configure Resources & Permissions Modal */}
      <Dialog open={Boolean(configTarget)} onOpenChange={(open) => !open && setConfigTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Configure {configTarget?.definition.name}</DialogTitle>
            <DialogDescription>
              Select exactly which calendars, repositories, task lists, or files sync into LifeOS
              and whether LifeAI may reference them.
            </DialogDescription>
          </DialogHeader>
          {configTarget && (
            <div className="space-y-4 text-xs">
              <div className="space-y-1.5">
                <label className="font-medium text-muted-foreground">Sync Mode</label>
                <Select
                  value={draftSyncMode}
                  onChange={(e) => setDraftSyncMode(e.target.value as ConnectorSyncMode)}
                  className="h-8 text-xs"
                >
                  {configTarget.definition.supportedSyncModes.map((mode) => (
                    <option key={mode} value={mode}>
                      {syncModeLabel(mode)}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftAiAccess}
                    onChange={(e) => setDraftAiAccess(e.target.checked)}
                    className="h-4 w-4"
                  />
                  <span>Allow LifeAI to query this connector&apos;s authorized content</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftAutoSync}
                    onChange={(e) => setDraftAutoSync(e.target.checked)}
                    className="h-4 w-4"
                  />
                  <span>Enable automatic scheduled background sync</span>
                </label>
              </div>

              {draftResources.length > 0 && (
                <div className="space-y-1.5">
                  <p className="font-medium text-muted-foreground">Selected Resources</p>
                  <div className="max-h-44 overflow-y-auto rounded-lg border border-border p-2 space-y-1.5">
                    {draftResources.map((r, idx) => (
                      <label key={r.id} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={r.selected}
                          onChange={(e) =>
                            setDraftResources((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, selected: e.target.checked } : item
                              )
                            )
                          }
                          className="h-4 w-4"
                        />
                        <span className="truncate font-medium">{r.name}</span>
                        <Badge variant="outline" className="ml-auto text-[10px]">
                          {r.kind}
                        </Badge>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setConfigTarget(null)}>
                  Cancel
                </Button>
                <Button type="button" size="sm" onClick={() => void saveConfigureDialog()}>
                  <CheckCircle2 className="h-3.5 w-3.5" /> Save Settings
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Disconnect & Retention Choice Dialog */}
      <Dialog
        open={Boolean(disconnectTarget)}
        onOpenChange={(open) => !open && setDisconnectTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Disconnect {disconnectTarget?.definition.name}?</DialogTitle>
            <DialogDescription>
              This immediately revokes OAuth tokens (when live) and clears stored credentials. Choose
              what to do with records already synced into LifeOS.
            </DialogDescription>
          </DialogHeader>
          {disconnectTarget && (
            <div className="space-y-3 text-xs">
              <Button
                type="button"
                variant="outline"
                className="w-full justify-start"
                disabled={busyProvider === disconnectTarget.definition.providerId}
                onClick={() =>
                  void handleDisconnect(
                    disconnectTarget.definition.providerId,
                    "keep_on_disconnect"
                  )
                }
              >
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                Disconnect &amp; keep imported notes/tasks/events in LifeOS
              </Button>
              <Button
                type="button"
                variant="outline"
                className="w-full justify-start border-rose-500/40 text-rose-400 hover:bg-rose-500/10"
                disabled={busyProvider === disconnectTarget.definition.providerId}
                onClick={() =>
                  void handleDisconnect(
                    disconnectTarget.definition.providerId,
                    "remove_imported_on_disconnect"
                  )
                }
              >
                <Trash2 className="h-4 w-4 text-rose-400" />
                Disconnect &amp; remove synced items imported from this app
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
