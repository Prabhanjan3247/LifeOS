"use client";

import * as React from "react";
import { toast } from "sonner";
import { CheckCircle2, Sparkles, XCircle } from "lucide-react";
import { SmartCaptureModal } from "@/components/shell/smart-capture-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { ApprovalRequest } from "@/types/lifeos";

export default function CapturePage() {
  const [approvals, setApprovals] = React.useState<ApprovalRequest[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [modalOpen, setModalOpen] = React.useState(false);

  const loadApprovals = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/approvals");
      const json = await res.json();
      if (json.ok) setApprovals(json.data.approvals || []);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadApprovals();
  }, [loadApprovals]);

  async function handleDecision(id: string, decision: "approve" | "reject") {
    const res = await fetch("/api/approvals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, decision }),
    });
    const json = await res.json();
    if (!json.ok) {
      toast.error(json.error?.message || "Failed to process approval");
      return;
    }
    toast.success(
      decision === "approve" ? "Approved & committed with cross-module link!" : "Dismissed."
    );
    void loadApprovals();
  }

  if (loading) return <Skeleton className="h-72" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Smart Capture &amp; Approval Inbox</h1>
          <p className="text-xs text-muted-foreground">
            Upload receipts, UPI screenshots, tickets, notices or JDs. Nothing writes without your approval.
          </p>
        </div>
        <Button size="sm" onClick={() => setModalOpen(true)}>
          <Sparkles className="h-3.5 w-3.5" /> New Smart Capture
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Pending &amp; Processed Action Requests ({approvals.length})</CardTitle>
          <CardDescription>
            Idempotent human-in-the-loop queue from Smart Capture and LifeAI
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {approvals.length === 0 ? (
            <div className="py-10 text-center space-y-3">
              <p className="text-xs text-muted-foreground">
                No approval requests yet. Launch Smart Capture to analyze a flight ticket, receipt, or notice.
              </p>
              <Button size="sm" variant="outline" onClick={() => setModalOpen(true)}>
                Try Smart Capture
              </Button>
            </div>
          ) : (
            approvals.map((app) => (
              <div
                key={app.id}
                className="flex flex-col gap-3 rounded-xl border border-border p-4 sm:flex-row sm:items-center sm:justify-between"
              >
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
                  <p className="text-[11px] font-mono text-muted-foreground">
                    action: {app.action_type} • key: {app.idempotency_key}
                  </p>
                </div>

                {app.status === "pending" && (
                  <div className="flex shrink-0 gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleDecision(app.id, "reject")}
                    >
                      <XCircle className="h-3.5 w-3.5" /> Reject
                    </Button>
                    <Button size="sm" onClick={() => void handleDecision(app.id, "approve")}>
                      <CheckCircle2 className="h-3.5 w-3.5" /> Approve &amp; Execute
                    </Button>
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
