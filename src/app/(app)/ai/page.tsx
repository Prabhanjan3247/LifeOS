"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  Send,
  ShieldCheck,
  Wrench,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { MarkdownRenderer } from "@/components/ui/markdown-renderer";
import { parseToMinorUnits } from "@/lib/utils";
import type { AiConversation, AiMessage, ApprovalRequest } from "@/types/lifeos";

interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  providerUsed?: string;
  toolsUsed?: Array<{ tool: string; mode: string; outputSummary: string }>;
  citations?: Array<{ sourceType: string; id: string; title: string }>;
  proposals?: ApprovalRequest[];
  calculationsExplanation?: string[];
}

const SAMPLE_PROMPTS = [
  "How much did I spend on food in November 2026?",
  "Compare November 2026 and October 2026 spending",
  "Show my upcoming deadlines and events",
  "Predict my semester SGPA and check attendance",
  "Which subscriptions are renewing soon?",
  "Compare my resume skills against my job applications",
  "Log ₹240 expense at Third Wave Coffee",
];

export default function LifeAiPage() {
  const [conversations, setConversations] = React.useState<AiConversation[]>([]);
  const [activeConvId, setActiveConvId] = React.useState<string | null>(null);
  const [activeProvider, setActiveProvider] = React.useState<string>("none");
  const [turns, setTurns] = React.useState<ChatTurn[]>([]);
  const [input, setInput] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [expandedCalcIds, setExpandedCalcIds] = React.useState<Record<string, boolean>>({});
  const [proposalEdits, setProposalEdits] = React.useState<
    Record<string, { merchant?: string; amountMajor?: string; title?: string }>
  >({});

  const loadConversation = React.useCallback(async (convId?: string) => {
    const url = convId ? `/api/ai?conversationId=${encodeURIComponent(convId)}` : "/api/ai";
    const res = await fetch(url);
    const json = await res.json();
    if (!json.ok) return;
    setActiveProvider(json.data.configuredProvider || "none");
    setConversations(json.data.conversations || []);
    setActiveConvId(json.data.activeConversationId || null);
    const msgs = (json.data.messages || []) as AiMessage[];
    setTurns(
      msgs.map((m) => ({
        id: m.id,
        role: m.role === "user" ? "user" : "assistant",
        content: m.content,
        toolsUsed: (m.tool_calls as ChatTurn["toolsUsed"]) || undefined,
        citations: (m.citations as ChatTurn["citations"]) || undefined,
      }))
    );
  }, []);

  React.useEffect(() => {
    void loadConversation();
  }, [loadConversation]);

  async function sendMessage(text: string, forceNew = false) {
    if (!text.trim()) return;
    const userTurn: ChatTurn = { id: crypto.randomUUID(), role: "user", content: text };
    setTurns((prev) => [...prev, userTurn]);
    setInput("");
    setSending(true);

    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          conversationId: forceNew ? undefined : activeConvId || undefined,
          newConversation: forceNew,
        }),
      });
      const json = await res.json();
      if (!json.ok) {
        toast.error(json.error?.message || "LifeAI request failed");
        return;
      }
      if (json.data.conversationId) {
        setActiveConvId(json.data.conversationId);
      }

      const proposals = (json.data.proposals || []) as ApprovalRequest[];
      const nextEdits: typeof proposalEdits = {};
      for (const p of proposals) {
        nextEdits[p.id] = {
          title: typeof p.payload.title === "string" ? p.payload.title : p.title,
          merchant: typeof p.payload.merchant === "string" ? p.payload.merchant : undefined,
          amountMajor:
            typeof p.payload.amount_minor === "number"
              ? (p.payload.amount_minor / 100).toFixed(2)
              : undefined,
        };
      }
      setProposalEdits((prev) => ({ ...prev, ...nextEdits }));

      const assistantTurn: ChatTurn = {
        id: crypto.randomUUID(),
        role: "assistant",
        content: json.data.reply,
        providerUsed: json.data.providerUsed,
        toolsUsed: json.data.toolsUsed,
        citations: json.data.citations,
        proposals,
        calculationsExplanation: json.data.calculationsExplanation,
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
    const edit = proposalEdits[proposalId];
    const editedPayload: Record<string, unknown> = {};
    if (decision === "approve" && edit) {
      if (edit.title) editedPayload.title = edit.title;
      if (edit.merchant) editedPayload.merchant = edit.merchant;
      if (edit.amountMajor) {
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
      body: JSON.stringify({ id: proposalId, decision, editedPayload }),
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
            Historical date-range awareness, deterministic calculations, clickable citations &amp; approval-gated actions
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={activeProvider === "none" ? "secondary" : "success"}>
            Provider: {activeProvider === "none" ? "Deterministic Fallback (No API Key)" : activeProvider}
          </Badge>
          <Badge variant="outline" className="gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            Explicit Write Approvals
          </Badge>
        </div>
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

      <div className="grid gap-4 lg:grid-cols-4">
        {/* Conversation History Sidebar */}
        <Card className="lg:col-span-1">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-xs">Conversations</CardTitle>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setActiveConvId(null);
                  setTurns([]);
                }}
              >
                <MessageSquarePlus className="h-3.5 w-3.5" /> New
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-1.5">
            {conversations.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => void loadConversation(c.id)}
                className={`block w-full truncate rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                  activeConvId === c.id
                    ? "bg-indigo-600/10 font-medium text-indigo-600 dark:text-indigo-400"
                    : "hover:bg-muted text-muted-foreground"
                }`}
              >
                {c.title}
              </button>
            ))}
          </CardContent>
        </Card>

        {/* Chat Area */}
        <Card className="lg:col-span-3">
          <CardHeader className="border-b border-border pb-3">
            <CardTitle>Assistant Thread</CardTitle>
            <CardDescription>
              Ask follow-up questions, inspect calculation steps, or approve proposed actions
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 pt-4">
            <div className="max-h-[52vh] space-y-4 overflow-y-auto pr-1">
              {turns.length === 0 && (
                <p className="py-10 text-center text-xs text-muted-foreground">
                  Start a new conversation by typing a question or clicking a suggestion above.
                </p>
              )}

              {turns.map((turn, idx) => (
                <div
                  key={turn.id}
                  className={`flex flex-col ${turn.role === "user" ? "items-end" : "items-start"}`}
                >
                  <div
                    className={`max-w-2xl rounded-xl px-4 py-3 text-xs leading-relaxed ${
                      turn.role === "user"
                        ? "bg-indigo-600 text-white"
                        : "border border-border bg-muted/40 text-foreground"
                    }`}
                  >
                    {turn.role === "user" ? (
                      <div className="whitespace-pre-wrap">{turn.content}</div>
                    ) : (
                      <MarkdownRenderer content={turn.content} />
                    )}

                    {turn.role === "assistant" && (
                      <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-border/50 pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard.writeText(turn.content);
                            toast.success("Copied response");
                          }}
                          className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                        >
                          <Copy className="h-3 w-3" /> Copy
                        </button>
                        {idx > 0 && turns[idx - 1]?.role === "user" && (
                          <button
                            type="button"
                            onClick={() => void sendMessage(turns[idx - 1].content)}
                            className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                          >
                            <RefreshCw className="h-3 w-3" /> Regenerate
                          </button>
                        )}
                        {(turn.toolsUsed?.length || turn.calculationsExplanation?.length) ? (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCalcIds((prev) => ({ ...prev, [turn.id]: !prev[turn.id] }))
                            }
                            className="ml-auto inline-flex items-center gap-1 text-[11px] text-indigo-600 dark:text-indigo-400"
                          >
                            How this was calculated
                            {expandedCalcIds[turn.id] ? (
                              <ChevronUp className="h-3 w-3" />
                            ) : (
                              <ChevronDown className="h-3 w-3" />
                            )}
                          </button>
                        ) : null}
                      </div>
                    )}

                    {expandedCalcIds[turn.id] && (
                      <div className="mt-2 space-y-1.5 rounded-lg border border-border bg-card p-2.5 text-[11px]">
                        {turn.toolsUsed?.map((tu, tIdx) => (
                          <div key={tIdx} className="flex items-center gap-1.5">
                            <Wrench className="h-3 w-3 text-indigo-500" />
                            <span className="font-mono">{tu.tool}</span>
                            <span className="text-muted-foreground">— {tu.outputSummary}</span>
                          </div>
                        ))}
                        {turn.calculationsExplanation?.map((exp, eIdx) => (
                          <p key={eIdx} className="text-muted-foreground">
                            {exp}
                          </p>
                        ))}
                      </div>
                    )}

                    {turn.citations && turn.citations.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {turn.citations.map((c) => (
                          <Link
                            key={c.id}
                            href={
                              c.sourceType === "document"
                                ? `/vault?docId=${encodeURIComponent(c.id)}`
                                : `/brain?noteId=${encodeURIComponent(c.id)}`
                            }
                          >
                            <Badge variant="default" className="text-[10px] cursor-pointer">
                              Source: {c.title}
                            </Badge>
                          </Link>
                        ))}
                      </div>
                    )}

                    {turn.proposals && turn.proposals.length > 0 && (
                      <div className="mt-3 space-y-2 border-t border-border/60 pt-2">
                        {turn.proposals.map((prop) => {
                          const edit = proposalEdits[prop.id] || {};
                          return (
                            <div
                              key={prop.id}
                              className="space-y-2 rounded-lg border border-border bg-card p-2.5"
                            >
                              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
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

                              {prop.status === "pending" &&
                                (edit.merchant !== undefined || edit.amountMajor !== undefined) && (
                                  <div className="grid grid-cols-2 gap-2">
                                    {edit.merchant !== undefined && (
                                      <Input
                                        aria-label="Edit proposed merchant"
                                        value={edit.merchant}
                                        onChange={(e) =>
                                          setProposalEdits((prev) => ({
                                            ...prev,
                                            [prop.id]: { ...prev[prop.id], merchant: e.target.value },
                                          }))
                                        }
                                        className="h-7 text-xs"
                                      />
                                    )}
                                    {edit.amountMajor !== undefined && (
                                      <Input
                                        aria-label="Edit proposed amount"
                                        type="number"
                                        step="0.01"
                                        value={edit.amountMajor}
                                        onChange={(e) =>
                                          setProposalEdits((prev) => ({
                                            ...prev,
                                            [prop.id]: { ...prev[prop.id], amountMajor: e.target.value },
                                          }))
                                        }
                                        className="h-7 text-xs"
                                      />
                                    )}
                                  </div>
                                )}
                            </div>
                          );
                        })}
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
                aria-label="Ask LifeAI"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask LifeAI anything (e.g. 'How much did I spend on food in November 2026?')..."
                disabled={sending}
              />
              <Button type="submit" aria-label="Send message" disabled={sending || !input.trim()}>
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
