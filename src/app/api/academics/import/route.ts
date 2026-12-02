import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ApiError, handleApiError, ok } from "@/lib/api/http";
import { normalizeCourseCode } from "@/lib/academic-import/classify";
import {
  buildAcademicImportPreview,
  expandWeeklyTimetableEvents,
} from "@/lib/academic-import/reconcile";
import {
  detectTimetableSlotOverlaps,
  validateAssessmentMarksInput,
  validateAttendanceInput,
  validateSemesterDateRange,
  validateTimetableSlotInput,
} from "@/lib/academic-import/validation";
import { persistDemoSyncCookie, requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { getProfile, listTable, recordAuditLog } from "@/lib/data/repository";
import { isTimetableClassEvent } from "@/lib/data/timetable";
import { getSuggestedTemplateForCourse } from "@/lib/domain/academic";
import { formatDateKeyInTz, toDateTimeLocalInput, zonedDateTimeToUtcIso } from "@/lib/utils";

export const dynamic = "force-dynamic";
import type {
  AcademicImportHistoryItem,
  Assessment,
  CalendarEvent,
  Course,
  CourseAttendanceSnapshot,
  Semester,
  TaskItem,
} from "@/types/lifeos";

const OcrWordSchema = z.object({
  text: z.string(),
  confidence: z.number().default(90),
  bbox: z.object({
    x0: z.number(),
    y0: z.number(),
    x1: z.number(),
    y1: z.number(),
  }),
});

function assertDbOk(res: { error?: { message: string } | null } | null | undefined, action: string) {
  if (res?.error) {
    throw new ApiError(500, "DATABASE_WRITE_FAILED", `${action} failed: ${res.error.message}`);
  }
}

const PreviewDocSchema = z.object({
  fileId: z.string().min(1),
  fileName: z.string().min(1).max(200),
  mimeType: z.string().max(120).default("image/png"),
  sizeBytes: z.number().optional(),
  extractedText: z.string().max(120_000),
  words: z.array(OcrWordSchema).max(6000).optional(),
  tableGrid: z
    .object({
      headers: z.array(z.string()),
      rows: z.array(z.object({ weekday: z.string(), cells: z.array(z.string()) })),
    })
    .optional(),
  overallConfidence: z.number().min(0).max(100).optional(),
  isCroppedHint: z.boolean().optional(),
  screenshotDateHint: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  forcedDocType: z
    .enum(["my_courses", "timetable", "my_attendance", "results", "exam_timetable", "unknown"])
    .optional(),
});

const PreviewRequestSchema = z.object({
  kind: z.literal("preview"),
  targetSemesterId: z.string().optional(),
  documents: z.array(PreviewDocSchema).min(1).max(15),
});

const CommitCourseSchema = z.object({
  courseCode: z.string().min(1).max(30),
  courseTitle: z.string().min(1).max(150),
  courseType: z.string().max(20).default("CC"),
  enrollmentStatus: z.string().max(30).default("Enrolled"),
  credits: z.number().positive().max(20),
  gradingScheme: z.enum(["standard", "five_credit_lab"]).default("standard"),
  hasLab: z.boolean().default(false),
  include: z.boolean().default(true),
});

const CommitTimetableSlotSchema = z.object({
  slotKey: z.string().min(1),
  weekday: z.enum(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]),
  weekdayIndex: z.number().int().min(0).max(6),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  courseCode: z.string().min(1).max(30),
  courseTitle: z.string().min(1).max(150),
  classType: z.enum(["lecture", "lab", "tutorial", "elective"]).default("lecture"),
  facultyNames: z.array(z.string()).default([]),
  location: z.string().max(100).default(""),
  include: z.boolean().default(true),
});

const CommitAttendanceSchema = z.object({
  courseCode: z.string().min(1).max(30),
  courseName: z.string().max(150).default(""),
  attended: z.number().int().min(0),
  conducted: z.number().int().min(0),
  portalReportedPct: z.number().min(0).max(100).nullable().optional(),
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  confirmOlderOverwrite: z.boolean().optional(),
  include: z.boolean().default(true),
});

const CommitResultSchema = z.object({
  courseCode: z.string().min(1).max(30),
  courseName: z.string().max(150).default(""),
  assessmentLabel: z.string().min(1).max(80),
  kind: z.enum(["isa", "esa", "assignment", "lab", "final_isa", "grade", "sgpa", "cgpa"]),
  obtainedMarks: z.number().min(0).nullable(),
  maxMarks: z.number().positive().nullable(),
  status: z.enum(["published", "unavailable", "provisional", "placeholder"]),
  resultSource: z.enum(["final", "provisional"]),
  confirmOverwriteFinal: z.boolean().optional(),
  confirmZeroScore: z.boolean().optional(),
  include: z.boolean().default(true),
});

const CommitExamSchema = z.object({
  examTitle: z.string().min(1).max(150),
  courseCode: z.string().min(1).max(30),
  courseName: z.string().max(150).default(""),
  examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^\d{2}:\d{2}$/).default("09:30"),
  endTime: z.string().regex(/^\d{2}:\d{2}$/).default("12:30"),
  venue: z.string().max(100).default(""),
  examType: z.string().max(40).default("ESA"),
  createRevisionTask: z.boolean().default(true),
  include: z.boolean().default(true),
});

