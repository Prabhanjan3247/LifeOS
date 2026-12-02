import { beforeEach, describe, expect, it, vi } from "vitest";

const mockCookies = new Map<string, string>();

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      mockCookies.has(name) ? { name, value: mockCookies.get(name)! } : undefined,
    set: (name: string, val: string) => {
      mockCookies.set(name, val);
    },
    delete: (name: string) => {
      mockCookies.delete(name);
    },
    getAll: () => [],
  }),
}));

import { POST as demoAuthPost } from "@/app/api/auth/demo/route";
import { POST as importPost } from "@/app/api/academics/import/route";
import { GET as academicsGet } from "@/app/api/academics/route";
import { POST as automationsPost } from "@/app/api/automations/route";
import { GET as dashboardGet } from "@/app/api/dashboard/route";
import { GET as notificationsGet } from "@/app/api/notifications/route";
import { GET as searchGet } from "@/app/api/search/route";
import { GET as timeGet, POST as timePost } from "@/app/api/time/route";
import { GET as icsGet } from "@/app/api/time/ics/route";
import { runDeterministicLifeAiQuery } from "@/lib/ai/tools";
import { DEMO_SESSION_COOKIE_NAME, DEMO_SYNC_COOKIE_NAME } from "@/lib/auth/constants";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore, resetDemoStore } from "@/lib/data/demo-store";
import { loadFullSnapshot } from "@/lib/data/repository";

