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
  ShieldCheck,
  Sparkles,
  Wallet,
} from "lucide-react";
import { InteractiveLandingPreview } from "@/components/landing/interactive-preview";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LifeOsLogo } from "@/components/ui/logo";
import { getOptionalAuthContext } from "@/lib/auth/session";

const MODULES = [
  {
    name: "FinanceOS",
    desc: "Accurate spending calculations down to the paise across bank, UPI, and cash accounts with budgets, goals, and clear forecasts.",
    icon: Wallet,
  },
  {
    name: "TimeOS",
    desc: "Draggable Kanban boards, calendar conflict detection, project milestones, and a persistent Pomodoro focus timer.",
    icon: CheckCircle2,
  },
  {
    name: "AcademicOS",
    desc: "Real-time SGPA and CGPA tracking with customizable university grading schemes, including laboratory-weighted courses.",
    icon: GraduationCap,
  },
  {
    name: "CareerOS",
    desc: "Track internship pipelines, check actual CGPA eligibility cutoffs, and separate required vs optional job skills.",
    icon: Briefcase,
  },
  {
    name: "VaultOS",
    desc: "Store PDF, PNG, JPEG, WebP, TXT, CSV, and MD files (up to 25 MB each, 1 GB workspace) with private signed links and expiry alerts.",
    icon: FileText,
  },
  {
    name: "HabitOS",
    desc: "Track habits and daily reflections with interactive completion calendars, streak recovery, and personal goals.",
    icon: Flame,
  },
  {
    name: "BrainOS",
    desc: "Write Markdown notes, organize research bookmarks, link related ideas, and search notes quickly with relevant citations.",
    icon: BookOpen,
  },
  {
    name: "Smart Capture & LifeAI",
    desc: "Upload a receipt or flight ticket to review and edit proposed expenses, events, and tasks before anything is saved.",
    icon: Bot,
  },
];

const FAQS = [
  {
    q: "Does LifeOS save changes automatically without asking?",
    a: "No. Every Smart Capture extraction and LifeAI suggestion is staged in your approval inbox. Nothing is written until you review, edit, and click Approve.",
  },
  {
    q: "Do I need an external AI API key to use LifeOS?",
    a: "No. All financial totals, budgets, SGPA/CGPA calculations, attendance recovery metrics, and default LifeAI queries run deterministically on our server without external API keys.",
  },
  {
    q: "Which file formats and sizes are supported in VaultOS & Smart Capture?",
    a: "You can upload PDF, PNG, JPEG, WebP, TXT, CSV, and Markdown files up to 25 MB per file. Image OCR runs in your browser locally or via optional background worker fallback.",
  },
  {
    q: "Is demo data isolated from real user accounts?",
    a: "Yes. /demo opens a cookie-scoped sample sandbox completely isolated from Supabase production tables and personal user accounts.",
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
          <nav aria-label="Landing Navigation" className="hidden md:flex items-center gap-5 text-xs font-medium text-muted-foreground">
            <a href="#preview" className="hover:text-foreground">Preview</a>
            <a href="#modules" className="hover:text-foreground">Modules</a>
            <a href="#faq" className="hover:text-foreground">FAQ</a>
            <a
              href="https://github.com/Prabhanjan3247/LifeOS"
              target="_blank"
              rel="noreferrer"
              className="hover:text-foreground"
            >
              GitHub
            </a>
            <Link href="/demo" className="hover:text-foreground">Demo</Link>
          </nav>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" asChild className="md:hidden">
              <Link href="/demo">Demo</Link>
            </Button>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/login">Sign In</Link>
            </Button>
            <Button size="sm" asChild>
              <Link href="/login?mode=signup">
                Get Started <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-12 space-y-16">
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
            LifeOS connects your daily life and lets you review every suggestion before it saves.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button size="lg" asChild>
              <Link href="/demo">
                <Sparkles className="h-4 w-4" />
                Launch Interactive Demo
              </Link>
            </Button>
            <Button size="lg" variant="outline" asChild>
              <Link href="/login?mode=signup">
                Create Free Account <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </div>
          <div className="text-xs text-muted-foreground">
            Bookmarkable demo link:{" "}
            <Link href="/demo" className="font-mono underline hover:text-foreground">
              lifeosly.vercel.app/demo
            </Link>
          </div>
        </section>

        {/* Interactive Tabbed Product Preview */}
        <InteractiveLandingPreview />

        {/* 8 Modules Grid */}
        <section id="modules" className="space-y-6">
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
        <section id="faq" className="space-y-4">
          <h2 className="text-xl font-bold tracking-tight">Frequently Asked Questions</h2>
          <div className="grid gap-4 sm:grid-cols-2">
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
                <h2 className="text-sm font-semibold">Privacy, AI Transparency &amp; Data Ownership</h2>
                <p className="text-xs text-muted-foreground mt-1">
                  Core financial, academic, and LifeAI calculations run deterministically on our server. Export your
                  database workspace as JSON or delete your account anytime in Settings.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <Button variant="outline" size="sm" asChild>
                <Link href="/demo">Try /demo</Link>
              </Button>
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
                <Link href="/login">Sign In</Link>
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
              <a
                href="https://github.com/Prabhanjan3247/LifeOS/issues"
                target="_blank"
                rel="noreferrer"
                className="hover:text-foreground underline"
              >
                Report an Issue (GitHub)
              </a>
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
