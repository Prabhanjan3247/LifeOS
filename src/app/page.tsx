import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  Bot,
  Briefcase,
  CheckCircle2,
  FileText,
  Flame,
  GraduationCap,
  Link2,
  ShieldCheck,
  Sparkles,
  Wallet,
} from "lucide-react";
import { LaunchDemoButton } from "@/components/landing/launch-demo-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LifeOsLogo } from "@/components/ui/logo";
import { getOptionalAuthContext } from "@/lib/auth/session";

const MODULES = [
  { name: "FinanceOS", desc: "Track expenses across UPI, bank, and cash accounts with budgets, goals, and clear forecasts.", icon: Wallet },
  { name: "TimeOS", desc: "Drag-and-drop Kanban tasks, conflict-free calendars, project milestones, and Pomodoro focus.", icon: CheckCircle2 },
  { name: "AcademicOS", desc: "Real-time SGPA/CGPA, What-If grade predictions, PES-style scaling, and attendance alerts.", icon: GraduationCap },
  { name: "CareerOS", desc: "Track internship pipelines, check CGPA eligibility, and match your skills against job descriptions.", icon: Briefcase },
  { name: "VaultOS", desc: "Store receipts, tickets, certificates, and resumes securely with OCR search and expiry reminders.", icon: FileText },
  { name: "HabitOS", desc: "Build daily streaks, check interactive habit calendars, and log routine journals.", icon: Flame },
  { name: "BrainOS", desc: "Write Markdown notes, save bookmarks, connect ideas, and search your personal knowledge base.", icon: BookOpen },
  { name: "Smart Capture & LifeAI", desc: "Drop in a ticket or receipt to review suggested expenses, events, and tasks before saving.", icon: Bot },
];

const FAQS = [
  {
    q: "Does LifeOS modify my finances or calendar automatically without asking?",
    a: "No. Every Smart Capture extraction and LifeAI suggestion is staged for your review. Nothing is saved until you edit and click Approve.",
  },
  {
    q: "Do I need an OpenAI or Gemini API key to use LifeOS?",
    a: "No. All financial totals, budgets, SGPA/CGPA calculations, attendance forecasts, and LifeAI queries work out of the box using verified backend logic.",
  },
  {
    q: "Is demo data kept separate from real user accounts?",
    a: "Yes. Exploring the interactive demo uses an isolated sandbox clearly badged as Demo Mode, while signed-in accounts store private data isolated to your user ID.",
  },
];

