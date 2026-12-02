"use client";

import * as React from "react";
import {
  AlertTriangle,
  Ban,
  Calendar,
  CheckCircle2,
  Clock,
  Pencil,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { getCourseAccentColor } from "@/lib/domain/academic";
import {
  formatDateKeyInTz,
  formatTimeInTz,
  toDateTimeLocalInput,
  zonedDateTimeToUtcIso,
} from "@/lib/utils";
import type { CalendarEvent, Course } from "@/types/lifeos";

export function extractFacultyFromEventDescription(description?: string): string {
  if (!description) return "";
  const facLine = description
    .split("\n")
    .find((l) => /^faculty\s*:/i.test(l.trim()));
  if (!facLine) return "";
  return facLine.replace(/^faculty\s*:\s*/i, "").trim();
}

function getHm24InTz(isoDate: string, timezone: string): string {
  const local = toDateTimeLocalInput(isoDate, timezone);
  return local.length >= 16 ? local.slice(11, 16) : isoDate.slice(11, 16);
}

export function computeTimetableInsights(
  events: CalendarEvent[],
  timezone: string = "Asia/Kolkata",
  now: Date = new Date()
) {
  const todayKey = formatDateKeyInTz(now, timezone);
  const nowMs = now.getTime();

  const allImportedEvents = events.filter(
    (e) => e.source === "smart_import" && Boolean(e.timetable_slot_key)
  );
  const hasTimetableImported = allImportedEvents.length > 0;

  const activeEvents = events.filter((e) => !e.is_cancelled);
  const importedClasses = activeEvents.filter(
    (e) => e.source === "smart_import" && Boolean(e.timetable_slot_key)
  );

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
        (/\blab(?:oratory)?\b|\bproject\b/i.test(c.title) || /\(LAB\)/i.test(c.description || ""))
    )
    .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime())
    .slice(0, 4);

  // Free periods between 08:00 and 16:30 among today's classes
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
      faculty: string;
      startTime: string;
      endTime: string;
      startTime24: string;
      endTime24: string;
      location: string;
      representativeEvent: CalendarEvent;
    }
  >();
  for (const ev of importedClasses) {
    const key = ev.timetable_slot_key || ev.id;
    const isUpcoming = new Date(ev.end_at).getTime() >= nowMs;
    const prev = weekUnique.get(key);
    if (prev && !isUpcoming) continue;
    if (prev && new Date(prev.representativeEvent.end_at).getTime() >= nowMs) continue;

    const parts = key.split(":");
    const weekdayFromSlotKey =
      parts.find((p) =>
        /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/i.test(p)
      ) ?? ev.recurrence_rule?.replace("WEEKLY:", "");
    const weekday =
      weekdayFromSlotKey ||
      new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "long" }).format(
        new Date(ev.start_at)
      );

    weekUnique.set(key, {
      slotKey: key,
      weekday,
      courseCode: ev.course_code || "",
      title: ev.title,
      faculty: extractFacultyFromEventDescription(ev.description),
      startTime: formatTimeInTz(ev.start_at, timezone),
      endTime: formatTimeInTz(ev.end_at, timezone),
      startTime24: getHm24InTz(ev.start_at, timezone),
      endTime24: getHm24InTz(ev.end_at, timezone),
      location: ev.location || "",
      representativeEvent: ev,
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
    hasTimetableImported,
    todaysClasses,
    nextClass,
    upcomingLabs,
    freePeriods,
    conflicts,
    dailyClassCount: todaysClasses.length,
    weeklyClassCount,
    weeklySlots: Array.from(weekUnique.values()).sort((a, b) =>
      a.startTime24.localeCompare(b.startTime24)
    ),
  };
}

