"use client";

import * as React from "react";
import {
  BookOpen,
  Bot,
  Briefcase,
  CheckCircle2,
  FileText,
  Flame,
  GraduationCap,
  Link2,
  Wallet,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { LifeOsLogo } from "@/components/ui/logo";

const PREVIEW_TABS = [
  { id: "academics", label: "AcademicOS", icon: GraduationCap },
  { id: "finance", label: "FinanceOS", icon: Wallet },
  { id: "time", label: "TimeOS", icon: CheckCircle2 },
  { id: "career", label: "CareerOS", icon: Briefcase },
  { id: "vault", label: "VaultOS", icon: FileText },
  { id: "habits", label: "HabitOS", icon: Flame },
  { id: "brain", label: "BrainOS", icon: BookOpen },
  { id: "ai", label: "LifeAI", icon: Bot },
] as const;

type PreviewTabId = (typeof PREVIEW_TABS)[number]["id"];

export function InteractiveLandingPreview() {
  const [activeTab, setActiveTab] = React.useState<PreviewTabId>("academics");

  return (
    <section
      id="preview"
      aria-label="Interactive Product Preview"
      className="rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-sm space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <LifeOsLogo className="h-6 w-6" />
          <span className="text-sm font-semibold">Interactive Workspace Preview</span>
          <Badge variant="outline" className="text-[10px]">
            Sample Data
          </Badge>
        </div>
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="LifeOS Module Previews">
          {PREVIEW_TABS.map((t) => {
            const Icon = t.icon;
            const selected = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  selected
                    ? "bg-indigo-600 text-white"
                    : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Top Snapshot Cards Always Visible & Updated Per Focus */}
      <div className="grid gap-4 lg:grid-cols-3">
        {/* AcademicOS Snapshot */}
        <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold">AcademicOS Snapshot</span>
            <Badge variant="outline" className="text-[10px]">Sample Grades</Badge>
          </div>
          <div className="space-y-1.5 text-xs">
            <div className="rounded border border-border bg-card px-2.5 py-2 space-y-0.5">
              <div className="font-medium flex justify-between">
                <span>DBMS (Required ESA)</span>
                <span className="text-muted-foreground">Internal: 42.5/50</span>
              </div>
              <div className="font-mono text-[11px] text-indigo-600 dark:text-indigo-400">
                S: 95/100 • A: 75/100 • B: 55/100
              </div>
            </div>
            <div className="rounded border border-border bg-card px-2.5 py-2 space-y-0.5">
              <div className="font-medium flex justify-between">
                <span>ML &amp; Lab (5-Credit What-If)</span>
                <span className="font-mono font-semibold">76.58/100</span>
              </div>
              <div className="text-[11px] text-muted-foreground">
                Formula: ISA1/2 + ISA2/2 + Assign + ((ESA + Lab)/120) × 50
              </div>
            </div>
            <div className="rounded border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-amber-800 dark:text-amber-300 space-y-0.5">
              <div className="font-medium flex justify-between">
                <span>Computer Networks</span>
                <span className="font-mono">68.42% (13/19)</span>
              </div>
              <div className="text-[11px]">
                Min 75% required • Attend next 5 consecutive classes
              </div>
            </div>
          </div>
        </div>

        {/* Dynamic Module Highlight Pane */}
        <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-3">
          {activeTab === "academics" && (
            <>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Actual vs Simulated Isolation</span>
                <Badge variant="secondary" className="text-[10px]">Verified</Badge>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Entering What-If ESA scores updates your <strong>What-If Simulated SGPA</strong> without modifying your{" "}
                <strong>Actual Cumulative CGPA (8.85)</strong> or academic completion percentage.
              </p>
              <div className="rounded border border-border bg-card p-2.5 text-xs space-y-1">
                <div className="font-medium">Examination Timetable (with Course Names)</div>
                <div className="text-[11px] text-muted-foreground">
                  UE23CS301 Operating Systems — ISA 2 •{" "}
                  {new Intl.DateTimeFormat("en-IN", {
                    timeZone: "Asia/Kolkata",
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  }).format(new Date(Date.now() + 6 * 86400_000))}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  UE23CS302 Database Management Systems — ESA •{" "}
                  {new Intl.DateTimeFormat("en-IN", {
                    timeZone: "Asia/Kolkata",
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  }).format(new Date(Date.now() + 38 * 86400_000))}
                </div>
              </div>
            </>
          )}

          {activeTab === "finance" && (
            <>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">FinanceOS Ledger &amp; Spend Trend</span>
                <Badge variant="secondary" className="text-[10px]">Sample INR</Badge>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded border border-border bg-card p-2">
                  <div className="text-muted-foreground text-[11px]">Received Income</div>
                  <div className="font-bold text-emerald-600 dark:text-emerald-400">₹35,000</div>
                </div>
                <div className="rounded border border-border bg-card p-2">
                  <div className="text-muted-foreground text-[11px]">Scheduled Income</div>
                  <div className="font-bold">₹8,000</div>
                </div>
              </div>
              <div className="flex h-14 items-end gap-1.5 pt-1" aria-hidden="true">
                {[38, 65, 24, 82, 46, 92, 54].map((h, idx) => (
                  <div
                    key={idx}
                    className="flex-1 rounded-t bg-indigo-500/80 dark:bg-indigo-400/80"
                    style={{ height: `${h}%` }}
                  />
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Accurate spending calculations down to the paise, split settlements, and CSV import checks.
              </p>
            </>
          )}

          {activeTab === "time" && (
            <>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">TimeOS Schedule &amp; Tasks</span>
                <Badge variant="secondary" className="text-[10px]">IST Timezone</Badge>
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="rounded border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 flex justify-between">
                  <span className="font-medium text-rose-700 dark:text-rose-300">Overdue: DBMS Lab Report</span>
                  <span className="text-[11px]">Nov 30</span>
                </div>
                <div className="rounded border border-border bg-card px-2.5 py-1.5 flex justify-between">
                  <span className="font-medium">Due Today: OS Virtual Memory</span>
                  <span className="text-[11px] text-muted-foreground">6:00 PM</span>
                </div>
                <div className="rounded border border-border bg-card px-2.5 py-1.5 flex justify-between">
                  <span className="font-medium">IndiGo Flight BLR → DEL</span>
                  <span className="text-[11px] text-indigo-600 dark:text-indigo-400">7:00 AM IST</span>
                </div>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Calendar conflict detection, project milestones, and a persistent Pomodoro timer.
              </p>
            </>
          )}

          {activeTab === "career" && (
            <>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">CareerOS Skill &amp; CGPA Eligibility</span>
                <Badge variant="success" className="text-[10px]">Eligible</Badge>
              </div>
              <div className="rounded border border-border bg-card p-2.5 text-xs space-y-1.5">
                <div className="font-medium">Atlassian SDE Intern (Min CGPA: 8.0)</div>
                <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                  Actual CGPA 8.85 meets 8.0 cutoff
                </div>
                <div className="text-[11px] text-muted-foreground">
                  Mandatory skills matched: TypeScript, Docker • Optional separated cleanly: Java
                </div>
              </div>
            </>
          )}

          {activeTab === "vault" && (
            <>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">VaultOS Document Repository</span>
                <Badge variant="secondary" className="text-[10px]">Max 25 MB/file</Badge>
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="rounded border border-border bg-card px-2.5 py-1.5 flex justify-between">
                  <span>IndiGo_BLR_DEL_Ticket.pdf</span>
                  <span className="text-muted-foreground">Travel</span>
                </div>
                <div className="rounded border border-border bg-card px-2.5 py-1.5 flex justify-between">
                  <span>AWS_Cloud_Practitioner_Cert.pdf</span>
                  <span className="text-amber-600 dark:text-amber-400">Expires in 28d</span>
                </div>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Supports PDF, PNG, JPEG, WebP, TXT, CSV &amp; MD with private signed-URL downloads.
              </p>
            </>
          )}

          {activeTab === "habits" && (
            <>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">HabitOS Streaks &amp; Reflections</span>
                <Badge variant="success" className="text-[10px]">12d Streak</Badge>
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="rounded border border-border bg-card px-2.5 py-1.5 flex justify-between">
                  <span>Solve 2 DSA Problems</span>
                  <span className="font-mono">12d streak</span>
                </div>
                <div className="rounded border border-border bg-card px-2.5 py-1.5 flex justify-between">
                  <span>Morning 5K / Cardio</span>
                  <span className="font-mono">6d • 7.5h sleep</span>
                </div>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Track habits and daily reflections with interactive completion calendars and one-tap undo.
              </p>
            </>
          )}

          {activeTab === "brain" && (
            <>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">BrainOS Knowledge Base</span>
                <Badge variant="secondary" className="text-[10px]">Markdown + Search</Badge>
              </div>
              <div className="rounded border border-border bg-card p-2.5 text-xs space-y-1">
                <div className="font-medium">OS Deadlock Avoidance Notes</div>
                <p className="text-[11px] text-muted-foreground">
                  Banker&apos;s Algorithm relevance search filters out unrelated resumes and returns direct note citations.
                </p>
              </div>
            </>
          )}

          {activeTab === "ai" && (
            <>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">LifeAI Follow-Up Intelligence</span>
                <Badge variant="outline" className="text-[10px]">Deterministic Engine</Badge>
              </div>
              <div className="rounded border border-border bg-card p-2.5 text-xs space-y-1">
                <div><strong>You:</strong> How much did I spend on food in Nov 2026?</div>
                <div className="text-muted-foreground"><strong>LifeAI:</strong> Food &amp; Dining (2026-11): ₹6,625.</div>
                <div><strong>You:</strong> And in October 2026?</div>
                <div className="text-indigo-600 dark:text-indigo-400"><strong>LifeAI:</strong> Retains Food &amp; Dining → evaluates 2026-10 (₹0).</div>
              </div>
            </>
          )}
        </div>

        {/* Smart Capture Staged Approval Preview */}
        <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold">
              <Link2 className="h-3.5 w-3.5 text-indigo-500" />
              Smart Capture Review Queue
            </span>
            <Badge variant="warning" className="text-[10px]">Staged Only</Badge>
          </div>
          <p className="text-[11px] text-muted-foreground">
            One uploaded ticket creates three linked actions and an optional archived document:
          </p>
          <div className="space-y-1.5 text-[11px]">
            <div className="rounded border border-border bg-card px-2.5 py-1.5">
              <strong className="text-indigo-600 dark:text-indigo-400">TimeOS:</strong> Create flight event (07:00 AM IST)
            </div>
            <div className="rounded border border-border bg-card px-2.5 py-1.5">
              <strong className="text-emerald-600 dark:text-emerald-400">FinanceOS:</strong> Record travel expense (₹5,450)
            </div>
            <div className="rounded border border-border bg-card px-2.5 py-1.5">
              <strong className="text-sky-600 dark:text-sky-400">TimeOS:</strong> Create check-in preparation checklist
            </div>
            <div className="rounded border border-border bg-card px-2.5 py-1.5">
              <strong>VaultOS:</strong> Archive original ticket (optional checkbox)
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