const CommitRequestSchema = z.object({
  kind: z.literal("commit"),
  userAuthorizedImport: z.boolean(),
  detectedSemesterNumber: z.number().int().min(1).max(12).nullable().optional(),
  allowCrossSemesterImport: z.boolean().optional(),
  targetSemesterId: z.string().optional(),
  createSemesterNumber: z.number().int().min(1).max(12).optional(),
  createSemesterName: z.string().max(80).optional(),
  semesterStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  semesterEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  importMode: z.enum(["merge", "replace_future"]).default("merge"),
  confirmedRemovedSlotKeys: z.array(z.string()).default([]),
  electiveConflictsCount: z.number().int().min(0).optional(),
  skippedElectivesCount: z.number().int().min(0).optional(),
  classesDetectedCount: z.number().int().min(0).optional(),
  docTypes: z.array(z.string()).default([]),
  courses: z.array(CommitCourseSchema).default([]),
  timetableSlots: z.array(CommitTimetableSlotSchema).default([]),
  attendance: z.array(CommitAttendanceSchema).default([]),
  results: z.array(CommitResultSchema).default([]),
  exams: z.array(CommitExamSchema).default([]),
});

const UndoRequestSchema = z.object({
  kind: z.literal("undo"),
  importId: z.string().min(1),
});

const PostSchema = z.discriminatedUnion("kind", [
  PreviewRequestSchema,
  CommitRequestSchema,
  UndoRequestSchema,
]);

