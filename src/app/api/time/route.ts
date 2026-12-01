import { z } from "zod";
import { ApiError, handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { listTable, recordAuditLog } from "@/lib/data/repository";
import type { CalendarEvent, FocusSession, Project, TaskItem } from "@/types/lifeos";

const CreateTaskSchema = z.object({
  kind: z.literal("task"),
  title: z.string().min(1).max(200),
  description: z.string().max(1000).default(""),
  project_id: z.string().nullable().optional(),
  status: z.enum(["todo", "in_progress", "blocked", "done"]).default("todo"),
  priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
  due_at: z.string().nullable().optional(),
  estimated_minutes: z.number().int().positive().nullable().optional(),
  tags: z.array(z.string()).default([]),
});

const UpdateTaskStatusSchema = z.object({
  kind: z.literal("update_task"),
  id: z.string().min(1),
  status: z.enum(["todo", "in_progress", "blocked", "done"]).optional(),
  priority: z.enum(["low", "medium", "high", "urgent"]).optional(),
  title: z.string().min(1).max(200).optional(),
});

const CreateProjectSchema = z.object({
  kind: z.literal("project"),
  name: z.string().min(1).max(120),
  description: z.string().max(500).default(""),
  domain: z.enum(["general", "academic", "career", "finance", "personal"]).default("general"),
  color: z.string().default("#6366f1"),
  target_date: z.string().nullable().optional(),
});

const CreateEventSchema = z.object({
  kind: z.literal("event"),
  title: z.string().min(1).max(200),
  description: z.string().max(500).default(""),
  start_at: z.string(),
  end_at: z.string(),
  all_day: z.boolean().default(false),
  location: z.string().max(150).default(""),
  category: z
    .enum(["general", "exam", "deadline", "interview", "travel", "study", "personal"])
    .default("general"),
});

const CreateFocusSchema = z.object({
  kind: z.literal("focus_session"),
  task_id: z.string().nullable().optional(),
  project_id: z.string().nullable().optional(),
  mode: z.enum(["pomodoro", "deep_work", "custom"]).default("pomodoro"),
  duration_minutes: z.number().int().min(1).max(600),
  notes: z.string().max(300).default(""),
});

const TimePostSchema = z.discriminatedUnion("kind", [
  CreateTaskSchema,
  UpdateTaskStatusSchema,
  CreateProjectSchema,
  CreateEventSchema,
  CreateFocusSchema,
]);

export async function GET() {
  try {
    const ctx = await requireAuthContext("time:get");
    const [projects, tasks, calendarEvents, focusSessions] = await Promise.all([
      listTable<Project>(ctx, "projects", (s) => s.projects),
      listTable<TaskItem>(ctx, "tasks", (s) => s.tasks, { column: "created_at" }),
      listTable<CalendarEvent>(ctx, "calendar_events", (s) => s.calendarEvents, {
        column: "start_at",
        ascending: true,
      }),
      listTable<FocusSession>(ctx, "focus_sessions", (s) => s.focusSessions, {
        column: "started_at",
      }),
    ]);

    return ok({ projects, tasks, calendarEvents, focusSessions });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireAuthContext("time:post");
    const body = TimePostSchema.parse(await req.json());

    if (body.kind === "task") {
      const task: TaskItem = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        project_id: body.project_id ?? null,
        title: body.title,
        description: body.description,
        status: body.status,
        priority: body.priority,
        due_at: body.due_at ?? null,
        estimated_minutes: body.estimated_minutes ?? null,
        tags: body.tags,
        completed_at: body.status === "done" ? new Date().toISOString() : null,
        created_at: new Date().toISOString(),
      };
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore().tasks.unshift(task);
      } else {
        const { error } = await ctx.supabase.from("tasks").insert(task);
        if (error) throw error;
      }
      await recordAuditLog(ctx, {
        action: "time.task_created",
        entity_type: "task",
        entity_id: task.id,
      });
      return ok({ task }, 201);
    }

    if (body.kind === "update_task") {
      const updates: Partial<TaskItem> = {};
      if (body.status) {
        updates.status = body.status;
        updates.completed_at = body.status === "done" ? new Date().toISOString() : null;
      }
      if (body.priority) updates.priority = body.priority;
      if (body.title) updates.title = body.title;

      if (ctx.isDemo || !ctx.supabase) {
        const task = getDemoStore().tasks.find((t) => t.id === body.id);
        if (!task) throw new ApiError(404, "NOT_FOUND", "Task not found.");
        Object.assign(task, updates);
        return ok({ task });
      }
      const { data, error } = await ctx.supabase
        .from("tasks")
        .update(updates)
        .eq("id", body.id)
        .eq("user_id", ctx.userId)
        .select("*")
        .single();
      if (error || !data) throw new ApiError(404, "NOT_FOUND", "Task not found.");
      return ok({ task: data });
    }

    if (body.kind === "project") {
      const project: Project = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        name: body.name,
        description: body.description,
        domain: body.domain,
        status: "active",
        color: body.color,
        target_date: body.target_date ?? null,
      };
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore().projects.push(project);
      } else {
        const { error } = await ctx.supabase.from("projects").insert(project);
        if (error) throw error;
      }
      return ok({ project }, 201);
    }

    if (body.kind === "event") {
      const startMs = new Date(body.start_at).getTime();
      const endMs = new Date(body.end_at).getTime();
      if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) {
        throw new ApiError(400, "INVALID_RANGE", "Event end time must be after start time.");
      }

      const existing = await listTable<CalendarEvent>(ctx, "calendar_events", (s) => s.calendarEvents);
      const conflicts = existing.filter((ev) => {
        const s = new Date(ev.start_at).getTime();
        const e = new Date(ev.end_at).getTime();
        return startMs < e && endMs > s;
      });

      const event: CalendarEvent = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        title: body.title,
        description: body.description,
        start_at: new Date(startMs).toISOString(),
        end_at: new Date(endMs).toISOString(),
        all_day: body.all_day,
        location: body.location,
        category: body.category,
      };
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore().calendarEvents.push(event);
      } else {
        const { error } = await ctx.supabase.from("calendar_events").insert(event);
        if (error) throw error;
      }
      return ok({ event, conflicts }, 201);
    }

    // focus_session
    const now = new Date();
    const started = new Date(now.getTime() - body.duration_minutes * 60_000);
    const session: FocusSession = {
      id: crypto.randomUUID(),
      user_id: ctx.userId,
      task_id: body.task_id ?? null,
      project_id: body.project_id ?? null,
      mode: body.mode,
      duration_minutes: body.duration_minutes,
      started_at: started.toISOString(),
      ended_at: now.toISOString(),
      notes: body.notes,
    };
    if (ctx.isDemo || !ctx.supabase) {
      getDemoStore().focusSessions.unshift(session);
    } else {
      const { error } = await ctx.supabase.from("focus_sessions").insert(session);
      if (error) throw error;
    }
    return ok({ focusSession: session }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
