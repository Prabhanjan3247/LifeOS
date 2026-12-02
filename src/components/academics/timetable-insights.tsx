"use client";

import * as React from "react";
import {
  AlertTriangle,
  Ban,
  Calendar,
  CalendarOff,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  List,
  Pencil,
  Plus,
  Radio,
  Sparkles,
  Table2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import {
  extractFacultyFromDescription,
  getAuthoritativeTimetableSnapshot,
} from "@/lib/data/timetable";
import { getCourseAccentColor } from "@/lib/domain/academic";
import {
  formatDateKeyInTz,
  formatTimeInTz,
  toDateTimeLocalInput,
  zonedDateTimeToUtcIso,
} from "@/lib/utils";
import type { Assessment, CalendarEvent, Course } from "@/types/lifeos";

export const extractFacultyFromEventDescription = extractFacultyFromDescription;
export const computeTimetableInsights = getAuthoritativeTimetableSnapshot;

function getHm24InTz(isoDate: string, timezone: string): string {
  const local = toDateTimeLocalInput(isoDate, timezone);
  return local.length >= 16 ? local.slice(11, 16) : isoDate.slice(11, 16);
}

export function TimetableInsightsPanel({
  events,
  courses = [],
  assessments = [],
  timezone = "Asia/Kolkata",
  onMarkClassAttendance,
  onUpdateClassSlot,
  onAddClassSlot,
  onHolidayException,
}: {
  events: CalendarEvent[];
  courses?: Course[];
  assessments?: Assessment[];
  timezone?: string;
  onMarkClassAttendance?: (
    courseId: string,
    status: "present" | "absent" | "cancelled",
    topic: string
  ) => void;
  onUpdateClassSlot?: (
    eventId: string,
    updates: {
      scope?: "single" | "future" | "series";
      title?: string;
      start_at?: string;
      end_at?: string;
      location?: string;
      description?: string;
      is_cancelled?: boolean;
    }
  ) => Promise<void>;
  onAddClassSlot?: (slot: {
    weekday: "Monday" | "Tuesday" | "Wednesday" | "Thursday" | "Friday" | "Saturday" | "Sunday";
    startTime: string;
    endTime: string;
    courseCode: string;
    courseTitle: string;
    classType: "lecture" | "lab" | "tutorial" | "elective";
    faculty: string;
    location: string;
  }) => Promise<void>;
  onHolidayException?: (dateYmd: string, reason: string) => Promise<void>;
}) {
  const insights = React.useMemo(
    () => getAuthoritativeTimetableSnapshot(events, timezone),
    [events, timezone]
  );

  const [courseFilter, setCourseFilter] = React.useState<string>("all");
  const [viewMode, setViewMode] = React.useState<"grid" | "agenda">("grid");
  const [holidayDate, setHolidayDate] = React.useState<string>(() =>
    formatDateKeyInTz(new Date(), timezone)
  );
  const [holidayReason, setHolidayReason] = React.useState("University Holiday");
  const [savingHoliday, setSavingHoliday] = React.useState(false);

  const [addSlotOpen, setAddSlotOpen] = React.useState(false);
  const [newWeekday, setNewWeekday] = React.useState<
    "Monday" | "Tuesday" | "Wednesday" | "Thursday" | "Friday" | "Saturday" | "Sunday"
  >("Monday");
  const [newStartHm, setNewStartHm] = React.useState("09:00");
  const [newEndHm, setNewEndHm] = React.useState("10:00");
  const [newCode, setNewCode] = React.useState(() => courses[0]?.code || "");
  const [newTitle, setNewTitle] = React.useState(() => courses[0]?.title || "");
  const [newClassType, setNewClassType] = React.useState<"lecture" | "lab" | "tutorial" | "elective">("lecture");
  const [newFaculty, setNewFaculty] = React.useState("");
  const [newLocation, setNewLocation] = React.useState("");
  const [savingAdd, setSavingAdd] = React.useState(false);

  const [editingSlot, setEditingSlot] = React.useState<{
    event: CalendarEvent;
    scope: "single" | "future" | "series";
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

  // Map courses that have an upcoming exam within 14 days
  const upcomingExamByCourseCode = React.useMemo(() => {
    const map = new Map<string, string>();
    const nowMs = Date.now();
    const limitMs = nowMs + 14 * 86_400_000;
    for (const a of assessments) {
      if (!a.due_at || a.status === "completed") continue;
      const ms = new Date(a.due_at).getTime();
      if (ms < nowMs || ms > limitMs) continue;
      const c = courses.find((x) => x.id === a.course_id);
      if (c) {
        map.set(c.code.toUpperCase(), `${a.title} (${formatDateKeyInTz(a.due_at, timezone)})`);
      }
    }
    return map;
  }, [assessments, courses, timezone]);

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
      scope: "single",
      title: ev.title,
      dateYmd: formatDateKeyInTz(ev.start_at, timezone),
      startHm: getHm24InTz(ev.start_at, timezone),
      endHm: getHm24InTz(ev.end_at, timezone),
      location: ev.location || "",
      faculty: extractFacultyFromDescription(ev.description),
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
        scope: editingSlot.scope,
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
                : `${insights.remainingClassesToday.length} remaining today • ${insights.weeklyClassCount} this week`}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-3 space-y-1">
          <div className="text-muted-foreground flex items-center gap-1">
            {insights.currentClass ? (
              <Radio className="h-3.5 w-3.5 text-emerald-500 animate-pulse" />
            ) : (
              <Clock className="h-3.5 w-3.5 text-sky-500" />
            )}
            {insights.currentClass ? "Current Class (Live Now)" : "Next Class"}
          </div>
          {insights.currentClass ? (
            <>
              <div className="font-semibold line-clamp-1">{insights.currentClass.title}</div>
              <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                {formatTimeInTz(insights.currentClass.start_at, timezone)}–
                {formatTimeInTz(insights.currentClass.end_at, timezone)} • Ongoing
              </div>
              {insights.nextClass && insights.nextClass.id !== insights.currentClass.id && (
                <div className="text-[10px] text-muted-foreground truncate">
                  Next: {insights.nextClass.title} ({nextCountdown})
                </div>
              )}
            </>
          ) : insights.nextClass ? (
            <>
              <div className="font-semibold line-clamp-1">{insights.nextClass.title}</div>
              <div className="text-[11px] text-primary font-medium">
                {formatTimeInTz(insights.nextClass.start_at, timezone)} • {nextCountdown}
              </div>
              {extractFacultyFromDescription(insights.nextClass.description) && (
                <div className="text-[10px] text-muted-foreground truncate">
                  {extractFacultyFromDescription(insights.nextClass.description)}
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
            {insights.overlappingPairCount > 0 ? (
              <AlertTriangle className="h-3.5 w-3.5 text-rose-500" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
            )}
            Calendar Conflicts
          </div>
          <div className="text-2xl font-bold">{insights.overlappingPairCount}</div>
          <div className="text-[11px] text-muted-foreground">
            {insights.overlappingPairCount > 0
              ? `${insights.conflictingEventCount} conflicting event(s) • ${insights.overlappingPairCount} overlap pair(s) • ${insights.recurringConflictCount} recurring series conflict(s)`
              : "Zero schedule overlaps (adjacent periods allowed)"}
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
              const faculty = extractFacultyFromDescription(cls.description);
              const isCurrent = insights.currentClass?.id === cls.id;
              return (
                <div
                  key={cls.id}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 ${
                    isCurrent ? "border-emerald-500/60 bg-emerald-500/5" : "border-border"
                  }`}
                  style={{ borderLeftWidth: "4px", borderLeftColor: accent }}
                >
                  <div>
                    <div className="flex items-center gap-2 font-semibold">
                      <span>{cls.title}</span>
                      {isCurrent && (
                        <Badge variant="success" className="text-[10px]">
                          LIVE NOW
                        </Badge>
                      )}
                    </div>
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

      {(insights.weeklySlots.length > 0 || onAddClassSlot) && (
        <Card>
          <CardHeader className="flex flex-col gap-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="text-base">Weekly Class Timetable</CardTitle>
                <CardDescription>
                  Weekdays as columns, time slots as rows ({insights.totalOccurrences} scheduled occurrences)
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5">
                  <button
                    type="button"
                    onClick={() => setViewMode("grid")}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium ${
                      viewMode === "grid" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground"
                    }`}
                  >
                    <Table2 className="h-3 w-3" /> Grid
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("agenda")}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium ${
                      viewMode === "agenda" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground"
                    }`}
                  >
                    <List className="h-3 w-3" /> Agenda
                  </button>
                </div>
                {onAddClassSlot && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setAddSlotOpen(true)}
                    className="h-7 text-[11px]"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Class
                  </Button>
                )}
                <a
                  href="/api/time/ics"
                  download
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-[11px] font-medium hover:bg-muted"
                >
                  <Download className="h-3.5 w-3.5" /> Export .ics
                </a>
                {onHolidayException && (
                  <>
                    <Input
                      type="date"
                      aria-label="Holiday Exception Date"
                      value={holidayDate}
                      onChange={(e) => setHolidayDate(e.target.value)}
                      className="h-7 w-34 text-[11px]"
                    />
                    <Input
                      aria-label="Holiday Reason"
                      placeholder="Holiday reason"
                      value={holidayReason}
                      onChange={(e) => setHolidayReason(e.target.value)}
                      className="h-7 w-36 text-[11px]"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={savingHoliday}
                      onClick={async () => {
                        setSavingHoliday(true);
                        try {
                          await onHolidayException(holidayDate, holidayReason || "Holiday");
                        } finally {
                          setSavingHoliday(false);
                        }
                      }}
                      className="h-7 text-[11px]"
                    >
                      <CalendarOff className="h-3.5 w-3.5" /> Mark Holiday
                    </Button>
                  </>
                )}
              </div>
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
            {/* Complete Weekly Grid Table: Weekdays as Columns, Time Slots as Rows */}
            {viewMode === "grid" && distinctPeriods.length > 0 && (
              <div className="hidden md:block overflow-x-auto rounded-xl border border-border">
                <table className="w-full min-w-[720px] text-left text-[11px]">
                  <thead className="bg-muted/50 text-muted-foreground">
                    <tr>
                      <th className="p-2 font-semibold w-32">Time Slot</th>
                      {weekdaysOrder.map((day) => (
                        <th key={day} className="p-2 font-semibold border-l border-border/50">
                          {day}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {distinctPeriods.map((p, periodIdx) => (
                      <tr key={`${p.startTime24}-${p.endTime24}`} className="border-t border-border">
                        <td className="p-2 font-mono font-semibold whitespace-nowrap bg-muted/20">
                          {p.label}
                        </td>
                        {weekdaysOrder.map((day) => {
                          const cellMatches = filteredWeeklySlots.filter(
                            (s) =>
                              s.weekday.toLowerCase() === day.toLowerCase() &&
                              s.startTime24 === p.startTime24 &&
                              s.endTime24 === p.endTime24
                          );
                          if (cellMatches.length === 0) {
                            return (
                              <td
                                key={`${day}-${p.startTime24}`}
                                className="p-2 text-center text-[10px] text-muted-foreground/60 border-l border-border/50"
                              >
                                Free Period
                              </td>
                            );
                          }
                          const hasCellConflict =
                            cellMatches.length > 1 ||
                            cellMatches.some((m) =>
                              insights.conflicts.some(
                                (c) => c.aKey === m.slotKey || c.bKey === m.slotKey
                              )
                            );
                          const prevPeriod = periodIdx > 0 ? distinctPeriods[periodIdx - 1] : null;
                          return (
                            <td
                              key={`${day}-${p.startTime24}`}
                              className="p-1.5 border-l border-border/50 align-top space-y-1.5"
                            >
                              {cellMatches.map((match) => {
                                const accent = getCourseAccentColor(match.courseCode || match.title);
                                const examHint = match.courseCode
                                  ? upcomingExamByCourseCode.get(match.courseCode.toUpperCase())
                                  : undefined;
                                const isConsecutiveLab =
                                  match.classType === "lab" &&
                                  Boolean(prevPeriod) &&
                                  prevPeriod!.endTime24 === p.startTime24 &&
                                  filteredWeeklySlots.some(
                                    (prevSlot) =>
                                      prevSlot.weekday.toLowerCase() === day.toLowerCase() &&
                                      prevSlot.startTime24 === prevPeriod!.startTime24 &&
                                      prevSlot.courseCode.toUpperCase() === match.courseCode.toUpperCase()
                                  );
                                const typeLabel =
                                  match.classType === "lab"
                                    ? isConsecutiveLab
                                      ? "Lab Cont."
                                      : "Lab"
                                    : match.classType === "elective"
                                      ? "Elective"
                                      : match.classType === "tutorial"
                                        ? "Tutorial"
                                        : "Theory";
                                return (
                                  <div
                                    key={match.slotKey}
                                    className={`rounded-lg border p-1.5 space-y-0.5 ${
                                      hasCellConflict
                                        ? "border-rose-500/60 bg-rose-500/10"
                                        : "border-border bg-card"
                                    }`}
                                    style={{ borderLeftWidth: "3px", borderLeftColor: accent }}
                                  >
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="font-mono font-semibold text-[10px]">
                                        {match.courseCode}
                                      </span>
                                      <div className="flex items-center gap-1">
                                        {hasCellConflict && (
                                          <Badge variant="destructive" className="px-1 py-0 text-[9px]">
                                            Conflict
                                          </Badge>
                                        )}
                                        <Badge
                                          variant={
                                            match.classType === "lab"
                                              ? "default"
                                              : match.classType === "elective"
                                                ? "secondary"
                                                : "outline"
                                          }
                                          className="px-1 py-0 text-[9px]"
                                        >
                                          {typeLabel}
                                        </Badge>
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
                                    {examHint && (
                                      <div className="rounded bg-amber-500/15 px-1 py-0.5 text-[9px] font-medium text-amber-800 dark:text-amber-300 truncate">
                                        Exam: {examHint}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Day-by-Day Mobile-Friendly Agenda View */}
            <div className={`grid gap-3 md:grid-cols-2 lg:grid-cols-3 ${viewMode === "grid" ? "" : "md:grid-cols-1 lg:grid-cols-2"}`}>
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
                                {slot.classType === "lab"
                                  ? "Lab"
                                  : slot.classType === "elective"
                                    ? "Elective"
                                    : slot.classType === "tutorial"
                                      ? "Tutorial"
                                      : "Theory"}{" "}
                                ({slot.occurrenceCount}w)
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

      {/* Editable Class Slot & Recurring Series Modal */}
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
            {editingSlot.event.timetable_slot_key && (
              <label className="block space-y-1">
                <span className="text-[11px] text-muted-foreground">Apply Change Scope</span>
                <Select
                  aria-label="Apply Change Scope"
                  value={editingSlot.scope}
                  onChange={(e) =>
                    setEditingSlot((prev) =>
                      prev
                        ? { ...prev, scope: e.target.value as "single" | "future" | "series" }
                        : null
                    )
                  }
                >
                  <option value="single">This occurrence only</option>
                  <option value="future">This &amp; future occurrences</option>
                  <option value="series">Entire recurring series</option>
                </Select>
              </label>
            )}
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
                    await onUpdateClassSlot(editingSlot.event.id, {
                      scope: editingSlot.scope,
                      is_cancelled: true,
                    });
                    setEditingSlot(null);
                  } finally {
                    setSavingEdit(false);
                  }
                }}
              >
                <Ban className="h-3.5 w-3.5" /> Cancel Class
              </Button>
              <div className="flex flex-wrap gap-2">
                <a
                  href={`https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(editingSlot.title)}&dates=${encodeURIComponent(
                    new Date(editingSlot.event.start_at).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z") +
                      "/" +
                      new Date(editingSlot.event.end_at).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z")
                  )}&location=${encodeURIComponent(editingSlot.location)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2.5 text-[11px] font-medium hover:bg-muted"
                >
                  <ExternalLink className="h-3 w-3" /> Google Calendar
                </a>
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

      {/* Add New Recurring Class Slot Modal */}
      {addSlotOpen && onAddClassSlot && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Add Timetable Class Slot"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newCode.trim() || !newTitle.trim() || newStartHm >= newEndHm) return;
              setSavingAdd(true);
              try {
                await onAddClassSlot({
                  weekday: newWeekday,
                  startTime: newStartHm,
                  endTime: newEndHm,
                  courseCode: newCode.trim().toUpperCase(),
                  courseTitle: newTitle.trim(),
                  classType: newClassType,
                  faculty: newFaculty.trim(),
                  location: newLocation.trim(),
                });
                setAddSlotOpen(false);
              } finally {
                setSavingAdd(false);
              }
            }}
            className="w-full max-w-md rounded-2xl border border-border bg-card p-5 space-y-3 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Add Class Timetable Slot</h3>
              <button
                type="button"
                onClick={() => setAddSlotOpen(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                ✕
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-muted-foreground">Weekday</span>
                <Select
                  value={newWeekday}
                  onChange={(e) => setNewWeekday(e.target.value as typeof newWeekday)}
                >
                  {["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </Select>
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-muted-foreground">Start Time</span>
                <Input
                  type="time"
                  value={newStartHm}
                  onChange={(e) => setNewStartHm(e.target.value)}
                  required
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-muted-foreground">End Time</span>
                <Input
                  type="time"
                  value={newEndHm}
                  onChange={(e) => setNewEndHm(e.target.value)}
                  required
                />
              </label>
            </div>
            {newStartHm >= newEndHm && (
              <p className="text-[11px] text-rose-600 dark:text-rose-400">
                Start time ({newStartHm}) must be earlier than end time ({newEndHm}).
              </p>
            )}
            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-muted-foreground">Course Code</span>
                <Input
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value.toUpperCase())}
                  placeholder="UE24CS301"
                  required
                />
              </label>
              <label className="col-span-2 space-y-1">
                <span className="text-[11px] text-muted-foreground">Subject Name</span>
                <Input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Operating Systems"
                  required
                />
              </label>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-muted-foreground">Type</span>
                <Select
                  value={newClassType}
                  onChange={(e) => setNewClassType(e.target.value as typeof newClassType)}
                >
                  <option value="lecture">Lecture</option>
                  <option value="lab">Lab</option>
                  <option value="tutorial">Tutorial</option>
                  <option value="elective">Elective</option>
                </Select>
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-muted-foreground">Faculty (optional)</span>
                <Input
                  value={newFaculty}
                  onChange={(e) => setNewFaculty(e.target.value)}
                  placeholder="Optional"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-muted-foreground">Room (optional)</span>
                <Input
                  value={newLocation}
                  onChange={(e) => setNewLocation(e.target.value)}
                  placeholder="Optional"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setAddSlotOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={savingAdd || newStartHm >= newEndHm}>
                {savingAdd ? "Saving..." : "Add Class Slot"}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