export default async function LandingPage() {
  const ctx = await getOptionalAuthContext();
  if (ctx) {
    redirect("/dashboard");
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b border-border bg-card/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <div className="flex items-center gap-2.5 font-semibold">
            <LifeOsLogo className="h-8 w-8" />
            <span>LifeOS</span>
          </div>
          <div className="flex items-center gap-3">
            <a
              href="https://github.com/Prabhanjan3247/LifeOS"
              target="_blank"
              rel="noreferrer"
              className="hidden text-xs text-muted-foreground hover:text-foreground sm:inline"
            >
              GitHub
            </a>
            <Button variant="ghost" asChild>
              <Link href="/login">Sign in</Link>
            </Button>
            <Button asChild>
              <Link href="/login?mode=signup">
                Get Started <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-14 space-y-16">
        {/* Hero */}
        <section className="mx-auto max-w-3xl text-center space-y-5">
          <Badge className="px-3 py-1">
            <Sparkles className="mr-1.5 h-3.5 w-3.5" />
            Your Personal Life Operating System
          </Badge>
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
            Manage money, grades, schedule, career &amp; notes in one calm place.
          </h1>
          <p className="text-base text-muted-foreground sm:text-lg">
            Stop juggling disconnected spreadsheets, expense trackers, calendars, and drive folders.
            LifeOS connects your daily life and lets you review every AI suggestion before it saves.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <LaunchDemoButton label="Launch Interactive Demo" />
            <Button size="lg" variant="outline" asChild>
              <Link href="/login?mode=signup">
                Create Free Account <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </div>
        </section>

        {/* Authentic Product Workspace Preview */}
        <section aria-label="Product Preview" className="rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <LifeOsLogo className="h-6 w-6" />
              <span className="text-sm font-semibold">Live LifeOS Dashboard &amp; Workflow Preview</span>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="outline">Asia/Kolkata (IST)</Badge>
              <Badge variant="secondary">3 Connected Cross-Module Records</Badge>
            </div>
          </div>

          {/* KPI Preview Strip */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-border bg-background p-3.5">
              <div className="text-[11px] text-muted-foreground">Received Income</div>
              <div className="mt-1 text-xl font-bold text-emerald-600 dark:text-emerald-400">₹35,000</div>
              <div className="text-[11px] text-muted-foreground">+ ₹8,000 scheduled separately</div>
            </div>
            <div className="rounded-xl border border-border bg-background p-3.5">
              <div className="text-[11px] text-muted-foreground">Actual Cumulative CGPA</div>
              <div className="mt-1 text-xl font-bold text-indigo-600 dark:text-indigo-400">8.85</div>
              <div className="text-[11px] text-muted-foreground">Standard + 5-Cr Lab scaling</div>
            </div>
            <div className="rounded-xl border border-border bg-background p-3.5">
              <div className="text-[11px] text-muted-foreground">Pending Tasks</div>
              <div className="mt-1 text-xl font-bold">3 Active</div>
              <div className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">1 overdue • 1 today • 1 upcoming</div>
            </div>
            <div className="rounded-xl border border-border bg-background p-3.5">
              <div className="text-[11px] text-muted-foreground">CareerOS Eligibility</div>
              <div className="mt-1 text-xl font-bold">Eligible (8.85 ≥ 8.0)</div>
              <div className="text-[11px] text-muted-foreground">Mandatory vs optional skills split</div>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {/* Mini Spend Trend Bar Visual */}
            <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">FinanceOS Spending Trend</span>
                <span className="text-[11px] text-muted-foreground">INR Minor-Unit Precision</span>
              </div>
              <div className="flex h-20 items-end gap-2 pt-2" aria-hidden="true">
                {[38, 65, 24, 82, 46, 92, 54].map((h, idx) => (
                  <div key={idx} className="flex-1 flex flex-col items-center gap-1">
                    <div
                      className="w-full rounded-t bg-indigo-500/80 dark:bg-indigo-400/80"
                      style={{ height: `${h}%` }}
                    />
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Track bank, UPI, and cash accounts with month filters, CSV import/export, and split settlements.
              </p>
            </div>

            {/* Academic Calculator Preview */}
            <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">AcademicOS Required ESA</span>
                <Badge variant="outline" className="text-[10px]">PES Scheme</Badge>
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between rounded border border-border bg-card px-2.5 py-1.5">
                  <span>DBMS (Internal: 42.5/50)</span>
                  <span className="font-mono font-medium">A: 75/100 • S: 95/100</span>
                </div>
                <div className="flex justify-between rounded border border-border bg-card px-2.5 py-1.5">
                  <span>ML &amp; Lab (5 Cr: ESA+Lab/120×50)</span>
                  <span className="font-mono font-medium">76.58%</span>
                </div>
                <div className="flex justify-between rounded border border-border bg-card px-2.5 py-1.5 text-amber-600 dark:text-amber-400">
                  <span>Computer Networks (13/19)</span>
                  <span className="font-mono font-medium">Attend next 5 classes</span>
                </div>
              </div>
            </div>

            {/* Smart Capture Approval Staging Preview */}
            <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Link2 className="h-3.5 w-3.5 text-indigo-500" />
                Smart Capture Review Queue
              </div>
              <div className="rounded-lg border border-border bg-card p-2.5 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-medium">IndiGo_BLR_DEL_Ticket.pdf</span>
                  <Badge variant="warning" className="text-[10px]">Staged</Badge>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Proposes ₹5,450 travel expense, 07:00 AM IST calendar flight, and check-in checklist — edit &amp; approve before saving.
                </p>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Nothing is written to FinanceOS, TimeOS, or VaultOS until you explicitly approve it.
              </p>
            </div>
          </div>
        </section>

        {/* 8 Modules Grid */}
        <section className="space-y-6">
          <div className="text-center space-y-1">
            <h2 className="text-2xl font-bold tracking-tight">Everything connected, zero clutter</h2>
            <p className="text-sm text-muted-foreground">
              Built for university students and working professionals.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {MODULES.map((m) => (
              <Card key={m.name} className="transition-colors hover:border-indigo-500/40">
                <CardHeader className="pb-2">
                  <m.icon className="mb-2 h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                  <CardTitle>{m.name}</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-xs leading-relaxed text-muted-foreground">{m.desc}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/* FAQ */}
        <section className="space-y-4">
          <h2 className="text-xl font-bold tracking-tight">Frequently Asked Questions</h2>
          <div className="grid gap-4 md:grid-cols-3">
            {FAQS.map((item) => (
              <Card key={item.q}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">{item.q}</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-xs leading-relaxed text-muted-foreground">{item.a}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/* Privacy & About Footer */}
        <footer className="rounded-2xl border border-border bg-card p-6 space-y-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
              <div>
                <h2 className="text-sm font-semibold">Privacy &amp; Data Ownership</h2>
                <p className="text-xs text-muted-foreground mt-1">
                  Your records and uploaded documents stay private to your account. You can export your
                  entire workspace as JSON or permanently delete your account anytime in Settings.
                </p>
              </div>
            </div>
            <div className="flex gap-2 shrink-0">
              <Button variant="outline" size="sm" asChild>
                <a
                  href="https://github.com/Prabhanjan3247/LifeOS"
                  target="_blank"
                  rel="noreferrer"
                >
                  Source on GitHub
                </a>
              </Button>
              <Button size="sm" asChild>
                <Link href="/login">Sign in</Link>
              </Button>
            </div>
          </div>
          <div className="border-t border-border pt-3 flex flex-wrap justify-between gap-3 text-[11px] text-muted-foreground">
            <span>LifeOS — Built by Prabhanjan</span>
            <div className="flex flex-wrap items-center gap-4">
              <Link href="/privacy" className="hover:text-foreground underline">
                Privacy Policy
              </Link>
              <Link href="/terms" className="hover:text-foreground underline">
                Terms of Service
              </Link>
              <Link href="/login?mode=signup" className="hover:text-foreground underline">
                Create Free Account
              </Link>
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}