export async function GET() {
  try {
    const ctx = await requireAuthContext("academics_import:get");
    const [semesters, courses, calendarEvents, snapshots, history] = await Promise.all([
      listTable<Semester>(ctx, "semesters", (s) => s.semesters, { column: "term_number", ascending: false }),
      listTable<Course>(ctx, "courses", (s) => s.courses),
      listTable<CalendarEvent>(ctx, "calendar_events", (s) => s.calendarEvents, {
        column: "start_at",
        ascending: true,
      }),
      listTable<CourseAttendanceSnapshot>(
        ctx,
        "course_attendance_snapshots",
        (s) => s.courseAttendanceSnapshots ?? [],
        { column: "effective_date", ascending: false }
      ).catch(() => []),
      listTable<AcademicImportHistoryItem>(
        ctx,
        "academic_import_history",
        (s) => s.academicImportHistory ?? [],
        { column: "created_at", ascending: false }
      ).catch(() => []),
    ]);

    return ok({
      semesters,
      courses,
      importedEvents: calendarEvents.filter((e) => e.source === "smart_import"),
      snapshots,
      history,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireAuthContext("academics_import:post");
    const body = PostSchema.parse(await req.json());
    const profile = await getProfile(ctx);
    const timezone = profile.timezone || "Asia/Kolkata";

    const [semesters, courses, assessments, snapshots, calendarEvents] = await Promise.all([
      listTable<Semester>(ctx, "semesters", (s) => s.semesters),
      listTable<Course>(ctx, "courses", (s) => s.courses),
      listTable<Assessment>(ctx, "assessments", (s) => s.assessments),
      listTable<CourseAttendanceSnapshot>(
        ctx,
        "course_attendance_snapshots",
        (s) => s.courseAttendanceSnapshots ?? []
      ).catch(() => []),
      listTable<CalendarEvent>(ctx, "calendar_events", (s) => s.calendarEvents),
    ]);

    if (body.kind === "preview") {
      const targetSem =
        (body.targetSemesterId
          ? semesters.find((s) => s.id === body.targetSemesterId)
          : undefined) ??
        semesters.find((s) => s.is_current) ??
        semesters[0];

      const preview = buildAcademicImportPreview(body.documents, {
        targetSemesterId: targetSem?.id ?? "",
        semesters,
        courses,
        assessments,
        attendanceSnapshots: snapshots,
        calendarEvents,
      });
      return ok({ preview });
    }

    if (body.kind === "undo") {
      const historyList = await listTable<AcademicImportHistoryItem>(
        ctx,
        "academic_import_history",
        (s) => s.academicImportHistory ?? []
      ).catch(() => []);
      const entry = historyList.find((h) => h.id === body.importId);
      if (!entry) throw new ApiError(404, "NOT_FOUND", "Import history entry not found.");
      if (entry.undone_at) {
        throw new ApiError(409, "ALREADY_UNDONE", "This import was already undone.");
      }

      const snap = entry.undo_snapshot as {
        createdCourseIds?: string[];
        createdAssessmentIds?: string[];
        previousAssessments?: Array<{ id: string; obtained_marks: number | null; status: Assessment["status"] }>;
        createdSnapshotIds?: string[];
        createdEventIds?: string[];
        createdTaskIds?: string[];
      };

      const skippedDueToManualEdit: string[] = [];

      if (ctx.isDemo || !ctx.supabase) {
        const store = getDemoStore(ctx);
        // Revert newly created events, tasks, snapshots, courses, assessments safely
        if (snap.createdEventIds?.length) {
          const evSet = new Set(snap.createdEventIds);
          store.calendarEvents = store.calendarEvents.filter((e) => !evSet.has(e.id));
        }
        if (snap.createdTaskIds?.length) {
          const taskSet = new Set(snap.createdTaskIds);
          store.tasks = store.tasks.filter((t) => !taskSet.has(t.id));
        }
        if (snap.createdSnapshotIds?.length) {
          const snapSet = new Set(snap.createdSnapshotIds);
          store.courseAttendanceSnapshots = store.courseAttendanceSnapshots.filter(
            (s) => !snapSet.has(s.id)
          );
        }
        if (snap.createdAssessmentIds?.length) {
          const aSet = new Set(snap.createdAssessmentIds);
          store.assessments = store.assessments.filter((a) => !aSet.has(a.id));
        }
        for (const prevA of snap.previousAssessments ?? []) {
          const cur = store.assessments.find((a) => a.id === prevA.id);
          if (cur) {
            cur.obtained_marks = prevA.obtained_marks;
            cur.status = prevA.status;
          }
        }
        if (snap.createdCourseIds?.length) {
          const cSet = new Set(snap.createdCourseIds);
          // Do not delete a course if assessments/attendance exist from outside import
          const protectedIds = new Set(
            store.attendanceRecords.map((r) => r.course_id)
          );
          const removable = store.courses.filter(
            (c) => cSet.has(c.id) && !protectedIds.has(c.id)
          );
          for (const r of store.courses.filter((c) => cSet.has(c.id) && protectedIds.has(c.id))) {
            skippedDueToManualEdit.push(`Preserved ${r.code} (has manual attendance logs).`);
          }
          const removeSet = new Set(removable.map((c) => c.id));
          store.courses = store.courses.filter((c) => !removeSet.has(c.id));
        }
        entry.undone_at = new Date().toISOString();
      } else {
        if (snap.createdEventIds?.length) {
          await ctx.supabase.from("calendar_events").delete().in("id", snap.createdEventIds).eq("user_id", ctx.userId);
        }
        if (snap.createdTaskIds?.length) {
          await ctx.supabase.from("tasks").delete().in("id", snap.createdTaskIds).eq("user_id", ctx.userId);
        }
        if (snap.createdSnapshotIds?.length) {
          await ctx.supabase
            .from("course_attendance_snapshots")
            .delete()
            .in("id", snap.createdSnapshotIds)
            .eq("user_id", ctx.userId);
        }
        if (snap.createdAssessmentIds?.length) {
          await ctx.supabase.from("assessments").delete().in("id", snap.createdAssessmentIds).eq("user_id", ctx.userId);
        }
        for (const prevA of snap.previousAssessments ?? []) {
          await ctx.supabase
            .from("assessments")
            .update({ obtained_marks: prevA.obtained_marks, status: prevA.status })
            .eq("id", prevA.id)
            .eq("user_id", ctx.userId);
        }
        if (snap.createdCourseIds?.length) {
          await ctx.supabase.from("courses").delete().in("id", snap.createdCourseIds).eq("user_id", ctx.userId);
        }
        await ctx.supabase
          .from("academic_import_history")
          .update({ undone_at: new Date().toISOString() })
          .eq("id", entry.id)
          .eq("user_id", ctx.userId);
      }

      await recordAuditLog(ctx, {
        action: "academic.smart_import_undone",
        entity_type: "academic_import_history",
        entity_id: entry.id,
      });

      await persistDemoSyncCookie(ctx);
      return ok({ undone: true, skippedDueToManualEdit });
    }

    // COMMIT FLOW
    if (!body.userAuthorizedImport) {
      throw new ApiError(
        400,
        "IMPORT_NOT_AUTHORIZED",
        "Confirm that you are authorized to import these personal academic records before saving."
      );
    }

    // Resolve or create target semester
    let targetSem = body.targetSemesterId
      ? semesters.find((s) => s.id === body.targetSemesterId)
      : undefined;
    if (!targetSem && body.createSemesterNumber) {
      const existingByNum = semesters.find((s) => s.term_number === body.createSemesterNumber);
      if (existingByNum) {
        targetSem = existingByNum;
      } else {
        const newSem: Semester = {
          id: crypto.randomUUID(),
          user_id: ctx.userId,
          name: body.createSemesterName || `Semester ${body.createSemesterNumber}`,
          term_number: body.createSemesterNumber,
          start_date: body.semesterStart ?? null,
          end_date: body.semesterEnd ?? null,
          is_current: semesters.length === 0,
        };
        if (ctx.isDemo || !ctx.supabase) {
          getDemoStore(ctx).semesters.push(newSem);
        } else {
          await ctx.supabase.from("semesters").insert(newSem);
        }
        targetSem = newSem;
      }
    }
    if (!targetSem) {
      targetSem = semesters.find((s) => s.is_current) ?? semesters[0];
    }
    if (!targetSem) {
      throw new ApiError(400, "SEMESTER_REQUIRED", "Select or create a target semester first.");
    }

    if (
      body.detectedSemesterNumber !== null &&
      body.detectedSemesterNumber !== undefined &&
      body.detectedSemesterNumber !== targetSem.term_number &&
      !body.allowCrossSemesterImport
    ) {
      throw new ApiError(
        400,
        "CROSS_SEMESTER_MISMATCH",
        `Detected Semester ${body.detectedSemesterNumber} in screenshot does not match target ${targetSem.name} (Semester ${targetSem.term_number}). Confirm cross-semester import or switch target semester.`
      );
    }

    // Strict upfront validation BEFORE any database mutations!
    for (const att of body.attendance.filter((a) => a.include)) {
      const check = validateAttendanceInput({
        attended: att.attended,
        conducted: att.conducted,
        effectiveDate: att.effectiveDate,
        effectiveDateConfirmed: true,
      });
      if (!check.valid && check.blockingError) {
        throw new ApiError(400, "INVALID_ATTENDANCE", `${att.courseCode}: ${check.blockingError}`);
      }
    }

    for (const r of body.results.filter((x) => x.include)) {
      const matchedCourse = courses.find(
        (c) =>
          c.semester_id === targetSem!.id &&
          normalizeCourseCode(c.code) === normalizeCourseCode(r.courseCode)
      );
      const matchedAss = matchedCourse
        ? assessments.find(
            (a) =>
              a.course_id === matchedCourse.id &&
              a.title.toLowerCase().includes(r.assessmentLabel.toLowerCase())
          )
        : undefined;
      const effectiveMax = r.maxMarks ?? matchedAss?.max_marks ?? null;
      const check = validateAssessmentMarksInput({
        obtainedMarks: r.obtainedMarks,
        maxMarks: effectiveMax,
        status: r.status,
        include: true,
      });
      if (!check.valid && check.blockingError) {
        throw new ApiError(
          400,
          "INVALID_MARKS",
          `${r.courseCode} ${r.assessmentLabel}: ${check.blockingError}`
        );
      }
    }

    const activeTimetableSlots = body.timetableSlots.filter((s) => s.include);
    if (activeTimetableSlots.length > 0) {
      if (!body.semesterStart || !body.semesterEnd) {
        throw new ApiError(
          400,
          "SEMESTER_DATES_REQUIRED",
          "Confirm Semester Start Date and End Date before creating weekly timetable events."
        );
      }
      const dateErr = validateSemesterDateRange(body.semesterStart, body.semesterEnd);
      if (dateErr) throw new ApiError(400, "INVALID_SEMESTER_DATES", dateErr);
      for (const slot of activeTimetableSlots) {
        const slotCheck = validateTimetableSlotInput(slot);
        if (!slotCheck.valid && slotCheck.blockingError) {
          throw new ApiError(400, "INVALID_TIMETABLE_SLOT", slotCheck.blockingError);
        }
      }
      const overlaps = detectTimetableSlotOverlaps(activeTimetableSlots);
      if (overlaps.size > 0) {
        const firstIdx = Array.from(overlaps)[0];
        const s = activeTimetableSlots[firstIdx];
        throw new ApiError(
          400,
          "TIMETABLE_CONFLICT",
          `Overlapping timetable slots detected on ${s.weekday} around ${s.startTime}–${s.endTime}.`
        );
      }
    }

    const undoSnapshot: {
      createdCourseIds: string[];
      createdAssessmentIds: string[];
      previousAssessments: Array<{ id: string; obtained_marks: number | null; status: Assessment["status"] }>;
      createdSnapshotIds: string[];
      createdEventIds: string[];
      createdTaskIds: string[];
    } = {
      createdCourseIds: [],
      createdAssessmentIds: [],
      previousAssessments: [],
      createdSnapshotIds: [],
      createdEventIds: [],
      createdTaskIds: [],
    };

    const summary = {
      coursesAdded: 0,
      coursesUpdated: 0,
      coursesMatched: 0,
      attendanceUpdated: 0,
      resultsImported: 0,
      timetableEventsCreated: 0,
      timetableEventsRemoved: 0,
      classesDetected: body.classesDetectedCount ?? body.timetableSlots.length,
      classesScheduled: body.timetableSlots.filter((s) => s.include).length,
      classesImported: 0,
      classesUpdated: 0,
      unmatchedCourses: body.timetableSlots.filter((s) => !s.include).length,
      skippedElectives: body.skippedElectivesCount ?? 0,
      electiveConflicts: body.electiveConflictsCount ?? 0,
      skippedSlots: body.timetableSlots.filter((s) => !s.include).length,
      duplicatesSkipped: 0,
      weeklyOccurrences: 0,
      totalOccurrences: 0,
      verifiedPersistedEvents: 0,
      examsCreated: 0,
      unchangedSkipped: 0,
      warnings: [] as string[],
    };

    // Mutable local working map of semester courses so Steps 2..5 match newly created courses immediately!
    const workingCourses = courses.filter((c) => c.semester_id === targetSem!.id);
    const findOrMatchCourse = (code: string) =>
      workingCourses.find((c) => normalizeCourseCode(c.code) === normalizeCourseCode(code));

    // STEP 1: Courses (ALWAYS first)
    for (const cInput of body.courses.filter((x) => x.include)) {
      const existing = findOrMatchCourse(cInput.courseCode);
      const hasLab = cInput.gradingScheme === "five_credit_lab" || cInput.hasLab;

      if (existing) {
        const needsUpdate =
          existing.title !== cInput.courseTitle ||
          existing.credits !== cInput.credits ||
          existing.has_lab !== hasLab ||
          (existing.course_type || "") !== cInput.courseType;

        if (!needsUpdate) {
          summary.unchangedSkipped += 1;
          continue;
        }
        if (ctx.isDemo || !ctx.supabase) {
          existing.title = cInput.courseTitle;
          existing.credits = cInput.credits;
          existing.has_lab = hasLab;
          existing.course_type = cInput.courseType;
          existing.enrollment_status = cInput.enrollmentStatus;
        } else {
          await ctx.supabase
            .from("courses")
            .update({
              title: cInput.courseTitle,
              credits: cInput.credits,
              has_lab: hasLab,
              course_type: cInput.courseType,
              enrollment_status: cInput.enrollmentStatus,
            })
            .eq("id", existing.id)
            .eq("user_id", ctx.userId);
        }
        summary.coursesUpdated += 1;
      } else {
        const createdCourse: Course = {
          id: crypto.randomUUID(),
          user_id: ctx.userId,
          semester_id: targetSem.id,
          code: cInput.courseCode.toUpperCase(),
          title: cInput.courseTitle,
          credits: cInput.credits,
          has_lab: hasLab,
          course_type: cInput.courseType,
          enrollment_status: cInput.enrollmentStatus,
          source: "smart_import",
          instructor: "",
          min_attendance_pct: 75,
          syllabus_units: [
            { unit: 1, title: "Unit 1 — Core Foundations", completed: false },
            { unit: 2, title: "Unit 2 — Intermediate Concepts", completed: false },
            { unit: 3, title: "Unit 3 — Applied Systems", completed: false },
            { unit: 4, title: "Unit 4 — Advanced Topics", completed: false },
          ],
        };
        const template = getSuggestedTemplateForCourse(cInput.credits, hasLab);
        const createdAss: Assessment[] = template.map((item) => ({
          id: crypto.randomUUID(),
          user_id: ctx.userId,
          course_id: createdCourse.id,
          title: item.title,
          kind: item.kind,
          max_marks: item.max_marks,
          obtained_marks: null,
          weight_pct: item.weight_pct,
          scaling_group: item.scaling_group ?? null,
          group_weight_pct: item.group_weight_pct ?? null,
          status: "upcoming",
          result_status: "unavailable",
          source: "smart_import",
        }));

        if (ctx.isDemo || !ctx.supabase) {
          const store = getDemoStore(ctx);
          store.courses.push(createdCourse);
          store.assessments.push(...createdAss);
        } else {
          assertDbOk(await ctx.supabase.from("courses").insert(createdCourse), "Insert course");
          if (createdAss.length > 0) {
            assertDbOk(await ctx.supabase.from("assessments").insert(createdAss), "Insert assessments");
          }
        }
        workingCourses.push(createdCourse);
        assessments.push(...createdAss);
        undoSnapshot.createdCourseIds.push(createdCourse.id);
        undoSnapshot.createdAssessmentIds.push(...createdAss.map((a) => a.id));
        summary.coursesAdded += 1;
      }
    }

    // STEP 2: Attendance aggregate baselines (never duplicate identical snapshots)
    for (const att of body.attendance.filter((a) => a.include)) {
      if (att.attended > att.conducted) {
        summary.warnings.push(`Skipped invalid attendance ${att.attended}/${att.conducted} for ${att.courseCode}.`);
        continue;
      }
      const course = findOrMatchCourse(att.courseCode);
      if (!course) {
        summary.warnings.push(`Attendance skipped: course ${att.courseCode} not in target semester.`);
        continue;
      }
      const latest = [...snapshots]
        .filter((s) => s.course_id === course.id)
        .sort((a, b) => b.effective_date.localeCompare(a.effective_date))[0];

      if (latest && att.conducted < latest.conducted_classes && !att.confirmOlderOverwrite) {
        summary.warnings.push(
          `Preserved newer attendance baseline for ${att.courseCode} (${latest.attended_classes}/${latest.conducted_classes} vs uploaded ${att.attended}/${att.conducted}).`
        );
        summary.unchangedSkipped += 1;
        continue;
      }

      if (
        latest &&
        latest.attended_classes === att.attended &&
        latest.conducted_classes === att.conducted
      ) {
        summary.unchangedSkipped += 1;
        continue;
      }

      const calcPct =
        att.conducted > 0 ? Math.round((att.attended / att.conducted) * 10000) / 100 : null;
      const snapRow: CourseAttendanceSnapshot = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        course_id: course.id,
        semester_id: targetSem.id,
        attended_classes: att.attended,
        conducted_classes: att.conducted,
        portal_percentage: att.portalReportedPct ?? null,
        calculated_percentage: calcPct,
        effective_date: att.effectiveDate,
        source: "smart_import",
        notes: "Imported from user-provided portal screenshot",
        created_at: new Date().toISOString(),
      };

      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore(ctx).courseAttendanceSnapshots.push(snapRow);
      } else {
        assertDbOk(
          await ctx.supabase.from("course_attendance_snapshots").insert(snapRow),
          "Insert attendance snapshot"
        );
      }
      undoSnapshot.createdSnapshotIds.push(snapRow.id);
      summary.attendanceUpdated += 1;
    }

    // STEP 3: ISA & ESA Results (never convert NA/TAL/placeholder Final ISA 0 into marks!)
    for (const r of body.results.filter((x) => x.include)) {
      if (
        r.kind === "grade" ||
        r.kind === "sgpa" ||
        r.kind === "cgpa" ||
        r.status === "unavailable" ||
        (r.status === "placeholder" && !r.confirmZeroScore) ||
        r.obtainedMarks === null
      ) {
        summary.unchangedSkipped += 1;
        continue;
      }

      const course = findOrMatchCourse(r.courseCode);
      if (!course) {
        summary.warnings.push(`Result skipped: ${r.courseCode} ${r.assessmentLabel} has no matched course.`);
        continue;
      }

      const existingAss = assessments.find(
        (a) =>
          a.course_id === course.id &&
          a.title.toLowerCase().includes(r.assessmentLabel.toLowerCase())
      );

      if (existingAss) {
        if (
          r.resultSource === "provisional" &&
          existingAss.result_status === "published" &&
          existingAss.obtained_marks !== null &&
          !r.confirmOverwriteFinal
        ) {
          summary.warnings.push(
            `Preserved confirmed final mark for ${course.code} ${r.assessmentLabel} over provisional score.`
          );
          continue;
        }
        if (existingAss.obtained_marks === r.obtainedMarks) {
          summary.unchangedSkipped += 1;
          continue;
        }
        undoSnapshot.previousAssessments.push({
          id: existingAss.id,
          obtained_marks: existingAss.obtained_marks,
          status: existingAss.status,
        });
        const bounded = Math.min(r.obtainedMarks, existingAss.max_marks);
        if (ctx.isDemo || !ctx.supabase) {
          existingAss.obtained_marks = bounded;
          existingAss.status = "completed";
          existingAss.result_status = r.resultSource === "provisional" ? "provisional" : "published";
        } else {
          await ctx.supabase
            .from("assessments")
            .update({
              obtained_marks: bounded,
              status: "completed",
              result_status: r.resultSource === "provisional" ? "provisional" : "published",
            })
            .eq("id", existingAss.id)
            .eq("user_id", ctx.userId);
        }
        summary.resultsImported += 1;
      } else if (r.kind !== "final_isa") {
        // Only auto-create explicit individual assessments (not ambiguous Final ISA which could double count)
        const maxM = r.maxMarks ?? 40;
        const newAss: Assessment = {
          id: crypto.randomUUID(),
          user_id: ctx.userId,
          course_id: course.id,
          title: r.assessmentLabel,
          kind: r.kind,
          max_marks: maxM,
          obtained_marks: Math.min(r.obtainedMarks, maxM),
          weight_pct: r.kind === "esa" ? 50 : r.kind === "assignment" ? 10 : 20,
          status: "completed",
          result_status: r.resultSource === "provisional" ? "provisional" : "published",
          source: "smart_import",
        };
        if (ctx.isDemo || !ctx.supabase) {
          getDemoStore(ctx).assessments.push(newAss);
        } else {
          await ctx.supabase.from("assessments").insert(newAss);
        }
        assessments.push(newAss);
        undoSnapshot.createdAssessmentIds.push(newAss.id);
        summary.resultsImported += 1;
      } else {
        summary.warnings.push(
          `Skipped ${course.code} Final ISA (${r.obtainedMarks}) because course already tracks individual assessments.`
        );
      }
    }

    // STEP 4: Timetable Recurring Events (bounded strictly between semesterStart and semesterEnd)
    const activeSlots = body.timetableSlots.filter((s) => s.include);
    const matchedCourseCodesSet = new Set<string>();
    let workingCalendarEvents = [...calendarEvents];

    if (activeSlots.length > 0) {
      if (!body.semesterStart || !body.semesterEnd) {
        throw new ApiError(
          400,
          "SEMESTER_DATES_REQUIRED",
          "Confirm Semester Start Date and End Date before creating weekly timetable events."
        );
      }
      const semRangeErr = validateSemesterDateRange(body.semesterStart, body.semesterEnd);
      if (semRangeErr) {
        throw new ApiError(400, "INVALID_SEMESTER_DATES", semRangeErr);
      }
      for (const slot of activeSlots) {
        const slotVal = validateTimetableSlotInput({
          weekday: slot.weekday,
          startTime: slot.startTime,
          endTime: slot.endTime,
          courseCode: slot.courseCode,
          courseTitle: slot.courseTitle,
          include: true,
        });
        if (!slotVal.valid) {
          throw new ApiError(
            400,
            "INVALID_TIMETABLE_SLOT",
            `${slot.weekday} ${slot.startTime || "?"}: ${slotVal.blockingError || "Invalid timetable slot."}`
          );
        }
      }

      // Persist confirmed semester date range if target semester lacked start/end dates
      if (targetSem.start_date !== body.semesterStart || targetSem.end_date !== body.semesterEnd) {
        if (ctx.isDemo || !ctx.supabase) {
          targetSem.start_date = body.semesterStart;
          targetSem.end_date = body.semesterEnd;
        } else {
          assertDbOk(
            await ctx.supabase
              .from("semesters")
              .update({ start_date: body.semesterStart, end_date: body.semesterEnd })
              .eq("id", targetSem.id)
              .eq("user_id", ctx.userId),
            "Update semester dates"
          );
        }
      }

      // If user explicitly chose "Replace future timetable slots", remove future non-cancelled
      // imported class slots NOT in the incoming activeSlots (preserving historical/past/personal events).
      if (body.importMode === "replace_future") {
        const incomingKeySet = new Set(activeSlots.map((s) => s.slotKey));
        const nowIso = new Date().toISOString();
        const replaceFutureIds = workingCalendarEvents
          .filter(
            (e) =>
              isTimetableClassEvent(e) &&
              e.timetable_slot_key &&
              !incomingKeySet.has(e.timetable_slot_key) &&
              e.start_at >= nowIso &&
              !e.is_cancelled
          )
          .map((e) => e.id);
        if (replaceFutureIds.length > 0) {
          const rfSet = new Set(replaceFutureIds);
          if (ctx.isDemo || !ctx.supabase) {
            getDemoStore(ctx).calendarEvents = getDemoStore(ctx).calendarEvents.filter(
              (e) => !rfSet.has(e.id)
            );
          } else {
            assertDbOk(
              await ctx.supabase
                .from("calendar_events")
                .delete()
                .in("id", replaceFutureIds)
                .eq("user_id", ctx.userId),
              "Replace future timetable slots"
            );
          }
          workingCalendarEvents = workingCalendarEvents.filter((e) => !rfSet.has(e.id));
          summary.timetableEventsRemoved += replaceFutureIds.length;
        }
      }

      // Remove only explicitly confirmed removed slots
      if (body.confirmedRemovedSlotKeys.length > 0) {
        const remSet = new Set(body.confirmedRemovedSlotKeys);
        const nowIso = new Date().toISOString();
        const toDeleteIds = workingCalendarEvents
          .filter(
            (e) =>
              e.source === "smart_import" &&
              e.timetable_slot_key &&
              remSet.has(e.timetable_slot_key) &&
              e.start_at >= nowIso &&
              !e.is_cancelled
          )
          .map((e) => e.id);
        if (toDeleteIds.length > 0) {
          const delSet = new Set(toDeleteIds);
          if (ctx.isDemo || !ctx.supabase) {
            getDemoStore(ctx).calendarEvents = getDemoStore(ctx).calendarEvents.filter(
              (e) => !delSet.has(e.id)
            );
          } else {
            assertDbOk(
              await ctx.supabase
                .from("calendar_events")
                .delete()
                .in("id", toDeleteIds)
                .eq("user_id", ctx.userId),
              "Delete removed timetable slots"
            );
          }
          workingCalendarEvents = workingCalendarEvents.filter((e) => !delSet.has(e.id));
          summary.timetableEventsRemoved += toDeleteIds.length;
        }
      }

      for (const slot of activeSlots) {
        if (findOrMatchCourse(slot.courseCode)) {
          matchedCourseCodesSet.add(normalizeCourseCode(slot.courseCode));
        }

        const existingForSlot = workingCalendarEvents.filter(
          (e) =>
            e.source === "smart_import" &&
            e.timetable_slot_key === slot.slotKey &&
            !e.is_cancelled
        );
        const expectedTitle = `${slot.courseCode.toUpperCase()} — ${slot.courseTitle}`;
        const expectedFaculty = slot.facultyNames.join(", ").trim();
        const sampleEv = existingForSlot[0];
        const sampleFaculty =
          (sampleEv?.description || "")
            .split("\n")
            .find((l) => l.startsWith("Faculty:"))
            ?.replace("Faculty:", "")
            .trim() || "";

        const sampleStartLocal = sampleEv ? toDateTimeLocalInput(sampleEv.start_at, timezone) : "";
        const sampleEndLocal = sampleEv ? toDateTimeLocalInput(sampleEv.end_at, timezone) : "";
        const sampleStartHm = sampleStartLocal.length >= 16 ? sampleStartLocal.slice(11, 16) : "";
        const sampleEndHm = sampleEndLocal.length >= 16 ? sampleEndLocal.slice(11, 16) : "";
        const expectedTypeTag = `(${(slot.classType || "lecture").toUpperCase()})`;

        const alreadyExactMatch =
          Boolean(sampleEv) &&
          normalizeCourseCode(sampleEv.course_code || "") ===
            normalizeCourseCode(slot.courseCode) &&
          sampleEv.title === expectedTitle &&
          sampleStartHm === slot.startTime &&
          sampleEndHm === slot.endTime &&
          (sampleEv.description || "").includes(expectedTypeTag) &&
          (sampleEv.location || "").trim() === (slot.location || "").trim() &&
          sampleFaculty === expectedFaculty;

        const expanded = expandWeeklyTimetableEvents({
          userId: ctx.userId,
          semesterId: targetSem.id,
          slot: {
            ...slot,
            slotLabel: `${slot.startTime}-${slot.endTime}`,
            candidates: [],
            rawText: "",
            confidence: 1,
            warnings: [],
          },
          courseCode: slot.courseCode.toUpperCase(),
          courseTitle: slot.courseTitle,
          facultyNames: slot.facultyNames,
          location: slot.location,
          semesterStart: body.semesterStart,
          semesterEnd: body.semesterEnd,
          timezone,
        });

        let slotWasUpdated = false;
        if (existingForSlot.length > 0 && !alreadyExactMatch) {
          // Slot details (course, title, faculty, or classroom) changed -> replace future non-cancelled instances cleanly
          const nowIso = new Date().toISOString();
          const replaceIds = existingForSlot
            .filter((e) => e.start_at >= nowIso && !e.is_cancelled)
            .map((e) => e.id);
          if (replaceIds.length > 0) {
            const repSet = new Set(replaceIds);
            if (ctx.isDemo || !ctx.supabase) {
              getDemoStore(ctx).calendarEvents = getDemoStore(ctx).calendarEvents.filter(
                (e) => !repSet.has(e.id)
              );
            } else {
              assertDbOk(
                await ctx.supabase
                  .from("calendar_events")
                  .delete()
                  .in("id", replaceIds)
                  .eq("user_id", ctx.userId),
                "Replace updated timetable slots"
              );
            }
            workingCalendarEvents = workingCalendarEvents.filter((e) => !repSet.has(e.id));
            slotWasUpdated = true;
          }
        }

        // Deduplicate against remaining non-deleted events using local timezone date keys
        const existingSignatures = new Set(
          workingCalendarEvents.map(
            (e) =>
              `${e.source || ""}:${e.timetable_slot_key || ""}:${formatDateKeyInTz(e.start_at, timezone)}`
          )
        );
        const freshEvents = expanded.filter(
          (ev) =>
            !existingSignatures.has(
              `${ev.source}:${ev.timetable_slot_key}:${formatDateKeyInTz(ev.start_at, timezone)}`
            )
        );

        if (freshEvents.length > 0) {
          if (ctx.isDemo || !ctx.supabase) {
            getDemoStore(ctx).calendarEvents.push(...freshEvents);
          } else {
            for (let i = 0; i < freshEvents.length; i += 100) {
              const chunk = freshEvents.slice(i, i + 100);
              assertDbOk(
                await ctx.supabase.from("calendar_events").insert(chunk),
                "Insert timetable calendar events"
              );
            }
          }
          workingCalendarEvents.push(...freshEvents);
          undoSnapshot.createdEventIds.push(...freshEvents.map((e) => e.id));
          summary.timetableEventsCreated += freshEvents.length;
          if (slotWasUpdated) {
            summary.classesUpdated += 1;
          } else {
            summary.classesImported += 1;
          }
        } else if (alreadyExactMatch) {
          summary.unchangedSkipped += 1;
        }
      }

      summary.coursesMatched = matchedCourseCodesSet.size;
    }

    // STEP 5: Exams & Revision Tasks
    for (const ex of body.exams.filter((e) => e.include)) {
      const duplicate = calendarEvents.some(
        (ev) =>
          ev.category === "exam" &&
          normalizeCourseCode(ev.course_code || ev.title) === normalizeCourseCode(ex.courseCode) &&
          ev.start_at.slice(0, 10) === ex.examDate
      );
      if (duplicate) {
        summary.unchangedSkipped += 1;
        continue;
      }

      const startAt = zonedDateTimeToUtcIso(ex.examDate, ex.startTime, timezone);
      const endAt = zonedDateTimeToUtcIso(ex.examDate, ex.endTime, timezone);
      const examEvent: CalendarEvent = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        title: ex.examTitle,
        description: `Imported Exam Schedule • ${ex.courseName} (${ex.examType})`,
        start_at: startAt,
        end_at: endAt,
        all_day: false,
        location: ex.venue,
        category: "exam",
        source: "smart_import",
        semester_id: targetSem.id,
        course_code: ex.courseCode.toUpperCase(),
      };

      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore(ctx).calendarEvents.push(examEvent);
      } else {
        assertDbOk(await ctx.supabase.from("calendar_events").insert(examEvent), "Insert exam event");
      }
      undoSnapshot.createdEventIds.push(examEvent.id);
      summary.examsCreated += 1;

      if (ex.createRevisionTask) {
        const revTask: TaskItem = {
          id: crypto.randomUUID(),
          user_id: ctx.userId,
          title: `Revise ${ex.courseCode} for ${ex.examType}`,
          description: `Generated from imported exam schedule (${ex.examDate})`,
          status: "todo",
          priority: "high",
          due_at: startAt,
          tags: ["exam-prep", ex.courseCode.toUpperCase()],
          created_at: new Date().toISOString(),
        };
        if (ctx.isDemo || !ctx.supabase) {
          getDemoStore(ctx).tasks.push(revTask);
        } else {
          assertDbOk(await ctx.supabase.from("tasks").insert(revTask), "Insert revision task");
        }
        undoSnapshot.createdTaskIds.push(revTask.id);
      }
    }

    // Re-read saved calendar events to guarantee real DB retrieval before reporting success
    const verifiedCalendarEvents = await listTable<CalendarEvent>(
      ctx,
      "calendar_events",
      (s) => s.calendarEvents
    );
    const activeImportedClasses = verifiedCalendarEvents.filter(
      (e) => isTimetableClassEvent(e) && !e.is_cancelled
    );
    summary.verifiedPersistedEvents = activeImportedClasses.length;
    summary.totalOccurrences = activeImportedClasses.length;
    summary.weeklyOccurrences = new Set(
      activeImportedClasses.map((e) => e.timetable_slot_key || e.id)
    ).size;
    summary.duplicatesSkipped = summary.unchangedSkipped;

    const historyRow: AcademicImportHistoryItem = {
      id: crypto.randomUUID(),
      user_id: ctx.userId,
      semester_id: targetSem.id,
      doc_types: body.docTypes,
      summary,
      undo_snapshot: undoSnapshot,
      undone_at: null,
      created_at: new Date().toISOString(),
    };

    if (ctx.isDemo || !ctx.supabase) {
      getDemoStore(ctx).academicImportHistory.unshift(historyRow);
    } else {
      assertDbOk(
        await ctx.supabase.from("academic_import_history").insert(historyRow),
        "Insert import history"
      );
    }

    await persistDemoSyncCookie(ctx);

    try {
      revalidatePath("/academics");
      revalidatePath("/time");
      revalidatePath("/dashboard");
    } catch {
      // ignore outside Next request context (e.g. Vitest)
    }

    await recordAuditLog(ctx, {
      action: "academic.smart_import_committed",
      entity_type: "academic_import_history",
      entity_id: historyRow.id,
      metadata: {
        semesterId: targetSem.id,
        docTypes: body.docTypes,
        coursesAdded: summary.coursesAdded,
        coursesUpdated: summary.coursesUpdated,
        classesImported: summary.classesImported,
        classesUpdated: summary.classesUpdated,
        attendanceUpdated: summary.attendanceUpdated,
        resultsImported: summary.resultsImported,
        timetableEventsCreated: summary.timetableEventsCreated,
        verifiedPersistedEvents: summary.verifiedPersistedEvents,
        examsCreated: summary.examsCreated,
      },
    });

    return ok({ historyEntry: historyRow, summary }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
