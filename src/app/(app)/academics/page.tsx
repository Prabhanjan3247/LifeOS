"use client";

import * as React from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  GraduationCap,
  Plus,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { computeSemesterSgpa } from "@/lib/domain/academic";
import type { Assessment, Course, GradingScheme, Semester } from "@/types/lifeos";

interface AcademicsData {
  gradingScheme: GradingScheme;
  semesters: Semester[];
  courses: Course[];
  assessments: Assessment[];
  semesterSgpas: Array<{
    semesterId: string;
    name: string;
    sgpa: number;
    totalCredits: number;
    courseResults: Array<{
      courseId: string;
      code: string;
      title: string;
      credits: number;
      projectedPercentage: number;
      grade: string;
      gradePoints: number;
    }>;
  }>;
  cgpa: number;
  attendanceByCourse: Array<{
    courseId: string;
    present: number;
    absent: number;
    conducted: number;
    percentage: number;
    minRequiredPct: number;
    isShortage: boolean;
    classesNeededToRecover: number;
    safeToSkipClasses: number;
  }>;
}

export default function AcademicsPage() {
  const [data, setData] = React.useState<AcademicsData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [whatIfMarks, setWhatIfMarks] = React.useState<Record<string, number>>({});
  const [courseModal, setCourseModal] = React.useState(false);

  // Add Course form
  const [code, setCode] = React.useState("");
  const [title, setTitle] = React.useState("");
  const [credits, setCredits] = React.useState("4");
  const [applyPes, setApplyPes] = React.useState(true);

  const loadAcademics = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/academics");
      const json = await res.json();
      if (json.ok) setData(json.data);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadAcademics();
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

  async function handleToggleUnit(courseId: string, unit: number) {
    const res = await fetch("/api/academics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "toggle_unit", course_id: courseId, unit }),
    });
    if (res.ok) void loadAcademics();
  }

  async function handleSaveAssessmentMarks(id: string, marks: number) {
    const res = await fetch("/api/academics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "update_assessment", id, obtained_marks: marks }),
    });
    if (res.ok) {
      toast.success("Assessment score saved");
      void loadAcademics();
    }
  }

  async function handleCreateCourse(e: React.FormEvent) {
    e.preventDefault();
    if (!data?.semesters[0]?.id) return;
    const res = await fetch("/api/academics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "course",
        semester_id: data.semesters[0].id,
        code,
        title,
        credits: Number(credits),
        apply_pes_template: applyPes,
      }),
    });
    if (res.ok) {
      toast.success("Course added");
      setCourseModal(false);
      setCode("");
      setTitle("");
      void loadAcademics();
    }
  }

  if (loading || !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  const currentSem = data.semesters[0];
  const currentSemCourses = data.courses.filter((c) => c.semester_id === currentSem?.id);
  const whatIfSgpa = computeSemesterSgpa(
    currentSemCourses,
    data.assessments,
    data.gradingScheme,
    whatIfMarks
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">AcademicOS</h1>
          <p className="text-xs text-muted-foreground">
            Scheme: {data.gradingScheme.name} • Configurable ISA/ESA weights, SGPA What-If &amp; Attendance Forecasting
          </p>
        </div>
        <Button size="sm" onClick={() => setCourseModal(true)}>
          <Plus className="h-3.5 w-3.5" /> Add Course
        </Button>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">Cumulative CGPA</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-indigo-600 dark:text-indigo-400">
              {data.cgpa.toFixed(2)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Scale max: {data.gradingScheme.scale_max}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-xs text-muted-foreground">
              What-If Projected SGPA
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2">
              <span className="text-3xl font-bold">{whatIfSgpa.sgpa.toFixed(2)}</span>
              {Object.keys(whatIfMarks).length > 0 && <Badge variant="warning">Simulated</Badge>}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Across {whatIfSgpa.totalCredits} graded credits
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

      {/* Courses & What-If Calculator */}
      <div className="grid gap-4 lg:grid-cols-2">
        {currentSemCourses.map((course) => {
          const courseAssessments = data.assessments.filter((a) => a.course_id === course.id);
          const att = data.attendanceByCourse.find((a) => a.courseId === course.id);
          const simResult = whatIfSgpa.courseResults.find((r) => r.courseId === course.id);

          return (
            <Card key={course.id}>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <GraduationCap className="h-4 w-4 text-indigo-500" />
                      <CardTitle>
                        {course.code} — {course.title}
                      </CardTitle>
                    </div>
                    <CardDescription>
                      {course.credits} credits {course.instructor ? `• ${course.instructor}` : ""}
                    </CardDescription>
                  </div>
                  <Badge className="text-sm px-3">
                    {simResult ? `${simResult.grade} (${simResult.projectedPercentage}%)` : "N/A"}
                  </Badge>
                </div>
              </CardHeader>

              <CardContent className="space-y-4">
                {/* Attendance Bar */}
                {att && (
                  <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">
                        Attendance: {att.percentage}% ({att.present}/{att.conducted})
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
                      </div>
                    </div>
                    {att.isShortage ? (
                      <div className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Attend next {att.classesNeededToRecover} consecutive class(es) to reach{" "}
                        {att.minRequiredPct}%.
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Safe to skip up to {att.safeToSkipClasses} class(es).
                      </div>
                    )}
                  </div>
                )}

                {/* Assessments + What-If Sliders */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                    <Calculator className="h-3.5 w-3.5" />
                    Assessments &amp; What-If Marks
                  </div>
                  {courseAssessments.map((a) => {
                    const effectiveVal =
                      whatIfMarks[a.id] ?? a.obtained_marks ?? Math.round(a.max_marks * 0.8);
                    return (
                      <div
                        key={a.id}
                        className="flex items-center justify-between gap-2 rounded border border-border px-2.5 py-1.5 text-xs"
                      >
                        <div>
                          <span className="font-medium">{a.title}</span>
                          <span className="ml-2 text-muted-foreground">({a.weight_pct}%)</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Input
                            type="number"
                            min={0}
                            max={a.max_marks}
                            value={
                              whatIfMarks[a.id] !== undefined
                                ? whatIfMarks[a.id]
                                : a.obtained_marks ?? ""
                            }
                            placeholder={`/${a.max_marks}`}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              if (!Number.isNaN(val)) {
                                setWhatIfMarks((prev) => ({ ...prev, [a.id]: val }));
                              }
                            }}
                            className="h-7 w-20 text-xs"
                          />
                          <span className="text-muted-foreground">/ {a.max_marks}</span>
                          {a.obtained_marks === null && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => void handleSaveAssessmentMarks(a.id, effectiveVal)}
                            >
                              Save
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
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

      {/* Add Course Modal */}
      <Dialog open={courseModal} onOpenChange={setCourseModal}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Add Course</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateCourse} className="space-y-3">
            <Input
              placeholder="Course code (e.g. UE23CS304)"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
            />
            <Input
              placeholder="Course title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
            <Select value={credits} onChange={(e) => setCredits(e.target.value)}>
              <option value="2">2 Credits</option>
              <option value="3">3 Credits</option>
              <option value="4">4 Credits</option>
              <option value="5">5 Credits</option>
            </Select>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={applyPes}
                onChange={(e) => setApplyPes(e.target.checked)}
              />
              Apply PES-style ISA-1, ISA-2, Lab &amp; ESA template
            </label>
            <Button type="submit" className="w-full">
              Add Course
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
