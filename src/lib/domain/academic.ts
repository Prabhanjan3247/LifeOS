import type {
  Assessment,
  AssessmentTemplateItem,
  AttendanceRecord,
  Course,
  CourseAttendanceSnapshot,
  GradeBoundary,
  GradingScheme,
  Semester,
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

/**
 * PES University standard non-lab course template (100 total):
 * ISA 1: 40 -> 20 | ISA 2: 40 -> 20 | Assignments: 10 -> 10 | ESA: 100 -> 50
 */
export const DEFAULT_PES_STANDARD_TEMPLATE: AssessmentTemplateItem[] = [
  { title: "ISA 1", kind: "isa", max_marks: 40, weight_pct: 20 },
  { title: "ISA 2", kind: "isa", max_marks: 40, weight_pct: 20 },
  { title: "Assignments", kind: "assignment", max_marks: 10, weight_pct: 10 },
  { title: "ESA", kind: "esa", max_marks: 100, weight_pct: 50 },
];

/**
 * PES University 5-credit lab-inclusive course template (100 total):
 * ISA 1: 40 -> 20 | ISA 2: 40 -> 20 | Assignments: 10 -> 10
 * ESA (100) + Lab (20) = 120 combined -> scaled to 50: ((ESA + Lab) / 120) * 50
 */
export const DEFAULT_PES_LAB_TEMPLATE: AssessmentTemplateItem[] = [
  { title: "ISA 1", kind: "isa", max_marks: 40, weight_pct: 20 },
  { title: "ISA 2", kind: "isa", max_marks: 40, weight_pct: 20 },
  { title: "Assignments", kind: "assignment", max_marks: 10, weight_pct: 10 },
  {
    title: "ESA",
    kind: "esa",
    max_marks: 100,
    weight_pct: 50,
    scaling_group: "esa_lab",
    group_weight_pct: 50,
  },
  {
    title: "Laboratory Examination",
    kind: "lab",
    max_marks: 20,
    weight_pct: 0,
    scaling_group: "esa_lab",
    group_weight_pct: 50,
  },
];

// Backward-compatible export alias
export const DEFAULT_PES_ASSESSMENT_TEMPLATE = DEFAULT_PES_STANDARD_TEMPLATE;

export function getSuggestedTemplateForCourse(credits: number, hasLab?: boolean): AssessmentTemplateItem[] {
  const useLab = hasLab !== undefined ? hasLab : credits >= 5;
  return useLab ? DEFAULT_PES_LAB_TEMPLATE : DEFAULT_PES_STANDARD_TEMPLATE;
}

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
  hasLab: boolean;
  /** Marks earned out of total possible weight completed so far (including what-if if passed) */
  weightedObtainedMarks: number;
  completedWeightPct: number;
  /** Weight & percentage strictly from saved actual assessments (unaffected by what-if) */
  actualCompletedWeightPct: number;
  actualPercentage: number | null;
  actualGrade: string;
  /** Simulated percentage including what-if overrides */
  projectedPercentage: number;
  hasSimulation: boolean;
  /** True only when all course assessments have actual marks (no missing assessments, no what-if overrides) */
  isActualComplete: boolean;
  internalMarksObtained: number;
  internalMarksMax: number;
  esaLabCombinedObtained: number | null;
  esaLabCombinedMax: number | null;
  esaLabScaledContribution: number | null;
  totalConfiguredWeightPct: number;
  isSchemeComplete: boolean;
  schemeWarning: string | null;
  performanceLabel: "finalized" | "current_estimate" | "incomplete_scheme" | "no_grades";
  grade: string;
  gradePoints: number;
}

function validateAndClampMark(marks: number, maxMarks: number): number {
  if (!Number.isFinite(marks) || marks < 0) {
    throw new Error(`Invalid negative or non-finite marks: ${marks}`);
  }
  if (marks > maxMarks) {
    throw new Error(`Obtained marks (${marks}) cannot exceed maximum marks (${maxMarks}).`);
  }
  return marks;
}

/**
 * Computes deterministic course marks supporting both independent assessments and
 * combined scaling groups (such as PES University 5-credit ESA + Lab out of 120 scaled to 50).
 */
