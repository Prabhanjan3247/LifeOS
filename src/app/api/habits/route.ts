import { z } from "zod";
import { ApiError, handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { listTable, getProfile } from "@/lib/data/repository";
import { computeHabitStreak, getRecentDateKeysInTz } from "@/lib/domain/habits";
import { formatDateKeyInTz } from "@/lib/utils";
import type { Habit, HabitLog, PersonalGoal, RoutineJournal } from "@/types/lifeos";

const CreateHabitSchema = z.object({
  kind: z.literal("habit"),
  name: z.string().min(1).max(120),
  description: z.string().max(300).default(""),
  frequency: z.enum(["daily", "weekly", "custom"]).default("daily"),
  target_days_per_week: z.number().int().min(1).max(7).default(7),
  custom_days: z.array(z.number().int().min(0).max(6)).default([0, 1, 2, 3, 4, 5, 6]),
  color: z.string().default("#10b981"),
});

const UpdateHabitSchema = z.object({
  kind: z.literal("update_habit"),
  id: z.string().min(1),
  name: z.string().min(1).max(120).optional(),
  frequency: z.enum(["daily", "weekly", "custom"]).optional(),
  target_days_per_week: z.number().int().min(1).max(7).optional(),
  is_active: z.boolean().optional(),
});

const ToggleHabitLogSchema = z.object({
  kind: z.literal("toggle_log"),
  habit_id: z.string().min(1),
  log_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const CreateGoalSchema = z.object({
  kind: z.literal("goal"),
  title: z.string().min(1).max(150),
  category: z.string().max(60).default("personal"),
  target_date: z.string().nullable().optional(),
  progress_pct: z.number().int().min(0).max(100).default(0),
});

const UpdateGoalProgressSchema = z.object({
  kind: z.literal("update_goal"),
  id: z.string().min(1),
  progress_pct: z.number().int().min(0).max(100).optional(),
  status: z.enum(["active", "completed", "paused"]).optional(),
});

const CreateJournalSchema = z.object({
  kind: z.literal("journal"),
  entry_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sleep_hours: z.number().min(0).max(24).nullable().optional(),
  exercise_minutes: z.number().int().min(0).max(1440).nullable().optional(),
  energy_level: z.number().int().min(1).max(5).nullable().optional(),
  reflection: z.string().max(1500).default(""),
});

const HabitsPostSchema = z.discriminatedUnion("kind", [
  CreateHabitSchema,
  UpdateHabitSchema,
  ToggleHabitLogSchema,
  CreateGoalSchema,
  UpdateGoalProgressSchema,
  CreateJournalSchema,
]);

export async function GET() {
  try {
    const ctx = await requireAuthContext("habits:get");
    const [profile, habits, habitLogs, personalGoals, routineJournals] = await Promise.all([
      getProfile(ctx),
      listTable<Habit>(ctx, "habits", (s) => s.habits),
      listTable<HabitLog>(ctx, "habit_logs", (s) => s.habitLogs),
      listTable<PersonalGoal>(ctx, "personal_goals", (s) => s.personalGoals),
      listTable<RoutineJournal>(ctx, "routine_journals", (s) => s.routineJournals, {
        column: "entry_date",
      }),
    ]);

    const timezone = profile.timezone || "Asia/Kolkata";
    const now = new Date();
    const todayDateKey = formatDateKeyInTz(now, timezone);
    const last14Days = getRecentDateKeysInTz(14, now, timezone);

    const habitStats = habits.map((h) => ({
      habitId: h.id,
      ...computeHabitStreak(
        habitLogs.filter((l) => l.habit_id === h.id),
        now,
        timezone
      ),
    }));

    return ok({
      timezone,
      todayDateKey,
      last14Days,
      habits,
      habitLogs,
      habitStats,
      personalGoals,
      routineJournals,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireAuthContext("habits:post");
    const body = HabitsPostSchema.parse(await req.json());

    if (body.kind === "habit") {
      const habit: Habit = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        name: body.name,
        description: body.description,
        frequency: body.frequency,
        target_days_per_week: body.target_days_per_week,
        custom_days: body.custom_days,
        color: body.color,
        is_active: true,
      };
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore(ctx).habits.push(habit);
      } else {
        const { error } = await ctx.supabase.from("habits").insert(habit);
        if (error) throw error;
      }
      return ok({ habit }, 201);
    }

    if (body.kind === "update_habit") {
      if (ctx.isDemo || !ctx.supabase) {
        const habit = getDemoStore(ctx).habits.find((h) => h.id === body.id);
        if (!habit) throw new ApiError(404, "NOT_FOUND", "Habit not found.");
        if (body.name !== undefined) habit.name = body.name;
        if (body.frequency !== undefined) habit.frequency = body.frequency;
        if (body.target_days_per_week !== undefined)
          habit.target_days_per_week = body.target_days_per_week;
        if (body.is_active !== undefined) habit.is_active = body.is_active;
        return ok({ habit });
      }
      const { data, error } = await ctx.supabase
        .from("habits")
        .update({
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.frequency !== undefined ? { frequency: body.frequency } : {}),
          ...(body.target_days_per_week !== undefined
            ? { target_days_per_week: body.target_days_per_week }
            : {}),
          ...(body.is_active !== undefined ? { is_active: body.is_active } : {}),
        })
        .eq("id", body.id)
        .eq("user_id", ctx.userId)
        .select("*")
        .single();
      if (error || !data) throw new ApiError(404, "NOT_FOUND", "Habit not found.");
      return ok({ habit: data });
    }

    if (body.kind === "toggle_log") {
      if (ctx.isDemo || !ctx.supabase) {
        const logs = getDemoStore(ctx).habitLogs;
        const existing = logs.find(
          (l) => l.habit_id === body.habit_id && l.log_date.slice(0, 10) === body.log_date
        );
        if (existing) {
          existing.completed = !existing.completed;
          return ok({ log: existing });
        }
        const created: HabitLog = {
          id: crypto.randomUUID(),
          user_id: ctx.userId,
          habit_id: body.habit_id,
          log_date: body.log_date,
          completed: true,
          notes: "",
        };
        logs.push(created);
        return ok({ log: created }, 201);
      }

      const { data: existing } = await ctx.supabase
        .from("habit_logs")
        .select("*")
        .eq("user_id", ctx.userId)
        .eq("habit_id", body.habit_id)
        .eq("log_date", body.log_date)
        .maybeSingle();

      if (existing) {
        const { data } = await ctx.supabase
          .from("habit_logs")
          .update({ completed: !existing.completed })
          .eq("id", existing.id)
          .eq("user_id", ctx.userId)
          .select("*")
          .single();
        return ok({ log: data });
      }

      const created: HabitLog = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        habit_id: body.habit_id,
        log_date: body.log_date,
        completed: true,
        notes: "",
      };
      const { error } = await ctx.supabase.from("habit_logs").insert(created);
      if (error) throw error;
      return ok({ log: created }, 201);
    }

    if (body.kind === "goal") {
      const goal: PersonalGoal = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        title: body.title,
        category: body.category,
        target_date: body.target_date ?? null,
        progress_pct: body.progress_pct,
        milestones: [],
        status: "active",
      };
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore(ctx).personalGoals.push(goal);
      } else {
        const { error } = await ctx.supabase.from("personal_goals").insert(goal);
        if (error) throw error;
      }
      return ok({ goal }, 201);
    }

    if (body.kind === "update_goal") {
      if (ctx.isDemo || !ctx.supabase) {
        const g = getDemoStore(ctx).personalGoals.find((x) => x.id === body.id);
        if (!g) throw new ApiError(404, "NOT_FOUND", "Goal not found.");
        if (body.progress_pct !== undefined) g.progress_pct = body.progress_pct;
        if (body.status !== undefined) g.status = body.status;
        return ok({ goal: g });
      }
      const { data, error } = await ctx.supabase
        .from("personal_goals")
        .update({
          ...(body.progress_pct !== undefined ? { progress_pct: body.progress_pct } : {}),
          ...(body.status !== undefined ? { status: body.status } : {}),
        })
        .eq("id", body.id)
        .eq("user_id", ctx.userId)
        .select("*")
        .single();
      if (error || !data) throw new ApiError(404, "NOT_FOUND", "Goal not found.");
      return ok({ goal: data });
    }

    // routine journal
    const journal: RoutineJournal = {
      id: crypto.randomUUID(),
      user_id: ctx.userId,
      entry_date: body.entry_date,
      sleep_hours: body.sleep_hours ?? null,
      exercise_minutes: body.exercise_minutes ?? null,
      energy_level: body.energy_level ?? null,
      reflection: body.reflection,
    };
    if (ctx.isDemo || !ctx.supabase) {
      const store = getDemoStore(ctx);
      const idx = store.routineJournals.findIndex((j) => j.entry_date === body.entry_date);
      if (idx >= 0) store.routineJournals[idx] = journal;
      else store.routineJournals.unshift(journal);
    } else {
      const { error } = await ctx.supabase
        .from("routine_journals")
        .upsert(journal, { onConflict: "user_id,entry_date" });
      if (error) throw error;
    }
    return ok({ journal }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
