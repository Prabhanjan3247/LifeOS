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
  KeyRound,
  ShieldCheck,
  Sparkles,
  Upload,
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
    desc: "Exact rupee-and-paise ledger across UPI, bank, cash, and card accounts with budgets, goals, and statement imports.",
    icon: Wallet,
  },
  {
    name: "TimeOS",
    desc: "Kanban, list, and conflict-detecting calendar unified with exams, interviews, focus timers, and ICS sync.",
    icon: CheckCircle2,
  },
  {
    name: "AcademicOS & Smart Import",
    desc: "SGPA/CGPA tracking, Required ESA, 5-credit lab scaling, attendance recovery, and screenshot-based portal imports.",
    icon: GraduationCap,
  },
  {
    name: "CareerOS",
    desc: "Internship pipelines, actual CGPA cutoff checks, and clear required-vs-optional job skill analysis.",
    icon: Briefcase,
  },
  {
    name: "VaultOS",
    desc: "Private document manager (PDF, PNG, JPEG, WebP, TXT, CSV, MD; up to 25 MB/file and 1 GB workspace storage) with short-lived signed links, expiry alerts, and OCR.",
    icon: FileText,
  },
  {
    name: "HabitOS",
    desc: "Timezone-accurate streaks, habit calendars, personal goals, and synced daily wellness journals.",
    icon: Flame,
  },
  {
    name: "BrainOS",
    desc: "Markdown notes, clickable linked ideas, bookmarks, flashcards, and source-cited knowledge search.",
    icon: BookOpen,
  },
  {
    name: "Smart Capture & LifeAI",
    desc: "Upload tickets or receipts, review extracted vs missing fields, and approve cross-module actions safely.",
    icon: Bot,
  },
];