describe("Academic Smart Import API Idempotency, Partial Protection & Safe Undo", () => {
  beforeEach(async () => {
    mockCookies.clear();
    resetDemoStore();
    await demoAuthPost(new Request("http://localhost/api/auth/demo", { method: "POST", body: "{}" }));
  });

  it("imports courses, attendance, results & bounded timetable without duplicating on re-import, protects partial uploads, and safely undoes", async () => {
    const store = getDemoStore();
    const semId = store.semesters[0].id;

    // 1. Preview
    const previewReq = new Request("http://localhost/api/academics/import", {
      method: "POST",
      body: JSON.stringify({
        kind: "preview",
        targetSemesterId: semId,
        documents: [
          {
            fileId: "doc-1",
            fileName: "courses.png",
            mimeType: "image/png",
            extractedText: `
              My Courses
              Select Semester Sem-5
              UE24EC341A | Digital Communication | CC | Enrolled
              UE24EC342AB3 | Linear Integrated Circuits | EC | Enrolled
            `,
          },
          {
            fileId: "doc-2",
            fileName: "attendance.png",
            mimeType: "image/png",
            extractedText: `
              My Attendance
              UE24EC341A Digital Communication 49/59 83
            `,
          },
          {
            fileId: "doc-3",
            fileName: "results.png",
            mimeType: "image/png",
            extractedText: `
              Final Results
              UE24EC341A - Digital Communication
              ISA 1 23 /40.0 FINAL ISA 0 ESA NA
            `,
          },
        ],
      }),
    });
    const previewJson = await (await importPost(previewReq)).json();
    expect(previewJson.ok).toBe(true);
    expect(previewJson.data.preview.courses).toHaveLength(2);
    expect(previewJson.data.preview.attendance[0].calculatedPct).toBe(83.05);

    // 2. Requires explicit user authorization
    const unauthCommit = await importPost(
      new Request("http://localhost/api/academics/import", {
        method: "POST",
        body: JSON.stringify({
          kind: "commit",
          userAuthorizedImport: false,
          targetSemesterId: semId,
          courses: [],
        }),
      })
    );
    expect(unauthCommit.status).toBe(400);

    // 3. Commit batch
    const commitPayload = {
      kind: "commit",
      userAuthorizedImport: true,
      targetSemesterId: semId,
      semesterStart: "2026-12-01",
      semesterEnd: "2026-12-31",
      docTypes: ["my_courses", "my_attendance", "results", "timetable"],
      courses: [
        {
          courseCode: "UE24EC341A",
          courseTitle: "Digital Communication",
          courseType: "CC",
          enrollmentStatus: "Enrolled",
          credits: 4,
          gradingScheme: "standard",
          hasLab: false,
          include: true,
        },
      ],
      timetableSlots: [
        {
          slotKey: "sem-5:Monday:09:00-10:00",
          weekday: "Monday",
          weekdayIndex: 1,
          startTime: "09:00",
          endTime: "10:00",
          courseCode: "UE24EC341A",
          courseTitle: "Digital Communication",
          facultyNames: ["Sireesha B"],
          location: "Room B-204",
          include: true,
        },
      ],
      attendance: [
        {
          courseCode: "UE24EC341A",
          courseName: "Digital Communication",
          attended: 49,
          conducted: 59,
          portalReportedPct: 83,
          effectiveDate: "2026-12-01",
          include: true,
        },
      ],
      results: [
        {
          courseCode: "UE24EC341A",
          courseName: "Digital Communication",
          assessmentLabel: "ISA 1",
          kind: "isa",
          obtainedMarks: 23,
          maxMarks: 40,
          status: "published",
          resultSource: "final",
          include: true,
        },
      ],
    };

    const commitRes1 = await (
      await importPost(
        new Request("http://localhost/api/academics/import", {
          method: "POST",
          body: JSON.stringify(commitPayload),
        })
      )
    ).json();
    expect(commitRes1.ok).toBe(true);
    expect(commitRes1.data.summary.coursesAdded).toBe(1);
    expect(commitRes1.data.summary.attendanceUpdated).toBe(1);
    expect(commitRes1.data.summary.resultsImported).toBe(1);
    const createdEventsCount = commitRes1.data.summary.timetableEventsCreated;
    expect(createdEventsCount).toBeGreaterThanOrEqual(4);

    // 4. Repeat exact same commit -> zero duplicate courses/snapshots/events/results!
    const commitRes2 = await (
      await importPost(
        new Request("http://localhost/api/academics/import", {
          method: "POST",
          body: JSON.stringify(commitPayload),
        })
      )
    ).json();
    expect(commitRes2.ok).toBe(true);
    expect(commitRes2.data.summary.coursesAdded).toBe(0);
    expect(commitRes2.data.summary.attendanceUpdated).toBe(0);
    expect(commitRes2.data.summary.timetableEventsCreated).toBe(0);

    // 5. Verify Academics API reflects 49/59 (83.05%) accurately
    const acadJson = await (await academicsGet()).json();
    const dcCourse = acadJson.data.courses.find((c: { code: string }) => c.code === "UE24EC341A");
    const dcAtt = acadJson.data.attendanceByCourse.find(
      (a: { courseId: string }) => a.courseId === dcCourse.id
    );
    expect(dcAtt.percentage).toBe(83.05);

    // 6. Safe Undo removes imported records cleanly
    const importId = commitRes1.data.historyEntry.id;
    const undoJson = await (
      await importPost(
        new Request("http://localhost/api/academics/import", {
          method: "POST",
          body: JSON.stringify({ kind: "undo", importId }),
        })
      )
    ).json();
    expect(undoJson.ok).toBe(true);
    expect(undoJson.data.undone).toBe(true);
    expect(store.courses.some((c) => c.code === "UE24EC341A")).toBe(false);

    // 7. Reject 22/21 attendance and 45.5/40 marks server-side!
    const badAttRes = await importPost(
      new Request("http://localhost/api/academics/import", {
        method: "POST",
        body: JSON.stringify({
          kind: "commit",
          userAuthorizedImport: true,
          targetSemesterId: semId,
          attendance: [
            {
              courseCode: "UE23CS302",
              attended: 22,
              conducted: 21,
              effectiveDate: "2026-12-01",
              include: true,
            },
          ],
        }),
      })
    );
    expect(badAttRes.status).toBe(400);

    const badMarksRes = await importPost(
      new Request("http://localhost/api/academics/import", {
        method: "POST",
        body: JSON.stringify({
          kind: "commit",
          userAuthorizedImport: true,
          targetSemesterId: semId,
          results: [
            {
              courseCode: "UE23CS302",
              assessmentLabel: "ISA 1",
              kind: "isa",
              obtainedMarks: 45.5,
              maxMarks: 40,
              status: "published",
              resultSource: "final",
              include: true,
            },
          ],
        }),
      })
    );
    expect(badMarksRes.status).toBe(400);

    // 8. Personal Automation rules evaluate idempotently (second evaluation triggers 0 duplicates!)
    const eval1 = await (
      await automationsPost(
        new Request("http://localhost/api/automations", {
          method: "POST",
          body: JSON.stringify({ kind: "evaluate" }),
        })
      )
    ).json();
    expect(eval1.ok).toBe(true);
    expect(eval1.data.executedRuns).toBeGreaterThan(0);

    const eval2 = await (
      await automationsPost(
        new Request("http://localhost/api/automations", {
          method: "POST",
          body: JSON.stringify({ kind: "evaluate" }),
        })
      )
    ).json();
    expect(eval2.ok).toBe(true);
    expect(eval2.data.executedRuns).toBe(0);

    // 9. Re-import updates faculty/room cleanly, preserves personal events & allows cancelling a class + LifeAI schedule awareness
    const personalEventCountBefore = store.calendarEvents.filter(
      (e) => e.source !== "smart_import"
    ).length;

    const firstImport = await (
      await importPost(
        new Request("http://localhost/api/academics/import", {
          method: "POST",
          body: JSON.stringify({
            kind: "commit",
            userAuthorizedImport: true,
            targetSemesterId: semId,
            semesterStart: "2026-12-01",
            semesterEnd: "2026-12-28",
            docTypes: ["timetable"],
            timetableSlots: [
              {
                slotKey: "sem-5:Wednesday:08:00-09:00",
                weekday: "Wednesday",
                weekdayIndex: 3,
                startTime: "08:00",
                endTime: "09:00",
                courseCode: "UE23CS302",
                courseTitle: "Database Management Systems",
                classType: "lecture",
                facultyNames: ["Prof. Old"],
                location: "M-101",
                include: true,
              },
            ],
          }),
        })
      )
    ).json();
    expect(firstImport.ok).toBe(true);
    expect(firstImport.data.summary.classesImported).toBe(1);

    const updatedImport = await (
      await importPost(
        new Request("http://localhost/api/academics/import", {
          method: "POST",
          body: JSON.stringify({
            kind: "commit",
            userAuthorizedImport: true,
            targetSemesterId: semId,
            semesterStart: "2026-12-01",
            semesterEnd: "2026-12-28",
            docTypes: ["timetable"],
            timetableSlots: [
              {
                slotKey: "sem-5:Wednesday:08:00-09:00",
                weekday: "Wednesday",
                weekdayIndex: 3,
                startTime: "08:00",
                endTime: "09:00",
                courseCode: "UE23CS302",
                courseTitle: "Database Management Systems",
                classType: "lecture",
                facultyNames: ["Prof. Updated"],
                location: "M-305",
                include: true,
              },
            ],
          }),
        })
      )
    ).json();
    expect(updatedImport.ok).toBe(true);
    expect(updatedImport.data.summary.classesUpdated).toBe(1);
    const activeStore = getDemoStore(mockCookies.get(DEMO_SESSION_COOKIE_NAME));
    expect(
      activeStore.calendarEvents.filter((e) => e.source !== "smart_import").length
    ).toBe(personalEventCountBefore);

    const nowIso = new Date().toISOString();
    const wedClass = activeStore.calendarEvents.find(
      (e) =>
        e.timetable_slot_key === "sem-5:Wednesday:08:00-09:00" &&
        e.start_at >= nowIso
    );
    expect(wedClass).toBeDefined();
    expect(wedClass?.location).toBe("M-305");
    expect(wedClass?.description).toContain("Prof. Updated");

    // Cancel one class via /api/time and verify LifeAI schedule awareness
    const cancelRes = await timePost(
      new Request("http://localhost/api/time", {
        method: "POST",
        body: JSON.stringify({
          kind: "update_event",
          id: wedClass!.id,
          is_cancelled: true,
        }),
      })
    );
    expect(cancelRes.status).toBe(200);
    expect(activeStore.calendarEvents.find((e) => e.id === wedClass!.id)?.is_cancelled).toBe(true);

    const ctx = await requireAuthContext("ai:post");
    const snap = await loadFullSnapshot(ctx);
    const aiTimetableReply = runDeterministicLifeAiQuery("What classes do I have today?", snap);
    expect(aiTimetableReply.toolsUsed.some((t) => t.tool === "get_upcoming_events")).toBe(true);
    expect(aiTimetableReply.answer).toMatch(/Class Timetable|UE23CS302/i);

    // Unauthenticated isolation check
    mockCookies.clear();
    const unauthGet = await importPost(
      new Request("http://localhost/api/academics/import", {
        method: "POST",
        body: JSON.stringify({ kind: "preview", documents: [] }),
      })
    );
    expect(unauthGet.status).toBe(401);
  });

  it("persists imported timetable across cold serverless containers via compressed demo sync cookie and supports replace_future, holidays & series scopes", async () => {
    const store = getDemoStore();
    const semId = store.semesters[0].id;
    const today = new Date();
    const endDay = new Date(today.getTime() + 28 * 86400_000);
    const startStr = today.toISOString().slice(0, 10);
    const endStr = endDay.toISOString().slice(0, 10);

    // Ensure one weekday falls within [startStr..endStr] by committing both Monday (1) and Thursday (4)
    const commitRes = await (
      await importPost(
        new Request("http://localhost/api/academics/import", {
          method: "POST",
          body: JSON.stringify({
            kind: "commit",
            userAuthorizedImport: true,
            targetSemesterId: semId,
            semesterStart: startStr,
            semesterEnd: endStr,
            importMode: "merge",
            docTypes: ["my_courses", "timetable"],
            courses: [
              {
                courseCode: "UE24CS401",
                courseTitle: "Distributed Systems",
                courseType: "CC",
                enrollmentStatus: "Enrolled",
                credits: 4,
                gradingScheme: "standard",
                hasLab: false,
                include: true,
              },
            ],
            timetableSlots: [
              {
                slotKey: "sem-5:Monday:09:00-10:00",
                weekday: "Monday",
                weekdayIndex: 1,
                startTime: "09:00",
                endTime: "10:00",
                courseCode: "UE24CS401",
                courseTitle: "Distributed Systems",
                classType: "lecture",
                facultyNames: ["Dr. Rao"],
                location: "MRD-201",
                include: true,
              },
              {
                slotKey: "sem-5:Thursday:11:30-12:30",
                weekday: "Thursday",
                weekdayIndex: 4,
                startTime: "11:30",
                endTime: "12:30",
                courseCode: "UE24CS401",
                courseTitle: "Distributed Systems",
                classType: "lab",
                facultyNames: ["Prof. Anita"],
                location: "Lab-3",
                include: true,
              },
            ],
          }),
        })
      )
    ).json();

    expect(commitRes.ok).toBe(true);
    expect(commitRes.data.summary.classesDetected).toBe(2);
    expect(commitRes.data.summary.classesScheduled).toBe(2);
    expect(commitRes.data.summary.weeklyOccurrences).toBe(2);
    expect(commitRes.data.summary.totalOccurrences).toBeGreaterThanOrEqual(4);

    // Sync cookie must be set and bounded safely under 3800 chars
    const sid = mockCookies.get(DEMO_SESSION_COOKIE_NAME);
    const syncCookie = mockCookies.get(DEMO_SYNC_COOKIE_NAME);
    expect(sid).toBeTruthy();
    expect(syncCookie).toBeTruthy();
    expect((syncCookie || "").length).toBeLessThan(3800);

    // Simulate a cold Vercel serverless container (wipe in-memory demo stores, retain only HTTP cookies)
    resetDemoStore(sid);
    resetDemoStore();

    const [dashJson, acadJson, timeJson, searchJson, notifJson, icsText] = await Promise.all([
      (await dashboardGet()).json(),
      (await academicsGet()).json(),
      (await timeGet()).json(),
      (await searchGet(new Request("http://localhost/api/search?q=UE24CS401"))).json(),
      (await notificationsGet()).json(),
      (await icsGet()).text(),
    ]);

    expect(dashJson.ok).toBe(true);
    expect(dashJson.data.timetableSnapshot.hasTimetableImported).toBe(true);
    expect(dashJson.data.timetableSnapshot.totalOccurrences).toBeGreaterThanOrEqual(4);
    expect(acadJson.data.timetableSnapshot.totalOccurrences).toBe(
      dashJson.data.timetableSnapshot.totalOccurrences
    );
    expect(timeJson.data.timetableSnapshot.totalOccurrences).toBe(
      dashJson.data.timetableSnapshot.totalOccurrences
    );
    expect(notifJson.ok).toBe(true);
    expect(icsText).toContain("UE24CS401");

    const groupedClass = searchJson.data.results.find(
      (r: { module: string; title: string }) =>
        r.module === "AcademicOS Class" && /UE24CS401/i.test(r.title)
    );
    expect(groupedClass).toBeDefined();

    // Update series location across all occurrences
    const targetSlot = acadJson.data.timetableSnapshot.weeklySlots[0];
    expect(targetSlot).toBeDefined();
    const seriesUpdateRes = await timePost(
      new Request("http://localhost/api/time", {
        method: "POST",
        body: JSON.stringify({
          kind: "update_event",
          id: targetSlot.representativeEvent.id,
          scope: "series",
          location: "B-Block 402",
        }),
      })
    );
    expect(seriesUpdateRes.status).toBe(200);
    const afterSeriesTime = await (await timeGet()).json();
    const matchingSeriesEvents = afterSeriesTime.data.calendarEvents.filter(
      (e: { timetable_slot_key?: string | null }) =>
        e.timetable_slot_key === targetSlot.slotKey
    );
    expect(matchingSeriesEvents.length).toBeGreaterThan(0);
    expect(
      matchingSeriesEvents.every((e: { location?: string }) => e.location === "B-Block 402")
    ).toBe(true);

    // Replace future slots cleanly when re-importing with importMode: "replace_future"
    const replaceRes = await (
      await importPost(
        new Request("http://localhost/api/academics/import", {
          method: "POST",
          body: JSON.stringify({
            kind: "commit",
            userAuthorizedImport: true,
            targetSemesterId: semId,
            semesterStart: startStr,
            semesterEnd: endStr,
            importMode: "replace_future",
            docTypes: ["timetable"],
            courses: [],
            timetableSlots: [
              {
                slotKey: "sem-5:Wednesday:14:00-15:00",
                weekday: "Wednesday",
                weekdayIndex: 3,
                startTime: "14:00",
                endTime: "15:00",
                courseCode: "UE24CS401",
                courseTitle: "Distributed Systems",
                classType: "lecture",
                facultyNames: ["Dr. Rao"],
                location: "MRD-201",
                include: true,
              },
            ],
          }),
        })
      )
    ).json();
    expect(replaceRes.ok).toBe(true);
    const postReplaceTime = await (await timeGet()).json();
    const hasWed = postReplaceTime.data.calendarEvents.some(
      (e: { timetable_slot_key?: string | null }) =>
        e.timetable_slot_key === "sem-5:Wednesday:14:00-15:00"
    );
    expect(hasWed).toBe(true);
  });

  it("P0/P1/P2 exact four-slot timetable preserves precise times across cold containers, rejects invalid times/dates, separates adjacent vs overlapping conflicts, and answers LifeAI date-specific queries", async () => {
    const store = getDemoStore(mockCookies.get(DEMO_SESSION_COOKIE_NAME));
    const semId = store.semesters[0].id;

    // 1. Server validation rejects invalid slot times (end <= start) and invalid semester dates
    const badTimeRes = await importPost(
      new Request("http://localhost/api/academics/import", {
        method: "POST",
        body: JSON.stringify({
          kind: "commit",
          userAuthorizedImport: true,
          targetSemesterId: semId,
          semesterStart: "2026-12-01",
          semesterEnd: "2026-12-31",
          docTypes: ["timetable"],
          timetableSlots: [
            {
              slotKey: "sem-5:Wednesday:13:15-02:15",
              weekday: "Wednesday",
              weekdayIndex: 3,
              startTime: "13:15",
              endTime: "02:15",
              courseCode: "UE24EC351A",
              courseTitle: "Computer Communication Networks",
              include: true,
            },
          ],
        }),
      })
    );
    expect(badTimeRes.status).toBe(400);

    const badSemDatesRes = await importPost(
      new Request("http://localhost/api/academics/import", {
        method: "POST",
        body: JSON.stringify({
          kind: "commit",
          userAuthorizedImport: true,
          targetSemesterId: semId,
          semesterStart: "2026-12-31",
          semesterEnd: "2026-12-01",
          docTypes: ["timetable"],
          timetableSlots: [
            {
              slotKey: "sem-5:Wednesday:08:00-09:00",
              weekday: "Wednesday",
              weekdayIndex: 3,
              startTime: "08:00",
              endTime: "09:00",
              courseCode: "UE23CS301",
              courseTitle: "Operating Systems",
              include: true,
            },
          ],
        }),
      })
    );
    expect(badSemDatesRes.status).toBe(400);

    // 2. Commit the EXACT 4-slot regression timetable:
    //    Wednesday: 08:00-09:00 Operating Systems, 09:00-10:00 Computer Networks
    //    Thursday:  08:00-09:00 Database Management Systems, 10:30-11:30 Machine Learning Lab
    const commitRes = await (
      await importPost(
        new Request("http://localhost/api/academics/import", {
          method: "POST",
          body: JSON.stringify({
            kind: "commit",
            userAuthorizedImport: true,
            targetSemesterId: semId,
            semesterStart: "2026-12-01",
            semesterEnd: "2026-12-31",
            importMode: "replace_future",
            docTypes: ["my_courses", "timetable"],
            courses: [
              { courseCode: "CS301", courseTitle: "Operating Systems", credits: 4, include: true },
              { courseCode: "CS302", courseTitle: "Computer Networks", credits: 4, include: true },
              { courseCode: "CS303", courseTitle: "Database Management Systems", credits: 4, include: true },
              { courseCode: "CS304L", courseTitle: "Machine Learning Lab", credits: 2, hasLab: true, include: true },
            ],
            timetableSlots: [
              {
                slotKey: "sem-5:Wednesday:08:00-09:00",
                weekday: "Wednesday",
                weekdayIndex: 3,
                startTime: "08:00",
                endTime: "09:00",
                courseCode: "CS301",
                courseTitle: "Operating Systems",
                classType: "lecture",
                facultyNames: [],
                location: "MRD-101",
                include: true,
              },
              {
                slotKey: "sem-5:Wednesday:09:00-10:00",
                weekday: "Wednesday",
                weekdayIndex: 3,
                startTime: "09:00",
                endTime: "10:00",
                courseCode: "CS302",
                courseTitle: "Computer Networks",
                classType: "lecture",
                facultyNames: [],
                location: "MRD-102",
                include: true,
              },
              {
                slotKey: "sem-5:Thursday:08:00-09:00",
                weekday: "Thursday",
                weekdayIndex: 4,
                startTime: "08:00",
                endTime: "09:00",
                courseCode: "CS303",
                courseTitle: "Database Management Systems",
                classType: "lecture",
                facultyNames: [],
                location: "MRD-201",
                include: true,
              },
              {
                slotKey: "sem-5:Thursday:10:30-11:30",
                weekday: "Thursday",
                weekdayIndex: 4,
                startTime: "10:30",
                endTime: "11:30",
                courseCode: "CS304L",
                courseTitle: "Machine Learning Lab",
                classType: "lab",
                facultyNames: [],
                location: "AI-Lab-2",
                include: true,
              },
            ],
          }),
        })
      )
    ).json();
    expect(commitRes.ok).toBe(true);

    // 3. Simulate cold serverless container reload with only cookies
    const sid = mockCookies.get(DEMO_SESSION_COOKIE_NAME);
    resetDemoStore(sid);
    resetDemoStore();

    const [dashJson, acadJson, timeJson, icsText] = await Promise.all([
      (await dashboardGet()).json(),
      (await academicsGet()).json(),
      (await timeGet()).json(),
      (await icsGet()).text(),
    ]);

    const slots = acadJson.data.timetableSnapshot.weeklySlots as Array<{
      weekday: string;
      courseCode: string;
      startTime24: string;
      endTime24: string;
      classType: string;
    }>;

    expect(slots).toHaveLength(4);
    expect(slots.find((s) => s.courseCode === "CS301")).toMatchObject({
      weekday: "Wednesday",
      startTime24: "08:00",
      endTime24: "09:00",
    });
    expect(slots.find((s) => s.courseCode === "CS302")).toMatchObject({
      weekday: "Wednesday",
      startTime24: "09:00",
      endTime24: "10:00",
    });
    expect(slots.find((s) => s.courseCode === "CS303")).toMatchObject({
      weekday: "Thursday",
      startTime24: "08:00",
      endTime24: "09:00",
    });
    expect(slots.find((s) => s.courseCode === "CS304L")).toMatchObject({
      weekday: "Thursday",
      startTime24: "10:30",
      endTime24: "11:30",
      classType: "lab",
    });

    // Adjacent 08:00-09:00 + 09:00-10:00 MUST NOT produce false class-vs-class overlapping conflicts!
    const dashConflicts = dashJson.data.timetableSnapshot.conflicts as Array<{
      a: string;
      b: string;
      aKey: string;
      bKey: string;
    }>;
    const classVsClassConflicts = dashConflicts.filter(
      (c) => c.aKey.startsWith("sem-") && c.bKey.startsWith("sem-")
    );
    expect(classVsClassConflicts).toHaveLength(0);
    expect(dashConflicts.some((c) => c.a.includes("CS301") && c.b.includes("CS302"))).toBe(false);
    expect(timeJson.data.timetableSnapshot.overlappingPairCount).toBe(
      dashJson.data.timetableSnapshot.overlappingPairCount
    );
    expect(icsText).toContain("CS304L");

    // 4. Verify LifeAI date/intent resolution queries against verified snapshot
    const ctx = await requireAuthContext("ai:post");
    const snap = await loadFullSnapshot(ctx);

    const tomorrowReply = runDeterministicLifeAiQuery("What classes do I have tomorrow?", snap);
    expect(tomorrowReply.answer).toMatch(/Class Timetable for Tomorrow/i);
    expect(tomorrowReply.answer).not.toMatch(/Today's Class Timetable/i);

    const labReply = runDeterministicLifeAiQuery("When is my next lab?", snap);
    expect(labReply.answer).toMatch(/Machine Learning Lab/i);

    const freeWeekReply = runDeterministicLifeAiQuery("When am I free this week?", snap);
    expect(freeWeekReply.answer).toMatch(/Free Periods \(This Week/i);

    // Clean class-only snapshot has 0 overlapping classes
    const cleanSnap = {
      ...snap,
      calendarEvents: snap.calendarEvents.filter((e) => e.source === "smart_import"),
    };
    const overlapReply = runDeterministicLifeAiQuery("Do I have overlapping classes?", cleanSnap);
    expect(overlapReply.answer).toMatch(/0 overlapping classes/i);

    const examReply = runDeterministicLifeAiQuery("When is my next examination?", snap);
    expect(examReply.answer).toMatch(/Next Examination/i);
  });
});
