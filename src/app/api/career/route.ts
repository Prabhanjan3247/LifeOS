import { z } from "zod";
import { ApiError, handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { listTable } from "@/lib/data/repository";
import { computeCgpa, computeSemesterSgpa, DEFAULT_PES_GRADE_BOUNDARIES } from "@/lib/domain/academic";
import { analyzeJobRequirements } from "@/lib/domain/career";
import type {
  Assessment,
  Course,
  GradingScheme,
  JobApplication,
  PortfolioProject,
  Semester,
  Skill,
} from "@/types/lifeos";

const CreateJobSchema = z.object({
  kind: z.literal("job"),
  company: z.string().min(1).max(120),
  role: z.string().min(1).max(120),
  location: z.string().max(120).default(""),
  stage: z
    .enum(["wishlist", "applied", "assessment", "interview", "selected", "rejected"])
    .default("applied"),
  job_type: z.enum(["internship", "full_time", "part_time", "contract"]).default("internship"),
  compensation_text: z.string().max(80).default(""),
  deadline_at: z.string().nullable().optional(),
  job_url: z.string().max(300).default(""),
  job_description: z.string().max(8000).default(""),
  min_cgpa: z.number().min(0).max(10).nullable().optional(),
});

const UpdateJobStageSchema = z.object({
  kind: z.literal("update_stage"),
  id: z.string().min(1),
  stage: z.enum(["wishlist", "applied", "assessment", "interview", "selected", "rejected"]),
});

const CreateSkillSchema = z.object({
  kind: z.literal("skill"),
  name: z.string().min(1).max(80),
  category: z.string().max(60).default("Technical"),
  proficiency: z.enum(["beginner", "intermediate", "advanced", "expert"]).default("intermediate"),
  years_experience: z.number().min(0).max(40).default(1),
});

const CreatePortfolioSchema = z.object({
  kind: z.literal("project"),
  title: z.string().min(1).max(120),
  summary: z.string().max(500).default(""),
  tech_stack: z.array(z.string()).default([]),
  repo_url: z.string().max(300).default(""),
  live_url: z.string().max(300).default(""),
  status: z.enum(["idea", "building", "shipped"]).default("shipped"),
});

const AnalyzeJdSchema = z.object({
  kind: z.literal("analyze_jd"),
  job_description: z.string().min(5).max(12000),
  min_cgpa: z.number().min(0).max(10).nullable().optional(),
});

const CareerPostSchema = z.discriminatedUnion("kind", [
  CreateJobSchema,
  UpdateJobStageSchema,
  CreateSkillSchema,
  CreatePortfolioSchema,
  AnalyzeJdSchema,
]);

export async function GET() {
  try {
    const ctx = await requireAuthContext("career:get");
    const [jobApplications, skills, portfolioProjects, semesters, courses, assessments, schemes] =
      await Promise.all([
        listTable<JobApplication>(ctx, "job_applications", (s) => s.jobApplications, {
          column: "created_at",
        }),
        listTable<Skill>(ctx, "skills", (s) => s.skills),
        listTable<PortfolioProject>(ctx, "portfolio_projects", (s) => s.portfolioProjects),
        listTable<Semester>(ctx, "semesters", (s) => s.semesters),
        listTable<Course>(ctx, "courses", (s) => s.courses),
        listTable<Assessment>(ctx, "assessments", (s) => s.assessments),
        listTable<GradingScheme>(ctx, "grading_schemes", (s) => s.gradingSchemes),
      ]);

    const scheme = schemes[0] ?? { grade_boundaries: DEFAULT_PES_GRADE_BOUNDARIES };
    const semSummaries = semesters.map((sem) =>
      computeSemesterSgpa(
        courses.filter((c) => c.semester_id === sem.id),
        assessments,
        scheme
      )
    );
    const cgpa = computeCgpa(semSummaries);

    const enrichedJobs = jobApplications.map((job) => ({
      ...job,
      analysis: analyzeJobRequirements(job.job_description, skills, cgpa || null, job.min_cgpa),
    }));

    return ok({
      jobApplications: enrichedJobs,
      skills,
      portfolioProjects,
      currentCgpa: cgpa || null,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireAuthContext("career:post");
    const body = CareerPostSchema.parse(await req.json());

    if (body.kind === "analyze_jd") {
      const [skills, semesters, courses, assessments, schemes] = await Promise.all([
        listTable<Skill>(ctx, "skills", (s) => s.skills),
        listTable<Semester>(ctx, "semesters", (s) => s.semesters),
        listTable<Course>(ctx, "courses", (s) => s.courses),
        listTable<Assessment>(ctx, "assessments", (s) => s.assessments),
        listTable<GradingScheme>(ctx, "grading_schemes", (s) => s.gradingSchemes),
      ]);
      const scheme = schemes[0] ?? { grade_boundaries: DEFAULT_PES_GRADE_BOUNDARIES };
      const cgpa = computeCgpa(
        semesters.map((sem) =>
          computeSemesterSgpa(
            courses.filter((c) => c.semester_id === sem.id),
            assessments,
            scheme
          )
        )
      );
      const analysis = analyzeJobRequirements(
        body.job_description,
        skills,
        cgpa || null,
        body.min_cgpa ?? null
      );
      return ok({ analysis, currentCgpa: cgpa || null });
    }

    if (body.kind === "job") {
      const job: JobApplication = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        company: body.company,
        role: body.role,
        location: body.location,
        stage: body.stage,
        job_type: body.job_type,
        compensation_text: body.compensation_text,
        deadline_at: body.deadline_at ?? null,
        applied_at: new Date().toISOString().slice(0, 10),
        job_url: body.job_url,
        job_description: body.job_description,
        min_cgpa: body.min_cgpa ?? null,
        checklist: [
          { id: crypto.randomUUID(), label: "Tailor resume & verify skills", done: false },
          { id: crypto.randomUUID(), label: "Prepare company interview notes", done: false },
        ],
        notes: "",
        created_at: new Date().toISOString(),
      };
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore().jobApplications.unshift(job);
      } else {
        const { error } = await ctx.supabase.from("job_applications").insert(job);
        if (error) throw error;
      }
      return ok({ job }, 201);
    }

    if (body.kind === "update_stage") {
      if (ctx.isDemo || !ctx.supabase) {
        const job = getDemoStore().jobApplications.find((j) => j.id === body.id);
        if (!job) throw new ApiError(404, "NOT_FOUND", "Job application not found.");
        job.stage = body.stage;
        return ok({ job });
      }
      const { data, error } = await ctx.supabase
        .from("job_applications")
        .update({ stage: body.stage })
        .eq("id", body.id)
        .eq("user_id", ctx.userId)
        .select("*")
        .single();
      if (error || !data) throw new ApiError(404, "NOT_FOUND", "Job application not found.");
      return ok({ job: data });
    }

    if (body.kind === "skill") {
      const skill: Skill = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        name: body.name,
        category: body.category,
        proficiency: body.proficiency,
        years_experience: body.years_experience,
      };
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore().skills.push(skill);
      } else {
        const { error } = await ctx.supabase.from("skills").insert(skill);
        if (error) throw error;
      }
      return ok({ skill }, 201);
    }

    const project: PortfolioProject = {
      id: crypto.randomUUID(),
      user_id: ctx.userId,
      title: body.title,
      summary: body.summary,
      tech_stack: body.tech_stack,
      repo_url: body.repo_url,
      live_url: body.live_url,
      highlights: [],
      status: body.status,
    };
    if (ctx.isDemo || !ctx.supabase) {
      getDemoStore().portfolioProjects.push(project);
    } else {
      const { error } = await ctx.supabase.from("portfolio_projects").insert(project);
      if (error) throw error;
    }
    return ok({ project }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
