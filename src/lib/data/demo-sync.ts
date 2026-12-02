import { deflateRawSync, inflateRawSync } from "node:zlib";
import { deterministicUuidFromSeed, isTimetableClassEvent } from "@/lib/data/timetable";
import { toDateTimeLocalInput, zonedDateTimeToUtcIso } from "@/lib/utils";
import type {
  Assessment,
  CalendarEvent,
  Course,
  CourseAttendanceSnapshot,
  Semester,
} from "@/types/lifeos";
import type { DemoStoreState } from "@/lib/data/demo-store";
import type { ConnectorProviderId, ConnectorSyncMode } from "@/lib/connectors/types";

export const DEMO_SESSION_COOKIE_NAME = "lifeos_demo_sid";
export const DEMO_SYNC_COOKIE_NAME = "lifeos_demo_sync";

export interface DemoTimetableRule {
  slotKey: string;
  weekday: "Monday" | "Tuesday" | "Wednesday" | "Thursday" | "Friday" | "Saturday" | "Sunday";
  weekdayIndex: number;
  startTime: string;
  endTime: string;
  courseCode: string;
  courseTitle: string;
  classType: "lecture" | "lab" | "tutorial" | "elective";
  facultyNames: string[];
  location: string;
  semesterId: string;
  semesterStart: string;
  semesterEnd: string;
  timezone: string;
}

export interface CompactDemoDelta {
  v: 1;
  semesters?: Array<Pick<Semester, "id" | "name" | "term_number" | "is_current" | "start_date" | "end_date" | "recorded_sgpa" | "recorded_credits">>;
  courses?: Course[];
  snapshots?: CourseAttendanceSnapshot[];
  assessments?: Assessment[];
  timetableRules?: DemoTimetableRule[];
  cancelledEventIds?: string[];
  deletedEventIds?: string[];
  customEvents?: CalendarEvent[];
  connectors?: Array<{
    id: string;
    provider_id: ConnectorProviderId;
    status: "connected" | "expired" | "revoked" | "error" | "disconnected";
    account_email: string;
    account_name: string;
    sync_mode: ConnectorSyncMode;
    auto_sync_enabled: boolean;
    allow_ai_access: boolean;
    last_synced_at?: string | null;
  }>;
}

