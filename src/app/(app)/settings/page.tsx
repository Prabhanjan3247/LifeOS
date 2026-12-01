"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { UserAiConfigSummary, UserProfile } from "@/types/lifeos";

export default function SettingsPage() {
  const router = useRouter();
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
      if (cfg.keySource === "session") setPersistence("session");
    }
  }, []);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: profile.full_name,
          mode: profile.mode,
          currency: profile.currency,
          locale: profile.currency === "INR" ? "en-IN" : "en-US",
          timezone: profile.timezone,
          notification_preferences: profile.notification_preferences,
        }),
      });
      if (res.ok) {
        toast.success("Preferences updated");
        router.refresh();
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
        if (result.activeModel) {
          setSelectedModel(result.activeModel);
        }
        if (Array.isArray(result.models) && aiConfig) {
          setAiConfig({ ...aiConfig, models: result.models, isVerified: Boolean(result.ok) });
        }
        if (result.ok) {
          toast.success("Gemini connection verified");
        } else {
          toast.error(result.message || "Connection test failed");
        }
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
      if (json.data.verificationMessage) {
        toast.warning(json.data.verificationMessage);
      } else {
        toast.success("LifeAI configuration saved securely");
      }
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

  const statusBadge = (() => {
    if (aiProvider === "none" || !aiConfig?.keyConfigured) {
      return <Badge variant="secondary">Deterministic (Local)</Badge>;
    }
    if (aiConfig.isVerified) {
      return <Badge variant="success">Connected • Gemini</Badge>;
    }
    return <Badge variant="warning">Key Saved • Verify</Badge>;
  })();

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings &amp; Data Privacy</h1>
        <p className="text-xs text-muted-foreground">
          Configure workspace mode, INR/currency formatting, LifeAI BYOK Gemini integration, exports &amp; deletion
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Profile &amp; Workspace Preferences</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="settings-fullname" className="text-xs font-medium">
                  Full Name
                </label>
                <Input
                  id="settings-fullname"
                  value={profile.full_name}
                  onChange={(e) => setProfile({ ...profile, full_name: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="settings-mode" className="text-xs font-medium">
                  Mode
                </label>
                <Select
                  id="settings-mode"
                  value={profile.mode}
                  onChange={(e) =>
                    setProfile({ ...profile, mode: e.target.value as UserProfile["mode"] })
                  }
                >
                  <option value="student">Student</option>
                  <option value="professional">Working Professional</option>
                </Select>
              </div>
              <div className="space-y-1">
                <label htmlFor="settings-currency" className="text-xs font-medium">
                  Currency
                </label>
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
                <label htmlFor="settings-timezone" className="text-xs font-medium">
                  Timezone
                </label>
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
              Save Preferences
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card id="lifeai-configuration">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" />
              LifeAI Configuration (BYOK)
            </CardTitle>
            <CardDescription>
              Use the offline deterministic engine anytime, or bring your own Google Gemini API key encrypted with AES-256-GCM.
            </CardDescription>
          </div>
          {statusBadge}
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveAiConfig} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="settings-ai-provider" className="text-xs font-medium">
                  AI Provider
                </label>
                <Select
                  id="settings-ai-provider"
                  value={aiProvider}
                  onChange={(e) => {
                    const next = e.target.value as "none" | "gemini";
                    setAiProvider(next);
                    if (next === "gemini" && !aiConfig?.allowExternalAi) {
                      setAllowExternalAi(true);
                    }
                  }}
                >
                  <option value="none">Deterministic Mode (No API Key Required)</option>
                  <option value="gemini">Google Gemini (Official @google/genai SDK)</option>
                  <option value="openai" disabled>
                    OpenAI (Future Extension — Unavailable)
                  </option>
                  <option value="anthropic" disabled>
                    Anthropic Claude (Future Extension — Unavailable)
                  </option>
                </Select>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label htmlFor="settings-ai-model" className="text-xs font-medium">
                    Gemini Model
                  </label>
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
                      {m.label} ({m.id})
                      {m.available === false ? " — Not listed on key" : ""}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            {aiProvider === "gemini" && (
              <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3.5">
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
                  <div className="space-y-2">
                    <label htmlFor="settings-gemini-key" className="sr-only">
                      Google Gemini API Key
                    </label>
                    <div className="flex gap-2">
                      <Input
                        id="settings-gemini-key"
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
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setReplacingKey(true)}
                    >
                      Replace Key
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void handleRemoveApiKey()}
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Remove Key
                    </Button>
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label htmlFor="settings-key-persistence" className="text-xs font-medium">
                      Key Storage Mode
                    </label>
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

                  <div className="flex items-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void handleTestConnection()}
                      disabled={testingKey}
                    >
                      {testingKey ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <ShieldCheck className="h-4 w-4" />
                      )}
                      Test Connection
                    </Button>
                  </div>
                </div>

                {!aiConfig?.encryptionConfigured && !isDemo && (
                  <p className="text-[11px] text-amber-500">
                    Note: `LIFEAI_ENCRYPTION_KEY` is not yet configured on the server; production persistent saves require it in Vercel environment variables.
                  </p>
                )}

                {testBanner && (
                  <div
                    className={`flex items-start gap-2 rounded-md border p-2.5 text-xs ${
                      testBanner.ok
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                        : "border-destructive/30 bg-destructive/10 text-destructive"
                    }`}
                  >
                    {testBanner.ok ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    ) : (
                      <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    )}
                    <span>{testBanner.message}</span>
                  </div>
                )}

                <div className="space-y-2 border-t border-border pt-2.5">
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={allowExternalAi}
                      onChange={(e) => setAllowExternalAi(e.target.checked)}
                    />
                    <span>
                      Allow LifeAI to send selected workspace queries &amp; tool outputs to Google Gemini
                    </span>
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={shareSensitiveContext}
                      onChange={(e) => setShareSensitiveContext(e.target.checked)}
                    />
                    <span>
                      Allow sharing VaultOS document OCR text with Gemini (recommended OFF unless needed)
                    </span>
                  </label>
                </div>
              </div>
            )}

            {aiConfig && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-xs text-muted-foreground">
                <span>
                  Usage: <strong className="text-foreground">{aiConfig.tokenUsage.sessionTotalTokens.toLocaleString()}</strong> tokens today •{" "}
                  <strong className="text-foreground">{aiConfig.tokenUsage.lifetimeTotalTokens.toLocaleString()}</strong> lifetime ({aiConfig.tokenUsage.requestsCount} calls)
                </span>
                <span>Keys are server-side only &amp; excluded from JSON exports</span>
              </div>
            )}

            <Button type="submit" disabled={savingAi}>
              {savingAi ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save LifeAI Settings
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Data Export, Demo Reset &amp; Account Deletion</CardTitle>
          <CardDescription>
            Download a full JSON archive of your LifeOS data, reset demo data, or permanently remove your account.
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
    </div>
  );
}
