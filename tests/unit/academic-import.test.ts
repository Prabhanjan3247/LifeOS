import { describe, expect, it } from "vitest";
import { classifyAcademicDocument } from "@/lib/academic-import/classify";
import { parseMyAttendanceDocument } from "@/lib/academic-import/attendance-parser";
import { parseMyCoursesDocument } from "@/lib/academic-import/courses-parser";
import { parseExamTimetableDocument } from "@/lib/academic-import/exam-parser";
import { extractWordsFromTesseractData } from "@/lib/academic-import/ocr-client";
import { buildAcademicImportPreview, expandWeeklyTimetableEvents } from "@/lib/academic-import/reconcile";
import { parseResultsDocument } from "@/lib/academic-import/results-parser";
import { parseTimetableDocument, parseTimeRangePair, parseTimetableCellCandidates } from "@/lib/academic-import/timetable-parser";
import { computeAttendanceStats, computeRequiredSgpaForTargetCgpa, simulateFutureAttendance } from "@/lib/domain/academic";
import { resolveScheduleQueryDateRange } from "@/lib/ai/tools";
import {
  detectTimetableSlotOverlaps,
  validateAssessmentMarksInput,
  validateAttendanceInput,
  validateSemesterDateRange,
} from "@/lib/academic-import/validation";
import type { CourseAttendanceSnapshot } from "@/types/lifeos";

const SYNTHETIC_MY_COURSES = `
My Courses
Select Semester Sem-5
Course Code | Course Title | Course Type | Status | Action
UE24EC341A | Digital Communication | CC | Enrolled
UE24EC342AB3 | Linear Integrated Circuits | EC | Enrolled
UE24EC343AB1 | Verification of Digital Systems | EC | Enrolled
UE24EC351A | Computer Communication Networks | CC | Enrolled
UE24EC352A | Computer Organization and Design | CC | Enrolled
`;

const SYNTHETIC_MY_ATTENDANCE = `
My Attendance
Select Semester Sem-5
UE24EC341A Digital Communication 49/59 83
UE24EC342AB3 Linear Integrated Circuits 41/49 83
UE24EC343AB1 Verification of Digital Systems 36/42 85
UE24EC351A Computer Communication Networks 60/74 81
UE24EC352A Computer Organization and Design 68/75 90
`;

const SYNTHETIC_RESULTS = `
Final Results
Semester : Sem-5
UE24EC351A - Computer Communication Networks
ISA 1 22 /40.0 FINAL ISA 0 ESA NA
UE24EC352A - Computer Organization and Design
ISA 1 13.5 /40.0 FINAL ISA 0 ESA NA
UE24EC341A - Digital Communication
ISA 1 23 /40.0 FINAL ISA 0 ESA NA
UE24EC342AB3 - Linear Integrated Circuits
ISA 1 19.5 /40.0 FINAL ISA 0 ESA NA
UE24EC343AB1 - Verification of Digital Systems
ISA 1 24.5 /40.0 FINAL ISA 0 ESA NA
* TAL - To be announced later
`;

