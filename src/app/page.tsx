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
              <Link href="/login">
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
              <Link href="/login">
                Create Free Account <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </div>
        </section>

        {/* Product Dashboard Preview */}
        <section aria-label="Product Preview" className="rounded-2xl border border-border bg-card p-6 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <LifeOsLogo className="h-6 w-6" />
              <span className="text-sm font-semibold">Live Workspace Preview</span>
            </div>
            <Badge variant="secondary">Connected Cross-Module Intelligence</Badge>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-2">
              <div className="text-xs font-medium text-muted-foreground">FinanceOS Snapshot</div>
              <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">₹35,000</div>
              <div className="text-xs text-muted-foreground">
                Received income • Budget utilization tracked automatically in INR
              </div>
            </div>
            <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-2">
              <div className="text-xs font-medium text-muted-foreground">AcademicOS &amp; CareerOS</div>
              <div className="text-2xl font-bold text-indigo-600 dark:text-indigo-400">8.85 CGPA</div>
              <div className="text-xs text-muted-foreground">
                Standard &amp; 5-credit lab scaling • Placement eligibility checked automatically
              </div>
            </div>
            <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Link2 className="h-3.5 w-3.5 text-indigo-500" />
                Smart Capture Example
              </div>
              <div className="text-sm font-semibold">Upload 1 Flight Ticket →</div>
              <div className="text-xs text-muted-foreground">
                Proposes a Calendar trip, Travel expense, and Check-in checklist for your approval.
              </div>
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
          <div className="border-t border-border pt-3 flex flex-wrap justify-between gap-2 text-[11px] text-muted-foreground">
            <span>LifeOS — Built by Prabhanjan</span>
            <span>Terms: Personal productivity tool; no banking credentials or automated job submissions.</span>
          </div>
        </footer>
      </main>
    </div>
  );
}
