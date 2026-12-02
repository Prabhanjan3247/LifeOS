import { z } from "zod";
import { ApiError, handleApiError, ok } from "@/lib/api/http";
import { persistDemoSyncCookie, requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { getProfile, listTable, recordAuditLog } from "@/lib/data/repository";
import { getAuthoritativeTimetableSnapshot, isTimetableClassEvent } from "@/lib/data/timetable";
import { formatDateKeyInTz } from "@/lib/utils";
import type { CalendarEvent, FocusSession, Project, TaskItem } from "@/types/lifeos";

export const dynamic = "force-dynamic";

const SubtaskSchema = z.object({
  id: z.string(),
  title: z.string().min(1),
  done: z.boolean(),
});

const CreateTaskSchema = z.object({
  kind: z.literal("task"),
  title: z.string().min(1).max(200),
  description: z.string().max(1000).default(""),
  project_id: z.string().nullable().optional(),
  status: z.enum(["todo", "in_progress", "blocked", "done"]).default("todo"),
  priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
  due_at: z.string().nullable().optional(),
  estimated_minutes: z.number().int().positive().nullable().optional(),
  recurrence_rule: z.string().nullable().optional(),
  tags: z.array(z.string()).default([]),
  subtasks: z.array(SubtaskSchema).default([]),
});

const UpdateTaskStatusSchema = z.object({
  kind: z.literal("update_task"),
  id: z.string().min(1),
  status: z.enum(["todo", "in_progress", "blocked", "done"]).optional(),
  priority: z.enum(["low", "medium", "high", "urgent"]).optional(),
  title: z.string().min(1).max(200).optional(),
  description: z.string().max(1000).optional(),
  due_at: z.string().nullable().optional(),
  subtasks: z.array(SubtaskSchema).optional(),
  delete: z.boolean().optional(),
});

const CreateProjectSchema = z.object({
  kind: z.literal("project"),
  name: z.string().min(1).max(120),
  description: z.string().max(500).default(""),
  domain: z.enum(["general", "academic", "career", "finance", "personal"]).default("general"),
  color: z.string().default("#6366f1"),
  target_date: z.string().nullable().optional(),
  milestones: z.array(SubtaskSchema).default([]),
});

const ToggleProjectMilestoneSchema = z.object({
  kind: z.literal("toggle_milestone"),
  project_id: z.string().min(1),
  milestone_id: z.string().min(1),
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

const UpdateEventSchema = z.object({
  kind: z.literal("update_event"),
  id: z.string().min(1),
  scope: z.enum(["single", "future", "series"]).default("single"),
  title: z.string().min(1).max(200).optional(),
  start_at: z.string().optional(),
  end_at: z.string().optional(),
  location: z.string().max(150).optional(),
  description: z.string().max(500).optional(),
  is_cancelled: z.boolean().optional(),
  category: z
    .enum(["general", "exam", "deadline", "interview", "travel", "study", "personal"])
    .optional(),
  delete: z.boolean().optional(),
});

const HolidayExceptionSchema = z.object({
  kind: z.literal("holiday_exception"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().max(120).default("University Holiday"),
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
  ToggleProjectMilestoneSchema,
  CreateEventSchema,
  UpdateEventSchema,
  HolidayExceptionSchema,
  CreateFocusSchema,
]);

export async function GET() {
  try {
    const ctx = await requireAuthContext("time:get");
    const [profile, projects, tasks, calendarEvents, focusSessions] = await Promise.all([
      getProfile(ctx),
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

    const sortedEvents = [...calendarEvents].sort(
      (a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime()
    );

    const timetableSnapshot = getAuthoritativeTimetableSnapshot(
      sortedEvents,
      profile.timezone || "Asia/Kolkata"
    );

    return ok({
      userId: ctx.userId,
      isDemo: ctx.isDemo,
      timezone: profile.timezone,
      locale: profile.locale,
      projects,
      tasks,
      calendarEvents: sortedEvents,
      timetableSnapshot,
      focusSessions,
    });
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
        recurrence_rule: body.recurrence_rule ?? null,
        tags: body.tags,
        subtasks: body.subtasks,
        completed_at: body.status === "done" ? new Date().toISOString() : null,
        created_at: new Date().toISOString(),
      };
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore(ctx).tasks.unshift(task);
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
      if (body.delete) {
        if (ctx.isDemo || !ctx.supabase) {
          const store = getDemoStore(ctx);
          store.tasks = store.tasks.filter((t) => t.id !== body.id);
        } else {
          await ctx.supabase.from("tasks").delete().eq("id", body.id).eq("user_id", ctx.userId);
        }
        return ok({ deleted: true });
      }

      const updates: Partial<TaskItem> = {};
      if (body.status) {
        updates.status = body.status;
        updates.completed_at = body.status === "done" ? new Date().toISOString() : null;
      }
      if (body.priority) updates.priority = body.priority;
      if (body.title) updates.title = body.title;
      if (body.description !== undefined) updates.description = body.description;
      if (body.due_at !== undefined) updates.due_at = body.due_at;
      if (body.subtasks !== undefined) updates.subtasks = body.subtasks;

      if (ctx.isDemo || !ctx.supabase) {
        const task = getDemoStore(ctx).tasks.find((t) => t.id === body.id);
        if (!task) throw new ApiError(404, "NOT_FOUND", "Task not found.");
        Object.assign(task, updates);
        await recordAuditLog(ctx, {
          action: "time.task_updated",
          entity_type: "task",
          entity_id: body.id,
        });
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
      await recordAuditLog(ctx, {
        action: "time.task_updated",
        entity_type: "task",
        entity_id: body.id,
      });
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
        milestones: body.milestones,
      };
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore(ctx).projects.push(project);
      } else {
        const { error } = await ctx.supabase.from("projects").insert(project);
        if (error) throw error;
      }
      return ok({ project }, 201);
    }

    if (body.kind === "toggle_milestone") {
      if (ctx.isDemo || !ctx.supabase) {
        const proj = getDemoStore(ctx).projects.find((p) => p.id === body.project_id);
        if (!proj) throw new ApiError(404, "NOT_FOUND", "Project not found.");
        proj.milestones = (proj.milestones || []).map((m) =>
          m.id === body.milestone_id ? { ...m, done: !m.done } : m
        );
        return ok({ project: proj });
      }
      const { data: proj } = await ctx.supabase
        .from("projects")
        .select("*")
        .eq("id", body.project_id)
        .eq("user_id", ctx.userId)
        .single();
      if (!proj) throw new ApiError(404, "NOT_FOUND", "Project not found.");
      const next = ((proj.milestones as Project["milestones"]) || []).map((m) =>
        m.id === body.milestone_id ? { ...m, done: !m.done } : m
      );
      const { data: updated } = await ctx.supabase
        .from("projects")
        .update({ milestones: next })
        .eq("id", body.project_id)
        .eq("user_id", ctx.userId)
        .select("*")
        .single();
      return ok({ project: updated });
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
        getDemoStore(ctx).calendarEvents.push(event);
        getDemoStore(ctx).calendarEvents.sort(
          (a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime()
        );
        await persistDemoSyncCookie(ctx);
      } else {
        const { error } = await ctx.supabase.from("calendar_events").insert(event);
        if (error) throw error;
      }
      return ok({ event, conflicts }, 201);
    }

    if (body.kind === "holiday_exception") {
      const profile = await getProfile(ctx);
      const tz = profile.timezone || "Asia/Kolkata";
      if (ctx.isDemo || !ctx.supabase) {
        const store = getDemoStore(ctx);
        let affected = 0;
        for (const ev of store.calendarEvents) {
          if (isTimetableClassEvent(ev) && !ev.is_cancelled && formatDateKeyInTz(ev.start_at, tz) === body.date) {
            ev.is_cancelled = true;
            ev.description = [ev.description, `Holiday Exception: ${body.reason}`].filter(Boolean).join("\n");
            affected += 1;
          }
        }
        await persistDemoSyncCookie(ctx);
        return ok({ affected, date: body.date });
      }
      const eventsList = await listTable<CalendarEvent>(ctx, "calendar_events", (s) => s.calendarEvents);
      const targetIds = eventsList
        .filter((ev) => isTimetableClassEvent(ev) && !ev.is_cancelled && formatDateKeyInTz(ev.start_at, tz) === body.date)
        .map((ev) => ev.id);
      if (targetIds.length > 0) {
        await ctx.supabase
          .from("calendar_events")
          .update({ is_cancelled: true })
          .in("id", targetIds)
          .eq("user_id", ctx.userId);
      }
      return ok({ affected: targetIds.length, date: body.date });
    }

    if (body.kind === "update_event") {
      if (body.delete) {
        if (ctx.isDemo || !ctx.supabase) {
          const store = getDemoStore(ctx);
          const anchor = store.calendarEvents.find((e) => e.id === body.id);
          if (body.scope !== "single" && anchor?.timetable_slot_key) {
            store.calendarEvents = store.calendarEvents.filter((e) => {
              if (e.timetable_slot_key !== anchor.timetable_slot_key) return true;
              if (body.scope === "future" && e.start_at < anchor.start_at) return true;
              return false;
            });
          } else {
            store.calendarEvents = store.calendarEvents.filter((e) => e.id !== body.id);
          }
          await persistDemoSyncCookie(ctx);
        } else {
          if (body.scope !== "single") {
            const { data: anchor } = await ctx.supabase
              .from("calendar_events")
              .select("*")
              .eq("id", body.id)
              .eq("user_id", ctx.userId)
              .maybeSingle();
            if (anchor?.timetable_slot_key) {
              let q = ctx.supabase
                .from("calendar_events")
                .delete()
                .eq("user_id", ctx.userId)
                .eq("timetable_slot_key", anchor.timetable_slot_key);
              if (body.scope === "future") {
                q = q.gte("start_at", anchor.start_at);
              }
              await q;
              return ok({ deleted: true });
            }
          }
          await ctx.supabase
            .from("calendar_events")
            .delete()
            .eq("id", body.id)
            .eq("user_id", ctx.userId);
        }
        return ok({ deleted: true });
      }

      const updates: Partial<CalendarEvent> = {};
      if (body.title !== undefined) updates.title = body.title;
      if (body.start_at !== undefined) updates.start_at = new Date(body.start_at).toISOString();
      if (body.end_at !== undefined) updates.end_at = new Date(body.end_at).toISOString();
      if (body.location !== undefined) updates.location = body.location;
      if (body.description !== undefined) updates.description = body.description;
      if (body.is_cancelled !== undefined) updates.is_cancelled = body.is_cancelled;
      if (body.category !== undefined) updates.category = body.category;

      if (ctx.isDemo || !ctx.supabase) {
        const store = getDemoStore(ctx);
        const ev = store.calendarEvents.find((e) => e.id === body.id);
        if (!ev) throw new ApiError(404, "NOT_FOUND", "Event not found.");

        if (body.scope !== "single" && ev.timetable_slot_key) {
          const anchorStartMs = new Date(ev.start_at).getTime();
          const startDeltaMs = updates.start_at ? new Date(updates.start_at).getTime() - anchorStartMs : 0;
          const endDeltaMs = updates.end_at ? new Date(updates.end_at).getTime() - new Date(ev.end_at).getTime() : 0;
          for (const item of store.calendarEvents) {
            if (item.timetable_slot_key !== ev.timetable_slot_key) continue;
            if (body.scope === "future" && item.start_at < ev.start_at) continue;
            if (updates.title !== undefined) item.title = updates.title;
            if (updates.location !== undefined) item.location = updates.location;
            if (updates.description !== undefined) item.description = updates.description;
            if (updates.is_cancelled !== undefined) item.is_cancelled = updates.is_cancelled;
            if (updates.category !== undefined) item.category = updates.category;
            if (updates.start_at) item.start_at = new Date(new Date(item.start_at).getTime() + startDeltaMs).toISOString();
            if (updates.end_at) item.end_at = new Date(new Date(item.end_at).getTime() + endDeltaMs).toISOString();
          }
        } else {
          Object.assign(ev, updates);
        }
        store.calendarEvents.sort(
          (a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime()
        );
        await persistDemoSyncCookie(ctx);
        return ok({ event: ev });
      }

      if (body.scope !== "single") {
        const { data: anchor } = await ctx.supabase
          .from("calendar_events")
          .select("*")
          .eq("id", body.id)
          .eq("user_id", ctx.userId)
          .maybeSingle();
        if (anchor?.timetable_slot_key) {
          const seriesUpdates: Partial<CalendarEvent> = {};
          if (updates.title !== undefined) seriesUpdates.title = updates.title;
          if (updates.location !== undefined) seriesUpdates.location = updates.location;
          if (updates.description !== undefined) seriesUpdates.description = updates.description;
          if (updates.is_cancelled !== undefined) seriesUpdates.is_cancelled = updates.is_cancelled;
          if (updates.category !== undefined) seriesUpdates.category = updates.category;
          let q = ctx.supabase
            .from("calendar_events")
            .update(seriesUpdates)
            .eq("user_id", ctx.userId)
            .eq("timetable_slot_key", anchor.timetable_slot_key);
          if (body.scope === "future") {
            q = q.gte("start_at", anchor.start_at);
          }
          await q;
        }
      }

      const { data, error } = await ctx.supabase
        .from("calendar_events")
        .update(updates)
        .eq("id", body.id)
        .eq("user_id", ctx.userId)
        .select("*")
        .single();
      if (error || !data) throw new ApiError(404, "NOT_FOUND", "Event not found.");
      return ok({ event: data });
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
      getDemoStore(ctx).focusSessions.unshift(session);
    } else {
      const { error } = await ctx.supabase.from("focus_sessions").insert(session);
      if (error) throw error;
    }
    return ok({ focusSession: session }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
