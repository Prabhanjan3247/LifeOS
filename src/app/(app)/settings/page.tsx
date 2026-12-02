"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import {
  Bell,
  Calendar,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  LayoutGrid,
  Loader2,
  Palette,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
  XCircle,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { AppearancePanel } from "@/components/settings/appearance-panel";
import { AutomationsPanel } from "@/components/settings/automations-panel";
import type {
  AiModulePermissions,
  UserAiConfigSummary,
  UserProfile,
} from "@/types/lifeos";

type SettingsSection =
  | "profile"
  | "appearance"
  | "modules"
  | "notifications"
  | "lifeai"
  | "integrations"
  | "automations"
  | "security"
  | "privacy";

const MODULE_OPTIONS = [
  { id: "finance", label: "Finance (Ledger, Budgets, Subscriptions)" },
  { id: "time", label: "Calendar & Tasks (Kanban, Focus, ICS)" },
  { id: "academics", label: "Academics (SGPA, ESA Planner, Attendance)" },
  { id: "career", label: "Career (Applications, Skill Gap, Resumes)" },
  { id: "vault", label: "Documents (VaultOS File Manager & OCR)" },
  { id: "habits", label: "Habits & Journals" },
  { id: "brain", label: "Notes & Study Copilot (BrainOS)" },
  { id: "timeline", label: "Activity & Connected Records" },
];

