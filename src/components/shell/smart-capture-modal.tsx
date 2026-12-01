"use client";

import * as React from "react";
import { toast } from "sonner";
import { CheckCircle2, FileText, Loader2, Sparkles, Upload, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import type { ApprovalRequest } from "@/types/lifeos";

interface SmartCaptureModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCompleted?: () => void;
}

interface CaptureResponseData {
  document: { id: string; title: string; category: string };
  analysis: {
    detectedType: string;
    confidence: number;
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
  const [result, setResult] = React.useState<CaptureResponseData | null>(null);

  async function handleFileSelect(file: File) {
    setFileName(file.name);
    setMimeType(file.type || "text/plain");
    if (file.type.startsWith("image/")) {
      setOcrProgress("Running OCR on image...");
      try {
        const Tesseract = await import("tesseract.js");
        const ocr = await Tesseract.recognize(file, "eng");
        const extracted = ocr.data.text?.trim() || "";
        setText(extracted || `[Image uploaded: ${file.name}]`);
        toast.success("OCR extraction complete. Review text before analyzing.");
      } catch {
        toast.error("OCR failed on image; you can paste details manually.");
      } finally {
        setOcrProgress(null);
      }
    } else if (file.type.startsWith("text/") || file.name.endsWith(".csv") || file.name.endsWith(".md")) {
      const content = await file.text();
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
      setResult(json.data);
      toast.success("Capture analyzed! Review suggested actions below.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDecision(id: string, decision: "approve" | "reject") {
    const res = await fetch("/api/approvals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, decision }),
    });
    const json = await res.json();
    if (!json.ok) {
      toast.error(json.error?.message || "Action failed");
      return;
    }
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
    toast.success(decision === "approve" ? "Action approved and linked!" : "Suggestion dismissed.");
    onCompleted?.();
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
            LifeOS extracts structured data and awaits your approval before writing records.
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
                Images run local Tesseract OCR; text is sanitized as untrusted data.
              </span>
              <input
                type="file"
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
                <label className="text-xs font-medium text-muted-foreground">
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
                Analyze & Suggest Actions
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 p-3">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-indigo-500" />
                <span className="text-sm font-medium">{result.document.title}</span>
              </div>
              <div className="flex items-center gap-2">
                <Badge>{result.analysis.detectedType.replace(/_/g, " ")}</Badge>
                <Badge variant="secondary">
                  {Math.round(result.analysis.confidence * 100)}% match
                </Badge>
              </div>
            </div>

            {result.duplicateFlags.length > 0 && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                Potential duplicate transaction detected for{" "}
                {result.duplicateFlags.map((d) => d.actionTitle).join(", ")}. Review carefully
                before approving.
              </div>
            )}

            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Proposed Cross-Module Actions ({result.approvals.length})
              </h4>
              {result.approvals.length === 0 ? (
                <p className="rounded-lg border border-border p-3 text-xs text-muted-foreground">
                  Saved document to VaultOS. No automated actions suggested for this item.
                </p>
              ) : (
                result.approvals.map((app) => (
                  <div
                    key={app.id}
                    className="flex flex-col gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium">{app.title}</span>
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
                    </div>

                    {app.status === "pending" && (
                      <div className="flex shrink-0 items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void handleDecision(app.id, "reject")}
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Dismiss
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => void handleDecision(app.id, "approve")}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approve
                        </Button>
                      </div>
                    )}
                  </div>
                ))
              )}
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
