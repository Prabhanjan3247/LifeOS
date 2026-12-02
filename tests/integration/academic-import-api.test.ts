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
import { POST as timePost } from "@/app/api/time/route";
import { runDeterministicLifeAiQuery } from "@/lib/ai/tools";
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
    expect(
      store.calendarEvents.filter((e) => e.source !== "smart_import").length
    ).toBe(personalEventCountBefore);

    const nowIso = new Date().toISOString();
    const wedClass = store.calendarEvents.find(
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
    expect(store.calendarEvents.find((e) => e.id === wedClass!.id)?.is_cancelled).toBe(true);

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
});