export function computeCourseScore(
  course: Course,
  assessments: Assessment[],
  boundaries: GradeBoundary[],
  whatIfOverrides?: Record<string, number>,
  options?: { strictValidation?: boolean }
): CourseScoreResult {
  const courseAssessments = assessments.filter((a) => a.course_id === course.id);
  let weightedObtainedMarks = 0;
  let completedWeightPct = 0;
  let internalMarksObtained = 0;
  let internalMarksMax = 0;
  let missingCount = 0;
  let usedOverride = false;

  const grouped = new Map<string, Assessment[]>();
  const ungrouped: Assessment[] = [];

  for (const a of courseAssessments) {
    if (a.scaling_group) {
      const list = grouped.get(a.scaling_group) ?? [];
      list.push(a);
      grouped.set(a.scaling_group, list);
    } else {
      ungrouped.push(a);
    }
  }

  for (const a of ungrouped) {
    if (a.max_marks <= 0) continue;
    if (a.kind === "isa" || a.kind === "assignment" || a.kind === "quiz") {
      internalMarksMax += a.weight_pct;
    }

    const override = whatIfOverrides?.[a.id];
    if (override !== undefined) usedOverride = true;
    const rawMarks = override !== undefined ? override : a.obtained_marks;
    if (rawMarks === null || rawMarks === undefined) {
      missingCount += 1;
      continue;
    }

    const validMarks = options?.strictValidation
      ? validateAndClampMark(rawMarks, a.max_marks)
      : Math.max(0, Math.min(rawMarks, a.max_marks));

    const contribution = (validMarks / a.max_marks) * a.weight_pct;
    weightedObtainedMarks += contribution;
    completedWeightPct += a.weight_pct;
    if (a.kind === "isa" || a.kind === "assignment" || a.kind === "quiz") {
      internalMarksObtained += contribution;
    }
  }

  let esaLabCombinedObtained: number | null = null;
  let esaLabCombinedMax: number | null = null;
  let esaLabScaledContribution: number | null = null;

  for (const [groupName, members] of grouped.entries()) {
    const groupWeight =
      members.find((m) => m.group_weight_pct && m.group_weight_pct > 0)?.group_weight_pct ??
      members.reduce((acc, m) => acc + m.weight_pct, 0);

    let sumObtained = 0;
    let sumMax = 0;
    let allPresent = true;

    for (const m of members) {
      if (m.max_marks <= 0) continue;
      const override = whatIfOverrides?.[m.id];
      if (override !== undefined) usedOverride = true;
      const rawMarks = override !== undefined ? override : m.obtained_marks;
      sumMax += m.max_marks;
      if (rawMarks === null || rawMarks === undefined) {
        allPresent = false;
        missingCount += 1;
      } else {
        const validMarks = options?.strictValidation
          ? validateAndClampMark(rawMarks, m.max_marks)
          : Math.max(0, Math.min(rawMarks, m.max_marks));
        sumObtained += validMarks;
      }
    }

    if (groupName === "esa_lab") {
      esaLabCombinedMax = sumMax;
    }

    // Combined group scaling only applies once all parts of the combined total exist
    if (allPresent && sumMax > 0) {
      const scaled = (sumObtained / sumMax) * groupWeight;
      weightedObtainedMarks += scaled;
      completedWeightPct += groupWeight;
      if (groupName === "esa_lab") {
        esaLabCombinedObtained = sumObtained;
        esaLabScaledContribution = Math.round(scaled * 10000) / 10000;
      }
    }
  }

  let actualCompletedWeightPct = completedWeightPct;
  let actualPercentage: number | null =
    completedWeightPct > 0
      ? Math.round(((weightedObtainedMarks / completedWeightPct) * 100) * 10000) / 10000
      : null;
  let actualGrade = completedWeightPct > 0 ? resolveGradeFromBoundaries(actualPercentage ?? 0, boundaries).grade : "N/A";

  if (usedOverride) {
    const baseline = computeCourseScore(course, assessments, boundaries, undefined, options);
    actualCompletedWeightPct = baseline.completedWeightPct;
    actualPercentage = baseline.completedWeightPct > 0 ? baseline.projectedPercentage : null;
    actualGrade = baseline.grade;
  }

  const projectedPercentage =
    completedWeightPct > 0
      ? Math.round(((weightedObtainedMarks / completedWeightPct) * 100) * 10000) / 10000
      : 0;

  const totalConfiguredWeightPct =
    Math.round(
      (ungrouped.reduce((acc, a) => acc + (a.max_marks > 0 ? a.weight_pct : 0), 0) +
        Array.from(grouped.values()).reduce((acc, members) => {
          const gw =
            members.find((m) => m.group_weight_pct && m.group_weight_pct > 0)?.group_weight_pct ??
            members.reduce((s, m) => s + m.weight_pct, 0);
          return acc + gw;
        }, 0)) *
        100
    ) / 100;

  const isSchemeComplete =
    courseAssessments.length > 0 && Math.abs(totalConfiguredWeightPct - 100) <= 0.5;

  const isActualComplete =
    courseAssessments.length > 0 && missingCount === 0 && !usedOverride && isSchemeComplete;

  const resolved = resolveGradeFromBoundaries(projectedPercentage, boundaries);

  const schemeWarning =
    courseAssessments.length === 0
      ? "No assessments defined yet for this course."
      : totalConfiguredWeightPct < 99.5
        ? `Incomplete assessment scheme (${totalConfiguredWeightPct}% of 100% defined). Add remaining component (e.g. ISA 2 or ESA) before relying on projections.`
        : totalConfiguredWeightPct > 100.5
          ? `Over-allocated assessment weights (${totalConfiguredWeightPct}% > 100%). Adjust weights to total 100%.`
          : null;

  const performanceLabel: CourseScoreResult["performanceLabel"] =
    completedWeightPct <= 0
      ? "no_grades"
      : !isSchemeComplete
        ? "incomplete_scheme"
        : isActualComplete
          ? "finalized"
          : "current_estimate";

  return {
    courseId: course.id,
    code: course.code,
    title: course.title,
    credits: course.credits,
    hasLab: Boolean(course.has_lab || grouped.has("esa_lab")),
    weightedObtainedMarks: Math.round(weightedObtainedMarks * 10000) / 10000,
    completedWeightPct: Math.round(completedWeightPct * 100) / 100,
    actualCompletedWeightPct: Math.round(actualCompletedWeightPct * 100) / 100,
    actualPercentage,
    actualGrade,
    projectedPercentage,
    hasSimulation: usedOverride,
    isActualComplete,
    internalMarksObtained: Math.round(internalMarksObtained * 10000) / 10000,
    internalMarksMax: Math.round(internalMarksMax * 100) / 100,
    esaLabCombinedObtained,
    esaLabCombinedMax,
    esaLabScaledContribution,
    totalConfiguredWeightPct,
    isSchemeComplete,
    schemeWarning,
    performanceLabel,
    grade: completedWeightPct > 0 ? resolved.grade : "N/A",
    gradePoints: completedWeightPct > 0 ? resolved.grade_points : 0,
  };
}

