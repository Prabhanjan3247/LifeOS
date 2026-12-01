"use client";

import * as React from "react";
import { toast } from "sonner";
import { Archive, CheckCircle2, Flame, Pencil, Plus, Target } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { Habit, HabitLog, PersonalGoal, RoutineJournal } from "@/types/lifeos";

interface HabitsData {
  timezone: string;
  todayDateKey: string;
  last14Days: string[];
  habits: Habit[];
  habitLogs: HabitLog[];
  habitStats: Array<{
    habitId: string;
    currentStreak: number;
    longestStreak: number;
    consistency30Pct: number;
  }>;
  personalGoals: PersonalGoal[];
  routineJournals: RoutineJournal[];
}

export default function HabitsPage() {
  const [data, setData] = React.useState<HabitsData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [habitModal, setHabitModal] = React.useState(false);
  const [editingHabit, setEditingHabit] = React.useState<Habit | null>(null);
  const [goalModal, setGoalModal] = React.useState(false);

  const [name, setName] = React.useState("");
  const [freq, setFreq] = React.useState<"daily" | "weekly" | "custom">("daily");
  const [customDays, setCustomDays] = React.useState<number[]>([1, 2, 3, 4, 5]);

  const [goalTitle, setGoalTitle] = React.useState("");
  const [goalDate, setGoalDate] = React.useState("");

  // Routine journal state
  const [sleepHours, setSleepHours] = React.useState("7.5");
  const [exerciseMin, setExerciseMin] = React.useState("30");
  const [energy, setEnergy] = React.useState("4");
  const [reflection, setReflection] = React.useState("");

  const loadHabits = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/habits");
      const json = await res.json();
      if (json.ok) {
        const d = json.data as HabitsData;
        setData(d);
        const todayEntry = d.routineJournals.find(
          (j) => j.entry_date.slice(0, 10) === d.todayDateKey
        );
        if (todayEntry) {
          if (todayEntry.sleep_hours !== null && todayEntry.sleep_hours !== undefined) {
            setSleepHours(String(todayEntry.sleep_hours));
          }
          if (todayEntry.exercise_minutes !== null && todayEntry.exercise_minutes !== undefined) {
            setExerciseMin(String(todayEntry.exercise_minutes));
          }
          if (todayEntry.energy_level !== null && todayEntry.energy_level !== undefined) {
            setEnergy(String(todayEntry.energy_level));
          }
          if (todayEntry.reflection) {
            setReflection(todayEntry.reflection);
          }
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadHabits();
  }, [loadHabits]);

  async function handleToggleDate(habitId: string, logDate: string) {
    const res = await fetch("/api/habits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "toggle_log", habit_id: habitId, log_date: logDate }),
    });
    if (res.ok) void loadHabits();
  }

  async function handleSaveHabit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/habits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        editingHabit
          ? { kind: "update_habit", id: editingHabit.id, name, frequency: freq }
          : {
              kind: "habit",
              name,
              frequency: freq,
              custom_days: freq === "custom" ? customDays : [0, 1, 2, 3, 4, 5, 6],
            }
      ),
    });
    if (res.ok) {
      toast.success(editingHabit ? "Habit updated" : "Habit created");
      setHabitModal(false);
      setEditingHabit(null);
      setName("");
      void loadHabits();
    }
  }

  async function handleArchiveHabit(habit: Habit) {
    const res = await fetch("/api/habits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "update_habit", id: habit.id, is_active: !habit.is_active }),
    });
    if (res.ok) {
      toast.success(habit.is_active ? "Habit archived" : "Habit restored");
      void loadHabits();
    }
  }

  async function handleCreateGoal(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/habits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "goal",
        title: goalTitle,
        target_date: goalDate || null,
      }),
    });
    if (res.ok) {
      toast.success("Goal created");
      setGoalModal(false);
      setGoalTitle("");
      void loadHabits();
    }
  }

  async function handleGoalProgress(goal: PersonalGoal, progressPct: number) {
    await fetch("/api/habits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "update_goal",
        id: goal.id,
        progress_pct: progressPct,
        status: progressPct >= 100 ? "completed" : "active",
      }),
    });
    void loadHabits();
  }

  async function handleSaveJournal(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/habits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "journal",
        entry_date: data?.todayDateKey || new Date().toISOString().slice(0, 10),
        sleep_hours: Number(sleepHours),
        exercise_minutes: Number(exerciseMin),
        energy_level: Number(energy),
        reflection,
      }),
    });
    if (res.ok) {
      toast.success("Daily routine journal saved");
      void loadHabits();
    }
  }

  if (loading || !data) return <Skeleton className="h-72" />;

  const today = data.todayDateKey;
  const last14Days = data.last14Days;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">HabitOS</h1>
          <p className="text-xs text-muted-foreground">
            Interactive habit calendars, undoable logs, goals &amp; routine journals
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setGoalModal(true)}>
            <Plus className="h-3.5 w-3.5" /> New Goal
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setEditingHabit(null);
              setName("");
              setHabitModal(true);
            }}
          >
            <Plus className="h-3.5 w-3.5" /> New Habit
          </Button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {data.habits
          .filter((h) => h.is_active)
          .map((habit) => {
            const stats = data.habitStats.find((s) => s.habitId === habit.id);
            const doneToday = data.habitLogs.some(
              (l) => l.habit_id === habit.id && l.log_date.slice(0, 10) === today && l.completed
            );
            return (
              <Card key={habit.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="flex items-center gap-2">
                      <Flame className="h-4 w-4 text-amber-500" />
                      {habit.name}
                    </CardTitle>
                    <div className="flex items-center gap-1">
                      <Badge variant={doneToday ? "success" : "secondary"}>
                        {stats?.currentStreak ?? 0}d
                      </Badge>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Edit ${habit.name}`}
                        onClick={() => {
                          setEditingHabit(habit);
                          setName(habit.name);
                          setFreq(habit.frequency);
                          setHabitModal(true);
                        }}
                        className="h-6 w-6"
                      >
                        <Pencil className="h-3 w-3" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Archive ${habit.name}`}
                        onClick={() => void handleArchiveHabit(habit)}
                        className="h-6 w-6"
                      >
                        <Archive className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>
                  <CardDescription>
                    30d consistency: {stats?.consistency30Pct ?? 0}% • Best: {stats?.longestStreak ?? 0}d
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {/* 14-day interactive habit calendar */}
                  <div className="grid grid-cols-7 gap-1">
                    {last14Days.map((ds) => {
                      const done = data.habitLogs.some(
                        (l) => l.habit_id === habit.id && l.log_date.slice(0, 10) === ds && l.completed
                      );
                      return (
                        <button
                          key={ds}
                          type="button"
                          title={`${ds} — click to toggle`}
                          aria-label={`${habit.name} on ${ds}`}
                          onClick={() => void handleToggleDate(habit.id, ds)}
                          className={`h-6 rounded text-[10px] font-mono transition-colors ${
                            done
                              ? "bg-emerald-500 text-white"
                              : "border border-border bg-muted/40 text-muted-foreground hover:bg-muted"
                          }`}
                        >
                          {ds.slice(8)}
                        </button>
                      );
                    })}
                  </div>

                  <Button
                    size="sm"
                    variant={doneToday ? "secondary" : "default"}
                    className="w-full"
                    onClick={() => void handleToggleDate(habit.id, today)}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {doneToday ? "Completed Today (Undo)" : "Mark Done Today"}
                  </Button>
                </CardContent>
              </Card>
            );
          })}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Target className="h-4 w-4 text-indigo-500" />
              Personal Goals &amp; Milestones
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.personalGoals.map((g) => (
              <div key={g.id} className="rounded-lg border border-border p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between font-semibold">
                  <span>{g.title}</span>
                  <Badge>{g.progress_pct}%</Badge>
                </div>
                <input
                  type="range"
                  aria-label={`Progress for ${g.title}`}
                  min={0}
                  max={100}
                  step={5}
                  value={g.progress_pct}
                  onChange={(e) => void handleGoalProgress(g, Number(e.target.value))}
                  className="w-full accent-indigo-600"
                />
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Daily Routine Journal</CardTitle>
            <CardDescription>Log sleep, exercise &amp; reflection neutrally</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleSaveJournal} className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label htmlFor="rj-sleep" className="text-[11px] text-muted-foreground">Sleep (hrs)</label>
                  <Input
                    id="rj-sleep"
                    type="number"
                    step="0.5"
                    value={sleepHours}
                    onChange={(e) => setSleepHours(e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="rj-ex" className="text-[11px] text-muted-foreground">Exercise (min)</label>
                  <Input
                    id="rj-ex"
                    type="number"
                    value={exerciseMin}
                    onChange={(e) => setExerciseMin(e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="rj-energy" className="text-[11px] text-muted-foreground">Energy (1-5)</label>
                  <Input
                    id="rj-energy"
                    type="number"
                    min={1}
                    max={5}
                    value={energy}
                    onChange={(e) => setEnergy(e.target.value)}
                  />
                </div>
              </div>
              <Textarea
                aria-label="Daily reflection"
                rows={2}
                placeholder="How did today's routine go?"
                value={reflection}
                onChange={(e) => setReflection(e.target.value)}
              />
              <Button type="submit" size="sm">
                Save Today&apos;s Log
              </Button>
            </form>

            {data.routineJournals.length > 0 && (
              <div className="space-y-1.5 border-t border-border pt-3 text-xs max-h-40 overflow-y-auto">
                {data.routineJournals.map((j) => (
                  <div key={j.id} className="rounded border border-border px-2.5 py-1.5">
                    <span className="font-mono font-medium">{j.entry_date}</span> •{" "}
                    {j.sleep_hours ?? "-"}h sleep • {j.exercise_minutes ?? 0}m exercise • Energy{" "}
                    {j.energy_level ?? "-"}/5
                    {j.reflection ? ` — ${j.reflection}` : ""}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={habitModal} onOpenChange={setHabitModal}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{editingHabit ? "Edit Habit" : "Create Habit"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveHabit} className="space-y-3">
            <Input
              aria-label="Habit name"
              placeholder="Habit name (e.g. Meditate 10 min)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
            <Select
              aria-label="Habit frequency"
              value={freq}
              onChange={(e) => setFreq(e.target.value as typeof freq)}
            >
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="custom">Custom Days</option>
            </Select>
            {freq === "custom" && (
              <div className="flex flex-wrap gap-1.5 text-xs">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((lbl, idx) => (
                  <button
                    key={lbl}
                    type="button"
                    onClick={() =>
                      setCustomDays((prev) =>
                        prev.includes(idx) ? prev.filter((d) => d !== idx) : [...prev, idx]
                      )
                    }
                    className={`rounded px-2 py-1 ${
                      customDays.includes(idx) ? "bg-indigo-600 text-white" : "bg-muted"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            )}
            <Button type="submit" className="w-full">
              {editingHabit ? "Save Habit" : "Create Habit"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={goalModal} onOpenChange={setGoalModal}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Create Personal Goal</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateGoal} className="space-y-3">
            <Input
              placeholder="Goal title"
              value={goalTitle}
              onChange={(e) => setGoalTitle(e.target.value)}
              required
            />
            <Input type="date" value={goalDate} onChange={(e) => setGoalDate(e.target.value)} />
            <Button type="submit" className="w-full">
              Create Goal
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