const SYNTHETIC_TIMETABLE_TEXT = `
Time Table
Class Name: Sem-5 Section: Section B
Day | 08:00 AM-09:00 AM | 09:00 AM-10:00 AM | Break | 10:30 AM-11:30 AM | 11:30 AM-12:30 PM | Break | 01:15 PM-02:15 PM | 02:15 PM-03:15 PM | 03:15 PM-04:00 PM
Monday | UE24EC352A-COMPUTER ORGANIZATION AND DESIGN F : MAHESH A AWATI, | UE24EC341A-DIGITAL COMMUNICATION F : SIREESHA B, | Break | UE24EC343AB2-REAL TIME OPERATING SYSTEMS F : ARPITA THAKRE, | UE24EC343AB2-REAL TIME OPERATING SYSTEMS F : ARPITA THAKRE, | Break | No Schedule | No Schedule | No Schedule
Tuesday | UE24EC342AB3-LINEAR INTEGRATED CIRCUITS F : DR. SHASHIDHAR TANTRY, UE24EC342AC1-DIGITAL IMAGE PROCESSING F : DR SUBHASH KULKARNI, | UE24EC342AB3-LINEAR INTEGRATED CIRCUITS F : DR. SHASHIDHAR TANTRY, UE24EC342AC1-DIGITAL IMAGE PROCESSING F : DR SUBHASH KULKARNI, | Break | UE24EC351A-COMPUTER COMMUNICATION NETWORKS F : KAILASAM P K, | UE24EC352A-COMPUTER ORGANIZATION AND DESIGN F : MAHESH A AWATI | Break | UE24EC351A-COMPUTER COMMUNICATION NETWORKS F : KAILASAM P K, | No Schedule | No Schedule
Thursday | UE24EC343AB2-REAL TIME OPERATING SYSTEMS F : ARPITA THAKRE, | UE24EC343AB2-REAL TIME OPERATING SYSTEMS F : ARPITA THAKRE, | Break | UE24EC341A-DIGITAL COMMUNICATION F : SIREESHA B, | UE24EC351A-COMPUTER COMMUNICATION NETWORKS F : KAILASAM P K, | Break | UE24EC351A-COMPUTER COMMUNICATION NETWORKS F : KAILASAM P K, BIVAS BHATTACHARYA, SIREESHA B, | UE24EC351A-COMPUTER COMMUNICATION NETWORKS F : KAILASAM P K, BIVAS BHATTACHARYA, SIREESHA B, | UE24EC351A-COMPUTER COMMUNICATION NETWORKS F : KAILASAM P K, BIVAS BHATTACHARYA, RENUKA R KAJUR, SIREESHA B,
`;