export function extractDemoTimetableRules(events: CalendarEvent[], semesters: Semester[], timezone: string = "Asia/Kolkata"): DemoTimetableRule[] {
  const bySlot = new Map<string, CalendarEvent[]>();
  for (const ev of events) {
    if (!isTimetableClassEvent(ev) || !ev.timetable_slot_key) continue;
    const list = bySlot.get(ev.timetable_slot_key) ?? [];
    list.push(ev);
    bySlot.set(ev.timetable_slot_key, list);
  }

  const rules: DemoTimetableRule[] = [];
  for (const [slotKey, list] of bySlot.entries()) {
    const active = list.filter((e) => !e.is_cancelled);
    const sample = active[0] ?? list[0];
    if (!sample) continue;

    const sortedDates = list
      .map((e) => e.start_at.slice(0, 10))
      .sort((a, b) => a.localeCompare(b));
    const sem = semesters.find((s) => s.id === sample.semester_id);
    const semesterStart = sem?.start_date || sortedDates[0] || new Date().toISOString().slice(0, 10);
    const semesterEnd =
      sem?.end_date ||
      sortedDates[sortedDates.length - 1] ||
      new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10);

    const tz = timezone || "Asia/Kolkata";
    const startLocal = toDateTimeLocalInput(sample.start_at, tz);
    const endLocal = toDateTimeLocalInput(sample.end_at, tz);
    const startFromEv = startLocal.length >= 16 ? startLocal.slice(11, 16) : "";
    const endFromEv = endLocal.length >= 16 ? endLocal.slice(11, 16) : "";
    const slotTimeMatch = slotKey.match(/(\d{2}:\d{2})-(\d{2}:\d{2})/);

    const startTime = /^\d{2}:\d{2}$/.test(startFromEv)
      ? startFromEv
      : (slotTimeMatch?.[1] ?? "");
    const endTime = /^\d{2}:\d{2}$/.test(endFromEv)
      ? endFromEv
      : (slotTimeMatch?.[2] ?? "");

    if (!startTime || !endTime || startTime >= endTime) {
      continue;
    }

    const parts = slotKey.split(":");
    const weekdayFromEv = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      weekday: "long",
    }).format(new Date(sample.start_at));
    const weekdayStr =
      (parts.find((p) =>
        /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/i.test(p)
      ) as DemoTimetableRule["weekday"] | undefined) ??
      (sample.recurrence_rule?.replace("WEEKLY:", "") as DemoTimetableRule["weekday"] | undefined) ??
      (weekdayFromEv as DemoTimetableRule["weekday"]);

    const facLine =
      (sample.description || "")
        .split("\n")
        .find((l) => /^faculty\s*:/i.test(l.trim()))
        ?.replace(/^faculty\s*:\s*/i, "") || "";
    const facultyNames = facLine
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const classType: DemoTimetableRule["classType"] = /\(ELECTIVE\)/i.test(
      sample.description || ""
    )
      ? "elective"
      : /\(LAB\)/i.test(sample.description || "")
        ? "lab"
        : /\(TUTORIAL\)/i.test(sample.description || "")
          ? "tutorial"
          : "lecture";

    const dayMap: Record<DemoTimetableRule["weekday"], number> = {
      Sunday: 0,
      Monday: 1,
      Tuesday: 2,
      Wednesday: 3,
      Thursday: 4,
      Friday: 5,
      Saturday: 6,
    };

    const courseCode = (sample.course_code || "COURSE").toUpperCase();
    const courseTitle = sample.title.startsWith(`${courseCode} — `)
      ? sample.title.slice(`${courseCode} — `.length)
      : sample.title;

    rules.push({
      slotKey,
      weekday: weekdayStr,
      weekdayIndex: dayMap[weekdayStr] ?? 1,
      startTime,
      endTime,
      courseCode,
      courseTitle,
      classType,
      facultyNames,
      location: sample.location || "",
      semesterId: sample.semester_id || sem?.id || "",
      semesterStart,
      semesterEnd,
      timezone,
    });
  }

  return rules;
}

