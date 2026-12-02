import { z } from "zod";
import { ApiError, handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { listTable } from "@/lib/data/repository";
import {
  computeActualAndProjectedCgpa,
  DEFAULT_PES_GRADE_BOUNDARIES,
} from "@/lib/domain/academic";
import { analyzeJobRequirements } from "@/lib/domain/career";
import type {
  Assessment,
  Course,
  GradingScheme,
  JobApplication,
  PortfolioProject,
  Semester,
  Skill,
  VaultDocument,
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
  follow_up_at: z.string().nullable().optional(),
  recruiter_name: z.string().max(100).default(""),
  recruiter_email: z.string().max(120).default(""),
  job_url: z.string().max(300).default(""),
  job_description: z.string().max(8000).default(""),
  min_cgpa: z.number().min(0).max(10).nullable().optional(),
  resume_document_id: z.string().nullable().optional(),
});

const UpdateJobSchema = z.object({
  kind: z.literal("update_job"),
  id: z.string().min(1),
  stage: z
    .enum(["wishlist", "applied", "assessment", "interview", "selected", "rejected"])
    .optional(),
  recruiter_name: z.string().max(100).optional(),
  recruiter_email: z.string().max(120).optional(),
  follow_up_at: z.string().nullable().optional(),
  deadline_at: z.string().nullable().optional(),
  resume_document_id: z.string().nullable().optional(),
  notes: z.string().max(2000).optional(),
  checklist_toggle_id: z.string().optional(),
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

const UpdateSkillSchema = z.object({
  kind: z.literal("update_skill"),
  id: z.string().min(1),
  proficiency: z.enum(["beginner", "intermediate", "advanced", "expert"]).optional(),
  years_experience: z.number().min(0).max(40).optional(),
  delete: z.boolean().optional(),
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
  UpdateJobSchema,
  UpdateJobStageSchema,
  CreateSkillSchema,
  UpdateSkillSchema,
  CreatePortfolioSchema,
  AnalyzeJdSchema,
]);

export async function GET() {
  try {
    const ctx = await requireAuthContext("career:get");
    const [
      jobApplications,
      skills,
      portfolioProjects,
      semesters,
      courses,
      assessments,
      schemes,
      documents,
    ] = await Promise.all([
      listTable<JobApplication>(ctx, "job_applications", (s) => s.jobApplications, {
        column: "created_at",
      }),
      listTable<Skill>(ctx, "skills", (s) => s.skills),
      listTable<PortfolioProject>(ctx, "portfolio_projects", (s) => s.portfolioProjects),
      listTable<Semester>(ctx, "semesters", (s) => s.semesters),
      listTable<Course>(ctx, "courses", (s) => s.courses),
      listTable<Assessment>(ctx, "assessments", (s) => s.assessments),
      listTable<GradingScheme>(ctx, "grading_schemes", (s) => s.gradingSchemes),
      listTable<VaultDocument>(ctx, "documents", (s) => s.documents),
    ]);

    const scheme = schemes[0] ?? { grade_boundaries: DEFAULT_PES_GRADE_BOUNDARIES };
    const { actualCgpa, projectedCgpa } = computeActualAndProjectedCgpa(
      semesters,
      courses,
      assessments,
      scheme
    );

    const enrichedJobs = jobApplications.map((job) => ({
      ...job,
      analysis: analyzeJobRequirements(
        job.job_description,
        skills,
        actualCgpa,
        job.min_cgpa ?? null
      ),
    }));

    const resumes = documents.filter((d) => d.category === "resume" && !d.is_archived);

    return ok({
      jobApplications: enrichedJobs,
      skills,
      portfolioProjects,
      resumes,
      currentCgpa: actualCgpa,
      projectedCgpa,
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
      const { actualCgpa } = computeActualAndProjectedCgpa(
        semesters,
        courses,
        assessments,
        scheme
      );
      const analysis = analyzeJobRequirements(
        body.job_description,
        skills,
        actualCgpa,
        body.min_cgpa ?? null
      );
      return ok({ analysis, currentCgpa: actualCgpa });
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
        follow_up_at: body.follow_up_at ?? null,
        recruiter_name: body.recruiter_name,
        recruiter_email: body.recruiter_email,
        job_url: body.job_url,
        job_description: body.job_description,
        min_cgpa: body.min_cgpa ?? null,
        resume_document_id: body.resume_document_id ?? null,
        checklist: [
          { id: crypto.randomUUID(), label: "Tailor resume & verify skills", done: false },
          { id: crypto.randomUUID(), label: "Prepare company interview notes", done: false },
        ],
        notes: "",
        created_at: new Date().toISOString(),
      };
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore(ctx).jobApplications.unshift(job);
      } else {
        const { error } = await ctx.supabase.from("job_applications").insert(job);
        if (error) throw error;
      }
      return ok({ job }, 201);
    }

    if (body.kind === "update_stage" || body.kind === "update_job") {
      if (ctx.isDemo || !ctx.supabase) {
        const job = getDemoStore(ctx).jobApplications.find((j) => j.id === body.id);
        if (!job) throw new ApiError(404, "NOT_FOUND", "Job application not found.");
        if (body.stage) job.stage = body.stage;
        if (body.kind === "update_job") {
          if (body.recruiter_name !== undefined) job.recruiter_name = body.recruiter_name;
          if (body.recruiter_email !== undefined) job.recruiter_email = body.recruiter_email;
          if (body.follow_up_at !== undefined) job.follow_up_at = body.follow_up_at;
          if (body.deadline_at !== undefined) job.deadline_at = body.deadline_at;
          if (body.resume_document_id !== undefined) job.resume_document_id = body.resume_document_id;
          if (body.notes !== undefined) job.notes = body.notes;
          if (body.checklist_toggle_id) {
            job.checklist = job.checklist.map((c) =>
              c.id === body.checklist_toggle_id ? { ...c, done: !c.done } : c
            );
          }
        }
        return ok({ job });
      }
      const updates: Record<string, unknown> = {};
      if (body.stage) updates.stage = body.stage;
      if (body.kind === "update_job") {
        if (body.recruiter_name !== undefined) updates.recruiter_name = body.recruiter_name;
        if (body.recruiter_email !== undefined) updates.recruiter_email = body.recruiter_email;
        if (body.follow_up_at !== undefined) updates.follow_up_at = body.follow_up_at;
        if (body.deadline_at !== undefined) updates.deadline_at = body.deadline_at;
        if (body.resume_document_id !== undefined) updates.resume_document_id = body.resume_document_id;
        if (body.notes !== undefined) updates.notes = body.notes;
      }
      const { data, error } = await ctx.supabase
        .from("job_applications")
        .update(updates)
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
        getDemoStore(ctx).skills.push(skill);
      } else {
        const { error } = await ctx.supabase.from("skills").insert(skill);
        if (error) throw error;
      }
      return ok({ skill }, 201);
    }

    if (body.kind === "update_skill") {
      if (ctx.isDemo || !ctx.supabase) {
        const store = getDemoStore(ctx);
        if (body.delete) {
          store.skills = store.skills.filter((s) => s.id !== body.id);
          return ok({ deleted: true });
        }
        const sk = store.skills.find((s) => s.id === body.id);
        if (!sk) throw new ApiError(404, "NOT_FOUND", "Skill not found.");
        if (body.proficiency) sk.proficiency = body.proficiency;
        if (body.years_experience !== undefined) sk.years_experience = body.years_experience;
        return ok({ skill: sk });
      }
      if (body.delete) {
        await ctx.supabase.from("skills").delete().eq("id", body.id).eq("user_id", ctx.userId);
        return ok({ deleted: true });
      }
      const { data, error } = await ctx.supabase
        .from("skills")
        .update({
          ...(body.proficiency ? { proficiency: body.proficiency } : {}),
          ...(body.years_experience !== undefined
            ? { years_experience: body.years_experience }
            : {}),
        })
        .eq("id", body.id)
        .eq("user_id", ctx.userId)
        .select("*")
        .single();
      if (error || !data) throw new ApiError(404, "NOT_FOUND", "Skill not found.");
      return ok({ skill: data });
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
      getDemoStore(ctx).portfolioProjects.push(project);
    } else {
      const { error } = await ctx.supabase.from("portfolio_projects").insert(project);
      if (error) throw error;
    }
    return ok({ project }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
