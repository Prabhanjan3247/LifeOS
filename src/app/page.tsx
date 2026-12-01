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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getOptionalAuthContext } from "@/lib/auth/session";

const MODULES = [
  { name: "FinanceOS", desc: "Integer minor-unit ledger, UPI/CSV import, budgets, goals & forecasts.", icon: Wallet },
  { name: "TimeOS", desc: "Tasks, Kanban, calendar conflict detection, Pomodoro & focus analytics.", icon: CheckCircle2 },
  { name: "AcademicOS", desc: "PES-style & custom grading, SGPA what-if calculator & attendance forecasts.", icon: GraduationCap },
  { name: "CareerOS", desc: "Job pipeline Kanban, JD skill-gap analysis & CGPA eligibility checks.", icon: Briefcase },
  { name: "VaultOS", desc: "Private Supabase Storage, OCR extraction, expiry alerts & signed URLs.", icon: FileText },
  { name: "HabitOS", desc: "Streaks, 30-day consistency calendars, goals & routine journals.", icon: Flame },
  { name: "BrainOS", desc: "Markdown notes, linked knowledge graph & RAG Q&A with citations.", icon: BookOpen },
  { name: "Smart Capture & LifeAI", desc: "Approval-gated cross-module actions & tool-calling AI assistant.", icon: Bot },
];

export default async function LandingPage() {
  const ctx = await getOptionalAuthContext();
  if (ctx) {
    redirect("/dashboard");
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <div className="flex items-center gap-2.5 font-semibold">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white text-sm font-bold">
              L
            </div>
            <span>LifeOS</span>
          </div>
          <div className="flex items-center gap-3">
            <Button variant="ghost" asChild>
              <Link href="/login">Sign in</Link>
            </Button>
            <Button asChild>
              <Link href="/login?mode=demo">
                Launch Workspace <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-16">
        <div className="mx-auto max-w-3xl text-center space-y-5">
          <Badge className="px-3 py-1">
            <Sparkles className="mr-1.5 h-3.5 w-3.5" />
            AI-Powered Personal Life Operating System
          </Badge>
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
            One unified operating system for your finances, academics, career &amp; knowledge.
          </h1>
          <p className="text-base text-muted-foreground sm:text-lg">
            Built with Next.js App Router, PostgreSQL RLS + pgvector, deterministic financial &amp;
            academic math, background job processing, and approval-gated AI workflows.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button size="lg" asChild>
              <Link href="/login">
                Get Started <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
            <Button size="lg" variant="outline" asChild>
              <Link href="/login?mode=demo">Explore Interactive Demo</Link>
            </Button>
          </div>
        </div>

        <div className="mt-16 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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

        <div className="mt-14 rounded-2xl border border-border bg-card p-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
            <div>
              <h2 className="text-sm font-semibold">Security &amp; Determinism First</h2>
              <p className="text-xs text-muted-foreground mt-1">
                Strict PostgreSQL Row-Level Security, integer minor-unit ledger calculations,
                prompt-injection sanitization on uploaded documents, and human approval before AI commits changes.
              </p>
            </div>
          </div>
          <Button variant="secondary" asChild>
            <Link href="/login">Sign in to your vault</Link>
          </Button>
        </div>
      </main>
    </div>
  );
}
