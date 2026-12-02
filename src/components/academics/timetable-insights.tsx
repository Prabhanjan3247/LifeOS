"use client";

import * as React from "react";
import { AlertTriangle, Calendar, CheckCircle2, Clock, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getCourseAccentColor } from "@/lib/domain/academic";
import { formatDateKeyInTz, formatTimeInTz } from "@/lib/utils";
import type { CalendarEvent, Course } from "@/types/lifeos";

export function computeTimetableInsights(
  events: CalendarEvent[],
  timezone: string = "Asia/Kolkata",
  now: Date = new Date()
) {
  const todayKey = formatDateKeyInTz(now, timezone);
  const nowMs = now.getTime();

  const activeEvents = events.filter((e) => !e.is_cancelled);
  const importedClasses = activeEvents.filter((e) => e.source === "smart_import" && e.timetable_slot_key);

  const todaysEvents = activeEvents
    .filter((e) => formatDateKeyInTz(e.start_at, timezone) === todayKey)
    .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());

  const todaysClasses = todaysEvents.filter(
    (e) => e.source === "smart_import" && Boolean(e.timetable_slot_key)
  );

  const nextClass =
    todaysClasses.find((c) => new Date(c.start_at).getTime() > nowMs) ??
    importedClasses
      .filter((c) => new Date(c.start_at).getTime() > nowMs)
      .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime())[0] ??
    null;

  const upcomingLabs = importedClasses
    .filter(
      (c) =>
        new Date(c.end_at).getTime() >= nowMs &&
        /\blab(?:oratory)?\b|\bproject\b/i.test(c.title)
    )
    .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime())
    .slice(0, 4);

  // Free periods between 08:00 and 16:00 among today's events
  const freePeriods: Array<{ start: string; end: string; minutes: number }> = [];
  if (todaysClasses.length > 0) {
    for (let i = 0; i + 1 < todaysClasses.length; i += 1) {
      const gapStart = new Date(todaysClasses[i].end_at);
      const gapEnd = new Date(todaysClasses[i + 1].start_at);
      const diffMins = Math.round((gapEnd.getTime() - gapStart.getTime()) / 60_000);
      if (diffMins >= 25) {
        freePeriods.push({
          start: formatTimeInTz(gapStart.toISOString(), timezone),
          end: formatTimeInTz(gapEnd.toISOString(), timezone),
          minutes: diffMins,
        });
      }
    }
  }

  // Conflict detection on same-day overlapping active events
  const conflicts: Array<{ a: string; b: string; day: string }> = [];
  const next14DaysMs = nowMs + 14 * 86_400_000;
  const horizonEvents = activeEvents
    .filter((e) => {
      const s = new Date(e.start_at).getTime();
      return s >= nowMs - 86_400_000 && s <= next14DaysMs;
    })
    .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());

  for (let i = 0; i + 1 < horizonEvents.length; i += 1) {
    const a = horizonEvents[i];
    const b = horizonEvents[i + 1];
    if (new Date(a.end_at).getTime() > new Date(b.start_at).getTime()) {
      conflicts.push({
        a: a.title,
        b: b.title,
        day: formatDateKeyInTz(a.start_at, timezone),
      });
    }
  }

  // Weekly unique timetable slots
  const weekUnique = new Map<
    string,
    {
      slotKey: string;
      weekday: string;
      courseCode: string;
      title: string;
      startTime: string;
      endTime: string;
      location: string;
    }
  >();
  for (const ev of importedClasses) {
    const key = ev.timetable_slot_key || ev.id;
    if (weekUnique.has(key)) continue;
    const parts = key.split(":");
    weekUnique.set(key, {
      slotKey: key,
      weekday: parts[1] || ev.recurrence_rule?.replace("WEEKLY:", "") || "Class",
      courseCode: ev.course_code || "",
      title: ev.title,
      startTime: formatTimeInTz(ev.start_at, timezone),
      endTime: formatTimeInTz(ev.end_at, timezone),
      location: ev.location || "",
    });
  }

  // Next 7 days count
  const weekEndMs = nowMs + 7 * 86_400_000;
  const weeklyClassCount = importedClasses.filter((c) => {
    const ms = new Date(c.start_at).getTime();
    return ms >= nowMs - 3600_000 && ms <= weekEndMs;
  }).length;

  return {
    todayKey,
    todaysClasses,
    nextClass,
    upcomingLabs,
    freePeriods,
    conflicts,
    dailyClassCount: todaysClasses.length,
    weeklyClassCount,
    weeklySlots: Array.from(weekUnique.values()),
  };
}

