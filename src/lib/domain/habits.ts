import { formatDateKeyInTz } from "@/lib/utils";
import type { HabitLog } from "@/types/lifeos";

export interface HabitStreakStats {
  currentStreak: number;
  longestStreak: number;
  last30DaysCompleted: number;
  consistency30Pct: number;
}

function addDaysToYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function getRecentDateKeysInTz(
  count: number,
  referenceDate: Date = new Date(),
  timezone: string = "Asia/Kolkata"
): string[] {
  const todayKey = formatDateKeyInTz(referenceDate, timezone);
  return Array.from({ length: count }, (_, idx) =>
    addDaysToYmd(todayKey, -(count - 1 - idx))
  );
}

export function computeHabitStreak(
  logs: HabitLog[],
  referenceDate: Date = new Date(),
  timezone: string = "Asia/Kolkata"
): HabitStreakStats {
  const completedDates = new Set(
    logs.filter((l) => l.completed).map((l) => l.log_date.slice(0, 10))
  );

  const todayKey = formatDateKeyInTz(referenceDate, timezone);
  let cursorKey = completedDates.has(todayKey) ? todayKey : addDaysToYmd(todayKey, -1);

  let currentStreak = 0;
  while (completedDates.has(cursorKey)) {
    currentStreak += 1;
    cursorKey = addDaysToYmd(cursorKey, -1);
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

  let last30DaysCompleted = 0;
  for (let i = 0; i < 30; i += 1) {
    if (completedDates.has(addDaysToYmd(todayKey, -i))) last30DaysCompleted += 1;
  }

  return {
    currentStreak,
    longestStreak,
    last30DaysCompleted,
    consistency30Pct: Math.round((last30DaysCompleted / 30) * 100),
  };
}