export function encodeDemoSyncDelta(
  store: DemoStoreState,
  baseline: DemoStoreState
): string {
  const baseCourseIds = new Set(baseline.courses.map((c) => c.id));
  const baseSemMap = new Map(baseline.semesters.map((s) => [s.id, JSON.stringify(s)]));
  const baseAssMap = new Map(baseline.assessments.map((a) => [a.id, JSON.stringify(a)]));
  const baseSnapIds = new Set(baseline.courseAttendanceSnapshots.map((s) => s.id));
  const baseEvMap = new Map(baseline.calendarEvents.map((e) => [e.id, e]));

  const semDelta = store.semesters.filter(
    (s) => baseSemMap.get(s.id) !== JSON.stringify(s)
  );
  const courseDelta = store.courses.filter((c) => {
    if (!baseCourseIds.has(c.id)) return true;
    const orig = baseline.courses.find((bc) => bc.id === c.id);
    return JSON.stringify(orig) !== JSON.stringify(c);
  });
  const snapDelta = store.courseAttendanceSnapshots.filter(
    (s) => !baseSnapIds.has(s.id)
  );
  const assDelta = store.assessments.filter(
    (a) => baseAssMap.get(a.id) !== JSON.stringify(a)
  );
  const timetableRules = extractDemoTimetableRules(
    store.calendarEvents,
    store.semesters,
    store.profile.timezone || "Asia/Kolkata"
  );

  // Track cancelled occurrences of recurring slots + modified/custom non-recurring events
  const cancelledEventIds = store.calendarEvents
    .filter((e) => isTimetableClassEvent(e) && e.is_cancelled)
    .map((e) => e.id);

  const curEvIds = new Set(store.calendarEvents.map((e) => e.id));
  const deletedEventIds = baseline.calendarEvents
    .filter((e) => !curEvIds.has(e.id))
    .map((e) => e.id);

  const customEvents = store.calendarEvents.filter((e) => {
    if (isTimetableClassEvent(e)) return false;
    const orig = baseEvMap.get(e.id);
    if (!orig) return true;
    return JSON.stringify(orig) !== JSON.stringify(e);
  });

  const connectorsDelta = (store.integrationConnections ?? []).map((c) => ({
    id: c.id,
    provider_id: c.provider_id,
    status: c.status,
    account_email: c.account_email,
    account_name: c.account_name,
    sync_mode: c.sync_mode,
    auto_sync_enabled: c.auto_sync_enabled,
    allow_ai_access: c.allow_ai_access,
    last_synced_at: c.last_synced_at ?? null,
  }));

  const delta: CompactDemoDelta = {
    v: 1,
    ...(semDelta.length ? { semesters: semDelta } : {}),
    ...(courseDelta.length ? { courses: courseDelta } : {}),
    ...(snapDelta.length ? { snapshots: snapDelta } : {}),
    ...(assDelta.length ? { assessments: assDelta } : {}),
    ...(timetableRules.length ? { timetableRules } : {}),
    ...(cancelledEventIds.length ? { cancelledEventIds } : {}),
    ...(deletedEventIds.length ? { deletedEventIds } : {}),
    ...(customEvents.length ? { customEvents: customEvents.slice(0, 15) } : {}),
    ...(connectorsDelta.length ? { connectors: connectorsDelta } : {}),
  };

  try {
    const json = JSON.stringify(delta);
    const compressed = deflateRawSync(Buffer.from(json, "utf8")).toString("base64url");
    if (compressed.length <= 3800) {
      return compressed;
    }
    // Trim lower-priority assessments/snapshots first if ever near 4KB cookie limit
    const compactDelta: CompactDemoDelta = {
      v: 1,
      ...(semDelta.length ? { semesters: semDelta } : {}),
      ...(courseDelta.length ? { courses: courseDelta } : {}),
      ...(timetableRules.length ? { timetableRules } : {}),
      ...(cancelledEventIds.length ? { cancelledEventIds } : {}),
      ...(customEvents.length ? { customEvents: customEvents.slice(0, 6) } : {}),
    };
    return deflateRawSync(Buffer.from(JSON.stringify(compactDelta), "utf8")).toString("base64url");
  } catch {
    return "";
  }
}

