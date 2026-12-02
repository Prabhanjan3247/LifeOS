import { z } from "zod";
import { ApiError, handleApiError, ok } from "@/lib/api/http";
import { persistDemoSyncCookie, requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { listTable } from "@/lib/data/repository";
import { getAuthoritativeTimetableSnapshot } from "@/lib/data/timetable";
import {
  computeActualAndProjectedCgpa,
  computeAttendanceStats,
  computeRequiredEsaMarks,
  computeSemesterSgpa,
  DEFAULT_PES_GRADE_BOUNDARIES,
  DEFAULT_PES_STANDARD_TEMPLATE,
  getSuggestedTemplateForCourse,
} from "@/lib/domain/academic";
import type {
  Assessment,
  AttendanceRecord,
  CalendarEvent,
  Course,
  CourseAttendanceSnapshot,
  GradingScheme,
  Semester,
} from "@/types/lifeos";

export const dynamic = "force-dynamic";

const CreateSemesterSchema = z.object({
  kind: z.literal("semester"),
  name: z.string().min(1).max(80),
  term_number: z.number().int().positive(),
  is_current: z.boolean().default(false),
  recorded_sgpa: z.number().min(0).max(10).nullable().optional(),
  recorded_credits: z.number().min(0).max(60).nullable().optional(),
});

const UpdateSemesterSchema = z.object({
  kind: z.literal("update_semester"),
  id: z.string().min(1),
  name: z.string().min(1).max(80).optional(),
  term_number: z.number().int().positive().optional(),
  is_current: z.boolean().optional(),
  recorded_sgpa: z.number().min(0).max(10).nullable().optional(),
  recorded_credits: z.number().min(0).max(60).nullable().optional(),
});

const CreateCourseSchema = z.object({
  kind: z.literal("course"),
  semester_id: z.string().min(1),
  code: z.string().min(1).max(30),
  title: z.string().min(1).max(150),
  credits: z.number().positive().max(20),
  has_lab: z.boolean().optional(),
  instructor: z.string().max(100).default(""),
  min_attendance_pct: z.number().min(0).max(100).default(75),
  apply_pes_template: z.boolean().default(true),
});

const UpdateCourseSchema = z.object({
  kind: z.literal("update_course"),
  id: z.string().min(1),
  code: z.string().min(1).max(30).optional(),
  title: z.string().min(1).max(150).optional(),
  credits: z.number().positive().max(20).optional(),
  has_lab: z.boolean().optional(),
  instructor: z.string().max(100).optional(),
  min_attendance_pct: z.number().min(0).max(100).optional(),
  target_grade: z.string().max(4).optional(),
});

const CreateAssessmentSchema = z.object({
  kind: z.literal("assessment"),
  course_id: z.string().min(1),
  title: z.string().min(1).max(120),
  assessment_kind: z.enum(["isa", "esa", "assignment", "lab", "quiz", "project", "other"]),
  max_marks: z.number().positive(),
  obtained_marks: z.number().min(0).nullable().default(null),
  weight_pct: z.number().min(0).max(100),
  scaling_group: z.string().nullable().optional(),
  group_weight_pct: z.number().min(0).max(100).nullable().optional(),
  due_at: z.string().nullable().optional(),
});

const UpdateAssessmentSchema = z.object({
  kind: z.literal("update_assessment"),
  id: z.string().min(1),
  title: z.string().min(1).max(120).optional(),
  max_marks: z.number().positive().optional(),
  weight_pct: z.number().min(0).max(100).optional(),
  obtained_marks: z.number().min(0).nullable().optional(),
  due_at: z.string().nullable().optional(),
});

const LogAttendanceSchema = z.object({
  kind: z.literal("attendance"),
  course_id: z.string().min(1),
  session_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(["present", "absent", "excused", "cancelled"]),
  topic: z.string().max(120).default(""),
});

const BulkAttendanceSchema = z.object({
  kind: z.literal("bulk_attendance"),
  course_id: z.string().min(1),
  session_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  present_count: z.number().int().min(0).max(50),
  absent_count: z.number().int().min(0).max(50),
  topic: z.string().max(120).default("Bulk logged sessions"),
});

const UpdateAttendanceSchema = z.object({
  kind: z.literal("update_attendance"),
  id: z.string().min(1),
  status: z.enum(["present", "absent", "excused", "cancelled"]).optional(),
  session_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  topic: z.string().max(120).optional(),
  delete: z.boolean().optional(),
});

const UpdateBoundariesSchema = z.object({
  kind: z.literal("update_boundaries"),
  grade_boundaries: z.array(
    z.object({
      grade: z.string().min(1).max(4),
      min_percentage: z.number().min(0).max(100),
      grade_points: z.number().min(0).max(10),
    })
  ),
});

const ToggleUnitSchema = z.object({
  kind: z.literal("toggle_unit"),
  course_id: z.string().min(1),
  unit: z.number().int().positive(),
});

const AcademicsPostSchema = z.discriminatedUnion("kind", [
  CreateSemesterSchema,
  UpdateSemesterSchema,
  CreateCourseSchema,
  UpdateCourseSchema,
  CreateAssessmentSchema,
  UpdateAssessmentSchema,
  LogAttendanceSchema,
  BulkAttendanceSchema,
  UpdateAttendanceSchema,
  UpdateBoundariesSchema,
  ToggleUnitSchema,
]);

export async function GET() {
  try {
    const ctx = await requireAuthContext("academics:get");
    const [gradingSchemes, semesters, courses, assessments, attendanceRecords, snapshots, calendarEvents] =
      await Promise.all([
        listTable<GradingScheme>(ctx, "grading_schemes", (s) => s.gradingSchemes),
        listTable<Semester>(ctx, "semesters", (s) => s.semesters, { column: "term_number", ascending: false }),
        listTable<Course>(ctx, "courses", (s) => s.courses),
        listTable<Assessment>(ctx, "assessments", (s) => s.assessments),
        listTable<AttendanceRecord>(ctx, "attendance_records", (s) => s.attendanceRecords, {
          column: "session_date",
        }),
        listTable<CourseAttendanceSnapshot>(
          ctx,
          "course_attendance_snapshots",
          (s) => s.courseAttendanceSnapshots ?? [],
          { column: "effective_date", ascending: false }
        ).catch(() => []),
        listTable<CalendarEvent>(ctx, "calendar_events", (s) => s.calendarEvents, {
          column: "start_at",
          ascending: true,
        }),
      ]);

    const activeScheme = gradingSchemes.find((g) => g.is_default) ??
      gradingSchemes[0] ?? {
        id: "default-pes",
        user_id: ctx.userId,
        name: "PES University 10-Point Scheme",
        scale_max: 10,
        grade_boundaries: DEFAULT_PES_GRADE_BOUNDARIES,
        assessment_template: DEFAULT_PES_STANDARD_TEMPLATE,
        is_default: true,
      };

    const semesterSgpas = semesters.map((sem) => {
      const semCourses = courses.filter((c) => c.semester_id === sem.id);
      if (semCourses.length === 0 && sem.recorded_sgpa !== null && sem.recorded_sgpa !== undefined) {
        return {
          semesterId: sem.id,
          name: sem.name,
          isHistorical: true,
          sgpa: sem.recorded_sgpa,
          actualSgpa: sem.recorded_sgpa,
          totalCredits: sem.recorded_credits ?? 0,
          actualCompletedCredits: sem.recorded_credits ?? 0,
          courseResults: [],
        };
      }
      const sgpaResult = computeSemesterSgpa(semCourses, assessments, activeScheme);
      return { semesterId: sem.id, name: sem.name, isHistorical: false, ...sgpaResult };
    });

    const { actualCgpa, projectedCgpa } = computeActualAndProjectedCgpa(
      semesters,
      courses,
      assessments,
      activeScheme
    );

    const attendanceByCourse = courses.map((course) => {
      const records = attendanceRecords.filter((r) => r.course_id === course.id);
      const latestSnapshot =
        snapshots
          .filter((s) => s.course_id === course.id)
          .sort((a, b) => b.effective_date.localeCompare(a.effective_date))[0] ?? null;
      return {
        courseId: course.id,
        hasPortalBaseline: Boolean(latestSnapshot),
        portalBaseline: latestSnapshot,
        ...computeAttendanceStats(records, course.min_attendance_pct, latestSnapshot),
      };
    });

    const requiredEsaByCourse = courses.map((course) => ({
      courseId: course.id,
      targets: ["S", "A", "B", "C"].map((g) =>
        computeRequiredEsaMarks(course, assessments, activeScheme.grade_boundaries, g)
      ),
    }));

    const timetableSnapshot = getAuthoritativeTimetableSnapshot(calendarEvents, "Asia/Kolkata");

    return ok({
      gradingScheme: activeScheme,
      gradingSchemes,
      semesters,
      courses,
      assessments,
      attendanceRecords,
      calendarEvents,
      timetableSnapshot,
      semesterSgpas,
      cgpa: actualCgpa ?? projectedCgpa,
      actualCgpa,
      projectedCgpa,
      attendanceByCourse,
      requiredEsaByCourse,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireAuthContext("academics:post");
    const body = AcademicsPostSchema.parse(await req.json());

    if (body.kind === "semester") {
      const sem: Semester = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        name: body.name,
        term_number: body.term_number,
        is_current: body.is_current,
        recorded_sgpa: body.recorded_sgpa ?? null,
        recorded_credits: body.recorded_credits ?? null,
      };
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore(ctx).semesters.push(sem);
        await persistDemoSyncCookie(ctx);
      } else {
        const { error } = await ctx.supabase.from("semesters").insert(sem);
        if (error) throw error;
      }
      return ok({ semester: sem }, 201);
    }

    if (body.kind === "update_semester") {
      if (ctx.isDemo || !ctx.supabase) {
        const sem = getDemoStore(ctx).semesters.find((s) => s.id === body.id);
        if (!sem) throw new ApiError(404, "NOT_FOUND", "Semester not found.");
        if (body.name !== undefined) sem.name = body.name;
        if (body.term_number !== undefined) sem.term_number = body.term_number;
        if (body.is_current !== undefined) sem.is_current = body.is_current;
        if (body.recorded_sgpa !== undefined) sem.recorded_sgpa = body.recorded_sgpa;
        if (body.recorded_credits !== undefined) sem.recorded_credits = body.recorded_credits;
        await persistDemoSyncCookie(ctx);
        return ok({ semester: sem });
      }
      const updates: Record<string, unknown> = {};
      if (body.name !== undefined) updates.name = body.name;
      if (body.term_number !== undefined) updates.term_number = body.term_number;
      if (body.is_current !== undefined) updates.is_current = body.is_current;
      if (body.recorded_sgpa !== undefined) updates.recorded_sgpa = body.recorded_sgpa;
      if (body.recorded_credits !== undefined) updates.recorded_credits = body.recorded_credits;
      const { data, error } = await ctx.supabase
        .from("semesters")
        .update(updates)
        .eq("id", body.id)
        .eq("user_id", ctx.userId)
        .select("*")
        .single();
      if (error || !data) throw new ApiError(404, "NOT_FOUND", "Semester not found.");
      return ok({ semester: data });
    }

    if (body.kind === "update_course") {
      if (ctx.isDemo || !ctx.supabase) {
        const c = getDemoStore(ctx).courses.find((x) => x.id === body.id);
        if (!c) throw new ApiError(404, "NOT_FOUND", "Course not found.");
        if (body.code !== undefined) c.code = body.code;
        if (body.title !== undefined) c.title = body.title;
        if (body.credits !== undefined) c.credits = body.credits;
        if (body.has_lab !== undefined) c.has_lab = body.has_lab;
        if (body.instructor !== undefined) c.instructor = body.instructor;
        if (body.min_attendance_pct !== undefined) c.min_attendance_pct = body.min_attendance_pct;
        if (body.target_grade !== undefined) c.target_grade = body.target_grade;
        await persistDemoSyncCookie(ctx);
        return ok({ course: c });
      }
      const updates: Record<string, unknown> = {};
      if (body.code !== undefined) updates.code = body.code;
      if (body.title !== undefined) updates.title = body.title;
      if (body.credits !== undefined) updates.credits = body.credits;
      if (body.has_lab !== undefined) updates.has_lab = body.has_lab;
      if (body.instructor !== undefined) updates.instructor = body.instructor;
      if (body.min_attendance_pct !== undefined) updates.min_attendance_pct = body.min_attendance_pct;
      if (body.target_grade !== undefined) updates.target_grade = body.target_grade;
      const { data, error } = await ctx.supabase
        .from("courses")
        .update(updates)
        .eq("id", body.id)
        .eq("user_id", ctx.userId)
        .select("*")
        .single();
      if (error || !data) throw new ApiError(404, "NOT_FOUND", "Course not found.");
      return ok({ course: data });
    }

    if (body.kind === "course") {
      const hasLab = body.has_lab !== undefined ? body.has_lab : body.credits >= 5;
      const course: Course = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        semester_id: body.semester_id,
        code: body.code,
        title: body.title,
        credits: body.credits,
        has_lab: hasLab,
        instructor: body.instructor,
        min_attendance_pct: body.min_attendance_pct,
        syllabus_units: [
          { unit: 1, title: "Unit 1 — Core Foundations", completed: false },
          { unit: 2, title: "Unit 2 — Intermediate Concepts", completed: false },
          { unit: 3, title: "Unit 3 — Applied Systems", completed: false },
          { unit: 4, title: "Unit 4 — Advanced Topics", completed: false },
        ],
      };

      const template = getSuggestedTemplateForCourse(body.credits, hasLab);
      const templateAssessments: Assessment[] = body.apply_pes_template
        ? template.map((item) => ({
            id: crypto.randomUUID(),
            user_id: ctx.userId,
            course_id: course.id,
            title: item.title,
            kind: item.kind,
            max_marks: item.max_marks,
            obtained_marks: null,
            weight_pct: item.weight_pct,
            scaling_group: item.scaling_group ?? null,
            group_weight_pct: item.group_weight_pct ?? null,
            status: "upcoming",
          }))
        : [];

      if (ctx.isDemo || !ctx.supabase) {
        const store = getDemoStore(ctx);
        store.courses.push(course);
        store.assessments.push(...templateAssessments);
        await persistDemoSyncCookie(ctx);
      } else {
        const { error } = await ctx.supabase.from("courses").insert(course);
        if (error) throw error;
        if (templateAssessments.length > 0) {
          await ctx.supabase.from("assessments").insert(templateAssessments);
        }
      }
      return ok({ course, createdAssessments: templateAssessments.length }, 201);
    }

    if (body.kind === "assessment") {
      if (body.obtained_marks !== null && body.obtained_marks > body.max_marks) {
        throw new ApiError(400, "INVALID_MARKS", "Obtained marks cannot exceed max marks.");
      }
      const assessment: Assessment = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        course_id: body.course_id,
        title: body.title,
        kind: body.assessment_kind,
        max_marks: body.max_marks,
        obtained_marks: body.obtained_marks,
        weight_pct: body.weight_pct,
        scaling_group: body.scaling_group ?? null,
        group_weight_pct: body.group_weight_pct ?? null,
        due_at: body.due_at ?? null,
        status: body.obtained_marks !== null ? "completed" : "upcoming",
      };
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore(ctx).assessments.push(assessment);
        await persistDemoSyncCookie(ctx);
      } else {
        const { error } = await ctx.supabase.from("assessments").insert(assessment);
        if (error) throw error;
      }
      return ok({ assessment }, 201);
    }

    if (body.kind === "update_assessment") {
      if (ctx.isDemo || !ctx.supabase) {
        const a = getDemoStore(ctx).assessments.find((x) => x.id === body.id);
        if (!a) throw new ApiError(404, "NOT_FOUND", "Assessment not found.");
        const nextMax = body.max_marks ?? a.max_marks;
        if (body.obtained_marks !== undefined && body.obtained_marks !== null && body.obtained_marks > nextMax) {
          throw new ApiError(400, "INVALID_MARKS", "Obtained marks cannot exceed max marks.");
        }
        if (body.title !== undefined) a.title = body.title;
        if (body.max_marks !== undefined) a.max_marks = body.max_marks;
        if (body.weight_pct !== undefined) a.weight_pct = body.weight_pct;
        if (body.due_at !== undefined) a.due_at = body.due_at;
        if (body.obtained_marks !== undefined) {
          a.obtained_marks = body.obtained_marks;
          a.status = body.obtained_marks !== null ? "completed" : "upcoming";
        }
        await persistDemoSyncCookie(ctx);
        return ok({ assessment: a });
      }
      const updates: Record<string, unknown> = {};
      if (body.title !== undefined) updates.title = body.title;
      if (body.max_marks !== undefined) updates.max_marks = body.max_marks;
      if (body.weight_pct !== undefined) updates.weight_pct = body.weight_pct;
      if (body.due_at !== undefined) updates.due_at = body.due_at;
      if (body.obtained_marks !== undefined) {
        updates.obtained_marks = body.obtained_marks;
        updates.status = body.obtained_marks !== null ? "completed" : "upcoming";
      }
      const { data, error } = await ctx.supabase
        .from("assessments")
        .update(updates)
        .eq("id", body.id)
        .eq("user_id", ctx.userId)
        .select("*")
        .single();
      if (error || !data) throw new ApiError(404, "NOT_FOUND", "Assessment not found.");
      return ok({ assessment: data });
    }

    if (body.kind === "attendance") {
      const rec: AttendanceRecord = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        course_id: body.course_id,
        session_date: body.session_date,
        status: body.status,
        topic: body.topic,
      };
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore(ctx).attendanceRecords.unshift(rec);
        await persistDemoSyncCookie(ctx);
      } else {
        const { error } = await ctx.supabase.from("attendance_records").insert(rec);
        if (error) throw error;
      }
      return ok({ attendanceRecord: rec }, 201);
    }

    if (body.kind === "bulk_attendance") {
      const records: AttendanceRecord[] = [
        ...Array.from({ length: body.present_count }, (_, i) => ({
          id: crypto.randomUUID(),
          user_id: ctx.userId,
          course_id: body.course_id,
          session_date: body.session_date,
          status: "present" as const,
          topic: `${body.topic} (#${i + 1})`,
        })),
        ...Array.from({ length: body.absent_count }, (_, i) => ({
          id: crypto.randomUUID(),
          user_id: ctx.userId,
          course_id: body.course_id,
          session_date: body.session_date,
          status: "absent" as const,
          topic: `${body.topic} (Absent #${i + 1})`,
        })),
      ];
      if (records.length > 0) {
        if (ctx.isDemo || !ctx.supabase) {
          getDemoStore(ctx).attendanceRecords.unshift(...records);
          await persistDemoSyncCookie(ctx);
        } else {
          const { error } = await ctx.supabase.from("attendance_records").insert(records);
          if (error) throw error;
        }
      }
      return ok({ createdCount: records.length }, 201);
    }

    if (body.kind === "update_attendance") {
      if (ctx.isDemo || !ctx.supabase) {
        const store = getDemoStore(ctx);
        if (body.delete) {
          store.attendanceRecords = store.attendanceRecords.filter((r) => r.id !== body.id);
          await persistDemoSyncCookie(ctx);
          return ok({ deleted: true });
        }
        const rec = store.attendanceRecords.find((r) => r.id === body.id);
        if (!rec) throw new ApiError(404, "NOT_FOUND", "Attendance record not found.");
        if (body.status) rec.status = body.status;
        if (body.session_date) rec.session_date = body.session_date;
        if (body.topic !== undefined) rec.topic = body.topic;
        await persistDemoSyncCookie(ctx);
        return ok({ attendanceRecord: rec });
      }
      if (body.delete) {
        await ctx.supabase
          .from("attendance_records")
          .delete()
          .eq("id", body.id)
          .eq("user_id", ctx.userId);
        return ok({ deleted: true });
      }
      const attUpdates: Record<string, unknown> = {};
      if (body.status) attUpdates.status = body.status;
      if (body.session_date) attUpdates.session_date = body.session_date;
      if (body.topic !== undefined) attUpdates.topic = body.topic;
      const { data, error } = await ctx.supabase
        .from("attendance_records")
        .update(attUpdates)
        .eq("id", body.id)
        .eq("user_id", ctx.userId)
        .select("*")
        .single();
      if (error || !data) throw new ApiError(404, "NOT_FOUND", "Attendance record not found.");
      return ok({ attendanceRecord: data });
    }

    if (body.kind === "update_boundaries") {
      if (ctx.isDemo || !ctx.supabase) {
        const scheme = getDemoStore(ctx).gradingSchemes[0];
        if (scheme) scheme.grade_boundaries = body.grade_boundaries;
        await persistDemoSyncCookie(ctx);
        return ok({ gradingScheme: scheme });
      }
      const { data: existing } = await ctx.supabase
        .from("grading_schemes")
        .select("*")
        .eq("user_id", ctx.userId)
        .eq("is_default", true)
        .maybeSingle();
      if (!existing) throw new ApiError(404, "NOT_FOUND", "Default grading scheme not found.");
      const { data: updated, error } = await ctx.supabase
        .from("grading_schemes")
        .update({ grade_boundaries: body.grade_boundaries })
        .eq("id", existing.id)
        .eq("user_id", ctx.userId)
        .select("*")
        .single();
      if (error) throw error;
      return ok({ gradingScheme: updated });
    }

    // toggle_unit
    if (ctx.isDemo || !ctx.supabase) {
      const c = getDemoStore(ctx).courses.find((x) => x.id === body.course_id);
      if (!c) throw new ApiError(404, "NOT_FOUND", "Course not found.");
      c.syllabus_units = c.syllabus_units.map((u) =>
        u.unit === body.unit ? { ...u, completed: !u.completed } : u
      );
      await persistDemoSyncCookie(ctx);
      return ok({ course: c });
    }
    const { data: course } = await ctx.supabase
      .from("courses")
      .select("*")
      .eq("id", body.course_id)
      .eq("user_id", ctx.userId)
      .single();
    if (!course) throw new ApiError(404, "NOT_FOUND", "Course not found.");
    const updatedUnits = (course.syllabus_units as Course["syllabus_units"]).map((u) =>
      u.unit === body.unit ? { ...u, completed: !u.completed } : u
    );
    const { data: saved } = await ctx.supabase
      .from("courses")
      .update({ syllabus_units: updatedUnits })
      .eq("id", body.course_id)
      .eq("user_id", ctx.userId)
      .select("*")
      .single();
    return ok({ course: saved });
  } catch (err) {
    return handleApiError(err);
  }
}
