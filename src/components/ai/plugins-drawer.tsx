"use client";

import * as React from "react";
import Link from "next/link";
import {
  Blocks,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  FolderGit2,
  HardDrive,
  KeyRound,
  Mail,
  PlugZap,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type {
  ConnectorProviderId,
  PublicConnectorSummary,
} from "@/lib/connectors/types";
import type { UserAiConfigSummary } from "@/types/lifeos";

const SAMPLE_PROMPTS: Partial<Record<ConnectorProviderId, string>> = {
  google_calendar: "Find a free two-hour slot for studying this week and propose it",
  google_drive: "Read my authorized Google Drive lecture notes and summarize",
  google_tasks: "Check my connected Google Tasks and upcoming LifeOS deadlines",
  google_docs_sheets: "Summarize my authorized Google Drive documents for exam prep",
  gmail: "Find internship interview emails and propose calendar events",
  github: "Review my GitHub portfolio and suggest project improvements",
};

function PluginIcon({ providerId }: { providerId: ConnectorProviderId }) {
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

export function LifeAiPluginsBar({
  aiConfig,
  onInsertPrompt,
}: {
  aiConfig: UserAiConfigSummary | null;
  onInsertPrompt: (prompt: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [connectors, setConnectors] = React.useState<PublicConnectorSummary[]>([]);
  const [isDemo, setIsDemo] = React.useState(false);
  const [schemaPending, setSchemaPending] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [search, setSearch] = React.useState("");
  const [filterTab, setFilterTab] = React.useState<"all" | "active" | "upcoming">("all");

  const loadPlugins = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/connectors", { cache: "no-store" });
      const json = await res.json();
      if (json.ok && json.data?.connectors) {
        setConnectors(json.data.connectors);
        setIsDemo(Boolean(json.data.isDemo));
        setSchemaPending(Boolean(json.data.schemaPending));
      }
    } catch {
      // Non-fatal on initial toolbar load
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadPlugins();
  }, [loadPlugins]);

  const activePlugins = React.useMemo(
    () =>
      connectors.filter(
        (c) => c.availability === "connected" && c.connection?.allow_ai_access !== false
      ),
    [connectors]
  );

  const quickBarPlugins = React.useMemo(() => {
    const featuredIds: ConnectorProviderId[] = [
      "google_calendar",
      "google_drive",
      "gmail",
      "google_tasks",
      "github",
    ];
    return connectors.filter((c) => featuredIds.includes(c.definition.providerId));
  }, [connectors]);

  const filteredModalPlugins = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return connectors.filter((c) => {
      if (filterTab === "active" && c.availability !== "connected") return false;
      if (filterTab === "upcoming" && c.availability !== "coming_soon") return false;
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
  }, [connectors, search, filterTab]);

  async function handleDemoConnect(providerId: ConnectorProviderId) {
    setBusyId(providerId);
    try {
      const res = await fetch("/api/connectors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "connect_demo", providerId }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error?.message || "Failed enabling plugin");
      }
      toast.success(`${providerId.replace(/_/g, " ")} plugin enabled in Demo Sandbox.`);
      await loadPlugins();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Connect failed");
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleAiAccess(providerId: ConnectorProviderId, next: boolean) {
    setBusyId(providerId);
    try {
      const res = await fetch("/api/connectors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_settings",
          providerId,
          allowAiAccess: next,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error?.message || "Failed toggling plugin");
      }
      toast.success(next ? "Plugin enabled for LifeAI" : "Plugin paused for LifeAI");
      await loadPlugins();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Toggle failed");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      {/* ChatGPT-style compact Apps & Plugins strip directly above composer */}
      <div className="flex flex-wrap items-center gap-1.5 pb-1 text-xs">
        <button
          type="button"
          onClick={() => setOpen(true)}
          data-testid="ai-plugins-trigger"
          className="inline-flex items-center gap-1.5 rounded-full border border-primary/35 bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-primary/15 transition-colors"
        >
          <Blocks className="h-3.5 w-3.5" />
          Apps &amp; Plugins
          <span className="rounded-full bg-primary/20 px-1.5 py-0.2 text-[10px]">
            {activePlugins.length} on
          </span>
        </button>

        {!loading &&
          quickBarPlugins.map((item) => {
            const pid = item.definition.providerId;
            const connected = item.availability === "connected";
            const aiOn = connected && item.connection?.allow_ai_access !== false;
            return (
              <button
                key={pid}
                type="button"
                onClick={() => setOpen(true)}
                title={`${item.definition.name} (${item.availability.replace("_", " ")})`}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition-colors ${
                  aiOn
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                    : "border-border bg-muted/40 text-muted-foreground hover:text-foreground"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    aiOn ? "bg-emerald-400" : connected ? "bg-amber-400" : "bg-muted-foreground/50"
                  }`}
                />
                {item.definition.name}
              </button>
            );
          })}
      </div>

      {/* ChatGPT-style Apps & Plugins Directory Modal */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Blocks className="h-5 w-5 text-primary" />
              LifeAI Apps &amp; Plugins
            </DialogTitle>
            <DialogDescription>
              Connect external apps like Google Calendar, Drive, Gmail, Tasks, and GitHub, or
              toggle which tools LifeAI can access in conversations.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 text-xs">
            {schemaPending && (
              <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-2.5 text-[11px] text-amber-300">
                Supabase migration <code className="font-mono">0008_lifeos_connected_apps.sql</code>{" "}
                is not yet applied on your live database; plugin cards stay browsable below and
                connections save once that migration is applied.
              </div>
            )}

            {/* Built-in LifeOS Modules summary */}
            {aiConfig && (
              <div className="rounded-xl border border-border bg-muted/30 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-primary" />
                    Built-in LifeOS Workspace Plugins
                  </span>
                  <Link
                    href="/settings?section=integrations"
                    onClick={() => setOpen(false)}
                    className="text-[11px] text-primary hover:underline"
                  >
                    Open Full Integrations Center →
                  </Link>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ["FinanceOS", aiConfig.modulePermissions.finance],
                      ["AcademicOS", aiConfig.modulePermissions.academics],
                      ["TimeOS", aiConfig.modulePermissions.time],
                      ["CareerOS", aiConfig.modulePermissions.career],
                      ["HabitOS", aiConfig.modulePermissions.habits],
                      ["BrainOS", aiConfig.modulePermissions.notes],
                      ["VaultOS", aiConfig.modulePermissions.vault],
                    ] as const
                  ).map(([label, enabled]) => (
                    <Badge key={label} variant={enabled ? "success" : "outline"} className="text-[10px]">
                      {label}: {enabled ? "On" : "Local Only"}
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            {/* Search & Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Input
                placeholder="Search plugins (Google Calendar, Drive, GitHub, Gmail...)"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-8 max-w-xs text-xs"
              />
              <div className="flex gap-1.5">
                {(
                  [
                    ["all", `All (${connectors.length})`],
                    ["active", `Connected (${connectors.filter((c) => c.availability === "connected").length})`],
                    ["upcoming", `Upcoming (${connectors.filter((c) => c.availability === "coming_soon").length})`],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setFilterTab(id)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium border ${
                      filterTab === id
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Plugin Cards Grid */}
            <div className="grid gap-3 sm:grid-cols-2 max-h-[52vh] overflow-y-auto pr-1">
              {filteredModalPlugins.map((item) => {
                const { definition: def, availability, missingEnvVars, connection } = item;
                const pid = def.providerId;
                const busy = busyId === pid;
                const connected = availability === "connected";
                const samplePrompt = SAMPLE_PROMPTS[pid];

                return (
                  <div
                    key={pid}
                    className="flex flex-col justify-between rounded-xl border border-border bg-background/80 p-3 space-y-2.5"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <div className="rounded-lg bg-primary/10 p-1.5">
                            <PluginIcon providerId={pid} />
                          </div>
                          <div>
                            <p className="font-semibold text-sm leading-tight">{def.name}</p>
                            <p className="text-[10px] text-muted-foreground">{def.category}</p>
                          </div>
                        </div>
                        <Badge
                          variant={
                            availability === "connected"
                              ? "success"
                              : availability === "available"
                                ? "secondary"
                                : availability === "setup_required"
                                  ? "warning"
                                  : "outline"
                          }
                          className="text-[10px]"
                        >
                          {availability === "connected"
                            ? "Connected"
                            : availability === "available"
                              ? "Ready"
                              : availability === "setup_required"
                                ? "Setup Required"
                                : "Coming Soon"}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-snug">
                        {def.tagline}
                      </p>
                      {availability === "setup_required" && (
                        <p className="text-[10px] text-amber-400">
                          Requires env: <code className="font-mono">{missingEnvVars.join(", ")}</code>
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/60">
                      {connected && connection ? (
                        <>
                          <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px]">
                            <input
                              type="checkbox"
                              checked={connection.allow_ai_access}
                              disabled={busy}
                              onChange={(e) =>
                                void handleToggleAiAccess(pid, e.target.checked)
                              }
                              className="h-3.5 w-3.5"
                            />
                            <span>{connection.allow_ai_access ? "Active in Chat" : "Paused"}</span>
                          </label>
                          {samplePrompt && (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                onInsertPrompt(samplePrompt);
                                setOpen(false);
                              }}
                              className="h-7 text-[11px]"
                            >
                              <CheckCircle2 className="h-3 w-3" /> Try in Chat
                            </Button>
                          )}
                        </>
                      ) : availability === "available" ? (
                        isDemo ? (
                          <Button
                            type="button"
                            size="sm"
                            disabled={busy}
                            onClick={() => void handleDemoConnect(pid)}
                            className="h-7 text-[11px]"
                          >
                            <PlugZap className="h-3 w-3" />
                            {busy ? "Connecting..." : "Connect (Demo)"}
                          </Button>
                        ) : (
                          <a
                            href={`/api/connectors/oauth/${pid}/start`}
                            className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-primary px-2.5 text-[11px] font-medium text-primary-foreground hover:opacity-90"
                          >
                            <ExternalLink className="h-3 w-3" /> Connect OAuth
                          </a>
                        )
                      ) : availability === "setup_required" ? (
                        <Link
                          href="/settings?section=integrations"
                          onClick={() => setOpen(false)}
                          className="inline-flex items-center gap-1 text-[11px] text-amber-400 hover:underline"
                        >
                          <KeyRound className="h-3 w-3" /> Configure OAuth Keys
                        </Link>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                          <Clock className="h-3 w-3" /> Planned Adapter
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