export function decodeAndApplyDemoSyncDelta(
  encoded: string,
  targetStore: DemoStoreState
): boolean {
  if (!encoded) return false;
  try {
    const jsonStr = inflateRawSync(Buffer.from(encoded, "base64url")).toString("utf8");
    const delta = JSON.parse(jsonStr) as CompactDemoDelta;
    if (!delta || delta.v !== 1) return false;

    for (const sem of delta.semesters ?? []) {
      const idx = targetStore.semesters.findIndex((s) => s.id === sem.id);
      if (idx >= 0) {
        targetStore.semesters[idx] = { ...targetStore.semesters[idx], ...sem };
      } else {
        targetStore.semesters.push({
          ...sem,
          user_id: targetStore.profile.id,
        });
      }
    }

    for (const c of delta.courses ?? []) {
      const idx = targetStore.courses.findIndex((x) => x.id === c.id);
      if (idx >= 0) targetStore.courses[idx] = c;
      else targetStore.courses.push(c);
    }

    for (const snap of delta.snapshots ?? []) {
      if (!targetStore.courseAttendanceSnapshots.some((x) => x.id === snap.id)) {
        targetStore.courseAttendanceSnapshots.push(snap);
      }
    }

    for (const ass of delta.assessments ?? []) {
      const idx = targetStore.assessments.findIndex((a) => a.id === ass.id);
      if (idx >= 0) targetStore.assessments[idx] = ass;
      else targetStore.assessments.push(ass);
    }

    if (delta.deletedEventIds?.length) {
      const delSet = new Set(delta.deletedEventIds);
      targetStore.calendarEvents = targetStore.calendarEvents.filter(
        (e) => !delSet.has(e.id)
      );
    }

    const cancelledSet = new Set(delta.cancelledEventIds ?? []);

    // Expand timetable rules deterministically so every Lambda sees identical events + IDs
    if (delta.timetableRules?.length) {
      targetStore.calendarEvents = targetStore.calendarEvents.filter(
        (e) => !isTimetableClassEvent(e)
      );
      const userId = targetStore.profile.id;
      for (const rule of delta.timetableRules) {
        const startMs = new Date(`${rule.semesterStart}T00:00:00Z`).getTime();
        const endMs = new Date(`${rule.semesterEnd}T23:59:59Z`).getTime();
        if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) continue;
        const oneDayMs = 86_400_000;
        const cappedEndMs = Math.min(endMs, startMs + 180 * oneDayMs);
        for (let t = startMs; t <= cappedEndMs; t += oneDayMs) {
          const dt = new Date(t);
          if (dt.getUTCDay() !== rule.weekdayIndex) continue;
          const ymd = dt.toISOString().slice(0, 10);
          const id = deterministicUuidFromSeed(`tt|${userId}|${rule.slotKey}|${ymd}`);
          const startAt = zonedDateTimeToUtcIso(ymd, rule.startTime, rule.timezone || "Asia/Kolkata");
          const endAt = zonedDateTimeToUtcIso(ymd, rule.endTime, rule.timezone || "Asia/Kolkata");
          targetStore.calendarEvents.push({
            id,
            user_id: userId,
            title: `${rule.courseCode} — ${rule.courseTitle}`,
            description: [
              `Imported Class Timetable (${rule.classType.toUpperCase()})`,
              rule.facultyNames.length > 0 ? `Faculty: ${rule.facultyNames.join(", ")}` : "",
            ]
              .filter(Boolean)
              .join("\n"),
            start_at: startAt,
            end_at: endAt,
            all_day: false,
            location: rule.location || "",
            category: "study",
            recurrence_rule: `WEEKLY:${rule.weekday}`,
            source: "smart_import",
            semester_id: rule.semesterId,
            course_code: rule.courseCode,
            timetable_slot_key: rule.slotKey,
            is_cancelled: cancelledSet.has(id),
          });
        }
      }
    }

    for (const ev of delta.customEvents ?? []) {
      const idx = targetStore.calendarEvents.findIndex((x) => x.id === ev.id);
      if (idx >= 0) targetStore.calendarEvents[idx] = ev;
      else targetStore.calendarEvents.push(ev);
    }

    targetStore.calendarEvents.sort(
      (a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime()
    );

    if (Array.isArray(delta.connectors) && delta.connectors.length > 0) {
      for (const c of delta.connectors) {
        if (targetStore.integrationConnections.some((x) => x.provider_id === c.provider_id)) continue;
        targetStore.integrationConnections.push({
          id: c.id,
          user_id: targetStore.profile.id,
          provider_id: c.provider_id,
          status: c.status,
          account_email: c.account_email,
          account_name: c.account_name,
          account_avatar_url: "",
          external_account_id: `demo-${c.provider_id}`,
          granted_scopes: [],
          sync_mode: c.sync_mode,
          auto_sync_enabled: c.auto_sync_enabled,
          sync_interval_minutes: 60,
          allow_ai_access: c.allow_ai_access,
          selected_resources: [],
          retention_policy: "keep_on_disconnect",
          last_synced_at: c.last_synced_at ?? null,
          last_error: null,
          metadata: { demoFixture: true },
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
      }
    }

    return true;
  } catch {
    return false;
  }
}
