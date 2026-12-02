"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ClipboardPaste,
  FileSpreadsheet,
  GraduationCap,
  History,
  Loader2,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { runOnDeviceAcademicOcr } from "@/lib/academic-import/ocr-client";
import { SYNTHETIC_ACADEMIC_SAMPLES } from "@/lib/academic-import/samples";
import {
  detectTimetableSlotOverlaps,
  validateAssessmentMarksInput,
  validateAttendanceInput,
  validateSemesterDateRange,
  validateTimetableSlotInput,
} from "@/lib/academic-import/validation";
import type {
  AcademicImportDocType,
  AcademicImportInputDocument,
  AcademicImportPreviewResponse,
} from "@/lib/academic-import/types";
import type { AcademicImportHistoryItem, Semester } from "@/types/lifeos";

interface QueuedFileItem extends AcademicImportInputDocument {
  previewObjectUrl?: string;
  extracting: boolean;
  ocrFailed?: boolean;
  selected: boolean;
  detectedType: AcademicImportDocType;
  detectedSubtitle: string;
  sourceFileObj?: File;
}

interface EditableCourseRow {
  courseCode: string;
  courseTitle: string;
  courseType: string;
  enrollmentStatus: string;
  credits: string;
  gradingScheme: "standard" | "five_credit_lab";
  hasLab: boolean;
  diffStatus?: string;
  include: boolean;
}

interface EditableTimetableRow {
  slotKey: string;
  weekday: "Monday" | "Tuesday" | "Wednesday" | "Thursday" | "Friday" | "Saturday" | "Sunday";
  weekdayIndex: number;
  startTime: string;
  endTime: string;
  slotLabel: string;
  courseCode: string;
  courseTitle: string;
  classType: "lecture" | "lab" | "tutorial" | "elective";
  facultyText: string;
  location: string;
  matchState: string;
  warnings: string[];
  alternatives: Array<{ courseCode: string; courseTitle: string; facultyNames: string[]; matchStatus: string }>;
  include: boolean;
}

interface EditableAttendanceRow {
  courseCode: string;
  courseName: string;
  attended: string;
  conducted: string;
  portalReportedPct: number | null;
  previousAttended: number | null;
  previousConducted: number | null;
  effectiveDate: string;
  effectiveDateConfirmed: boolean;
  confirmOlderOverwrite: boolean;
  diffStatus?: string;
  warnings: string[];
  include: boolean;
}

interface EditableResultRow {
  courseCode: string;
  courseName: string;
  assessmentLabel: string;
  kind: "isa" | "esa" | "assignment" | "lab" | "final_isa" | "grade" | "sgpa" | "cgpa";
  obtainedMarks: string;
  maxMarks: string;
  status: "published" | "unavailable" | "provisional" | "placeholder";
  resultSource: "final" | "provisional";
  rawValue: string;
  isLikelyPlaceholder: boolean;
  diffStatus?: string;
  confirmOverwriteFinal: boolean;
  confirmZeroScore: boolean;
  warnings: string[];
  include: boolean;
}

interface EditableExamRow {
  examTitle: string;
  courseCode: string;
  courseName: string;
  examDate: string;
  rawDateText: string;
  ambiguousDate: boolean;
  dateFormatCandidates: string[];
  startTime: string;
  endTime: string;
  venue: string;
  examType: string;
  createRevisionTask: boolean;
  warnings: string[];
  include: boolean;
}

const WEEKDAY_INDEX: Record<EditableTimetableRow["weekday"], number> = {
  Sunday: 0,
  Monday: 1,
  Tuesday: 2,
  Wednesday: 3,
  Thursday: 4,
  Friday: 5,
  Saturday: 6,
};

const DOC_TYPE_META: Record<
  AcademicImportDocType,
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  my_courses: { label: "My Courses", icon: BookOpen },
  timetable: { label: "Class Timetable", icon: Calendar },
  my_attendance: { label: "My Attendance", icon: FileSpreadsheet },
  results: { label: "ISA & ESA Results", icon: GraduationCap },
  exam_timetable: { label: "Exam Timetable", icon: Calendar },
  unknown: { label: "Unclassified Document", icon: Upload },
};

function friendlyStatusLabel(
  raw?: string
): { label: string; variant: "success" | "warning" | "secondary" | "destructive" | "outline" } {
  switch (raw) {
    case "new":
      return { label: "New record", variant: "success" };
    case "updated":
    case "changed":
      return { label: "Updated record", variant: "warning" };
    case "unchanged":
      return { label: "Unchanged", variant: "secondary" };
    case "conflict_final_protection":
    case "older_or_reduced":
    case "conflict":
      return { label: "Conflict", variant: "destructive" };
    case "unmatched":
    case "needs_date_clarification":
      return { label: "Missing information", variant: "warning" };
    case "skipped_placeholder":
    case "placeholder":
    case "skipped":
      return { label: "Skipped", variant: "outline" };
    case "unavailable":
      return { label: "Unavailable", variant: "outline" };
    default:
      return { label: "New record", variant: "secondary" };
  }
}

