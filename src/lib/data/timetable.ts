import {
  formatDateKeyInTz,
  formatTimeInTz,
  toDateTimeLocalInput,
} from "@/lib/utils";
import type { CalendarEvent } from "@/types/lifeos";

export interface AuthoritativeWeeklySlot {
  slotKey: string;
  weekday: string;
  weekdayIndex: number;
  courseCode: string;
  title: string;
  classType: "lecture" | "lab" | "tutorial" | "elective";
  faculty: string;
  location: string;
  startTime: string;
  endTime: string;
  startTime24: string;
  endTime24: string;
  occurrenceCount: number;
  representativeEvent: CalendarEvent;
}

export interface TimetableConflictDetail {
  a: string;
  b: string;
  aKey: string;
  bKey: string;
  day: string;
  timeRange: string;
}

export interface AuthoritativeTimetableSnapshot {
  todayKey: string;
  hasTimetableImported: boolean;
  totalOccurrences: number;
  todaysClasses: CalendarEvent[];
  currentClass: CalendarEvent | null;
  remainingClassesToday: CalendarEvent[];
  nextClass: CalendarEvent | null;
  upcomingLabs: CalendarEvent[];
  freePeriods: Array<{ start: string; end: string; minutes: number }>;
  conflicts: TimetableConflictDetail[];
  conflictingEventCount: number;
  overlappingPairCount: number;
  recurringConflictCount: number;
  dailyClassCount: number;
  weeklyClassCount: number;
  weeklySlots: AuthoritativeWeeklySlot[];
}

const WEEKDAY_ORDER_MAP: Record<string, number> = {
  Monday: 1,
  Tuesday: 2,
  Wednesday: 3,
  Thursday: 4,
  Friday: 5,
  Saturday: 6,
  Sunday: 0,
};

/**
 * Generates a deterministic RFC-4122-shaped v4-compatible UUID from an arbitrary seed string
 * so recurring timetable occurrences keep identical IDs across serverless containers & refreshes.
 */
export function deterministicUuidFromSeed(seed: string): string {
  // Simple dual-pass FNV-1a / Murmur-style 128-bit deterministic mixer (works in Edge/Node/Browser)
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x85ebca6b;
  let h4 = 0xc2b2ae35;
  for (let i = 0; i < seed.length; i += 1) {
    const ch = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
    h3 = Math.imul(h3 ^ (ch * 31), 0xc2b2ae35) >>> 0;
    h4 = Math.imul(h4 ^ (ch + (h1 & 0xff)), 0x27d4eb2f) >>> 0;
  }
  const p1 = h1.toString(16).padStart(8, "0");
  const p2 = ((h2 >>> 16) & 0xffff).toString(16).padStart(4, "0");
  const p3 = (0x4000 | (h2 & 0x0fff)).toString(16).padStart(4, "0");
  const p4 = (0x8000 | ((h3 >>> 16) & 0x3fff)).toString(16).padStart(4, "0");
  const p5 = ((h3 & 0xffff).toString(16).padStart(4, "0") + h4.toString(16).padStart(8, "0")).slice(
    0,
    12
  );
  return `${p1}-${p2}-${p3}-${p4}-${p5}`;
}

export function isTimetableClassEvent(ev: CalendarEvent): boolean {
  return (
    ev.source === "smart_import" &&
    ev.category !== "exam" &&
    (Boolean(ev.timetable_slot_key) || Boolean(ev.recurrence_rule?.startsWith("WEEKLY:")))
  );
}

export function extractFacultyFromDescription(description?: string): string {
  if (!description) return "";
  const facLine = description
    .split("\n")
    .find((l) => /^faculty\s*:/i.test(l.trim()));
  if (!facLine) return "";
  return facLine.replace(/^faculty\s*:\s*/i, "").trim();
}

export function extractClassTypeFromDescription(
  description?: string,
  title?: string
): "lecture" | "lab" | "tutorial" | "elective" {
  const combined = `${description || ""} ${title || ""}`.toLowerCase();
  if (/\(elective\)/i.test(combined)) return "elective";
  if (/\(tutorial\)/i.test(combined)) return "tutorial";
  if (/\(lab\)|\blab(?:oratory)?\b/i.test(combined)) return "lab";
  return "lecture";
}

function getHm24InTz(isoDate: string, timezone: string): string {
  const local = toDateTimeLocalInput(isoDate, timezone);
  return local.length >= 16 ? local.slice(11, 16) : isoDate.slice(11, 16);
}

