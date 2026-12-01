import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LifeOsLogo } from "@/components/ui/logo";

export const metadata = {
  title: "Privacy Policy & AI Transparency — LifeOS",
  description:
    "How LifeOS handles deterministic processing, browser/worker OCR, external AI providers, private storage, JSON exports, and permanent deletion.",
  alternates: { canonical: "/privacy" },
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
            <ShieldCheck className="h-4 w-4" /> Data Ownership &amp; AI Transparency
          </div>
          <h1 className="text-3xl font-bold tracking-tight">Privacy Policy</h1>
          <p className="text-xs text-muted-foreground">
            Effective December 2026 • Deployed at https://lifeosly.vercel.app
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>1. Account Isolation &amp; Interactive Demo Sandbox</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p>
              Visiting <strong>/demo</strong> or clicking <strong>Launch Interactive Demo</strong> runs in an
              isolated, cookie-scoped sample sandbox. Demo actions never query or write to real Supabase user tables.
            </p>
            <p>
              Registered user accounts store structured records in Supabase PostgreSQL protected by Row-Level
              Security policies (<code className="rounded bg-muted px-1 py-0.5 text-xs">auth.uid() = user_id</code>),
              coupled with server-side authorization checks on every API route.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>2. Deterministic Calculations &amp; BYOK Google Gemini</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p>
              By default (<strong>Deterministic Mode</strong>), all spending totals, monthly/yearly reports,
              SGPA/CGPA calculations, Required ESA targets, attendance recovery math, and LifeAI tool queries execute
              locally on our Next.js server without transmitting any user data to external AI vendors or requiring an API key.
            </p>
            <p>
              If you opt in to <strong>Google Gemini (BYOK)</strong> in <strong>Settings &rarr; LifeAI Configuration</strong>:
            </p>
            <ul className="list-disc pl-5 space-y-1">
              <li>
                Your Gemini API key is validated and executed strictly on the server via{" "}
                <code className="rounded bg-muted px-1 py-0.5 text-xs">@google/genai</code> — never exposed to browser JavaScript
                once saved, never written to <code className="rounded bg-muted px-1 py-0.5 text-xs">localStorage</code>, and
                never included in JSON data exports or AI prompts.
              </li>
              <li>
                Persistent keys are encrypted at rest with <strong>AES-256-GCM</strong> using a unique random IV per record;
                session-only keys are stored in encrypted, HTTP-only session cookies and cleared automatically on sign-out.
              </li>
              <li>
                Only the workspace metrics requested by your query are shared when{" "}
                <em>Allow LifeAI to send selected data to Gemini</em> is enabled. VaultOS OCR document text remains withheld
                unless you explicitly enable sensitive Vault sharing.
              </li>
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>3. OCR Processing &amp; Private Document Storage</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p>
              Supported uploads (PDF, PNG, JPEG, WebP, TXT, CSV, MD up to 25 MB per file) undergo initial image text
              recognition in your browser via <code className="rounded bg-muted px-1 py-0.5 text-xs">tesseract.js</code>.
              For asynchronous background OCR jobs queued by VaultOS, the optional background worker downloads the
              private object from Supabase Storage and runs <code className="rounded bg-muted px-1 py-0.5 text-xs">tesseract.js</code>.
            </p>
            <p>
              VaultOS files are stored in a private Supabase Storage bucket scoped under your user folder and accessed
              via short-lived signed URLs that expire after <strong>120 seconds</strong>. Captures analyzed in Smart Capture
              stay staged in the approval queue and are saved to VaultOS only if you approve them with archiving enabled.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>4. Data Export, Retention &amp; Permanent Deletion</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p>
              <strong>Settings → Export All Data (JSON)</strong> exports all structured LifeOS database tables and
              extracted OCR text across every module. Original binary file attachments stored in VaultOS are excluded
              from the JSON export and should be downloaded individually from VaultOS before account deletion.
            </p>
            <p>
              Clicking <strong>Delete Account Permanently</strong> deletes your queued background jobs, removes your
              files from private Vault storage, deletes your Supabase Auth user (cascading database tables), and revokes
              active authentication sessions.
            </p>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
