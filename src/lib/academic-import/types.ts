export type AcademicImportDocType =
  | "my_courses"
  | "timetable"
  | "my_attendance"
  | "results"
  | "exam_timetable"
  | "unknown";

export type FieldProvenance = "extracted" | "inferred" | "missing";

export interface OcrWordBox {
  text: string;
  confidence: number;
  bbox: {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  };
}

export interface TimetableGridColumnMeta {
  label: string;
  startTime: string;
  endTime: string;
  isBreak: boolean;
}

export interface ExtractedTimetableGrid {
  headers: string[];
  rows: Array<{
    weekday: string;
    cells: string[];
  }>;
}

export interface AcademicImportInputDocument {
  fileId: string;
  fileName: string;
  mimeType: string;
  sizeBytes?: number;
  extractedText: string;
  words?: OcrWordBox[];
  tableGrid?: ExtractedTimetableGrid;
  overallConfidence?: number;
  isCroppedHint?: boolean;
  screenshotDateHint?: string;
  /** Optional explicit override from user if classifier needs manual selection */
  forcedDocType?: AcademicImportDocType;
}

export interface ParsedCourseItem {
  courseCode: string;
  courseTitle: string;
  courseType: string;
  enrollmentStatus: string;
  credits: number | null;
  creditsMissing: boolean;
  hasLab: boolean;
  gradingScheme: "standard" | "five_credit_lab";
  diffStatus?: "new" | "updated" | "unchanged";
  existingCourseId?: string | null;
  confidence: number;
  provenance: {
    code: FieldProvenance;
    title: FieldProvenance;
    credits: FieldProvenance;
  };
  warnings: string[];
}

export interface TimetableSlotCandidate {
  courseCode: string;
  courseTitle: string;
  facultyNames: string[];
  location: string;
  matchStatus: "enrolled_match" | "elective_rejected" | "unmatched";
  matchedCourseId?: string | null;
  selectedForSchedule: boolean;
}

export interface ParsedTimetableSlot {
  weekday:
    | "Monday"
    | "Tuesday"
    | "Wednesday"
    | "Thursday"
    | "Friday"
    | "Saturday"
    | "Sunday";
  weekdayIndex: number; // 0 = Sun .. 6 = Sat
  startTime: string; // HH:MM 24h e.g. "08:00"
  endTime: string; // HH:MM 24h e.g. "09:00"
  slotLabel: string; // Original column header e.g. "08:00 AM-09:00 AM"
  slotKey: string; // Stable key e.g. "sem-5:Monday:08:00-09:00"
  classType?: "lecture" | "lab" | "tutorial" | "elective";
  candidates: TimetableSlotCandidate[];
  diffStatus?: "new" | "changed" | "unchanged" | "unmatched";
  isConsecutiveContinuation?: boolean;
  rawText: string;
  confidence: number;
  warnings: string[];
}

export interface ParsedAttendanceItem {
  courseCode: string;
  courseName: string;
  attended: number;
  conducted: number;
  calculatedPct: number | null;
  displayCalculatedPct: string;
  portalReportedPct: number | null;
  percentageDiscrepancyPct: number | null;
  effectiveDate: string;
  isValid: boolean;
  matchedCourseId?: string | null;
  previousAttended?: number | null;
  previousConducted?: number | null;
  diffStatus?: "new" | "updated" | "unchanged" | "older_or_reduced" | "unmatched";
  confidence: number;
  warnings: string[];
}

export interface ParsedResultItem {
  courseCode: string;
  courseName: string;
  assessmentLabel: string;
  kind: "isa" | "esa" | "assignment" | "lab" | "final_isa" | "grade" | "sgpa" | "cgpa";
  obtainedMarks: number | null;
  maxMarks: number | null;
  letterGrade?: string | null;
  status: "published" | "unavailable" | "provisional" | "placeholder";
  resultSource: "final" | "provisional";
  rawValue: string;
  isLikelyPlaceholder: boolean;
  matchedCourseId?: string | null;
  diffStatus?: "new" | "updated" | "unchanged" | "conflict_final_protection" | "skipped_placeholder";
  confirmOverwriteFinal?: boolean;
  confirmZeroScore?: boolean;
  confidence: number;
  warnings: string[];
}

export interface ParsedExamItem {
  examTitle: string;
  courseCode: string;
  courseName: string;
  examDate: string | null;
  rawDateText: string;
  ambiguousDate: boolean;
  dateFormatCandidates: string[];
  startTime: string;
  endTime: string;
  venue: string;
  examType: string;
  diffStatus?: "new" | "existing" | "needs_date_clarification";
  confidence: number;
  warnings: string[];
}

export interface DocumentClassification {
  docType: AcademicImportDocType;
  confidence: number;
  semesterNumber: number | null;
  semesterLabel: string;
  section: string;
  batch: string;
  department: string;
  room: string;
  resultSource: "final" | "provisional";
  resultSourceExplicit: boolean;
  sanitizedText: string;
  strippedHeaderLines: number;
}

export interface ParsedDocumentPreview {
  fileId: string;
  fileName: string;
  classification: DocumentClassification;
  courses: ParsedCourseItem[];
  timetableSlots: ParsedTimetableSlot[];
  attendance: ParsedAttendanceItem[];
  results: ParsedResultItem[];
  exams: ParsedExamItem[];
  warnings: string[];
}

export interface AcademicImportPreviewResponse {
  semesterNumber: number | null;
  semesterLabel: string;
  detectedSemesterNumber: number | null;
  targetSemesterNumber: number | null;
  targetSemesterMismatch: boolean;
  hasEnrolledCoursesContext: boolean;
  enrolledCourseCodes: string[];
  documents: ParsedDocumentPreview[];
  courses: ParsedCourseItem[];
  timetableSlots: ParsedTimetableSlot[];
  timetableColumns?: TimetableGridColumnMeta[];
  electiveConflicts?: Array<{
    slotKey: string;
    weekday: string;
    slotLabel: string;
    keptCode: string;
    rejectedCodes: string[];
    reason: string;
  }>;
  attendance: ParsedAttendanceItem[];
  results: ParsedResultItem[];
  exams: ParsedExamItem[];
  removedTimetableSlots: Array<{
    slotKey: string;
    title: string;
    weekday: string;
    startTime: string;
  }>;
  summary: {
    coursesCount: number;
    timetableSlotsCount: number;
    classesDetected?: number;
    classesScheduled?: number;
    unmatchedTimetableCount: number;
    electiveConflictsCount?: number;
    skippedElectivesCount?: number;
    duplicatesCount?: number;
    attendanceCount: number;
    resultsCount: number;
    examsCount: number;
    warningsCount: number;
  };
  warnings: string[];
}
