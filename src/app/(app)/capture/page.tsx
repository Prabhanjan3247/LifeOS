"use client";

import * as React from "react";
import { toast } from "sonner";
import { CheckCircle2, Sparkles, Trash2, XCircle } from "lucide-react";
import { SmartCaptureModal } from "@/components/shell/smart-capture-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { parseToMinorUnits } from "@/lib/utils";
import type { ApprovalRequest } from "@/types/lifeos";

interface InboxEdit {
  title?: string;
  merchant?: string;
  amountMajor?: string;
  categoryName?: string;
  paymentMethod?: string;
  occurredDate?: string;
  location?: string;
  priority?: string;
  description?: string;
  saveSourceDocument: boolean;
}

export default function CapturePage() {
  const [approvals, setApprovals] = React.useState<ApprovalRequest[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [filterStatus, setFilterStatus] = React.useState<"all" | "pending" | "executed">("all");
  const [edits, setEdits] = React.useState<Record<string, InboxEdit>>({});
  const [busyIds, setBusyIds] = React.useState<Record<string, boolean>>({});

  const loadApprovals = React.useCallback(async () => {
    try {
      const res = await fetch("/api/approvals");
      const json = await res.json();
      if (json.ok) {
        const list = (json.data.approvals || []) as ApprovalRequest[];
        setApprovals(list);
        const nextEdits: Record<string, InboxEdit> = {};
        for (const item of list) {
          const p = item.payload;
          const dateStr =
            typeof p.occurred_at === "string" && p.occurred_at
              ? p.occurred_at.slice(0, 10)
              : typeof p.start_at === "string" && p.start_at
                ? p.start_at.slice(0, 10)
                : typeof p.due_at === "string" && p.due_at
                  ? p.due_at.slice(0, 10)
                  : "";
          nextEdits[item.id] = {
            title: typeof p.title === "string" ? p.title : item.title,
            merchant: typeof p.merchant === "string" ? p.merchant : undefined,
            amountMajor:
              typeof p.amount_minor === "number" ? (p.amount_minor / 100).toFixed(2) : undefined,
            categoryName:
              typeof p.category_name === "string" ? p.category_name : undefined,
            paymentMethod:
              typeof p.payment_method === "string" ? p.payment_method : undefined,
            occurredDate: dateStr,
            location: typeof p.location === "string" ? p.location : undefined,
            priority: typeof p.priority === "string" ? p.priority : undefined,
            description:
              typeof p.description === "string" ? p.description : item.summary,
            saveSourceDocument: p.save_source_document === true,
          };
        }
        setEdits(nextEdits);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadApprovals();
  }, [loadApprovals]);

  async function handleDecision(id: string, decision: "approve" | "reject" | "discard") {
    if (busyIds[id]) return;
    setBusyIds((prev) => ({ ...prev, [id]: true }));
    try {
      const edit = edits[id];
      const editedPayload: Record<string, unknown> = {};
      if (decision === "approve" && edit) {
        if (edit.title !== undefined) editedPayload.title = edit.title;
        if (edit.merchant !== undefined) editedPayload.merchant = edit.merchant;
        if (edit.categoryName !== undefined) editedPayload.category_name = edit.categoryName;
        if (edit.paymentMethod !== undefined) editedPayload.payment_method = edit.paymentMethod;
        if (edit.location !== undefined) editedPayload.location = edit.location;
        if (edit.priority !== undefined) editedPayload.priority = edit.priority;
        if (edit.description !== undefined) editedPayload.description = edit.description;
        editedPayload.save_source_document = edit.saveSourceDocument;

        if (edit.occurredDate) {
          editedPayload.occurred_at = `${edit.occurredDate}T12:00:00`;
        }
        if (edit.amountMajor !== undefined && edit.amountMajor !== "") {
          try {
            editedPayload.amount_minor = parseToMinorUnits(edit.amountMajor, "INR");
          } catch {
            toast.error("Invalid amount.");
            return;
          }
        }
      }
      const res = await fetch("/api/approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, decision, editedPayload }),
      });
      const json = await res.json();
      if (!json.ok) {
        toast.error(json.error?.message || "Failed to process approval");
        return;
      }
      toast.success(
        json.data.alreadyProcessed
          ? "Already processed."
          : decision === "approve"
            ? "Approved & committed cleanly!"
            : decision === "discard"
              ? "Discarded staged capture."
              : "Declined."
      );
      void loadApprovals();
    } finally {
      setBusyIds((prev) => ({ ...prev, [id]: false }));
    }
  }

  async function handleBatchApprovePending() {
    const pending = approvals.filter((a) => a.status === "pending");
    for (const item of pending) {
      await handleDecision(item.id, "approve");
    }
  }

  if (loading) return <Skeleton className="h-72" />;

  const pendingCount = approvals.filter((a) => a.status === "pending").length;
  const visibleApprovals =
    filterStatus === "all" ? approvals : approvals.filter((a) => a.status === filterStatus);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Universal Inbox &amp; Smart Capture</h1>
          <p className="text-xs text-muted-foreground">
            Review, edit missing or extracted fields, and explicitly approve staged actions from Smart Capture &amp; LifeAI.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {pendingCount > 1 && (
            <Button size="sm" variant="outline" onClick={() => void handleBatchApprovePending()}>
              <CheckCircle2 className="h-3.5 w-3.5" /> Approve All Pending ({pendingCount})
            </Button>
          )}
          <Button size="sm" onClick={() => setModalOpen(true)}>
            <Sparkles className="h-3.5 w-3.5" /> New Smart Capture
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Action Queue ({visibleApprovals.length})</CardTitle>
            <CardDescription>
              Transactional, idempotent human-in-the-loop inbox
            </CardDescription>
          </div>
          <div className="flex gap-1.5">
            {(["all", "pending", "executed"] as const).map((statusKey) => (
              <Button
                key={statusKey}
                size="sm"
                variant={filterStatus === statusKey ? "default" : "outline"}
                onClick={() => setFilterStatus(statusKey)}
                className="h-7 text-xs capitalize"
              >
                {statusKey}
              </Button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {visibleApprovals.length === 0 ? (
            <div className="py-10 text-center space-y-3">
              <p className="text-xs text-muted-foreground">
                No requests match this filter. Launch Smart Capture to analyze a ticket, receipt, or notice.
              </p>
              <Button size="sm" variant="outline" onClick={() => setModalOpen(true)}>
                Try Smart Capture
              </Button>
            </div>
          ) : (
            visibleApprovals.map((app) => {
              const edit = edits[app.id];
              const purchaseDateMissing = Boolean(app.payload.purchase_date_missing);
              const depTimeMissing = Boolean(app.payload.departure_time_missing);

              return (
                <div
                  key={app.id}
                  className="flex flex-col gap-3 rounded-xl border border-border p-4"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold">{app.title}</span>
                        <Badge variant="outline">{app.source}</Badge>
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
                        {purchaseDateMissing && app.status === "pending" && (
                          <Badge variant="warning">Purchase date missing</Badge>
                        )}
                        {depTimeMissing && app.status === "pending" && (
                          <Badge variant="warning">Departure time missing</Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">{app.summary}</p>
                    </div>

                    {app.status === "pending" && (
                      <div className="flex flex-wrap shrink-0 gap-2">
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
                          <CheckCircle2 className="h-3.5 w-3.5" /> Approve &amp; Execute
                        </Button>
                      </div>
                    )}
                  </div>

                  {app.status === "pending" && edit && (
                    <div className="space-y-2 border-t border-border pt-2.5 text-xs">
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                        {edit.merchant !== undefined ? (
                          <div>
                            <label htmlFor={`inbox-merchant-${app.id}`} className="text-[11px] text-muted-foreground">
                              Merchant
                            </label>
                            <Input
                              id={`inbox-merchant-${app.id}`}
                              value={edit.merchant}
                              onChange={(e) =>
                                setEdits((prev) => ({
                                  ...prev,
                                  [app.id]: { ...edit, merchant: e.target.value },
                                }))
                              }
                              className="h-8 text-xs"
                            />
                          </div>
                        ) : (
                          <div className="sm:col-span-2">
                            <label htmlFor={`inbox-title-${app.id}`} className="text-[11px] text-muted-foreground">
                              Title
                            </label>
                            <Input
                              id={`inbox-title-${app.id}`}
                              value={edit.title ?? ""}
                              onChange={(e) =>
                                setEdits((prev) => ({
                                  ...prev,
                                  [app.id]: { ...edit, title: e.target.value },
                                }))
                              }
                              className="h-8 text-xs"
                            />
                          </div>
                        )}

                        {edit.amountMajor !== undefined && (
                          <div>
                            <label htmlFor={`inbox-amount-${app.id}`} className="text-[11px] text-muted-foreground">
                              Amount
                            </label>
                            <Input
                              id={`inbox-amount-${app.id}`}
                              type="number"
                              step="0.01"
                              value={edit.amountMajor}
                              onChange={(e) =>
                                setEdits((prev) => ({
                                  ...prev,
                                  [app.id]: { ...edit, amountMajor: e.target.value },
                                }))
                              }
                              className="h-8 text-xs"
                            />
                          </div>
                        )}

                        <div>
                          <label htmlFor={`inbox-date-${app.id}`} className="text-[11px] text-muted-foreground">
                            {purchaseDateMissing ? "Transaction Date (Confirm)" : "Date"}
                          </label>
                          <Input
                            id={`inbox-date-${app.id}`}
                            type="date"
                            value={edit.occurredDate ?? ""}
                            onChange={(e) =>
                              setEdits((prev) => ({
                                ...prev,
                                [app.id]: { ...edit, occurredDate: e.target.value },
                              }))
                            }
                            className="h-8 text-xs"
                          />
                        </div>

                        {edit.priority !== undefined && (
                          <div>
                            <label htmlFor={`inbox-priority-${app.id}`} className="text-[11px] text-muted-foreground">
                              Priority
                            </label>
                            <Select
                              id={`inbox-priority-${app.id}`}
                              value={edit.priority}
                              onChange={(e) =>
                                setEdits((prev) => ({
                                  ...prev,
                                  [app.id]: { ...edit, priority: e.target.value },
                                }))
                              }
                              className="h-8 text-xs"
                            >
                              <option value="low">Low</option>
                              <option value="medium">Medium</option>
                              <option value="high">High</option>
                              <option value="urgent">Urgent</option>
                            </Select>
                          </div>
                        )}

                        {edit.location !== undefined && (
                          <div>
                            <label htmlFor={`inbox-location-${app.id}`} className="text-[11px] text-muted-foreground">
                              Location
                            </label>
                            <Input
                              id={`inbox-location-${app.id}`}
                              value={edit.location}
                              onChange={(e) =>
                                setEdits((prev) => ({
                                  ...prev,
                                  [app.id]: { ...edit, location: e.target.value },
                                }))
                              }
                              className="h-8 text-xs"
                            />
                          </div>
                        )}
                      </div>

                      {Boolean(app.payload.staged_document) && (
                        <label className="flex items-center gap-2 text-[11px] text-muted-foreground pt-1">
                          <input
                            type="checkbox"
                            checked={edit.saveSourceDocument}
                            onChange={(e) =>
                              setEdits((prev) => ({
                                ...prev,
                                [app.id]: { ...edit, saveSourceDocument: e.target.checked },
                              }))
                            }
                          />
                          <span>Archive source document to VaultOS (opt-in)</span>
                        </label>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      <SmartCaptureModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        onCompleted={() => void loadApprovals()}
      />
    </div>
  );
}