export interface SgpaResult {
  sgpa: number;
  actualSgpa: number | null;
  totalCredits: number;
  actualCompletedCredits: number;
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
  let actualCompletedCredits = 0;
  let actualWeightedPoints = 0;

  for (const cr of courseResults) {
    if (cr.completedWeightPct <= 0) continue;
    totalCredits += cr.credits;
    weightedPoints += cr.credits * cr.gradePoints;
    if (cr.isActualComplete) {
      actualCompletedCredits += cr.credits;
      actualWeightedPoints += cr.credits * cr.gradePoints;
    }
  }

  const sgpa = totalCredits > 0 ? Math.round((weightedPoints / totalCredits) * 100) / 100 : 0;
  const actualSgpa =
    actualCompletedCredits > 0
      ? Math.round((actualWeightedPoints / actualCompletedCredits) * 100) / 100
      : null;

  return { sgpa, actualSgpa, totalCredits, actualCompletedCredits, courseResults };
}

export function computeCgpa(semesterSummaries: Array<{ sgpa: number | null; totalCredits: number }>): number {
  let totalCredits = 0;
  let totalQualityPoints = 0;
  for (const s of semesterSummaries) {
    if (s.sgpa === null || s.totalCredits <= 0) continue;
    totalCredits += s.totalCredits;
    totalQualityPoints += s.sgpa * s.totalCredits;
  }
  return totalCredits > 0 ? Math.round((totalQualityPoints / totalCredits) * 100) / 100 : 0;
}