const FAQS = [
  {
    q: "Does LifeAI require an API key?",
    a: "No. Deterministic financial math, academic calculators, attendance recovery, and core LifeAI queries run deterministically on our server with zero external AI calls or API keys. You can optionally add your own Google Gemini key in Settings.",
  },
  {
    q: "How are BYOK Gemini keys protected?",
    a: "Keys saved to your account are encrypted server-side with AES-256-GCM (unique IV per record). Session-only keys use encrypted HTTP-only cookies—never localStorage and never included in exports.",
  },
  {
    q: "Can AI modify my database without asking?",
    a: "Never. Every Smart Capture bundle and LifeAI proposal enters your Approval Inbox where you review, edit all fields, approve, or discard before any record is saved.",
  },
  {
    q: "How does Academic Smart Import work without portal logins?",
    a: "Upload screenshots of My Courses, Class Timetable, My Attendance, or Results directly in AcademicOS → Smart Import. On-device OCR parses tables, filters electives against your registered subjects, calculates exact attended/conducted percentages, and never asks for university credentials or contacts PESU Academy servers.",
  },
  {
    q: "Can I customize themes and colors?",
    a: "Yes. Settings → Appearance includes 5 Light themes (Horizon, Porcelain, Ivory, Mint, Arctic), 7 Dark themes (Obsidian, Midnight, Nordic, Graphite, Emerald Noir, Mocha, AMOLED), 12 independent accent presets, custom HEX picker, scheduled switching, and density controls.",
  },
  {
    q: "Is /demo isolated from real user accounts?",
    a: "Yes. /demo runs in a cookie-scoped sample sandbox completely isolated from production user databases and personal user accounts.",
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
            <a href="#lifeai" className="hover:text-foreground">LifeAI &amp; BYOK</a>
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
          </nav>
          <div className="flex items-center gap-2">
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
            Your intelligent personal workspace
          </Badge>
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
            Your entire life. Connected.
          </h1>
          <p className="text-base text-muted-foreground sm:text-lg">
            Manage finances, academics, career, tasks and knowledge in one intelligent personal workspace.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button size="lg" asChild>
              <Link href="/demo">
                <Sparkles className="h-4 w-4" />
                Try LifeOS Demo
              </Link>
            </Button>
            <Button size="lg" variant="outline" asChild>
              <Link href="/login?mode=signup">
                Get Started <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Free to start · Optional AI integration · Your data, your control
          </p>
        </section>

        {/* Interactive Tabbed Product Preview */}
        <InteractiveLandingPreview />

        {/* Academic Smart Import + 12 Themes Showcase */}
        <section id="academic-import" className="grid gap-6 lg:grid-cols-2">
          <Card className="p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <GraduationCap className="h-5 w-5 text-primary" />
                <h2 className="text-lg font-bold tracking-tight">Academic Smart Import</h2>
              </div>
              <Badge variant="success" className="text-[10px]">No Portal Login Needed</Badge>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Voluntarily upload screenshots of <strong>My Courses</strong>, <strong>Class Timetable</strong>, <strong>My Attendance</strong>, or <strong>ISA/ESA Results</strong>. LifeOS parses grids locally, filters non-enrolled electives before creating weekly classes, keeps <code>NA</code>/<code>TAL</code> unreleased marks separate from zeros, and calculates exact attendance ratios from numerator/denominator counts.
            </p>
            <p className="text-[11px] text-muted-foreground">
              Independent student-built workflow — zero university credentials collected and no official PES University affiliation or live portal scraping.
            </p>
          </Card>

          <Card className="p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-primary" />
                <h2 className="text-lg font-bold tracking-tight">12 Light &amp; Dark Themes + Custom Accents</h2>
              </div>
              <Badge variant="outline" className="text-[10px]">Zero Flash SSR</Badge>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Switch live between <strong>5 Light themes</strong> (Horizon, Porcelain, Ivory, Mint, Arctic) and <strong>7 Dark themes</strong> (Obsidian, Midnight, Nordic, Graphite, Emerald Noir, Mocha, AMOLED) with 12 accent presets, custom HEX picker, WCAG contrast checks, and comfortable/compact density.
            </p>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {[
                { name: "Horizon", bg: "#F5F7FB", fg: "#635BEB" },
                { name: "Porcelain", bg: "#FAFBFD", fg: "#4F46E5" },
                { name: "Ivory", bg: "#FAF8F4", fg: "#A16207" },
                { name: "Mint", bg: "#F3FAF7", fg: "#059669" },
                { name: "Arctic", bg: "#F2F8FC", fg: "#0284C7" },
                { name: "Obsidian", bg: "#09090B", fg: "#A78BFA" },
                { name: "Midnight", bg: "#0D1322", fg: "#60A5FA" },
                { name: "Nordic", bg: "#111820", fg: "#5EEAD4" },
                { name: "Graphite", bg: "#141619", fg: "#94A3B8" },
                { name: "Emerald Noir", bg: "#0C1411", fg: "#34D399" },
                { name: "Mocha", bg: "#181514", fg: "#D6AD86" },
                { name: "AMOLED", bg: "#000000", fg: "#A78BFA" },
              ].map((sw) => (
                <span
                  key={sw.name}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-[11px] font-medium"
                >
                  <span
                    className="h-3 w-3 rounded-full border border-border"
                    style={{ backgroundColor: sw.bg }}
                  />
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: sw.fg }}
                  />
                  {sw.name}
                </span>
              ))}
            </div>
          </Card>
        </section>

        {/* Hybrid LifeAI + Smart Capture Workflow */}
        <section id="lifeai" className="grid gap-6 lg:grid-cols-2">
          <Card className="p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Bot className="h-5 w-5 text-primary" />
              <h2 className="text-lg font-bold tracking-tight">Hybrid LifeAI &amp; BYOK Gemini</h2>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Combine zero-key deterministic accuracy with optional Google Gemini reasoning (`gemini-3.5-flash-lite`) via Bring Your Own Key.
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2 text-xs">
              <div className="rounded-xl border border-border bg-muted/40 p-3 space-y-1">
                <KeyRound className="h-4 w-4 text-primary" />
                <div className="font-semibold">AES-256-GCM Encrypted</div>
                <div className="text-muted-foreground">Server-only BYOK storage or ephemeral HTTP-only cookie.</div>
              </div>
              <div className="rounded-xl border border-border bg-muted/40 p-3 space-y-1">
                <ShieldCheck className="h-4 w-4 text-emerald-500" />
                <div className="font-semibold">Granular Module Privacy</div>
                <div className="text-muted-foreground">External AI starts OFF by default with per-module gates.</div>
              </div>
            </div>
          </Card>

          <Card className="p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Upload className="h-5 w-5 text-amber-500" />
              <h2 className="text-lg font-bold tracking-tight">Approval-Gated Smart Capture</h2>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Every uploaded ticket, UPI screenshot, notice, or job description follows a transparent human-in-the-loop workflow:
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs">
              {[
                { step: "1. Upload", detail: "Receipt, ticket, or PDF" },
                { step: "2. Review", detail: "Extracted vs missing fields" },
                { step: "3. Edit", detail: "Merchant, amount & date" },
                { step: "4. Approve", detail: "Linked records saved" },
              ].map((s) => (
                <div key={s.step} className="rounded-xl border border-border bg-muted/40 p-2.5">
                  <div className="font-semibold text-foreground">{s.step}</div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">{s.detail}</div>
                </div>
              ))}
            </div>
          </Card>
        </section>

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
              <Card key={m.name} className="transition-colors hover:border-primary/40">
                <CardHeader className="pb-2">
                  <m.icon className="mb-2 h-5 w-5 text-primary" />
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
                  Core financial, academic, and LifeAI calculations run deterministically on our server. Optional
                  Gemini BYOK is disabled by default and keys are stored via AES-256-GCM encryption or session-only
                  HTTP-only cookies. Export your database workspace as JSON or delete your account anytime in Settings.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <Button variant="outline" size="sm" asChild>
                <Link href="/demo">Try Demo</Link>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link href="/login">Sign In</Link>
              </Button>
              <Button size="sm" asChild>
                <Link href="/login?mode=signup">Get Started</Link>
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
                href="https://github.com/Prabhanjan3247/LifeOS"
                target="_blank"
                rel="noreferrer"
                className="hover:text-foreground underline"
              >
                GitHub
              </a>
              <a
                href="https://github.com/Prabhanjan3247/LifeOS/issues"
                target="_blank"
                rel="noreferrer"
                className="hover:text-foreground underline"
              >
                Report an Issue
              </a>
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}
