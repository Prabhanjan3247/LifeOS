"use client";

import * as React from "react";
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
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { runOnDeviceAcademicOcr } from "@/lib/academic-import/ocr-client";
import type {
  AcademicImportDocType,
  AcademicImportInputDocument,
  AcademicImportPreviewResponse,
} from "@/lib/academic-import/types";
import type { AcademicImportHistoryItem, Semester } from "@/types/lifeos";

interface QueuedFileItem extends AcademicImportInputDocument {
  previewObjectUrl?: string;
  extracting: boolean;
  selected: boolean;
  detectedType: AcademicImportDocType;
  detectedSubtitle: string;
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
  facultyNames: string[];
  location: string;
  matchState: string;
  alternatives: Array<{ courseCode: string; courseTitle: string; facultyNames: string[]; matchStatus: string }>;
  include: boolean;
}

interface EditableAttendanceRow {
  courseCode: string;
  courseName: string;
  attended: string;
  conducted: string;
  portalReportedPct: number | null;
  effectiveDate: string;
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
  maxMarks: number | null;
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

export function SmartImportWizard({
  semesters,
  selectedSemesterId,
  onImportCommitted,
}: {
  semesters: Semester[];
  selectedSemesterId: string;
  onImportCommitted: () => void;
}) {
  const [targetSemId, setTargetSemId] = React.useState(selectedSemesterId || semesters[0]?.id || "");
  const [stripPortalBanner, setStripPortalBanner] = React.useState(true);
  const [queuedFiles, setQueuedFiles] = React.useState<QueuedFileItem[]>([]);
  const [manualText, setManualText] = React.useState("");
  const [manualType, setManualType] = React.useState<AcademicImportDocType>("my_courses");
  const [isDragging, setIsDragging] = React.useState(false);

  const [previewing, setPreviewing] = React.useState(false);
  const [preview, setPreview] = React.useState<AcademicImportPreviewResponse | null>(null);
  const [coursesDraft, setCoursesDraft] = React.useState<EditableCourseRow[]>([]);
  const [timetableDraft, setTimetableDraft] = React.useState<EditableTimetableRow[]>([]);
  const [attendanceDraft, setAttendanceDraft] = React.useState<EditableAttendanceRow[]>([]);
  const [resultsDraft, setResultsDraft] = React.useState<EditableResultRow[]>([]);
  const [examsDraft, setExamsDraft] = React.useState<EditableExamRow[]>([]);
  const [confirmedRemovedSlots, setConfirmedRemovedSlots] = React.useState<string[]>([]);

  // Bounded semester dates required before creating recurring weekly class events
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
  const [previewThumbOpen, setPreviewThumbOpen] = React.useState<string | null>(null);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const cameraInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (selectedSemesterId) setTargetSemId(selectedSemesterId);
  }, [selectedSemesterId]);

  const loadHistory = React.useCallback(async () => {
    try {
      const res = await fetch("/api/academics/import");
      const json = await res.json();
      if (json.ok) setHistory(json.data.history || []);
    } catch {
      // ignore
    }
  }, []);

  React.useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  // Global clipboard paste support when Smart Import tab is open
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
    }));
    setQueuedFiles((prev) => [...prev, ...placeholders]);

    for (let idx = 0; idx < files.length; idx += 1) {
      const file = files[idx];
      const itemId = placeholders[idx].fileId;
      try {
        const ocr = await runOnDeviceAcademicOcr(file, { stripPortalBanner });
        setQueuedFiles((prev) =>
          prev.map((q) =>
            q.fileId === itemId
              ? {
                  ...q,
                  extractedText: ocr.extractedText,
                  words: ocr.words,
                  overallConfidence: ocr.overallConfidence,
                  previewObjectUrl: ocr.previewObjectUrl,
                  extracting: false,
                  detectedSubtitle: `${ocr.overallConfidence}% OCR clarity • Ready for review`,
                }
              : q
          )
        );
      } catch {
        setQueuedFiles((prev) =>
          prev.map((q) =>
            q.fileId === itemId
              ? {
                  ...q,
                  extracting: false,
                  detectedSubtitle: "OCR failed — edit text or enter manually",
                }
              : q
          )
        );
      }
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
            overallConfidence: d.overallConfidence,
            forcedDocType: d.forcedDocType,
          })),
        }),
      });
      const json = await res.json();
      if (!json.ok) {
        toast.error(json.error?.message || "Failed to parse screenshots.");
        return;
      }

      const prevData = json.data.preview as AcademicImportPreviewResponse;
      setPreview(prevData);

      // Annotate queued file list with classified document types & summaries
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
          return {
            ...q,
            detectedType: docType,
            detectedSubtitle: countHint,
          };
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
            facultyNames: primary?.facultyNames || [],
            location: primary?.location || "",
            matchState:
              primary?.matchStatus === "enrolled_match"
                ? "matched"
                : slot.diffStatus || "unmatched",
            alternatives: slot.candidates.map((c) => ({
              courseCode: c.courseCode,
              courseTitle: c.courseTitle,
              facultyNames: c.facultyNames,
              matchStatus: c.matchStatus,
            })),
            // NEVER auto-schedule unmatched courses unless user explicitly resolves & includes them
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
          effectiveDate: a.effectiveDate,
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
          maxMarks: r.maxMarks,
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
      toast.success("Extraction preview ready — verify before saving.");
    } finally {
      setPreviewing(false);
    }
  }

  async function handleCommitImport() {
    if (!userAuthorized) {
      toast.error("Please confirm authorization to import these personal records.");
      return;
    }

    // Validate required credits on included courses (never guess missing credits!)
    for (const c of coursesDraft.filter((x) => x.include)) {
      const cr = Number(c.credits);
      if (!Number.isFinite(cr) || cr <= 0 || cr > 20) {
        toast.error(`Enter valid credits for ${c.courseCode} (${c.courseTitle}) before saving.`);
        return;
      }
    }

    // Validate ambiguous exam dates on included exams
    for (const ex of examsDraft.filter((e) => e.include)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(ex.examDate)) {
        toast.error(`Confirm an exact YYYY-MM-DD exam date for ${ex.courseCode}.`);
        return;
      }
    }

    setCommitting(true);
    try {
      const res = await fetch("/api/academics/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "commit",
          userAuthorizedImport: userAuthorized,
          targetSemesterId: targetSemId || undefined,
          createSemesterNumber: preview?.semesterNumber ?? undefined,
          createSemesterName: preview?.semesterLabel || undefined,
          semesterStart,
          semesterEnd,
          confirmedRemovedSlotKeys: confirmedRemovedSlots,
          docTypes: preview?.documents.map((d) => d.classification.docType) ?? [],
          courses: coursesDraft
            .filter((c) => c.include)
            .map((c) => ({
              courseCode: c.courseCode,
              courseTitle: c.courseTitle,
              courseType: c.courseType,
              enrollmentStatus: c.enrollmentStatus,
              credits: Number(c.credits),
              gradingScheme: c.gradingScheme,
              hasLab: c.hasLab || c.gradingScheme === "five_credit_lab",
              include: true,
            })),
          timetableSlots: timetableDraft
            .filter((t) => t.include && t.courseCode.trim())
            .map((t) => ({
              slotKey: t.slotKey,
              weekday: t.weekday,
              weekdayIndex: t.weekdayIndex,
              startTime: t.startTime,
              endTime: t.endTime,
              courseCode: t.courseCode,
              courseTitle: t.courseTitle || t.courseCode,
              facultyNames: t.facultyNames,
              location: t.location,
              include: true,
            })),
          attendance: attendanceDraft
            .filter((a) => a.include)
            .map((a) => ({
              courseCode: a.courseCode,
              courseName: a.courseName,
              attended: Math.max(0, Number(a.attended) || 0),
              conducted: Math.max(0, Number(a.conducted) || 0),
              portalReportedPct: a.portalReportedPct,
              effectiveDate: a.effectiveDate,
              include: true,
            })),
          results: resultsDraft
            .filter((r) => r.include && r.obtainedMarks.trim() !== "")
            .map((r) => ({
              courseCode: r.courseCode,
              courseName: r.courseName,
              assessmentLabel: r.assessmentLabel,
              kind: r.kind,
              obtainedMarks: Number(r.obtainedMarks),
              maxMarks: r.maxMarks,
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
              courseCode: ex.courseCode,
              courseName: ex.courseName,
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

      setCommitSummary(json.data.summary);
      setPreview(null);
      setQueuedFiles([]);
      toast.success("Academic records imported & synced across LifeOS!");
      void loadHistory();
      onImportCommitted();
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
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" />
              Academic Smart Import
            </CardTitle>
            <CardDescription>
              Import your university records from voluntarily uploaded PESU Academy screenshots — no portal login, scraping, or credentials ever requested.
            </CardDescription>
          </div>
          <Badge variant="success" className="gap-1">
            <ShieldCheck className="h-3.5 w-3.5" /> Privacy first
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
              PNG, JPG, JPEG, WebP, PDF, CSV, ICS • Supports multiple screenshots, drag &amp; drop, and Ctrl+V paste
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" /> Select Files
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => cameraInputRef.current?.click()}
              >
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

          {/* Detected Documents List */}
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
                            {meta.label} <span className="font-normal text-muted-foreground">({q.fileName})</span>
                          </div>
                          <div className="text-[11px] text-muted-foreground">{q.detectedSubtitle}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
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
                          {q.extracting ? "OCR..." : q.selected ? "Selected" : "Skipped"}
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
                disabled={previewing || queuedFiles.every((q) => !q.selected || q.extracting)}
                onClick={() => void runBatchPreview()}
              >
                {previewing ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                {queuedFiles.filter((q) => q.selected).length} document(s) selected for review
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
          <CardContent className="pt-4 text-xs space-y-1">
            <div className="font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
              <Check className="h-4 w-4" /> Batch Import Committed Across LifeOS
            </div>
            <p className="text-muted-foreground">
              Added <strong>{String(commitSummary.coursesAdded ?? 0)}</strong> course(s) • Updated{" "}
              <strong>{String(commitSummary.coursesUpdated ?? 0)}</strong> course(s) • Attendance baselines:{" "}
              <strong>{String(commitSummary.attendanceUpdated ?? 0)}</strong> • Results:{" "}
              <strong>{String(commitSummary.resultsImported ?? 0)}</strong> • Timetable events:{" "}
              <strong>{String(commitSummary.timetableEventsCreated ?? 0)}</strong> • Exams:{" "}
              <strong>{String(commitSummary.examsCreated ?? 0)}</strong>
            </p>
          </CardContent>
        </Card>
      )}

      {/* Guided Preview, Validation & Editable Diff Review */}
      {preview && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Import Review &amp; Verification ({preview.semesterLabel})
            </CardTitle>
            <CardDescription>
              Courses resolve first, non-enrolled timetable electives are filtered, and NA/TAL/placeholder Final ISA values are never converted to 0 marks. Data source: user-provided screenshots.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-5 text-xs">
            {preview.warnings.length > 0 && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 space-y-1 text-amber-800 dark:text-amber-200">
                <div className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5" /> Items Requiring Verification ({preview.warnings.length})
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
                        <th className="p-2">Diff</th>
                      </tr>
                    </thead>
                    <tbody>
                      {coursesDraft.map((c, idx) => (
                        <tr key={c.courseCode} className="border-t border-border">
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
                          <td className="p-2 font-mono font-semibold">{c.courseCode}</td>
                          <td className="p-2">
                            <Input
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
                              type="number"
                              step="0.5"
                              min="1"
                              max="12"
                              placeholder="Enter (e.g. 4)"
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
                            <Badge variant={c.diffStatus === "new" ? "success" : "secondary"}>
                              {c.diffStatus}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 2. Timetable Preview & Elective Conflict Resolver */}
            {timetableDraft.length > 0 && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold">
                    2. Class Timetable Slots ({timetableDraft.length})
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-1 text-[11px]">
                      Semester Start
                      <Input
                        type="date"
                        value={semesterStart}
                        onChange={(e) => setSemesterStart(e.target.value)}
                        className="h-7 w-34 text-xs"
                      />
                    </label>
                    <label className="flex items-center gap-1 text-[11px]">
                      Semester End
                      <Input
                        type="date"
                        value={semesterEnd}
                        onChange={(e) => setSemesterEnd(e.target.value)}
                        className="h-7 w-34 text-xs"
                      />
                    </label>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-muted/50 text-muted-foreground">
                      <tr>
                        <th className="p-2">Schedule</th>
                        <th className="p-2">Day &amp; Time</th>
                        <th className="p-2">Assigned Subject (Elective Filter)</th>
                        <th className="p-2">Faculty &amp; Room</th>
                        <th className="p-2">Match</th>
                      </tr>
                    </thead>
                    <tbody>
                      {timetableDraft.map((slot, idx) => (
                        <tr key={slot.slotKey} className="border-t border-border">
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
                          <td className="p-2 whitespace-nowrap">
                            <div className="font-medium">{slot.weekday}</div>
                            <div className="font-mono text-[11px] text-muted-foreground">
                              {slot.startTime}–{slot.endTime}
                            </div>
                          </td>
                          <td className="p-2">
                            {slot.alternatives.length > 1 ? (
                              <Select
                                value={slot.courseCode}
                                onChange={(e) => {
                                  const alt = slot.alternatives.find(
                                    (a) => a.courseCode === e.target.value
                                  );
                                  setTimetableDraft((prev) =>
                                    prev.map((x, i) =>
                                      i === idx && alt
                                        ? {
                                            ...x,
                                            courseCode: alt.courseCode,
                                            courseTitle: alt.courseTitle,
                                            facultyNames: alt.facultyNames,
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
                            ) : (
                              <div>
                                <span className="font-mono font-semibold">{slot.courseCode}</span>{" "}
                                <span>{slot.courseTitle}</span>
                              </div>
                            )}
                          </td>
                          <td className="p-2 text-[11px] text-muted-foreground">
                            {slot.facultyNames.join(", ") || "Faculty TBA"}
                            {slot.location ? ` • ${slot.location}` : ""}
                          </td>
                          <td className="p-2">
                            <Badge
                              variant={
                                slot.matchState === "matched"
                                  ? "success"
                                  : "warning"
                              }
                            >
                              {slot.matchState === "matched" ? "Enrolled" : "Unmatched (Skipped)"}
                            </Badge>
                          </td>
                        </tr>
                      ))}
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

            {/* 3. Attendance Snapshot Preview */}
            {attendanceDraft.length > 0 && (
              <div className="space-y-2">
                <h3 className="font-semibold">3. My Attendance ({attendanceDraft.length})</h3>
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-muted/50 text-muted-foreground">
                      <tr>
                        <th className="p-2">Apply</th>
                        <th className="p-2">Course</th>
                        <th className="p-2">Attended / Conducted</th>
                        <th className="p-2">Exact % vs Portal</th>
                        <th className="p-2">Effective Date</th>
                        <th className="p-2">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {attendanceDraft.map((a, idx) => {
                        const attNum = Number(a.attended) || 0;
                        const condNum = Number(a.conducted) || 0;
                        const exact = condNum > 0 ? ((attNum / condNum) * 100).toFixed(2) + "%" : "N/A";
                        return (
                          <tr key={a.courseCode} className="border-t border-border">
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
                              <span className="font-mono font-semibold">{a.courseCode}</span>{" "}
                              <span className="text-muted-foreground">{a.courseName}</span>
                            </td>
                            <td className="p-2 flex items-center gap-1">
                              <Input
                                type="number"
                                min="0"
                                value={a.attended}
                                onChange={(e) =>
                                  setAttendanceDraft((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, attended: e.target.value } : x))
                                  )
                                }
                                className="h-7 w-16 text-xs"
                              />
                              <span>/</span>
                              <Input
                                type="number"
                                min="0"
                                value={a.conducted}
                                onChange={(e) =>
                                  setAttendanceDraft((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, conducted: e.target.value } : x))
                                  )
                                }
                                className="h-7 w-16 text-xs"
                              />
                            </td>
                            <td className="p-2 font-mono">
                              <strong>{exact}</strong>
                              {a.portalReportedPct !== null && (
                                <span className="text-muted-foreground"> (Portal: {a.portalReportedPct}%)</span>
                              )}
                            </td>
                            <td className="p-2">
                              <Input
                                type="date"
                                value={a.effectiveDate}
                                onChange={(e) =>
                                  setAttendanceDraft((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, effectiveDate: e.target.value } : x))
                                  )
                                }
                                className="h-7 w-34 text-xs"
                              />
                            </td>
                            <td className="p-2">
                              <Badge variant={a.diffStatus === "older_or_reduced" ? "warning" : "secondary"}>
                                {a.diffStatus || "new"}
                              </Badge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 4. ISA / ESA Results Preview */}
            {resultsDraft.length > 0 && (
              <div className="space-y-2">
                <h3 className="font-semibold">4. ISA &amp; ESA Results ({resultsDraft.length})</h3>
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-muted/50 text-muted-foreground">
                      <tr>
                        <th className="p-2">Save</th>
                        <th className="p-2">Course</th>
                        <th className="p-2">Assessment</th>
                        <th className="p-2">Marks (Editable)</th>
                        <th className="p-2">Source &amp; Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {resultsDraft.map((r, idx) => (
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
                          <td className="p-2 font-mono font-semibold">{r.courseCode}</td>
                          <td className="p-2">{r.assessmentLabel}</td>
                          <td className="p-2 flex items-center gap-1">
                            <Input
                              value={r.obtainedMarks}
                              placeholder={r.rawValue || "Unpublished"}
                              onChange={(e) =>
                                setResultsDraft((prev) =>
                                  prev.map((x, i) =>
                                    i === idx ? { ...x, obtainedMarks: e.target.value } : x
                                  )
                                )
                              }
                              className="h-7 w-24 text-xs font-mono"
                            />
                            {r.maxMarks && <span className="text-muted-foreground">/ {r.maxMarks}</span>}
                          </td>
                          <td className="p-2 space-x-1">
                            <Badge variant={r.resultSource === "final" ? "success" : "warning"}>
                              {r.resultSource}
                            </Badge>
                            <Badge variant={r.status === "published" ? "outline" : "secondary"}>
                              {r.status}
                            </Badge>
                          </td>
                        </tr>
                      ))}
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
                  I confirm these are my own academic screenshots/documents and authorize saving structured records to LifeOS (screenshots themselves are not stored unless I upload them to VaultOS).
                </span>
              </label>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={committing || !userAuthorized}
                  onClick={() => void handleCommitImport()}
                >
                  {committing ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  Approve &amp; Save Import
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setPreview(null)}
                >
                  Cancel Review
                </Button>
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
