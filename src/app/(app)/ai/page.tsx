"use client";

import * as React from "react";
import { toast } from "sonner";
import { Bot, CheckCircle2, Loader2, Send, ShieldCheck, Wrench, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { ApprovalRequest } from "@/types/lifeos";

interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  providerUsed?: string;
  toolsUsed?: Array<{ tool: string; mode: string; outputSummary: string }>;
  citations?: Array<{ sourceType: string; id: string; title: string }>;
  proposals?: ApprovalRequest[];
}

const SAMPLE_PROMPTS = [
  "How much did I spend on food this month?",
  "Show my upcoming deadlines and events",
  "Predict my semester SGPA and check attendance",
  "Which subscriptions are renewing soon?",
  "Compare my resume skills against my job applications",
  "Find my IndiGo flight ticket document",
  "Log ₹240 expense at Third Wave Coffee",
];

export default function LifeAiPage() {
  const [turns, setTurns] = React.useState<ChatTurn[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "Hello! I am LifeAI. I answer financial, academic, and productivity questions using deterministic backend tools, cite your VaultOS/BrainOS documents, and require your explicit approval before modifying any record.",
      providerUsed: "deterministic-router",
    },
  ]);
  const [input, setInput] = React.useState("");
  const [sending, setSending] = React.useState(false);

  async function sendMessage(text: string) {
    if (!text.trim()) return;
    const userTurn: ChatTurn = { id: crypto.randomUUID(), role: "user", content: text };
    setTurns((prev) => [...prev, userTurn]);
    setInput("");
    setSending(true);

    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text }),
      });
      const json = await res.json();
      if (!json.ok) {
        toast.error(json.error?.message || "LifeAI request failed");
        return;
      }
      const assistantTurn: ChatTurn = {
        id: crypto.randomUUID(),
        role: "assistant",
        content: json.data.reply,
        providerUsed: json.data.providerUsed,
        toolsUsed: json.data.toolsUsed,
        citations: json.data.citations,
        proposals: json.data.proposals,
      };
      setTurns((prev) => [...prev, assistantTurn]);
    } finally {
      setSending(false);
    }
  }

  async function handleProposalDecision(
    turnId: string,
    proposalId: string,
    decision: "approve" | "reject"
  ) {
    const res = await fetch("/api/approvals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: proposalId, decision }),
    });
    const json = await res.json();
    if (!json.ok) {
      toast.error(json.error?.message || "Approval action failed");
      return;
    }
    setTurns((prev) =>
      prev.map((t) =>
        t.id === turnId
          ? {
              ...t,
              proposals: t.proposals?.map((p) =>
                p.id === proposalId ? { ...p, status: json.data.approval.status } : p
              ),
            }
          : t
      )
    );
    toast.success(decision === "approve" ? "Approved & committed!" : "Proposal rejected.");
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Bot className="h-6 w-6 text-indigo-500" />
            LifeAI Assistant
          </h1>
          <p className="text-xs text-muted-foreground">
            Tool-calling personal assistant with deterministic math, RAG citations &amp; approval-gated writes
          </p>
        </div>
        <Badge variant="outline" className="gap-1.5 self-start">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
          No raw SQL • Explicit write approvals
        </Badge>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {SAMPLE_PROMPTS.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => void sendMessage(p)}
            className="rounded-full border border-border bg-card px-3 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            {p}
          </button>
        ))}
      </div>

      <Card>
        <CardHeader className="border-b border-border pb-3">
          <CardTitle>Conversation</CardTitle>
          <CardDescription>Works offline/without API keys via deterministic tools, or with OpenAI/Gemini/Anthropic</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 pt-4">
          <div className="max-h-[52vh] space-y-4 overflow-y-auto pr-1">
            {turns.map((turn) => (
              <div
                key={turn.id}
                className={`flex flex-col ${
                  turn.role === "user" ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`max-w-2xl rounded-xl px-4 py-3 text-xs leading-relaxed ${
                    turn.role === "user"
                      ? "bg-indigo-600 text-white"
                      : "border border-border bg-muted/40 text-foreground"
                  }`}
                >
                  <div className="whitespace-pre-wrap">{turn.content}</div>

                  {turn.toolsUsed && turn.toolsUsed.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border/60 pt-2">
                      {turn.toolsUsed.map((tu, idx) => (
                        <Badge key={idx} variant="secondary" className="text-[10px]">
                          <Wrench className="mr-1 h-2.5 w-2.5" />
                          {tu.tool} ({tu.mode})
                        </Badge>
                      ))}
                      {turn.providerUsed && (
                        <Badge variant="outline" className="text-[10px]">
                          {turn.providerUsed}
                        </Badge>
                      )}
                    </div>
                  )}

                  {turn.citations && turn.citations.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {turn.citations.map((c) => (
                        <Badge key={c.id} variant="default" className="text-[10px]">
                          Source: {c.title}
                        </Badge>
                      ))}
                    </div>
                  )}

                  {turn.proposals && turn.proposals.length > 0 && (
                    <div className="mt-3 space-y-2 border-t border-border/60 pt-2">
                      {turn.proposals.map((prop) => (
                        <div
                          key={prop.id}
                          className="flex flex-col gap-2 rounded-lg border border-border bg-card p-2.5 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div>
                            <div className="font-semibold text-foreground">{prop.title}</div>
                            <div className="text-[11px] text-muted-foreground">{prop.summary}</div>
                          </div>
                          {prop.status === "pending" ? (
                            <div className="flex gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  void handleProposalDecision(turn.id, prop.id, "reject")
                                }
                              >
                                <XCircle className="h-3.5 w-3.5" /> Reject
                              </Button>
                              <Button
                                size="sm"
                                onClick={() =>
                                  void handleProposalDecision(turn.id, prop.id, "approve")
                                }
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                              </Button>
                            </div>
                          ) : (
                            <Badge variant={prop.status === "executed" ? "success" : "secondary"}>
                              {prop.status}
                            </Badge>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(input);
            }}
            className="flex gap-2 pt-2"
          >
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask LifeAI anything about your finances, academics, schedule, or documents..."
              disabled={sending}
            />
            <Button type="submit" disabled={sending || !input.trim()}>
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