export default function SettingsPage() {
  const router = useRouter();
  const { setTheme } = useTheme();
  const [section, setSection] = React.useState<SettingsSection>("profile");
  const [profile, setProfile] = React.useState<UserProfile | null>(null);
  const [aiConfig, setAiConfig] = React.useState<UserAiConfigSummary | null>(null);
  const [isDemo, setIsDemo] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  // BYOK form state
  const [aiProvider, setAiProvider] = React.useState<"none" | "gemini">("none");
  const [selectedModel, setSelectedModel] = React.useState("gemini-3.5-flash-lite");
  const [apiKeyInput, setApiKeyInput] = React.useState("");
  const [showKeyInput, setShowKeyInput] = React.useState(false);
  const [replacingKey, setReplacingKey] = React.useState(false);
  const [persistence, setPersistence] = React.useState<"saved" | "session">("saved");
  const [allowExternalAi, setAllowExternalAi] = React.useState(false);
  const [shareSensitiveContext, setShareSensitiveContext] = React.useState(false);
  const [modulePermissions, setModulePermissions] = React.useState<AiModulePermissions>({
    finance: false,
    academics: false,
    time: false,
    career: false,
    habits: false,
    notes: false,
    vault: false,
  });
  const [dailyTokenLimit, setDailyTokenLimit] = React.useState("50000");
  const [testingKey, setTestingKey] = React.useState(false);
  const [refreshingModels, setRefreshingModels] = React.useState(false);
  const [savingAi, setSavingAi] = React.useState(false);
  const [testBanner, setTestBanner] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const loadAll = React.useCallback(async () => {
    const [profRes, aiRes] = await Promise.all([fetch("/api/profile"), fetch("/api/ai/config")]);
    const profJson = await profRes.json();
    if (profJson.ok) {
      setProfile(profJson.data.profile);
      const demoFlag = Boolean(profJson.data.isDemo);
      setIsDemo(demoFlag);
      if (demoFlag) setPersistence("session");
    }
    const aiJson = await aiRes.json();
    if (aiJson.ok) {
      const cfg = aiJson.data.config as UserAiConfigSummary;
      setAiConfig(cfg);
      setAiProvider(cfg.provider === "gemini" ? "gemini" : "none");
      setSelectedModel(cfg.selectedModel || "gemini-3.5-flash-lite");
      setAllowExternalAi(cfg.allowExternalAi);
      setShareSensitiveContext(cfg.shareSensitiveContext);
      if (cfg.modulePermissions) setModulePermissions(cfg.modulePermissions);
      if (cfg.dailyTokenLimit) setDailyTokenLimit(String(cfg.dailyTokenLimit));
      if (cfg.keySource === "session") setPersistence("session");
    }
  }, []);

  React.useEffect(() => {
    if (typeof window !== "undefined") {
      const sec = new URLSearchParams(window.location.search).get("section");
      if (
        sec &&
        [
          "profile",
          "appearance",
          "modules",
          "notifications",
          "lifeai",
          "integrations",
          "automations",
          "security",
          "privacy",
        ].includes(sec)
      ) {
        setSection(sec as SettingsSection);
      }
    }
    void loadAll();
  }, [loadAll]);

  function selectSection(next: SettingsSection) {
    setSection(next);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("section", next);
      window.history.replaceState({}, "", url.toString());
    }
  }

  async function handleSaveProfilePatch(patch: Partial<UserProfile>, successMsg = "Preferences saved") {
    if (!profile) return;
    setSaving(true);
    try {
      const merged = { ...profile, ...patch };
      setProfile(merged);
      if (patch.theme_preference) {
        setTheme(patch.theme_preference);
      }
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        toast.success(successMsg);
        router.refresh();
      } else {
        toast.error("Failed to update preferences.");
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleTestConnection() {
    setTestingKey(true);
    setTestBanner(null);
    try {
      const res = await fetch("/api/ai/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "test_connection",
          provider: aiProvider,
          selectedModel,
          apiKey: apiKeyInput.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (json.ok && json.data) {
        const result = json.data;
        setTestBanner({ ok: Boolean(result.ok), message: result.message });
        if (result.activeModel) setSelectedModel(result.activeModel);
        if (Array.isArray(result.models) && aiConfig) {
          setAiConfig({ ...aiConfig, models: result.models, isVerified: Boolean(result.ok) });
        }
        if (result.ok) toast.success("Gemini connection verified");
        else toast.error(result.message || "Connection test failed");
      }
    } finally {
      setTestingKey(false);
    }
  }

  async function handleRefreshModels() {
    setRefreshingModels(true);
    try {
      const res = await fetch("/api/ai/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "refresh_models",
          provider: "gemini",
          apiKey: apiKeyInput.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (json.ok && json.data) {
        if (Array.isArray(json.data.models) && aiConfig) {
          setAiConfig({ ...aiConfig, models: json.data.models });
        }
        if (json.data.ok) toast.success(json.data.message);
        else toast.error(json.data.message);
      }
    } finally {
      setRefreshingModels(false);
    }
  }

  async function handleSaveAiConfig(e: React.FormEvent) {
    e.preventDefault();
    setSavingAi(true);
    setTestBanner(null);
    try {
      const res = await fetch("/api/ai/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: aiProvider,
          selectedModel,
          apiKey: apiKeyInput.trim() || undefined,
          persistence: isDemo ? "session" : persistence,
          allowExternalAi: aiProvider === "gemini" ? allowExternalAi : false,
          shareSensitiveContext,
          modulePermissions: { ...modulePermissions, vault: shareSensitiveContext },
          dailyTokenLimit: Math.max(1000, Number(dailyTokenLimit) || 50000),
        }),
      });
      const json = await res.json();
      if (!json.ok) {
        toast.error(json.error?.message || "Failed to save AI configuration");
        return;
      }
      setAiConfig(json.data.config);
      setApiKeyInput("");
      setReplacingKey(false);
      if (json.data.verificationMessage) toast.warning(json.data.verificationMessage);
      else toast.success("LifeAI configuration saved securely");
      router.refresh();
    } finally {
      setSavingAi(false);
    }
  }

  async function handleRemoveApiKey() {
    if (!window.confirm("Remove your stored Gemini API key and switch LifeAI back to local deterministic mode?")) {
      return;
    }
    const res = await fetch("/api/ai/config", { method: "DELETE" });
    const json = await res.json();
    if (json.ok) {
      setAiConfig(json.data.config);
      setAiProvider("none");
      setAllowExternalAi(false);
      setShareSensitiveContext(false);
      setApiKeyInput("");
      setReplacingKey(false);
      setTestBanner(null);
      toast.success("API key removed");
    }
  }

  async function handleDeleteAccount() {
    if (!window.confirm("Permanently delete your account and all LifeOS records?")) return;
    const res = await fetch("/api/profile", { method: "DELETE" });
    const json = await res.json();
    if (!json.ok) {
      toast.error(json.error?.message || "Account deletion failed");
      return;
    }
    toast.success("Account deleted.");
    router.push("/login");
  }

  async function handleResetDemo() {
    const res = await fetch("/api/auth/demo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reset: true }),
    });
    if (res.ok) {
      toast.success("Demo workspace reset to initial sample state.");
      window.location.reload();
    }
  }

  if (!profile) return <Skeleton className="h-72" />;

  const showSection = (id: SettingsSection) => section === id;

  const savedProvider = aiConfig?.provider === "gemini" ? "gemini" : "none";
  const hasUnsavedAiChanges = Boolean(
    aiConfig &&
      (aiProvider !== savedProvider ||
        selectedModel !== aiConfig.selectedModel ||
        allowExternalAi !== aiConfig.allowExternalAi ||
        shareSensitiveContext !== aiConfig.shareSensitiveContext ||
        Boolean(apiKeyInput.trim()))
  );

  const statusBadge = (() => {
    if (hasUnsavedAiChanges) {
      return <Badge variant="warning">Unsaved Configuration (Draft)</Badge>;
    }
    if (savedProvider === "none") return <Badge variant="secondary">Active: Local Calculations</Badge>;
    if (aiConfig?.providerAvailable && aiConfig.isVerified) {
      return <Badge variant="success">Active &amp; Verified • Gemini</Badge>;
    }
    if (aiConfig?.providerAvailable) return <Badge variant="warning">Active (Unverified) • Gemini</Badge>;
    return <Badge variant="outline">Saved: Gemini • Local Fallback Active</Badge>;
  })();

  const enabledModules =
    profile.enabled_modules ?? [
      "dashboard", "ai", "inbox", "finance", "time", "academics", "career", "vault", "habits", "brain", "timeline", "settings",
    ];

  const NAV_ITEMS = [
    { id: "profile" as const, label: "Profile", icon: User },
    { id: "appearance" as const, label: "Appearance", icon: Palette },
    { id: "modules" as const, label: "Workspace", icon: LayoutGrid },
    { id: "notifications" as const, label: "Notifications", icon: Bell },
    { id: "lifeai" as const, label: "LifeAI", icon: Sparkles },
    { id: "integrations" as const, label: "Imports & Integrations", icon: Calendar },
    { id: "automations" as const, label: "Automations", icon: Zap },
    { id: "security" as const, label: "Security", icon: Shield },
    { id: "privacy" as const, label: "Data & Privacy", icon: Download },
  ];

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings &amp; Preferences</h1>
        <p className="text-xs text-muted-foreground">
          Manage your profile, 12-theme Appearance Studio, workspace visibility, LifeAI key setup, imports, and data ownership
        </p>
      </div>

      {/* Dedicated Settings Layout: Sidebar on Desktop, Scrollable Pill Bar on Mobile */}
      <div className="grid gap-6 md:grid-cols-[210px_1fr] items-start">
        <nav aria-label="Settings Sections" className="flex md:flex-col gap-1 overflow-x-auto pb-1 md:pb-0">
          {NAV_ITEMS.map((tab) => {
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => selectSection(tab.id)}
                aria-current={active ? "page" : undefined}
                className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors ${
                  active
                    ? "bg-primary/10 text-primary font-semibold"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                <tab.icon className="h-3.5 w-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="space-y-5 min-w-0">

      {showSection("profile") && (
        <Card>
          <CardHeader>
            <CardTitle>Profile &amp; Regional Settings</CardTitle>
            <CardDescription>Identity, primary mode, currency, and timezone formatting</CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSaveProfilePatch({
                  full_name: profile.full_name,
                  mode: profile.mode,
                  currency: profile.currency,
                  locale: profile.currency === "INR" ? "en-IN" : "en-US",
                  timezone: profile.timezone,
                });
              }}
              className="space-y-4"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="settings-fullname" className="text-xs font-medium">Full Name</label>
                  <Input
                    id="settings-fullname"
                    value={profile.full_name}
                    onChange={(e) => setProfile({ ...profile, full_name: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="settings-mode" className="text-xs font-medium">Workspace Focus</label>
                  <Select
                    id="settings-mode"
                    value={profile.mode}
                    onChange={(e) => setProfile({ ...profile, mode: e.target.value as UserProfile["mode"] })}
                  >
                    <option value="student">Student</option>
                    <option value="professional">Working Professional</option>
                  </Select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="settings-currency" className="text-xs font-medium">Currency</label>
                  <Select
                    id="settings-currency"
                    value={profile.currency}
                    onChange={(e) => setProfile({ ...profile, currency: e.target.value })}
                  >
                    <option value="INR">INR (₹ Indian Formatting)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                  </Select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="settings-timezone" className="text-xs font-medium">Timezone</label>
                  <Select
                    id="settings-timezone"
                    value={profile.timezone}
                    onChange={(e) => setProfile({ ...profile, timezone: e.target.value })}
                  >
                    <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                    <option value="UTC">UTC</option>
                    <option value="America/New_York">America/New_York</option>
                    <option value="Europe/London">Europe/London</option>
                  </Select>
                </div>
              </div>
              <Button type="submit" disabled={saving}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Save Profile
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {showSection("modules") && (
        <Card>
          <CardHeader>
            <CardTitle>Workspace &amp; Module Visibility</CardTitle>
            <CardDescription>Hide unused modules from the sidebar without deleting any records</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2 text-xs">
              {MODULE_OPTIONS.map((mod) => {
                const checked = enabledModules.includes(mod.id);
                return (
                  <label
                    key={mod.id}
                    className="flex items-center gap-2 rounded-xl border border-border px-3 py-2 cursor-pointer hover:bg-muted/40"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? Array.from(new Set([...enabledModules, mod.id]))
                          : enabledModules.filter((m) => m !== mod.id);
                        setProfile({ ...profile, enabled_modules: next });
                      }}
                    />
                    <span>{mod.label}</span>
                  </label>
                );
              })}
            </div>
            <Button
              type="button"
              size="sm"
              disabled={saving}
              onClick={() =>
                void handleSaveProfilePatch(
                  { enabled_modules: profile.enabled_modules ?? enabledModules },
                  "Sidebar module visibility updated"
                )
              }
            >
              <Save className="h-3.5 w-3.5" /> Save Module Visibility
            </Button>
          </CardContent>
        </Card>
      )}

      {showSection("appearance") && <AppearancePanel />}

      {showSection("notifications") && (
        <Card>
          <CardHeader>
            <CardTitle>Notifications &amp; Reminders</CardTitle>
            <CardDescription>Control alerts for subscriptions, deadlines, and daily briefings</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {(
              [
                ["in_app", "In-app notifications & inbox counters"],
                ["subscription_reminders", "Upcoming subscription renewal alerts"],
                ["deadline_reminders", "Academic exam & task deadline reminders"],
                ["daily_briefing", "Show Daily Briefing card on Today dashboard"],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={profile.notification_preferences[k]}
                  onChange={(e) => {
                    const nextPrefs = {
                      ...profile.notification_preferences,
                      [k]: e.target.checked,
                    };
                    setProfile({ ...profile, notification_preferences: nextPrefs });
                  }}
                />
                <span>{label}</span>
              </label>
            ))}
            <Button
              type="button"
              size="sm"
              disabled={saving}
              onClick={() =>
                void handleSaveProfilePatch(
                  { notification_preferences: profile.notification_preferences },
                  "Notification preferences updated"
                )
              }
            >
              <Save className="h-3.5 w-3.5" /> Save Notification Preferences
            </Button>
          </CardContent>
        </Card>
      )}

      {showSection("lifeai") && (
          <Card id="lifeai-configuration">
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-primary" />
                  LifeAI Configuration
                </CardTitle>
                <CardDescription>
                  Use Local Calculations anytime, or connect your own Google Gemini key encrypted with AES-256-GCM.
                </CardDescription>
              </div>
              {statusBadge}
            </CardHeader>
            <CardContent className="space-y-4">
              {aiConfig && (
                <div className="grid gap-1.5 sm:grid-cols-5 rounded-xl border border-border bg-muted/20 p-2.5 text-[11px]">
                  {[
                    {
                      label: "1. Provider Selected",
                      ok: aiProvider === "gemini",
                      sub: aiProvider === "gemini" ? "Gemini" : "Local Calculations",
                    },
                    {
                      label: "2. Key Saved",
                      ok: Boolean(aiConfig.keyConfigured),
                      sub: aiConfig.keyConfigured ? `${aiConfig.keySource}` : "No key saved",
                    },
                    {
                      label: "3. Verified",
                      ok: Boolean(aiConfig.isVerified),
                      sub: aiConfig.isVerified ? "Tested OK" : "Run Test Connection",
                    },
                    {
                      label: "4. External Sharing",
                      ok: Boolean(allowExternalAi),
                      sub: allowExternalAi ? "Enabled" : "Disabled (Private)",
                    },
                    {
                      label: "5. Runtime Engine",
                      ok: Boolean(aiConfig.providerAvailable),
                      sub: aiConfig.providerAvailable ? "Gemini Active" : "Deterministic Fallback",
                    },
                  ].map((st) => (
                    <div
                      key={st.label}
                      className={`rounded-lg border px-2 py-1.5 ${
                        st.ok
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                          : "border-border bg-card text-muted-foreground"
                      }`}
                    >
                      <div className="font-semibold">{st.label}</div>
                      <div className="truncate text-[10px]">{st.sub}</div>
                    </div>
                  ))}
                </div>
              )}
              <form onSubmit={handleSaveAiConfig} className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label htmlFor="settings-ai-provider" className="text-xs font-medium">AI Provider</label>
                    <Select
                      id="settings-ai-provider"
                      value={aiProvider}
                      onChange={(e) => setAiProvider(e.target.value as "none" | "gemini")}
                    >
                      <option value="none">Deterministic Mode (No API Key Required)</option>
                      <option value="gemini">Google Gemini (Official @google/genai SDK)</option>
                      <option value="openai" disabled>OpenAI (Future Extension — Unavailable)</option>
                      <option value="anthropic" disabled>Anthropic Claude (Future Extension — Unavailable)</option>
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label htmlFor="settings-ai-model" className="text-xs font-medium">Gemini Chat Model</label>
                      {aiProvider === "gemini" && (
                        <button
                          type="button"
                          onClick={() => void handleRefreshModels()}
                          disabled={refreshingModels}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline disabled:opacity-50"
                        >
                          <RefreshCw className={`h-3 w-3 ${refreshingModels ? "animate-spin" : ""}`} />
                          Refresh Models
                        </button>
                      )}
                    </div>
                    <Select
                      id="settings-ai-model"
                      disabled={aiProvider === "none"}
                      value={selectedModel}
                      onChange={(e) => setSelectedModel(e.target.value)}
                    >
                      {(aiConfig?.models ?? []).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label} ({m.id}){m.available === false ? " — Not listed on key" : ""}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>

                {aiProvider === "gemini" && (
                  <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-medium">
                        <KeyRound className="h-3.5 w-3.5 text-primary" />
                        <span>Google Gemini API Key</span>
                        {aiConfig?.maskedKey && !replacingKey && (
                          <Badge variant="outline">
                            {aiConfig.maskedKey} ({aiConfig.keySource === "session" ? "Session Cookie" : "AES-256-GCM"})
                          </Badge>
                        )}
                      </div>
                      <a
                        href="https://aistudio.google.com/apikey"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                      >
                        Get API Key <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>

                    {(!aiConfig?.keyConfigured || aiConfig.keySource === "env_dev" || replacingKey) ? (
                      <div className="flex gap-2">
                        <Input
                          id="settings-gemini-key"
                          aria-label="Google Gemini API Key"
                          type={showKeyInput ? "text" : "password"}
                          placeholder="Paste AIza... Google AI Studio key"
                          autoComplete="off"
                          value={apiKeyInput}
                          onChange={(e) => setApiKeyInput(e.target.value)}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          aria-label={showKeyInput ? "Hide API key" : "Show API key"}
                          onClick={() => setShowKeyInput((v) => !v)}
                        >
                          {showKeyInput ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </Button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button type="button" size="sm" variant="outline" onClick={() => setReplacingKey(true)}>
                          Replace Key
                        </Button>
                        <Button type="button" size="sm" variant="outline" onClick={() => void handleRemoveApiKey()}>
                          <Trash2 className="h-3.5 w-3.5" /> Remove Key
                        </Button>
                      </div>
                    )}

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <label htmlFor="settings-key-persistence" className="text-xs font-medium">Key Storage Mode</label>
                        <Select
                          id="settings-key-persistence"
                          value={isDemo ? "session" : persistence}
                          onChange={(e) => setPersistence(e.target.value as "saved" | "session")}
                        >
                          <option value="saved" disabled={isDemo}>
                            {isDemo
                              ? "Encrypted Account Storage (Sign in required)"
                              : "Save encrypted to my account (AES-256-GCM)"}
                          </option>
                          <option value="session">
                            Session-only (Encrypted HTTP-only cookie, cleared on logout)
                          </option>
                        </Select>
                      </div>
                      <div className="flex items-end">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => void handleTestConnection()}
                          disabled={testingKey}
                        >
                          {testingKey ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                          Test Connection
                        </Button>
                      </div>
                    </div>

                    {testBanner && (
                      <div
                        className={`flex items-start gap-2 rounded-md border p-2.5 text-xs ${
                          testBanner.ok
                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                            : "border-destructive/30 bg-destructive/10 text-destructive"
                        }`}
                      >
                        {testBanner.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0" />}
                        <span>{testBanner.message}</span>
                      </div>
                    )}

                    <div className="space-y-2.5 border-t border-border pt-3">
                      <label className="flex items-center gap-2 text-xs font-medium">
                        <input
                          type="checkbox"
                          checked={allowExternalAi}
                          onChange={(e) => setAllowExternalAi(e.target.checked)}
                        />
                        <span>Allow LifeAI to send permitted queries to Google Gemini (off by default)</span>
                      </label>

                      <div className="rounded-md border border-border bg-card p-2.5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold">
                            Granular Module Permissions (Disabled by Default)
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setModulePermissions({
                                finance: true,
                                academics: true,
                                time: true,
                                career: true,
                                habits: true,
                                notes: true,
                                vault: false,
                              })
                            }
                            className="text-[11px] font-medium text-primary hover:underline"
                          >
                            Enable Standard Modules (Excludes Vault)
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 text-xs">
                          {(
                            [
                              ["finance", "Financial data"],
                              ["academics", "Academic data"],
                              ["time", "Calendar & tasks"],
                              ["career", "Career info"],
                              ["habits", "Habits & journals"],
                              ["notes", "BrainOS notes"],
                            ] as const
                          ).map(([modKey, label]) => (
                            <label key={modKey} className="flex items-center gap-1.5 text-[11px]">
                              <input
                                type="checkbox"
                                disabled={!allowExternalAi}
                                checked={modulePermissions[modKey]}
                                onChange={(e) =>
                                  setModulePermissions((prev) => ({ ...prev, [modKey]: e.target.checked }))
                                }
                              />
                              <span>{label}</span>
                            </label>
                          ))}
                        </div>
                      </div>

                      <label className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          disabled={!allowExternalAi}
                          checked={shareSensitiveContext}
                          onChange={(e) => {
                            setShareSensitiveContext(e.target.checked);
                            setModulePermissions((prev) => ({ ...prev, vault: e.target.checked }));
                          }}
                        />
                        <span>Share VaultOS document OCR contents with Gemini (recommended OFF)</span>
                      </label>

                      <div className="flex items-center gap-3 pt-1">
                        <label htmlFor="settings-token-limit" className="text-xs font-medium">
                          Daily Token Budget Limit
                        </label>
                        <Input
                          id="settings-token-limit"
                          type="number"
                          min={1000}
                          max={5000000}
                          value={dailyTokenLimit}
                          onChange={(e) => setDailyTokenLimit(e.target.value)}
                          className="h-8 w-32 text-xs"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {aiConfig && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-xs text-muted-foreground">
                    <span>
                      Today: <strong className="text-foreground">{aiConfig.tokenUsage.sessionTotalTokens.toLocaleString()}</strong>{" "}
                      ({aiConfig.tokenUsage.sessionPromptTokens.toLocaleString()} in / {aiConfig.tokenUsage.sessionCompletionTokens.toLocaleString()} out) • Lifetime:{" "}
                      <strong className="text-foreground">{aiConfig.tokenUsage.lifetimeTotalTokens.toLocaleString()}</strong>
                      {aiConfig.tokenUsage.estimatedCostUsd > 0 ? ` (~$${aiConfig.tokenUsage.estimatedCostUsd.toFixed(4)})` : ""}
                    </span>
                    <span className={hasUnsavedAiChanges ? "font-semibold text-amber-600 dark:text-amber-400" : ""}>
                      {hasUnsavedAiChanges
                        ? `Unsaved changes • Saved runtime: ${aiConfig.activeReason}`
                        : `Saved runtime: ${aiConfig.activeReason}`}
                    </span>
                  </div>
                )}

                <Button type="submit" disabled={savingAi}>
                  {savingAi ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  Save LifeAI Settings
                </Button>
              </form>
            </CardContent>
          </Card>
      )}

      {showSection("integrations") && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-primary" />
                Imports &amp; Integrations Center
              </CardTitle>
              <CardDescription>
                Opt-in data portability tools — screenshots &amp; files processed safely without portal logins
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2 text-xs">
              <div className="rounded-xl border border-border p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Academic Smart Import (Screenshots)</span>
                  <Badge variant="success">Available</Badge>
                </div>
                <p className="text-muted-foreground">
                  Upload My Courses, Class Timetable, Attendance &amp; Results screenshots directly in AcademicOS.
                </p>
                <Button size="sm" variant="outline" asChild>
                  <a href="/academics?tab=smart_import">Open Smart Import</a>
                </Button>
              </div>
              <div className="rounded-xl border border-border p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">ICS Calendar Sync</span>
                  <Badge variant="success">Available</Badge>
                </div>
                <p className="text-muted-foreground">
                  Export your TimeOS &amp; exam schedule as standard `.ics` or import external `.ics` events safely.
                </p>
                <Button size="sm" variant="outline" asChild>
                  <a href="/api/time/ics">
                    <Download className="h-3.5 w-3.5" /> Download Calendar (.ics)
                  </a>
                </Button>
              </div>
              <div className="rounded-xl border border-border p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Bank &amp; UPI Statement CSV</span>
                  <Badge variant="success">Available</Badge>
                </div>
                <p className="text-muted-foreground">
                  Import CSV statements with column mapping &amp; duplicate detection without sharing banking logins.
                </p>
                <Button size="sm" variant="outline" asChild>
                  <a href="/finance">Open Finance CSV Import</a>
                </Button>
              </div>
            </CardContent>
          </Card>
      )}

      {showSection("automations") && <AutomationsPanel />}

      {showSection("security") && (
        <Card>
          <CardHeader>
            <CardTitle>Account &amp; Key Security</CardTitle>
            <CardDescription>
              AES-256-GCM encryption, Row-Level Security, and session hygiene
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-xs text-muted-foreground">
            <p>
              • Persistent Gemini BYOK keys use AES-256-GCM with unique random 96-bit IVs and never leave server memory to client JavaScript.
            </p>
            <p>
              • Session-only keys and offline draft caches are cleared automatically when you click Sign out / Exit Demo.
            </p>
          </CardContent>
        </Card>
      )}

      {showSection("privacy") && (
        <Card>
          <CardHeader>
            <CardTitle>Data Ownership, Export &amp; Account Deletion</CardTitle>
            <CardDescription>
              JSON exports include database records and OCR text (binary attachments remain in private VaultOS storage and BYOK secrets are strictly excluded).
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Button variant="outline" asChild>
              <a href="/api/profile?export=1">
                <Download className="h-4 w-4" /> Export All Data (JSON)
              </a>
            </Button>
            {isDemo ? (
              <Button variant="outline" onClick={() => void handleResetDemo()}>
                <RotateCcw className="h-4 w-4" /> Reset Demo Data
              </Button>
            ) : (
              <Button variant="destructive" onClick={() => void handleDeleteAccount()}>
                <Trash2 className="h-4 w-4" /> Delete Account Permanently
              </Button>
            )}
          </CardContent>
        </Card>
      )}
        </div>
      </div>
    </div>
  );
}
