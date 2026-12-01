import { z } from "zod";
import { handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { listTable } from "@/lib/data/repository";
import { computeHabitStreak } from "@/lib/domain/habits";
import type { Habit, HabitLog, PersonalGoal, RoutineJournal } from "@/types/lifeos";

const CreateHabitSchema = z.object({
  kind: z.literal("habit"),
  name: z.string().min(1).max(120),
  description: z.string().max(300).default(""),
  frequency: z.enum(["daily", "weekly", "custom"]).default("daily"),
  target_days_per_week: z.number().int().min(1).max(7).default(7),
  color: z.string().default("#10b981"),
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
  ToggleHabitLogSchema,
  CreateGoalSchema,
  CreateJournalSchema,
]);

export async function GET() {
  try {
    const ctx = await requireAuthContext("habits:get");
    const [habits, habitLogs, personalGoals, routineJournals] = await Promise.all([
      listTable<Habit>(ctx, "habits", (s) => s.habits),
      listTable<HabitLog>(ctx, "habit_logs", (s) => s.habitLogs),
      listTable<PersonalGoal>(ctx, "personal_goals", (s) => s.personalGoals),
      listTable<RoutineJournal>(ctx, "routine_journals", (s) => s.routineJournals),
    ]);

    const habitStats = habits.map((h) => ({
      habitId: h.id,
      ...computeHabitStreak(habitLogs.filter((l) => l.habit_id === h.id)),
    }));

    return ok({ habits, habitLogs, habitStats, personalGoals, routineJournals });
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
        custom_days: [0, 1, 2, 3, 4, 5, 6],
        color: body.color,
        is_active: true,
      };
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore().habits.push(habit);
      } else {
        const { error } = await ctx.supabase.from("habits").insert(habit);
        if (error) throw error;
      }
      return ok({ habit }, 201);
    }

    if (body.kind === "toggle_log") {
      if (ctx.isDemo || !ctx.supabase) {
        const logs = getDemoStore().habitLogs;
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
        getDemoStore().personalGoals.push(goal);
      } else {
        const { error } = await ctx.supabase.from("personal_goals").insert(goal);
        if (error) throw error;
      }
      return ok({ goal }, 201);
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
      const store = getDemoStore();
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
