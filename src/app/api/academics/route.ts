import { z } from "zod";
import { ApiError, handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { listTable } from "@/lib/data/repository";
import {
  computeAttendanceStats,
  computeCgpa,
  computeSemesterSgpa,
  DEFAULT_PES_ASSESSMENT_TEMPLATE,
  DEFAULT_PES_GRADE_BOUNDARIES,
} from "@/lib/domain/academic";
import type {
  Assessment,
  AttendanceRecord,
  Course,
  GradingScheme,
  Semester,
} from "@/types/lifeos";

const CreateSemesterSchema = z.object({
  kind: z.literal("semester"),
  name: z.string().min(1).max(80),
  term_number: z.number().int().positive(),
  is_current: z.boolean().default(true),
});

const CreateCourseSchema = z.object({
  kind: z.literal("course"),
  semester_id: z.string().min(1),
  code: z.string().min(1).max(30),
  title: z.string().min(1).max(150),
  credits: z.number().positive().max(20),
  instructor: z.string().max(100).default(""),
  min_attendance_pct: z.number().min(0).max(100).default(75),
  apply_pes_template: z.boolean().default(false),
});

const CreateAssessmentSchema = z.object({
  kind: z.literal("assessment"),
  course_id: z.string().min(1),
  title: z.string().min(1).max(120),
  assessment_kind: z.enum(["isa", "esa", "assignment", "lab", "quiz", "project", "other"]),
  max_marks: z.number().positive(),
  obtained_marks: z.number().min(0).nullable().default(null),
  weight_pct: z.number().min(0).max(100),
  due_at: z.string().nullable().optional(),
});

const UpdateAssessmentSchema = z.object({
  kind: z.literal("update_assessment"),
  id: z.string().min(1),
  obtained_marks: z.number().min(0).nullable(),
});

const LogAttendanceSchema = z.object({
  kind: z.literal("attendance"),
  course_id: z.string().min(1),
  session_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(["present", "absent", "excused", "cancelled"]),
  topic: z.string().max(120).default(""),
});

const ToggleUnitSchema = z.object({
  kind: z.literal("toggle_unit"),
  course_id: z.string().min(1),
  unit: z.number().int().positive(),
});

const AcademicsPostSchema = z.discriminatedUnion("kind", [
  CreateSemesterSchema,
  CreateCourseSchema,
  CreateAssessmentSchema,
  UpdateAssessmentSchema,
  LogAttendanceSchema,
  ToggleUnitSchema,
]);

export async function GET() {
  try {
    const ctx = await requireAuthContext("academics:get");
    const [gradingSchemes, semesters, courses, assessments, attendanceRecords] = await Promise.all([
      listTable<GradingScheme>(ctx, "grading_schemes", (s) => s.gradingSchemes),
      listTable<Semester>(ctx, "semesters", (s) => s.semesters),
      listTable<Course>(ctx, "courses", (s) => s.courses),
      listTable<Assessment>(ctx, "assessments", (s) => s.assessments),
      listTable<AttendanceRecord>(ctx, "attendance_records", (s) => s.attendanceRecords),
    ]);

    const activeScheme = gradingSchemes.find((g) => g.is_default) ??
      gradingSchemes[0] ?? {
        id: "default-pes",
        user_id: ctx.userId,
        name: "PES University 10-Point Template",
        scale_max: 10,
        grade_boundaries: DEFAULT_PES_GRADE_BOUNDARIES,
        assessment_template: DEFAULT_PES_ASSESSMENT_TEMPLATE,
        is_default: true,
      };

    const semesterSgpas = semesters.map((sem) => {
      const semCourses = courses.filter((c) => c.semester_id === sem.id);
      const sgpaResult = computeSemesterSgpa(semCourses, assessments, activeScheme);
      return { semesterId: sem.id, name: sem.name, ...sgpaResult };
    });

    const cgpa = computeCgpa(semesterSgpas);
    const attendanceByCourse = courses.map((course) => {
      const records = attendanceRecords.filter((r) => r.course_id === course.id);
      return {
        courseId: course.id,
        ...computeAttendanceStats(records, course.min_attendance_pct),
      };
    });

    return ok({
      gradingScheme: activeScheme,
      gradingSchemes,
      semesters,
      courses,
      assessments,
      attendanceRecords,
      semesterSgpas,
      cgpa,
      attendanceByCourse,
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
      };
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore().semesters.push(sem);
      } else {
        const { error } = await ctx.supabase.from("semesters").insert(sem);
        if (error) throw error;
      }
      return ok({ semester: sem }, 201);
    }

    if (body.kind === "course") {
      const course: Course = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        semester_id: body.semester_id,
        code: body.code,
        title: body.title,
        credits: body.credits,
        instructor: body.instructor,
        min_attendance_pct: body.min_attendance_pct,
        syllabus_units: [
          { unit: 1, title: "Unit 1 — Core Foundations", completed: false },
          { unit: 2, title: "Unit 2 — Intermediate Concepts", completed: false },
          { unit: 3, title: "Unit 3 — Applied Systems", completed: false },
          { unit: 4, title: "Unit 4 — Advanced Topics", completed: false },
        ],
      };

      const templateAssessments: Assessment[] = body.apply_pes_template
        ? DEFAULT_PES_ASSESSMENT_TEMPLATE.map((item) => ({
            id: crypto.randomUUID(),
            user_id: ctx.userId,
            course_id: course.id,
            title: item.title,
            kind: item.kind,
            max_marks: item.max_marks,
            obtained_marks: null,
            weight_pct: item.weight_pct,
            status: "upcoming",
          }))
        : [];

      if (ctx.isDemo || !ctx.supabase) {
        const store = getDemoStore();
        store.courses.push(course);
        store.assessments.push(...templateAssessments);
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
      const assessment: Assessment = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        course_id: body.course_id,
        title: body.title,
        kind: body.assessment_kind,
        max_marks: body.max_marks,
        obtained_marks: body.obtained_marks,
        weight_pct: body.weight_pct,
        due_at: body.due_at ?? null,
        status: body.obtained_marks !== null ? "completed" : "upcoming",
      };
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore().assessments.push(assessment);
      } else {
        const { error } = await ctx.supabase.from("assessments").insert(assessment);
        if (error) throw error;
      }
      return ok({ assessment }, 201);
    }

    if (body.kind === "update_assessment") {
      if (ctx.isDemo || !ctx.supabase) {
        const a = getDemoStore().assessments.find((x) => x.id === body.id);
        if (!a) throw new ApiError(404, "NOT_FOUND", "Assessment not found.");
        a.obtained_marks = body.obtained_marks;
        a.status = body.obtained_marks !== null ? "completed" : "upcoming";
        return ok({ assessment: a });
      }
      const { data, error } = await ctx.supabase
        .from("assessments")
        .update({
          obtained_marks: body.obtained_marks,
          status: body.obtained_marks !== null ? "completed" : "upcoming",
        })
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
        getDemoStore().attendanceRecords.push(rec);
      } else {
        const { error } = await ctx.supabase.from("attendance_records").insert(rec);
        if (error) throw error;
      }
      return ok({ attendanceRecord: rec }, 201);
    }

    // toggle_unit
    if (ctx.isDemo || !ctx.supabase) {
      const c = getDemoStore().courses.find((x) => x.id === body.course_id);
      if (!c) throw new ApiError(404, "NOT_FOUND", "Course not found.");
      c.syllabus_units = c.syllabus_units.map((u) =>
        u.unit === body.unit ? { ...u, completed: !u.completed } : u
      );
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