export function TimetableInsightsPanel({
  events,
  courses = [],
  timezone = "Asia/Kolkata",
  onMarkClassAttendance,
}: {
  events: CalendarEvent[];
  courses?: Course[];
  timezone?: string;
  onMarkClassAttendance?: (courseId: string, status: "present" | "absent" | "cancelled", topic: string) => void;
}) {
  const insights = React.useMemo(
    () => computeTimetableInsights(events, timezone),
    [events, timezone]
  );

  const nextCountdown = React.useMemo(() => {
    if (!insights.nextClass) return null;
    const diffMins = Math.round(
      (new Date(insights.nextClass.start_at).getTime() - Date.now()) / 60_000
    );
    if (diffMins <= 0) return "Starting now";
    if (diffMins < 60) return `Starts in ${diffMins} min`;
    const hrs = Math.floor(diffMins / 60);
    const rem = diffMins % 60;
    return `Starts in ${hrs}h ${rem}m`;
  }, [insights.nextClass]);

  const weekdaysOrder = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
        <div className="rounded-xl border border-border bg-card p-3 space-y-1">
          <div className="text-muted-foreground flex items-center gap-1">
            <Calendar className="h-3.5 w-3.5 text-primary" /> Today&apos;s Classes
          </div>
          <div className="text-2xl font-bold">{insights.dailyClassCount}</div>
          <div className="text-[11px] text-muted-foreground">
            {insights.weeklyClassCount} class(es) scheduled this week
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-3 space-y-1">
          <div className="text-muted-foreground flex items-center gap-1">
            <Clock className="h-3.5 w-3.5 text-sky-500" /> Next Class
          </div>
          {insights.nextClass ? (
            <>
              <div className="font-semibold line-clamp-1">{insights.nextClass.title}</div>
              <div className="text-[11px] text-primary font-medium">
                {formatTimeInTz(insights.nextClass.start_at, timezone)} • {nextCountdown}
              </div>
            </>
          ) : (
            <div className="text-[11px] text-muted-foreground pt-1">No upcoming classes imported yet</div>
          )}
        </div>

        <div className="rounded-xl border border-border bg-card p-3 space-y-1">
          <div className="text-muted-foreground flex items-center gap-1">
            <Sparkles className="h-3.5 w-3.5 text-amber-500" /> Free Periods Today
          </div>
          {insights.freePeriods.length > 0 ? (
            <div className="space-y-0.5 pt-0.5">
              {insights.freePeriods.slice(0, 2).map((fp, i) => (
                <div key={i} className="text-[11px] font-medium">
                  {fp.start}–{fp.end} ({fp.minutes}m)
                </div>
              ))}
            </div>
          ) : (
            <div className="text-[11px] text-muted-foreground pt-1">
              {insights.todaysClasses.length > 0 ? "No gaps between today's classes" : "Import timetable to detect free gaps"}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-border bg-card p-3 space-y-1">
          <div className="text-muted-foreground flex items-center gap-1">
            {insights.conflicts.length > 0 ? (
              <AlertTriangle className="h-3.5 w-3.5 text-rose-500" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
            )}
            Calendar Conflicts
          </div>
          <div className="text-2xl font-bold">{insights.conflicts.length}</div>
          <div className="text-[11px] text-muted-foreground">
            {insights.conflicts.length > 0
              ? `${insights.conflicts[0].a} vs ${insights.conflicts[0].b} (${insights.conflicts[0].day})`
              : "Zero schedule overlaps"}
          </div>
        </div>
      </div>

      {insights.todaysClasses.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Today&apos;s Scheduled Classes — Quick Attendance</CardTitle>
            <CardDescription className="text-[11px]">
              Scheduled classes are never counted automatically — mark Present, Absent, or Cancelled as they occur.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {insights.todaysClasses.map((cls) => {
              const matchedCourse = courses.find(
                (c) =>
                  cls.course_code &&
                  c.code.toUpperCase() === cls.course_code.toUpperCase()
              );
              const accent = getCourseAccentColor(cls.course_code || cls.title);
              return (
                <div
                  key={cls.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2"
                  style={{ borderLeftWidth: "4px", borderLeftColor: accent }}
                >
                  <div>
                    <div className="font-semibold">{cls.title}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {formatTimeInTz(cls.start_at, timezone)}–{formatTimeInTz(cls.end_at, timezone)}
                      {cls.location ? ` • ${cls.location}` : ""}
                    </div>
                  </div>
                  {matchedCourse && onMarkClassAttendance && (
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-[11px]"
                        onClick={() => onMarkClassAttendance(matchedCourse.id, "present", cls.title)}
                      >
                        Present
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-[11px]"
                        onClick={() => onMarkClassAttendance(matchedCourse.id, "absent", cls.title)}
                      >
                        Absent
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-[11px]"
                        onClick={() => onMarkClassAttendance(matchedCourse.id, "cancelled", cls.title)}
                      >
                        Cancelled
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {insights.upcomingLabs.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Upcoming Laboratory Sessions</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2 text-xs">
            {insights.upcomingLabs.map((lab) => (
              <div key={lab.id} className="rounded-lg border border-border bg-muted/20 px-3 py-2">
                <div className="font-semibold">{lab.title}</div>
                <div className="text-[11px] text-muted-foreground">
                  {formatDateKeyInTz(lab.start_at, timezone)} • {formatTimeInTz(lab.start_at, timezone)}
                  {lab.location ? ` @ ${lab.location}` : ""}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {insights.weeklySlots.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Weekly Imported Class Timetable</CardTitle>
            <CardDescription>
              User-imported recurring slots (visually distinct from manual TimeOS events)
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-2 lg:grid-cols-3 text-xs">
            {weekdaysOrder.map((day) => {
              const daySlots = insights.weeklySlots.filter(
                (s) => s.weekday.toLowerCase() === day.toLowerCase()
              );
              if (daySlots.length === 0) return null;
              return (
                <div key={day} className="rounded-xl border border-border bg-muted/20 p-3 space-y-2">
                  <div className="flex items-center justify-between font-semibold">
                    <span>{day}</span>
                    <Badge variant="outline">{daySlots.length} slot(s)</Badge>
                  </div>
                  <div className="space-y-1.5">
                    {daySlots.map((slot) => (
                      <div
                        key={slot.slotKey}
                        className="rounded-lg border border-border bg-card px-2.5 py-2 space-y-0.5"
                        style={{
                          borderLeftWidth: "3px",
                          borderLeftColor: getCourseAccentColor(slot.courseCode || slot.title),
                        }}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono text-[11px] text-primary">
                            {slot.startTime}–{slot.endTime}
                          </span>
                          <Badge variant="secondary" className="text-[10px]">
                            Imported Class
                          </Badge>
                        </div>
                        <div className="font-medium leading-snug">{slot.title}</div>
                        {slot.location && (
                          <div className="text-[10px] text-muted-foreground">{slot.location}</div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
