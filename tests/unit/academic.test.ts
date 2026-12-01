import { describe, expect, it } from "vitest";
import {
  computeAttendanceStats,
  computeCgpa,
  computeSemesterSgpa,
  DEFAULT_PES_GRADE_BOUNDARIES,
} from "@/lib/domain/academic";
import type { Assessment, AttendanceRecord, Course } from "@/types/lifeos";

describe("AcademicOS deterministic SGPA, What-If & Attendance calculations", () => {
  const courses: Course[] = [
    {
      id: "c1",
      user_id: "u1",
      semester_id: "s1",
      code: "UE23CS301",
      title: "Operating Systems",
      credits: 4,
      instructor: "",
      min_attendance_pct: 75,
      syllabus_units: [],
    },
    {
      id: "c2",
      user_id: "u1",
      semester_id: "s1",
      code: "UE23CS302",
      title: "DBMS",
      credits: 3,
      instructor: "",
      min_attendance_pct: 75,
      syllabus_units: [],
    },
  ];

  const assessments: Assessment[] = [
    { id: "a1", user_id: "u1", course_id: "c1", title: "ISA 1", kind: "isa", max_marks: 50, obtained_marks: 46, weight_pct: 25, status: "completed" }, // 92% -> S (10)
    { id: "a2", user_id: "u1", course_id: "c1", title: "ESA", kind: "esa", max_marks: 100, obtained_marks: null, weight_pct: 40, status: "upcoming" },
    { id: "b1", user_id: "u1", course_id: "c2", title: "ISA 1", kind: "isa", max_marks: 50, obtained_marks: 41, weight_pct: 25, status: "completed" }, // 82% -> A (9)
  ];

  it("computes PES-style SGPA and what-if ESA overrides accurately", () => {
    const base = computeSemesterSgpa(courses, assessments, {
      grade_boundaries: DEFAULT_PES_GRADE_BOUNDARIES,
    });
    // (4*10 + 3*9) / 7 = 67/7 = 9.57
    expect(base.sgpa).toBe(9.57);

    const whatIf = computeSemesterSgpa(
      courses,
      assessments,
      { grade_boundaries: DEFAULT_PES_GRADE_BOUNDARIES },
      { a2: 60 } // 60/100 ESA combined with 46/50 ISA-1 => (23 + 24)/65 = 72.31% -> B (8)
    );
    expect(whatIf.courseResults[0].grade).toBe("B");
    expect(whatIf.sgpa).toBe(8.43);

    expect(
      computeCgpa([
        { sgpa: 9.0, totalCredits: 20 },
        { sgpa: 8.5, totalCredits: 20 },
      ])
    ).toBe(8.75);
  });

  it("forecasts attendance recovery and safe skips accurately", () => {
    const shortageRecords: AttendanceRecord[] = [
      ...Array.from({ length: 13 }, (_, i) => ({
        id: `p${i}`,
        user_id: "u1",
        course_id: "c1",
        session_date: "2026-11-01",
        status: "present" as const,
        topic: "",
      })),
      ...Array.from({ length: 6 }, (_, i) => ({
        id: `a${i}`,
        user_id: "u1",
        course_id: "c1",
        session_date: "2026-11-02",
        status: "absent" as const,
        topic: "",
      })),
    ];

    const stats = computeAttendanceStats(shortageRecords, 75);
    expect(stats.isShortage).toBe(true);
    expect(stats.percentage).toBe(68.42);
    // (13 + x) / (19 + x) >= 0.75 => 13 + x >= 14.25 + 0.75x => 0.25x >= 1.25 => x = 5
    expect(stats.classesNeededToRecover).toBe(5);
    expect(stats.safeToSkipClasses).toBe(0);

    const healthyRecords: AttendanceRecord[] = Array.from({ length: 20 }, (_, i) => ({
      id: `h${i}`,
      user_id: "u1",
      course_id: "c1",
      session_date: "2026-11-01",
      status: "present" as const,
      topic: "",
    }));
    const healthy = computeAttendanceStats(healthyRecords, 75);
    expect(healthy.isShortage).toBe(false);
    // 20 / (20 + y) >= 0.75 => 20 >= 15 + 0.75y => 0.75y <= 5 => y = 6
    expect(healthy.safeToSkipClasses).toBe(6);
  });
});
