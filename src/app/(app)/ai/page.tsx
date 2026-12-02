"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  MessageSquarePlus,
  Pencil,
  RefreshCw,
  RotateCw,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Square,
  Trash2,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { MarkdownRenderer } from "@/components/ui/markdown-renderer";
import { Skeleton } from "@/components/ui/skeleton";
import { VoiceCaptureButton } from "@/components/shell/voice-capture-button";
import { LifeAiPluginsBar } from "@/components/ai/plugins-drawer";
import { parseToMinorUnits } from "@/lib/utils";
import type {
  AiConversation,
  AiMessage,
  AiTokenUsage,
  ApprovalRequest,
  UserAiConfigSummary,
} from "@/types/lifeos";

interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  providerUsed?: string;
  modelUsed?: string;
  fallbackReason?: string;
  tokenUsage?: AiTokenUsage | null;
  toolsUsed?: Array<{ tool: string; mode: string; outputSummary: string }>;
  citations?: Array<{ sourceType: string; id: string; title: string }>;
  proposals?: ApprovalRequest[];
  calculationsExplanation?: string[];
  isStreaming?: boolean;
}

interface ProposalEditState {
  title: string;
  description?: string;
  merchant?: string;
  amountMajor?: string;
  currency?: string;
  type?: string;
  categoryName?: string;
  paymentMethod?: string;
  occurredDate?: string;
  location?: string;
  startAt?: string;
  endAt?: string;
  priority?: string;
  dueDate?: string;
  content_md?: string;
}

const SAMPLE_PROMPTS = [
  "Hi!",
  "How much did I spend on food in November 2026?",
  "Compare my October 2026 and November 2026 expenses.",
  "What ESA score do I need for an S grade in DBMS?",
  "Why is my attendance at risk and how many classes do I need?",
  "Log an expense of ₹450 at Cafe Coffee Day",
  "Create a revision note summarizing my Computer Networks attendance plan",
];

function extractSseBlocks(buffer: string): {
  events: Array<{ event: string; data: string }>;
  rest: string;
} {
  const events: Array<{ event: string; data: string }> = [];
  let remaining = buffer;
  let splitIdx = remaining.indexOf("\n\n");
  while (splitIdx !== -1) {
    const rawBlock = remaining.slice(0, splitIdx);
    remaining = remaining.slice(splitIdx + 2);
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of rawBlock.split("\n")) {
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length > 0) {
      events.push({ event: eventName, data: dataLines.join("\n") });
    }
    splitIdx = remaining.indexOf("\n\n");
  }
  return { events, rest: remaining };
}

function buildInitialProposalEdits(proposals: ApprovalRequest[]): Record<string, ProposalEditState> {
  const edits: Record<string, ProposalEditState> = {};
  for (const p of proposals) {
    const occurredRaw = typeof p.payload.occurred_at === "string" ? p.payload.occurred_at : "";
    const dueRaw = typeof p.payload.due_at === "string" ? p.payload.due_at : "";
    edits[p.id] = {
      title: typeof p.payload.title === "string" ? p.payload.title : p.title,
      description:
        typeof p.payload.description === "string" ? p.payload.description : p.summary,
      merchant: typeof p.payload.merchant === "string" ? p.payload.merchant : undefined,
      amountMajor:
        typeof p.payload.amount_minor === "number"
          ? (p.payload.amount_minor / 100).toFixed(2)
          : undefined,
      currency: typeof p.payload.currency === "string" ? p.payload.currency : "INR",
      type: typeof p.payload.type === "string" ? p.payload.type : "expense",
      categoryName:
        typeof p.payload.category_name === "string" ? p.payload.category_name : "",
      paymentMethod:
        typeof p.payload.payment_method === "string" ? p.payload.payment_method : "upi",
      occurredDate: occurredRaw ? occurredRaw.slice(0, 10) : new Date().toISOString().slice(0, 10),
      location: typeof p.payload.location === "string" ? p.payload.location : "",
      startAt: typeof p.payload.start_at === "string" ? p.payload.start_at.slice(0, 16) : "",
      endAt: typeof p.payload.end_at === "string" ? p.payload.end_at.slice(0, 16) : "",
      priority: typeof p.payload.priority === "string" ? p.payload.priority : "medium",
      dueDate: dueRaw ? dueRaw.slice(0, 10) : "",
      content_md: typeof p.payload.content_md === "string" ? p.payload.content_md : undefined,
    };
  }
  return edits;
}

