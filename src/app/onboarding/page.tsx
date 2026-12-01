"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  GraduationCap,
  Loader2,
  Sliders,
  User,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { LifeOsLogo } from "@/components/ui/logo";

const OPTIONAL_MODULES = [
  { id: "finance", label: "Finance" },
  { id: "time", label: "Calendar & Tasks" },
  { id: "academics", label: "Academics" },
  { id: "career", label: "Career" },
  { id: "vault", label: "Documents" },
  { id: "habits", label: "Habits" },
  { id: "brain", label: "Notes" },
];

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = React.useState<1 | 2 | 3>(1);
  const [fullName, setFullName] = React.useState("");
  const [workspaceType, setWorkspaceType] = React.useState<"student" | "professional" | "personal" | "custom">("student");
  const [currency, setCurrency] = React.useState("INR");
  const [timezone, setTimezone] = React.useState("Asia/Kolkata");
  const [themePref, setThemePref] = React.useState<"system" | "light" | "dark">("system");
  const [enabledModules, setEnabledModules] = React.useState<string[]>([
    "dashboard", "ai", "inbox", "finance", "time", "academics", "career", "vault", "habits", "brain", "timeline", "settings",
  ]);
  const [saving, setSaving] = React.useState(false);

  function selectWorkspaceType(next: typeof workspaceType) {
    setWorkspaceType(next);
    if (next === "professional") {
      setEnabledModules([
        "dashboard", "ai", "inbox", "finance", "time", "career", "vault", "habits", "brain", "timeline", "settings",
      ]);
    } else if (next === "personal") {
      setEnabledModules([
        "dashboard", "ai", "inbox", "finance", "time", "vault", "habits", "brain", "timeline", "settings",
      ]);
    } else {
      setEnabledModules([
        "dashboard", "ai", "inbox", "finance", "time", "academics", "career", "vault", "habits", "brain", "timeline", "settings",
      ]);
    }
  }

  async function finishOnboarding(openSettingsAi = false) {
    setSaving(true);
    try {
      const locale = currency === "INR" ? "en-IN" : "en-US";
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: fullName.trim() || "LifeOS Explorer",
          mode: workspaceType === "professional" || workspaceType === "personal" ? "professional" : "student",
          currency,
          locale,
          timezone,
          theme_preference: themePref,
          enabled_modules: enabledModules,
          ai_provider: "none",
          onboarding_completed: true,
        }),
      });
      const json = await res.json();
      if (!json.ok) {
        toast.error(json.error?.message || "Could not save onboarding settings.");
        return;
      }
      toast.success("Workspace ready!");
      router.push(openSettingsAi ? "/settings#lifeai-configuration" : "/dashboard");
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-xl rounded-2xl">
        <CardHeader className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <LifeOsLogo className="h-7 w-7" />
              <span className="text-sm font-semibold">LifeOS Setup</span>
            </div>
            <span className="text-xs text-muted-foreground">Step {step} of 3</span>
          </div>
          <CardTitle className="text-xl">
            {step === 1
              ? "Choose your workspace focus"
              : step === 2
                ? "Configure preferences & modules"
                : "Optional tools & finish"}
          </CardTitle>
          <CardDescription>
            Every optional step can be skipped or customized anytime in Settings.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5">
          {step === 1 && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="onboard-name" className="text-xs font-medium">
                  Your Name (optional)
                </label>
                <Input
                  id="onboard-name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Prabhanjan"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {[
                  {
                    id: "student" as const,
                    label: "Student",
                    desc: "Highlights Academics (SGPA, ESA, attendance) alongside Finance & Career.",
                    icon: GraduationCap,
                  },
                  {
                    id: "professional" as const,
                    label: "Working Professional",
                    desc: "Prioritizes Finance, Calendar, Career & Notes without academic clutter.",
                    icon: Briefcase,
                  },
                  {
                    id: "personal" as const,
                    label: "Personal",
                    desc: "Calm everyday Finance, Habits, Notes, Calendar & Documents.",
                    icon: User,
                  },
                  {
                    id: "custom" as const,
                    label: "Custom Mix",
                    desc: "Choose any combination of modules in the next step.",
                    icon: Sliders,
                  },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => selectWorkspaceType(opt.id)}
                    className={`flex flex-col items-start rounded-xl border p-3.5 text-left transition-colors ${
                      workspaceType === opt.id
                        ? "border-primary bg-primary/10"
                        : "border-border hover:bg-muted/50"
                    }`}
                  >
                    <opt.icon className="mb-1.5 h-4 w-4 text-primary" />
                    <span className="text-sm font-semibold">{opt.label}</span>
                    <span className="mt-1 text-[11px] text-muted-foreground">{opt.desc}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <label htmlFor="onboard-currency" className="text-xs font-medium">Currency</label>
                  <Select id="onboard-currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                  </Select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="onboard-timezone" className="text-xs font-medium">Timezone</label>
                  <Select id="onboard-timezone" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                    <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                    <option value="UTC">UTC</option>
                    <option value="America/New_York">America/New_York</option>
                    <option value="Europe/London">Europe/London</option>
                  </Select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="onboard-theme" className="text-xs font-medium">Theme</label>
                  <Select
                    id="onboard-theme"
                    value={themePref}
                    onChange={(e) => setThemePref(e.target.value as typeof themePref)}
                  >
                    <option value="system">System</option>
                    <option value="light">Horizon Light</option>
                    <option value="dark">Horizon Dark</option>
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <span className="text-xs font-medium">Visible Sidebar Modules</span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {OPTIONAL_MODULES.map((m) => {
                    const checked = enabledModules.includes(m.id);
                    return (
                      <label
                        key={m.id}
                        className="flex cursor-pointer items-center gap-2 rounded-lg border border-border px-2.5 py-2 text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setEnabledModules((prev) =>
                              e.target.checked ? [...prev, m.id] : prev.filter((x) => x !== m.id)
                            )
                          }
                        />
                        <span>{m.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3 text-xs text-muted-foreground">
              <div className="rounded-xl border border-border bg-muted/40 p-3.5 space-y-1.5">
                <p className="font-semibold text-foreground">Zero API Keys Required</p>
                <p>
                  Deterministic FinanceOS math, AcademicOS SGPA/Required ESA calculators, TimeOS schedules, and local LifeAI work out of the box with complete privacy.
                </p>
              </div>
              <div className="rounded-xl border border-border bg-muted/40 p-3.5 space-y-1.5">
                <p className="font-semibold text-foreground">Optional Google Gemini BYOK</p>
                <p>
                  Want conversational reasoning across your allowed modules? You can optionally add an AES-256-GCM encrypted Google Gemini key anytime in Settings.
                </p>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
            <div className="flex gap-2">
              {step > 1 && (
                <Button type="button" variant="ghost" onClick={() => setStep((s) => (s - 1) as 1 | 2)}>
                  <ArrowLeft className="h-3.5 w-3.5" /> Back
                </Button>
              )}
              <Button type="button" variant="ghost" disabled={saving} onClick={() => void finishOnboarding(false)}>
                Skip &amp; Enter Today
              </Button>
            </div>

            {step < 3 ? (
              <Button type="button" onClick={() => setStep((s) => (s + 1) as 2 | 3)}>
                Continue <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            ) : (
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={() => void finishOnboarding(true)}
                >
                  Configure Gemini BYOK
                </Button>
                <Button type="button" disabled={saving} onClick={() => void finishOnboarding(false)}>
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  Finish Setup
                </Button>
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
