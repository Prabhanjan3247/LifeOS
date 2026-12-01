import type { HabitLog } from "@/types/lifeos";

export interface HabitStreakStats {
  currentStreak: number;
  longestStreak: number;
  last30DaysCompleted: number;
  consistency30Pct: number;
}

export function computeHabitStreak(
  logs: HabitLog[],
  referenceDate: Date = new Date()
): HabitStreakStats {
  const completedDates = new Set(
    logs.filter((l) => l.completed).map((l) => l.log_date.slice(0, 10))
  );

  const toDateStr = (d: Date) => d.toISOString().slice(0, 10);

  // Current streak: check today or yesterday backwards
  let currentStreak = 0;
  const cursor = new Date(
    Date.UTC(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth(), referenceDate.getUTCDate())
  );

  if (!completedDates.has(toDateStr(cursor))) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }

  while (completedDates.has(toDateStr(cursor))) {
    currentStreak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }

  // Longest streak across all sorted dates
  const sortedDates = Array.from(completedDates).sort();
  let longestStreak = 0;
  let run = 0;
  let prevMs: number | null = null;
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;

  for (const ds of sortedDates) {
    const ms = new Date(`${ds}T00:00:00Z`).getTime();
    if (prevMs !== null && ms - prevMs === ONE_DAY_MS) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    prevMs = ms;
  }

  // Last 30 days consistency
  let last30DaysCompleted = 0;
  const check = new Date(
    Date.UTC(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth(), referenceDate.getUTCDate())
  );
  for (let i = 0; i < 30; i += 1) {
    if (completedDates.has(toDateStr(check))) last30DaysCompleted += 1;
    check.setUTCDate(check.getUTCDate() - 1);
  }

  return {
    currentStreak,
    longestStreak,
    last30DaysCompleted,
    consistency30Pct: Math.round((last30DaysCompleted / 30) * 100),
  };
}
