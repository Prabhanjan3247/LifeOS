"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/input";
import { parseToMinorUnits, toDateTimeLocalInput, zonedDateTimeToUtcIso } from "@/lib/utils";
import type { CalendarEvent } from "@/types/lifeos";

interface QuickAddModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: () => void;
}

export function QuickAddModal({ open, onOpenChange, onCreated }: QuickAddModalProps) {
  const router = useRouter();
  const [tab, setTab] = React.useState<"tx" | "task" | "event" | "note">("tx");
  const [submitting, setSubmitting] = React.useState(false);

  // Transaction fields
  const [merchant, setMerchant] = React.useState("");
  const [amount, setAmount] = React.useState("");
  const [txType, setTxType] = React.useState<"expense" | "income">("expense");

  // Task fields
  const [taskTitle, setTaskTitle] = React.useState("");
  const [priority, setPriority] = React.useState<"medium" | "high" | "urgent" | "low">("medium");
  const [dueDate, setDueDate] = React.useState(() => new Date().toISOString().slice(0, 10));

  // Event fields
  const [evTitle, setEvTitle] = React.useState("");
  const [evStart, setEvStart] = React.useState(() =>
    toDateTimeLocalInput(new Date(Date.now() + 3600_000).toISOString())
  );
  const [evEnd, setEvEnd] = React.useState(() =>
    toDateTimeLocalInput(new Date(Date.now() + 7200_000).toISOString())
  );
  const [evCategory, setEvCategory] = React.useState<CalendarEvent["category"]>("general");
  const [evLocation, setEvLocation] = React.useState("");

  // Note fields
  const [noteTitle, setNoteTitle] = React.useState("");
  const [noteBody, setNoteBody] = React.useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (tab === "tx") {
        const finRes = await fetch("/api/finance", { cache: "no-store" });
        const finJson = await finRes.json();
        const firstAccId = finJson.data?.accounts?.[0]?.id;
        if (!firstAccId) {
          toast.error("Please create an account in FinanceOS first.");
          return;
        }
        const amountMinor = parseToMinorUnits(amount, finJson.data?.currency || "INR");
        if (amountMinor <= 0) {
          toast.error("Enter a positive amount.");
          return;
        }
        const res = await fetch("/api/finance", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "transaction",
            account_id: firstAccId,
            type: txType,
            amount_minor: amountMinor,
            currency: finJson.data?.currency || "INR",
            merchant: merchant.trim(),
            payment_method: "upi",
          }),
        });
        const json = await res.json();
        if (!json.ok) {
          toast.error(json.error?.message || "Could not log transaction.");
          return;
        }
        toast.success("Transaction recorded!");
        setMerchant("");
        setAmount("");
      } else if (tab === "task") {
        const res = await fetch("/api/time", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "task",
            title: taskTitle.trim(),
            priority,
            due_at: dueDate ? zonedDateTimeToUtcIso(dueDate, "18:00", "Asia/Kolkata") : null,
          }),
        });
        const json = await res.json();
        if (!json.ok) {
          toast.error(json.error?.message || "Could not create task.");
          return;
        }
        toast.success("Task added to TimeOS!");
        setTaskTitle("");
      } else if (tab === "event") {
        if (!evStart || !evEnd || evEnd <= evStart) {
          toast.error("Event end time must be later than start time.");
          return;
        }
        const toIso = (val: string) => {
          const [d, t] = val.split("T");
          return d ? zonedDateTimeToUtcIso(d, t || "09:00", "Asia/Kolkata") : new Date().toISOString();
        };
        const res = await fetch("/api/time", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "event",
            title: evTitle.trim(),
            start_at: toIso(evStart),
            end_at: toIso(evEnd),
            category: evCategory,
            location: evLocation.trim(),
          }),
        });
        const json = await res.json();
        if (!json.ok) {
          toast.error(json.error?.message || "Could not schedule event.");
          return;
        }
        toast.success("Event added to TimeOS calendar!");
        setEvTitle("");
        setEvLocation("");
      } else {
        const res = await fetch("/api/brain", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "note",
            title: noteTitle.trim(),
            content_md: noteBody.trim(),
            folder: "Quick Notes",
          }),
        });
        const json = await res.json();
        if (!json.ok) {
          toast.error(json.error?.message || "Could not save note.");
          return;
        }
        toast.success("Note saved in BrainOS!");
        setNoteTitle("");
        setNoteBody("");
      }

      onOpenChange(false);
      onCreated?.();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("lifeos:data-updated"));
      }
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Invalid input.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-indigo-500" />
            Quick Add
          </DialogTitle>
          <DialogDescription>
            Quickly record a transaction, task, calendar event, or note from anywhere in LifeOS.
          </DialogDescription>
        </DialogHeader>

        <div className="mb-4 grid grid-cols-4 gap-1 rounded-lg bg-muted p-1" role="tablist" aria-label="Quick Add Type">
          {[
            { id: "tx", label: "Expense" },
            { id: "task", label: "Task" },
            { id: "event", label: "Event" },
            { id: "note", label: "Note" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id as "tx" | "task" | "event" | "note")}
              className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                tab === t.id
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {tab === "tx" && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="qa-tx-type" className="mb-1 block font-medium text-muted-foreground">Type</label>
                  <Select
                    id="qa-tx-type"
                    value={txType}
                    onChange={(e) => setTxType(e.target.value as "expense" | "income")}
                  >
                    <option value="expense">Expense</option>
                    <option value="income">Income</option>
                  </Select>
                </div>
                <div>
                  <label htmlFor="qa-tx-amount" className="mb-1 block font-medium text-muted-foreground">Amount</label>
                  <Input
                    id="qa-tx-amount"
                    type="number"
                    step="0.01"
                    min="0.01"
                    placeholder="250"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div>
                <label htmlFor="qa-tx-merchant" className="mb-1 block font-medium text-muted-foreground">Merchant / Source</label>
                <Input
                  id="qa-tx-merchant"
                  placeholder="e.g. Swiggy, Stipend"
                  value={merchant}
                  onChange={(e) => setMerchant(e.target.value)}
                  required
                />
              </div>
            </>
          )}

          {tab === "task" && (
            <>
              <div>
                <label htmlFor="qa-task-title" className="mb-1 block font-medium text-muted-foreground">Task Title</label>
                <Input
                  id="qa-task-title"
                  placeholder="e.g. Prepare OS lab slides"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="qa-task-priority" className="mb-1 block font-medium text-muted-foreground">Priority</label>
                  <Select
                    id="qa-task-priority"
                    value={priority}
                    onChange={(e) =>
                      setPriority(e.target.value as "low" | "medium" | "high" | "urgent")
                    }
                  >
                    <option value="low">Low Priority</option>
                    <option value="medium">Medium Priority</option>
                    <option value="high">High Priority</option>
                    <option value="urgent">Urgent</option>
                  </Select>
                </div>
                <div>
                  <label htmlFor="qa-task-due" className="mb-1 block font-medium text-muted-foreground">Due Date</label>
                  <Input
                    id="qa-task-due"
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                  />
                </div>
              </div>
            </>
          )}

          {tab === "event" && (
            <>
              <div>
                <label htmlFor="qa-ev-title" className="mb-1 block font-medium text-muted-foreground">Event Title</label>
                <Input
                  id="qa-ev-title"
                  placeholder="e.g. Project Review, Lab Extra Class"
                  value={evTitle}
                  onChange={(e) => setEvTitle(e.target.value)}
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="qa-ev-start" className="mb-1 block font-medium text-muted-foreground">Start</label>
                  <Input
                    id="qa-ev-start"
                    type="datetime-local"
                    value={evStart}
                    onChange={(e) => setEvStart(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label htmlFor="qa-ev-end" className="mb-1 block font-medium text-muted-foreground">End</label>
                  <Input
                    id="qa-ev-end"
                    type="datetime-local"
                    value={evEnd}
                    onChange={(e) => setEvEnd(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="qa-ev-cat" className="mb-1 block font-medium text-muted-foreground">Category</label>
                  <Select
                    id="qa-ev-cat"
                    value={evCategory}
                    onChange={(e) => setEvCategory(e.target.value as CalendarEvent["category"])}
                  >
                    <option value="general">General</option>
                    <option value="study">Study</option>
                    <option value="exam">Exam</option>
                    <option value="deadline">Deadline</option>
                    <option value="interview">Interview</option>
                    <option value="travel">Travel</option>
                  </Select>
                </div>
                <div>
                  <label htmlFor="qa-ev-loc" className="mb-1 block font-medium text-muted-foreground">Location</label>
                  <Input
                    id="qa-ev-loc"
                    placeholder="Room / Link"
                    value={evLocation}
                    onChange={(e) => setEvLocation(e.target.value)}
                  />
                </div>
              </div>
            </>
          )}

          {tab === "note" && (
            <>
              <div>
                <label htmlFor="qa-note-title" className="mb-1 block font-medium text-muted-foreground">Note Title</label>
                <Input
                  id="qa-note-title"
                  placeholder="Note title"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  required
                />
              </div>
              <div>
                <label htmlFor="qa-note-body" className="mb-1 block font-medium text-muted-foreground">Markdown Body</label>
                <Textarea
                  id="qa-note-body"
                  rows={4}
                  placeholder="Markdown notes..."
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                  required
                />
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
