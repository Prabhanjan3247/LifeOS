"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, GraduationCap, Briefcase, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";

export default function OnboardingPage() {
  const router = useRouter();
  const [fullName, setFullName] = React.useState("");
  const [mode, setMode] = React.useState<"student" | "professional">("student");
  const [currency, setCurrency] = React.useState("INR");
  const [timezone, setTimezone] = React.useState("Asia/Kolkata");
  const [aiProvider, setAiProvider] = React.useState<"none" | "openai" | "gemini" | "anthropic">("none");
  const [saving, setSaving] = React.useState(false);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const locale = currency === "INR" ? "en-IN" : "en-US";
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: fullName || "LifeOS User",
          mode,
          currency,
          locale,
          timezone,
          ai_provider: aiProvider,
          onboarding_completed: true,
        }),
      });
      const json = await res.json();
      if (!json.ok) {
        toast.error(json.error?.message || "Could not save onboarding settings.");
        return;
      }
      toast.success("Workspace personalized!");
      router.push("/dashboard");
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-xl">
        <CardHeader>
          <CardTitle className="text-lg">Personalize your LifeOS</CardTitle>
          <CardDescription>
            Choose your workspace mode, currency formatting, and preferences. You can change these anytime in Settings.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="space-y-5">
            <div className="space-y-1.5">
              <label htmlFor="onboard-name" className="text-xs font-medium">Your Name</label>
              <Input
                id="onboard-name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Aarav Sharma"
                required
              />
            </div>

            <div className="space-y-2">
              <span className="text-xs font-medium">Primary Mode</span>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setMode("student")}
                  className={`flex flex-col items-start rounded-xl border p-4 text-left transition-colors ${
                    mode === "student"
                      ? "border-indigo-600 bg-indigo-600/10"
                      : "border-border hover:bg-muted/50"
                  }`}
                >
                  <GraduationCap className="mb-2 h-5 w-5 text-indigo-500" />
                  <span className="text-sm font-semibold">Student Mode</span>
                  <span className="mt-1 text-xs text-muted-foreground">
                    Highlights AcademicOS (SGPA, ISA/ESA, attendance) alongside Finance &amp; Career.
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setMode("professional")}
                  className={`flex flex-col items-start rounded-xl border p-4 text-left transition-colors ${
                    mode === "professional"
                      ? "border-indigo-600 bg-indigo-600/10"
                      : "border-border hover:bg-muted/50"
                  }`}
                >
                  <Briefcase className="mb-2 h-5 w-5 text-indigo-500" />
                  <span className="text-sm font-semibold">Working Professional</span>
                  <span className="mt-1 text-xs text-muted-foreground">
                    Focuses on FinanceOS, TimeOS deep work, Career growth, Vault &amp; Habits.
                  </span>
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label htmlFor="onboard-currency" className="text-xs font-medium">Currency</label>
                <Select id="onboard-currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                  <option value="INR">INR (₹ Indian Format)</option>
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
                <label htmlFor="onboard-ai" className="text-xs font-medium">LifeAI Provider</label>
                <Select
                  id="onboard-ai"
                  value={aiProvider}
                  onChange={(e) =>
                    setAiProvider(e.target.value as "none" | "openai" | "gemini" | "anthropic")
                  }
                >
                  <option value="none">Deterministic Fallback (No Key)</option>
                  <option value="openai">OpenAI</option>
                  <option value="gemini">Google Gemini</option>
                  <option value="anthropic">Anthropic Claude</option>
                </Select>
              </div>
            </div>

            <Button type="submit" className="w-full" disabled={saving}>
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              Complete Setup &amp; Open Dashboard
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