export function SmartImportWizard({
  semesters,
  selectedSemesterId,
  onImportCommitted,
  onViewTimetable,
}: {
  semesters: Semester[];
  selectedSemesterId: string;
  onImportCommitted: () => void;
  onViewTimetable?: () => void;
}) {
  const [targetSemId, setTargetSemId] = React.useState(selectedSemesterId || semesters[0]?.id || "");
  const [stripPortalBanner, setStripPortalBanner] = React.useState(true);
  const [queuedFiles, setQueuedFiles] = React.useState<QueuedFileItem[]>([]);
  const [manualText, setManualText] = React.useState("");
  const [manualType, setManualType] = React.useState<AcademicImportDocType>("my_courses");
  const [isDragging, setIsDragging] = React.useState(false);
  const cancelledFileIdsRef = React.useRef<Set<string>>(new Set());

  const [previewing, setPreviewing] = React.useState(false);
  const [preview, setPreview] = React.useState<AcademicImportPreviewResponse | null>(null);
  const [coursesDraft, setCoursesDraft] = React.useState<EditableCourseRow[]>([]);
  const [timetableDraft, setTimetableDraft] = React.useState<EditableTimetableRow[]>([]);
  const [breaksDraft, setBreaksDraft] = React.useState<
    Array<{ id: string; label: string; startTime: string; endTime: string }>
  >([]);
  const [selectedGridSlotIdx, setSelectedGridSlotIdx] = React.useState<number | null>(null);
  const [importMode, setImportMode] = React.useState<"merge" | "replace_future">("merge");
  const router = useRouter();
  const [attendanceDraft, setAttendanceDraft] = React.useState<EditableAttendanceRow[]>([]);
  const [resultsDraft, setResultsDraft] = React.useState<EditableResultRow[]>([]);
  const [examsDraft, setExamsDraft] = React.useState<EditableExamRow[]>([]);
  const [confirmedRemovedSlots, setConfirmedRemovedSlots] = React.useState<string[]>([]);

  const [allowCrossSemesterImport, setAllowCrossSemesterImport] = React.useState(false);
  const [resultSourceConfirmed, setResultSourceConfirmed] = React.useState(true);

  const defaultSemObj = semesters.find((s) => s.id === targetSemId);
  const [semesterStart, setSemesterStart] = React.useState(
    defaultSemObj?.start_date || new Date().toISOString().slice(0, 10)
  );
  const [semesterEnd, setSemesterEnd] = React.useState(
    defaultSemObj?.end_date ||
      new Date(Date.now() + 105 * 86_400_000).toISOString().slice(0, 10)
  );
  const [userAuthorized, setUserAuthorized] = React.useState(false);
  const [committing, setCommitting] = React.useState(false);
  const [commitSummary, setCommitSummary] = React.useState<Record<string, unknown> | null>(null);
  const [history, setHistory] = React.useState<AcademicImportHistoryItem[]>([]);
  const [legacyRepairSlots, setLegacyRepairSlots] = React.useState<
    Array<{
      slotKey: string;
      weekday: EditableTimetableRow["weekday"];
      courseCode: string;
      courseTitle: string;
      location: string;
      facultyText: string;
      classType: EditableTimetableRow["classType"];
      storedHm: string;
    }>
  >([]);
  const [previewThumbOpen, setPreviewThumbOpen] = React.useState<string | null>(null);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const cameraInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (selectedSemesterId) setTargetSemId(selectedSemesterId);
  }, [selectedSemesterId]);

  React.useEffect(() => {
    const sem = semesters.find((s) => s.id === targetSemId);
    if (sem?.start_date) setSemesterStart(sem.start_date);
    if (sem?.end_date) setSemesterEnd(sem.end_date);
  }, [targetSemId, semesters]);

  const loadHistory = React.useCallback(async () => {
    try {
      const res = await fetch("/api/academics/import", { cache: "no-store" });
      const json = await res.json();
      if (json.ok) {
        setHistory(json.data.history || []);
        const evs = (json.data.importedEvents || []) as Array<{
          id: string;
          title: string;
          description?: string;
          start_at: string;
          end_at: string;
          location?: string;
          course_code?: string;
          timetable_slot_key?: string | null;
          recurrence_rule?: string | null;
          is_cancelled?: boolean;
        }>;
        const activeBySlot = new Map<
          string,
          {
            slotKey: string;
            weekday: EditableTimetableRow["weekday"];
            courseCode: string;
            courseTitle: string;
            location: string;
            facultyText: string;
            classType: EditableTimetableRow["classType"];
            storedHm: string;
          }
        >();
        let nineToTenCount = 0;
        let mismatchedSlotKeyTime = false;
        const tzFmt = new Intl.DateTimeFormat("en-GB", {
          timeZone: "Asia/Kolkata",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        });
        for (const ev of evs) {
          if (ev.is_cancelled || !ev.timetable_slot_key) continue;
          if (activeBySlot.has(ev.timetable_slot_key)) continue;
          const startHm = tzFmt.format(new Date(ev.start_at));
          const endHm = tzFmt.format(new Date(ev.end_at));
          const storedHm = `${startHm}-${endHm}`;
          if (storedHm === "09:00-10:00") nineToTenCount += 1;
          const keyTime = ev.timetable_slot_key.match(/(\d{2}:\d{2}-\d{2}:\d{2})/)?.[1];
          if (keyTime && keyTime !== storedHm) mismatchedSlotKeyTime = true;
          const wdMatch = ev.timetable_slot_key.match(
            /\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/i
          )?.[1] as EditableTimetableRow["weekday"] | undefined;
          const code = (ev.course_code || "COURSE").toUpperCase();
          const titleClean = ev.title.startsWith(`${code} — `)
            ? ev.title.slice(`${code} — `.length)
            : ev.title;
          const facLine =
            (ev.description || "")
              .split("\n")
              .find((l) => /^faculty\s*:/i.test(l.trim()))
              ?.replace(/^faculty\s*:\s*/i, "") || "";
          const cType: EditableTimetableRow["classType"] = /\(ELECTIVE\)/i.test(ev.description || "")
            ? "elective"
            : /\(LAB\)/i.test(ev.description || "")
              ? "lab"
              : /\(TUTORIAL\)/i.test(ev.description || "")
                ? "tutorial"
                : "lecture";
          activeBySlot.set(ev.timetable_slot_key, {
            slotKey: ev.timetable_slot_key,
            weekday: wdMatch || "Monday",
            courseCode: code,
            courseTitle: titleClean,
            location: ev.location || "",
            facultyText: facLine,
            classType: cType,
            storedHm,
          });
        }
        const suspectLegacy =
          mismatchedSlotKeyTime || (nineToTenCount >= 3 && activeBySlot.size === nineToTenCount);
        setLegacyRepairSlots(suspectLegacy ? Array.from(activeBySlot.values()) : []);
      }
    } catch {
      // ignore
    }
  }, []);

  React.useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  React.useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length > 0) {
        e.preventDefault();
        void handleFilesAdded(files);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stripPortalBanner]);

  async function processSingleFileOcr(file: File, itemId: string) {
    try {
      const ocr = await runOnDeviceAcademicOcr(file, { stripPortalBanner });
      if (cancelledFileIdsRef.current.has(itemId)) return;
      setQueuedFiles((prev) =>
        prev.map((q) =>
          q.fileId === itemId
            ? {
                ...q,
                extractedText: ocr.extractedText,
                words: ocr.words,
                tableGrid: ocr.tableGrid,
                overallConfidence: ocr.overallConfidence,
                previewObjectUrl: ocr.previewObjectUrl,
                extracting: false,
                ocrFailed: false,
                detectedSubtitle: `${ocr.overallConfidence}% OCR clarity • Ready for review`,
              }
            : q
        )
      );
    } catch {
      if (cancelledFileIdsRef.current.has(itemId)) return;
      setQueuedFiles((prev) =>
        prev.map((q) =>
          q.fileId === itemId
            ? {
                ...q,
                extracting: false,
                ocrFailed: true,
                detectedSubtitle: "OCR failed — retry or use manual pasted text fallback",
              }
            : q
        )
      );
    }
  }

  async function handleFilesAdded(files: File[]) {
    if (files.length === 0) return;

    const placeholders: QueuedFileItem[] = files.map((f) => ({
      fileId: crypto.randomUUID(),
      fileName: f.name || `clipboard-${Date.now()}.png`,
      mimeType: f.type || "image/png",
      sizeBytes: f.size,
      extractedText: "",
      words: [],
      overallConfidence: 0,
      extracting: true,
      selected: true,
      detectedType: "unknown",
      detectedSubtitle: "Running on-device OCR...",
      sourceFileObj: f,
    }));
    setQueuedFiles((prev) => [...prev, ...placeholders]);

    for (let idx = 0; idx < files.length; idx += 1) {
      await processSingleFileOcr(files[idx], placeholders[idx].fileId);
    }
  }

  function addManualFallbackDocument() {
    if (!manualText.trim()) {
      toast.error("Paste or type portal table text first.");
      return;
    }
    setQueuedFiles((prev) => [
      ...prev,
      {
        fileId: crypto.randomUUID(),
        fileName: `manual-${manualType}.txt`,
        mimeType: "text/plain",
        extractedText: manualText.trim(),
        forcedDocType: manualType,
        extracting: false,
        selected: true,
        detectedType: manualType,
        detectedSubtitle: "Structured manual text entry",
      },
    ]);
    setManualText("");
    toast.success("Added manual text snippet to review queue.");
  }

  function loadSyntheticSample(sampleId: string) {
    const sample = SYNTHETIC_ACADEMIC_SAMPLES.find((s) => s.id === sampleId);
    if (!sample) return;
    setQueuedFiles((prev) => [
      ...prev.filter((q) => q.fileName !== sample.fileName),
      {
        fileId: crypto.randomUUID(),
        fileName: sample.fileName,
        mimeType: "text/plain",
        extractedText: sample.text,
        forcedDocType: sample.docType,
        extracting: false,
        selected: true,
        detectedType: sample.docType,
        detectedSubtitle: `Sample Fixture • ${sample.description}`,
      },
    ]);
    toast.success(`Loaded synthetic fixture: ${sample.title}`);
  }

  async function runBatchPreview() {
    const selectedDocs = queuedFiles.filter((q) => q.selected && !q.extracting);
    if (selectedDocs.length === 0) {
      toast.error("Select at least one extracted document to review.");
      return;
    }
    setPreviewing(true);
    setCommitSummary(null);
    try {
      const res = await fetch("/api/academics/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "preview",
          targetSemesterId: targetSemId || undefined,
          documents: selectedDocs.map((d) => ({
            fileId: d.fileId,
            fileName: d.fileName,
            mimeType: d.mimeType,
            sizeBytes: d.sizeBytes,
            extractedText: d.extractedText,
            words: d.words,
            tableGrid: d.tableGrid,
            overallConfidence: d.overallConfidence,
            forcedDocType: d.forcedDocType,
          })),
        }),
      });
      const json = await res.json();
      if (!json.ok) {
        toast.error(json.error?.message || "Failed to parse documents.");
        return;
      }

      const prevData = json.data.preview as AcademicImportPreviewResponse;
      setPreview(prevData);
      setAllowCrossSemesterImport(false);
      const hasUnclearResultSource = prevData.documents.some(
        (d) => d.classification.docType === "results" && !d.classification.resultSourceExplicit
      );
      setResultSourceConfirmed(!hasUnclearResultSource);

      setQueuedFiles((prev) =>
        prev.map((q) => {
          const parsedDoc = prevData.documents.find((pd) => pd.fileId === q.fileId);
          if (!parsedDoc) return q;
          const docType = parsedDoc.classification.docType;
          const countHint =
            docType === "my_courses"
              ? `${parsedDoc.courses.length} enrolled course(s)`
              : docType === "timetable"
                ? `${parsedDoc.classification.semesterLabel || "Timetable"} • ${parsedDoc.timetableSlots.length} slots`
                : docType === "my_attendance"
                  ? `${parsedDoc.attendance.length} course attendance records`
                  : docType === "results"
                    ? `${parsedDoc.results.length} assessment entries (${parsedDoc.classification.resultSource})`
                    : docType === "exam_timetable"
                      ? `${parsedDoc.exams.length} exam entries`
                      : "Manual review needed";
          return { ...q, detectedType: docType, detectedSubtitle: countHint };
        })
      );

      setCoursesDraft(
        prevData.courses.map((c) => ({
          courseCode: c.courseCode,
          courseTitle: c.courseTitle,
          courseType: c.courseType,
          enrollmentStatus: c.enrollmentStatus,
          credits: c.credits !== null ? String(c.credits) : "",
          gradingScheme: c.gradingScheme,
          hasLab: c.hasLab,
          diffStatus: c.diffStatus,
          include: true,
        }))
      );

      setSelectedGridSlotIdx(null);
      setBreaksDraft(
        (prevData.timetableColumns || [])
          .filter((col) => col.isBreak)
          .map((col, idx) => ({
            id: `brk-${idx}-${Date.now()}`,
            label: col.label || "Break",
            startTime: col.startTime || "10:00",
            endTime: col.endTime || "10:30",
          }))
      );
      setTimetableDraft(
        prevData.timetableSlots.map((slot) => {
          const primary =
            slot.candidates.find((c) => c.selectedForSchedule) ?? slot.candidates[0];
          return {
            slotKey: slot.slotKey,
            weekday: slot.weekday,
            weekdayIndex: slot.weekdayIndex,
            startTime: slot.startTime,
            endTime: slot.endTime,
            slotLabel: slot.slotLabel,
            courseCode: primary?.courseCode || "",
            courseTitle: primary?.courseTitle || "",
            classType: slot.classType ?? "lecture",
            facultyText: (primary?.facultyNames || []).join(", "),
            location: primary?.location || "",
            matchState:
              primary?.matchStatus === "enrolled_match"
                ? "matched"
                : slot.diffStatus || "unmatched",
            warnings: slot.warnings ?? [],
            alternatives: slot.candidates.map((c) => ({
              courseCode: c.courseCode,
              courseTitle: c.courseTitle,
              facultyNames: c.facultyNames,
              matchStatus: c.matchStatus,
            })),
            include: primary?.matchStatus === "enrolled_match",
          };
        })
      );

      setAttendanceDraft(
        prevData.attendance.map((a) => ({
          courseCode: a.courseCode,
          courseName: a.courseName,
          attended: String(a.attended),
          conducted: String(a.conducted),
          portalReportedPct: a.portalReportedPct,
          previousAttended: a.previousAttended ?? null,
          previousConducted: a.previousConducted ?? null,
          effectiveDate: a.effectiveDate,
          effectiveDateConfirmed: false,
          confirmOlderOverwrite: false,
          diffStatus: a.diffStatus,
          warnings: a.warnings,
          include: a.isValid && a.diffStatus !== "older_or_reduced",
        }))
      );

      setResultsDraft(
        prevData.results.map((r) => ({
          courseCode: r.courseCode,
          courseName: r.courseName,
          assessmentLabel: r.assessmentLabel,
          kind: r.kind,
          obtainedMarks: r.obtainedMarks !== null ? String(r.obtainedMarks) : "",
          maxMarks: r.maxMarks !== null ? String(r.maxMarks) : "",
          status: r.status,
          resultSource: r.resultSource,
          rawValue: r.rawValue,
          isLikelyPlaceholder: r.isLikelyPlaceholder,
          diffStatus: r.diffStatus,
          confirmOverwriteFinal: false,
          confirmZeroScore: false,
          warnings: r.warnings,
          include:
            r.obtainedMarks !== null &&
            r.status !== "placeholder" &&
            r.status !== "unavailable" &&
            r.diffStatus !== "conflict_final_protection",
        }))
      );

      setExamsDraft(
        prevData.exams.map((ex) => ({
          examTitle: ex.examTitle,
          courseCode: ex.courseCode,
          courseName: ex.courseName,
          examDate: ex.examDate || "",
          rawDateText: ex.rawDateText,
          ambiguousDate: ex.ambiguousDate,
          dateFormatCandidates: ex.dateFormatCandidates,
          startTime: ex.startTime,
          endTime: ex.endTime,
          venue: ex.venue,
          examType: ex.examType,
          createRevisionTask: true,
          warnings: ex.warnings,
          include: Boolean(ex.examDate && !ex.ambiguousDate),
        }))
      );

      setConfirmedRemovedSlots([]);
      toast.success("Extraction preview ready — verify changes before saving.");
    } finally {
      setPreviewing(false);
    }
  }

  // Live validation across every editable draft row
  const attendanceValidations = React.useMemo(
    () =>
      attendanceDraft.map((a) =>
        validateAttendanceInput({
          attended: a.attended,
          conducted: a.conducted,
          effectiveDate: a.effectiveDate,
          effectiveDateConfirmed: a.effectiveDateConfirmed,
        })
      ),
    [attendanceDraft]
  );

  const resultValidations = React.useMemo(
    () =>
      resultsDraft.map((r) =>
        validateAssessmentMarksInput({
          obtainedMarks: r.obtainedMarks,
          maxMarks: r.maxMarks,
          status: r.status,
          include: r.include,
        })
      ),
    [resultsDraft]
  );

  const timetableOverlaps = React.useMemo(
    () => detectTimetableSlotOverlaps(timetableDraft),
    [timetableDraft]
  );

  const timetableRowValidations = React.useMemo(
    () =>
      timetableDraft.map((t, i) => {
        // Validate strict fields on included rows AND always reject reversed/invalid times anywhere in the draft
        const res = validateTimetableSlotInput({
          weekday: t.weekday,
          startTime: t.startTime,
          endTime: t.endTime,
          courseCode: t.courseCode,
          courseTitle: t.courseTitle,
          include: true,
        });
        if (!t.include) {
          if (t.startTime && t.endTime && (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t.startTime) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t.endTime) || t.startTime >= t.endTime)) {
            return res;
          }
          return { valid: true, blockingError: null, warnings: [] };
        }
        if (timetableOverlaps.has(i) && res.valid) {
          return { valid: false, blockingError: "Overlaps with another selected class slot." };
        }
        return res;
      }),
    [timetableDraft, timetableOverlaps]
  );

  const hasTimetableReviewContext =
    timetableDraft.length > 0 || coursesDraft.some((c) => c.include);
  const semesterDateError = hasTimetableReviewContext
    ? validateSemesterDateRange(semesterStart, semesterEnd)
    : null;

  const missingCreditsError = coursesDraft.some(
    (c) => c.include && (!c.credits.trim() || Number(c.credits) <= 0 || Number(c.credits) > 20)
  );

  const unconfirmedAttendanceDate = attendanceDraft.some(
    (a) => a.include && !a.effectiveDateConfirmed
  );

  const ambiguousExamDateError = examsDraft.some(
    (ex) => ex.include && !/^\d{4}-\d{2}-\d{2}$/.test(ex.examDate)
  );

  const blockingErrorsList = React.useMemo(() => {
    const errs: string[] = [];
    if (preview?.targetSemesterMismatch && !allowCrossSemesterImport) {
      errs.push(
        `Target semester mismatch (detected Semester ${preview.detectedSemesterNumber} vs selected Semester ${preview.targetSemesterNumber}). Switch Target Semester or confirm cross-semester import.`
      );
    }
    if (!resultSourceConfirmed && resultsDraft.some((r) => r.include)) {
      errs.push("Confirm whether uploaded Results are Final or Provisional.");
    }
    if (missingCreditsError) {
      errs.push("Enter valid credits (1–20) for all selected courses.");
    }
    attendanceDraft.forEach((a, i) => {
      if (a.include && !attendanceValidations[i]?.valid) {
        errs.push(`${a.courseCode}: ${attendanceValidations[i].blockingError}`);
      }
    });
    if (unconfirmedAttendanceDate) {
      errs.push("Confirm the effective capture date checkbox for each selected attendance row.");
    }
    resultsDraft.forEach((r, i) => {
      if (r.include && !resultValidations[i]?.valid) {
        errs.push(`${r.courseCode} ${r.assessmentLabel}: ${resultValidations[i].blockingError}`);
      }
    });
    if (semesterDateError) errs.push(semesterDateError);
    timetableDraft.forEach((t, i) => {
      if (!timetableRowValidations[i]?.valid) {
        errs.push(
          `${t.weekday} ${t.startTime || "--:--"}: ${timetableRowValidations[i].blockingError}`
        );
      }
    });
    if (ambiguousExamDateError) {
      errs.push("Confirm valid YYYY-MM-DD dates for all selected exam rows.");
    }
    return errs;
  }, [
    preview,
    allowCrossSemesterImport,
    resultSourceConfirmed,
    missingCreditsError,
    attendanceDraft,
    attendanceValidations,
    unconfirmedAttendanceDate,
    resultsDraft,
    resultValidations,
    semesterDateError,
    timetableDraft,
    timetableRowValidations,
    ambiguousExamDateError,
  ]);

  async function handleCommitImport() {
    if (!userAuthorized) {
      toast.error("Please confirm authorization to import these personal records.");
      return;
    }
    if (blockingErrorsList.length > 0) {
      toast.error(blockingErrorsList[0]);
      return;
    }

    const hasTimetableCommit = timetableDraft.some((t) => t.include && t.courseCode.trim());
    const hasAnySelection =
      coursesDraft.some((c) => c.include) ||
      hasTimetableCommit ||
      attendanceDraft.some((a) => a.include) ||
      resultsDraft.some((r) => r.include && r.obtainedMarks.trim() !== "") ||
      examsDraft.some((ex) => ex.include && ex.examDate);

    if (!hasAnySelection) {
      toast.error("No extracted records are selected for import. Add or select at least one record.");
      return;
    }

    setCommitting(true);
    try {
      const res = await fetch("/api/academics/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "commit",
          userAuthorizedImport: userAuthorized,
          detectedSemesterNumber: preview?.detectedSemesterNumber ?? null,
          allowCrossSemesterImport,
          targetSemesterId: targetSemId || undefined,
          createSemesterNumber: preview?.semesterNumber ?? undefined,
          createSemesterName: preview?.semesterLabel || undefined,
          semesterStart,
          semesterEnd,
          importMode,
          confirmedRemovedSlotKeys: confirmedRemovedSlots,
          electiveConflictsCount: preview?.electiveConflicts?.length ?? 0,
          skippedElectivesCount: preview?.summary.skippedElectivesCount ?? 0,
          classesDetectedCount: timetableDraft.length,
          docTypes: preview?.documents.map((d) => d.classification.docType) ?? [],
          courses: coursesDraft
            .filter((c) => c.include)
            .map((c) => ({
              courseCode: c.courseCode.trim(),
              courseTitle: c.courseTitle.trim(),
              courseType: c.courseType,
              enrollmentStatus: c.enrollmentStatus,
              credits: Number(c.credits),
              gradingScheme: c.gradingScheme,
              hasLab: c.hasLab || c.gradingScheme === "five_credit_lab",
              include: true,
            })),
          timetableSlots: (() => {
            const selected = timetableDraft.filter((t) => t.include && t.courseCode.trim());
            const seenBaseKeys = new Map<string, number>();
            const semPrefix = preview?.semesterNumber ? `sem-${preview.semesterNumber}` : "sem-x";
            return selected.map((t) => {
              const baseKey = `${semPrefix}:${t.weekday}:${t.startTime}-${t.endTime}`;
              const count = seenBaseKeys.get(baseKey) ?? 0;
              seenBaseKeys.set(baseKey, count + 1);
              const existingMatchesTime =
                t.slotKey.includes(t.weekday) && t.slotKey.includes(`${t.startTime}-${t.endTime}`);
              const resolvedKey =
                count === 0 && existingMatchesTime
                  ? t.slotKey
                  : count === 0
                    ? baseKey
                    : `${baseKey}:${t.courseCode.trim().toUpperCase()}:${count}`;
              return {
                slotKey: resolvedKey,
                weekday: t.weekday,
                weekdayIndex: WEEKDAY_INDEX[t.weekday],
                startTime: t.startTime,
                endTime: t.endTime,
                courseCode: t.courseCode.trim(),
                courseTitle: t.courseTitle.trim() || t.courseCode.trim(),
                classType: t.classType,
                facultyNames: t.facultyText
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean),
                location: t.location.trim(),
                include: true,
              };
            });
          })(),
          attendance: attendanceDraft
            .filter((a) => a.include)
            .map((a) => ({
              courseCode: a.courseCode.trim(),
              courseName: a.courseName.trim(),
              attended: Number(a.attended),
              conducted: Number(a.conducted),
              portalReportedPct: a.portalReportedPct,
              effectiveDate: a.effectiveDate,
              confirmOlderOverwrite: a.confirmOlderOverwrite,
              include: true,
            })),
          results: resultsDraft
            .filter((r) => r.include && r.obtainedMarks.trim() !== "")
            .map((r) => ({
              courseCode: r.courseCode.trim(),
              courseName: r.courseName.trim(),
              assessmentLabel: r.assessmentLabel.trim(),
              kind: r.kind,
              obtainedMarks: Number(r.obtainedMarks),
              maxMarks: r.maxMarks ? Number(r.maxMarks) : null,
              status: r.status,
              resultSource: r.resultSource,
              confirmOverwriteFinal: r.confirmOverwriteFinal,
              confirmZeroScore: r.confirmZeroScore,
              include: true,
            })),
          exams: examsDraft
            .filter((ex) => ex.include && ex.examDate)
            .map((ex) => ({
              examTitle: ex.examTitle,
              courseCode: ex.courseCode.trim(),
              courseName: ex.courseName.trim(),
              examDate: ex.examDate,
              startTime: ex.startTime,
              endTime: ex.endTime,
              venue: ex.venue,
              examType: ex.examType,
              createRevisionTask: ex.createRevisionTask,
              include: true,
            })),
        }),
      });
      const json = await res.json();
      if (!json.ok) {
        toast.error(json.error?.message || "Commit failed.");
        return;
      }

      if (hasTimetableCommit) {
        const verifyRes = await fetch("/api/academics/import");
        const verifyJson = await verifyRes.json().catch(() => null);
        const persistedCount = Array.isArray(verifyJson?.data?.importedEvents)
          ? verifyJson.data.importedEvents.filter((ev: { is_cancelled?: boolean }) => !ev.is_cancelled).length
          : 0;
        if (persistedCount === 0) {
          toast.error("Import completed, but no saved timetable events were found on verification.");
          return;
        }
      }

      setCommitSummary(json.data.summary);
      setPreview(null);
      setQueuedFiles([]);
      toast.success("Academic records imported & synced across LifeOS!");
      void loadHistory();
      onImportCommitted();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("lifeos:data-updated"));
      }
      router.refresh();
    } finally {
      setCommitting(false);
    }
  }

  async function handleUndoImport(importId: string) {
    const res = await fetch("/api/academics/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "undo", importId }),
    });
    const json = await res.json();
    if (!json.ok) {
      toast.error(json.error?.message || "Undo failed.");
      return;
    }
    toast.success("Import safely undone without overwriting manual edits.");
    void loadHistory();
    onImportCommitted();
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("lifeos:data-updated"));
    }
    router.refresh();
  }

  const imageRefs = queuedFiles.filter((q) => q.previewObjectUrl);

  return (
    <div className="space-y-4">
      {legacyRepairSlots.length > 0 && !preview && (
        <Card className="border-amber-500/50 bg-amber-500/10">
          <CardContent className="pt-4 text-xs space-y-2.5">
            <div className="font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              Legacy Timetable Timings Detected ({legacyRepairSlots.length} slot(s) currently stored at 09:00–10:00)
            </div>
            <p className="text-amber-900/90 dark:text-amber-200/90">
              Earlier imports collapsed class timings to 09:00–10:00. LifeOS will never guess your original timings — upload your timetable screenshot or edit the affected slots below. Historical attendance, past classes, exams, manual edits, and unrelated calendar events remain untouched.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  const activeSem = semesters.find((s) => s.id === targetSemId) ?? semesters[0];
                  setImportMode("replace_future");
                  setPreview({
                    semesterNumber: activeSem?.term_number ?? null,
                    semesterLabel: activeSem?.name || "Target Semester",
                    detectedSemesterNumber: activeSem?.term_number ?? null,
                    targetSemesterNumber: activeSem?.term_number ?? null,
                    targetSemesterMismatch: false,
                    hasEnrolledCoursesContext: true,
                    enrolledCourseCodes: legacyRepairSlots.map((s) => s.courseCode),
                    documents: [],
                    courses: [],
                    timetableSlots: [],
                    timetableColumns: [],
                    electiveConflicts: [],
                    attendance: [],
                    results: [],
                    exams: [],
                    removedTimetableSlots: [],
                    summary: {
                      coursesCount: 0,
                      timetableSlotsCount: legacyRepairSlots.length,
                      classesDetected: legacyRepairSlots.length,
                      classesScheduled: legacyRepairSlots.length,
                      unmatchedTimetableCount: 0,
                      electiveConflictsCount: 0,
                      skippedElectivesCount: 0,
                      duplicatesCount: 0,
                      attendanceCount: 0,
                      resultsCount: 0,
                      examsCount: 0,
                      warningsCount: 0,
                    },
                    warnings: [],
                  });
                  setCoursesDraft([]);
                  setAttendanceDraft([]);
                  setResultsDraft([]);
                  setExamsDraft([]);
                  setTimetableDraft(
                    legacyRepairSlots.map((s) => ({
                      slotKey: s.slotKey,
                      weekday: s.weekday,
                      weekdayIndex: WEEKDAY_INDEX[s.weekday],
                      startTime: "",
                      endTime: "",
                      slotLabel: "Enter true timing",
                      courseCode: s.courseCode,
                      courseTitle: s.courseTitle,
                      classType: s.classType,
                      facultyText: s.facultyText,
                      location: s.location,
                      matchState: "matched",
                      warnings: [`Previously stored as ${s.storedHm} — enter your actual start and end time.`],
                      alternatives: [],
                      include: true,
                    }))
                  );
                }}
              >
                Repair Affected Slots (Preserve History)
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setImportMode("replace_future");
                  fileInputRef.current?.click();
                }}
              >
                Re-Import Timetable Screenshot
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" />
              Academic Smart Import
            </CardTitle>
            <CardDescription>
              Voluntarily upload PESU Academy screenshots to extract courses, timetable slots, attendance snapshots, and results — zero university logins or portal scraping.
            </CardDescription>
          </div>
          <Badge variant="success" className="gap-1">
            <ShieldCheck className="h-3.5 w-3.5" /> On-device Privacy
          </Badge>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="smart-import-sem" className="text-xs font-medium">
                Target Semester
              </label>
              <Select
                id="smart-import-sem"
                value={targetSemId}
                onChange={(e) => setTargetSemId(e.target.value)}
              >
                {semesters.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} (Sem {s.term_number})
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={stripPortalBanner}
                  onChange={(e) => setStripPortalBanner(e.target.checked)}
                />
                <span>Crop top portal banner/profile header during OCR</span>
              </label>
            </div>
          </div>

          {/* Drag & Drop + Paste + Mobile Camera Upload Box */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              void handleFilesAdded(Array.from(e.dataTransfer.files));
            }}
            className={`rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
              isDragging ? "border-primary bg-primary/5" : "border-border bg-muted/20"
            }`}
          >
            <Upload className="mx-auto mb-2 h-7 w-7 text-primary" />
            <p className="text-sm font-semibold">Drop screenshots or documents here</p>
            <p className="mt-1 text-xs text-muted-foreground">
              PNG, JPG, JPEG, WebP, PDF, CSV, ICS • Supports multiple screenshots, drag &amp; drop, camera, and Ctrl+V paste
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button type="button" size="sm" onClick={() => fileInputRef.current?.click()}>
                <Upload className="h-3.5 w-3.5" /> Select Files
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => cameraInputRef.current?.click()}>
                <Camera className="h-3.5 w-3.5" /> Camera
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  toast.info("Press Ctrl+V (or Cmd+V) anywhere on this screen to paste a copied screenshot.")
                }
              >
                <ClipboardPaste className="h-3.5 w-3.5" /> Paste Screenshot
              </Button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp,application/pdf,.csv,.ics"
              className="hidden"
              onChange={(e) => {
                void handleFilesAdded(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                void handleFilesAdded(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
          </div>

          {/* Anonymized Synthetic Sample Library for Safe Testing */}
          <div className="rounded-xl border border-border bg-muted/20 p-3 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">Synthetic Sample Library (Safe Testing)</span>
              <span className="text-[11px] text-muted-foreground">
                Load anonymized sample documents with zero personal info
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SYNTHETIC_ACADEMIC_SAMPLES.map((s) => (
                <Button
                  key={s.id}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => loadSyntheticSample(s.id)}
                  className="h-7 text-[11px]"
                >
                  + {s.title}
                </Button>
              ))}
            </div>
          </div>

          {/* Detected Documents Queue */}
          {queuedFiles.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span>Detected documents ({queuedFiles.length})</span>
                <span className="text-muted-foreground font-normal">
                  No PESU Academy login required • Screenshots stay on-device by default
                </span>
              </div>
              <div className="space-y-2">
                {queuedFiles.map((q) => {
                  const meta = DOC_TYPE_META[q.detectedType];
                  const Icon = meta.icon;
                  return (
                    <div
                      key={q.fileId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={q.selected}
                          onChange={(e) =>
                            setQueuedFiles((prev) =>
                              prev.map((x) =>
                                x.fileId === q.fileId ? { ...x, selected: e.target.checked } : x
                              )
                            )
                          }
                        />
                        <Icon className="h-4 w-4 shrink-0 text-primary" />
                        <div className="min-w-0">
                          <div className="font-semibold truncate">
                            {meta.label}{" "}
                            <span className="font-normal text-muted-foreground">({q.fileName})</span>
                          </div>
                          <div className="text-[11px] text-muted-foreground">{q.detectedSubtitle}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {q.extracting && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              cancelledFileIdsRef.current.add(q.fileId);
                              setQueuedFiles((prev) => prev.filter((x) => x.fileId !== q.fileId));
                            }}
                            className="h-7 text-[11px]"
                          >
                            Cancel
                          </Button>
                        )}
                        {q.ocrFailed && q.sourceFileObj && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setQueuedFiles((prev) =>
                                prev.map((x) =>
                                  x.fileId === q.fileId
                                    ? { ...x, extracting: true, ocrFailed: false, detectedSubtitle: "Retrying OCR..." }
                                    : x
                                )
                              );
                              void processSingleFileOcr(q.sourceFileObj!, q.fileId);
                            }}
                            className="h-7 text-[11px]"
                          >
                            Retry OCR
                          </Button>
                        )}
                        {q.previewObjectUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewThumbOpen(previewThumbOpen === q.fileId ? null : q.fileId)
                            }
                            className="text-[11px] font-medium text-primary hover:underline"
                          >
                            {previewThumbOpen === q.fileId ? "Hide Ref" : "View Ref"}
                          </button>
                        )}
                        <Select
                          aria-label={`Document type for ${q.fileName}`}
                          value={q.forcedDocType || q.detectedType}
                          onChange={(e) => {
                            const val = e.target.value as AcademicImportDocType;
                            setQueuedFiles((prev) =>
                              prev.map((x) =>
                                x.fileId === q.fileId
                                  ? { ...x, forcedDocType: val, detectedType: val }
                                  : x
                              )
                            );
                          }}
                          className="h-7 w-36 text-[11px]"
                        >
                          <option value="unknown">Auto-Detect</option>
                          <option value="my_courses">My Courses</option>
                          <option value="timetable">Class Timetable</option>
                          <option value="my_attendance">My Attendance</option>
                          <option value="results">ISA / ESA Results</option>
                          <option value="exam_timetable">Exam Timetable</option>
                        </Select>
                        <Badge variant={q.extracting ? "secondary" : "success"} className="text-[10px]">
                          {q.extracting ? "Extracting..." : q.selected ? "Selected" : "Skipped"}
                        </Badge>
                        <button
                          type="button"
                          aria-label={`Remove ${q.fileName}`}
                          onClick={() => {
                            if (q.previewObjectUrl) URL.revokeObjectURL(q.previewObjectUrl);
                            setQueuedFiles((prev) => prev.filter((x) => x.fileId !== q.fileId));
                          }}
                          className="text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      {previewThumbOpen === q.fileId && q.previewObjectUrl && (
                        <div className="w-full pt-2">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={q.previewObjectUrl}
                            alt={`Original reference for ${q.fileName}`}
                            className="max-h-56 rounded-lg border border-border object-contain"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <Button
                type="button"
                className="w-full"
                disabled={
                  previewing ||
                  queuedFiles.every((q) => !q.selected) ||
                  queuedFiles.some((q) => q.selected && q.extracting)
                }
                onClick={() => void runBatchPreview()}
              >
                {previewing || queuedFiles.some((q) => q.selected && q.extracting) ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                {queuedFiles.some((q) => q.selected && q.extracting)
                  ? "Extracting screenshot OCR..."
                  : `Review Changes (${queuedFiles.filter((q) => q.selected).length} selected)`}
              </Button>
            </div>
          )}

          {/* Manual Text / Editable Fallback */}
          <details className="rounded-xl border border-border bg-muted/20 p-3 text-xs">
            <summary className="cursor-pointer font-medium">
              Manual / OCR Fallback: Paste copied table or exam text directly
            </summary>
            <div className="mt-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  aria-label="Manual fallback document type"
                  value={manualType}
                  onChange={(e) => setManualType(e.target.value as AcademicImportDocType)}
                  className="h-8 w-44 text-xs"
                >
                  <option value="my_courses">My Courses</option>
                  <option value="timetable">Class Timetable</option>
                  <option value="my_attendance">My Attendance</option>
                  <option value="results">ISA / ESA Results</option>
                  <option value="exam_timetable">Exam Timetable</option>
                </Select>
                <Button type="button" size="sm" variant="outline" onClick={addManualFallbackDocument}>
                  Add Text to Queue
                </Button>
              </div>
              <textarea
                rows={4}
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                placeholder="Paste copied portal rows, CSV, or OCR text here..."
                className="w-full rounded-lg border border-border bg-background p-2 font-mono text-xs"
              />
            </div>
          </details>
        </CardContent>
      </Card>

      {/* Commit Summary Banner */}
      {commitSummary && (
        <Card className="border-emerald-500/40 bg-emerald-500/10">
          <CardContent className="pt-4 text-xs space-y-3">
            <div className="font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
              <Check className="h-4 w-4" /> Academic Import Verified &amp; Synced Across LifeOS
            </div>
            <div className="grid gap-2 sm:grid-cols-4 lg:grid-cols-7">
              <div className="rounded-lg border border-border/60 bg-card/80 p-2">
                <div className="text-[10px] text-muted-foreground">Classes Detected</div>
                <div className="text-base font-bold">
                  {String(commitSummary.classesDetected ?? commitSummary.classesImported ?? 0)}
                </div>
              </div>
              <div className="rounded-lg border border-border/60 bg-card/80 p-2">
                <div className="text-[10px] text-muted-foreground">Classes Scheduled</div>
                <div className="text-base font-bold">
                  {String(commitSummary.classesScheduled ?? commitSummary.classesImported ?? 0)}
                </div>
              </div>
              <div className="rounded-lg border border-border/60 bg-card/80 p-2">
                <div className="text-[10px] text-muted-foreground">Updated Slots</div>
                <div className="text-base font-bold">{String(commitSummary.classesUpdated ?? 0)}</div>
              </div>
              <div className="rounded-lg border border-border/60 bg-card/80 p-2">
                <div className="text-[10px] text-muted-foreground">Courses Matched</div>
                <div className="text-base font-bold">
                  {String(commitSummary.coursesMatched ?? commitSummary.coursesAdded ?? 0)}
                </div>
              </div>
              <div className="rounded-lg border border-border/60 bg-card/80 p-2">
                <div className="text-[10px] text-muted-foreground">Skipped Electives</div>
                <div className="text-base font-bold">{String(commitSummary.skippedElectives ?? 0)}</div>
              </div>
              <div className="rounded-lg border border-border/60 bg-card/80 p-2">
                <div className="text-[10px] text-muted-foreground">Weekly Slots</div>
                <div className="text-base font-bold">{String(commitSummary.weeklyOccurrences ?? 0)}</div>
              </div>
              <div className="rounded-lg border border-border/60 bg-card/80 p-2">
                <div className="text-[10px] text-muted-foreground">Newly Generated</div>
                <div className="text-base font-bold">
                  +{String(commitSummary.timetableEventsCreated ?? 0)}
                </div>
              </div>
              <div className="rounded-lg border border-border/60 bg-card/80 p-2">
                <div className="text-[10px] text-muted-foreground">Total Active Scheduled</div>
                <div className="text-base font-bold">
                  {String(commitSummary.verifiedPersistedEvents ?? commitSummary.timetableEventsCreated ?? 0)}
                </div>
              </div>
            </div>
            <p className="text-muted-foreground">
              Courses: <strong>+{String(commitSummary.coursesAdded ?? 0)}</strong> added /{" "}
              <strong>{String(commitSummary.coursesUpdated ?? 0)}</strong> updated • Attendance baselines:{" "}
              <strong>{String(commitSummary.attendanceUpdated ?? 0)}</strong> • Results:{" "}
              <strong>{String(commitSummary.resultsImported ?? 0)}</strong> • Exams:{" "}
              <strong>{String(commitSummary.examsCreated ?? 0)}</strong>
            </p>
            <div className="flex flex-wrap gap-2">
              {onViewTimetable && (
                <Button type="button" size="sm" onClick={onViewTimetable} className="h-8 text-xs">
                  <Calendar className="h-3.5 w-3.5" /> View Timetable
                </Button>
              )}
              <Button type="button" size="sm" variant="outline" asChild className="h-8 text-xs">
                <Link href="/time?tab=calendar">Open Calendar</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Guided Preview, Strict Validation & Editable Diff Review */}
      {preview && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Review Changes ({preview.semesterLabel})
            </CardTitle>
            <CardDescription>
              Courses resolve first, non-enrolled timetable electives are filtered, invalid counts/marks are blocked immediately, and unreleased NA/TAL fields never become zeros. Data source: user-provided screenshots.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-5 text-xs">
            {/* Cross-Semester Safety Guard */}
            {preview.targetSemesterMismatch && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 space-y-2 text-rose-800 dark:text-rose-200">
                <div className="font-semibold flex items-center gap-1.5">
                  <XCircle className="h-4 w-4" /> Semester Mismatch Blocked
                </div>
                <p>
                  Screenshots indicate <strong>Semester {preview.detectedSemesterNumber}</strong>, while LifeOS Target Semester is{" "}
                  <strong>Semester {preview.targetSemesterNumber}</strong>.
                </p>
                <label className="flex items-center gap-2 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowCrossSemesterImport}
                    onChange={(e) => setAllowCrossSemesterImport(e.target.checked)}
                  />
                  <span>I understand and want to import into the selected Target Semester anyway</span>
                </label>
              </div>
            )}

            {/* Side-by-Side Source Image Reference Strip when screenshots were uploaded */}
            {imageRefs.length > 0 && (
              <details open={timetableDraft.length > 0} className="rounded-xl border border-border bg-muted/20 p-3">
                <summary className="cursor-pointer font-semibold">
                  Original Screenshot Reference ({imageRefs.length} image{imageRefs.length > 1 ? "s" : ""})
                </summary>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {imageRefs.map((img) => (
                    <div key={img.fileId} className="space-y-1 rounded-lg border border-border bg-card p-2">
                      <div className="text-[11px] font-medium truncate">{img.fileName}</div>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={img.previewObjectUrl}
                        alt={`Source screenshot ${img.fileName}`}
                        className="max-h-64 w-full rounded object-contain"
                      />
                    </div>
                  ))}
                </div>
              </details>
            )}

            {/* Zero Timetable Slots Error + Manual Fallback Prompt */}
            {preview.documents.some((d) => d.classification.docType === "timetable") &&
              timetableDraft.length === 0 && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 space-y-2 text-rose-800 dark:text-rose-200"
                >
                  <div className="font-semibold flex items-center gap-1.5">
                    <XCircle className="h-4 w-4" /> Zero Timetable Slots Extracted
                  </div>
                  <p className="text-[11px]">
                    On-device OCR could not extract structured class slots from this image. Add class slots manually below or paste the copied timetable rows in the fallback box — no empty timetable will be imported.
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setTimetableDraft([
                        {
                          slotKey: `manual:Monday:08:00-09:00:${Date.now()}`,
                          weekday: "Monday",
                          weekdayIndex: 1,
                          startTime: "08:00",
                          endTime: "09:00",
                          slotLabel: "08:00-09:00",
                          courseCode: coursesDraft[0]?.courseCode || "COURSE101",
                          courseTitle: coursesDraft[0]?.courseTitle || "New Class",
                          classType: "lecture",
                          facultyText: "",
                          location: "",
                          matchState: coursesDraft.length > 0 ? "matched" : "unmatched",
                          warnings: [],
                          alternatives: [],
                          include: true,
                        },
                      ])
                    }
                    className="h-7 text-[11px]"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Class Slot Manually
                  </Button>
                </div>
              )}

            {/* Elective Cross-Reference Resolution Banner */}
            {(preview.electiveConflicts?.length ?? 0) > 0 && (
              <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 space-y-1 text-sky-900 dark:text-sky-200">
                <div className="font-semibold">
                  Elective Filtering Applied ({preview.electiveConflicts!.length} slot(s))
                </div>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                  {preview.electiveConflicts!.map((ec) => (
                    <li key={ec.slotKey}>
                      {ec.weekday} ({ec.slotLabel}): {ec.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {blockingErrorsList.length > 0 && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 space-y-1 text-rose-800 dark:text-rose-200"
              >
                <div className="font-semibold flex items-center gap-1.5">
                  <XCircle className="h-3.5 w-3.5" /> Blocking Validation Errors ({blockingErrorsList.length})
                </div>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                  {blockingErrorsList.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              </div>
            )}

            {preview.warnings.length > 0 && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 space-y-1 text-amber-800 dark:text-amber-200">
                <div className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5" /> Warnings ({preview.warnings.length})
                </div>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                  {preview.warnings.slice(0, 8).map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* 1. My Courses Preview */}
            {coursesDraft.length > 0 && (
              <div className="space-y-2">
                <h3 className="font-semibold">1. My Courses ({coursesDraft.length})</h3>
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-muted/50 text-muted-foreground">
                      <tr>
                        <th className="p-2">Import</th>
                        <th className="p-2">Code</th>
                        <th className="p-2">Title</th>
                        <th className="p-2">Type</th>
                        <th className="p-2">Credits (Required)</th>
                        <th className="p-2">Grading Scheme</th>
                        <th className="p-2">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {coursesDraft.map((c, idx) => {
                        const badge = friendlyStatusLabel(c.credits ? c.diffStatus : "unmatched");
                        return (
                          <tr key={`${c.courseCode}-${idx}`} className="border-t border-border">
                            <td className="p-2">
                              <input
                                type="checkbox"
                                checked={c.include}
                                onChange={(e) =>
                                  setCoursesDraft((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, include: e.target.checked } : x))
                                  )
                                }
                              />
                            </td>
                            <td className="p-2">
                              <Input
                                aria-label={`Course code ${idx + 1}`}
                                value={c.courseCode}
                                onChange={(e) =>
                                  setCoursesDraft((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, courseCode: e.target.value.toUpperCase() } : x
                                    )
                                  )
                                }
                                className="h-7 w-28 font-mono text-xs font-semibold"
                              />
                            </td>
                            <td className="p-2">
                              <Input
                                aria-label={`Course title ${c.courseCode}`}
                                value={c.courseTitle}
                                onChange={(e) =>
                                  setCoursesDraft((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, courseTitle: e.target.value } : x
                                    )
                                  )
                                }
                                className="h-7 text-xs min-w-[180px]"
                              />
                            </td>
                            <td className="p-2">
                              <Badge variant="outline">{c.courseType}</Badge>
                            </td>
                            <td className="p-2">
                              <Input
                                aria-label={`Credits for ${c.courseCode}`}
                                type="number"
                                step="0.5"
                                min="1"
                                max="20"
                                placeholder="Required"
                                value={c.credits}
                                onChange={(e) =>
                                  setCoursesDraft((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, credits: e.target.value } : x))
                                  )
                                }
                                className={`h-7 w-24 text-xs ${!c.credits ? "border-amber-500" : ""}`}
                              />
                            </td>
                            <td className="p-2">
                              <Select
                                aria-label={`Grading scheme for ${c.courseCode}`}
                                value={c.gradingScheme}
                                onChange={(e) => {
                                  const scheme = e.target.value as "standard" | "five_credit_lab";
                                  setCoursesDraft((prev) =>
                                    prev.map((x, i) =>
                                      i === idx
                                        ? { ...x, gradingScheme: scheme, hasLab: scheme === "five_credit_lab" }
                                        : x
                                    )
                                  );
                                }}
                                className="h-7 text-xs"
                              >
                                <option value="standard">Standard PES (40/40/10/100)</option>
                                <option value="five_credit_lab">5-Cr Lab ((ESA+Lab)/120×50)</option>
                              </Select>
                            </td>
                            <td className="p-2">
                              <Badge variant={badge.variant}>{badge.label}</Badge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Guided Resolution when no enrolled courses exist or all timetable slots are unmatched */}
            {timetableDraft.length > 0 &&
              (!preview.hasEnrolledCoursesContext || timetableDraft.every((t) => !t.include)) && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2 text-amber-900 dark:text-amber-200">
                  <div className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4" /> Guided Resolution: Confirm Enrolled Courses for Timetable
                  </div>
                  <p className="text-[11px]">
                    No matching enrolled courses exist in your target semester yet. Import your <strong>My Courses</strong> screenshot for automatic elective filtering, or automatically stage these extracted timetable subjects as courses so no slots are skipped.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        const existingCodes = new Set(
                          coursesDraft.map((c) => c.courseCode.trim().toUpperCase())
                        );
                        const addedCourses: EditableCourseRow[] = [];
                        for (const slot of timetableDraft) {
                          const code = slot.courseCode.trim().toUpperCase();
                          if (!code || existingCodes.has(code)) continue;
                          existingCodes.add(code);
                          const isLab = slot.classType === "lab" || /\blab/i.test(slot.courseTitle);
                          addedCourses.push({
                            courseCode: code,
                            courseTitle: slot.courseTitle || code,
                            courseType: slot.classType === "elective" ? "EC" : "CC",
                            enrollmentStatus: "Enrolled",
                            credits: isLab ? "5" : "4",
                            gradingScheme: isLab ? "five_credit_lab" : "standard",
                            hasLab: isLab,
                            diffStatus: "new",
                            include: true,
                          });
                        }
                        if (addedCourses.length > 0) {
                          setCoursesDraft((prev) => [...prev, ...addedCourses]);
                        }
                        setTimetableDraft((prev) =>
                          prev.map((slot) => ({
                            ...slot,
                            include: true,
                            matchState: "matched",
                          }))
                        );
                        toast.success(`Staged ${addedCourses.length} course(s) and enabled ${timetableDraft.length} timetable slot(s).`);
                      }}
                      className="h-7 text-[11px]"
                    >
                      Confirm &amp; Create Missing Courses ({timetableDraft.length} slots)
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => fileInputRef.current?.click()}
                      className="h-7 text-[11px]"
                    >
                      Upload My Courses Screenshot Instead
                    </Button>
                  </div>
                </div>
              )}

            {/* 2. Weekly Timetable Grid Preview & Full Inline Editing */}
            {preview && timetableDraft.length === 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-border p-3 text-xs">
                <span className="text-muted-foreground">
                  2. Weekly Timetable (0 slots extracted — you can add slots manually)
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setTimetableDraft([
                      {
                        slotKey: `manual:Monday:08:00-09:00:${Date.now()}`,
                        weekday: "Monday",
                        weekdayIndex: 1,
                        startTime: "08:00",
                        endTime: "09:00",
                        slotLabel: "08:00-09:00",
                        courseCode: coursesDraft[0]?.courseCode || "COURSE101",
                        courseTitle: coursesDraft[0]?.courseTitle || "New Class",
                        classType: "lecture",
                        facultyText: "",
                        location: "",
                        matchState: "matched",
                        warnings: [],
                        alternatives: [],
                        include: true,
                      },
                    ])
                  }
                  className="h-7 text-[11px]"
                >
                  <Plus className="h-3 w-3" /> Add Class Slot
                </Button>
              </div>
            )}
            {timetableDraft.length > 0 && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-semibold">
                      2. Class Timetable Grid &amp; Slot Editor ({timetableDraft.length} detected •{" "}
                      {timetableDraft.filter((t) => t.include).length} scheduled)
                    </h3>
                    <p className="text-[11px] text-muted-foreground">
                      Unmatched: {timetableDraft.filter((t) => !t.include).length} • Skipped electives:{" "}
                      {preview.summary.skippedElectivesCount ?? 0} • Conflicts: {timetableOverlaps.size} • Duplicates:{" "}
                      {preview.summary.duplicatesCount ?? 0}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-1 text-[11px]">
                      Update Mode
                      <Select
                        aria-label="Timetable Import Mode"
                        value={importMode}
                        onChange={(e) => setImportMode(e.target.value as "merge" | "replace_future")}
                        className="h-7 w-44 text-xs"
                      >
                        <option value="merge">Merge with existing timetable</option>
                        <option value="replace_future">Replace future timetable slots</option>
                      </Select>
                    </label>
                    <label className="flex items-center gap-1 text-[11px]">
                      Semester Start
                      <Input
                        aria-label="Semester Start"
                        type="date"
                        value={semesterStart}
                        onChange={(e) => setSemesterStart(e.target.value)}
                        className={`h-7 w-34 text-xs ${semesterDateError ? "border-rose-500" : ""}`}
                      />
                    </label>
                    <label className="flex items-center gap-1 text-[11px]">
                      Semester End
                      <Input
                        aria-label="Semester End"
                        type="date"
                        value={semesterEnd}
                        onChange={(e) => setSemesterEnd(e.target.value)}
                        className={`h-7 w-34 text-xs ${semesterDateError ? "border-rose-500" : ""}`}
                      />
                    </label>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setTimetableDraft((prev) => [
                          ...prev,
                          {
                            slotKey: `manual:Monday:08:00-09:00:${Date.now()}`,
                            weekday: "Monday",
                            weekdayIndex: 1,
                            startTime: "08:00",
                            endTime: "09:00",
                            slotLabel: "08:00-09:00",
                            courseCode: coursesDraft[0]?.courseCode || "COURSE101",
                            courseTitle: coursesDraft[0]?.courseTitle || "New Class",
                            classType: "lecture",
                            facultyText: "",
                            location: "",
                            matchState: "matched",
                            warnings: [],
                            alternatives: [],
                            include: true,
                          },
                        ]);
                      }}
                      className="h-7 text-[11px]"
                    >
                      <Plus className="h-3 w-3" /> Add Slot
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setBreaksDraft((prev) => [
                          ...prev,
                          {
                            id: `brk-${Date.now()}`,
                            label: "Short Break",
                            startTime: "10:00",
                            endTime: "10:30",
                          },
                        ]);
                      }}
                      className="h-7 text-[11px]"
                    >
                      <Plus className="h-3 w-3" /> Add Break
                    </Button>
                  </div>
                </div>

                {semesterDateError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-[11px] font-medium text-rose-400"
                  >
                    {semesterDateError}
                  </div>
                )}

                {/* Editable Break Intervals */}
                {breaksDraft.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/25 p-2.5 text-[11px]">
                    <span className="font-semibold text-muted-foreground">Breaks:</span>
                    {breaksDraft.map((brk) => (
                      <div
                        key={brk.id}
                        className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-1"
                      >
                        <Input
                          aria-label={`Break label ${brk.id}`}
                          value={brk.label}
                          onChange={(e) =>
                            setBreaksDraft((prev) =>
                              prev.map((b) => (b.id === brk.id ? { ...b, label: e.target.value } : b))
                            )
                          }
                          className="h-6 w-24 text-[11px] px-1.5"
                        />
                        <Input
                          type="time"
                          aria-label={`Break start ${brk.id}`}
                          value={brk.startTime}
                          onChange={(e) =>
                            setBreaksDraft((prev) =>
                              prev.map((b) => (b.id === brk.id ? { ...b, startTime: e.target.value } : b))
                            )
                          }
                          className="h-6 w-22 text-[10px] px-1"
                        />
                        <span>–</span>
                        <Input
                          type="time"
                          aria-label={`Break end ${brk.id}`}
                          value={brk.endTime}
                          onChange={(e) =>
                            setBreaksDraft((prev) =>
                              prev.map((b) => (b.id === brk.id ? { ...b, endTime: e.target.value } : b))
                            )
                          }
                          className="h-6 w-22 text-[10px] px-1"
                        />
                        <button
                          type="button"
                          aria-label={`Remove break ${brk.label}`}
                          onClick={() => setBreaksDraft((prev) => prev.filter((b) => b.id !== brk.id))}
                          className="ml-1 text-muted-foreground hover:text-rose-500"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Weekly Grid Matrix: Weekdays as Columns, Time Slots as Rows */}
                {(() => {
                  const rowMap = new Map<
                    string,
                    { label: string; startTime: string; endTime: string; isBreak: boolean }
                  >();
                  for (const s of timetableDraft) {
                    const key = `slot:${s.startTime}-${s.endTime}`;
                    if (!rowMap.has(key)) {
                      rowMap.set(key, {
                        label: `${s.startTime || "?"}–${s.endTime || "?"}`,
                        startTime: s.startTime,
                        endTime: s.endTime,
                        isBreak: false,
                      });
                    }
                  }
                  for (const b of breaksDraft) {
                    const key = `brk:${b.startTime}-${b.endTime}-${b.id}`;
                    rowMap.set(key, {
                      label: `${b.label || "Break"} (${b.startTime}–${b.endTime})`,
                      startTime: b.startTime,
                      endTime: b.endTime,
                      isBreak: true,
                    });
                  }
                  const gridRows = Array.from(rowMap.values()).sort((a, b) =>
                    `${a.startTime}-${a.isBreak ? "0" : "1"}`.localeCompare(
                      `${b.startTime}-${b.isBreak ? "0" : "1"}`
                    )
                  );
                  const weekdaysList: EditableTimetableRow["weekday"][] = [
                    "Monday",
                    "Tuesday",
                    "Wednesday",
                    "Thursday",
                    "Friday",
                    "Saturday",
                  ];
                  return (
                    <div className="overflow-x-auto rounded-xl border border-border bg-card">
                      <table className="w-full min-w-[700px] text-left text-[11px]">
                        <thead className="bg-muted/60 text-muted-foreground">
                          <tr>
                            <th className="p-2 font-semibold w-32">Time Slot</th>
                            {weekdaysList.map((day) => (
                              <th key={day} className="p-2 font-semibold border-l border-border/50">
                                {day}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {gridRows.map((rowSlot, rIdx) => {
                            if (rowSlot.isBreak) {
                              return (
                                <tr key={`brk-${rIdx}`} className="border-t border-border bg-muted/30">
                                  <td className="p-2 font-semibold text-muted-foreground">Break</td>
                                  <td
                                    colSpan={weekdaysList.length}
                                    className="p-1.5 text-center text-[10px] text-muted-foreground"
                                  >
                                    {rowSlot.label || "Scheduled Break"}
                                  </td>
                                </tr>
                              );
                            }
                            return (
                              <tr key={`${rowSlot.startTime}-${rIdx}`} className="border-t border-border">
                                <td className="p-2 font-mono font-semibold whitespace-nowrap bg-muted/20">
                                  {rowSlot.label}
                                </td>
                                {weekdaysList.map((day) => {
                                  const cellSlots = timetableDraft
                                    .map((s, idx) => ({ s, idx }))
                                    .filter(
                                      ({ s }) =>
                                        s.weekday === day &&
                                        s.startTime === rowSlot.startTime &&
                                        s.endTime === rowSlot.endTime
                                    );
                                  if (cellSlots.length === 0) {
                                    return (
                                      <td
                                        key={`${day}-${rowSlot.startTime}`}
                                        className="p-1.5 text-center text-[10px] text-muted-foreground/60 border-l border-border/50"
                                      >
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setTimetableDraft((prev) => [
                                              ...prev,
                                              {
                                                slotKey: `manual:${day}:${rowSlot.startTime}-${rowSlot.endTime}:${Date.now()}`,
                                                weekday: day,
                                                weekdayIndex: WEEKDAY_INDEX[day],
                                                startTime: rowSlot.startTime,
                                                endTime: rowSlot.endTime,
                                                slotLabel: `${rowSlot.startTime}-${rowSlot.endTime}`,
                                                courseCode: coursesDraft[0]?.courseCode || "COURSE101",
                                                courseTitle: coursesDraft[0]?.courseTitle || "New Class",
                                                classType: "lecture",
                                                facultyText: "",
                                                location: "",
                                                matchState: "matched",
                                                warnings: [],
                                                alternatives: [],
                                                include: true,
                                              },
                                            ])
                                          }
                                          className="rounded px-1.5 py-0.5 text-[10px] text-muted-foreground/70 hover:bg-muted hover:text-foreground transition-colors"
                                          title={`Add class on ${day} (${rowSlot.label})`}
                                        >
                                          + Add
                                        </button>
                                      </td>
                                    );
                                  }
                                  const includedInCell = cellSlots.filter(({ s }) => s.include).length;
                                  return (
                                    <td
                                      key={`${day}-${rowSlot.startTime}`}
                                      className="p-1 border-l border-border/50 align-top space-y-1"
                                    >
                                      {cellSlots.map(({ s: slot, idx: slotIdx }) => {
                                        const isFocused = selectedGridSlotIdx === slotIdx;
                                        const isConflict = timetableOverlaps.has(slotIdx) || includedInCell > 1;
                                        const isUnmatched = slot.matchState === "unmatched" && !slot.include;
                                        return (
                                          <button
                                            key={`${slot.slotKey}-${slotIdx}`}
                                            type="button"
                                            onClick={() => setSelectedGridSlotIdx(slotIdx)}
                                            className={`w-full rounded-md border p-1.5 text-left transition-colors ${
                                              isFocused
                                                ? "ring-2 ring-primary border-primary bg-primary/10"
                                                : isConflict && slot.include
                                                  ? "border-rose-500/60 bg-rose-500/10"
                                                  : !slot.include
                                                    ? "border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200"
                                                    : isUnmatched
                                                      ? "border-amber-500/40 bg-amber-500/10"
                                                      : "border-emerald-500/35 bg-emerald-500/10"
                                            }`}
                                          >
                                            <div className="flex items-center justify-between gap-1 font-mono font-semibold text-[10px]">
                                              <span>{slot.courseCode}</span>
                                              <span className="uppercase text-[9px] opacity-80">
                                                {slot.classType}
                                              </span>
                                            </div>
                                            <div className="line-clamp-2 font-medium text-[10px] leading-tight">
                                              {slot.courseTitle}
                                            </div>
                                            {slot.facultyText && (
                                              <div className="truncate text-[9px] text-muted-foreground">
                                                {slot.facultyText}
                                              </div>
                                            )}
                                            {isConflict && slot.include && (
                                              <div className="mt-0.5 text-[9px] font-semibold text-rose-600 dark:text-rose-400">
                                                Conflict — click row below to resolve
                                              </div>
                                            )}
                                            {!slot.include && (
                                              <div className="mt-0.5 text-[9px] font-semibold text-amber-700 dark:text-amber-300">
                                                Confirm / Excluded
                                              </div>
                                            )}
                                          </button>
                                        );
                                      })}
                                    </td>
                                  );
                                })}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}

                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-muted/50 text-muted-foreground">
                      <tr>
                        <th className="p-2">Schedule</th>
                        <th className="p-2">Weekday &amp; Time</th>
                        <th className="p-2">Course Code &amp; Subject</th>
                        <th className="p-2">Faculty, Room &amp; Type</th>
                        <th className="p-2">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {timetableDraft.map((slot, idx) => {
                        const rowVal = timetableRowValidations[idx];
                        const statusInfo = !rowVal.valid
                          ? { label: "Conflict", variant: "destructive" as const }
                          : slot.matchState === "matched"
                            ? { label: "Enrolled Match", variant: "success" as const }
                            : { label: "Unregistered / Confirm", variant: "warning" as const };
                        return (
                          <tr
                            key={`${slot.slotKey}-${idx}`}
                            className={`border-t border-border ${
                              selectedGridSlotIdx === idx ? "bg-primary/5" : ""
                            }`}
                          >
                            <td className="p-2">
                              <input
                                type="checkbox"
                                checked={slot.include}
                                onChange={(e) =>
                                  setTimetableDraft((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, include: e.target.checked } : x))
                                  )
                                }
                              />
                            </td>
                            <td className="p-2 space-y-1">
                              <Select
                                aria-label={`Weekday slot ${idx + 1}`}
                                value={slot.weekday}
                                onChange={(e) =>
                                  setTimetableDraft((prev) =>
                                    prev.map((x, i) =>
                                      i === idx
                                        ? {
                                            ...x,
                                            weekday: e.target.value as EditableTimetableRow["weekday"],
                                            weekdayIndex: WEEKDAY_INDEX[e.target.value as EditableTimetableRow["weekday"]],
                                          }
                                        : x
                                    )
                                  )
                                }
                                className="h-7 w-28 text-xs"
                              >
                                {["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d) => (
                                  <option key={d} value={d}>{d}</option>
                                ))}
                              </Select>
                              <div className="flex items-center gap-1">
                                <Input
                                  type="time"
                                  aria-label={`Start time ${idx + 1}`}
                                  value={slot.startTime}
                                  onChange={(e) =>
                                    setTimetableDraft((prev) =>
                                      prev.map((x, i) => (i === idx ? { ...x, startTime: e.target.value } : x))
                                    )
                                  }
                                  className="h-7 w-24 text-[11px]"
                                />
                                <span>–</span>
                                <Input
                                  type="time"
                                  aria-label={`End time ${idx + 1}`}
                                  value={slot.endTime}
                                  onChange={(e) =>
                                    setTimetableDraft((prev) =>
                                      prev.map((x, i) => (i === idx ? { ...x, endTime: e.target.value } : x))
                                    )
                                  }
                                  className="h-7 w-24 text-[11px]"
                                />
                              </div>
                            </td>
                            <td className="p-2 space-y-1">
                              {slot.alternatives.length > 1 && (
                                <Select
                                  value={slot.courseCode}
                                  onChange={(e) => {
                                    const alt = slot.alternatives.find((a) => a.courseCode === e.target.value);
                                    setTimetableDraft((prev) =>
                                      prev.map((x, i) =>
                                        i === idx && alt
                                          ? {
                                              ...x,
                                              courseCode: alt.courseCode,
                                              courseTitle: alt.courseTitle,
                                              facultyText: alt.facultyNames.join(", "),
                                            }
                                          : x
                                      )
                                    );
                                  }}
                                  className="h-7 text-xs"
                                >
                                  {slot.alternatives.map((alt) => (
                                    <option key={alt.courseCode} value={alt.courseCode}>
                                      {alt.courseCode} — {alt.courseTitle} ({alt.matchStatus})
                                    </option>
                                  ))}
                                </Select>
                              )}
                              <div className="flex gap-1">
                                <Input
                                  aria-label={`Slot course code ${idx + 1}`}
                                  value={slot.courseCode}
                                  onChange={(e) =>
                                    setTimetableDraft((prev) =>
                                      prev.map((x, i) =>
                                        i === idx ? { ...x, courseCode: e.target.value.toUpperCase() } : x
                                      )
                                    )
                                  }
                                  className="h-7 w-28 font-mono text-xs"
                                />
                                <Input
                                  aria-label={`Slot course title ${idx + 1}`}
                                  value={slot.courseTitle}
                                  onChange={(e) =>
                                    setTimetableDraft((prev) =>
                                      prev.map((x, i) => (i === idx ? { ...x, courseTitle: e.target.value } : x))
                                    )
                                  }
                                  className="h-7 min-w-[140px] text-xs"
                                />
                              </div>
                            </td>
                            <td className="p-2 space-y-1">
                              <Input
                                aria-label={`Faculty for slot ${idx + 1}`}
                                placeholder="Faculty (optional)"
                                value={slot.facultyText}
                                onChange={(e) =>
                                  setTimetableDraft((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, facultyText: e.target.value } : x))
                                  )
                                }
                                className="h-7 text-xs"
                              />
                              <div className="flex gap-1">
                                <Input
                                  aria-label={`Room for slot ${idx + 1}`}
                                  placeholder="Classroom / Lab (optional)"
                                  value={slot.location}
                                  onChange={(e) =>
                                    setTimetableDraft((prev) =>
                                      prev.map((x, i) => (i === idx ? { ...x, location: e.target.value } : x))
                                    )
                                  }
                                  className="h-7 text-xs flex-1"
                                />
                                <Select
                                  aria-label={`Class type for slot ${idx + 1}`}
                                  value={slot.classType}
                                  onChange={(e) =>
                                    setTimetableDraft((prev) =>
                                      prev.map((x, i) =>
                                        i === idx
                                          ? {
                                              ...x,
                                              classType: e.target.value as EditableTimetableRow["classType"],
                                            }
                                          : x
                                      )
                                    )
                                  }
                                  className="h-7 w-24 text-xs"
                                >
                                  <option value="lecture">Lecture</option>
                                  <option value="lab">Lab</option>
                                  <option value="tutorial">Tutorial</option>
                                  <option value="elective">Elective</option>
                                </Select>
                              </div>
                            </td>
                            <td className="p-2 space-y-1">
                              <div className="flex items-center justify-between gap-1">
                                <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  aria-label={`Remove slot ${idx + 1}`}
                                  onClick={() =>
                                    setTimetableDraft((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="h-6 w-6 text-muted-foreground hover:text-rose-500"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                              {timetableOverlaps.has(idx) && slot.include && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    setTimetableDraft((prev) =>
                                      prev.map((x, i) => {
                                        if (i === idx) return x;
                                        if (
                                          x.include &&
                                          x.weekday === slot.weekday &&
                                          x.startTime < slot.endTime &&
                                          slot.startTime < x.endTime
                                        ) {
                                          return { ...x, include: false };
                                        }
                                        return x;
                                      })
                                    )
                                  }
                                  className="h-6 px-2 text-[10px]"
                                >
                                  Keep only this slot
                                </Button>
                              )}
                              {slot.warnings?.length > 0 && (
                                <div className="text-[10px] text-amber-700 dark:text-amber-300 max-w-[220px]">
                                  {slot.warnings[0]}
                                </div>
                              )}
                              {!rowVal.valid && rowVal.blockingError && (
                                <div className="text-[10px] text-rose-600 dark:text-rose-400">
                                  {rowVal.blockingError}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {preview.removedTimetableSlots.length > 0 && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 space-y-1.5">
                    <p className="font-semibold">
                      Previously imported slots absent from this screenshot (untouched unless checked for removal):
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {preview.removedTimetableSlots.map((rem) => (
                        <label key={rem.slotKey} className="flex items-center gap-1.5 text-[11px]">
                          <input
                            type="checkbox"
                            checked={confirmedRemovedSlots.includes(rem.slotKey)}
                            onChange={(e) =>
                              setConfirmedRemovedSlots((prev) =>
                                e.target.checked
                                  ? [...prev, rem.slotKey]
                                  : prev.filter((k) => k !== rem.slotKey)
                              )
                            }
                          />
                          <span>
                            Remove future {rem.weekday} {rem.startTime} ({rem.title})
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 3. Attendance Snapshot Preview (Strict Validation + Side-by-Side Comparison + Effective Date Confirm) */}
            {attendanceDraft.length > 0 && (
              <div className="space-y-2">
                <h3 className="font-semibold">3. My Attendance ({attendanceDraft.length})</h3>
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-muted/50 text-muted-foreground">
                      <tr>
                        <th className="p-2">Apply</th>
                        <th className="p-2">Course</th>
                        <th className="p-2">Previous vs Proposed</th>
                        <th className="p-2">Exact % vs Portal</th>
                        <th className="p-2">Effective Date (Confirm)</th>
                        <th className="p-2">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {attendanceDraft.map((a, idx) => {
                        const val = attendanceValidations[idx];
                        const statusInfo = !val.valid
                          ? { label: "Invalid attendance", variant: "destructive" as const }
                          : friendlyStatusLabel(a.diffStatus);
                        const prevPct =
                          a.previousAttended !== null &&
                          a.previousConducted !== null &&
                          a.previousConducted > 0
                            ? `${((a.previousAttended / a.previousConducted) * 100).toFixed(2)}%`
                            : null;
                        return (
                          <tr key={`${a.courseCode}-${idx}`} className="border-t border-border">
                            <td className="p-2">
                              <input
                                type="checkbox"
                                checked={a.include}
                                onChange={(e) =>
                                  setAttendanceDraft((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, include: e.target.checked } : x))
                                  )
                                }
                              />
                            </td>
                            <td className="p-2">
                              <div className="font-mono font-semibold">{a.courseCode}</div>
                              <div className="text-[11px] text-muted-foreground">{a.courseName}</div>
                            </td>
                            <td className="p-2 space-y-1">
                              {a.previousAttended !== null && a.previousConducted !== null && (
                                <div className="text-[11px] text-muted-foreground">
                                  Previous: {a.previousAttended}/{a.previousConducted} ({prevPct})
                                </div>
                              )}
                              <div className="flex items-center gap-1">
                                <Input
                                  aria-label={`Attended classes for ${a.courseCode}`}
                                  type="number"
                                  min="0"
                                  value={a.attended}
                                  onChange={(e) =>
                                    setAttendanceDraft((prev) =>
                                      prev.map((x, i) => (i === idx ? { ...x, attended: e.target.value } : x))
                                    )
                                  }
                                  className={`h-7 w-16 text-xs ${!val.valid ? "border-rose-500" : ""}`}
                                />
                                <span>/</span>
                                <Input
                                  aria-label={`Conducted classes for ${a.courseCode}`}
                                  type="number"
                                  min="0"
                                  value={a.conducted}
                                  onChange={(e) =>
                                    setAttendanceDraft((prev) =>
                                      prev.map((x, i) => (i === idx ? { ...x, conducted: e.target.value } : x))
                                    )
                                  }
                                  className={`h-7 w-16 text-xs ${!val.valid ? "border-rose-500" : ""}`}
                                />
                              </div>
                              {!val.valid && val.blockingError && (
                                <div className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                                  {val.blockingError}
                                </div>
                              )}
                            </td>
                            <td className="p-2 font-mono">
                              <strong className={!val.valid ? "text-rose-600 dark:text-rose-400" : ""}>
                                {val.displayValue}
                              </strong>
                              {val.valid && a.portalReportedPct !== null && (
                                <span className="text-muted-foreground"> (Portal: {a.portalReportedPct}%)</span>
                              )}
                            </td>
                            <td className="p-2 space-y-1">
                              <Input
                                aria-label={`Effective date for ${a.courseCode}`}
                                type="date"
                                value={a.effectiveDate}
                                onChange={(e) =>
                                  setAttendanceDraft((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, effectiveDate: e.target.value, effectiveDateConfirmed: true } : x
                                    )
                                  )
                                }
                                className={`h-7 w-34 text-xs ${a.include && !a.effectiveDateConfirmed ? "border-amber-500" : ""}`}
                              />
                              <label className="flex items-center gap-1 text-[10px] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={a.effectiveDateConfirmed}
                                  onChange={(e) =>
                                    setAttendanceDraft((prev) =>
                                      prev.map((x, i) =>
                                        i === idx ? { ...x, effectiveDateConfirmed: e.target.checked } : x
                                      )
                                    )
                                  }
                                />
                                <span>Confirm capture date</span>
                              </label>
                            </td>
                            <td className="p-2">
                              <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 4. ISA / ESA Results Preview (Strict Max Validation + Explicit Result Type Classification) */}
            {resultsDraft.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold">4. ISA &amp; ESA Results ({resultsDraft.length})</h3>
                  {!resultSourceConfirmed && (
                    <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px]">
                      <span>Classification uncertain — confirm status:</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-6 text-[10px]"
                        onClick={() => {
                          setResultsDraft((prev) => prev.map((r) => ({ ...r, resultSource: "final" })));
                          setResultSourceConfirmed(true);
                        }}
                      >
                        Mark Final Results
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-6 text-[10px]"
                        onClick={() => {
                          setResultsDraft((prev) =>
                            prev.map((r) => ({ ...r, resultSource: "provisional", status: r.status === "published" ? "provisional" : r.status }))
                          );
                          setResultSourceConfirmed(true);
                        }}
                      >
                        Mark Provisional
                      </Button>
                    </div>
                  )}
                </div>

                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-muted/50 text-muted-foreground">
                      <tr>
                        <th className="p-2">Save</th>
                        <th className="p-2">Course</th>
                        <th className="p-2">Assessment</th>
                        <th className="p-2">Marks / Maximum</th>
                        <th className="p-2">Source &amp; Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {resultsDraft.map((r, idx) => {
                        const val = resultValidations[idx];
                        const statusInfo = !val.valid
                          ? { label: "Conflict", variant: "destructive" as const }
                          : friendlyStatusLabel(r.diffStatus || r.status);
                        return (
                          <tr key={`${r.courseCode}-${r.assessmentLabel}-${idx}`} className="border-t border-border">
                            <td className="p-2">
                              <input
                                type="checkbox"
                                checked={r.include}
                                onChange={(e) =>
                                  setResultsDraft((prev) =>
                                    prev.map((x, i) =>
                                      i === idx
                                        ? {
                                            ...x,
                                            include: e.target.checked,
                                            confirmZeroScore: x.isLikelyPlaceholder && e.target.checked,
                                          }
                                        : x
                                    )
                                  )
                                }
                              />
                            </td>
                            <td className="p-2">
                              <Input
                                aria-label={`Result course code ${idx + 1}`}
                                value={r.courseCode}
                                onChange={(e) =>
                                  setResultsDraft((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, courseCode: e.target.value.toUpperCase() } : x
                                    )
                                  )
                                }
                                className="h-7 w-28 font-mono text-xs font-semibold"
                              />
                            </td>
                            <td className="p-2">
                              <Input
                                aria-label={`Assessment label ${idx + 1}`}
                                value={r.assessmentLabel}
                                onChange={(e) =>
                                  setResultsDraft((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, assessmentLabel: e.target.value } : x))
                                  )
                                }
                                className="h-7 w-28 text-xs"
                              />
                            </td>
                            <td className="p-2 space-y-1">
                              <div className="flex items-center gap-1">
                                <Input
                                  aria-label={`Marks obtained ${r.courseCode} ${r.assessmentLabel}`}
                                  value={r.obtainedMarks}
                                  placeholder={r.rawValue || "Unpublished"}
                                  onChange={(e) =>
                                    setResultsDraft((prev) =>
                                      prev.map((x, i) =>
                                        i === idx ? { ...x, obtainedMarks: e.target.value } : x
                                      )
                                    )
                                  }
                                  className={`h-7 w-20 text-xs font-mono ${!val.valid ? "border-rose-500" : ""}`}
                                />
                                <span>/</span>
                                <Input
                                  aria-label={`Max marks ${r.courseCode} ${r.assessmentLabel}`}
                                  type="number"
                                  min="1"
                                  value={r.maxMarks}
                                  placeholder="Max"
                                  onChange={(e) =>
                                    setResultsDraft((prev) =>
                                      prev.map((x, i) => (i === idx ? { ...x, maxMarks: e.target.value } : x))
                                    )
                                  }
                                  className="h-7 w-16 text-xs font-mono"
                                />
                              </div>
                              {!val.valid && val.blockingError && (
                                <div className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                                  {val.blockingError}
                                </div>
                              )}
                            </td>
                            <td className="p-2 space-x-1">
                              <Badge variant={r.resultSource === "final" ? "success" : "warning"}>
                                {r.resultSource}
                              </Badge>
                              <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 5. Exam Timetable Preview */}
            {examsDraft.length > 0 && (
              <div className="space-y-2">
                <h3 className="font-semibold">5. Exam Timetable ({examsDraft.length})</h3>
                <div className="space-y-2">
                  {examsDraft.map((ex, idx) => (
                    <div
                      key={`${ex.courseCode}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={ex.include}
                          onChange={(e) =>
                            setExamsDraft((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, include: e.target.checked } : x))
                            )
                          }
                        />
                        <div>
                          <div className="font-semibold">
                            {ex.courseCode} • {ex.examType}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {ex.startTime}–{ex.endTime} {ex.venue ? `• ${ex.venue}` : ""}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {ex.ambiguousDate && ex.dateFormatCandidates.length > 0 && (
                          <Select
                            aria-label={`Confirm ambiguous date for ${ex.courseCode}`}
                            value={ex.examDate}
                            onChange={(e) =>
                              setExamsDraft((prev) =>
                                prev.map((x, i) =>
                                  i === idx
                                    ? { ...x, examDate: e.target.value, ambiguousDate: false, include: true }
                                    : x
                                )
                              )
                            }
                            className="h-7 w-40 text-xs border-amber-500"
                          >
                            <option value="">Clarify {ex.rawDateText}...</option>
                            {ex.dateFormatCandidates.map((cand) => (
                              <option key={cand} value={cand}>
                                {cand}
                              </option>
                            ))}
                          </Select>
                        )}
                        <Input
                          type="date"
                          value={ex.examDate}
                          onChange={(e) =>
                            setExamsDraft((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, examDate: e.target.value } : x))
                            )
                          }
                          className="h-7 w-36 text-xs"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* User Authorization & Commit Button */}
            <div className="border-t border-border pt-4 space-y-3">
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={userAuthorized}
                  onChange={(e) => setUserAuthorized(e.target.checked)}
                />
                <span>
                  I confirm these are my own academic screenshots/documents and authorize saving structured records to LifeOS (screenshots stay on-device unless saved to VaultOS).
                </span>
              </label>

              <div className="space-y-2">
                {blockingErrorsList.length > 0 && (
                  <div
                    role="alert"
                    className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-[11px] text-rose-700 dark:text-rose-300 space-y-1"
                  >
                    <div className="font-semibold flex items-center gap-1.5">
                      <XCircle className="h-3.5 w-3.5 shrink-0" />
                      Fix {blockingErrorsList.length} validation error(s) before approval:
                    </div>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {blockingErrorsList.slice(0, 6).map((err, i) => (
                        <li key={i}>{err}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    disabled={committing || !userAuthorized || blockingErrorsList.length > 0}
                    onClick={() => void handleCommitImport()}
                  >
                    {committing ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                    {timetableDraft.some((t) => t.include)
                      ? "Approve & Import Timetable"
                      : "Approve & Save Import"}
                  </Button>
                  <Button type="button" variant="outline" onClick={() => setPreview(null)}>
                    Cancel Review
                  </Button>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Import History & Safe Undo */}
      {history.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <History className="h-4 w-4 text-primary" />
              Import History &amp; Safe Undo
            </CardTitle>
            <CardDescription>
              Reverts only newly created import records without overwriting your subsequent manual edits.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {history.map((h) => (
              <div
                key={h.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3"
              >
                <div>
                  <div className="font-medium">
                    {h.doc_types.join(", ") || "Batch Import"} •{" "}
                    <span className="text-muted-foreground">
                      {new Date(h.created_at).toLocaleString("en-IN")}
                    </span>
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Courses: {String((h.summary as Record<string, number>).coursesAdded ?? 0)} added /{" "}
                    {String((h.summary as Record<string, number>).coursesUpdated ?? 0)} updated • Attendance:{" "}
                    {String((h.summary as Record<string, number>).attendanceUpdated ?? 0)} • Results:{" "}
                    {String((h.summary as Record<string, number>).resultsImported ?? 0)} • Timetable:{" "}
                    {String((h.summary as Record<string, number>).timetableEventsCreated ?? 0)}
                  </div>
                </div>
                {h.undone_at ? (
                  <Badge variant="outline">Undone</Badge>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void handleUndoImport(h.id)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Safe Undo
                  </Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