export default function LifeAiPage() {
  const [turns, setTurns] = React.useState<ChatTurn[]>([]);
  const [conversations, setConversations] = React.useState<AiConversation[]>([]);
  const [activeConvId, setActiveConvId] = React.useState<string | null>(null);
  const [aiConfig, setAiConfig] = React.useState<UserAiConfigSummary | null>(null);
  const [configuredProvider, setConfiguredProvider] = React.useState<string>("none");
  const [loadingHistory, setLoadingHistory] = React.useState(true);
  const [convSearch, setConvSearch] = React.useState("");
  const [input, setInput] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [streamingStatus, setStreamingStatus] = React.useState<string | null>(null);
  const [renamingConvId, setRenamingConvId] = React.useState<string | null>(null);
  const [renameTitle, setRenameTitle] = React.useState("");
  const [openCalcMap, setOpenCalcMap] = React.useState<Record<string, boolean>>({});
  const [proposalEdits, setProposalEdits] = React.useState<Record<string, ProposalEditState>>({});

  const abortControllerRef = React.useRef<AbortController | null>(null);
  const chatScrollRef = React.useRef<HTMLDivElement | null>(null);
  const userStartedChatRef = React.useRef(false);

  const loadConversations = React.useCallback(async (convId?: string | null, force = false) => {
    try {
      const query = convId ? `?conversationId=${encodeURIComponent(convId)}` : "";
      const res = await fetch(`/api/ai${query}`, { cache: "no-store" });
      const json = await res.json();
      if (!json.ok) return;
      setConfiguredProvider(json.data.configuredProvider || "none");
      if (json.data.aiConfig) setAiConfig(json.data.aiConfig);
      setConversations(json.data.conversations || []);
      // Do not clobber an active user-initiated chat if initial background history resolves late
      if (!force && userStartedChatRef.current) return;
      setActiveConvId(json.data.activeConversationId ?? null);

      const msgs = (json.data.messages || []) as AiMessage[];
      setTurns(
        msgs.map((m) => ({
          id: m.id,
          role: m.role === "user" ? "user" : "assistant",
          content: m.content,
          providerUsed: m.provider_used || undefined,
          modelUsed: m.model_used || undefined,
          tokenUsage: m.token_usage ?? null,
          toolsUsed: (m.tool_calls || undefined) as ChatTurn["toolsUsed"],
          citations: (m.citations || undefined) as ChatTurn["citations"],
        }))
      );
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  React.useEffect(() => {
    const paramConvId =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("conversationId")
        : null;
    void loadConversations(paramConvId);
  }, [loadConversations]);

  React.useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [turns, streamingStatus]);

  function startNewConversation() {
    userStartedChatRef.current = true;
    setActiveConvId(null);
    setTurns([]);
    setInput("");
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.delete("conversationId");
      window.history.replaceState({}, "", url.toString());
    }
  }

  function stopStreaming() {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setSending(false);
    setStreamingStatus(null);
    setTurns((prev) =>
      prev.map((t) =>
        t.isStreaming
          ? {
              ...t,
              isStreaming: false,
              content: t.content || "_Generation stopped._",
            }
          : t
      )
    );
  }

  async function handleRenameConversation(convId: string) {
    const clean = renameTitle.trim();
    if (!clean) return;
    const res = await fetch("/api/ai", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conversationId: convId, title: clean }),
    });
    const json = await res.json();
    if (json.ok) {
      setConversations((prev) =>
        prev.map((c) => (c.id === convId ? { ...c, title: json.data.conversation.title } : c))
      );
      setRenamingConvId(null);
      toast.success("Conversation renamed");
    } else {
      toast.error(json.error?.message || "Failed to rename conversation");
    }
  }

  async function handleDeleteConversation(convId: string) {
    if (!window.confirm("Delete this LifeAI conversation?")) return;
    const res = await fetch(`/api/ai?conversationId=${encodeURIComponent(convId)}`, {
      method: "DELETE",
    });
    const json = await res.json();
    if (json.ok) {
      const remaining = conversations.filter((c) => c.id !== convId);
      setConversations(remaining);
      if (activeConvId === convId) {
        const nextId = remaining[0]?.id ?? null;
        if (nextId) {
          void loadConversations(nextId);
        } else {
          startNewConversation();
        }
      }
      toast.success("Conversation deleted");
    }
  }

  async function sendPrompt(promptText: string, options?: { regenerate?: boolean }) {
    const trimmed = promptText.trim();
    if (!trimmed || sending) return;
    userStartedChatRef.current = true;

    const assistantTurnId = crypto.randomUUID();
    if (options?.regenerate) {
      setTurns((prev) => [
        ...prev,
        {
          id: assistantTurnId,
          role: "assistant",
          content: "",
          isStreaming: true,
          providerUsed: configuredProvider === "gemini" ? "gemini" : "deterministic",
        },
      ]);
    } else {
      const userTurnId = crypto.randomUUID();
      setTurns((prev) => [
        ...prev,
        { id: userTurnId, role: "user", content: trimmed },
        {
          id: assistantTurnId,
          role: "assistant",
          content: "",
          isStreaming: true,
          providerUsed: configuredProvider === "gemini" ? "gemini" : "deterministic",
        },
      ]);
      setInput("");
    }

    setSending(true);
    setStreamingStatus(
      configuredProvider === "gemini"
        ? `Thinking with ${aiConfig?.selectedModel || "Gemini"}...`
        : "Running verified deterministic tools..."
    );

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          message: trimmed,
          conversationId: activeConvId || undefined,
          newConversation: !activeConvId,
          stream: true,
          regenerate: Boolean(options?.regenerate),
        }),
      });

      const contentType = res.headers.get("content-type") || "";
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        toast.error(errJson?.error?.message || "LifeAI request failed");
        setTurns((prev) => prev.filter((t) => t.id !== assistantTurnId));
        return;
      }

      if (contentType.includes("text/event-stream") && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let sseBuffer = "";

        while (true) {
          const { value, done } = await reader.read();
          if (value) {
            sseBuffer += decoder.decode(value, { stream: !done });
          } else if (done) {
            sseBuffer += decoder.decode();
          }
          if (done && sseBuffer.trim() && !sseBuffer.endsWith("\n\n")) {
            sseBuffer += "\n\n";
          }
          const { events, rest } = extractSseBlocks(sseBuffer);
          sseBuffer = rest;

          for (const evt of events) {
            const payload = JSON.parse(evt.data);
            if (evt.event === "meta") {
              if (payload.conversationId) {
                setActiveConvId(payload.conversationId);
                if (typeof window !== "undefined") {
                  const url = new URL(window.location.href);
                  url.searchParams.set("conversationId", payload.conversationId);
                  window.history.replaceState({}, "", url.toString());
                }
              }
              if (payload.createdConversation) {
                setConversations((prev) => [
                  payload.createdConversation as AiConversation,
                  ...prev.filter((c) => c.id !== payload.createdConversation.id),
                ]);
              }
            } else if (evt.event === "status") {
              setStreamingStatus(payload.status || null);
            } else if (evt.event === "delta") {
              const delta = String(payload.text || "");
              setTurns((prev) =>
                prev.map((t) =>
                  t.id === assistantTurnId ? { ...t, content: `${t.content}${delta}` } : t
                )
              );
            } else if (evt.event === "done") {
              if (payload.conversationId) {
                setActiveConvId(payload.conversationId);
              }
              if (payload.createdConversation) {
                setConversations((prev) => [
                  payload.createdConversation as AiConversation,
                  ...prev.filter((c) => c.id !== payload.createdConversation.id),
                ]);
              }
              const proposals = (payload.proposals || []) as ApprovalRequest[];
              setProposalEdits((prev) => ({
                ...prev,
                ...buildInitialProposalEdits(proposals),
              }));

              setTurns((prev) =>
                prev.map((t) =>
                  t.id === assistantTurnId
                    ? {
                        ...t,
                        content: payload.reply ?? t.content,
                        providerUsed: payload.providerUsed,
                        modelUsed: payload.modelUsed,
                        fallbackReason: payload.fallbackReason,
                        tokenUsage: payload.tokenUsage ?? null,
                        toolsUsed: payload.toolsUsed,
                        citations: payload.citations,
                        proposals,
                        calculationsExplanation: payload.calculationsExplanation,
                        isStreaming: false,
                      }
                    : t
                )
              );
              if (payload.fallbackReason) {
                toast.warning(payload.fallbackReason);
              }
              if (payload.tokenUsage?.total_tokens && aiConfig) {
                setAiConfig({
                  ...aiConfig,
                  tokenUsage: {
                    ...aiConfig.tokenUsage,
                    sessionPromptTokens:
                      aiConfig.tokenUsage.sessionPromptTokens +
                      (payload.tokenUsage.prompt_tokens || 0),
                    sessionCompletionTokens:
                      aiConfig.tokenUsage.sessionCompletionTokens +
                      (payload.tokenUsage.completion_tokens || 0),
                    sessionTotalTokens:
                      aiConfig.tokenUsage.sessionTotalTokens + payload.tokenUsage.total_tokens,
                    lifetimeTotalTokens:
                      aiConfig.tokenUsage.lifetimeTotalTokens + payload.tokenUsage.total_tokens,
                    requestsCount: aiConfig.tokenUsage.requestsCount + 1,
                    estimatedCostUsd:
                      aiConfig.tokenUsage.estimatedCostUsd +
                      (payload.tokenUsage.estimated_cost_usd || 0),
                  },
                });
              }
            } else if (evt.event === "error") {
              toast.error(payload.message || "Streaming error occurred");
            }
          }
          if (done) break;
        }
      } else {
        const json = await res.json();
        if (!json.ok) {
          toast.error(json.error?.message || "LifeAI request failed");
          setTurns((prev) => prev.filter((t) => t.id !== assistantTurnId));
          return;
        }
        if (json.data.conversationId) {
          setActiveConvId(json.data.conversationId);
          if (typeof window !== "undefined") {
            const url = new URL(window.location.href);
            url.searchParams.set("conversationId", json.data.conversationId);
            window.history.replaceState({}, "", url.toString());
          }
        }
        if (json.data.createdConversation) {
          setConversations((prev) => [
            json.data.createdConversation as AiConversation,
            ...prev.filter((c) => c.id !== json.data.createdConversation.id),
          ]);
        }
        const proposals = (json.data.proposals || []) as ApprovalRequest[];
        setProposalEdits((prev) => ({ ...prev, ...buildInitialProposalEdits(proposals) }));
        setTurns((prev) =>
          prev.map((t) =>
            t.id === assistantTurnId
              ? {
                  ...t,
                  content: json.data.reply,
                  providerUsed: json.data.providerUsed,
                  modelUsed: json.data.modelUsed,
                  tokenUsage: json.data.tokenUsage ?? null,
                  toolsUsed: json.data.toolsUsed,
                  citations: json.data.citations,
                  proposals,
                  calculationsExplanation: json.data.calculationsExplanation,
                  isStreaming: false,
                }
              : t
          )
        );
      }
    } catch (err) {
      if ((err as { name?: string })?.name !== "AbortError") {
        toast.error("Failed to reach LifeAI server.");
      }
      setTurns((prev) =>
        prev.map((t) => (t.id === assistantTurnId ? { ...t, isStreaming: false } : t))
      );
    } finally {
      abortControllerRef.current = null;
      setSending(false);
      setStreamingStatus(null);
    }
  }

  async function handleProposalDecision(
    turnId: string,
    proposal: ApprovalRequest,
    decision: "approve" | "reject"
  ) {
    const edit = proposalEdits[proposal.id];
    const editedPayload: Record<string, unknown> = {};
    if (decision === "approve" && edit) {
      if (edit.title) editedPayload.title = edit.title;
      if (edit.description !== undefined) editedPayload.description = edit.description;
      if (edit.merchant !== undefined) editedPayload.merchant = edit.merchant;
      if (edit.currency) editedPayload.currency = edit.currency;
      if (edit.type) editedPayload.type = edit.type;
      if (edit.categoryName !== undefined) editedPayload.category_name = edit.categoryName;
      if (edit.paymentMethod) editedPayload.payment_method = edit.paymentMethod;
      if (edit.occurredDate) editedPayload.occurred_at = `${edit.occurredDate}T12:00:00`;
      if (edit.location !== undefined) editedPayload.location = edit.location;
      if (edit.startAt) editedPayload.start_at = edit.startAt;
      if (edit.endAt) editedPayload.end_at = edit.endAt;
      if (edit.priority) editedPayload.priority = edit.priority;
      if (edit.dueDate) editedPayload.due_at = `${edit.dueDate}T18:00:00`;
      if (edit.content_md !== undefined) editedPayload.content_md = edit.content_md;
      if (edit.amountMajor !== undefined && edit.amountMajor !== "") {
        try {
          editedPayload.amount_minor = parseToMinorUnits(edit.amountMajor, edit.currency || "INR");
        } catch {
          toast.error("Invalid amount.");
          return;
        }
      }
    }
    const res = await fetch("/api/approvals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: proposal.id, decision, editedPayload }),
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
                p.id === proposal.id
                  ? { ...p, status: decision === "approve" ? "executed" : "rejected" }
                  : p
              ),
            }
          : t
      )
    );
    toast.success(
      decision === "approve"
        ? "Approved and executed cleanly across LifeOS."
        : "Proposal rejected."
    );
  }

  function copyResponse(text: string) {
    navigator.clipboard.writeText(text).then(
      () => toast.success("Copied response to clipboard"),
      () => toast.error("Clipboard copy unavailable")
    );
  }

  async function handleWeeklyLifeReview() {
    setSending(true);
    setStreamingStatus("Compiling deterministic Weekly Life Review...");
    try {
      const res = await fetch("/api/planner");
      const json = await res.json();
      if (!json.ok) {
        toast.error("Failed to generate weekly review.");
        return;
      }
      const r = json.data.weeklyReview;
      const md = [
        `### Weekly & Monthly Personal Analytics (${r.monthKey})`,
        ...r.highlights.map((h: string) => `- ${h}`),
        `- **Spending vs Previous Month (${r.prevMonthKey}):** ${r.monthlySpendFormatted} vs ${r.prevMonthSpendFormatted}`,
        `- **Budget Adherence:** ${r.budgetUtilizationPct !== null ? `${r.budgetUtilizationPct}% used` : "No budget set"} (${r.remainingBudgetFormatted} remaining)`,
        `- **Focus & Tasks:** ${r.weeklyFocusMinutes} focus minutes • ${r.completedTasksLast7Days}/${r.totalTasksCount} tasks completed (${r.overdueTasksCount} overdue)`,
        `- **Habits & Wellness:** ${r.activeHabitsCount} active • Top streak **${r.topHabitStreak} days**${r.avgHabitConsistencyPct !== null ? ` • 30d consistency **${r.avgHabitConsistencyPct}%**` : ""}`,
        r.avgAttendancePct !== null
          ? `- **Academic Progress:** Avg attendance **${r.avgAttendancePct}%** • Syllabus completion **${r.syllabusProgressPct ?? 0}%**`
          : "",
        `- **Career Applications Tracked:** ${r.careerApplicationsCount}`,
      ]
        .filter(Boolean)
        .join("\n");
      setTurns((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: md,
          providerUsed: "deterministic",
          modelUsed: "weekly-review",
          calculationsExplanation: [
            "Aggregated strictly from verified FinanceOS, TimeOS, AcademicOS, HabitOS & CareerOS totals.",
          ],
        },
      ]);
    } finally {
      setSending(false);
      setStreamingStatus(null);
    }
  }

  const filteredConversations = convSearch.trim()
    ? conversations.filter((c) => c.title.toLowerCase().includes(convSearch.trim().toLowerCase()))
    : conversations;

  const lastUserPrompt = [...turns].reverse().find((t) => t.role === "user")?.content ?? "";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">LifeAI — Approval-Gated Assistant</h1>
          <p className="text-xs text-muted-foreground">
            Intent-routed deterministic math, optional Google Gemini BYOK, and approval-gated writes
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {aiConfig && (
            <Badge variant={aiConfig.providerAvailable ? "success" : "secondary"}>
              {aiConfig.providerAvailable
                ? `Active: Gemini • ${aiConfig.selectedModel}`
                : aiConfig.provider === "gemini"
                  ? "Configured: Gemini • Active: Local Fallback"
                  : "Active: Local Calculations"}
            </Badge>
          )}
          {aiConfig && aiConfig.tokenUsage.sessionTotalTokens > 0 && (
            <Badge variant="outline" title="Input / Output / Total tokens today">
              {aiConfig.tokenUsage.sessionTotalTokens.toLocaleString()} /{" "}
              {aiConfig.dailyTokenLimit.toLocaleString()} tok
              {aiConfig.tokenUsage.estimatedCostUsd > 0
                ? ` (~$${aiConfig.tokenUsage.estimatedCostUsd.toFixed(4)})`
                : ""}
            </Badge>
          )}
          <Button size="sm" variant="outline" asChild>
            <Link href="/settings?section=lifeai#lifeai-configuration">
              <Settings className="h-3.5 w-3.5" /> Connect Gemini
            </Link>
          </Button>
          <Button size="sm" variant="outline" onClick={() => void handleWeeklyLifeReview()} disabled={sending}>
            Weekly Review
          </Button>
          <Button size="sm" variant="outline" onClick={startNewConversation}>
            <MessageSquarePlus className="h-3.5 w-3.5" /> New Chat
          </Button>
          <Button size="sm" variant="outline" onClick={() => void loadConversations(activeConvId, true)}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
        </div>
      </div>

      {aiConfig && aiConfig.provider === "gemini" && !aiConfig.providerAvailable && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-700 dark:text-amber-300">
          <span>{aiConfig.activeReason}</span>
          <Link href="/settings?section=lifeai#lifeai-configuration" className="font-semibold underline">
            Open LifeAI Settings
          </Link>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Conversation History & Quick Prompts */}
        <Card className="lg:col-span-4">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Conversations</CardTitle>
            <CardDescription className="text-xs">
              Search, switch, rename, or remove threads
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={convSearch}
                onChange={(e) => setConvSearch(e.target.value)}
                placeholder="Search conversations..."
                aria-label="Search conversations"
                className="h-8 pl-8 text-xs"
              />
            </div>

            <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
              {loadingHistory ? (
                <div className="space-y-2">
                  <Skeleton className="h-8 w-full" />
                  <Skeleton className="h-8 w-full" />
                </div>
              ) : filteredConversations.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {convSearch.trim() ? "No matching conversations." : "No saved conversations yet."}
                </p>
              ) : (
                filteredConversations.map((c) => (
                  <div
                    key={c.id}
                    className={`flex items-center justify-between gap-1 rounded-md border px-2.5 py-1.5 text-xs transition-colors ${
                      c.id === activeConvId
                        ? "border-primary bg-primary/10 font-medium text-foreground"
                        : "border-border hover:bg-muted/60"
                    }`}
                  >
                    {renamingConvId === c.id ? (
                      <div className="flex flex-1 items-center gap-1">
                        <Input
                          value={renameTitle}
                          onChange={(e) => setRenameTitle(e.target.value)}
                          className="h-7 text-xs"
                          aria-label="Conversation title"
                        />
                        <button
                          type="button"
                          onClick={() => void handleRenameConversation(c.id)}
                          aria-label="Save title"
                          className="rounded p-1 text-emerald-500 hover:bg-muted"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingConvId(null)}
                          aria-label="Cancel rename"
                          className="rounded p-1 text-muted-foreground hover:bg-muted"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => void loadConversations(c.id, true)}
                          className="flex-1 truncate text-left"
                        >
                          {c.title}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingConvId(c.id);
                            setRenameTitle(c.title);
                          }}
                          aria-label="Rename conversation"
                          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteConversation(c.id)}
                          aria-label="Delete conversation"
                          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </>
                    )}
                  </div>
                ))
              )}
            </div>

            {turns.length === 0 && (
              <div className="border-t border-border pt-3 space-y-2">
                <p className="text-xs font-semibold">Suggested Prompts</p>
                {SAMPLE_PROMPTS.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => void sendPrompt(sample)}
                    className="w-full rounded-lg border border-border px-3 py-2 text-left text-xs transition-colors hover:bg-muted"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            )}

            <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
              <p className="font-semibold text-foreground mb-1 flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                Zero Unapproved Writes
              </p>
              Every proposed transaction, note, task, calendar schedule, habit entry, or record update enters an editable Approval Inbox card first.
            </div>
          </CardContent>
        </Card>

        {/* Chat Stream */}
        <Card className="lg:col-span-8 flex flex-col min-h-[600px]">
          <CardHeader>
            <CardTitle>Assistant Thread</CardTitle>
            <CardDescription>
              Ask across FinanceOS, AcademicOS, CareerOS, TimeOS, BrainOS, HabitOS &amp; VaultOS.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-between gap-4">
            <div ref={chatScrollRef} className="space-y-4 overflow-y-auto max-h-[470px] pr-1">
              {turns.length === 0 && !loadingHistory ? (
                <div className="rounded-xl border border-dashed border-border p-8 text-center space-y-3">
                  <Bot className="mx-auto h-8 w-8 text-primary" />
                  <div>
                    <p className="text-sm font-medium">Ask LifeAI anything about your workspace</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Example: &ldquo;What ESA marks do I need for S in DBMS?&rdquo; or &ldquo;Analyze my imported Sem-5 attendance risk&rdquo;
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                    {SAMPLE_PROMPTS.slice(1, 5).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => void sendPrompt(p)}
                        className="rounded-full border border-border bg-muted/40 px-3 py-1 text-[11px] hover:bg-muted"
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                turns.map((turn, turnIdx) => (
                  <div
                    key={turn.id}
                    className={`rounded-xl border p-4 ${
                      turn.role === "user"
                        ? "ml-8 border-primary/30 bg-primary/5"
                        : "mr-4 border-border bg-card"
                    }`}
                  >
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span className="font-semibold text-foreground">
                        {turn.role === "user" ? "You" : "LifeAI"}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {turn.providerUsed && (
                          <Badge variant="outline">
                            {turn.providerUsed === "gemini"
                              ? `${turn.modelUsed || aiConfig?.selectedModel || "gemini"}`
                              : turn.providerUsed}
                          </Badge>
                        )}
                        {turn.tokenUsage && turn.tokenUsage.total_tokens > 0 && (
                          <Badge variant="secondary">
                            {turn.tokenUsage.prompt_tokens} in / {turn.tokenUsage.completion_tokens} out ({turn.tokenUsage.total_tokens} tok)
                          </Badge>
                        )}
                        {turn.role === "assistant" && turn.content && !turn.isStreaming && (
                          <>
                            <button
                              type="button"
                              onClick={() => copyResponse(turn.content)}
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] hover:bg-muted"
                              aria-label="Copy response"
                            >
                              <Copy className="h-3 w-3" /> Copy
                            </button>
                            {turnIdx === turns.length - 1 && lastUserPrompt && (
                              <button
                                type="button"
                                onClick={() =>
                                  void sendPrompt(lastUserPrompt, { regenerate: true })
                                }
                                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] hover:bg-muted"
                                aria-label="Regenerate response"
                              >
                                <RotateCw className="h-3 w-3" /> Regenerate
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {turn.role === "assistant" ? (
                      <>
                        {turn.isStreaming && !turn.content ? (
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>{streamingStatus || "Generating response..."}</span>
                          </div>
                        ) : (
                          <MarkdownRenderer content={turn.content} />
                        )}
                      </>
                    ) : (
                      <div className="whitespace-pre-wrap text-sm">{turn.content}</div>
                    )}

                    {turn.calculationsExplanation && turn.calculationsExplanation.length > 0 && (
                      <div className="mt-2">
                        <button
                          type="button"
                          onClick={() =>
                            setOpenCalcMap((prev) => ({ ...prev, [turn.id]: !prev[turn.id] }))
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                        >
                          {openCalcMap[turn.id] ? (
                            <ChevronUp className="h-3 w-3" />
                          ) : (
                            <ChevronDown className="h-3 w-3" />
                          )}
                          How this was calculated
                        </button>
                        {openCalcMap[turn.id] && (
                          <div className="mt-1.5 rounded-md border border-border bg-muted/40 p-2.5 text-[11px] text-muted-foreground space-y-1">
                            {turn.calculationsExplanation.map((line, i) => (
                              <p key={i}>• {line}</p>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {turn.toolsUsed && turn.toolsUsed.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {turn.toolsUsed.map((t, i) => (
                          <Badge key={i} variant="secondary" className="gap-1">
                            <Wrench className="h-3 w-3" />
                            {t.tool} ({t.mode})
                          </Badge>
                        ))}
                      </div>
                    )}

                    {turn.citations && turn.citations.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {turn.citations.map((c, i) => (
                          <Link
                            key={i}
                            href={
                              c.sourceType === "document"
                                ? `/vault?docId=${encodeURIComponent(c.id)}`
                                : `/brain?noteId=${encodeURIComponent(c.id)}`
                            }
                          >
                            <Badge variant="outline" className="hover:bg-muted">
                              Source ({c.sourceType}): {c.title}
                            </Badge>
                          </Link>
                        ))}
                      </div>
                    )}

                    {turn.proposals && turn.proposals.length > 0 && (
                      <div className="mt-3 space-y-2 border-t border-border pt-3">
                        <p className="text-xs font-semibold">Pending Approval Action(s):</p>
                        {turn.proposals.map((p) => {
                          const edit = proposalEdits[p.id];
                          return (
                            <div
                              key={p.id}
                              className="space-y-2.5 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <p className="text-xs font-semibold">{p.title}</p>
                                  <p className="text-[11px] text-muted-foreground">
                                    {p.action_type} • {p.summary}
                                  </p>
                                </div>
                                <Badge
                                  variant={
                                    p.status === "executed"
                                      ? "success"
                                      : p.status === "rejected"
                                        ? "destructive"
                                        : "warning"
                                  }
                                >
                                  {p.status}
                                </Badge>
                              </div>

                              {p.status === "pending" && edit && (
                                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                                  {p.action_type === "create_transaction" ? (
                                    <>
                                      <Input
                                        aria-label="Proposal merchant"
                                        placeholder="Merchant"
                                        value={edit.merchant ?? ""}
                                        onChange={(e) =>
                                          setProposalEdits((prev) => ({
                                            ...prev,
                                            [p.id]: { ...edit, merchant: e.target.value },
                                          }))
                                        }
                                      />
                                      <Input
                                        aria-label="Proposal amount"
                                        placeholder="Amount"
                                        value={edit.amountMajor ?? ""}
                                        onChange={(e) =>
                                          setProposalEdits((prev) => ({
                                            ...prev,
                                            [p.id]: { ...edit, amountMajor: e.target.value },
                                          }))
                                        }
                                      />
                                      <Select
                                        aria-label="Proposal type"
                                        value={edit.type ?? "expense"}
                                        onChange={(e) =>
                                          setProposalEdits((prev) => ({
                                            ...prev,
                                            [p.id]: { ...edit, type: e.target.value },
                                          }))
                                        }
                                      >
                                        <option value="expense">Expense</option>
                                        <option value="income">Income</option>
                                        <option value="refund">Refund</option>
                                      </Select>
                                      <Input
                                        aria-label="Proposal category"
                                        placeholder="Category"
                                        value={edit.categoryName ?? ""}
                                        onChange={(e) =>
                                          setProposalEdits((prev) => ({
                                            ...prev,
                                            [p.id]: { ...edit, categoryName: e.target.value },
                                          }))
                                        }
                                      />
                                      <Input
                                        aria-label="Proposal payment method"
                                        placeholder="Payment Method (upi/card/bank)"
                                        value={edit.paymentMethod ?? "upi"}
                                        onChange={(e) =>
                                          setProposalEdits((prev) => ({
                                            ...prev,
                                            [p.id]: { ...edit, paymentMethod: e.target.value },
                                          }))
                                        }
                                      />
                                      <Input
                                        aria-label="Proposal date"
                                        type="date"
                                        value={edit.occurredDate ?? ""}
                                        onChange={(e) =>
                                          setProposalEdits((prev) => ({
                                            ...prev,
                                            [p.id]: { ...edit, occurredDate: e.target.value },
                                          }))
                                        }
                                      />
                                      <Input
                                        className="sm:col-span-2 lg:col-span-3"
                                        aria-label="Proposal notes"
                                        placeholder="Transaction notes"
                                        value={edit.description ?? ""}
                                        onChange={(e) =>
                                          setProposalEdits((prev) => ({
                                            ...prev,
                                            [p.id]: { ...edit, description: e.target.value },
                                          }))
                                        }
                                      />
                                    </>
                                  ) : (
                                    <>
                                      <Input
                                        aria-label="Proposal title"
                                        value={edit.title}
                                        onChange={(e) =>
                                          setProposalEdits((prev) => ({
                                            ...prev,
                                            [p.id]: { ...edit, title: e.target.value },
                                          }))
                                        }
                                      />
                                      {p.action_type === "create_calendar_event" && (
                                        <Input
                                          aria-label="Proposal location"
                                          placeholder="Location"
                                          value={edit.location ?? ""}
                                          onChange={(e) =>
                                            setProposalEdits((prev) => ({
                                              ...prev,
                                              [p.id]: { ...edit, location: e.target.value },
                                            }))
                                          }
                                        />
                                      )}
                                      {p.action_type === "create_task" && (
                                        <Select
                                          aria-label="Proposal priority"
                                          value={edit.priority ?? "medium"}
                                          onChange={(e) =>
                                            setProposalEdits((prev) => ({
                                              ...prev,
                                              [p.id]: { ...edit, priority: e.target.value },
                                            }))
                                          }
                                        >
                                          <option value="low">Low</option>
                                          <option value="medium">Medium</option>
                                          <option value="high">High</option>
                                          <option value="urgent">Urgent</option>
                                        </Select>
                                      )}
                                    </>
                                  )}
                                </div>
                              )}

                              {p.status === "pending" && (
                                <div className="flex gap-2">
                                  <Button
                                    size="sm"
                                    onClick={() =>
                                      void handleProposalDecision(turn.id, p, "approve")
                                    }
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" /> Approve &amp; Execute
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() =>
                                      void handleProposalDecision(turn.id, p, "reject")
                                    }
                                  >
                                    <XCircle className="h-3.5 w-3.5" /> Reject
                                  </Button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            {sending && streamingStatus && (
              <div className="flex items-center justify-between rounded-md border border-border bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
                <span>{streamingStatus}</span>
                <Button size="sm" variant="outline" onClick={stopStreaming} className="h-7 text-xs">
                  <Square className="h-3 w-3" /> Stop
                </Button>
              </div>
            )}

            <LifeAiPluginsBar
              aiConfig={aiConfig}
              onInsertPrompt={(prompt) => setInput(prompt)}
            />

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendPrompt(input);
              }}
              className="flex gap-2"
            >
              <Input
                aria-label="Ask LifeAI a question"
                placeholder="Ask LifeAI about spending, SGPA, attendance, career match, notes, or propose a record..."
                value={input}
                onChange={(e) => setInput(e.target.value)}
              />
              <VoiceCaptureButton
                disabled={sending}
                onTranscript={(spoken) =>
                  setInput((prev) => (prev ? `${prev} ${spoken}` : spoken))
                }
              />
              {sending ? (
                <Button type="button" variant="destructive" onClick={stopStreaming}>
                  <Square className="h-4 w-4" />
                  Stop
                </Button>
              ) : (
                <Button type="submit" disabled={!input.trim()}>
                  <Send className="h-4 w-4" />
                  Ask
                </Button>
              )}
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
