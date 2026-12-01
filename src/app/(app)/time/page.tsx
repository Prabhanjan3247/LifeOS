"use client";

import * as React from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  FolderKanban,
  Pause,
  Play,
  Plus,
  RotateCcw,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { formatRelativeDate } from "@/lib/utils";
import type { CalendarEvent, FocusSession, Project, TaskItem } from "@/types/lifeos";

export default function TimePage() {
  const [projects, setProjects] = React.useState<Project[]>([]);
  const [tasks, setTasks] = React.useState<TaskItem[]>([]);
  const [events, setEvents] = React.useState<CalendarEvent[]>([]);
  const [focusSessions, setFocusSessions] = React.useState<FocusSession[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [tab, setTab] = React.useState<"kanban" | "calendar" | "focus">("kanban");
  const [calendarScope, setCalendarScope] = React.useState<"daily" | "weekly" | "monthly">("weekly");

  // Modals
  const [taskModal, setTaskModal] = React.useState(false);
  const [eventModal, setEventModal] = React.useState(false);

  // Forms
  const [title, setTitle] = React.useState("");
  const [priority, setPriority] = React.useState<"low" | "medium" | "high" | "urgent">("medium");
  const [dueAt, setDueAt] = React.useState("");
  const [projectId, setProjectId] = React.useState("");

  const [evTitle, setEvTitle] = React.useState("");
  const [evStart, setEvStart] = React.useState("");
  const [evEnd, setEvEnd] = React.useState("");
  const [evCat, setEvCat] = React.useState<CalendarEvent["category"]>("study");
  const [evLocation, setEvLocation] = React.useState("");

  // Pomodoro state
  const [secondsLeft, setSecondsLeft] = React.useState(25 * 60);
  const [running, setRunning] = React.useState(false);
  const [focusTaskId, setFocusTaskId] = React.useState("");

  const loadTime = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/time");
      const json = await res.json();
      if (json.ok) {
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
  }, [loadTime]);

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
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          toast.success("Pomodoro complete! Logging focus session...");
          void logFocusSession(25);
          return 25 * 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [running, logFocusSession]);

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/time", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "task",
        title,
        priority,
        project_id: projectId || null,
        due_at: dueAt ? new Date(dueAt).toISOString() : null,
      }),
    });
    if (res.ok) {
      toast.success("Task created");
      setTaskModal(false);
      setTitle("");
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

  async function handleCreateEvent(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/time", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "event",
        title: evTitle,
        start_at: evStart,
        end_at: evEnd,
        category: evCat,
        location: evLocation,
      }),
    });
    const json = await res.json();
    if (!json.ok) {
      toast.error(json.error?.message || "Invalid event time");
      return;
    }
    if (json.data.conflicts?.length > 0) {
      toast.warning(`Overlap detected with ${json.data.conflicts.length} existing event(s)!`);
    } else {
      toast.success("Calendar event scheduled");
    }
    setEventModal(false);
    setEvTitle("");
    void loadTime();
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-72" />
      </div>
    );
  }

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const ss = String(secondsLeft % 60).padStart(2, "0");
  const totalFocusMinutes = focusSessions.reduce((acc, s) => acc + s.duration_minutes, 0);

  // Conflict detection across current events
  const conflictIds = new Set<string>();
  for (let i = 0; i < events.length; i += 1) {
    for (let j = i + 1; j < events.length; j += 1) {
      const s1 = new Date(events[i].start_at).getTime();
      const e1 = new Date(events[i].end_at).getTime();
      const s2 = new Date(events[j].start_at).getTime();
      const e2 = new Date(events[j].end_at).getTime();
      if (s1 < e2 && e1 > s2) {
        conflictIds.add(events[i].id);
        conflictIds.add(events[j].id);
      }
    }
  }

  const horizonDays = calendarScope === "daily" ? 1 : calendarScope === "weekly" ? 7 : 31;
  const scopedEvents = events.filter((ev) => {
    const diffDays = (new Date(ev.start_at).getTime() - Date.now()) / 86400_000;
    return diffDays >= -1 && diffDays <= horizonDays;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">TimeOS</h1>
          <p className="text-xs text-muted-foreground">
            Kanban tasks, projects, conflict-aware calendar &amp; Pomodoro focus analytics
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setEventModal(true)}>
            <Calendar className="h-3.5 w-3.5" /> Add Event
          </Button>
          <Button size="sm" onClick={() => setTaskModal(true)}>
            <Plus className="h-3.5 w-3.5" /> Add Task
          </Button>
        </div>
      </div>

      <div className="flex gap-2 border-b border-border pb-2">
        {[
          { id: "kanban", label: "Tasks & Kanban", icon: FolderKanban },
          { id: "calendar", label: "Calendar & Conflicts", icon: Calendar },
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
              const colTasks = tasks.filter((t) => t.status === col);
              return (
                <Card key={col}>
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center justify-between text-xs uppercase tracking-wider text-muted-foreground">
                      <span>{col.replace("_", " ")}</span>
                      <Badge variant="secondary">{colTasks.length}</Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2.5">
                    {colTasks.length === 0 ? (
                      <p className="py-4 text-center text-xs text-muted-foreground">Empty</p>
                    ) : (
                      colTasks.map((t) => (
                        <div key={t.id} className="rounded-lg border border-border bg-background p-3 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-medium">{t.title}</span>
                            <Badge variant={t.priority === "urgent" ? "destructive" : "secondary"}>
                              {t.priority}
                            </Badge>
                          </div>
                          {t.due_at && (
                            <div className="text-[11px] text-muted-foreground">
                              Due {formatRelativeDate(t.due_at)}
                            </div>
                          )}
                          <Select
                            value={t.status}
                            onChange={(e) =>
                              void handleMoveTask(t.id, e.target.value as TaskItem["status"])
                            }
                            className="h-7 text-xs"
                            aria-label={`Change status for ${t.title}`}
                          >
                            <option value="todo">To Do</option>
                            <option value="in_progress">In Progress</option>
                            <option value="blocked">Blocked</option>
                            <option value="done">Done</option>
                          </Select>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Active Projects</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {projects.map((p) => (
                <div key={p.id} className="rounded-lg border border-border p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{p.name}</span>
                    <Badge variant="outline">{p.domain}</Badge>
                  </div>
                  <p className="text-muted-foreground">{p.description}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "calendar" && (
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Schedule &amp; Conflict Detection</CardTitle>
              <CardDescription>
                {conflictIds.size > 0
                  ? `${conflictIds.size} overlapping event(s) flagged.`
                  : "No scheduling conflicts detected."}
              </CardDescription>
            </div>
            <div className="flex gap-1">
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
            </div>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {scopedEvents.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                No events in this {calendarScope} window.
              </p>
            ) : (
              scopedEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="flex flex-col gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-center sm:justify-between"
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
                      {new Date(ev.start_at).toLocaleString()} — {new Date(ev.end_at).toLocaleTimeString()}
                      {ev.location ? ` • ${ev.location}` : ""}
                    </div>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {tab === "focus" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Pomodoro Focus Timer</CardTitle>
              <CardDescription>Bind a task and track deep work blocks</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col items-center space-y-5 py-6">
              <div className="font-mono text-5xl font-bold tracking-tight">
                {mm}:{ss}
              </div>
              <Select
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
              <div className="flex gap-2">
                <Button onClick={() => setRunning((r) => !r)}>
                  {running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                  {running ? "Pause" : "Start"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setRunning(false);
                    setSecondsLeft(25 * 60);
                  }}
                >
                  <RotateCcw className="h-4 w-4" /> Reset
                </Button>
                <Button variant="secondary" onClick={() => void logFocusSession(25)}>
                  <CheckCircle2 className="h-4 w-4" /> Log 25m Now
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

      {/* Add Task Modal */}
      <Dialog open={taskModal} onOpenChange={setTaskModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Create Task</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateTask} className="space-y-3">
            <Input
              placeholder="Task title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
            <div className="grid grid-cols-2 gap-2">
              <Select
                value={priority}
                onChange={(e) => setPriority(e.target.value as typeof priority)}
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </Select>
              <Input type="date" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
            </div>
            <Select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">No Project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
            <Button type="submit" className="w-full">
              Save Task
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add Event Modal */}
      <Dialog open={eventModal} onOpenChange={setEventModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Schedule Calendar Event</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateEvent} className="space-y-3">
            <Input
              placeholder="Event title"
              value={evTitle}
              onChange={(e) => setEvTitle(e.target.value)}
              required
            />
            <div className="grid grid-cols-2 gap-2">
              <Input
                type="datetime-local"
                value={evStart}
                onChange={(e) => setEvStart(e.target.value)}
                required
              />
              <Input
                type="datetime-local"
                value={evEnd}
                onChange={(e) => setEvEnd(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Select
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
              <Input
                placeholder="Location / link"
                value={evLocation}
                onChange={(e) => setEvLocation(e.target.value)}
              />
            </div>
            <Button type="submit" className="w-full">
              Save Event
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
