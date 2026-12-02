"use client";

import * as React from "react";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  Calculator,
  Calendar,
  CheckCircle2,
  Flame,
  GraduationCap,
  History,
  Pencil,
  Plus,
  Settings2,
  Sparkles,
  Trash2,
} from "lucide-react";
import { ExamModePanel } from "@/components/academics/exam-mode-panel";
import { SmartImportWizard } from "@/components/academics/smart-import-wizard";
import { TimetableInsightsPanel } from "@/components/academics/timetable-insights";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  computeRequiredEsaMarks,
  computeRequiredSgpaForTargetCgpa,
  computeSemesterSgpa,
  getCourseAccentColor,
  simulateFutureAttendance,
} from "@/lib/domain/academic";
import { formatRelativeDate } from "@/lib/utils";
import type {
  Assessment,
  AttendanceRecord,
  CalendarEvent,
  Course,
  GradeBoundary,
  GradingScheme,
  Semester,
} from "@/types/lifeos";

interface AcademicsData {
  gradingScheme: GradingScheme;
  semesters: Semester[];
  courses: Course[];
  assessments: Assessment[];
  attendanceRecords: AttendanceRecord[];
  semesterSgpas: Array<{
    semesterId: string;
    name: string;
    isHistorical: boolean;
    sgpa: number;
    actualSgpa: number | null;
    totalCredits: number;
  }>;
  actualCgpa: number | null;
  projectedCgpa: number;
  attendanceByCourse: Array<{
    courseId: string;
    present: number;
    absent: number;
    conducted: number;
    percentage: number | null;
    displayPercentage: string;
    minRequiredPct: number;
    isShortage: boolean;
    classesNeededToRecover: number;
    safeToSkipClasses: number;
    hasPortalBaseline?: boolean;
  }>;
}