export function getAuthoritativeTimetableSnapshot(
  events: CalendarEvent[],
  timezone: string = "Asia/Kolkata",
  now: Date = new Date()
): AuthoritativeTimetableSnapshot {
  const todayKey = formatDateKeyInTz(now, timezone);
  const nowMs = now.getTime();

  const allImportedClassEvents = events.filter(isTimetableClassEvent);
  const activeEvents = events.filter((e) => !e.is_cancelled);
  const activeClasses = activeEvents.filter(isTimetableClassEvent);

  const todaysClasses = activeClasses
    .filter((e) => formatDateKeyInTz(e.start_at, timezone) === todayKey)
    .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());

  const currentClass =
    todaysClasses.find((c) => {
      const s = new Date(c.start_at).getTime();
      const end = new Date(c.end_at).getTime();
      return s <= nowMs && nowMs < end;
    }) ?? null;

  const remainingClassesToday = todaysClasses.filter(
    (c) => new Date(c.end_at).getTime() > nowMs
  );

  const nextClass =
    todaysClasses.find((c) => new Date(c.start_at).getTime() > nowMs) ??
    activeClasses
      .filter((c) => new Date(c.start_at).getTime() > nowMs)
      .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime())[0] ??
    null;

  const upcomingLabs = activeClasses
    .filter(
      (c) =>
        new Date(c.end_at).getTime() >= nowMs &&
        extractClassTypeFromDescription(c.description, c.title) === "lab"
    )
    .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime())
    .slice(0, 6);

  const freePeriods: Array<{ start: string; end: string; minutes: number }> = [];
  if (todaysClasses.length >= 2) {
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

  // Pairwise conflict detection on active events over next 28 days (adjacent boundaries e.g. 09:00 & 09:00 are NOT overlaps)
  const conflicts: TimetableConflictDetail[] = [];
  const conflictingEventIds = new Set<string>();
  const recurringConflictPairKeys = new Set<string>();

  const horizonEndMs = nowMs + 28 * 86_400_000;
  const horizonEvents = activeEvents
    .filter((e) => {
      if (e.all_day) return false;
      const s = new Date(e.start_at).getTime();
      const end = new Date(e.end_at).getTime();
      return Number.isFinite(s) && Number.isFinite(end) && end > s && s >= nowMs - 86_400_000 && s <= horizonEndMs;
    })
    .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());

  for (let i = 0; i < horizonEvents.length; i += 1) {
    const a = horizonEvents[i];
    const aStart = new Date(a.start_at).getTime();
    const aEnd = new Date(a.end_at).getTime();
    for (let j = i + 1; j < horizonEvents.length; j += 1) {
      const b = horizonEvents[j];
      const bStart = new Date(b.start_at).getTime();
      const bEnd = new Date(b.end_at).getTime();
      // Since sorted by start_at, once bStart >= aEnd no further j can overlap a
      if (bStart >= aEnd) break;
      if (aStart < bEnd && bStart < aEnd) {
        const aSeriesKey = a.timetable_slot_key || a.id;
        const bSeriesKey = b.timetable_slot_key || b.id;
        const pairKey = [aSeriesKey, bSeriesKey].sort().join("<>");
        recurringConflictPairKeys.add(pairKey);
        conflictingEventIds.add(a.id);
        conflictingEventIds.add(b.id);
        conflicts.push({
          a: a.title,
          b: b.title,
          aKey: aSeriesKey,
          bKey: bSeriesKey,
          day: formatDateKeyInTz(a.start_at, timezone),
          timeRange: `${formatTimeInTz(a.start_at, timezone)}–${formatTimeInTz(a.end_at, timezone)}`,
        });
      }
    }
  }

  // Group into unique weekly slots
  const countBySlot = new Map<string, number>();
  const repBySlot = new Map<string, CalendarEvent>();

  for (const ev of activeClasses) {
    const key = ev.timetable_slot_key || `${ev.course_code || ev.title}:${ev.recurrence_rule || ""}:${getHm24InTz(ev.start_at, timezone)}`;
    countBySlot.set(key, (countBySlot.get(key) ?? 0) + 1);
    const prev = repBySlot.get(key);
    const evUpcoming = new Date(ev.end_at).getTime() >= nowMs;
    if (!prev) {
      repBySlot.set(key, ev);
    } else if (new Date(prev.end_at).getTime() < nowMs && evUpcoming) {
      repBySlot.set(key, ev);
    }
  }

  const weeklySlots: AuthoritativeWeeklySlot[] = Array.from(repBySlot.entries())
    .map(([slotKey, ev]) => {
      const parts = slotKey.split(":");
      const weekdayFromKey =
        parts.find((p) =>
          /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/i.test(p)
        ) ?? ev.recurrence_rule?.replace("WEEKLY:", "");
      const weekday =
        weekdayFromKey ||
        new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "long" }).format(
          new Date(ev.start_at)
        );
      return {
        slotKey,
        weekday,
        weekdayIndex: WEEKDAY_ORDER_MAP[weekday] ?? 1,
        courseCode: ev.course_code || "",
        title: ev.title,
        classType: extractClassTypeFromDescription(ev.description, ev.title),
        faculty: extractFacultyFromDescription(ev.description),
        location: ev.location || "",
        startTime: formatTimeInTz(ev.start_at, timezone),
        endTime: formatTimeInTz(ev.end_at, timezone),
        startTime24: getHm24InTz(ev.start_at, timezone),
        endTime24: getHm24InTz(ev.end_at, timezone),
        occurrenceCount: countBySlot.get(slotKey) ?? 1,
        representativeEvent: ev,
      };
    })
    .sort((a, b) => a.startTime24.localeCompare(b.startTime24));

  const weekEndMs = nowMs + 7 * 86_400_000;
  const weeklyClassCount = activeClasses.filter((c) => {
    const ms = new Date(c.start_at).getTime();
    return ms >= nowMs - 3600_000 && ms <= weekEndMs;
  }).length;

  return {
    todayKey,
    hasTimetableImported: allImportedClassEvents.length > 0,
    totalOccurrences: activeClasses.length,
    todaysClasses,
    currentClass,
    remainingClassesToday,
    nextClass,
    upcomingLabs,
    freePeriods,
    conflicts,
    conflictingEventCount: conflictingEventIds.size,
    overlappingPairCount: conflicts.length,
    recurringConflictCount: recurringConflictPairKeys.size,
    dailyClassCount: todaysClasses.length,
    weeklyClassCount,
    weeklySlots,
  };
}