describe("Academic Smart Import Parsers & Privacy-First Reconciliation", () => {
  it("classifies My Courses and extracts code, title, course type without guessing missing credits", () => {
    const cls = classifyAcademicDocument(SYNTHETIC_MY_COURSES, "courses.png");
    expect(cls.docType).toBe("my_courses");
    expect(cls.semesterNumber).toBe(5);

    const parsed = parseMyCoursesDocument(SYNTHETIC_MY_COURSES);
    expect(parsed.courses).toHaveLength(5);
    expect(parsed.courses[0].courseCode).toBe("UE24EC341A");
    expect(parsed.courses[1].courseType).toBe("EC");
    expect(parsed.courses.every((c) => c.credits === null && c.creditsMissing)).toBe(true);
  });

  it("extracts My Attendance numerator/denominator, calculates exact %, and reconciles manual logs without double counting", () => {
    const { records } = parseMyAttendanceDocument(SYNTHETIC_MY_ATTENDANCE, "2026-12-01");
    expect(records).toHaveLength(5);
    expect(records[0].attended).toBe(49);
    expect(records[0].conducted).toBe(59);
    expect(records[0].portalReportedPct).toBe(83);
    expect(records[0].calculatedPct).toBe(83.05);
    expect(records[4].calculatedPct).toBe(90.67);

    // Rejects invalid attendance counts and shows N/A on 0/0
    const edge = parseMyAttendanceDocument(`
      UE24EC399A Zero Class Course 0/0 0
      UE24EC398A Broken Course 15/10 100
    `);
    expect(edge.records[0].displayCalculatedPct).toBe("N/A");
    expect(edge.records[1].isValid).toBe(false);

    // Reconciliation: snapshot on 2026-12-01 + manual logs before/after effective_date
    const snapshot: CourseAttendanceSnapshot = {
      id: "snap-1",
      user_id: "u1",
      course_id: "c1",
      attended_classes: 49,
      conducted_classes: 59,
      effective_date: "2026-12-01",
      source: "smart_import",
      created_at: "2026-12-01T10:00:00Z",
    };
    const stats = computeAttendanceStats(
      [
        { id: "r1", user_id: "u1", course_id: "c1", session_date: "2026-11-28", status: "absent", topic: "" },
        { id: "r2", user_id: "u1", course_id: "c1", session_date: "2026-12-02", status: "present", topic: "" },
      ],
      75,
      snapshot
    );
    expect(stats.present).toBe(50);
    expect(stats.conducted).toBe(60);
    expect(stats.percentage).toBe(83.33);
  });

  it("extracts decimal marks, preserves NA/TAL as unreleased, and flags Final ISA 0 as placeholder", () => {
    const { results } = parseResultsDocument(SYNTHETIC_RESULTS, "final");
    const codIsa1 = results.find((r) => r.courseCode === "UE24EC352A" && r.assessmentLabel === "ISA 1");
    const vdsIsa1 = results.find((r) => r.courseCode === "UE24EC343AB1" && r.assessmentLabel === "ISA 1");
    const licIsa1 = results.find((r) => r.courseCode === "UE24EC342AB3" && r.assessmentLabel === "ISA 1");
    const esaNa = results.find((r) => r.courseCode === "UE24EC351A" && r.assessmentLabel === "ESA");
    const finalIsaZero = results.find(
      (r) => r.courseCode === "UE24EC351A" && r.assessmentLabel === "Final ISA"
    );

    expect(codIsa1?.obtainedMarks).toBe(13.5);
    expect(vdsIsa1?.obtainedMarks).toBe(24.5);
    expect(licIsa1?.obtainedMarks).toBe(19.5);
    expect(esaNa?.obtainedMarks).toBeNull();
    expect(esaNa?.status).toBe("unavailable");
    expect(finalIsaZero?.obtainedMarks).toBeNull();
    expect(finalIsaZero?.isLikelyPlaceholder).toBe(true);
    expect(finalIsaZero?.status).toBe("placeholder");
  });

  it("filters non-enrolled electives (RTOS/DIP) and selects enrolled subject (LIC) in shared slots", () => {
    const courses = parseMyCoursesDocument(SYNTHETIC_MY_COURSES).courses.map((c, idx) => ({
      id: `c-${idx}`,
      code: c.courseCode,
      title: c.courseTitle,
    }));

    const { slots } = parseTimetableDocument({
      rawText: SYNTHETIC_TIMETABLE_TEXT,
      enrolledCourses: courses,
      semesterNumber: 5,
    });

    // Tuesday 08:00 AM has LIC (enrolled) AND DIP (not enrolled)
    const tueMorning = slots.find((s) => s.weekday === "Tuesday" && s.startTime === "08:00");
    expect(tueMorning?.candidates).toHaveLength(2);
    expect(tueMorning?.candidates.find((c) => c.courseCode === "UE24EC342AB3")?.selectedForSchedule).toBe(true);
    expect(tueMorning?.candidates.find((c) => c.courseCode === "UE24EC342AC1")?.matchStatus).toBe("elective_rejected");

    // Monday 10:30 AM has RTOS (UE24EC343AB2 - NOT enrolled) -> must be unmatched & skipped!
    const monRtos = slots.find((s) => s.weekday === "Monday" && s.startTime === "10:30");
    expect(monRtos?.diffStatus).toBe("unmatched");
    expect(monRtos?.candidates.every((c) => !c.selectedForSchedule)).toBe(true);

    // Thursday afternoon consecutive periods retain multiple faculty names
    const thuAfternoon = slots.find((s) => s.weekday === "Thursday" && s.startTime === "14:15");
    expect(thuAfternoon?.isConsecutiveContinuation).toBe(true);
    expect(thuAfternoon?.candidates[0].facultyNames).toContain("BIVAS BHATTACHARYA");
  });

  it("reconstructs timetable cells from OCR word bounding boxes cleanly", () => {
    const words = [
      { text: "08:00 AM-09:00 AM", confidence: 95, bbox: { x0: 150, y0: 20, x1: 300, y1: 40 } },
      { text: "09:00 AM-10:00 AM", confidence: 95, bbox: { x0: 340, y0: 20, x1: 490, y1: 40 } },
      { text: "Monday", confidence: 95, bbox: { x0: 20, y0: 100, x1: 90, y1: 120 } },
      { text: "UE24EC352A-COMPUTER", confidence: 90, bbox: { x0: 155, y0: 100, x1: 290, y1: 118 } },
      { text: "DESIGN", confidence: 90, bbox: { x0: 155, y0: 122, x1: 240, y1: 140 } },
      { text: "UE24EC341A-DIGITAL", confidence: 90, bbox: { x0: 345, y0: 100, x1: 470, y1: 118 } },
    ];
    const { slots } = parseTimetableDocument({
      rawText: "Time Table Sem-5",
      words,
      enrolledCourses: [
        { id: "c1", code: "UE24EC352A", title: "Computer Organization" },
        { id: "c2", code: "UE24EC341A", title: "Digital Communication" },
      ],
      semesterNumber: 5,
    });
    expect(slots).toHaveLength(2);
    expect(slots[0].startTime).toBe("08:00");
    expect(slots[0].candidates[0].courseCode).toBe("UE24EC352A");
    expect(slots[1].startTime).toBe("09:00");
    expect(slots[1].candidates[0].courseCode).toBe("UE24EC341A");
  });

  it("resolves My Courses BEFORE Timetable in batch uploads regardless of upload order & detects ambiguous exam dates", () => {
    const preview = buildAcademicImportPreview(
      [
        {
          fileId: "f-tt",
          fileName: "timetable.png",
          mimeType: "image/png",
          extractedText: SYNTHETIC_TIMETABLE_TEXT,
        },
        {
          fileId: "f-courses",
          fileName: "courses.png",
          mimeType: "image/png",
          extractedText: SYNTHETIC_MY_COURSES,
        },
      ],
      {
        targetSemesterId: "sem-5",
        semesters: [{ id: "sem-5", user_id: "u1", name: "Semester 5", term_number: 5, is_current: true }],
        courses: [],
        assessments: [],
        attendanceSnapshots: [],
        calendarEvents: [],
      }
    );
    expect(preview.courses).toHaveLength(5);
    expect(preview.hasEnrolledCoursesContext).toBe(true);
    const tue = preview.timetableSlots.find((s) => s.weekday === "Tuesday" && s.startTime === "08:00");
    expect(tue?.diffStatus).toBe("new");

    const exams = parseExamTimetableDocument(`
      UE24EC341A Digital Communication 04/05/2026 09:30 AM-12:30 PM Room: M-302 ESA
      UE24EC351A Computer Communication Networks 18/12/2026 09:30 AM-12:30 PM Room: M-304 ESA
    `);
    expect(exams.exams[0].ambiguousDate).toBe(true);
    expect(exams.exams[0].examDate).toBeNull();
    expect(exams.exams[0].dateFormatCandidates).toEqual(["2026-05-04", "2026-04-05"]);
    expect(exams.exams[1].ambiguousDate).toBe(false);
    expect(exams.exams[1].examDate).toBe("2026-12-18");
  });

  it("enforces mandatory blocking validation on 22/21 attendance, 45.5/40 marks, overlapping slots & future simulator math", () => {
    const invalidAtt = validateAttendanceInput({ attended: 22, conducted: 21 });
    expect(invalidAtt.valid).toBe(false);
    expect(invalidAtt.displayValue).toBe("Invalid attendance");
    expect(invalidAtt.blockingError).toContain("cannot exceed conducted classes");

    const zeroAtt = validateAttendanceInput({ attended: 0, conducted: 0, effectiveDate: "2026-12-01", effectiveDateConfirmed: true });
    expect(zeroAtt.valid).toBe(true);
    expect(zeroAtt.displayValue).toBe("N/A");

    const invalidMarks = validateAssessmentMarksInput({
      obtainedMarks: "45.5",
      maxMarks: "40",
      status: "published",
      include: true,
    });
    expect(invalidMarks.valid).toBe(false);
    expect(invalidMarks.blockingError).toContain("cannot exceed maximum marks");

    const overlapIdx = detectTimetableSlotOverlaps([
      { weekday: "Monday", startTime: "09:00", endTime: "10:00", include: true },
      { weekday: "Monday", startTime: "09:30", endTime: "10:30", include: true },
    ]);
    expect(overlapIdx.size).toBe(2);

    expect(validateSemesterDateRange("2026-12-20", "2026-12-01")).toContain("cannot be later");

    const future = simulateFutureAttendance({
      present: 13,
      conducted: 19,
      remainingScheduledClasses: 10,
      plannedAbsences: 0,
      minRequiredPct: 75,
    });
    expect(future.projectedPct).toBe(79.31);
    expect(future.meetsTarget).toBe(true);
  });

  it("extracts Tesseract v7 nested block words, reconstructs tall double-elective grid rows, flags unregistered RTOS discrepancy, and expands IST events", () => {
    const nestedWords = extractWordsFromTesseractData({
      blocks: [
        {
          paragraphs: [
            {
              lines: [
                {
                  words: [
                    { text: "08:00", confidence: 92, bbox: { x0: 150, y0: 20, x1: 200, y1: 38 } },
                    { text: "AM-09:00", confidence: 91, bbox: { x0: 204, y0: 20, x1: 278, y1: 38 } },
                    { text: "AM", confidence: 94, bbox: { x0: 282, y0: 20, x1: 310, y1: 38 } },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    expect(nestedWords).toHaveLength(3);
    expect(nestedWords[0].text).toBe("08:00");

    // TableGrid + RTOS vs Verification of Digital Systems discrepancy + Break skipping
    const enrolled = [
      { id: "c1", code: "UE24EC342AB3", title: "Linear Integrated Circuits", courseType: "EC" },
      { id: "c2", code: "UE24EC343AB1", title: "Verification of Digital Systems", courseType: "EC" },
    ];
    const parsedGrid = parseTimetableDocument({
      rawText: "Time Table Sem-5 Section: Section B",
      tableGrid: {
        headers: ["08:00 AM-09:00 AM", "Break", "10:30 AM-11:30 AM"],
        rows: [
          {
            weekday: "Tuesday",
            cells: [
              "UE24EC342AB3-LINEAR INTEGRATED CIRCUITS F : DR. SHASHIDHAR TANTRY, UE24EC342AC1-DIGITAL IMAGE PROCESSING F : DR SUBHASH KULKARNI,",
              "Break",
              "No Schedule",
            ],
          },
          {
            weekday: "Thursday",
            cells: [
              "UE24EC343AB2-REAL TIME OPERATING SYSTEMS F : ARPITA THAKRE,",
              "Break",
              "No Schedule",
            ],
          },
        ],
      },
      enrolledCourses: enrolled,
      semesterNumber: 5,
    });

    expect(parsedGrid.columnsMeta.some((c) => c.isBreak)).toBe(true);
    expect(parsedGrid.slots).toHaveLength(2);
    const tueElective = parsedGrid.slots.find((s) => s.weekday === "Tuesday");
    expect(tueElective?.candidates.find((c) => c.courseCode === "UE24EC342AB3")?.selectedForSchedule).toBe(true);
    expect(tueElective?.candidates.find((c) => c.courseCode === "UE24EC342AC1")?.matchStatus).toBe("elective_rejected");

    const thuRtos = parsedGrid.slots.find((s) => s.weekday === "Thursday");
    expect(thuRtos?.diffStatus).toBe("unmatched");
    expect(thuRtos?.warnings[0]).toContain("UE24EC343AB1");

    // Asia/Kolkata conversion: Monday 08:00 IST == 02:30 UTC
    const events = expandWeeklyTimetableEvents({
      userId: "u1",
      semesterId: "sem-5",
      slot: tueElective!,
      courseCode: "UE24EC342AB3",
      courseTitle: "Linear Integrated Circuits",
      facultyNames: ["Dr. Shashidhar Tantry"],
      location: "Room B-204",
      semesterStart: "2026-12-01",
      semesterEnd: "2026-12-08",
      timezone: "Asia/Kolkata",
    });
    expect(events.length).toBeGreaterThanOrEqual(1);
    expect(events[0].start_at).toContain("T02:30:00");
  });

  it("fixes omitted PM in 01:15 PM-02:15, handles 45m/90m periods, slash-separated electives, optional faculty, Target CGPA & LifeAI date resolution", () => {
    // 1. Omitted trailing PM inherits PM cleanly -> 13:15 to 14:15 (never 13:15 to 02:15!)
    const pmFix = parseTimeRangePair("01:15 PM", "02:15");
    expect(pmFix.startTime).toBe("13:15");
    expect(pmFix.endTime).toBe("14:15");

    // 45-minute and 90-minute periods + left-to-right afternoon inference without PM
    const grid45_90 = parseTimetableDocument({
      rawText: "Time Table Sem-5",
      tableGrid: {
        headers: ["08:00 AM-08:45 AM", "11:30 AM-12:30 PM", "01:30-03:00"],
        rows: [
          {
            weekday: "Wednesday",
            cells: [
              "CS301-Operating Systems",
              "CS302-Computer Networks F : Prof. Meera",
              "UE24EC343AB2/UE24EC342AB3/UE24EC343AC1 Elective Block",
            ],
          },
        ],
      },
      enrolledCourses: [
        { id: "c1", code: "CS301", title: "Operating Systems", courseType: "CC" },
        { id: "c2", code: "CS302", title: "Computer Networks", courseType: "CC" },
        { id: "c3", code: "UE24EC342AB3", title: "Linear Integrated Circuits", courseType: "EC" },
      ],
      semesterNumber: 5,
    });
    expect(grid45_90.slots).toHaveLength(3);
    expect(grid45_90.slots[0]).toMatchObject({ startTime: "08:00", endTime: "08:45" });
    expect(grid45_90.slots[2]).toMatchObject({ startTime: "13:30", endTime: "15:00" });
    expect(grid45_90.slots[2].candidates.map((c) => c.courseCode)).toEqual([
      "UE24EC343AB2",
      "UE24EC342AB3",
      "UE24EC343AC1",
    ]);
    expect(
      grid45_90.slots[2].candidates.find((c) => c.courseCode === "UE24EC342AB3")?.selectedForSchedule
    ).toBe(true);

    // Stripped adjacent No Schedule noise & optional faculty
    const cleaned = parseTimetableCellCandidates(
      "UE24EC351A COMPUTER COMMUNICATION No Schedule NETWORKS"
    );
    expect(cleaned[0].courseTitle).not.toMatch(/No Schedule/i);

    // Target CGPA Calculator
    const cgpaCalc = computeRequiredSgpaForTargetCgpa({
      currentCgpa: 8.5,
      completedCredits: 80,
      targetCgpa: 8.7,
      plannedRemainingCredits: 20,
    });
    expect(cgpaCalc.achievable).toBe(true);
    expect(cgpaCalc.requiredSgpa).toBe(9.5);

    // LifeAI timezone-aware date resolution (2026-12-02 19:00 IST -> 2026-12-02)
    const ref = new Date("2026-12-02T13:30:00Z"); // 19:00 IST on Wed 2026-12-02
    expect(resolveScheduleQueryDateRange("What classes do I have tomorrow?", "Asia/Kolkata", ref).startYmd).toBe("2026-12-03");
    expect(resolveScheduleQueryDateRange("What classes did I have yesterday?", "Asia/Kolkata", ref).startYmd).toBe("2026-12-01");
    expect(resolveScheduleQueryDateRange("What classes next Monday?", "Asia/Kolkata", ref).startYmd).toBe("2026-12-07");
    expect(resolveScheduleQueryDateRange("When am I free on 15 Dec 2026?", "Asia/Kolkata", ref).startYmd).toBe("2026-12-15");
  });
});
