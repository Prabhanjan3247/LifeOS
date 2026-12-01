"use client";

import * as React from "react";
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
import { parseToMinorUnits } from "@/lib/utils";

interface QuickAddModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: () => void;
}

export function QuickAddModal({ open, onOpenChange, onCreated }: QuickAddModalProps) {
  const [tab, setTab] = React.useState<"tx" | "task" | "note">("tx");
  const [submitting, setSubmitting] = React.useState(false);

  // Transaction fields
  const [merchant, setMerchant] = React.useState("");
  const [amount, setAmount] = React.useState("");
  const [txType, setTxType] = React.useState<"expense" | "income">("expense");

  // Task fields
  const [taskTitle, setTaskTitle] = React.useState("");
  const [priority, setPriority] = React.useState<"medium" | "high" | "urgent" | "low">("medium");
  const [dueDate, setDueDate] = React.useState("");

  // Note fields
  const [noteTitle, setNoteTitle] = React.useState("");
  const [noteBody, setNoteBody] = React.useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (tab === "tx") {
        const finRes = await fetch("/api/finance");
        const finJson = await finRes.json();
        const firstAccId = finJson.data?.accounts?.[0]?.id;
        if (!firstAccId) {
          toast.error("Please create an account in FinanceOS first.");
          return;
        }
        const amountMinor = parseToMinorUnits(amount, finJson.data?.currency || "INR");
        const res = await fetch("/api/finance", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "transaction",
            account_id: firstAccId,
            type: txType,
            amount_minor: amountMinor,
            currency: finJson.data?.currency || "INR",
            merchant,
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
            title: taskTitle,
            priority,
            due_at: dueDate ? new Date(dueDate).toISOString() : null,
          }),
        });
        const json = await res.json();
        if (!json.ok) {
          toast.error(json.error?.message || "Could not create task.");
          return;
        }
        toast.success("Task added to TimeOS!");
        setTaskTitle("");
        setDueDate("");
      } else {
        const res = await fetch("/api/brain", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "note",
            title: noteTitle,
            content_md: noteBody,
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
            Quickly record a transaction, task, or knowledge note from anywhere in LifeOS.
          </DialogDescription>
        </DialogHeader>

        <div className="mb-4 grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
          {[
            { id: "tx", label: "Transaction" },
            { id: "task", label: "Task" },
            { id: "note", label: "Note" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as "tx" | "task" | "note")}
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

        <form onSubmit={handleSubmit} className="space-y-3">
          {tab === "tx" && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <Select
                  value={txType}
                  onChange={(e) => setTxType(e.target.value as "expense" | "income")}
                >
                  <option value="expense">Expense</option>
                  <option value="income">Income</option>
                </Select>
                <Input
                  type="number"
                  step="0.01"
                  min="0.01"
                  placeholder="Amount (e.g. 250)"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                />
              </div>
              <Input
                placeholder="Merchant or source (e.g. Swiggy, Stipend)"
                value={merchant}
                onChange={(e) => setMerchant(e.target.value)}
                required
              />
            </>
          )}

          {tab === "task" && (
            <>
              <Input
                placeholder="Task title (e.g. Prepare OS lab slides)"
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                required
              />
              <div className="grid grid-cols-2 gap-2">
                <Select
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
                <Input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
              </div>
            </>
          )}

          {tab === "note" && (
            <>
              <Input
                placeholder="Note title"
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                required
              />
              <Textarea
                rows={4}
                placeholder="Markdown notes..."
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                required
              />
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
