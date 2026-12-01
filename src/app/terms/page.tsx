import Link from "next/link";
import { ArrowLeft, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LifeOsLogo } from "@/components/ui/logo";

export const metadata = {
  title: "Terms of Service — LifeOS",
  description: "Terms of use, scope, and responsibilities for using the LifeOS personal operating system.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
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
          <div className="inline-flex items-center gap-2 text-xs font-medium text-indigo-600 dark:text-indigo-400">
            <FileText className="h-4 w-4" /> Usage Terms
          </div>
          <h1 className="text-3xl font-bold tracking-tight">Terms of Service</h1>
          <p className="text-xs text-muted-foreground">Effective December 2026 • LifeOS Personal Productivity Platform</p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>1. Personal Productivity Scope</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p>
              LifeOS is a personal organization platform for expense tracking, academic grade &amp; attendance planning,
              scheduling, career pipeline management, document organization, habits, and personal knowledge notes.
            </p>
            <p>
              LifeOS does not perform automated banking transfers, automated university portal logins, or automated
              job submissions on your behalf.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>2. Academic &amp; Financial Estimates</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p>
              SGPA, CGPA, Required ESA targets, attendance recovery counts, and monthly spending projections are computed
              deterministically from the marks, transactions, and rules you configure. Always cross-verify official transcripts
              and bank statements for institutional decisions.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>3. Approval-Gated AI Proposals &amp; BYOK Keys</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p>
              Smart Capture and LifeAI write proposals (transactions, tasks, notes, study schedules, habit logs, and
              record updates) are assistive drafts staged in your Approval Inbox. You remain solely responsible for reviewing
              and approving every action before execution.
            </p>
            <p>
              If you configure your own Google Gemini API key (BYOK), model API usage and quota remain governed by your
              Google AI Studio account terms. You can rotate or remove your key at any time in Settings.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>4. Open-Source License &amp; Support</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm leading-relaxed text-muted-foreground">
            <p>
              Source code is publicly inspectable at{" "}
              <a
                href="https://github.com/Prabhanjan3247/LifeOS"
                target="_blank"
                rel="noreferrer"
                className="text-indigo-600 underline dark:text-indigo-400"
              >
                github.com/Prabhanjan3247/LifeOS
              </a>
              . You retain full ownership of any data or files you store in your account.
            </p>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