/**
 * Computes actual cumulative CGPA strictly from completed courses & recorded historical
 * semesters (never using projected/what-if grades).
 */
export function computeActualAndProjectedCgpa(
  semesters: Semester[],
  courses: Course[],
  assessments: Assessment[],
  scheme: Pick<GradingScheme, "grade_boundaries">
): { actualCgpa: number | null; projectedCgpa: number } {
  const actualEntries: Array<{ sgpa: number | null; totalCredits: number }> = [];
  const projectedEntries: Array<{ sgpa: number | null; totalCredits: number }> = [];

  for (const sem of semesters) {
    const semCourses = courses.filter((c) => c.semester_id === sem.id);
    if (semCourses.length > 0) {
      const res = computeSemesterSgpa(semCourses, assessments, scheme);
      if (res.actualSgpa !== null && res.actualCompletedCredits > 0) {
        actualEntries.push({ sgpa: res.actualSgpa, totalCredits: res.actualCompletedCredits });
      }
      if (res.totalCredits > 0) {
        projectedEntries.push({ sgpa: res.sgpa, totalCredits: res.totalCredits });
      }
    } else if (sem.recorded_sgpa !== null && sem.recorded_sgpa !== undefined && sem.recorded_credits) {
      actualEntries.push({ sgpa: sem.recorded_sgpa, totalCredits: sem.recorded_credits });
      projectedEntries.push({ sgpa: sem.recorded_sgpa, totalCredits: sem.recorded_credits });
    }
  }

  return {
    actualCgpa: actualEntries.length > 0 ? computeCgpa(actualEntries) : null,
    projectedCgpa: computeCgpa(projectedEntries),
  };
}

export interface RequiredEsaResult {
  targetGrade: string;
  targetMinPct: number;
  requiredEsaMarks: number;
  maxEsaMarks: number;
  achievable: boolean;
  alreadyAchieved: boolean;
  hasMissingInternalOrLab: boolean;
  assumptions: string[];
  internalMarksObtained: number;
  internalMarksMax: number;
  note: string;
}

function ceilTwoDecimalsSafe(val: number): number {
  if (val <= 1e-9) return 0;
  return Math.ceil((val - 1e-9) * 100) / 100;
}

/**
 * Calculates the exact ESA score required to hit a target grade in a course,
 * respecting combined ESA + Lab scaling for 5-credit lab courses as well as
 * standard 40/40/10/100 PES grading: (Target - Internal) * 2.
 */
