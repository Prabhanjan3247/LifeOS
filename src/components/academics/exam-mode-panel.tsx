"use client";

import * as React from "react";
import { Calendar, CheckCircle2, Clock, Flame, GraduationCap, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import {
  computeCourseScore,
  computeRequiredEsaMarks,
} from "@/lib/domain/academic";
import type {
  Assessment,
  CalendarEvent,
  Course,
  GradeBoundary,
} from "@/types/lifeos";

export type ScenarioPreset = "actual" | "conservative" | "expected" | "best";

export function ExamModePanel({
  courses,
  assessments,
  calendarEvents,
  gradeBoundaries,
  onOpenStudyCopilot,
}: {
  courses: Course[];
  assessments: Assessment[];
  calendarEvents: CalendarEvent[];
  gradeBoundaries: GradeBoundary[];
  onOpenStudyCopilot: (courseId: string) => void;
}) {
  const [scenario, setScenario] = React.useState<ScenarioPreset>("expected");
  const [targetGrades, setTargetGrades] = React.useState<Record<string, string>>({});

  const scenarioRatio =
    scenario === "conservative"
      ? 0.6
      : scenario === "expected"
        ? 0.78
        : scenario === "best"
          ? 0.92
          : null;

  // Build simulated overrides only for unreleased assessments (never modifies actual saved marks)
  const scenarioOverrides = React.useMemo(() => {
    const map: Record<string, number> = {};
    if (scenarioRatio === null) return map;
    for (const a of assessments) {
      if (a.obtained_marks === null || a.obtained_marks === undefined) {
        map[a.id] = Math.round(a.max_marks * scenarioRatio * 100) / 100;
      }
    }
    return map;
  }, [assessments, scenarioRatio]);

  // Date-wise upcoming examinations (both calendar exam events and upcoming ISA/ESA assessments)
  const upcomingExamSchedule = React.useMemo(() => {
    const now = Date.now();
    const list: Array<{
      id: string;
      courseCode: string;
      title: string;
      dueAt: string;
      daysLeft: number;
      venue: string;
    }> = [];

    for (const ev of calendarEvents) {
      if (ev.category === "exam" && !ev.is_cancelled && new Date(ev.end_at).getTime() >= now) {
        const diffDays = Math.ceil((new Date(ev.start_at).getTime() - now) / 86_400_000);
        list.push({
          id: ev.id,
          courseCode: ev.course_code || "",
          title: ev.title,
          dueAt: ev.start_at,
          daysLeft: Math.max(0, diffDays),
          venue: ev.location || "",
        });
      }
    }

    for (const a of assessments) {
      if (
        a.status === "upcoming" &&
        a.due_at &&
        new Date(a.due_at).getTime() >= now &&
        !list.some((x) => x.title.toLowerCase().includes(a.title.toLowerCase()) && x.dueAt.slice(0, 10) === a.due_at!.slice(0, 10))
      ) {
        const course = courses.find((c) => c.id === a.course_id);
        const diffDays = Math.ceil((new Date(a.due_at).getTime() - now) / 86_400_000);
        list.push({
          id: a.id,
          courseCode: course?.code || "",
          title: `${course?.code || ""} ${a.title}`.trim(),
          dueAt: a.due_at,
          daysLeft: Math.max(0, diffDays),
          venue: "",
        });
      }
    }

    return list.sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());
  }, [assessments, calendarEvents, courses]);

  const nextExam = upcomingExamSchedule[0] ?? null;

  return (
    <div className="space-y-4">
      <Card className="border-primary/30 bg-primary/5">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Flame className="h-4 w-4 text-primary" />
              Exam Mode — Revision &amp; Target Planner
            </CardTitle>
            <CardDescription className="text-xs">
              Explore Conservative (60%), Expected (78%), or Best-Case (92%) scenarios without affecting actual saved marks or cumulative CGPA.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Score projection scenario">
            {(
              [
                ["actual", "Actual Only"],
                ["conservative", "Conservative (60%)"],
                ["expected", "Expected (78%)"],
                ["best", "Best Case (92%)"],
              ] as const
            ).map(([id, label]) => (
              <Button
                key={id}
                size="sm"
                variant={scenario === id ? "default" : "outline"}
                onClick={() => setScenario(id)}
                className="h-7 text-[11px]"
              >
                {label}
              </Button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-3 text-xs">
          <div className="rounded-xl border border-border bg-card p-3">
            <div className="text-muted-foreground flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-primary" /> Next Exam Countdown
            </div>
            <div className="mt-1 font-bold text-base">
              {nextExam ? `${nextExam.daysLeft} day(s) left` : "No upcoming dates"}
            </div>
            <div className="text-[11px] text-muted-foreground truncate">
              {nextExam ? `${nextExam.title} • ${nextExam.dueAt.slice(0, 10)}` : "Add due dates or import Exam Timetable"}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-3">
            <div className="text-muted-foreground flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" /> Overall Syllabus Readiness
            </div>
            {(() => {
              const totalU = courses.reduce((s, c) => s + c.syllabus_units.length, 0);
              const doneU = courses.reduce(
                (s, c) => s + c.syllabus_units.filter((u) => u.completed).length,
                0
              );
              const pct = totalU > 0 ? Math.round((doneU / totalU) * 100) : 0;
              return (
                <>
                  <div className="mt-1 font-bold text-base">{pct}% completed</div>
                  <div className="text-[11px] text-muted-foreground">
                    {doneU}/{totalU} syllabus units checked across {courses.length} course(s)
                  </div>
                </>
              );
            })()}
          </div>

          <div className="rounded-xl border border-border bg-card p-3">
            <div className="text-muted-foreground flex items-center gap-1">
              <Calendar className="h-3.5 w-3.5 text-amber-500" /> Scheduled Examinations
            </div>
            <div className="mt-1 font-bold text-base">{upcomingExamSchedule.length} upcoming</div>
            <div className="text-[11px] text-muted-foreground">
              Sorted date-wise across ESA, ISA &amp; Labs
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Date-wise Exam Schedule */}
      {upcomingExamSchedule.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Date-Wise Examination Countdown</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {upcomingExamSchedule.slice(0, 8).map((ex) => (
              <div
                key={ex.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2"
              >
                <div>
                  <span className="font-semibold">{ex.title}</span>
                  {ex.venue && <span className="text-muted-foreground"> • {ex.venue}</span>}
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-muted-foreground">{ex.dueAt.slice(0, 10)}</span>
                  <Badge variant={ex.daysLeft <= 3 ? "destructive" : "outline"}>
                    {ex.daysLeft === 0 ? "Today" : `T-${ex.daysLeft}d`}
                  </Badge>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Subject-wise Preparation, Target Grade & Required ESA */}
      <div className="grid gap-3 md:grid-cols-2">
        {courses.map((course) => {
          const courseAss = assessments.filter((a) => a.course_id === course.id);
          const simScore = computeCourseScore(
            course,
            courseAss,
            gradeBoundaries,
            scenarioOverrides
          );
          const targetG = targetGrades[course.id] || course.target_grade || "A";
          const reqEsa = computeRequiredEsaMarks(course, courseAss, gradeBoundaries, targetG);
          const unitsDone = course.syllabus_units.filter((u) => u.completed).length;
          const unitsTotal = course.syllabus_units.length;
          const sylPct = unitsTotal > 0 ? Math.round((unitsDone / unitsTotal) * 100) : 0;

          return (
            <Card key={course.id}>
              <CardHeader className="pb-2 flex flex-row items-start justify-between gap-2">
                <div>
                  <CardTitle className="text-sm flex items-center gap-1.5">
                    <GraduationCap className="h-4 w-4 text-primary" />
                    {course.code} — {course.title}
                  </CardTitle>
                  <CardDescription className="text-[11px]">
                    Syllabus: {unitsDone}/{unitsTotal} ({sylPct}%) •{" "}
                    {course.has_lab ? "5-Cr Combined (ESA + Lab)/120×50" : "Standard PES Scheme"}
                  </CardDescription>
                </div>
                <Badge variant={scenario === "actual" ? "secondary" : "outline"}>
                  {simScore.completedWeightPct > 0
                    ? `${scenario === "actual" ? "Actual" : "Simulated"} ${simScore.grade} (${simScore.projectedPercentage.toFixed(1)}%)`
                    : "No marks"}
                </Badge>
              </CardHeader>

              <CardContent className="space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 p-2.5">
                  <label className="flex items-center gap-1.5 font-medium">
                    Target Grade:
                    <Select
                      aria-label={`Target grade for ${course.code}`}
                      value={targetG}
                      onChange={(e) =>
                        setTargetGrades((prev) => ({ ...prev, [course.id]: e.target.value }))
                      }
                      className="h-7 w-16 text-xs"
                    >
                      {gradeBoundaries
                        .filter((b) => b.grade !== "F")
                        .map((b) => (
                          <option key={b.grade} value={b.grade}>
                            {b.grade}
                          </option>
                        ))}
                    </Select>
                  </label>
                  <span className="font-mono text-[11px] font-semibold">
                    {reqEsa.alreadyAchieved
                      ? "Target secured"
                      : reqEsa.achievable
                        ? `Need ${reqEsa.requiredEsaMarks}/${reqEsa.maxEsaMarks} ESA`
                        : "Not achievable"}
                  </span>
                </div>

                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onOpenStudyCopilot(course.id)}
                  className="w-full h-8 text-xs"
                >
                  <Sparkles className="h-3.5 w-3.5" /> Open Flashcards &amp; Revision Deck
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
