"use client";

import * as React from "react";
import { toast } from "sonner";
import { CheckCircle2, Flame, Plus, Target } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { Habit, HabitLog, PersonalGoal, RoutineJournal } from "@/types/lifeos";

interface HabitsData {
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

  const [name, setName] = React.useState("");
  const [freq, setFreq] = React.useState<"daily" | "weekly" | "custom">("daily");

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
      if (json.ok) setData(json.data);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadHabits();
  }, [loadHabits]);

  async function handleToggleToday(habitId: string) {
    const today = new Date().toISOString().slice(0, 10);
    const res = await fetch("/api/habits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "toggle_log", habit_id: habitId, log_date: today }),
    });
    if (res.ok) void loadHabits();
  }

  async function handleCreateHabit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/habits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "habit", name, frequency: freq }),
    });
    if (res.ok) {
      toast.success("Habit created");
      setHabitModal(false);
      setName("");
      void loadHabits();
    }
  }

  async function handleSaveJournal(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/habits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "journal",
        entry_date: new Date().toISOString().slice(0, 10),
        sleep_hours: Number(sleepHours),
        exercise_minutes: Number(exerciseMin),
        energy_level: Number(energy),
        reflection,
      }),
    });
    if (res.ok) {
      toast.success("Daily routine journal logged");
      setReflection("");
      void loadHabits();
    }
  }

  if (loading || !data) return <Skeleton className="h-72" />;

  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">HabitOS</h1>
          <p className="text-xs text-muted-foreground">
            Consistency analytics, streaks, personal goals &amp; routine reflections
          </p>
        </div>
        <Button size="sm" onClick={() => setHabitModal(true)}>
          <Plus className="h-3.5 w-3.5" /> New Habit
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {data.habits.map((habit) => {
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
                  <Badge variant={doneToday ? "success" : "secondary"}>
                    {stats?.currentStreak ?? 0}d streak
                  </Badge>
                </div>
                <CardDescription>
                  30d consistency: {stats?.consistency30Pct ?? 0}% • Best: {stats?.longestStreak ?? 0}d
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button
                  size="sm"
                  variant={doneToday ? "secondary" : "default"}
                  className="w-full"
                  onClick={() => void handleToggleToday(habit.id)}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {doneToday ? "Completed Today" : "Mark Done Today"}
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
                <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                  <div className="h-full bg-indigo-600" style={{ width: `${g.progress_pct}%` }} />
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Daily Routine Journal</CardTitle>
            <CardDescription>Log sleep, exercise &amp; reflection neutrally for your own tracking</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveJournal} className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[11px] text-muted-foreground">Sleep (hrs)</label>
                  <Input
                    type="number"
                    step="0.5"
                    value={sleepHours}
                    onChange={(e) => setSleepHours(e.target.value)}
                  />
                </div>
                <div>
                  <label className="text-[11px] text-muted-foreground">Exercise (min)</label>
                  <Input
                    type="number"
                    value={exerciseMin}
                    onChange={(e) => setExerciseMin(e.target.value)}
                  />
                </div>
                <div>
                  <label className="text-[11px] text-muted-foreground">Energy (1-5)</label>
                  <Input
                    type="number"
                    min={1}
                    max={5}
                    value={energy}
                    onChange={(e) => setEnergy(e.target.value)}
                  />
                </div>
              </div>
              <Textarea
                rows={3}
                placeholder="How did today's routine go?"
                value={reflection}
                onChange={(e) => setReflection(e.target.value)}
              />
              <Button type="submit" size="sm">
                Save Today&apos;s Log
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      <Dialog open={habitModal} onOpenChange={setHabitModal}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Create Habit</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateHabit} className="space-y-3">
            <Input
              placeholder="Habit name (e.g. Meditate 10 min)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
            <Select value={freq} onChange={(e) => setFreq(e.target.value as typeof freq)}>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="custom">Custom</option>
            </Select>
            <Button type="submit" className="w-full">
              Create Habit
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
