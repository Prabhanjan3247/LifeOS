"use client";

import * as React from "react";
import { toast } from "sonner";
import { History, Play, Plus, Trash2, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import type {
  AutomationActionType,
  AutomationRule,
  AutomationRun,
  AutomationTriggerType,
} from "@/types/lifeos";

const TRIGGER_LABELS: Record<AutomationTriggerType, string> = {
  attendance_below_threshold: "Attendance falls below course threshold",
  budget_near_limit: "Budget utilization reaches threshold",
  subscription_renewal_soon: "Subscription renewal within 5 days",
  document_expiring_soon: "Vault document expiring within 30 days",
  exam_upcoming: "Exam upcoming within 14 days",
  interview_scheduled: "Internship interview stage active",
};

const ACTION_LABELS: Record<AutomationActionType, string> = {
  in_app_warning: "Show in-app warning / notification",
  propose_revision_task: "Propose revision task in Inbox",
  propose_interview_prep: "Propose interview prep task in Inbox",
};

export function AutomationsPanel() {
  const [rules, setRules] = React.useState<AutomationRule[]>([]);
  const [runs, setRuns] = React.useState<AutomationRun[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [running, setRunning] = React.useState(false);

  const [newName, setNewName] = React.useState("");
  const [newTrigger, setNewTrigger] =
    React.useState<AutomationTriggerType>("budget_near_limit");
  const [newAction, setNewAction] =
    React.useState<AutomationActionType>("in_app_warning");

  const loadAutomations = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/automations");
      const json = await res.json();
      if (json.ok) {
        setRules(json.data.rules || []);
        setRuns(json.data.runs || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadAutomations();
  }, [loadAutomations]);

  async function handleCreateRule(e: React.FormEvent) {
    e.preventDefault();
    const title = newName.trim() || TRIGGER_LABELS[newTrigger];
    const res = await fetch("/api/automations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "create",
        name: title,
        trigger_type: newTrigger,
        action_type: newAction,
      }),
    });
    const json = await res.json();
    if (json.ok) {
      setNewName("");
      toast.success("Automation rule created");
      void loadAutomations();
    } else {
      toast.error(json.error?.message || "Failed to create rule");
    }
  }

  async function handleToggle(rule: AutomationRule) {
    const res = await fetch("/api/automations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "toggle",
        id: rule.id,
        is_enabled: !rule.is_enabled,
      }),
    });
    if (res.ok) {
      toast.success(rule.is_enabled ? "Rule paused" : "Rule enabled");
      void loadAutomations();
    }
  }

  async function handleDelete(id: string) {
    const res = await fetch("/api/automations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "delete", id }),
    });
    if (res.ok) {
      toast.success("Rule deleted");
      void loadAutomations();
    }
  }

  async function handleEvaluateNow() {
    setRunning(true);
    try {
      const res = await fetch("/api/automations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "evaluate" }),
      });
      const json = await res.json();
      if (json.ok) {
        toast.success(
          `Evaluated rules: ${json.data.notificationsCreated} alert(s), ${json.data.proposalsStaged} approval(s) staged.`
        );
        void loadAutomations();
      }
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Zap className="h-4 w-4 text-primary" />
              Personal Automation Rules
            </CardTitle>
            <CardDescription className="text-xs">
              Opt-in, idempotent WHEN → THEN rules across modules. Consequential tasks &amp; schedules always stage into your Inbox for approval; notifications display in-app.
            </CardDescription>
          </div>
          <Button
            type="button"
            size="sm"
            disabled={running || loading}
            onClick={() => void handleEvaluateNow()}
          >
            <Play className="h-3.5 w-3.5" /> Run Enabled Rules Now
          </Button>
        </CardHeader>
        <CardContent className="space-y-4 text-xs">
          {/* Simple Rule Builder */}
          <form
            onSubmit={handleCreateRule}
            className="grid gap-2 rounded-xl border border-border bg-muted/20 p-3 sm:grid-cols-4"
          >
            <Input
              aria-label="Automation rule name"
              placeholder="Rule name (optional)"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="h-8 text-xs"
            />
            <Select
              aria-label="Automation trigger"
              value={newTrigger}
              onChange={(e) => setNewTrigger(e.target.value as AutomationTriggerType)}
              className="h-8 text-xs"
            >
              {Object.entries(TRIGGER_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  WHEN: {label}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Automation action"
              value={newAction}
              onChange={(e) => setNewAction(e.target.value as AutomationActionType)}
              className="h-8 text-xs"
            >
              {Object.entries(ACTION_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  THEN: {label}
                </option>
              ))}
            </Select>
            <Button type="submit" size="sm" className="h-8 text-xs">
              <Plus className="h-3.5 w-3.5" /> Add Rule
            </Button>
          </form>

          {/* Configured Rules List */}
          <div className="space-y-2">
            {rules.length === 0 ? (
              <p className="py-4 text-center text-muted-foreground">No automation rules configured yet.</p>
            ) : (
              rules.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3"
                >
                  <div className="space-y-0.5">
                    <div className="font-semibold flex items-center gap-2">
                      <span>{r.name}</span>
                      <Badge variant={r.is_enabled ? "success" : "secondary"}>
                        {r.is_enabled ? "Enabled" : "Paused"}
                      </Badge>
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      WHEN {TRIGGER_LABELS[r.trigger_type] || r.trigger_type} → THEN{" "}
                      {ACTION_LABELS[r.action_type] || r.action_type}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void handleToggle(r)}
                      className="h-7 text-[11px]"
                    >
                      {r.is_enabled ? "Pause" : "Enable"}
                    </Button>
                    <button
                      type="button"
                      aria-label={`Delete rule ${r.name}`}
                      onClick={() => void handleDelete(r.id)}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>

      {runs.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-1.5">
              <History className="h-3.5 w-3.5 text-primary" /> Recent Idempotent Executions
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 text-xs">
            {runs.slice(0, 10).map((run) => (
              <div
                key={run.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2"
              >
                <span className="truncate">{run.message}</span>
                <Badge variant="outline" className="shrink-0 text-[10px]">
                  {run.status}
                </Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