export function computeRequiredEsaMarks(
  course: Course,
  assessments: Assessment[],
  boundaries: GradeBoundary[],
  targetGrade: string,
  whatIfOverrides?: Record<string, number>
): RequiredEsaResult {
  const targetBoundary = boundaries.find(
    (b) => b.grade.toUpperCase() === targetGrade.toUpperCase()
  );
  if (!targetBoundary) {
    return {
      targetGrade,
      targetMinPct: 0,
      requiredEsaMarks: 0,
      maxEsaMarks: 100,
      achievable: false,
      alreadyAchieved: false,
      hasMissingInternalOrLab: false,
      assumptions: [],
      internalMarksObtained: 0,
      internalMarksMax: 50,
      note: `Unknown grade '${targetGrade}'.`,
    };
  }

  const courseAssessments = assessments.filter((a) => a.course_id === course.id);
  const esa = courseAssessments.find((a) => a.kind === "esa");
  if (!esa || esa.max_marks <= 0) {
    return {
      targetGrade,
      targetMinPct: targetBoundary.min_percentage,
      requiredEsaMarks: 0,
      maxEsaMarks: 100,
      achievable: false,
      alreadyAchieved: false,
      hasMissingInternalOrLab: true,
      assumptions: ["No ESA assessment configured for this course."],
      internalMarksObtained: 0,
      internalMarksMax: 50,
      note: "No ESA assessment configured for this course.",
    };
  }

  let internalObtained = 0;
  let internalMax = 0;
  const missingInternalTitles: string[] = [];

  for (const a of courseAssessments) {
    if (a.id === esa.id) continue;
    // Only skip assessments in the SAME non-null scaling group (e.g. Lab paired with ESA)
    if (esa.scaling_group && a.scaling_group === esa.scaling_group) continue;
    if (a.max_marks <= 0) continue;

    internalMax += a.weight_pct;
    const raw = whatIfOverrides?.[a.id] ?? a.obtained_marks;
    if (raw === null || raw === undefined) {
      missingInternalTitles.push(a.title);
      continue;
    }
    internalObtained += (Math.max(0, Math.min(raw, a.max_marks)) / a.max_marks) * a.weight_pct;
  }

  const assumptions: string[] = [];
  if (missingInternalTitles.length > 0) {
    assumptions.push(
      `Missing ${missingInternalTitles.join(", ")} mark(s); assumes 0 until entered or simulated.`
    );
  }

  const neededFromFinalBlock = Math.max(0, targetBoundary.min_percentage - internalObtained);

  if (esa.scaling_group) {
    const groupMembers = courseAssessments.filter((a) => a.scaling_group === esa.scaling_group);
    const groupWeight =
      groupMembers.find((m) => m.group_weight_pct && m.group_weight_pct > 0)?.group_weight_pct ??
      50;
    const totalGroupMax = groupMembers.reduce((acc, m) => acc + m.max_marks, 0);
    const labMember = groupMembers.find((m) => m.id !== esa.id);
    const rawLabMarks = labMember ? (whatIfOverrides?.[labMember.id] ?? labMember.obtained_marks) : null;
    const labMissing = Boolean(labMember && (rawLabMarks === null || rawLabMarks === undefined));
    const labMarks = rawLabMarks !== null && rawLabMarks !== undefined
      ? Math.max(0, Math.min(rawLabMarks, labMember?.max_marks ?? 20))
      : 0;

    if (labMissing && labMember) {
      assumptions.push(`Missing ${labMember.title} mark; assumes 0/${labMember.max_marks}.`);
    }

    // ((ESA + Lab) / totalGroupMax) * groupWeight >= neededFromFinalBlock
    const neededCombined = (neededFromFinalBlock / groupWeight) * totalGroupMax;
    const rawRequiredEsa = neededCombined - labMarks;
    const alreadyAchieved = rawRequiredEsa <= 1e-9;
    const requiredEsa = ceilTwoDecimalsSafe(rawRequiredEsa);
    const achievable = requiredEsa <= esa.max_marks;

    return {
      targetGrade: targetBoundary.grade,
      targetMinPct: targetBoundary.min_percentage,
      requiredEsaMarks: requiredEsa,
      maxEsaMarks: esa.max_marks,
      achievable,
      alreadyAchieved,
      hasMissingInternalOrLab: missingInternalTitles.length > 0 || labMissing,
      assumptions,
      internalMarksObtained: Math.round(internalObtained * 100) / 100,
      internalMarksMax: Math.round(internalMax * 100) / 100,
      note: alreadyAchieved
        ? `Target secured with current Internal + Lab marks (0/${esa.max_marks} ESA needed).`
        : achievable
          ? `Need ${requiredEsa}/${esa.max_marks} in ESA (with ${labMarks}/${labMember?.max_marks ?? 20} Lab) for grade ${targetBoundary.grade}.`
          : `Not achievable (would require ${requiredEsa}/${esa.max_marks} in ESA).`,
    };
  }

  const effectiveEsaWeight = esa.weight_pct > 0 ? esa.weight_pct : 50;
  const rawRequiredEsa = (neededFromFinalBlock / effectiveEsaWeight) * esa.max_marks;
  const alreadyAchieved = rawRequiredEsa <= 1e-9;
  const requiredEsa = ceilTwoDecimalsSafe(rawRequiredEsa);
  const achievable = requiredEsa <= esa.max_marks;

  return {
    targetGrade: targetBoundary.grade,
    targetMinPct: targetBoundary.min_percentage,
    requiredEsaMarks: requiredEsa,
    maxEsaMarks: esa.max_marks,
    achievable,
    alreadyAchieved,
    hasMissingInternalOrLab: missingInternalTitles.length > 0,
    assumptions,
    internalMarksObtained: Math.round(internalObtained * 100) / 100,
    internalMarksMax: Math.round(internalMax * 100) / 100,
    note: alreadyAchieved
      ? `Target secured with current internal marks (0/${esa.max_marks} ESA needed).`
      : achievable
        ? `Need ${requiredEsa}/${esa.max_marks} in ESA for grade ${targetBoundary.grade}.`
        : `Not achievable (would require ${requiredEsa}/${esa.max_marks} in ESA).`,
  };
}

