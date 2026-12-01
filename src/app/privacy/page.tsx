import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LifeOsLogo } from "@/components/ui/logo";

export const metadata = {
  title: "Privacy Policy — LifeOS",
  description: "How LifeOS isolates personal workspaces, protects documents, and supports full data export and deletion.",
};

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4">
          <Link href="/" className="flex items-center gap-2 font-semibold">
            <LifeOsLogo className="h-7 w-7" />
            <span>LifeOS</span>
          </Link>
          <Button variant="ghost" size="sm" asChild>
            <Link href="/">
              <ArrowLeft className="h-4 w-4" /> Back to Home
            </Link>
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-10 space-y-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="h-4 w-4" /> Data Ownership &amp; Tenant Isolation
          </div>
          <h1 className="text-3xl font-bold tracking-tight">Privacy Policy</h1>
          <p className="text-xs text-muted-foreground">Effective December 2026 • Applicable to https://lifeosly.vercel.app</p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>1. Private User Accounts vs. Interactive Demo Sandbox</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p>
              When you explore LifeOS via <strong>Launch Interactive Demo</strong>, you interact with an isolated,
              cookie-scoped demonstration sandbox loaded with synthetic sample data (Aarav Sharma). Demo sessions
              never read from or write to real Supabase user tables.
            </p>
            <p>
              When you sign up for a personal account, your data is isolated by PostgreSQL Row-Level Security
              (<code className="rounded bg-muted px-1 py-0.5 text-xs">auth.uid() = user_id</code>) so only your authenticated session can read or modify your records.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>2. Uploaded Documents &amp; Smart Capture Staging</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p>
              Files uploaded to VaultOS are stored in a private storage bucket scoped under your user folder and accessed
              solely through short-lived (120-second) signed URLs.
            </p>
            <p>
              Text analyzed in Smart Capture is staged inside an approval queue first. No document record, financial transaction,
              or calendar event is written to permanent modules unless you review and click <strong>Approve</strong>.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>3. AI Processing &amp; Secrets Hygiene</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p>
              LifeAI defaults to deterministic backend computations that run entirely on your LifeOS server without sending
              prompts to third-party AI APIs. If you enable an optional external AI provider, API keys remain strictly on the
              server and untrusted document excerpts are wrapped as passive data blocks.
            </p>
            <p>
              LifeOS never asks for or stores bank login passwords, UPI PINs, or third-party credentials.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>4. Data Export &amp; Permanent Account Deletion</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p>
              You can download a complete JSON archive of your workspace anytime from <strong>Settings → Export All Data</strong>,
              or permanently delete your account, Vault files, and associated database rows via <strong>Delete Account Permanently</strong>.
            </p>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
