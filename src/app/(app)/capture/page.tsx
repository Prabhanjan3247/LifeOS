"use client";

import * as React from "react";
import { toast } from "sonner";
import { CheckCircle2, Sparkles, Trash2, XCircle } from "lucide-react";
import { SmartCaptureModal } from "@/components/shell/smart-capture-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { parseToMinorUnits } from "@/lib/utils";
import type { ApprovalRequest } from "@/types/lifeos";

export default function CapturePage() {
  const [approvals, setApprovals] = React.useState<ApprovalRequest[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [merchantEdits, setMerchantEdits] = React.useState<Record<string, string>>({});
  const [amountEdits, setAmountEdits] = React.useState<Record<string, string>>({});
  const [busyIds, setBusyIds] = React.useState<Record<string, boolean>>({});

  const loadApprovals = React.useCallback(async () => {
    try {
      const res = await fetch("/api/approvals");
      const json = await res.json();
      if (json.ok) {
        const list = (json.data.approvals || []) as ApprovalRequest[];
        setApprovals(list);
        const mMap: Record<string, string> = {};
        const aMap: Record<string, string> = {};
        for (const item of list) {
          if (typeof item.payload.merchant === "string") mMap[item.id] = item.payload.merchant;
          if (typeof item.payload.amount_minor === "number") {
            aMap[item.id] = (item.payload.amount_minor / 100).toFixed(2);
          }
        }
        setMerchantEdits(mMap);
        setAmountEdits(aMap);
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
      const editedPayload: Record<string, unknown> = {};
      if (decision === "approve") {
        if (merchantEdits[id]) editedPayload.merchant = merchantEdits[id];
        if (amountEdits[id]) {
          try {
            editedPayload.amount_minor = parseToMinorUnits(amountEdits[id], "INR");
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
            ? "Approved & committed with cross-module link!"
            : decision === "discard"
              ? "Discarded staged capture."
              : "Declined."
      );
      void loadApprovals();
    } finally {
      setBusyIds((prev) => ({ ...prev, [id]: false }));
    }
  }

  if (loading) return <Skeleton className="h-72" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Smart Capture &amp; Approval Inbox</h1>
          <p className="text-xs text-muted-foreground">
            Captures are staged here until reviewed. Edit extracted fields, approve to save, or discard completely.
          </p>
        </div>
        <Button size="sm" onClick={() => setModalOpen(true)}>
          <Sparkles className="h-3.5 w-3.5" /> New Smart Capture
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Staged &amp; Processed Action Requests ({approvals.length})</CardTitle>
          <CardDescription>
            Idempotent human-in-the-loop queue from Smart Capture and LifeAI
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {approvals.length === 0 ? (
            <div className="py-10 text-center space-y-3">
              <p className="text-xs text-muted-foreground">
                No pending or processed requests. Launch Smart Capture to analyze a flight ticket, receipt, or notice.
              </p>
              <Button size="sm" variant="outline" onClick={() => setModalOpen(true)}>
                Try Smart Capture
              </Button>
            </div>
          ) : (
            approvals.map((app) => (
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

                {app.status === "pending" && (merchantEdits[app.id] !== undefined || amountEdits[app.id] !== undefined) && (
                  <div className="grid gap-2 sm:grid-cols-2 border-t border-border pt-2">
                    {merchantEdits[app.id] !== undefined && (
                      <div>
                        <label htmlFor={`inbox-merchant-${app.id}`} className="text-[11px] text-muted-foreground">
                          Merchant (editable)
                        </label>
                        <Input
                          id={`inbox-merchant-${app.id}`}
                          value={merchantEdits[app.id]}
                          onChange={(e) =>
                            setMerchantEdits((prev) => ({ ...prev, [app.id]: e.target.value }))
                          }
                          className="h-8 text-xs"
                        />
                      </div>
                    )}
                    {amountEdits[app.id] !== undefined && (
                      <div>
                        <label htmlFor={`inbox-amount-${app.id}`} className="text-[11px] text-muted-foreground">
                          Amount (editable)
                        </label>
                        <Input
                          id={`inbox-amount-${app.id}`}
                          type="number"
                          step="0.01"
                          value={amountEdits[app.id]}
                          onChange={(e) =>
                            setAmountEdits((prev) => ({ ...prev, [app.id]: e.target.value }))
                          }
                          className="h-8 text-xs"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))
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