export interface AttendanceStats {
  present: number;
  absent: number;
  excused: number;
  cancelled: number;
  conducted: number;
  percentage: number | null;
  displayPercentage: string;
  minRequiredPct: number;
  isShortage: boolean;
  classesNeededToRecover: number;
  safeToSkipClasses: number;
}

export function computeAttendanceStats(
  records: AttendanceRecord[],
  minRequiredPct: number = 75,
  latestSnapshot?: CourseAttendanceSnapshot | null
): AttendanceStats {
  let present = 0;
  let absent = 0;
  let excused = 0;
  let cancelled = 0;

  // When an aggregate portal baseline snapshot exists, only reconcile manual logs strictly AFTER effective_date
  // to avoid double-counting past sessions or fabricating individual session dates.
  const effectiveLogs = latestSnapshot
    ? records.filter((r) => r.session_date > latestSnapshot.effective_date)
    : records;

  for (const r of effectiveLogs) {
    if (r.status === "present") present += 1;
    else if (r.status === "absent") absent += 1;
    else if (r.status === "excused") excused += 1;
    else if (r.status === "cancelled") cancelled += 1;
  }

  const baseAttended = latestSnapshot ? latestSnapshot.attended_classes : 0;
  const baseConducted = latestSnapshot ? latestSnapshot.conducted_classes : 0;

  const attended = baseAttended + present + excused;
  const conducted = baseConducted + present + excused + absent;
  const percentage =
    conducted > 0 ? Math.round(((attended / conducted) * 100) * 100) / 100 : null;
  const displayPercentage =
    percentage !== null ? `${percentage}%` : "N/A — No classes recorded";

  const targetRatio = minRequiredPct / 100;
  const isShortage = percentage !== null && percentage < minRequiredPct;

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
    present: baseAttended + present,
    absent: Math.max(0, baseConducted - baseAttended) + absent,
    excused,
    cancelled,
    conducted,
    percentage,
    displayPercentage,
    minRequiredPct,
    isShortage,
    classesNeededToRecover,
    safeToSkipClasses,
  };
}

export interface FutureAttendanceSimulation {
  finalAttended: number;
  finalConducted: number;
  projectedPct: number | null;
  maxAchievablePct: number | null;
  meetsTarget: boolean;
  targetAchievableWithZeroAbsences: boolean;
  classesNeededToRecover: number;
  maxAdditionalAbsencesAllowed: number;
}