export function TimetableInsightsPanel({
  events,
  courses = [],
  timezone = "Asia/Kolkata",
  onMarkClassAttendance,
  onUpdateClassSlot,
}: {
  events: CalendarEvent[];
  courses?: Course[];
  timezone?: string;
  onMarkClassAttendance?: (
    courseId: string,
    status: "present" | "absent" | "cancelled",
    topic: string
  ) => void;
  onUpdateClassSlot?: (
    eventId: string,
    updates: {
      title?: string;
      start_at?: string;
      end_at?: string;
      location?: string;
      description?: string;
      is_cancelled?: boolean;
    }
  ) => Promise<void>;
}) {
  const insights = React.useMemo(
    () => computeTimetableInsights(events, timezone),
    [events, timezone]
  );

  const [courseFilter, setCourseFilter] = React.useState<string>("all");
  const [editingSlot, setEditingSlot] = React.useState<{
    event: CalendarEvent;
    title: string;
    dateYmd: string;
    startHm: string;
    endHm: string;
    location: string;
    faculty: string;
  } | null>(null);
  const [savingEdit, setSavingEdit] = React.useState(false);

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

  const filteredWeeklySlots = React.useMemo(() => {
    if (courseFilter === "all") return insights.weeklySlots;
    return insights.weeklySlots.filter(
      (s) => s.courseCode.toUpperCase() === courseFilter.toUpperCase()
    );
  }, [insights.weeklySlots, courseFilter]);

  const distinctPeriods = React.useMemo(() => {
    const map = new Map<
      string,
      { startTime24: string; endTime24: string; label: string }
    >();
    for (const slot of filteredWeeklySlots) {
      const k = `${slot.startTime24}-${slot.endTime24}`;
      if (!map.has(k)) {
        map.set(k, {
          startTime24: slot.startTime24,
          endTime24: slot.endTime24,
          label: `${slot.startTime}–${slot.endTime}`,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.startTime24.localeCompare(b.startTime24)
    );
  }, [filteredWeeklySlots]);

  const uniqueCourseCodes = React.useMemo(() => {
    const set = new Set<string>();
    for (const s of insights.weeklySlots) {
      if (s.courseCode) set.add(s.courseCode.toUpperCase());
    }
    return Array.from(set);
  }, [insights.weeklySlots]);

  function openSlotEditor(ev: CalendarEvent) {
    setEditingSlot({
      event: ev,
      title: ev.title,
      dateYmd: formatDateKeyInTz(ev.start_at, timezone),
      startHm: getHm24InTz(ev.start_at, timezone),
      endHm: getHm24InTz(ev.end_at, timezone),
      location: ev.location || "",
      faculty: extractFacultyFromEventDescription(ev.description),
    });
  }

  async function saveSlotEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingSlot || !onUpdateClassSlot) return;
    setSavingEdit(true);
    try {
      const startIso = zonedDateTimeToUtcIso(editingSlot.dateYmd, editingSlot.startHm, timezone);
      const endIso = zonedDateTimeToUtcIso(editingSlot.dateYmd, editingSlot.endHm, timezone);
      const baseDesc = (editingSlot.event.description || "")
        .split("\n")
        .filter((l) => !/^faculty\s*:/i.test(l.trim()));
      if (editingSlot.faculty.trim()) {
        baseDesc.push(`Faculty: ${editingSlot.faculty.trim()}`);
      }
      await onUpdateClassSlot(editingSlot.event.id, {
        title: editingSlot.title.trim(),
        start_at: startIso,
        end_at: endIso,
        location: editingSlot.location.trim(),
        description: baseDesc.join("\n"),
      });
      setEditingSlot(null);
    } finally {
      setSavingEdit(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
        <div className="rounded-xl border border-border bg-card p-3 space-y-1">
          <div className="text-muted-foreground flex items-center gap-1">
            <Calendar className="h-3.5 w-3.5 text-primary" /> Today&apos;s Classes
          </div>
          <div className="text-2xl font-bold">{insights.dailyClassCount}</div>
          <div className="text-[11px] text-muted-foreground">
            {!insights.hasTimetableImported
              ? "No timetable imported yet"
              : insights.dailyClassCount === 0
                ? "No classes today"
                : `${insights.weeklyClassCount} class(es) scheduled this week`}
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
              {extractFacultyFromEventDescription(insights.nextClass.description) && (
                <div className="text-[10px] text-muted-foreground truncate">
                  {extractFacultyFromEventDescription(insights.nextClass.description)}
                </div>
              )}
            </>
          ) : (
            <div className="text-[11px] text-muted-foreground pt-1">
              {insights.hasTimetableImported
                ? "No upcoming classes scheduled"
                : "No upcoming classes imported yet"}
            </div>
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
              {insights.todaysClasses.length > 0
                ? "No gaps between today's classes"
                : insights.hasTimetableImported
                  ? "All periods free today"
                  : "Import timetable to detect free gaps"}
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
              const faculty = extractFacultyFromEventDescription(cls.description);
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
                      {faculty ? ` • ${faculty}` : ""}
                      {cls.location ? ` • ${cls.location}` : ""}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {matchedCourse && onMarkClassAttendance && (
                      <>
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
                      </>
                    )}
                    {onUpdateClassSlot && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Edit class ${cls.title}`}
                        className="h-7 px-2 text-[11px]"
                        onClick={() => openSlotEditor(cls)}
                      >
                        <Pencil className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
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
          <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">Weekly Class Timetable</CardTitle>
              <CardDescription>
                Complete weekly grid, course-wise schedule filter, and editable class slots
              </CardDescription>
            </div>
            {uniqueCourseCodes.length > 0 && (
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <Button
                  size="sm"
                  variant={courseFilter === "all" ? "default" : "outline"}
                  onClick={() => setCourseFilter("all")}
                  className="h-7 text-[11px]"
                >
                  All Courses
                </Button>
                {uniqueCourseCodes.map((code) => (
                  <Button
                    key={code}
                    size="sm"
                    variant={courseFilter === code ? "default" : "outline"}
                    onClick={() => setCourseFilter(code)}
                    className="h-7 font-mono text-[11px]"
                  >
                    <span
                      className="mr-1.5 inline-block h-2 w-2 rounded-full"
                      style={{ backgroundColor: getCourseAccentColor(code) }}
                    />
                    {code}
                  </Button>
                ))}
              </div>
            )}
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            {/* Complete Weekly Grid Table */}
            {distinctPeriods.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full min-w-[680px] text-left text-[11px]">
                  <thead className="bg-muted/50 text-muted-foreground">
                    <tr>
                      <th className="p-2 font-semibold">Day</th>
                      {distinctPeriods.map((p) => (
                        <th key={`${p.startTime24}-${p.endTime24}`} className="p-2 font-semibold">
                          {p.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {weekdaysOrder.map((day) => {
                      const daySlots = filteredWeeklySlots.filter(
                        (s) => s.weekday.toLowerCase() === day.toLowerCase()
                      );
                      return (
                        <tr key={day} className="border-t border-border">
                          <td className="p-2 font-semibold whitespace-nowrap bg-muted/20">{day}</td>
                          {distinctPeriods.map((p) => {
                            const match = daySlots.find(
                              (s) =>
                                s.startTime24 === p.startTime24 && s.endTime24 === p.endTime24
                            );
                            if (!match) {
                              return (
                                <td
                                  key={`${day}-${p.startTime24}`}
                                  className="p-2 text-center text-[10px] text-muted-foreground/60 border-l border-border/50"
                                >
                                  Free
                                </td>
                              );
                            }
                            const accent = getCourseAccentColor(match.courseCode || match.title);
                            return (
                              <td
                                key={`${day}-${p.startTime24}`}
                                className="p-1.5 border-l border-border/50 align-top"
                              >
                                <div
                                  className="rounded-lg border border-border bg-card p-1.5 space-y-0.5"
                                  style={{ borderLeftWidth: "3px", borderLeftColor: accent }}
                                >
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="font-mono font-semibold text-[10px]">
                                      {match.courseCode}
                                    </span>
                                    {onUpdateClassSlot && (
                                      <button
                                        type="button"
                                        aria-label={`Edit slot ${match.courseCode} ${day}`}
                                        onClick={() => openSlotEditor(match.representativeEvent)}
                                        className="text-muted-foreground hover:text-foreground"
                                      >
                                        <Pencil className="h-3 w-3" />
                                      </button>
                                    )}
                                  </div>
                                  <div className="line-clamp-2 font-medium leading-tight">
                                    {match.title.replace(`${match.courseCode} — `, "")}
                                  </div>
                                  {match.faculty && (
                                    <div className="truncate text-[10px] text-muted-foreground">
                                      {match.faculty}
                                    </div>
                                  )}
                                  {match.location && (
                                    <div className="text-[10px] text-muted-foreground">
                                      {match.location}
                                    </div>
                                  )}
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Day-by-Day Cards with Quick Edit & Cancel */}
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {weekdaysOrder.map((day) => {
                const daySlots = filteredWeeklySlots.filter(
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
                            <div className="flex items-center gap-1">
                              <Badge variant="secondary" className="text-[10px]">
                                Imported Class
                              </Badge>
                              {onUpdateClassSlot && (
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  aria-label={`Modify ${slot.title}`}
                                  onClick={() => openSlotEditor(slot.representativeEvent)}
                                  className="h-6 w-6"
                                >
                                  <Pencil className="h-3 w-3" />
                                </Button>
                              )}
                            </div>
                          </div>
                          <div className="font-medium leading-snug">{slot.title}</div>
                          {slot.faculty && (
                            <div className="text-[10px] text-muted-foreground">{slot.faculty}</div>
                          )}
                          {slot.location && (
                            <div className="text-[10px] text-muted-foreground">{slot.location}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Editable Class Slot Modal */}
      {editingSlot && onUpdateClassSlot && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Class Slot"
        >
          <form
            onSubmit={saveSlotEdit}
            className="w-full max-w-md rounded-2xl border border-border bg-card p-5 space-y-3 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Edit / Reschedule Class Slot</h3>
              <button
                type="button"
                onClick={() => setEditingSlot(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                ✕
              </button>
            </div>
            <label className="block space-y-1">
              <span className="text-[11px] text-muted-foreground">Class Title</span>
              <Input
                value={editingSlot.title}
                onChange={(e) =>
                  setEditingSlot((prev) => (prev ? { ...prev, title: e.target.value } : null))
                }
                required
              />
            </label>
            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-muted-foreground">Date</span>
                <Input
                  type="date"
                  value={editingSlot.dateYmd}
                  onChange={(e) =>
                    setEditingSlot((prev) => (prev ? { ...prev, dateYmd: e.target.value } : null))
                  }
                  required
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-muted-foreground">Start</span>
                <Input
                  type="time"
                  value={editingSlot.startHm}
                  onChange={(e) =>
                    setEditingSlot((prev) => (prev ? { ...prev, startHm: e.target.value } : null))
                  }
                  required
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-muted-foreground">End</span>
                <Input
                  type="time"
                  value={editingSlot.endHm}
                  onChange={(e) =>
                    setEditingSlot((prev) => (prev ? { ...prev, endHm: e.target.value } : null))
                  }
                  required
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-muted-foreground">Faculty</span>
                <Input
                  value={editingSlot.faculty}
                  onChange={(e) =>
                    setEditingSlot((prev) => (prev ? { ...prev, faculty: e.target.value } : null))
                  }
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-muted-foreground">Classroom / Lab</span>
                <Input
                  value={editingSlot.location}
                  onChange={(e) =>
                    setEditingSlot((prev) => (prev ? { ...prev, location: e.target.value } : null))
                  }
                />
              </label>
            </div>
            <div className="flex flex-wrap justify-between gap-2 pt-2">
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={savingEdit}
                onClick={async () => {
                  setSavingEdit(true);
                  try {
                    await onUpdateClassSlot(editingSlot.event.id, { is_cancelled: true });
                    setEditingSlot(null);
                  } finally {
                    setSavingEdit(false);
                  }
                }}
              >
                <Ban className="h-3.5 w-3.5" /> Cancel Class
              </Button>
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setEditingSlot(null)}>
                  Close
                </Button>
                <Button type="submit" size="sm" disabled={savingEdit}>
                  {savingEdit ? "Saving..." : "Save Class"}
                </Button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
