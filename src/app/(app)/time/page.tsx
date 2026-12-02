"use client";

import * as React from "react";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FolderKanban,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  formatDateKeyInTz,
  formatDateTimeInTz,
  formatRelativeDate,
  formatTimeInTz,
  toDateTimeLocalInput,
  zonedDateTimeToUtcIso,
} from "@/lib/utils";
import type { CalendarEvent, FocusSession, Project, TaskItem } from "@/types/lifeos";

function TimeContent() {
  const searchParams = useSearchParams();
  const initialTab = (searchParams.get("tab") as "kanban" | "calendar" | "focus" | "planner") || "kanban";
  const highlightedTaskId = searchParams.get("taskId");
  const highlightedEventId = searchParams.get("eventId");

  const [timerStorageKey, setTimerStorageKey] = React.useState("lifeos_pomodoro_state_default");
  const [timezone, setTimezone] = React.useState("Asia/Kolkata");
  const [locale, setLocale] = React.useState("en-IN");
  const [projects, setProjects] = React.useState<Project[]>([]);
  const [tasks, setTasks] = React.useState<TaskItem[]>([]);
  const [events, setEvents] = React.useState<CalendarEvent[]>([]);
  const [focusSessions, setFocusSessions] = React.useState<FocusSession[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [tab, setTab] = React.useState<"kanban" | "calendar" | "focus" | "planner">(initialTab);
  const [dailyPlanBlocks, setDailyPlanBlocks] = React.useState<
    Array<{ title: string; start_at: string; end_at: string; reason: string; location: string }>
  >([]);
  const [plannerMode, setPlannerMode] = React.useState<
    "daily_plan" | "weekly_plan" | "reschedule_overdue"
  >("daily_plan");
  const [plannerBusy, setPlannerBusy] = React.useState(false);
  const [calendarScope, setCalendarScope] = React.useState<"daily" | "weekly" | "monthly">("monthly");
  const [calendarOverlay, setCalendarOverlay] = React.useState<"all" | "academic" | "personal">("all");
  const [categoryFilter, setCategoryFilter] = React.useState<string>("all");
  const [upcomingOnly, setUpcomingOnly] = React.useState(false);
  const [eventScope, setEventScope] = React.useState<"single" | "future" | "series">("single");
  const [anchorDate, setAnchorDate] = React.useState(() => new Date());
  const [draggedTaskId, setDraggedTaskId] = React.useState<string | null>(null);

  // Modals
  const [taskModal, setTaskModal] = React.useState(false);
  const [editingTask, setEditingTask] = React.useState<TaskItem | null>(null);
  const [eventModal, setEventModal] = React.useState(false);
  const [editingEvent, setEditingEvent] = React.useState<CalendarEvent | null>(null);
  const [projectModal, setProjectModal] = React.useState(false);

  // Project Form
  const [projName, setProjName] = React.useState("");
  const [projDesc, setProjDesc] = React.useState("");
  const [projDomain, setProjDomain] = React.useState<Project["domain"]>("general");
  const [projMilestonesText, setProjMilestonesText] = React.useState("");

  // Task Form
  const [title, setTitle] = React.useState("");
  const [priority, setPriority] = React.useState<"low" | "medium" | "high" | "urgent">("medium");
  const [dueAt, setDueAt] = React.useState("");
  const [projectId, setProjectId] = React.useState("");
  const [recurrence, setRecurrence] = React.useState("");
  const [subtaskText, setSubtaskText] = React.useState("");

  // Event Form
  const [evTitle, setEvTitle] = React.useState("");
  const [evStart, setEvStart] = React.useState("");
  const [evEnd, setEvEnd] = React.useState("");
  const [evCat, setEvCat] = React.useState<CalendarEvent["category"]>("study");
  const [evLocation, setEvLocation] = React.useState("");

  // Persistent Pomodoro state
  const [workMinutes, setWorkMinutes] = React.useState(25);
  const [breakMinutes, setBreakMinutes] = React.useState(5);
  const [isBreakMode, setIsBreakMode] = React.useState(false);
  const [secondsLeft, setSecondsLeft] = React.useState(25 * 60);
  const [running, setRunning] = React.useState(false);
  const [targetEndMs, setTargetEndMs] = React.useState<number | null>(null);
  const [focusTaskId, setFocusTaskId] = React.useState("");

  const loadTime = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/time", { cache: "no-store" });
      const json = await res.json();
      if (json.ok) {
        if (json.data.userId) {
          setTimerStorageKey(`lifeos_pomodoro_state_${json.data.isDemo ? "demo" : json.data.userId}`);
        }
        setTimezone(json.data.timezone || "Asia/Kolkata");
        setLocale(json.data.locale || "en-IN");
        setProjects(json.data.projects || []);
        setTasks(json.data.tasks || []);
        setEvents(json.data.calendarEvents || []);
        setFocusSessions(json.data.focusSessions || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadTime();
    const onUpdated = () => void loadTime();
    window.addEventListener("lifeos:data-updated", onUpdated);
    return () => window.removeEventListener("lifeos:data-updated", onUpdated);
  }, [loadTime]);

  React.useEffect(() => {
    const action = searchParams.get("action");
    if (action === "add_task") {
      openNewTaskModal();
    } else if (action === "add_event") {
      setEditingEvent(null);
      setEvTitle("");
      setEvLocation("");
      setEventModal(true);
    }
  }, [searchParams]);

  // Restore timer state scoped per user / demo session
  React.useEffect(() => {
    try {
      const saved = localStorage.getItem(timerStorageKey);
      if (!saved) return;
      const parsed = JSON.parse(saved) as {
        running: boolean;
        targetEndMs: number | null;
        secondsLeft: number;
        workMinutes: number;
        breakMinutes: number;
        isBreakMode: boolean;
        focusTaskId: string;
      };
      setWorkMinutes(parsed.workMinutes || 25);
      setBreakMinutes(parsed.breakMinutes || 5);
      setIsBreakMode(Boolean(parsed.isBreakMode));
      setFocusTaskId(parsed.focusTaskId || "");
      if (parsed.running && parsed.targetEndMs) {
        const rem = Math.max(0, Math.round((parsed.targetEndMs - Date.now()) / 1000));
        setSecondsLeft(rem);
        setTargetEndMs(parsed.targetEndMs);
        setRunning(rem > 0);
      } else {
        setSecondsLeft(parsed.secondsLeft || 25 * 60);
      }
    } catch {
      // ignore invalid storage
    }
  }, [timerStorageKey]);

  React.useEffect(() => {
    try {
      localStorage.setItem(
        timerStorageKey,
        JSON.stringify({
          running,
          targetEndMs,
          secondsLeft,
          workMinutes,
          breakMinutes,
          isBreakMode,
          focusTaskId,
        })
      );
    } catch {
      // ignore quota errors
    }
  }, [timerStorageKey, running, targetEndMs, secondsLeft, workMinutes, breakMinutes, isBreakMode, focusTaskId]);

  const logFocusSession = React.useCallback(
    async (durationMinutes: number) => {
      const res = await fetch("/api/time", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "focus_session",
          task_id: focusTaskId || null,
          mode: "pomodoro",
          duration_minutes: durationMinutes,
          notes: "Logged via TimeOS Pomodoro",
        }),
      });
      if (res.ok) {
        toast.success(`Logged ${durationMinutes}m focus session!`);
        void loadTime();
      }
    },
    [focusTaskId, loadTime]
  );

  React.useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      const rem = targetEndMs
        ? Math.max(0, Math.round((targetEndMs - Date.now()) / 1000))
        : Math.max(0, secondsLeft - 1);
      setSecondsLeft(rem);
      if (rem <= 0) {
        setRunning(false);
        setTargetEndMs(null);
        if (!isBreakMode) {
          toast.success(`Focus block (${workMinutes}m) complete!`);
          void logFocusSession(workMinutes);
          setIsBreakMode(true);
          setSecondsLeft(breakMinutes * 60);
        } else {
          toast.info("Break finished! Ready for next focus block.");
          setIsBreakMode(false);
          setSecondsLeft(workMinutes * 60);
        }
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [running, targetEndMs, secondsLeft, isBreakMode, workMinutes, breakMinutes, logFocusSession]);

  function startOrPauseTimer() {
    if (running) {
      setRunning(false);
      setTargetEndMs(null);
    } else {
      setTargetEndMs(Date.now() + secondsLeft * 1000);
      setRunning(true);
    }
  }

  function openNewTaskModal() {
    setEditingTask(null);
    setTitle("");
    setPriority("medium");
    setDueAt("");
    setProjectId("");
    setRecurrence("");
    setSubtaskText("");
    setTaskModal(true);
  }

  function openEditTaskModal(task: TaskItem) {
    setEditingTask(task);
    setTitle(task.title);
    setPriority(task.priority);
    setDueAt(task.due_at ? task.due_at.slice(0, 10) : "");
    setProjectId(task.project_id || "");
    setRecurrence(task.recurrence_rule || "");
    setSubtaskText((task.subtasks || []).map((s) => s.title).join("\n"));
    setTaskModal(true);
  }

  async function handleSaveTask(e: React.FormEvent) {
    e.preventDefault();
    const parsedSubtasks = subtaskText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s, idx) => ({
        id: editingTask?.subtasks?.[idx]?.id ?? crypto.randomUUID(),
        title: s,
        done: editingTask?.subtasks?.[idx]?.done ?? false,
      }));

    const res = await fetch("/api/time", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        editingTask
          ? {
              kind: "update_task",
              id: editingTask.id,
              title,
              priority,
              due_at: dueAt ? zonedDateTimeToUtcIso(dueAt, "18:00", timezone) : null,
              subtasks: parsedSubtasks,
            }
          : {
              kind: "task",
              title,
              priority,
              project_id: projectId || null,
              due_at: dueAt ? zonedDateTimeToUtcIso(dueAt, "18:00", timezone) : null,
              recurrence_rule: recurrence || null,
              subtasks: parsedSubtasks,
            }
      ),
    });
    if (res.ok) {
      toast.success(editingTask ? "Task updated" : "Task created");
      setTaskModal(false);
      void loadTime();
    }
  }

  async function handleMoveTask(id: string, status: TaskItem["status"]) {
    const res = await fetch("/api/time", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "update_task", id, status }),
    });
    if (res.ok) void loadTime();
  }

  async function handleDeleteTask(id: string) {
    const res = await fetch("/api/time", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "update_task", id, delete: true }),
    });
    if (res.ok) {
      toast.success("Task deleted");
      void loadTime();
    }
  }

  async function handleToggleSubtask(task: TaskItem, subId: string) {
    const next = (task.subtasks || []).map((s) =>
      s.id === subId ? { ...s, done: !s.done } : s
    );
    await fetch("/api/time", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "update_task", id: task.id, subtasks: next }),
    });
    void loadTime();
  }

  async function handleToggleMilestone(projId: string, milestoneId: string) {
    await fetch("/api/time", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "toggle_milestone", project_id: projId, milestone_id: milestoneId }),
    });
    void loadTime();
  }

  function openNewEventModal() {
    setEditingEvent(null);
    setEvTitle("");
    setEvStart("");
    setEvEnd("");
    setEvCat("study");
    setEvLocation("");
    setEventModal(true);
  }

  function openEditEventModal(ev: CalendarEvent) {
    setEditingEvent(ev);
    setEvTitle(ev.title);
    setEvStart(toDateTimeLocalInput(ev.start_at, timezone));
    setEvEnd(toDateTimeLocalInput(ev.end_at, timezone));
    setEvCat(ev.category);
    setEvLocation(ev.location);
    setEventModal(true);
  }

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    const milestones = projMilestonesText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((mTitle) => ({ id: crypto.randomUUID(), title: mTitle, done: false }));
    const res = await fetch("/api/time", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "project",
        name: projName,
        description: projDesc,
        domain: projDomain,
        milestones,
      }),
    });
    if (res.ok) {
      toast.success("Project & milestones created");
      setProjectModal(false);
      setProjName("");
      setProjDesc("");
      setProjMilestonesText("");
      void loadTime();
    }
  }

  async function handleSaveEvent(e: React.FormEvent) {
    e.preventDefault();
    const toTzIso = (val: string) => {
      const [d, t] = val.split("T");
      return d ? zonedDateTimeToUtcIso(d, t || "09:00", timezone) : new Date().toISOString();
    };
    const startIso = toTzIso(evStart);
    const endIso = toTzIso(evEnd);
    const res = await fetch("/api/time", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        editingEvent
          ? {
              kind: "update_event",
              id: editingEvent.id,
              scope: eventScope,
              title: evTitle,
              start_at: startIso,
              end_at: endIso,
              category: evCat,
              location: evLocation,
            }
          : {
              kind: "event",
              title: evTitle,
              start_at: startIso,
              end_at: endIso,
              category: evCat,
              location: evLocation,
            }
      ),
    });
    const json = await res.json();
    if (!json.ok) {
      toast.error(json.error?.message || "Invalid event time");
      return;
    }
    if (json.data.conflicts?.length > 0) {
      toast.warning(
        `Overlap detected with "${json.data.conflicts[0].title}". Consider shifting by 1 hour.`
      );
    } else {
      toast.success(editingEvent ? "Event updated" : "Calendar event scheduled");
    }
    setEventModal(false);
    void loadTime();
  }

  async function handleDeleteEvent(id: string) {
    const res = await fetch("/api/time", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "update_event", id, delete: true }),
    });
    if (res.ok) {
      toast.success("Event removed");
      void loadTime();
    }
  }

  function shiftAnchor(dir: -1 | 1) {
    const next = new Date(anchorDate);
    if (calendarScope === "daily") next.setDate(next.getDate() + dir);
    else if (calendarScope === "weekly") next.setDate(next.getDate() + dir * 7);
    else next.setMonth(next.getMonth() + dir);
    setAnchorDate(next);
  }

  if (loading) return <Skeleton className="h-72" />;

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const ss = String(secondsLeft % 60).padStart(2, "0");
  const totalFocusMinutes = focusSessions.reduce((acc, s) => acc + s.duration_minutes, 0);
  const nowMs = Date.now();

  // Chronological sorting + conflict detection + overlay + category + upcoming-only filters
  const sortedEvents = [...events]
    .filter((ev) => {
      if (calendarOverlay === "academic" && ev.source !== "smart_import") return false;
      if (calendarOverlay === "personal" && ev.source === "smart_import") return false;
      if (categoryFilter !== "all" && ev.category !== categoryFilter) return false;
      if (upcomingOnly && new Date(ev.end_at).getTime() < nowMs) return false;
      return true;
    })
    .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());

  const activeForConflicts = events.filter((e) => !e.is_cancelled && !e.all_day);
  const conflictIds = new Set<string>();
  let overlappingPairCount = 0;
  const recurringConflictSeries = new Set<string>();
  for (let i = 0; i < activeForConflicts.length; i += 1) {
    for (let j = i + 1; j < activeForConflicts.length; j += 1) {
      const s1 = new Date(activeForConflicts[i].start_at).getTime();
      const e1 = new Date(activeForConflicts[i].end_at).getTime();
      const s2 = new Date(activeForConflicts[j].start_at).getTime();
      const e2 = new Date(activeForConflicts[j].end_at).getTime();
      if (Number.isFinite(s1) && Number.isFinite(e1) && Number.isFinite(s2) && Number.isFinite(e2) && s1 < e2 && e1 > s2) {
        conflictIds.add(activeForConflicts[i].id);
        conflictIds.add(activeForConflicts[j].id);
        overlappingPairCount += 1;
        const k1 = activeForConflicts[i].timetable_slot_key || activeForConflicts[i].id;
        const k2 = activeForConflicts[j].timetable_slot_key || activeForConflicts[j].id;
        recurringConflictSeries.add([k1, k2].sort().join("<>"));
      }
    }
  }

  // Monthly calendar grid computation
  const gridYear = anchorDate.getFullYear();
  const gridMonth = anchorDate.getMonth();
  const firstDayOffset = new Date(gridYear, gridMonth, 1).getDay();
  const daysInMonth = new Date(gridYear, gridMonth + 1, 0).getDate();
  const monthGridCells = Array.from({ length: firstDayOffset + daysInMonth }, (_, idx) => {
    if (idx < firstDayOffset) return null;
    const dayNum = idx - firstDayOffset + 1;
    const dateKey = `${gridYear}-${String(gridMonth + 1).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
    return { dayNum, dateKey };
  });

  // Week days for weekly view
  const startOfWeek = new Date(anchorDate);
  startOfWeek.setDate(anchorDate.getDate() - anchorDate.getDay());
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(startOfWeek);
    d.setDate(startOfWeek.getDate() + i);
    return {
      label: d.toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" }),
      dateKey: formatDateKeyInTz(d, timezone),
    };
  });

  const dailyKey = formatDateKeyInTz(anchorDate, timezone);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">TimeOS</h1>
          <p className="text-xs text-muted-foreground">
            Draggable Kanban, interactive calendar ({timezone}), project milestones &amp; persistent Pomodoro
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" asChild>
            <a href="/api/time/ics">Export .ics</a>
          </Button>
          <Button size="sm" variant="outline" onClick={openNewEventModal}>
            <Calendar className="h-3.5 w-3.5" /> Add Event
          </Button>
          <Button size="sm" onClick={openNewTaskModal}>
            <Plus className="h-3.5 w-3.5" /> Add Task
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-border pb-2">
        {[
          { id: "kanban", label: "Tasks & Kanban", icon: FolderKanban },
          { id: "calendar", label: "Interactive Calendar", icon: Calendar },
          { id: "planner", label: "AI Daily Planner", icon: Play },
          { id: "focus", label: "Pomodoro & Focus", icon: Clock },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
              tab === t.id ? "bg-indigo-600 text-white" : "bg-muted text-muted-foreground"
            }`}
          >
            <t.icon className="h-3.5 w-3.5" />
            {t.label}
          </button>
        ))}
      </div>

      {tab === "kanban" && (
        <div className="space-y-6">
          <div className="grid gap-4 md:grid-cols-4">
            {(["todo", "in_progress", "blocked", "done"] as const).map((col) => {
              const colTasks = tasks
                .filter((t) => t.status === col)
                .sort((a, b) => {
                  const da = a.due_at ? new Date(a.due_at).getTime() : Number.MAX_SAFE_INTEGER;
                  const db = b.due_at ? new Date(b.due_at).getTime() : Number.MAX_SAFE_INTEGER;
                  return da - db;
                });
              return (
                <Card
                  key={col}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (draggedTaskId) {
                      void handleMoveTask(draggedTaskId, col);
                      setDraggedTaskId(null);
                    }
                  }}
                >
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center justify-between text-xs uppercase tracking-wider text-muted-foreground">
                      <span>{col.replace("_", " ")}</span>
                      <Badge variant="secondary">{colTasks.length}</Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2.5 min-h-[120px]">
                    {colTasks.length === 0 ? (
                      <p className="py-4 text-center text-xs text-muted-foreground">
                        Drop task here
                      </p>
                    ) : (
                      colTasks.map((t) => {
                        const isOverdue =
                          t.status !== "done" &&
                          Boolean(t.due_at && new Date(t.due_at).getTime() < nowMs);
                        return (
                          <div
                            key={t.id}
                            draggable
                            onDragStart={() => setDraggedTaskId(t.id)}
                            className={`cursor-grab rounded-lg border bg-background p-3 space-y-2 ${
                              highlightedTaskId === t.id
                                ? "border-indigo-500 ring-1 ring-indigo-500"
                                : "border-border"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-xs font-medium">{t.title}</span>
                              <div className="flex items-center gap-1">
                                <Badge variant={t.priority === "urgent" ? "destructive" : "secondary"}>
                                  {t.priority}
                                </Badge>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              {t.due_at && (
                                <span className={isOverdue ? "text-red-500 font-medium" : "text-muted-foreground"}>
                                  {isOverdue ? "Overdue: " : "Due "}
                                  {formatRelativeDate(t.due_at, timezone, locale)}
                                </span>
                              )}
                              {t.recurrence_rule && (
                                <Badge variant="outline" className="text-[10px]">
                                  {t.recurrence_rule}
                                </Badge>
                              )}
                            </div>

                            {t.subtasks && t.subtasks.length > 0 && (
                              <div className="space-y-1 border-t border-border pt-1.5">
                                {t.subtasks.map((st) => (
                                  <label
                                    key={st.id}
                                    className="flex items-center gap-1.5 text-[11px] cursor-pointer"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={st.done}
                                      onChange={() => void handleToggleSubtask(t, st.id)}
                                    />
                                    <span className={st.done ? "line-through text-muted-foreground" : ""}>
                                      {st.title}
                                    </span>
                                  </label>
                                ))}
                              </div>
                            )}

                            <div className="flex items-center gap-1.5">
                              <Select
                                value={t.status}
                                onChange={(e) =>
                                  void handleMoveTask(t.id, e.target.value as TaskItem["status"])
                                }
                                className="h-7 text-xs flex-1"
                                aria-label={`Change status for ${t.title}`}
                              >
                                <option value="todo">To Do</option>
                                <option value="in_progress">In Progress</option>
                                <option value="blocked">Blocked</option>
                                <option value="done">Done</option>
                              </Select>
                              <Button
                                size="icon"
                                variant="ghost"
                                aria-label={`Edit task ${t.title}`}
                                onClick={() => openEditTaskModal(t)}
                                className="h-7 w-7"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                aria-label={`Delete task ${t.title}`}
                                onClick={() => void handleDeleteTask(t.id)}
                                className="h-7 w-7"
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
              );
            })}
          </div>

          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>Projects &amp; Milestones</CardTitle>
              <Button size="sm" variant="outline" onClick={() => setProjectModal(true)}>
                <Plus className="h-3.5 w-3.5" /> New Project
              </Button>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {projects.map((p) => (
                <div key={p.id} className="rounded-lg border border-border p-3 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{p.name}</span>
                    <Badge variant="outline">{p.domain}</Badge>
                  </div>
                  <p className="text-muted-foreground">{p.description}</p>
                  {p.milestones && p.milestones.length > 0 && (
                    <div className="space-y-1 border-t border-border pt-2">
                      {p.milestones.map((m) => (
                        <label key={m.id} className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={m.done}
                            onChange={() => void handleToggleMilestone(p.id, m.id)}
                          />
                          <span className={m.done ? "line-through text-muted-foreground" : ""}>
                            {m.title}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "calendar" && (
        <div className="space-y-4">
          <Card>
            <CardHeader className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>
                  {anchorDate.toLocaleDateString(locale, { month: "long", year: "numeric" })}
                </CardTitle>
                <CardDescription>
                  {conflictIds.size > 0
                    ? `${conflictIds.size} conflicting event(s) • ${overlappingPairCount} overlap pair(s) • ${recurringConflictSeries.size} recurring series conflict(s).`
                    : "Chronologically ordered with conflict detection (adjacent slots allowed)."}
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="icon" variant="outline" aria-label="Previous period" onClick={() => shiftAnchor(-1)}>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button size="sm" variant="outline" onClick={() => setAnchorDate(new Date())}>
                  Today
                </Button>
                <Button size="icon" variant="outline" aria-label="Next period" onClick={() => shiftAnchor(1)}>
                  <ChevronRight className="h-4 w-4" />
                </Button>
                {(["daily", "weekly", "monthly"] as const).map((s) => (
                  <Button
                    key={s}
                    size="sm"
                    variant={calendarScope === s ? "default" : "outline"}
                    onClick={() => setCalendarScope(s)}
                    className="capitalize"
                  >
                    {s}
                  </Button>
                ))}
                <Select
                  aria-label="Timetable Overlay Filter"
                  value={calendarOverlay}
                  onChange={(e) => setCalendarOverlay(e.target.value as typeof calendarOverlay)}
                  className="h-8 w-40 text-xs"
                >
                  <option value="all">All + Timetable Overlay</option>
                  <option value="academic">Academic Classes Only</option>
                  <option value="personal">Personal Events Only</option>
                </Select>
                <Select
                  aria-label="Calendar Category Filter"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="h-8 w-32 text-xs"
                >
                  <option value="all">All Categories</option>
                  <option value="study">Study / Class</option>
                  <option value="exam">Exam</option>
                  <option value="deadline">Deadline</option>
                  <option value="interview">Interview</option>
                  <option value="travel">Travel</option>
                  <option value="general">General</option>
                </Select>
                <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={upcomingOnly}
                    onChange={(e) => setUpcomingOnly(e.target.checked)}
                  />
                  <span>Upcoming only</span>
                </label>
              </div>
            </CardHeader>

            <CardContent>
              {calendarScope === "monthly" && (
                <div className="overflow-x-auto pb-1">
                  <div className="grid min-w-[640px] grid-cols-7 gap-1 text-xs">
                    {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                      <div key={d} className="p-1.5 text-center font-semibold text-muted-foreground">
                        {d}
                      </div>
                    ))}
                    {monthGridCells.map((cell, i) => {
                      if (!cell) {
                        return <div key={`empty-${i}`} className="min-h-[76px] rounded border border-border/40 bg-muted/20" />;
                      }
                      const dayEvents = sortedEvents.filter(
                        (ev) => formatDateKeyInTz(ev.start_at, timezone) === cell.dateKey
                      );
                      return (
                        <div
                          key={cell.dateKey}
                          className="min-h-[76px] rounded border border-border p-1.5 space-y-1 bg-card"
                        >
                          <div className="font-mono text-[11px] font-semibold">{cell.dayNum}</div>
                          {dayEvents.map((ev) => (
                            <button
                              key={ev.id}
                              type="button"
                              onClick={() => openEditEventModal(ev)}
                              className={`block w-full truncate rounded px-1 py-0.5 text-left text-[10px] ${
                                conflictIds.has(ev.id)
                                  ? "bg-amber-500/20 text-amber-800 dark:text-amber-300"
                                  : ev.source === "smart_import"
                                    ? "border-l-2 border-emerald-500 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200"
                                    : "bg-primary/15 text-primary"
                              }`}
                            >
                              {formatTimeInTz(ev.start_at, timezone, locale)} {ev.source === "smart_import" ? "[Class] " : ""}{ev.title}
                            </button>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {calendarScope === "weekly" && (
                <div className="grid gap-2 md:grid-cols-7">
                  {weekDays.map((wd) => {
                    const dayEvents = sortedEvents.filter(
                      (ev) => formatDateKeyInTz(ev.start_at, timezone) === wd.dateKey
                    );
                    return (
                      <div key={wd.dateKey} className="rounded-lg border border-border p-2 space-y-2 min-h-[140px]">
                        <div className="text-xs font-semibold border-b border-border pb-1">{wd.label}</div>
                        {dayEvents.length === 0 ? (
                          <p className="text-[11px] text-muted-foreground">Free</p>
                        ) : (
                          dayEvents.map((ev) => (
                            <button
                              key={ev.id}
                              type="button"
                              onClick={() => openEditEventModal(ev)}
                              className="block w-full rounded border border-border bg-muted/40 p-1.5 text-left text-[11px] hover:bg-muted"
                            >
                              <div className="font-medium truncate">{ev.title}</div>
                              <div className="text-muted-foreground">
                                {formatTimeInTz(ev.start_at, timezone, locale)}
                              </div>
                            </button>
                          ))
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {calendarScope === "daily" && (
                <div className="space-y-2">
                  {sortedEvents.filter((ev) => formatDateKeyInTz(ev.start_at, timezone) === dailyKey).length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      No events scheduled for {dailyKey}.
                    </p>
                  ) : (
                    sortedEvents
                      .filter((ev) => formatDateKeyInTz(ev.start_at, timezone) === dailyKey)
                      .map((ev) => (
                        <div key={ev.id} className="flex items-center justify-between rounded-lg border border-border p-3 text-xs">
                          <div>
                            <div className="flex items-center gap-1.5 font-semibold">
                              <span>{ev.title}</span>
                              {ev.source === "smart_import" && (
                                <Badge variant="secondary" className="text-[10px]">
                                  Imported Class
                                </Badge>
                              )}
                            </div>
                            <div className="text-muted-foreground">
                              {formatDateTimeInTz(ev.start_at, timezone, locale)}
                            </div>
                          </div>
                          <Button size="sm" variant="outline" onClick={() => openEditEventModal(ev)}>
                            Edit
                          </Button>
                        </div>
                      ))
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Chronological Event List */}
          <Card>
            <CardHeader>
              <CardTitle>All Scheduled Events (Chronological • {timezone})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {sortedEvents.map((ev) => (
                <div
                  key={ev.id}
                  className={`flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between ${
                    highlightedEventId === ev.id ? "border-indigo-500 bg-indigo-500/5" : "border-border"
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium">{ev.title}</span>
                      <Badge variant="secondary">{ev.category}</Badge>
                      {conflictIds.has(ev.id) && (
                        <Badge variant="warning">
                          <AlertTriangle className="mr-1 h-3 w-3" /> Conflict
                        </Badge>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {formatDateTimeInTz(ev.start_at, timezone, locale)} –{" "}
                      {formatTimeInTz(ev.end_at, timezone, locale)}
                      {ev.location ? ` • ${ev.location}` : ""}
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <Button size="sm" variant="outline" onClick={() => openEditEventModal(ev)}>
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Delete event ${ev.title}`}
                      onClick={() => void handleDeleteEvent(ev.id)}
                    >
                      <Trash2 className="h-4 w-4 text-muted-foreground hover:text-red-500" />
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "focus" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Configurable Pomodoro Timer</CardTitle>
              <CardDescription>
                Timer continues accurately across page navigation ({isBreakMode ? "Break Mode" : "Focus Mode"})
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col items-center space-y-5 py-6">
              <div className="font-mono text-5xl font-bold tracking-tight">
                {mm}:{ss}
              </div>

              <div className="grid grid-cols-2 gap-3 w-full max-w-sm text-xs">
                <div>
                  <label htmlFor="pomo-work-mins" className="text-muted-foreground">Focus (min)</label>
                  <Input
                    id="pomo-work-mins"
                    type="number"
                    min={5}
                    max={120}
                    value={workMinutes}
                    onChange={(e) => {
                      const val = Math.max(5, Number(e.target.value));
                      setWorkMinutes(val);
                      if (!running && !isBreakMode) setSecondsLeft(val * 60);
                    }}
                  />
                </div>
                <div>
                  <label htmlFor="pomo-break-mins" className="text-muted-foreground">Break (min)</label>
                  <Input
                    id="pomo-break-mins"
                    type="number"
                    min={1}
                    max={60}
                    value={breakMinutes}
                    onChange={(e) => {
                      const val = Math.max(1, Number(e.target.value));
                      setBreakMinutes(val);
                      if (!running && isBreakMode) setSecondsLeft(val * 60);
                    }}
                  />
                </div>
              </div>

              <Select
                aria-label="Select task for focus session"
                value={focusTaskId}
                onChange={(e) => setFocusTaskId(e.target.value)}
                className="max-w-sm"
              >
                <option value="">General Focus Block</option>
                {tasks
                  .filter((t) => t.status !== "done")
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
              </Select>
              <div className="flex flex-wrap gap-2">
                <Button onClick={startOrPauseTimer}>
                  {running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                  {running ? "Pause" : "Start"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setRunning(false);
                    setTargetEndMs(null);
                    setIsBreakMode(false);
                    setSecondsLeft(workMinutes * 60);
                  }}
                >
                  <RotateCcw className="h-4 w-4" /> Reset
                </Button>
                <Button variant="secondary" onClick={() => void logFocusSession(workMinutes)}>
                  <CheckCircle2 className="h-4 w-4" /> Log {workMinutes}m Now
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Focus Session History</CardTitle>
              <CardDescription>Total logged deep work: {totalFocusMinutes} minutes</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {focusSessions.map((fs) => (
                <div
                  key={fs.id}
                  className="flex items-center justify-between rounded-lg border border-border p-3 text-xs"
                >
                  <div>
                    <div className="font-medium capitalize">{fs.mode.replace("_", " ")}</div>
                    <div className="text-muted-foreground">{fs.notes || "Focus block"}</div>
                  </div>
                  <Badge>{fs.duration_minutes} min</Badge>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "planner" && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Smart Day &amp; Week Planner (Conflict-Free Time Blocking)</CardTitle>
              <CardDescription>
                Schedules pending and overdue tasks around your classes, exams, and interviews ({timezone}) — always staged for your approval
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={plannerBusy}
                onClick={async () => {
                  setPlannerBusy(true);
                  try {
                    const res = await fetch("/api/planner", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ action: "daily_plan", stageApproval: false }),
                    });
                    const json = await res.json();
                    if (json.ok) {
                      setPlannerMode("daily_plan");
                      setDailyPlanBlocks(json.data.suggestedBlocks || []);
                      toast.success("Generated conflict-free daily schedule preview");
                    }
                  } finally {
                    setPlannerBusy(false);
                  }
                }}
              >
                Generate Today&apos;s Plan
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={plannerBusy}
                onClick={async () => {
                  setPlannerBusy(true);
                  try {
                    const res = await fetch("/api/planner", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ action: "weekly_plan", stageApproval: false }),
                    });
                    const json = await res.json();
                    if (json.ok) {
                      setPlannerMode("weekly_plan");
                      setDailyPlanBlocks(json.data.suggestedBlocks || []);
                      toast.success("Generated weekly focus plan preview");
                    }
                  } finally {
                    setPlannerBusy(false);
                  }
                }}
              >
                Plan My Week
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={plannerBusy}
                onClick={async () => {
                  setPlannerBusy(true);
                  try {
                    const res = await fetch("/api/planner", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ action: "reschedule_overdue", stageApproval: false }),
                    });
                    const json = await res.json();
                    if (json.ok) {
                      setPlannerMode("reschedule_overdue");
                      setDailyPlanBlocks(json.data.suggestedBlocks || []);
                      toast.success("Generated catch-up plan for overdue tasks");
                    }
                  } finally {
                    setPlannerBusy(false);
                  }
                }}
              >
                Reschedule Overdue
              </Button>
              {dailyPlanBlocks.length > 0 && (
                <Button
                  size="sm"
                  disabled={plannerBusy}
                  onClick={async () => {
                    setPlannerBusy(true);
                    try {
                      const res = await fetch("/api/planner", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: plannerMode, stageApproval: true }),
                      });
                      const json = await res.json();
                      if (json.ok && json.data.approval) {
                        toast.success("Schedule staged in Inbox for your explicit approval!");
                      }
                    } finally {
                      setPlannerBusy(false);
                    }
                  }}
                >
                  Stage to Inbox for Approval
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {dailyPlanBlocks.length === 0 ? (
              <p className="text-muted-foreground py-4 text-center">
                Click &ldquo;Generate Today&apos;s Plan&rdquo; to find open focus slots around your calendar.
              </p>
            ) : (
              dailyPlanBlocks.map((b, i) => (
                <div key={i} className="flex items-center justify-between rounded-xl border border-border p-3">
                  <div>
                    <div className="font-semibold">{b.title}</div>
                    <div className="text-muted-foreground">
                      {formatTimeInTz(b.start_at, timezone)} – {formatTimeInTz(b.end_at, timezone)} • {b.reason}
                    </div>
                  </div>
                  <Badge variant="outline">{b.location}</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {/* Add / Edit Task Modal */}
      <Dialog open={taskModal} onOpenChange={setTaskModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editingTask ? "Edit Task" : "Create Task"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveTask} className="space-y-3">
            <div>
              <label htmlFor="task-title" className="text-xs font-medium">Task Title</label>
              <Input
                id="task-title"
                placeholder="Task title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="task-priority" className="text-xs font-medium">Priority</label>
                <Select
                  id="task-priority"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as typeof priority)}
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </Select>
              </div>
              <div>
                <label htmlFor="task-due" className="text-xs font-medium">Due Date</label>
                <Input id="task-due" type="date" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
              </div>
            </div>
            {!editingTask && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="task-project" className="text-xs font-medium">Project</label>
                  <Select id="task-project" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                    <option value="">No Project</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <label htmlFor="task-recurrence" className="text-xs font-medium">Recurrence</label>
                  <Select id="task-recurrence" value={recurrence} onChange={(e) => setRecurrence(e.target.value)}>
                    <option value="">One-time</option>
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                  </Select>
                </div>
              </div>
            )}
            <div>
              <label htmlFor="task-subtasks" className="text-xs font-medium">Subtasks (one per line)</label>
              <textarea
                id="task-subtasks"
                rows={3}
                value={subtaskText}
                onChange={(e) => setSubtaskText(e.target.value)}
                placeholder="Subtask 1&#10;Subtask 2"
                className="flex w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
              />
            </div>
            <Button type="submit" className="w-full">
              {editingTask ? "Update Task" : "Save Task"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add / Edit Event Modal */}
      <Dialog open={eventModal} onOpenChange={setEventModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editingEvent ? "Edit Event" : "Schedule Calendar Event"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveEvent} className="space-y-3">
            {editingEvent?.timetable_slot_key && (
              <div>
                <label htmlFor="ev-scope" className="text-xs font-medium">Series Update Scope</label>
                <Select
                  id="ev-scope"
                  value={eventScope}
                  onChange={(e) => setEventScope(e.target.value as "single" | "future" | "series")}
                >
                  <option value="single">This occurrence only</option>
                  <option value="future">This &amp; future occurrences</option>
                  <option value="series">Entire recurring series</option>
                </Select>
              </div>
            )}
            <div>
              <label htmlFor="ev-title" className="text-xs font-medium">Event Title</label>
              <Input
                id="ev-title"
                placeholder="Event title"
                value={evTitle}
                onChange={(e) => setEvTitle(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="ev-start" className="text-xs font-medium">Start</label>
                <Input
                  id="ev-start"
                  type="datetime-local"
                  value={evStart}
                  onChange={(e) => setEvStart(e.target.value)}
                  required
                />
              </div>
              <div>
                <label htmlFor="ev-end" className="text-xs font-medium">End</label>
                <Input
                  id="ev-end"
                  type="datetime-local"
                  value={evEnd}
                  onChange={(e) => setEvEnd(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="ev-cat" className="text-xs font-medium">Category</label>
                <Select
                  id="ev-cat"
                  value={evCat}
                  onChange={(e) => setEvCat(e.target.value as CalendarEvent["category"])}
                >
                  <option value="study">Study</option>
                  <option value="exam">Exam</option>
                  <option value="deadline">Deadline</option>
                  <option value="interview">Interview</option>
                  <option value="travel">Travel</option>
                  <option value="general">General</option>
                </Select>
              </div>
              <div>
                <label htmlFor="ev-loc" className="text-xs font-medium">Location / Link</label>
                <Input
                  id="ev-loc"
                  placeholder="Location / link"
                  value={evLocation}
                  onChange={(e) => setEvLocation(e.target.value)}
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" className="flex-1">
                {editingEvent ? "Save / Reschedule" : "Save Event"}
              </Button>
              {editingEvent && (
                <Button
                  type="button"
                  variant="destructive"
                  onClick={async () => {
                    const res = await fetch("/api/time", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        kind: "update_event",
                        id: editingEvent.id,
                        scope: eventScope,
                        is_cancelled: !editingEvent.is_cancelled,
                      }),
                    });
                    if (res.ok) {
                      toast.success(editingEvent.is_cancelled ? "Class restored" : "Class cancelled");
                      setEventModal(false);
                      void loadTime();
                    }
                  }}
                >
                  {editingEvent.is_cancelled ? "Restore" : "Cancel Class"}
                </Button>
              )}
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create Project Modal */}
      <Dialog open={projectModal} onOpenChange={setProjectModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Create Project &amp; Milestones</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateProject} className="space-y-3">
            <div>
              <label htmlFor="proj-name" className="text-xs font-medium">Project Name</label>
              <Input
                id="proj-name"
                placeholder="e.g. Cloud Architecture Capstone"
                value={projName}
                onChange={(e) => setProjName(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="proj-desc" className="text-xs font-medium">Description</label>
              <Input
                id="proj-desc"
                placeholder="Scope, goals, or deliverables"
                value={projDesc}
                onChange={(e) => setProjDesc(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="proj-domain" className="text-xs font-medium">Domain</label>
              <Select
                id="proj-domain"
                value={projDomain}
                onChange={(e) => setProjDomain(e.target.value as Project["domain"])}
              >
                <option value="general">General</option>
                <option value="academic">Academic</option>
                <option value="career">Career</option>
                <option value="finance">Finance</option>
                <option value="personal">Personal</option>
              </Select>
            </div>
            <div>
              <label htmlFor="proj-milestones" className="text-xs font-medium">Milestones (one per line)</label>
              <textarea
                id="proj-milestones"
                rows={3}
                value={projMilestonesText}
                onChange={(e) => setProjMilestonesText(e.target.value)}
                placeholder="Design API schema&#10;Ship MVP&#10;Write E2E tests"
                className="flex w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
              />
            </div>
            <Button type="submit" className="w-full">
              Create Project
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function TimePage() {
  return (
    <Suspense fallback={<Skeleton className="h-72" />}>
      <TimeContent />
    </Suspense>
  );
}
