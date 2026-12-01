"use client";

import * as React from "react";
import { toast } from "sonner";
import { CheckCircle2, FileText, Loader2, Sparkles, Trash2, Upload, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { parseToMinorUnits } from "@/lib/utils";
import type { ApprovalRequest } from "@/types/lifeos";

interface SmartCaptureModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCompleted?: () => void;
}

interface CaptureResponseData {
  stagedOnly: boolean;
  stagedDocument: { id: string; title: string; category: string };
  analysis: {
    detectedType: string;
    confidence: number;
    fieldConfidences: Record<string, number>;
    fieldProvenance?: Record<string, "extracted" | "inferred" | "missing">;
    uncertainFields: string[];
    extractedFields: Record<string, unknown>;
  };
  approvals: ApprovalRequest[];
  duplicateFlags: Array<{ actionTitle: string; duplicateTxId: string }>;
}

export function SmartCaptureModal({
  open,
  onOpenChange,
  onCompleted,
}: SmartCaptureModalProps) {
  const [text, setText] = React.useState("");
  const [fileName, setFileName] = React.useState("pasted-capture.txt");
  const [mimeType, setMimeType] = React.useState("text/plain");
  const [ocrProgress, setOcrProgress] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [archiveDoc, setArchiveDoc] = React.useState(false);
  const [busyIds, setBusyIds] = React.useState<Record<string, boolean>>({});
  const [result, setResult] = React.useState<CaptureResponseData | null>(null);
  const [edits, setEdits] = React.useState<Record<string, { title?: string; merchant?: string; amountMajor?: string; occurredAt?: string }>>({});

  async function handleFileSelect(file: File) {
    const allowedExt = /\.(png|jpg|jpeg|webp|txt|csv|md|pdf)$/i;
    if (!allowedExt.test(file.name)) {
      toast.error("Unsupported file type. Allowed: PNG, JPEG, WebP, TXT, CSV, MD, or PDF (max 25 MB).");
      return;
    }
    if (file.size === 0) {
      toast.error("Selected file is empty or corrupt (0 bytes).");
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      toast.error("File exceeds the 25 MB limit.");
      return;
    }

    setFileName(file.name);
    setMimeType(file.type || "text/plain");
    if (file.type.startsWith("image/")) {
      setOcrProgress("Running browser-local Tesseract OCR on image...");
      try {
        const Tesseract = await import("tesseract.js");
        const ocr = await Tesseract.recognize(file, "eng");
        const extracted = ocr.data.text?.trim() || "";
        if (!extracted) {
          toast.warning("No readable text detected in image; please enter details manually.");
        } else {
          toast.success("OCR extraction complete. Review text before staging.");
        }
        setText(extracted || `[Image attached: ${file.name}]`);
      } catch {
        toast.error("OCR failed on image (corrupt image or unsupported encoding); enter details manually.");
      } finally {
        setOcrProgress(null);
      }
    } else if (file.type.startsWith("text/") || /\.(txt|csv|md)$/i.test(file.name)) {
      const content = await file.text();
      if (content.includes("\u0000")) {
        toast.error("File appears corrupted or binary. Please select a valid text/image file.");
        return;
      }
      setText(content.slice(0, 30000));
    } else {
      setText(`Uploaded document: ${file.name} (${Math.round(file.size / 1024)} KB)`);
    }
  }

  async function handleAnalyze(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/capture", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, fileName, mimeType }),
      });
      const json = await res.json();
      if (!json.ok) {
        toast.error(json.error?.message || "Failed to analyze capture.");
        return;
      }
      const data = json.data as CaptureResponseData;
      const initialEdits: typeof edits = {};
      for (const app of data.approvals) {
        const p = app.payload;
        initialEdits[app.id] = {
          title: typeof p.title === "string" ? p.title : app.title,
          merchant: typeof p.merchant === "string" ? p.merchant : undefined,
          amountMajor:
            typeof p.amount_minor === "number" ? (p.amount_minor / 100).toFixed(2) : undefined,
          occurredAt:
            typeof p.occurred_at === "string"
              ? p.occurred_at.slice(0, 10)
              : typeof p.start_at === "string"
                ? p.start_at.slice(0, 10)
                : undefined,
        };
      }
      setEdits(initialEdits);
      setResult(data);
      toast.success("Staged for review! Nothing is saved until you approve.");
      onCompleted?.();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDecision(id: string, decision: "approve" | "reject" | "discard") {
    if (busyIds[id]) return;
    setBusyIds((prev) => ({ ...prev, [id]: true }));
    try {
      const edited = edits[id];
      const editedPayload: Record<string, unknown> = {
        save_source_document: archiveDoc,
      };
      if (decision === "approve" && edited) {
        if (edited.title) editedPayload.title = edited.title;
        if (edited.merchant) editedPayload.merchant = edited.merchant;
        if (edited.amountMajor) {
          try {
            editedPayload.amount_minor = parseToMinorUnits(edited.amountMajor, "INR");
          } catch {
            toast.error("Please enter a valid monetary amount.");
            return;
          }
        }
        if (edited.occurredAt) {
          editedPayload.occurred_at = edited.occurredAt;
        }
      }

      const res = await fetch("/api/approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, decision, editedPayload }),
      });
      const json = await res.json();
      if (!json.ok) {
        toast.error(json.error?.message || "Action failed");
        return;
      }

      if (decision === "discard") {
        setResult((prev) =>
          prev ? { ...prev, approvals: prev.approvals.filter((a) => a.id !== id) } : null
        );
        toast.success("Staged capture discarded — nothing saved.");
      } else if (json.data.alreadyProcessed) {
        toast.info("Already processed.");
      } else {
        setResult((prev) =>
          prev
            ? {
                ...prev,
                approvals: prev.approvals.map((a) =>
                  a.id === id ? { ...a, status: json.data.approval.status } : a
                ),
              }
            : null
        );
        toast.success(decision === "approve" ? "Approved & saved!" : "Suggestion declined.");
      }
      onCompleted?.();
    } finally {
      setBusyIds((prev) => ({ ...prev, [id]: false }));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-indigo-500" />
            Universal Smart Capture
          </DialogTitle>
          <DialogDescription>
            Upload a receipt, UPI screenshot, flight ticket, university notice, or paste raw text.
            Captures are staged temporarily — nothing is saved to VaultOS or any module until you approve.
          </DialogDescription>
        </DialogHeader>

        {!result ? (
          <form onSubmit={handleAnalyze} className="space-y-4">
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/40 p-5 text-center hover:bg-muted/70">
              <Upload className="mb-2 h-6 w-6 text-indigo-500" />
              <span className="text-sm font-medium">
                Drop or click to attach receipt, ticket, CSV, or screenshot
              </span>
              <span className="mt-1 text-xs text-muted-foreground">
                Images run local Tesseract OCR; extracted text is sanitized against prompt injection.
              </span>
              <input
                type="file"
                aria-label="Attach capture file"
                className="sr-only"
                accept="image/*,.txt,.csv,.md,.pdf"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFileSelect(f);
                }}
              />
            </label>

            {ocrProgress && (
              <div className="flex items-center gap-2 rounded-lg bg-indigo-500/10 px-3 py-2 text-xs text-indigo-600 dark:text-indigo-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {ocrProgress}
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="capture-raw-text" className="text-xs font-medium text-muted-foreground">
                  Extracted / Pasted Content ({fileName})
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setFileName("IndiGo_Ticket_K9R2.txt");
                    setText(
                      "IndiGo E-Ticket Confirmation PNR: K9R2TX\nRoute: BLR -> BOM\nDate: 2026-12-18\nTotal Paid: INR 4850.00 via Card"
                    );
                  }}
                  className="text-xs text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  Load sample flight ticket
                </button>
              </div>
              <Textarea
                id="capture-raw-text"
                rows={5}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Paste UPI alert, flight itinerary, university exam notice, or job description..."
                required
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting || !text.trim()}>
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                Stage &amp; Preview Actions
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 p-3">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-indigo-500" />
                <span className="text-sm font-medium">{result.stagedDocument.title}</span>
                <Badge variant="outline">Staged (Unsaved)</Badge>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge>{result.analysis.detectedType.replace(/_/g, " ")}</Badge>
                <Badge variant={result.analysis.uncertainFields.length > 0 ? "warning" : "success"}>
                  {result.analysis.uncertainFields.length > 0
                    ? `${result.analysis.uncertainFields.length} field(s) need confirmation`
                    : "All primary fields extracted"}
                </Badge>
              </div>
            </div>

            {result.analysis.fieldProvenance && Object.keys(result.analysis.fieldProvenance).length > 0 && (
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {Object.entries(result.analysis.fieldProvenance).map(([field, status]) => (
                  <Badge
                    key={field}
                    variant={status === "extracted" ? "success" : status === "inferred" ? "secondary" : "warning"}
                  >
                    {field.replace(/_/g, " ")}: {status}
                  </Badge>
                ))}
              </div>
            )}

            {result.duplicateFlags.length > 0 && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                Potential duplicate transaction detected for{" "}
                {result.duplicateFlags.map((d) => d.actionTitle).join(", ")}. Review carefully
                before approving.
              </div>
            )}

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Editable Action Preview ({result.approvals.length} linked action(s))
                </h4>
                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={archiveDoc}
                    onChange={(e) => setArchiveDoc(e.target.checked)}
                  />
                  Archive original in VaultOS on approval
                </label>
              </div>
              {result.analysis.detectedType === "travel_ticket" && (
                <p className="text-[11px] text-muted-foreground rounded-md bg-muted/40 px-2.5 py-1.5">
                  One uploaded ticket creates up to 3 linked actions (TimeOS flight event, FinanceOS travel expense, TimeOS checklist) and an optional archived VaultOS document.
                </p>
              )}
              {result.approvals.map((app) => {
                const edit = edits[app.id] || {};
                const moduleLabel =
                  app.action_type === "create_transaction" || app.action_type === "create_subscription"
                    ? "FinanceOS"
                    : app.action_type === "create_calendar_event" || app.action_type === "create_task"
                      ? "TimeOS"
                      : app.action_type === "create_job_application"
                        ? "CareerOS"
                        : "VaultOS";
                return (
                  <div key={app.id} className="space-y-2 rounded-lg border border-border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="outline" className="text-[10px]">
                          {moduleLabel}
                        </Badge>
                        <span className="text-sm font-medium">{app.title}</span>
                      </div>
                      <Badge
                        variant={
                          app.status === "executed"
                            ? "success"
                            : app.status === "rejected"
                              ? "secondary"
                              : "warning"
                        }
                      >
                        {app.status}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">{app.summary}</p>

                    {app.status === "pending" && (
                      <>
                        <div className="grid gap-2 sm:grid-cols-3 pt-1">
                          {edit.merchant !== undefined && (
                            <div>
                              <label className="text-[10px] text-muted-foreground">Merchant</label>
                              <Input
                                aria-label="Edit extracted merchant"
                                value={edit.merchant}
                                onChange={(e) =>
                                  setEdits((prev) => ({
                                    ...prev,
                                    [app.id]: { ...prev[app.id], merchant: e.target.value },
                                  }))
                                }
                                className="h-8 text-xs"
                              />
                            </div>
                          )}
                          {edit.amountMajor !== undefined && (
                            <div>
                              <label className="text-[10px] text-muted-foreground">Amount</label>
                              <Input
                                aria-label="Edit extracted amount"
                                type="number"
                                step="0.01"
                                value={edit.amountMajor}
                                onChange={(e) =>
                                  setEdits((prev) => ({
                                    ...prev,
                                    [app.id]: { ...prev[app.id], amountMajor: e.target.value },
                                  }))
                                }
                                className="h-8 text-xs"
                              />
                            </div>
                          )}
                          {edit.occurredAt !== undefined && (
                            <div>
                              <label className="text-[10px] text-muted-foreground">Date</label>
                              <Input
                                aria-label="Edit extracted date"
                                type="date"
                                value={edit.occurredAt}
                                onChange={(e) =>
                                  setEdits((prev) => ({
                                    ...prev,
                                    [app.id]: { ...prev[app.id], occurredAt: e.target.value },
                                  }))
                                }
                                className="h-8 text-xs"
                              />
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap justify-end gap-2 pt-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={Boolean(busyIds[app.id])}
                            onClick={() => void handleDecision(app.id, "discard")}
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Discard
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={Boolean(busyIds[app.id])}
                            onClick={() => void handleDecision(app.id, "reject")}
                          >
                            <XCircle className="h-3.5 w-3.5" /> Reject
                          </Button>
                          <Button
                            size="sm"
                            disabled={Boolean(busyIds[app.id])}
                            onClick={() => void handleDecision(app.id, "approve")}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> Approve &amp; Save
                          </Button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex justify-between">
              <Button
                variant="outline"
                onClick={() => {
                  setResult(null);
                  setText("");
                }}
              >
                Capture Another
              </Button>
              <Button onClick={() => onOpenChange(false)}>Done</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
