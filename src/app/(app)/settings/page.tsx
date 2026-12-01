"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, Loader2, RotateCcw, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { UserProfile } from "@/types/lifeos";

export default function SettingsPage() {
  const router = useRouter();
  const [profile, setProfile] = React.useState<UserProfile | null>(null);
  const [isDemo, setIsDemo] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    fetch("/api/profile")
      .then((r) => r.json())
      .then((json) => {
        if (json.ok) {
          setProfile(json.data.profile);
          setIsDemo(Boolean(json.data.isDemo));
        }
      });
  }, []);

  async function handleSave(e: React.FormEvent) {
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
          ai_provider: profile.ai_provider,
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

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings &amp; Data Privacy</h1>
        <p className="text-xs text-muted-foreground">
          Configure workspace mode, INR/currency formatting, AI provider, exports &amp; deletion
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Profile &amp; Preferences</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="space-y-4">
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
                <label htmlFor="settings-mode" className="text-xs font-medium">Mode</label>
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

            <div className="space-y-1">
              <label htmlFor="settings-ai" className="text-xs font-medium">LifeAI Provider</label>
              <Select
                id="settings-ai"
                value={profile.ai_provider}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    ai_provider: e.target.value as UserProfile["ai_provider"],
                  })
                }
              >
                <option value="none">Deterministic Fallback (No API Key Required)</option>
                <option value="openai">OpenAI</option>
                <option value="gemini">Google Gemini</option>
                <option value="anthropic">Anthropic Claude</option>
              </Select>
            </div>

            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save Preferences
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