function AcademicsContent() {
  const searchParams = useSearchParams();
  const highlightedCourseId = searchParams.get("courseId");
  const initialTabParam = searchParams.get("tab");

  const [data, setData] = React.useState<AcademicsData | null>(null);
  const [calendarEvents, setCalendarEvents] = React.useState<CalendarEvent[]>([]);
  const [userTimezone, setUserTimezone] = React.useState("Asia/Kolkata");
  const [selectedSemesterId, setSelectedSemesterId] = React.useState<string>("");
  const [whatIfMarks, setWhatIfMarks] = React.useState<Record<string, number>>({});
  const [targetCgpaGoal, setTargetCgpaGoal] = React.useState("9.0");
  const [targetRemainingCredits, setTargetRemainingCredits] = React.useState("20");
  const [tab, setTab] = React.useState<
    "courses" | "smart_import" | "exam_mode" | "attendance" | "timetable" | "copilot" | "scheme"
  >(
    initialTabParam &&
      ["courses", "smart_import", "exam_mode", "attendance", "timetable", "copilot", "scheme"].includes(
        initialTabParam
      )
      ? (initialTabParam as
          | "courses"
          | "smart_import"
          | "exam_mode"
          | "attendance"
          | "timetable"
          | "copilot"
          | "scheme")
      : "courses"
  );
  const [selectedCourseDetailId, setSelectedCourseDetailId] = React.useState<string>("");
  const [showAllCourses, setShowAllCourses] = React.useState(false);
  const [attSimInputs, setAttSimInputs] = React.useState<
    Record<string, { remaining: string; plannedAbsences: string }>
  >({});
  const [copilotCourseId, setCopilotCourseId] = React.useState("");
  const [copilotData, setCopilotData] = React.useState<{
    course: string;
    currentGradeEstimate: string;
    attendanceNote: string;
    groundedSources: Array<{ id: string; title: string }>;
    flashcards: Array<{ front: string; back: string; sourceTitle: string }>;
    practiceQuestions: Array<{ id: string; question: string; status: string }>;
  } | null>(null);
  const [copilotBusy, setCopilotBusy] = React.useState(false);

  // Modals
  const [courseModal, setCourseModal] = React.useState(false);
  const [editingCourse, setEditingCourse] = React.useState<Course | null>(null);
  const [semModal, setSemModal] = React.useState(false);
  const [editingSem, setEditingSem] = React.useState<Semester | null>(null);
  const [assessmentModalCourseId, setAssessmentModalCourseId] = React.useState<string | null>(null);
  const [editingAssessment, setEditingAssessment] = React.useState<Assessment | null>(null);
  const [bulkAttCourseId, setBulkAttCourseId] = React.useState<string | null>(null);

  // Course form
  const [code, setCode] = React.useState("");
  const [title, setTitle] = React.useState("");
  const [credits, setCredits] = React.useState("4");
  const [hasLab, setHasLab] = React.useState(false);
  const [instructor, setInstructor] = React.useState("");
  const [minAttPct, setMinAttPct] = React.useState("75");
  const [applyPes, setApplyPes] = React.useState(true);

  // Add/Edit Semester form
  const [semName, setSemName] = React.useState("");
  const [semTerm, setSemTerm] = React.useState("3");
  const [semRecordedSgpa, setSemRecordedSgpa] = React.useState("");
  const [semRecordedCredits, setSemRecordedCredits] = React.useState("20");

  // Add/Edit Assessment form
  const [assTitle, setAssTitle] = React.useState("");
  const [assKind, setAssKind] = React.useState<Assessment["kind"]>("quiz");
  const [assMax, setAssMax] = React.useState("20");
  const [assWeight, setAssWeight] = React.useState("10");
  const [assDue, setAssDue] = React.useState("");

  // Bulk Attendance form
  const [bulkPresent, setBulkPresent] = React.useState("5");
  const [bulkAbsent, setBulkAbsent] = React.useState("0");
  const [bulkDate, setBulkDate] = React.useState(new Date().toISOString().slice(0, 10));

  // Grade Boundaries edit
  const [boundariesEdit, setBoundariesEdit] = React.useState<GradeBoundary[]>([]);

  const loadAcademics = React.useCallback(async () => {
    const [res, timeRes] = await Promise.all([
      fetch("/api/academics", { cache: "no-store" }),
      fetch("/api/time", { cache: "no-store" }),
    ]);
    const json = await res.json();
    if (json.ok) {
      const d = json.data as AcademicsData;
      setData(d);
      setBoundariesEdit(d.gradingScheme.grade_boundaries);
      setSelectedSemesterId((prev) => {
        if (prev) return prev;
        const current = d.semesters.find((s) => s.is_current) ?? d.semesters[0];
        return current?.id ?? "";
      });
    }
    const timeJson = await timeRes.json().catch(() => null);
    if (timeJson?.ok) {
      setCalendarEvents(timeJson.data.calendarEvents || []);
      setUserTimezone(timeJson.data.timezone || "Asia/Kolkata");
    }
  }, []);

  React.useEffect(() => {
    void loadAcademics();
    const onUpdated = () => void loadAcademics();
    window.addEventListener("lifeos:data-updated", onUpdated);
    return () => window.removeEventListener("lifeos:data-updated", onUpdated);
  }, [loadAcademics]);

  async function handleLogAttendance(courseId: string, status: "present" | "absent") {
    const res = await fetch("/api/academics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "attendance",
        course_id: courseId,
        session_date: new Date().toISOString().slice(0, 10),
        status,
      }),
    });
    if (res.ok) {
      toast.success(`Marked ${status}`);
      void loadAcademics();
    }
  }

  async function handleBulkAttendance(e: React.FormEvent) {
    e.preventDefault();
    if (!bulkAttCourseId) return;
    const res = await fetch("/api/academics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "bulk_attendance",
        course_id: bulkAttCourseId,
        session_date: bulkDate,
        present_count: Number(bulkPresent),
        absent_count: Number(bulkAbsent),
      }),
    });
    if (res.ok) {
      toast.success("Bulk attendance added");
      setBulkAttCourseId(null);
      void loadAcademics();
    }
  }

  async function handleDeleteAttendance(id: string) {
    const res = await fetch("/api/academics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "update_attendance", id, delete: true }),
    });
    if (res.ok) {
      toast.success("Attendance entry removed");
      void loadAcademics();
    }
  }

  async function handleUpdateAttendanceStatus(id: string, status: AttendanceRecord["status"]) {
    const res = await fetch("/api/academics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "update_attendance", id, status }),
    });
    if (res.ok) {
      toast.success(`Updated attendance to ${status}`);
      void loadAcademics();
    }
  }

  async function handleToggleUnit(courseId: string, unit: number) {
    const res = await fetch("/api/academics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "toggle_unit", course_id: courseId, unit }),
    });
    if (res.ok) void loadAcademics();
  }

  async function handleSaveAssessmentMarks(id: string, marks: number | null) {
    const res = await fetch("/api/academics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "update_assessment", id, obtained_marks: marks }),
    });
    const json = await res.json();
    if (!json.ok) {
      toast.error(json.error?.message || "Invalid marks");
      return;
    }
    toast.success("Actual assessment score saved");
    setWhatIfMarks((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    void loadAcademics();
  }

  function openCreateCourseModal() {
    setEditingCourse(null);
    setCode("");
    setTitle("");
    setCredits("4");
    setHasLab(false);
    setInstructor("");
    setMinAttPct("75");
    setApplyPes(true);
    setCourseModal(true);
  }

  function openEditCourseModal(c: Course) {
    setEditingCourse(c);
    setCode(c.code);
    setTitle(c.title);
    setCredits(String(c.credits));
    setHasLab(Boolean(c.has_lab));
    setInstructor(c.instructor || "");
    setMinAttPct(String(c.min_attendance_pct ?? 75));
    setCourseModal(true);
  }

  async function handleSaveCourse(e: React.FormEvent) {
    e.preventDefault();
    const semId = selectedSemesterId || data?.semesters[0]?.id;
    if (!editingCourse && !semId) return;
    const res = await fetch("/api/academics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        editingCourse
          ? {
              kind: "update_course",
              id: editingCourse.id,
              code,
              title,
              credits: Number(credits),
              has_lab: hasLab,
              instructor,
              min_attendance_pct: Number(minAttPct),
            }
          : {
              kind: "course",
              semester_id: semId,
              code,
              title,
              credits: Number(credits),
              has_lab: hasLab,
              instructor,
              min_attendance_pct: Number(minAttPct),
              apply_pes_template: applyPes,
            }
      ),
    });
    if (res.ok) {
      toast.success(editingCourse ? "Course updated" : "Course added");
      setCourseModal(false);
      setEditingCourse(null);
      setCode("");
      setTitle("");
      void loadAcademics();
    }
  }

  function openCreateSemModal() {
    setEditingSem(null);
    setSemName("");
    setSemTerm("3");
    setSemRecordedSgpa("");
    setSemRecordedCredits("20");
    setSemModal(true);
  }

  function openEditSemModal(sem: Semester) {
    setEditingSem(sem);
    setSemName(sem.name);
    setSemTerm(String(sem.term_number));
    setSemRecordedSgpa(sem.recorded_sgpa !== null && sem.recorded_sgpa !== undefined ? String(sem.recorded_sgpa) : "");
    setSemRecordedCredits(sem.recorded_credits !== null && sem.recorded_credits !== undefined ? String(sem.recorded_credits) : "20");
    setSemModal(true);
  }

  async function handleSaveSemester(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/academics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        editingSem
          ? {
              kind: "update_semester",
              id: editingSem.id,
              name: semName,
              term_number: Number(semTerm),
              recorded_sgpa: semRecordedSgpa ? Number(semRecordedSgpa) : null,
              recorded_credits: semRecordedSgpa ? Number(semRecordedCredits) : null,
            }
          : {
              kind: "semester",
              name: semName,
              term_number: Number(semTerm),
              is_current: !semRecordedSgpa,
              recorded_sgpa: semRecordedSgpa ? Number(semRecordedSgpa) : null,
              recorded_credits: semRecordedSgpa ? Number(semRecordedCredits) : null,
            }
      ),
    });
    if (res.ok) {
      toast.success(editingSem ? "Semester updated" : "Semester added");
      setSemModal(false);
      setEditingSem(null);
      setSemName("");
      setSemRecordedSgpa("");
      void loadAcademics();
    }
  }

  function openEditAssessmentModal(a: Assessment) {
    setEditingAssessment(a);
    setAssessmentModalCourseId(a.course_id);
    setAssTitle(a.title);
    setAssKind(a.kind);
    setAssMax(String(a.max_marks));
    setAssWeight(String(a.weight_pct));
    setAssDue(a.due_at ? a.due_at.slice(0, 10) : "");
  }

  async function handleSaveAssessmentModal(e: React.FormEvent) {
    e.preventDefault();
    if (!assessmentModalCourseId) return;
    const res = await fetch("/api/academics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        editingAssessment
          ? {
              kind: "update_assessment",
              id: editingAssessment.id,
              title: assTitle,
              max_marks: Number(assMax),
              weight_pct: Number(assWeight),
              due_at: assDue ? new Date(`${assDue}T09:00:00+05:30`).toISOString() : null,
            }
          : {
              kind: "assessment",
              course_id: assessmentModalCourseId,
              title: assTitle,
              assessment_kind: assKind,
              max_marks: Number(assMax),
              weight_pct: Number(assWeight),
              due_at: assDue ? new Date(`${assDue}T09:00:00+05:30`).toISOString() : null,
            }
      ),
    });
    if (res.ok) {
      toast.success(editingAssessment ? "Assessment updated" : "Assessment added");
      setAssessmentModalCourseId(null);
      setEditingAssessment(null);
      setAssTitle("");
      void loadAcademics();
    }
  }

  async function handleSaveBoundaries() {
    const res = await fetch("/api/academics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "update_boundaries", grade_boundaries: boundariesEdit }),
    });
    if (res.ok) {
      toast.success("Grade boundaries updated");
      void loadAcademics();
    }
  }

  if (!data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  const activeSemester =
    data.semesters.find((s) => s.id === selectedSemesterId) ?? data.semesters[0];
  const semCourses = data.courses.filter((c) => c.semester_id === activeSemester?.id);
  const actualSemSgpa = computeSemesterSgpa(semCourses, data.assessments, data.gradingScheme);
  const whatIfSemSgpa = computeSemesterSgpa(
    semCourses,
    data.assessments,
    data.gradingScheme,
    whatIfMarks
  );

  const upcomingExams = data.assessments
    .filter((a) => a.due_at && (a.kind === "isa" || a.kind === "esa" || a.status === "upcoming"))
    .sort((a, b) => (a.due_at || "").localeCompare(b.due_at || ""));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">AcademicOS</h1>
          <p className="text-xs text-muted-foreground">
            {data.gradingScheme.name} • Standard (40/40/10/100) &amp; 5-Credit Lab ((ESA+Lab)/120×50) grading
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            aria-label="Select semester"
            value={selectedSemesterId}
            onChange={(e) => setSelectedSemesterId(e.target.value)}
            className="w-48"
          >
            {data.semesters.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <Button size="sm" variant="outline" onClick={openCreateSemModal}>
            <Plus className="h-3.5 w-3.5" /> Add Semester
          </Button>
          <Button size="sm" onClick={openCreateCourseModal}>
            <Plus className="h-3.5 w-3.5" /> Add Course
          </Button>
        </div>
      </div>

      {/* KPI Strip: Strictly separating Actual CGPA vs What-If Projected SGPA */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">Actual Cumulative CGPA</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-emerald-600 dark:text-emerald-400">
              {data.actualCgpa !== null ? data.actualCgpa.toFixed(2) : "N/A"}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Used for CareerOS placement eligibility (completed grades only)
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">
              Projected Semester SGPA
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-indigo-600 dark:text-indigo-400">
              {actualSemSgpa.sgpa.toFixed(2)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              From actual marks entered so far ({actualSemSgpa.totalCredits} cr)
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">
              What-If Simulated SGPA
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2">
              <span className="text-3xl font-bold">{whatIfSemSgpa.sgpa.toFixed(2)}</span>
              {Object.keys(whatIfMarks).length > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setWhatIfMarks({})}
                  className="text-xs"
                >
                  Reset
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {Object.keys(whatIfMarks).length > 0
                ? `${Object.keys(whatIfMarks).length} simulated mark override(s)`
                : "Edit hypothetical marks below to simulate"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">Attendance Alerts</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">
              {data.attendanceByCourse.filter((a) => a.isShortage).length}
            </div>
            <p className="text-xs text-muted-foreground mt-1">Course(s) below minimum threshold</p>
          </CardContent>
        </Card>
      </div>

      {/* Target CGPA Calculator */}
      {(() => {
        const completedCredits = data.semesterSgpas
          .filter((s) => s.isHistorical || s.actualSgpa !== null)
          .reduce((acc, s) => acc + (s.totalCredits || 0), 0);
        const goalNum = Number(targetCgpaGoal);
        const remCrNum = Number(targetRemainingCredits);
        const calc =
          Number.isFinite(goalNum) && goalNum > 0 && goalNum <= 10 && Number.isFinite(remCrNum) && remCrNum > 0
            ? computeRequiredSgpaForTargetCgpa({
                currentCgpa: data.actualCgpa,
                completedCredits,
                targetCgpa: goalNum,
                plannedRemainingCredits: remCrNum,
              })
            : null;
        return (
          <Card>
            <CardContent className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
              <div className="flex items-center gap-2">
                <Calculator className="h-4 w-4 text-primary" />
                <div>
                  <div className="font-semibold">Target CGPA Calculator</div>
                  <div className="text-[11px] text-muted-foreground">
                    Completed: {completedCredits} cr @ {data.actualCgpa !== null ? data.actualCgpa.toFixed(2) : "N/A"} CGPA
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1 text-[11px]">
                  Target CGPA
                  <Input
                    type="number"
                    step="0.05"
                    min="1"
                    max="10"
                    aria-label="Target CGPA"
                    value={targetCgpaGoal}
                    onChange={(e) => setTargetCgpaGoal(e.target.value)}
                    className="h-7 w-20 text-xs"
                  />
                </label>
                <label className="flex items-center gap-1 text-[11px]">
                  Remaining Credits
                  <Input
                    type="number"
                    min="1"
                    max="120"
                    aria-label="Remaining Credits"
                    value={targetRemainingCredits}
                    onChange={(e) => setTargetRemainingCredits(e.target.value)}
                    className="h-7 w-20 text-xs"
                  />
                </label>
                {calc && (
                  <Badge variant={calc.achievable ? "success" : "destructive"} className="text-[11px]">
                    {calc.note}
                  </Badge>
                )}
              </div>
            </CardContent>
          </Card>
        );
      })()}

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2 border-b border-border pb-2">
        {[
          { id: "courses", label: "Courses & What-If Calculator", icon: Calculator },
          { id: "smart_import", label: "Smart Import (Screenshots)", icon: Sparkles },
          { id: "exam_mode", label: "Exam Mode", icon: Flame },
          { id: "attendance", label: "Attendance History & Bulk Entry", icon: History },
          { id: "timetable", label: "Class & Exam Timetable", icon: Calendar },
          { id: "copilot", label: "Study Copilot", icon: GraduationCap },
          { id: "scheme", label: "Grade Boundaries & Semesters", icon: Settings2 },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id as typeof tab)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === item.id
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:text-foreground"
            }`}
          >
            <item.icon className="h-3.5 w-3.5" />
            {item.label}
          </button>
        ))}
      </div>

      {tab === "smart_import" && (
        <SmartImportWizard
          semesters={data.semesters}
          selectedSemesterId={selectedSemesterId}
          onImportCommitted={() => void loadAcademics()}
          onViewTimetable={() => {
            setTab("timetable");
            if (typeof window !== "undefined") {
              const url = new URL(window.location.href);
              url.searchParams.set("tab", "timetable");
              window.history.replaceState({}, "", url.toString());
              window.scrollTo({ top: 0, behavior: "smooth" });
            }
            void loadAcademics();
          }}
        />
      )}

      {tab === "exam_mode" && (
        <ExamModePanel
          courses={semCourses}
          assessments={data.assessments}
          calendarEvents={calendarEvents}
          gradeBoundaries={data.gradingScheme.grade_boundaries}
          onOpenStudyCopilot={(courseId) => {
            setCopilotCourseId(courseId);
            setTab("copilot");
          }}
        />
      )}

      {tab === "courses" && (
        <div className="space-y-4">
          {semCourses.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-xs text-muted-foreground">
                {activeSemester?.recorded_sgpa
                  ? `Historical semester recorded with SGPA ${activeSemester.recorded_sgpa} (${activeSemester.recorded_credits} credits).`
                  : "No courses in this semester yet. Click Add Course or open Smart Import to get started."}
              </CardContent>
            </Card>
          ) : (
            <>
              {/* Compact Course Overview Table */}
              <Card>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
                  <div>
                    <CardTitle className="text-sm">Course Overview Table</CardTitle>
                    <CardDescription className="text-[11px]">
                      Select any course row to open marks simulation, Required ESA, syllabus &amp; attendance forecast
                    </CardDescription>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setShowAllCourses((v) => !v)}
                    className="h-7 text-[11px]"
                  >
                    {showAllCourses ? "Focus Selected Course" : `Expand All (${semCourses.length})`}
                  </Button>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-y border-border bg-muted/40 text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2">Course</th>
                          <th className="px-3 py-2">Credits</th>
                          <th className="px-3 py-2">Attendance</th>
                          <th className="px-3 py-2">Internal</th>
                          <th className="px-3 py-2">Est. Score</th>
                          <th className="px-3 py-2">Required ESA (S / A)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {semCourses.map((c) => {
                          const att = data.attendanceByCourse.find((a) => a.courseId === c.id);
                          const res = whatIfSemSgpa.courseResults.find((r) => r.courseId === c.id);
                          const courseAss = data.assessments.filter((a) => a.course_id === c.id);
                          const reqS = computeRequiredEsaMarks(
                            c,
                            courseAss,
                            data.gradingScheme.grade_boundaries,
                            "S",
                            whatIfMarks
                          );
                          const reqA = computeRequiredEsaMarks(
                            c,
                            courseAss,
                            data.gradingScheme.grade_boundaries,
                            "A",
                            whatIfMarks
                          );
                          const effectiveActiveId =
                            selectedCourseDetailId || highlightedCourseId || semCourses[0]?.id;
                          const isSelectedRow = effectiveActiveId === c.id;
                          return (
                            <tr
                              key={c.id}
                              onClick={() => {
                                setSelectedCourseDetailId(c.id);
                                setShowAllCourses(false);
                              }}
                              className={`cursor-pointer border-b border-border transition-colors hover:bg-muted/40 ${
                                isSelectedRow && !showAllCourses ? "bg-primary/5" : ""
                              }`}
                            >
                              <td className="px-3 py-2">
                                <div className="flex items-center gap-2">
                                  <span
                                    className="h-2.5 w-2.5 rounded-full shrink-0"
                                    style={{ backgroundColor: getCourseAccentColor(c.code) }}
                                  />
                                  <span className="font-mono font-semibold">{c.code}</span>
                                  <span className="truncate max-w-[180px]">{c.title}</span>
                                </div>
                              </td>
                              <td className="px-3 py-2">{c.credits}</td>
                              <td className="px-3 py-2">
                                {att?.percentage !== null && att?.percentage !== undefined ? (
                                  <Badge variant={att.isShortage ? "warning" : "success"} className="text-[10px]">
                                    {att.percentage}% ({att.present}/{att.conducted})
                                  </Badge>
                                ) : (
                                  <span className="text-muted-foreground">N/A</span>
                                )}
                              </td>
                              <td className="px-3 py-2 font-mono">
                                {res ? `${res.internalMarksObtained}/${res.internalMarksMax}` : "—"}
                              </td>
                              <td className="px-3 py-2 font-mono">
                                {res && res.completedWeightPct > 0
                                  ? `${res.grade} (${res.projectedPercentage.toFixed(1)}%)`
                                  : "No marks"}
                              </td>
                              <td className="px-3 py-2 font-mono text-[11px]">
                                S: {reqS.alreadyAchieved ? "Secured" : reqS.achievable ? `${reqS.requiredEsaMarks}/${reqS.maxEsaMarks}` : "—"} •{" "}
                                A: {reqA.alreadyAchieved ? "Secured" : reqA.achievable ? `${reqA.requiredEsaMarks}/${reqA.maxEsaMarks}` : "—"}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>

              <div className="grid gap-4 lg:grid-cols-2">
                {semCourses
                  .filter((course) => {
                    if (showAllCourses) return true;
                    const effectiveActiveId =
                      selectedCourseDetailId || highlightedCourseId || semCourses[0]?.id;
                    return course.id === effectiveActiveId;
                  })
                  .map((course) => {
              const courseAssessments = data.assessments.filter((a) => a.course_id === course.id);
              const att = data.attendanceByCourse.find((a) => a.courseId === course.id);
              const simResult = whatIfSemSgpa.courseResults.find((r) => r.courseId === course.id);
              const reqTargets = ["S", "A", "B"].map((g) =>
                computeRequiredEsaMarks(
                  course,
                  courseAssessments,
                  data.gradingScheme.grade_boundaries,
                  g,
                  whatIfMarks
                )
              );

              return (
                <Card
                  key={course.id}
                  className={
                    highlightedCourseId === course.id ? "ring-2 ring-indigo-500" : undefined
                  }
                >
                  <CardHeader>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <GraduationCap className="h-4 w-4 text-indigo-500" />
                          <CardTitle>
                            {course.code} — {course.title}
                          </CardTitle>
                          {course.has_lab && <Badge variant="outline">5-Cr Lab Scaling</Badge>}
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`Edit ${course.code}`}
                            onClick={() => openEditCourseModal(course)}
                            className="h-6 w-6"
                          >
                            <Pencil className="h-3 w-3 text-muted-foreground" />
                          </Button>
                        </div>
                        <CardDescription>
                          {course.credits} credits {course.instructor ? `• ${course.instructor}` : ""}
                        </CardDescription>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        {simResult && simResult.hasSimulation ? (
                          <>
                            <Badge className="text-xs px-2.5 bg-indigo-600 text-white">
                              Simulated: {simResult.grade} ({simResult.projectedPercentage.toFixed(2)}%)
                            </Badge>
                            <span className="text-[10px] text-amber-600 dark:text-amber-400">
                              Unsaved simulation ({simResult.completedWeightPct}% total) • Actual:{" "}
                              {simResult.actualPercentage !== null
                                ? `${simResult.actualGrade} (${simResult.actualCompletedWeightPct}% graded)`
                                : `${simResult.actualCompletedWeightPct}% graded`}
                            </span>
                          </>
                        ) : (
                          <>
                            <Badge className="text-sm px-3">
                              {simResult && simResult.completedWeightPct > 0
                                ? `${simResult.grade} (${simResult.projectedPercentage.toFixed(2)}%)`
                                : "No marks"}
                            </Badge>
                            {simResult && simResult.completedWeightPct > 0 && (
                              <span className="text-[10px] text-muted-foreground">
                                {simResult.performanceLabel === "finalized"
                                  ? "Finalized Course Grade (100% graded)"
                                  : simResult.performanceLabel === "incomplete_scheme"
                                    ? `Incomplete Scheme (${simResult.totalConfiguredWeightPct}% defined)`
                                    : `Current Estimate (${simResult.actualCompletedWeightPct}% graded)`}
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-4">
                    {simResult?.schemeWarning && (
                      <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{simResult.schemeWarning}</span>
                      </div>
                    )}
                    {/* Attendance Bar */}
                    {att && (
                      <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium flex flex-wrap items-center gap-1.5">
                            <span>
                              Attendance:{" "}
                              {att.percentage !== null
                                ? `${att.percentage}% (${att.present}/${att.conducted})`
                                : att.displayPercentage}
                            </span>
                            {att.hasPortalBaseline && (
                              <Badge variant="outline" className="text-[10px]">
                                Screenshot Baseline
                              </Badge>
                            )}
                          </span>
                          <div className="flex gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => void handleLogAttendance(course.id, "present")}
                            >
                              + Present
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => void handleLogAttendance(course.id, "absent")}
                            >
                              + Absent
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setBulkAttCourseId(course.id)}
                            >
                              Bulk
                            </Button>
                          </div>
                        </div>
                        {att.percentage !== null && (
                          att.isShortage ? (
                            <div className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              Attend next {att.classesNeededToRecover} consecutive class(es) to reach{" "}
                              {att.minRequiredPct}%.
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {att.safeToSkipClasses > 0
                                ? `Safe to skip up to ${att.safeToSkipClasses} class(es).`
                                : `No additional classes required (at ${att.minRequiredPct}% threshold).`}
                            </div>
                          )
                        )}
                        {(() => {
                          const simCfg = attSimInputs[course.id] ?? { remaining: "10", plannedAbsences: "2" };
                          const future = simulateFutureAttendance({
                            present: att.present,
                            conducted: att.conducted,
                            remainingScheduledClasses: Number(simCfg.remaining) || 0,
                            plannedAbsences: Number(simCfg.plannedAbsences) || 0,
                            minRequiredPct: course.min_attendance_pct,
                          });
                          return (
                            <details className="border-t border-border/60 pt-2">
                              <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
                                Future Attendance Forecast ({future.projectedPct !== null ? `${future.projectedPct}% projected` : "Simulate remaining classes"})
                              </summary>
                              <div className="mt-2 flex flex-wrap items-center gap-2">
                                <label className="flex items-center gap-1">
                                  Remaining:
                                  <Input
                                    type="number"
                                    min="0"
                                    value={simCfg.remaining}
                                    onChange={(e) =>
                                      setAttSimInputs((prev) => ({
                                        ...prev,
                                        [course.id]: { ...simCfg, remaining: e.target.value },
                                      }))
                                    }
                                    className="h-6 w-14 text-[11px]"
                                  />
                                </label>
                                <label className="flex items-center gap-1">
                                  Planned absences:
                                  <Input
                                    type="number"
                                    min="0"
                                    value={simCfg.plannedAbsences}
                                    onChange={(e) =>
                                      setAttSimInputs((prev) => ({
                                        ...prev,
                                        [course.id]: { ...simCfg, plannedAbsences: e.target.value },
                                      }))
                                    }
                                    className="h-6 w-14 text-[11px]"
                                  />
                                </label>
                                <span className={future.meetsTarget ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}>
                                  {future.projectedPct !== null
                                    ? `${future.projectedPct}% (${future.finalAttended}/${future.finalConducted}) • Max skip: ${future.maxAdditionalAbsencesAllowed}`
                                    : "Enter counts to forecast"}
                                </span>
                              </div>
                            </details>
                          );
                        })()}
                      </div>
                    )}

                    {/* Lab + Internal breakdown when applicable */}
                    {simResult && (
                      <div className="rounded-lg border border-border px-3 py-2 text-[11px] text-muted-foreground flex flex-wrap justify-between gap-2">
                        <span>
                          Internal: {simResult.internalMarksObtained}/{simResult.internalMarksMax}
                        </span>
                        {simResult.esaLabCombinedMax !== null && (
                          <span>
                            ESA + Lab:{" "}
                            {simResult.esaLabCombinedObtained !== null
                              ? `${simResult.esaLabCombinedObtained}/${simResult.esaLabCombinedMax} → ${simResult.esaLabScaledContribution}/50`
                              : `Combined /${simResult.esaLabCombinedMax} → /50`}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Assessments + What-If Inputs */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                        <span className="flex items-center gap-1.5">
                          <Calculator className="h-3.5 w-3.5" />
                          Assessments (Actual vs What-If)
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setEditingAssessment(null);
                            setAssTitle("");
                            setAssKind("quiz");
                            setAssMax("20");
                            setAssWeight("10");
                            setAssDue("");
                            setAssessmentModalCourseId(course.id);
                          }}
                          className="h-6 px-2 text-xs"
                        >
                          + Assessment
                        </Button>
                      </div>

                      {courseAssessments.map((a) => {
                        const isSimulated = whatIfMarks[a.id] !== undefined;
                        const inputVal = isSimulated
                          ? whatIfMarks[a.id]
                          : a.obtained_marks ?? "";
                        return (
                          <div
                            key={a.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded border border-border px-2.5 py-1.5 text-xs"
                          >
                            <div className="flex items-center gap-1.5">
                              <span className="font-medium">{a.title}</span>
                              <span className="text-muted-foreground">
                                ({a.scaling_group ? "Grouped (ESA + Lab) 50%" : `${a.weight_pct}%`})
                              </span>
                              <button
                                type="button"
                                aria-label={`Edit assessment ${a.title}`}
                                onClick={() => openEditAssessmentModal(a)}
                                className="text-muted-foreground hover:text-foreground"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <Input
                                aria-label={`${course.code} ${a.title} marks`}
                                type="number"
                                step="0.25"
                                min={0}
                                max={a.max_marks}
                                value={inputVal}
                                placeholder={`/${a.max_marks}`}
                                onChange={(e) => {
                                  if (e.target.value === "") {
                                    setWhatIfMarks((prev) => {
                                      const next = { ...prev };
                                      delete next[a.id];
                                      return next;
                                    });
                                    return;
                                  }
                                  const val = Number(e.target.value);
                                  if (!Number.isNaN(val)) {
                                    setWhatIfMarks((prev) => ({ ...prev, [a.id]: val }));
                                  }
                                }}
                                className="h-7 w-20 text-xs"
                              />
                              <span className="text-muted-foreground">/ {a.max_marks}</span>
                              {isSimulated && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() =>
                                    void handleSaveAssessmentMarks(a.id, whatIfMarks[a.id])
                                  }
                                  className="h-7 px-2 text-[11px]"
                                >
                                  Save Actual
                                </Button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Required ESA Marks Calculator */}
                    <div className="rounded-lg bg-muted/40 p-2.5 text-[11px] space-y-1.5">
                      <div className="flex items-center justify-between font-semibold text-foreground">
                        <span>Required ESA Calculator</span>
                        {reqTargets[0] && (
                          <span className="text-[10px] font-normal text-muted-foreground">
                            Internal: {reqTargets[0].internalMarksObtained}/{reqTargets[0].internalMarksMax}
                          </span>
                        )}
                      </div>
                      <div className="grid gap-1 sm:grid-cols-3">
                        {reqTargets.map((t) => (
                          <div key={t.targetGrade} className="rounded border border-border bg-card px-2 py-1">
                            <span className="font-semibold">{t.targetGrade} ({t.targetMinPct}%):</span>{" "}
                            {t.alreadyAchieved ? (
                              <span className="text-emerald-600 dark:text-emerald-400">Target secured</span>
                            ) : t.achievable ? (
                              <span>{t.requiredEsaMarks}/{t.maxEsaMarks}</span>
                            ) : (
                              <span className="text-rose-600 dark:text-rose-400">Not achievable</span>
                            )}
                          </div>
                        ))}
                      </div>
                      {reqTargets[0]?.assumptions?.length > 0 && (
                        <div className="text-[10px] text-amber-600 dark:text-amber-400">
                          {reqTargets[0].assumptions.join(" ")}
                        </div>
                      )}
                    </div>

                    {/* Syllabus Units */}
                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold text-muted-foreground">Syllabus Units</div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {course.syllabus_units.map((u) => (
                          <label
                            key={u.unit}
                            className="flex cursor-pointer items-center gap-2 rounded border border-border px-2 py-1 text-xs hover:bg-muted/50"
                          >
                            <input
                              type="checkbox"
                              checked={u.completed}
                              onChange={() => void handleToggleUnit(course.id, u.unit)}
                            />
                            <span className={u.completed ? "line-through text-muted-foreground" : ""}>
                              U{u.unit}: {u.title}
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
              </div>
            </>
          )}
        </div>
      )}

      {tab === "attendance" && (
        <Card>
          <CardHeader>
            <CardTitle>Subject-wise Attendance History &amp; Corrections</CardTitle>
            <CardDescription>Review or remove recorded attendance entries</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 max-h-[60vh] overflow-y-auto">
            {data.attendanceRecords.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                No attendance sessions logged yet.
              </p>
            ) : (
              data.attendanceRecords.slice(0, 60).map((rec) => {
                const course = data.courses.find((c) => c.id === rec.course_id);
                return (
                  <div
                    key={rec.id}
                    className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-medium">{course?.code || "Course"}</span> •{" "}
                      <span>{rec.session_date}</span>{" "}
                      {rec.topic ? `• ${rec.topic}` : ""}
                    </div>
                    <div className="flex items-center gap-2">
                      <Select
                        aria-label={`Attendance status for ${rec.session_date}`}
                        value={rec.status}
                        onChange={(e) =>
                          void handleUpdateAttendanceStatus(
                            rec.id,
                            e.target.value as AttendanceRecord["status"]
                          )
                        }
                        className="h-7 w-28 text-xs"
                      >
                        <option value="present">present</option>
                        <option value="absent">absent</option>
                        <option value="excused">excused</option>
                        <option value="cancelled">cancelled</option>
                      </Select>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Delete attendance record"
                        onClick={() => void handleDeleteAttendance(rec.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-red-500" />
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      )}

      {tab === "timetable" && (
        <div className="space-y-4">
          <TimetableInsightsPanel
            events={calendarEvents}
            courses={semCourses}
            assessments={data.assessments}
            timezone={userTimezone}
            onHolidayException={async (dateYmd, reason) => {
              const res = await fetch("/api/time", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  kind: "holiday_exception",
                  date: dateYmd,
                  reason,
                }),
              });
              const json = await res.json();
              if (res.ok && json.ok) {
                toast.success(`Marked holiday (${dateYmd}) — ${json.data.affected} class(es) exempted.`);
                window.dispatchEvent(new Event("lifeos:data-updated"));
                void loadAcademics();
              } else {
                toast.error("Failed to apply holiday exception");
              }
            }}
            onUpdateClassSlot={async (eventId, updates) => {
              const res = await fetch("/api/time", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  kind: "update_event",
                  id: eventId,
                  ...updates,
                }),
              });
              if (res.ok) {
                toast.success(updates.is_cancelled ? "Class marked cancelled" : "Class slot updated");
                window.dispatchEvent(new Event("lifeos:data-updated"));
                void loadAcademics();
              } else {
                toast.error("Failed to update class slot");
              }
            }}
            onAddClassSlot={async (slot) => {
              const weekdayMap: Record<string, number> = {
                Sunday: 0,
                Monday: 1,
                Tuesday: 2,
                Wednesday: 3,
                Thursday: 4,
                Friday: 5,
                Saturday: 6,
              };
              const semStart =
                activeSemester?.start_date || new Date().toISOString().slice(0, 10);
              const semEnd =
                activeSemester?.end_date ||
                new Date(Date.now() + 105 * 86_400_000).toISOString().slice(0, 10);
              const res = await fetch("/api/academics/import", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  kind: "commit",
                  userAuthorizedImport: true,
                  targetSemesterId: activeSemester?.id,
                  semesterStart: semStart,
                  semesterEnd: semEnd,
                  importMode: "merge",
                  docTypes: ["timetable"],
                  timetableSlots: [
                    {
                      slotKey: `sem-${activeSemester?.term_number ?? "x"}:${slot.weekday}:${slot.startTime}-${slot.endTime}:${slot.courseCode}`,
                      weekday: slot.weekday,
                      weekdayIndex: weekdayMap[slot.weekday] ?? 1,
                      startTime: slot.startTime,
                      endTime: slot.endTime,
                      courseCode: slot.courseCode,
                      courseTitle: slot.courseTitle,
                      classType: slot.classType,
                      facultyNames: slot.faculty ? slot.faculty.split(",").map((s) => s.trim()).filter(Boolean) : [],
                      location: slot.location,
                      include: true,
                    },
                  ],
                }),
              });
              const json = await res.json();
              if (res.ok && json.ok) {
                toast.success(`Added ${slot.courseCode} (${slot.weekday} ${slot.startTime}–${slot.endTime})`);
                window.dispatchEvent(new Event("lifeos:data-updated"));
                void loadAcademics();
              } else {
                toast.error(json.error?.message || "Failed to add class slot");
              }
            }}
            onMarkClassAttendance={async (courseId, status, topic) => {
              const res = await fetch("/api/academics", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  kind: "attendance",
                  course_id: courseId,
                  session_date: new Date().toISOString().slice(0, 10),
                  status,
                  topic,
                }),
              });
              if (res.ok) {
                toast.success(`Logged scheduled class as ${status}`);
                void loadAcademics();
              }
            }}
          />

          <Card>
            <CardHeader>
              <CardTitle>Examination &amp; Assessment Timetable</CardTitle>
            </CardHeader>
          <CardContent className="space-y-2">
            {upcomingExams.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                No scheduled exams or upcoming deadlines.
              </p>
            ) : (
              upcomingExams.map((ex) => {
                const course = data.courses.find((c) => c.id === ex.course_id);
                return (
                  <div
                    key={ex.id}
                    className="flex items-center justify-between rounded-lg border border-border p-3 text-xs"
                  >
                    <div>
                      <div className="font-medium">
                        {course ? `${course.code} ${course.title}` : "Course"} — {ex.title}
                      </div>
                      <div className="text-muted-foreground">
                        {ex.due_at ? formatRelativeDate(ex.due_at) : "TBD"} • Max {ex.max_marks} marks
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="uppercase">
                        {ex.kind}
                      </Badge>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Edit timetable for ${ex.title}`}
                        onClick={() => openEditAssessmentModal(ex)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
        </div>
      )}

      {tab === "scheme" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Configurable Grade Boundaries</CardTitle>
              <CardDescription>Customize minimum percentage thresholds and grade points</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {boundariesEdit.map((b, idx) => (
                <div key={b.grade} className="grid grid-cols-3 gap-2 items-center text-xs">
                  <span className="font-semibold">Grade {b.grade}</span>
                  <div>
                    <label htmlFor={`gb-min-${b.grade}`} className="sr-only">
                      Minimum percentage for {b.grade}
                    </label>
                    <Input
                      id={`gb-min-${b.grade}`}
                      type="number"
                      value={b.min_percentage}
                      onChange={(e) => {
                        const next = [...boundariesEdit];
                        next[idx] = { ...b, min_percentage: Number(e.target.value) };
                        setBoundariesEdit(next);
                      }}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor={`gb-pts-${b.grade}`} className="sr-only">
                      Grade points for {b.grade}
                    </label>
                    <Input
                      id={`gb-pts-${b.grade}`}
                      type="number"
                      step="0.5"
                      value={b.grade_points}
                      onChange={(e) => {
                        const next = [...boundariesEdit];
                        next[idx] = { ...b, grade_points: Number(e.target.value) };
                        setBoundariesEdit(next);
                      }}
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
              ))}
              <Button size="sm" onClick={() => void handleSaveBoundaries()} className="mt-2">
                Save Grade Boundaries
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Semester History</CardTitle>
              <CardDescription>Credit-weighted SGPA across recorded &amp; active semesters</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {data.semesterSgpas.map((s) => {
                const rawSem = data.semesters.find((sem) => sem.id === s.semesterId);
                return (
                  <div
                    key={s.semesterId}
                    className="flex items-center justify-between rounded-lg border border-border p-3"
                  >
                    <div>
                      <div className="font-semibold">{s.name}</div>
                      <div className="text-muted-foreground">{s.totalCredits} credits</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={s.isHistorical ? "success" : "secondary"}>
                        {s.isHistorical ? `Actual SGPA ${s.sgpa.toFixed(2)}` : `Projected ${s.sgpa.toFixed(2)}`}
                      </Badge>
                      {rawSem && (
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Edit ${s.name}`}
                          onClick={() => openEditSemModal(rawSem)}
                          className="h-7 w-7"
                        >
                          <Pencil className="h-3 w-3" />
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "copilot" && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Study Copilot — Grounded Flashcards &amp; Revision Plans</CardTitle>
              <CardDescription>
                Generates active-recall flashcards and practice questions strictly from your syllabus units and BrainOS notes
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Select
                aria-label="Select course for Study Copilot"
                value={copilotCourseId || semCourses[0]?.id || ""}
                onChange={(e) => setCopilotCourseId(e.target.value)}
                className="w-56 h-8 text-xs"
              >
                {data.courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.title}
                  </option>
                ))}
              </Select>
              <Button
                size="sm"
                disabled={copilotBusy || data.courses.length === 0}
                onClick={async () => {
                  const targetCourseId = copilotCourseId || semCourses[0]?.id || data.courses[0]?.id;
                  if (!targetCourseId) return;
                  setCopilotBusy(true);
                  try {
                    const res = await fetch("/api/planner", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        action: "study_copilot",
                        courseId: targetCourseId,
                        hoursAvailable: 2,
                        stageSchedule: false,
                      }),
                    });
                    const json = await res.json();
                    if (json.ok) {
                      setCopilotData(json.data);
                      toast.success("Study Copilot deck generated");
                    }
                  } finally {
                    setCopilotBusy(false);
                  }
                }}
              >
                Generate Study Deck
              </Button>
              {copilotData && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={copilotBusy}
                  onClick={async () => {
                    const targetCourseId = copilotCourseId || semCourses[0]?.id || data.courses[0]?.id;
                    if (!targetCourseId) return;
                    setCopilotBusy(true);
                    try {
                      const res = await fetch("/api/planner", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          action: "study_copilot",
                          courseId: targetCourseId,
                          hoursAvailable: 2,
                          stageSchedule: true,
                        }),
                      });
                      const json = await res.json();
                      if (json.ok && json.data.approval) {
                        toast.success("Revision session staged in Inbox for approval!");
                      }
                    } finally {
                      setCopilotBusy(false);
                    }
                  }}
                >
                  Stage Schedule to Inbox
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            {!copilotData ? (
              <p className="py-6 text-center text-muted-foreground">
                Choose a course and click &ldquo;Generate Study Deck&rdquo; to build flashcards and recall questions from your notes &amp; syllabus.
              </p>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  <Badge variant="outline">Course: {copilotData.course}</Badge>
                  <Badge variant="secondary">Grade Est: {copilotData.currentGradeEstimate}</Badge>
                  <Badge variant="outline">Attendance: {copilotData.attendanceNote}</Badge>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  {copilotData.flashcards.map((fc, idx) => (
                    <div key={idx} className="rounded-xl border border-border bg-muted/30 p-3 space-y-1.5">
                      <div className="font-semibold">{fc.front}</div>
                      <div className="text-muted-foreground">{fc.back}</div>
                      <Badge variant="outline" className="text-[10px]">Source: {fc.sourceTitle}</Badge>
                    </div>
                  ))}
                </div>
                <div className="space-y-2">
                  <p className="font-semibold">Practice Recall Questions</p>
                  {copilotData.practiceQuestions.map((q) => (
                    <div key={q.id} className="flex items-center justify-between rounded-lg border border-border p-2.5">
                      <span>{q.question}</span>
                      <Badge variant="secondary">{q.status}</Badge>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Add / Edit Course Modal */}
      <Dialog open={courseModal} onOpenChange={setCourseModal}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{editingCourse ? "Edit Course" : "Add Course"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveCourse} className="space-y-3">
            <div>
              <label htmlFor="course-code" className="text-xs font-medium">Course Code</label>
              <Input
                id="course-code"
                placeholder="e.g. UE23CS305"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="course-title" className="text-xs font-medium">Course Title</label>
              <Input
                id="course-title"
                placeholder="e.g. Cloud Computing"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="course-credits" className="text-xs font-medium">Credits</label>
                <Select
                  id="course-credits"
                  value={credits}
                  onChange={(e) => {
                    const v = e.target.value;
                    setCredits(v);
                    if (!editingCourse) setHasLab(Number(v) >= 5);
                  }}
                >
                  <option value="2">2 Credits</option>
                  <option value="3">3 Credits</option>
                  <option value="4">4 Credits</option>
                  <option value="5">5 Credits (Lab Scheme)</option>
                </Select>
              </div>
              <div>
                <label htmlFor="course-min-att" className="text-xs font-medium">Min Attendance %</label>
                <Input
                  id="course-min-att"
                  type="number"
                  min={0}
                  max={100}
                  value={minAttPct}
                  onChange={(e) => setMinAttPct(e.target.value)}
                />
              </div>
            </div>
            <div>
              <label htmlFor="course-instructor" className="text-xs font-medium">Instructor (optional)</label>
              <Input
                id="course-instructor"
                placeholder="e.g. Dr. Kavitha R"
                value={instructor}
                onChange={(e) => setInstructor(e.target.value)}
              />
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={hasLab}
                onChange={(e) => setHasLab(e.target.checked)}
              />
              Lab-inclusive scaling ((ESA + Lab) / 120 × 50)
            </label>
            {!editingCourse && (
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={applyPes}
                  onChange={(e) => setApplyPes(e.target.checked)}
                />
                Apply PES-style ISA-1 (40), ISA-2 (40), Assignments (10) &amp; ESA (100)
              </label>
            )}
            <Button type="submit" className="w-full">
              {editingCourse ? "Update Course" : "Add Course"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add / Edit Semester Modal */}
      <Dialog open={semModal} onOpenChange={setSemModal}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {editingSem ? "Edit Semester" : "Add Semester / Historical SGPA"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveSemester} className="space-y-3">
            <div>
              <label htmlFor="sem-name" className="text-xs font-medium">Semester Name</label>
              <Input
                id="sem-name"
                placeholder="e.g. Semester 3"
                value={semName}
                onChange={(e) => setSemName(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="sem-term" className="text-xs font-medium">Term Number</label>
              <Input
                id="sem-term"
                type="number"
                min={1}
                value={semTerm}
                onChange={(e) => setSemTerm(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="sem-sgpa" className="text-xs font-medium">Past SGPA (optional)</label>
                <Input
                  id="sem-sgpa"
                  type="number"
                  step="0.01"
                  min={0}
                  max={10}
                  placeholder="e.g. 8.9"
                  value={semRecordedSgpa}
                  onChange={(e) => setSemRecordedSgpa(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="sem-credits" className="text-xs font-medium">Credits</label>
                <Input
                  id="sem-credits"
                  type="number"
                  value={semRecordedCredits}
                  onChange={(e) => setSemRecordedCredits(e.target.value)}
                />
              </div>
            </div>
            <Button type="submit" className="w-full">
              {editingSem ? "Update Semester" : "Save Semester"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add / Edit Assessment Modal */}
      <Dialog
        open={Boolean(assessmentModalCourseId)}
        onOpenChange={(o) => {
          if (!o) {
            setAssessmentModalCourseId(null);
            setEditingAssessment(null);
          }
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {editingAssessment ? "Edit Assessment / Timetable" : "Add Custom Assessment"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveAssessmentModal} className="space-y-3">
            <div>
              <label htmlFor="ass-title" className="text-xs font-medium">Title</label>
              <Input
                id="ass-title"
                placeholder="e.g. Mini Project"
                value={assTitle}
                onChange={(e) => setAssTitle(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="ass-kind" className="text-xs font-medium">Kind</label>
                <Select
                  id="ass-kind"
                  value={assKind}
                  disabled={Boolean(editingAssessment)}
                  onChange={(e) => setAssKind(e.target.value as Assessment["kind"])}
                >
                  <option value="quiz">Quiz</option>
                  <option value="assignment">Assignment</option>
                  <option value="lab">Lab</option>
                  <option value="project">Project</option>
                  <option value="isa">ISA</option>
                  <option value="esa">ESA</option>
                </Select>
              </div>
              <div>
                <label htmlFor="ass-due" className="text-xs font-medium">Due Date</label>
                <Input
                  id="ass-due"
                  type="date"
                  value={assDue}
                  onChange={(e) => setAssDue(e.target.value)}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="ass-max" className="text-xs font-medium">Max Marks</label>
                <Input
                  id="ass-max"
                  type="number"
                  min={1}
                  value={assMax}
                  onChange={(e) => setAssMax(e.target.value)}
                  required
                />
              </div>
              <div>
                <label htmlFor="ass-weight" className="text-xs font-medium">Weight %</label>
                <Input
                  id="ass-weight"
                  type="number"
                  min={0}
                  max={100}
                  value={assWeight}
                  onChange={(e) => setAssWeight(e.target.value)}
                  required
                />
              </div>
            </div>
            <Button type="submit" className="w-full">
              Save Assessment
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Bulk Attendance Modal */}
      <Dialog
        open={Boolean(bulkAttCourseId)}
        onOpenChange={(o) => !o && setBulkAttCourseId(null)}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Bulk Attendance Entry</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleBulkAttendance} className="space-y-3">
            <div>
              <label htmlFor="bulk-date" className="text-xs font-medium">Session Date</label>
              <Input
                id="bulk-date"
                type="date"
                value={bulkDate}
                onChange={(e) => setBulkDate(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="bulk-present" className="text-xs font-medium">Present Classes</label>
                <Input
                  id="bulk-present"
                  type="number"
                  min={0}
                  max={50}
                  value={bulkPresent}
                  onChange={(e) => setBulkPresent(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="bulk-absent" className="text-xs font-medium">Absent Classes</label>
                <Input
                  id="bulk-absent"
                  type="number"
                  min={0}
                  max={50}
                  value={bulkAbsent}
                  onChange={(e) => setBulkAbsent(e.target.value)}
                />
              </div>
            </div>
            <Button type="submit" className="w-full">
              Add Bulk Entries
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function AcademicsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-72" />}>
      <AcademicsContent />
    </Suspense>
  );
}