export function simulateFutureAttendance(input: {
  present: number;
  conducted: number;
  remainingScheduledClasses: number;
  plannedAbsences: number;
  minRequiredPct: number;
}): FutureAttendanceSimulation {
  const present = Math.max(0, Math.floor(input.present));
  const conducted = Math.max(present, Math.floor(input.conducted));
  const remaining = Math.max(0, Math.floor(input.remainingScheduledClasses));
  const plannedAbsences = Math.max(0, Math.min(remaining, Math.floor(input.plannedAbsences)));
  const minPct = Math.max(0, Math.min(100, input.minRequiredPct));
  const targetRatio = minPct / 100;

  const finalConducted = conducted + remaining;
  const finalAttended = present + (remaining - plannedAbsences);
  const projectedPct =
    finalConducted > 0
      ? Math.round((finalAttended / finalConducted) * 10000) / 100
      : null;

  const maxAttendedPossible = present + remaining;
  const maxAchievablePct =
    finalConducted > 0
      ? Math.round((maxAttendedPossible / finalConducted) * 10000) / 100
      : null;

  const meetsTarget = projectedPct !== null && projectedPct >= minPct;
  const targetAchievableWithZeroAbsences =
    maxAchievablePct !== null && maxAchievablePct >= minPct;

  let classesNeededToRecover = 0;
  if (projectedPct !== null && projectedPct < minPct && targetRatio < 1) {
    classesNeededToRecover = Math.max(
      0,
      Math.ceil((targetRatio * finalConducted - finalAttended) / (1 - targetRatio))
    );
  }

  let maxAdditionalAbsencesAllowed = 0;
  if (finalConducted > 0) {
    // (present + remaining - x) / finalConducted >= targetRatio -> x <= present + remaining - targetRatio * finalConducted
    maxAdditionalAbsencesAllowed = Math.max(
      0,
      Math.floor(present + remaining - targetRatio * finalConducted)
    );
  }

  return {
    finalAttended,
    finalConducted,
    projectedPct,
    maxAchievablePct,
    meetsTarget,
    targetAchievableWithZeroAbsences,
    classesNeededToRecover,
    maxAdditionalAbsencesAllowed,
  };
}

export function computeRequiredSgpaForTargetCgpa(input: {
  currentCgpa: number | null;
  completedCredits: number;
  targetCgpa: number;
  plannedRemainingCredits: number;
}): {
  requiredSgpa: number | null;
  achievable: boolean;
  alreadyAchieved: boolean;
  projectedFinalCgpaAt10: number;
  note: string;
} {
  const prevCgpa = input.currentCgpa ?? 0;
  const prevCr = Math.max(0, input.completedCredits);
  const remCr = Math.max(1, input.plannedRemainingCredits);
  const target = Math.max(0, Math.min(10, input.targetCgpa));

  const requiredSgpaRaw = (target * (prevCr + remCr) - prevCgpa * prevCr) / remCr;
  const requiredSgpa = Math.round(requiredSgpaRaw * 100) / 100;
  const maxCgpa = Math.round(((prevCgpa * prevCr + 10 * remCr) / (prevCr + remCr)) * 100) / 100;

  if (requiredSgpa <= 0) {
    return {
      requiredSgpa: 0,
      achievable: true,
      alreadyAchieved: true,
      projectedFinalCgpaAt10: maxCgpa,
      note: `Target CGPA ${target.toFixed(2)} is already secured with completed credits.`,
    };
  }
  if (requiredSgpa > 10) {
    return {
      requiredSgpa,
      achievable: false,
      alreadyAchieved: false,
      projectedFinalCgpaAt10: maxCgpa,
      note: `Requires ${requiredSgpa.toFixed(2)} SGPA (> 10.0 max). Best possible CGPA with 10.0 SGPA is ${maxCgpa.toFixed(2)}.`,
    };
  }
  return {
    requiredSgpa,
    achievable: true,
    alreadyAchieved: false,
    projectedFinalCgpaAt10: maxCgpa,
    note: `Need at least ${requiredSgpa.toFixed(2)} average SGPA across your next ${remCr} credits.`,
  };
}

const COURSE_PALETTE = [
  "#635BEB",
  "#0EA5E9",
  "#10B981",
  "#F59E0B",
  "#EC4899",
  "#8B5CF6",
  "#14B8A6",
  "#EF4444",
];

export function getCourseAccentColor(code: string): string {
  let hash = 0;
  for (let i = 0; i < code.length; i += 1) {
    hash = (hash * 31 + code.charCodeAt(i)) | 0;
  }
  return COURSE_PALETTE[Math.abs(hash) % COURSE_PALETTE.length];
}
