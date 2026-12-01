import type {
  Assessment,
  AttendanceRecord,
  Course,
  GradeBoundary,
  GradingScheme,
} from "@/types/lifeos";

export const DEFAULT_PES_GRADE_BOUNDARIES: GradeBoundary[] = [
  { grade: "S", min_percentage: 90, grade_points: 10 },
  { grade: "A", min_percentage: 80, grade_points: 9 },
  { grade: "B", min_percentage: 70, grade_points: 8 },
  { grade: "C", min_percentage: 60, grade_points: 7 },
  { grade: "D", min_percentage: 50, grade_points: 6 },
  { grade: "E", min_percentage: 40, grade_points: 4 },
  { grade: "F", min_percentage: 0, grade_points: 0 },
];

export const DEFAULT_PES_ASSESSMENT_TEMPLATE = [
  { title: "ISA 1", kind: "isa" as const, max_marks: 50, weight_pct: 25 },
  { title: "ISA 2", kind: "isa" as const, max_marks: 50, weight_pct: 25 },
  { title: "Assignments & Lab", kind: "assignment" as const, max_marks: 20, weight_pct: 10 },
  { title: "ESA", kind: "esa" as const, max_marks: 100, weight_pct: 40 },
];

export function resolveGradeFromBoundaries(
  percentage: number,
  boundaries: GradeBoundary[]
): GradeBoundary {
  const sorted = [...boundaries].sort((a, b) => b.min_percentage - a.min_percentage);
  for (const b of sorted) {
    if (percentage >= b.min_percentage) {
      return b;
    }
  }
  return sorted[sorted.length - 1] ?? { grade: "F", min_percentage: 0, grade_points: 0 };
}

export interface CourseScoreResult {
  courseId: string;
  code: string;
  title: string;
  credits: number;
  weightedObtainedPct: number;
  completedWeightPct: number;
  projectedPercentage: number;
  grade: string;
  gradePoints: number;
}

export function computeCourseScore(
  course: Course,
  assessments: Assessment[],
  boundaries: GradeBoundary[],
  whatIfOverrides?: Record<string, number>
): CourseScoreResult {
  let weightedObtainedPct = 0;
  let completedWeightPct = 0;

  for (const a of assessments) {
    if (a.course_id !== course.id) continue;
    const override = whatIfOverrides?.[a.id];
    const marks = override !== undefined ? override : a.obtained_marks;
    if (marks === null || marks === undefined || a.max_marks <= 0) continue;

    const clampedMarks = Math.max(0, Math.min(marks, a.max_marks));
    const ratio = clampedMarks / a.max_marks;
    weightedObtainedPct += ratio * a.weight_pct;
    completedWeightPct += a.weight_pct;
  }

  // If only partial assessments are graded, normalize projected percentage over completed weights
  const projectedPercentage =
    completedWeightPct > 0
      ? Math.round(((weightedObtainedPct / completedWeightPct) * 100) * 100) / 100
      : 0;

  const resolved = resolveGradeFromBoundaries(projectedPercentage, boundaries);

  return {
    courseId: course.id,
    code: course.code,
    title: course.title,
    credits: course.credits,
    weightedObtainedPct: Math.round(weightedObtainedPct * 100) / 100,
    completedWeightPct: Math.round(completedWeightPct * 100) / 100,
    projectedPercentage,
    grade: resolved.grade,
    gradePoints: resolved.grade_points,
  };
}

export interface SgpaResult {
  sgpa: number;
  totalCredits: number;
  courseResults: CourseScoreResult[];
}

export function computeSemesterSgpa(
  courses: Course[],
  assessments: Assessment[],
  scheme: Pick<GradingScheme, "grade_boundaries">,
  whatIfOverrides?: Record<string, number>
): SgpaResult {
  const courseResults = courses.map((course) =>
    computeCourseScore(course, assessments, scheme.grade_boundaries, whatIfOverrides)
  );

  let totalCredits = 0;
  let weightedPoints = 0;

  for (const cr of courseResults) {
    if (cr.completedWeightPct <= 0) continue;
    totalCredits += cr.credits;
    weightedPoints += cr.credits * cr.gradePoints;
  }

  const sgpa = totalCredits > 0 ? Math.round((weightedPoints / totalCredits) * 100) / 100 : 0;
  return { sgpa, totalCredits, courseResults };
}

export function computeCgpa(semesterSummaries: Array<{ sgpa: number; totalCredits: number }>): number {
  let totalCredits = 0;
  let totalQualityPoints = 0;
  for (const s of semesterSummaries) {
    if (s.totalCredits <= 0) continue;
    totalCredits += s.totalCredits;
    totalQualityPoints += s.sgpa * s.totalCredits;
  }
  return totalCredits > 0 ? Math.round((totalQualityPoints / totalCredits) * 100) / 100 : 0;
}

export interface AttendanceStats {
  present: number;
  absent: number;
  excused: number;
  cancelled: number;
  conducted: number;
  percentage: number;
  minRequiredPct: number;
  isShortage: boolean;
  classesNeededToRecover: number;
  safeToSkipClasses: number;
}

export function computeAttendanceStats(
  records: AttendanceRecord[],
  minRequiredPct: number = 75
): AttendanceStats {
  let present = 0;
  let absent = 0;
  let excused = 0;
  let cancelled = 0;

  for (const r of records) {
    if (r.status === "present") present += 1;
    else if (r.status === "absent") absent += 1;
    else if (r.status === "excused") excused += 1;
    else if (r.status === "cancelled") cancelled += 1;
  }

  // Excused classes count as attended; cancelled classes are excluded from denominator
  const attended = present + excused;
  const conducted = attended + absent;
  const percentage = conducted > 0 ? Math.round(((attended / conducted) * 100) * 100) / 100 : 100;
  const targetRatio = minRequiredPct / 100;
  const isShortage = conducted > 0 && percentage < minRequiredPct;

  let classesNeededToRecover = 0;
  if (isShortage && targetRatio < 1) {
    // Solve (attended + x) / (conducted + x) >= targetRatio
    const raw = (targetRatio * conducted - attended) / (1 - targetRatio);
    classesNeededToRecover = Math.max(0, Math.ceil(raw));
  }

  let safeToSkipClasses = 0;
  if (!isShortage && conducted > 0 && targetRatio > 0) {
    // Solve attended / (conducted + y) >= targetRatio
    const raw = (attended - targetRatio * conducted) / targetRatio;
    safeToSkipClasses = Math.max(0, Math.floor(raw));
  }

  return {
    present,
    absent,
    excused,
    cancelled,
    conducted,
    percentage,
    minRequiredPct,
    isShortage,
    classesNeededToRecover,
    safeToSkipClasses,
  };
}
