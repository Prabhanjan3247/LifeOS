import { describe, expect, it } from "vitest";
import {
  computeActualAndProjectedCgpa,
  computeAttendanceStats,
  computeCourseScore,
  computeRequiredEsaMarks,
  computeSemesterSgpa,
  DEFAULT_PES_GRADE_BOUNDARIES,
} from "@/lib/domain/academic";
import type { Assessment, AttendanceRecord, Course, Semester } from "@/types/lifeos";

describe("AcademicOS PES University Standard & 5-Credit Lab Grading", () => {
  const standardCourse: Course = {
    id: "c-std",
    user_id: "u1",
    semester_id: "s5",
    code: "UE23CS301",
    title: "Operating Systems",
    credits: 4,
    has_lab: false,
    instructor: "",
    min_attendance_pct: 75,
    syllabus_units: [],
  };

  const labCourse: Course = {
    id: "c-lab",
    user_id: "u1",
    semester_id: "s5",
    code: "UE23CS304",
    title: "Machine Learning & Lab",
    credits: 5,
    has_lab: true,
    instructor: "",
    min_attendance_pct: 75,
    syllabus_units: [],
  };

  it("computes standard non-lab course marks (ISA1/2 + ISA2/2 + Assign + ESA/2)", () => {
    const assessments: Assessment[] = [
      { id: "s1", user_id: "u1", course_id: "c-std", title: "ISA 1", kind: "isa", max_marks: 40, obtained_marks: 36, weight_pct: 20, status: "completed" },
      { id: "s2", user_id: "u1", course_id: "c-std", title: "ISA 2", kind: "isa", max_marks: 40, obtained_marks: 34, weight_pct: 20, status: "completed" },
      { id: "s3", user_id: "u1", course_id: "c-std", title: "Assignments", kind: "assignment", max_marks: 10, obtained_marks: 9, weight_pct: 10, status: "completed" },
      { id: "s4", user_id: "u1", course_id: "c-std", title: "ESA", kind: "esa", max_marks: 100, obtained_marks: 82, weight_pct: 50, status: "completed" },
    ];
    // 18 + 17 + 9 + 41 = 85 -> A (9)
    const res = computeCourseScore(standardCourse, assessments, DEFAULT_PES_GRADE_BOUNDARIES);
    expect(res.projectedPercentage).toBe(85);
    expect(res.grade).toBe("A");
    expect(res.isActualComplete).toBe(true);
  });

  it("computes 5-credit lab course using combined ((ESA + Lab)/120)*50 without independent ESA scaling", () => {
    const assessments: Assessment[] = [
      { id: "l1", user_id: "u1", course_id: "c-lab", title: "ISA 1", kind: "isa", max_marks: 40, obtained_marks: 28, weight_pct: 20, status: "completed" },
      { id: "l2", user_id: "u1", course_id: "c-lab", title: "ISA 2", kind: "isa", max_marks: 40, obtained_marks: 30, weight_pct: 20, status: "completed" },
      { id: "l3", user_id: "u1", course_id: "c-lab", title: "Assignments", kind: "assignment", max_marks: 10, obtained_marks: 8, weight_pct: 10, status: "completed" },
      { id: "l4", user_id: "u1", course_id: "c-lab", title: "ESA", kind: "esa", max_marks: 100, obtained_marks: 80, weight_pct: 50, scaling_group: "esa_lab", group_weight_pct: 50, status: "completed" },
      { id: "l5", user_id: "u1", course_id: "c-lab", title: "Laboratory Examination", kind: "lab", max_marks: 20, obtained_marks: 15, weight_pct: 0, scaling_group: "esa_lab", group_weight_pct: 50, status: "completed" },
    ];

    const res = computeCourseScore(labCourse, assessments, DEFAULT_PES_GRADE_BOUNDARIES);
    expect(res.internalMarksObtained).toBe(37);
    expect(res.esaLabCombinedObtained).toBe(95);
    expect(res.esaLabCombinedMax).toBe(120);
    expect(res.esaLabScaledContribution).toBeCloseTo(39.5833, 4);
    expect(res.projectedPercentage).toBeCloseTo(76.5833, 4);
    expect(res.grade).toBe("B");
  });

  it("handles zero marks, maximum marks, fractional marks, missing assessments, and invalid marks", () => {
    const zeroAssessments: Assessment[] = [
      { id: "z1", user_id: "u1", course_id: "c-lab", title: "ISA 1", kind: "isa", max_marks: 40, obtained_marks: 0, weight_pct: 20, status: "completed" },
      { id: "z2", user_id: "u1", course_id: "c-lab", title: "ISA 2", kind: "isa", max_marks: 40, obtained_marks: 0, weight_pct: 20, status: "completed" },
      { id: "z3", user_id: "u1", course_id: "c-lab", title: "Assignments", kind: "assignment", max_marks: 10, obtained_marks: 0, weight_pct: 10, status: "completed" },
      { id: "z4", user_id: "u1", course_id: "c-lab", title: "ESA", kind: "esa", max_marks: 100, obtained_marks: 0, weight_pct: 50, scaling_group: "esa_lab", group_weight_pct: 50, status: "completed" },
      { id: "z5", user_id: "u1", course_id: "c-lab", title: "Lab", kind: "lab", max_marks: 20, obtained_marks: 0, weight_pct: 0, scaling_group: "esa_lab", group_weight_pct: 50, status: "completed" },
    ];
    const zeroRes = computeCourseScore(labCourse, zeroAssessments, DEFAULT_PES_GRADE_BOUNDARIES);
    expect(zeroRes.projectedPercentage).toBe(0);
    expect(zeroRes.grade).toBe("F");

    const maxAssessments = zeroAssessments.map((a) => ({ ...a, obtained_marks: a.max_marks }));
    const maxRes = computeCourseScore(labCourse, maxAssessments, DEFAULT_PES_GRADE_BOUNDARIES);
    expect(maxRes.projectedPercentage).toBe(100);
    expect(maxRes.grade).toBe("S");

    // Fractional marks & missing ESA does not fabricate 0 for ESA
    const partialAssessments: Assessment[] = [
      { id: "p1", user_id: "u1", course_id: "c-std", title: "ISA 1", kind: "isa", max_marks: 40, obtained_marks: 33.5, weight_pct: 20, status: "completed" },
      { id: "p2", user_id: "u1", course_id: "c-std", title: "ESA", kind: "esa", max_marks: 100, obtained_marks: null, weight_pct: 50, status: "upcoming" },
    ];
    const partialRes = computeCourseScore(standardCourse, partialAssessments, DEFAULT_PES_GRADE_BOUNDARIES);
    expect(partialRes.isActualComplete).toBe(false);
    expect(partialRes.completedWeightPct).toBe(20);
    expect(partialRes.projectedPercentage).toBe(83.75);

    // Invalid negative / over-max marks rejected in strictValidation mode
    const invalidAssessments = [{ ...partialAssessments[0], obtained_marks: 45 }];
    expect(() =>
      computeCourseScore(standardCourse, invalidAssessments, DEFAULT_PES_GRADE_BOUNDARIES, undefined, {
        strictValidation: true,
      })
    ).toThrow();
  });

  it("calculates required ESA marks for target grades and separates actual CGPA from projected SGPA", () => {
    const assessments: Assessment[] = [
      { id: "m1", user_id: "u1", course_id: "c-lab", title: "ISA 1", kind: "isa", max_marks: 40, obtained_marks: 28, weight_pct: 20, status: "completed" },
      { id: "m2", user_id: "u1", course_id: "c-lab", title: "ISA 2", kind: "isa", max_marks: 40, obtained_marks: 30, weight_pct: 20, status: "completed" },
      { id: "m3", user_id: "u1", course_id: "c-lab", title: "Assignments", kind: "assignment", max_marks: 10, obtained_marks: 8, weight_pct: 10, status: "completed" },
      { id: "m4", user_id: "u1", course_id: "c-lab", title: "ESA", kind: "esa", max_marks: 100, obtained_marks: null, weight_pct: 50, scaling_group: "esa_lab", group_weight_pct: 50, status: "upcoming" },
      { id: "m5", user_id: "u1", course_id: "c-lab", title: "Lab", kind: "lab", max_marks: 20, obtained_marks: 15, weight_pct: 0, scaling_group: "esa_lab", group_weight_pct: 50, status: "completed" },
    ];
    // Internal = 37/50. To get A (80%): need 43/50 from (ESA+15)/120 * 50 => ESA+15 >= 103.2 => ESA >= 88.2
    const reqA = computeRequiredEsaMarks(labCourse, assessments, DEFAULT_PES_GRADE_BOUNDARIES, "A");
    expect(reqA.achievable).toBe(true);
    expect(reqA.requiredEsaMarks).toBe(88.2);

    // Regression: Standard non-lab course DBMS (34/40 ISA1 + 33/40 ISA2 + 9/10 Assign = 42.5/50 internal)
    const dbmsAssessments: Assessment[] = [
      { id: "d1", user_id: "u1", course_id: "c-std", title: "ISA 1", kind: "isa", max_marks: 40, obtained_marks: 34, weight_pct: 20, status: "completed" },
      { id: "d2", user_id: "u1", course_id: "c-std", title: "ISA 2", kind: "isa", max_marks: 40, obtained_marks: 33, weight_pct: 20, status: "completed" },
      { id: "d3", user_id: "u1", course_id: "c-std", title: "Assignments", kind: "assignment", max_marks: 10, obtained_marks: 9, weight_pct: 10, status: "completed" },
      { id: "d4", user_id: "u1", course_id: "c-std", title: "ESA", kind: "esa", max_marks: 100, obtained_marks: null, weight_pct: 50, status: "upcoming" },
    ];
    const reqDbmsS = computeRequiredEsaMarks(standardCourse, dbmsAssessments, DEFAULT_PES_GRADE_BOUNDARIES, "S");
    const reqDbmsA = computeRequiredEsaMarks(standardCourse, dbmsAssessments, DEFAULT_PES_GRADE_BOUNDARIES, "A");
    const reqDbmsB = computeRequiredEsaMarks(standardCourse, dbmsAssessments, DEFAULT_PES_GRADE_BOUNDARIES, "B");
    const reqDbmsE = computeRequiredEsaMarks(standardCourse, dbmsAssessments, DEFAULT_PES_GRADE_BOUNDARIES, "E");
    expect(reqDbmsS.achievable).toBe(true);
    expect(reqDbmsS.requiredEsaMarks).toBe(95);
    expect(reqDbmsA.achievable).toBe(true);
    expect(reqDbmsA.requiredEsaMarks).toBe(75);
    expect(reqDbmsB.achievable).toBe(true);
    expect(reqDbmsB.requiredEsaMarks).toBe(55);
    // Already achieved grade E (40%): 42.5 internal >= 40
    expect(reqDbmsE.alreadyAchieved).toBe(true);
    expect(reqDbmsE.requiredEsaMarks).toBe(0);

    // Unreachable when > 100 AND missing-internal warning
    const lowPartial: Assessment[] = [
      { id: "lp1", user_id: "u1", course_id: "c-std", title: "ISA 1", kind: "isa", max_marks: 40, obtained_marks: 30, weight_pct: 20, status: "completed" },
      { id: "lp2", user_id: "u1", course_id: "c-std", title: "ISA 2", kind: "isa", max_marks: 40, obtained_marks: null, weight_pct: 20, status: "upcoming" },
      { id: "lp3", user_id: "u1", course_id: "c-std", title: "ESA", kind: "esa", max_marks: 100, obtained_marks: null, weight_pct: 50, status: "upcoming" },
    ];
    const unreachableS = computeRequiredEsaMarks(standardCourse, lowPartial, DEFAULT_PES_GRADE_BOUNDARIES, "S");
    expect(unreachableS.achievable).toBe(false);
    expect(unreachableS.hasMissingInternalOrLab).toBe(true);

    // Hypothetical what-if marks preserve actual completion & actual grade separately
    const simRes = computeCourseScore(standardCourse, dbmsAssessments, DEFAULT_PES_GRADE_BOUNDARIES, { d4: 80 });
    expect(simRes.hasSimulation).toBe(true);
    expect(simRes.isActualComplete).toBe(false);
    expect(simRes.actualCompletedWeightPct).toBe(50);
    expect(simRes.completedWeightPct).toBe(100);
    expect(simRes.projectedPercentage).toBe(82.5);
    expect(simRes.actualPercentage).toBe(85); // 42.5 / 50 * 100 = 85% actual so far
    expect(simRes.actualGrade).toBe("A");

    const semesters: Semester[] = [
      { id: "s4", user_id: "u1", name: "Sem 4", term_number: 4, is_current: false, recorded_sgpa: 8.85, recorded_credits: 20 },
      { id: "s5", user_id: "u1", name: "Sem 5", term_number: 5, is_current: true },
    ];
    const cgpaSummary = computeActualAndProjectedCgpa(
      semesters,
      [labCourse],
      assessments,
      { grade_boundaries: DEFAULT_PES_GRADE_BOUNDARIES }
    );
    // Sem 5 is incomplete so actualCgpa comes strictly from Sem 4 (8.85), never projected!
    expect(cgpaSummary.actualCgpa).toBe(8.85);
    const sem5Sgpa = computeSemesterSgpa([labCourse], assessments, {
      grade_boundaries: DEFAULT_PES_GRADE_BOUNDARIES,
    });
    expect(sem5Sgpa.actualSgpa).toBeNull();
  });

  it("handles 0/0 attendance as null/N/A and computes exact recovery & safe skip counts", () => {
    const emptyAtt = computeAttendanceStats([], 75);
    expect(emptyAtt.percentage).toBeNull();
    expect(emptyAtt.displayPercentage).toBe("N/A — No classes recorded");
    expect(emptyAtt.isShortage).toBe(false);

    const shortageRecords: AttendanceRecord[] = [
      ...Array.from({ length: 13 }, (_, i) => ({
        id: `p${i}`,
        user_id: "u1",
        course_id: "c-std",
        session_date: "2026-11-01",
        status: "present" as const,
        topic: "",
      })),
      ...Array.from({ length: 6 }, (_, i) => ({
        id: `a${i}`,
        user_id: "u1",
        course_id: "c-std",
        session_date: "2026-11-02",
        status: "absent" as const,
        topic: "",
      })),
    ];

    const stats = computeAttendanceStats(shortageRecords, 75);
    expect(stats.isShortage).toBe(true);
    expect(stats.percentage).toBe(68.42);
    expect(stats.classesNeededToRecover).toBe(5);

    // Exact 75% threshold (15/20 = 75.00%) -> No additional classes required
    const exactRecords: AttendanceRecord[] = [
      ...Array.from({ length: 15 }, (_, i) => ({
        id: `ep${i}`,
        user_id: "u1",
        course_id: "c-std",
        session_date: "2026-11-01",
        status: "present" as const,
        topic: "",
      })),
      ...Array.from({ length: 5 }, (_, i) => ({
        id: `ea${i}`,
        user_id: "u1",
        course_id: "c-std",
        session_date: "2026-11-02",
        status: "absent" as const,
        topic: "",
      })),
    ];
    const exactStats = computeAttendanceStats(exactRecords, 75);
    expect(exactStats.percentage).toBe(75);
    expect(exactStats.isShortage).toBe(false);
    expect(exactStats.classesNeededToRecover).toBe(0);
    expect(exactStats.safeToSkipClasses).toBe(0);
  });
});
