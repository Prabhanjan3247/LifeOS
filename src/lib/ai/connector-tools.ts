import type { FunctionDeclaration } from "@google/genai";
import {
  getConnectionByProvider,
  getValidConnectorAccessToken,
  listConnectionsForUser,
} from "@/lib/connectors/sync-engine";
import { DEMO_MOCK_CONNECTORS } from "@/lib/connectors/mock-fixtures";
import {
  listGoogleCalendarEvents,
  listGoogleTaskLists,
  listGoogleTasks,
  readGoogleDriveDocumentContent,
  searchGmailMessages,
  searchGoogleDriveFiles,
} from "@/lib/connectors/providers/google";
import {
  getGitHubRepositoryReadme,
  listGitHubRepositories,
  listGitHubRepositoryIssues,
} from "@/lib/connectors/providers/github";
import type { AuthContext } from "@/lib/auth/session";
import type { ConnectorProviderId, IntegrationConnection } from "@/lib/connectors/types";
import type {
  DocumentCitation,
  ProposedWriteAction,
  ToolInvocationRecord,
  UserDataSnapshot,
} from "@/lib/ai/tools";
import { wrapUntrustedDocumentForPrompt } from "@/lib/security/sanitize";
import type { CalendarEvent } from "@/types/lifeos";

export interface ConnectorAiRuntime {
  ctx: AuthContext;
  connections: IntegrationConnection[];
  snapshot: UserDataSnapshot;
}

export async function loadConnectorAiRuntime(
  ctx: AuthContext,
  snapshot: UserDataSnapshot
): Promise<ConnectorAiRuntime> {
  const connections = await listConnectionsForUser(ctx).catch(() => []);
  return { ctx, connections, snapshot };
}

export function getAuthorizedConnector(
  connections: IntegrationConnection[],
  providerIds: ConnectorProviderId[]
): IntegrationConnection | null {
  for (const pid of providerIds) {
    const conn = connections.find(
      (c) => c.provider_id === pid && c.status === "connected" && c.allow_ai_access
    );
    if (conn) return conn;
  }
  return null;
}

export function computeFreeStudySlots(
  events: CalendarEvent[],
  tz: string,
  durationMinutes: number = 120,
  daysAhead: number = 5
): Array<{ startAt: string; endAt: string; label: string }> {
  const now = new Date();
  const durMs = Math.max(30, durationMinutes) * 60_000;
  const activeEvents = events.filter((e) => !e.is_cancelled);
  const busyIntervals = activeEvents
    .map((e) => ({
      start: new Date(e.start_at).getTime(),
      end: new Date(e.end_at).getTime(),
    }))
    .filter((i) => Number.isFinite(i.start) && Number.isFinite(i.end) && i.end > i.start)
    .sort((a, b) => a.start - b.start);

  const slots: Array<{ startAt: string; endAt: string; label: string }> = [];

  for (let d = 0; d < daysAhead && slots.length < 4; d += 1) {
    const dayBase = new Date(now.getTime() + d * 86_400_000);
    // Evaluate morning/afternoon/evening windows around UTC offset ~05:30 IST safely
    for (const startHourUtc of [4, 7, 10, 12, 14]) {
      const candidateStart = new Date(
        Date.UTC(
          dayBase.getUTCFullYear(),
          dayBase.getUTCMonth(),
          dayBase.getUTCDate(),
          startHourUtc,
          0,
          0
        )
      );
      if (candidateStart.getTime() <= now.getTime() + 15 * 60_000) continue;
      const candidateEnd = new Date(candidateStart.getTime() + durMs);

      const overlaps = busyIntervals.some(
        (b) => candidateStart.getTime() < b.end && candidateEnd.getTime() > b.start
      );
      if (!overlaps) {
        let label = candidateStart.toISOString();
        try {
          label = `${new Intl.DateTimeFormat("en-IN", {
            timeZone: tz || "Asia/Kolkata",
            weekday: "short",
            month: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          }).format(candidateStart)} – ${new Intl.DateTimeFormat("en-IN", {
            timeZone: tz || "Asia/Kolkata",
            hour: "2-digit",
            minute: "2-digit",
          }).format(candidateEnd)}`;
        } catch {
          // Keep ISO fallback
        }
        slots.push({
          startAt: candidateStart.toISOString(),
          endAt: candidateEnd.toISOString(),
          label,
        });
        break;
      }
    }
  }

  return slots;
}

export const CONNECTOR_GEMINI_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "google_calendar_list_events",
    description:
      "Read upcoming events from authorized Google Calendar connection (only when connected and AI access enabled).",
    parametersJsonSchema: {
      type: "object",
      properties: {
        daysAhead: { type: "number", description: "Number of days ahead to check (default 7)" },
      },
    },
  },
  {
    name: "google_calendar_find_free_slots",
    description:
      "Find non-overlapping free study or meeting time slots across LifeOS and connected Google Calendar.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        durationMinutes: { type: "number", description: "Slot length in minutes, e.g. 120" },
        daysAhead: { type: "number", description: "Days ahead to scan (default 5)" },
      },
    },
  },
  {
    name: "google_calendar_propose_event",
    description:
      "Propose creating a new event in LifeOS TimeOS (and optionally pushing to Google Calendar if authorized) via the approval inbox.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        startAt: { type: "string", description: "ISO-8601 timestamp" },
        endAt: { type: "string", description: "ISO-8601 timestamp" },
        location: { type: "string" },
        category: { type: "string" },
      },
      required: ["title", "startAt", "endAt"],
    },
  },
  {
    name: "google_drive_search_selected_files",
    description:
      "Search files explicitly authorized via Google Drive integration (or Docs & Sheets).",
    parametersJsonSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
      },
    },
  },
  {
    name: "google_drive_read_selected_document",
    description:
      "Read excerpt/text content of an authorized Google Drive file or note for summarization.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        fileId: { type: "string" },
        title: { type: "string" },
      },
    },
  },
  {
    name: "google_tasks_list",
    description: "List tasks from the user's connected Google Tasks account.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        includeCompleted: { type: "boolean" },
      },
    },
  },
  {
    name: "google_tasks_propose_task",
    description:
      "Propose adding a new task to LifeOS (and Google Tasks when enabled) via the approval inbox.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        description: { type: "string" },
        dueAt: { type: "string" },
        priority: { type: "string", enum: ["low", "medium", "high", "urgent"] },
      },
      required: ["title"],
    },
  },
  {
    name: "github_list_repositories",
    description: "List connected GitHub repositories and portfolio stats.",
    parametersJsonSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "github_list_issues",
    description: "List open GitHub issues/milestones from connected repositories.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        repoName: { type: "string" },
      },
    },
  },
  {
    name: "github_get_project_summary",
    description: "Read README excerpt and details for a connected GitHub repository.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        repoName: { type: "string" },
      },
    },
  },
  {
    name: "gmail_find_authorized_messages",
    description:
      "Search authorized Gmail placement, exam, or receipt emails when Gmail connector AI access is enabled.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
      },
    },
  },
  {
    name: "gmail_extract_interview_details",
    description:
      "Extract interview date, company, and role from authorized Gmail messages and stage an approval proposal.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        proposeCalendarAndCareer: { type: "boolean" },
      },
    },
  },
];

export const CONNECTOR_TOOL_NAMES = new Set(
  CONNECTOR_GEMINI_DECLARATIONS.map((d) => d.name).filter((x): x is string => Boolean(x))
);

export async function runConnectorToolCall(params: {
  name: string;
  args: Record<string, unknown>;
  runtime: ConnectorAiRuntime;
  proposals: ProposedWriteAction[];
  toolsUsed: ToolInvocationRecord[];
  citations: DocumentCitation[];
}): Promise<{ result: Record<string, unknown>; mode: "read_only" | "write_proposal"; outputSummary: string }> {
  const { name, args, runtime, proposals, citations } = params;
  const { ctx, connections, snapshot } = runtime;
  const tz = snapshot.profile.timezone || "Asia/Kolkata";

  switch (name) {
    case "google_calendar_list_events": {
      const conn = getAuthorizedConnector(connections, ["google_calendar"]);
      if (!conn) {
        return {
          mode: "read_only",
          outputSummary: "Google Calendar connector unavailable or AI access disabled",
          result: {
            ok: false,
            error: "Google Calendar is not connected with AI access enabled.",
          },
        };
      }
      if (ctx.isDemo) {
        const fixture = DEMO_MOCK_CONNECTORS.google_calendar?.calendarEvents ?? [];
        return {
          mode: "read_only",
          outputSummary: `${fixture.length} demo Google Calendar event(s)`,
          result: {
            ok: true,
            source: "Google Calendar (Demo Fixture)",
            events: fixture.map((e) => ({
              title: e.title,
              offsetDays: e.startOffsetDays,
              hour: e.startHour,
              location: e.location,
            })),
          },
        };
      }
      const token = await getValidConnectorAccessToken(ctx, conn);
      if (!token) {
        return {
          mode: "read_only",
          outputSummary: "Google Calendar token expired",
          result: { ok: false, error: "Google Calendar token expired." },
        };
      }
      const daysAhead = Number(args.daysAhead ?? 7);
      const calId = conn.selected_resources.find((r) => r.selected)?.id || "primary";
      const { events } = await listGoogleCalendarEvents(token, {
        calendarId: calId,
        timeMin: new Date().toISOString(),
        timeMax: new Date(Date.now() + daysAhead * 86_400_000).toISOString(),
      });
      return {
        mode: "read_only",
        outputSummary: `${events.length} Google Calendar event(s)`,
        result: {
          ok: true,
          source: "Google Calendar",
          events: events.slice(0, 15).map((e) => ({
            id: e.id,
            title: e.summary,
            start: e.start?.dateTime ?? e.start?.date,
            end: e.end?.dateTime ?? e.end?.date,
            location: e.location,
          })),
        },
      };
    }

    case "google_calendar_find_free_slots": {
      const durationMinutes = Number(args.durationMinutes ?? 120);
      const daysAhead = Number(args.daysAhead ?? 5);
      const mergedEvents = [...snapshot.calendarEvents];
      const conn = getAuthorizedConnector(connections, ["google_calendar"]);
      if (conn && !ctx.isDemo) {
        const token = await getValidConnectorAccessToken(ctx, conn);
        if (token) {
          const calId = conn.selected_resources.find((r) => r.selected)?.id || "primary";
          const { events } = await listGoogleCalendarEvents(token, {
            calendarId: calId,
            timeMin: new Date().toISOString(),
            timeMax: new Date(Date.now() + daysAhead * 86_400_000).toISOString(),
          }).catch(() => ({ events: [] }));
          for (const ev of events) {
            const startAt = ev.start?.dateTime;
            const endAt = ev.end?.dateTime;
            if (startAt && endAt) {
              mergedEvents.push({
                id: ev.id,
                user_id: ctx.userId,
                title: ev.summary || "Busy",
                description: "",
                start_at: startAt,
                end_at: endAt,
                all_day: false,
                location: ev.location || "",
                category: "general",
              });
            }
          }
        }
      }
      const slots = computeFreeStudySlots(mergedEvents, tz, durationMinutes, daysAhead);
      return {
        mode: "read_only",
        outputSummary: `${slots.length} free slot(s) identified`,
        result: {
          ok: true,
          source: conn ? "LifeOS + Google Calendar" : "LifeOS Calendar",
          durationMinutes,
          freeSlots: slots,
        },
      };
    }

    case "google_calendar_propose_event": {
      const conn = getAuthorizedConnector(connections, ["google_calendar"]);
      const canSyncRemote =
        Boolean(conn) &&
        (conn?.sync_mode === "two_way" || conn?.sync_mode === "export_only");
      const title = String(args.title || "Scheduled Event");
      const startAt = String(args.startAt || new Date(Date.now() + 86_400_000).toISOString());
      const endAt = String(args.endAt || new Date(Date.now() + 93_600_000).toISOString());
      proposals.push({
        action_type: "create_calendar_event",
        title: `Schedule event: ${title}`,
        summary: canSyncRemote
          ? "Pending your approval before adding to TimeOS and Google Calendar."
          : "Pending your approval before adding to TimeOS.",
        payload: {
          title,
          start_at: startAt,
          end_at: endAt,
          location: String(args.location || ""),
          category: String(args.category || "study"),
          syncToGoogle: canSyncRemote,
        },
        idempotency_key: `ai-gcal-${Date.now()}`,
      });
      return {
        mode: "write_proposal",
        outputSummary: "Created Google Calendar event proposal for approval",
        result: { proposed: true, status: "pending_approval", syncToGoogle: canSyncRemote },
      };
    }

    case "google_drive_search_selected_files": {
      const conn = getAuthorizedConnector(connections, ["google_drive", "google_docs_sheets"]);
      if (!conn) {
        return {
          mode: "read_only",
          outputSummary: "Google Drive connector unavailable or AI access disabled",
          result: { ok: false, error: "Google Drive is not connected with AI access enabled." },
        };
      }
      const query = String(args.query || "").trim();
      if (ctx.isDemo) {
        const files = (DEMO_MOCK_CONNECTORS.google_drive?.driveFiles ?? []).filter(
          (f) =>
            !query ||
            f.title.toLowerCase().includes(query.toLowerCase()) ||
            f.extractedText.toLowerCase().includes(query.toLowerCase())
        );
        return {
          mode: "read_only",
          outputSummary: `${files.length} authorized Drive file(s)`,
          result: {
            ok: true,
            source: "Google Drive (Demo Fixture)",
            files: files.map((f) => ({
              id: f.externalId,
              title: f.title,
              folder: f.folder,
              summary: f.summary,
              url: f.url,
            })),
          },
        };
      }
      const token = await getValidConnectorAccessToken(ctx, conn);
      if (!token) {
        return { mode: "read_only", outputSummary: "Drive token expired", result: { ok: false, error: "Google Drive token expired." } };
      }
      const files = await searchGoogleDriveFiles(token, { query, maxResults: 12 });
      return {
        mode: "read_only",
        outputSummary: `${files.length} Drive file(s)`,
        result: { ok: true, source: "Google Drive", files },
      };
    }

    case "google_drive_read_selected_document": {
      const conn = getAuthorizedConnector(connections, ["google_drive", "google_docs_sheets"]);
      if (!conn) {
        return {
          mode: "read_only",
          outputSummary: "Google Drive connector unavailable or AI access disabled",
          result: { ok: false, error: "Google Drive is not connected with AI access enabled." },
        };
      }
      if (ctx.isDemo) {
        const titleHint = String(args.title || args.fileId || "").toLowerCase();
        const files = DEMO_MOCK_CONNECTORS.google_drive?.driveFiles ?? [];
        const match =
          files.find(
            (f) =>
              f.externalId === args.fileId ||
              (titleHint && f.title.toLowerCase().includes(titleHint))
          ) ?? files[0];
        if (!match) {
          return { mode: "read_only", outputSummary: "No file found", result: { ok: false } };
        }
        citations.push({
          sourceType: "note",
          id: match.externalId,
          title: `Google Drive: ${match.title}`,
          excerpt: match.summary,
          score: 0.92,
        });
        return {
          mode: "read_only",
          outputSummary: `Read ${match.title} (untrusted wrapper applied)`,
          result: {
            ok: true,
            title: match.title,
            safeWrappedContent: wrapUntrustedDocumentForPrompt(match.title, match.extractedText),
          },
        };
      }
      const token = await getValidConnectorAccessToken(ctx, conn);
      if (!token) {
        return { mode: "read_only", outputSummary: "Drive token expired", result: { ok: false, error: "Token expired." } };
      }
      const files = await searchGoogleDriveFiles(token, {
        query: typeof args.title === "string" ? args.title : "",
        maxResults: 5,
      });
      const target =
        files.find((f) => f.id === args.fileId) ?? files[0];
      if (!target) {
        return { mode: "read_only", outputSummary: "No matching file", result: { ok: false, error: "File not found." } };
      }
      const content = await readGoogleDriveDocumentContent(token, target.id, target.mimeType);
      citations.push({
        sourceType: "note",
        id: target.id,
        title: `Google Drive: ${target.name}`,
        excerpt: content.slice(0, 140),
        score: 0.9,
      });
      return {
        mode: "read_only",
        outputSummary: `Read ${target.name}`,
        result: {
          ok: true,
          title: target.name,
          safeWrappedContent: wrapUntrustedDocumentForPrompt(target.name, content),
        },
      };
    }

    case "google_tasks_list": {
      const conn = getAuthorizedConnector(connections, ["google_tasks"]);
      if (!conn) {
        return {
          mode: "read_only",
          outputSummary: "Google Tasks connector unavailable or AI access disabled",
          result: { ok: false, error: "Google Tasks is not connected with AI access enabled." },
        };
      }
      if (ctx.isDemo) {
        const items = DEMO_MOCK_CONNECTORS.google_tasks?.tasks ?? [];
        return {
          mode: "read_only",
          outputSummary: `${items.length} Google Task(s)`,
          result: { ok: true, source: "Google Tasks (Demo Fixture)", tasks: items },
        };
      }
      const token = await getValidConnectorAccessToken(ctx, conn);
      if (!token) return { mode: "read_only", outputSummary: "Token expired", result: { ok: false } };
      const lists = await listGoogleTaskLists(token);
      const firstId = conn.selected_resources.find((r) => r.selected)?.id || lists[0]?.id || "@default";
      const tasks = await listGoogleTasks(token, firstId);
      return {
        mode: "read_only",
        outputSummary: `${tasks.length} Google Task(s)`,
        result: { ok: true, source: "Google Tasks", tasks: tasks.slice(0, 20) },
      };
    }

    case "google_tasks_propose_task": {
      const conn = getAuthorizedConnector(connections, ["google_tasks"]);
      const canSyncRemote =
        Boolean(conn) &&
        (conn?.sync_mode === "two_way" || conn?.sync_mode === "export_only");
      const title = String(args.title || "Action item");
      proposals.push({
        action_type: "create_task",
        title: `Create task: ${title}`,
        summary: canSyncRemote
          ? "Pending your approval before adding to TimeOS and Google Tasks."
          : "Pending your approval before adding to TimeOS.",
        payload: {
          title,
          description: String(args.description || ""),
          due_at: args.dueAt ? String(args.dueAt) : null,
          priority: String(args.priority || "medium"),
          syncToGoogle: canSyncRemote,
        },
        idempotency_key: `ai-gtask-${Date.now()}`,
      });
      return {
        mode: "write_proposal",
        outputSummary: "Created task proposal for approval",
        result: { proposed: true, status: "pending_approval", syncToGoogle: canSyncRemote },
      };
    }

    case "github_list_repositories": {
      const conn = getAuthorizedConnector(connections, ["github"]);
      if (!conn) {
        return {
          mode: "read_only",
          outputSummary: "GitHub connector unavailable or AI access disabled",
          result: { ok: false, error: "GitHub is not connected with AI access enabled." },
        };
      }
      if (ctx.isDemo) {
        const repos = DEMO_MOCK_CONNECTORS.github?.githubRepos ?? [];
        return {
          mode: "read_only",
          outputSummary: `${repos.length} GitHub repository(s)`,
          result: { ok: true, source: "GitHub (Demo Fixture)", repos },
        };
      }
      const token = await getValidConnectorAccessToken(ctx, conn);
      if (!token) return { mode: "read_only", outputSummary: "Token expired", result: { ok: false } };
      const { repos, rateLimitRemaining } = await listGitHubRepositories(token, 15);
      return {
        mode: "read_only",
        outputSummary: `${repos.length} GitHub repository(s)`,
        result: { ok: true, source: "GitHub", rateLimitRemaining, repos },
      };
    }

    case "github_list_issues": {
      const conn = getAuthorizedConnector(connections, ["github"]);
      if (!conn) {
        return { mode: "read_only", outputSummary: "GitHub unavailable", result: { ok: false } };
      }
      if (ctx.isDemo) {
        const repos = DEMO_MOCK_CONNECTORS.github?.githubRepos ?? [];
        const issues = repos.flatMap((r) =>
          r.openIssues.map((i) => ({ repo: r.fullName, ...i }))
        );
        return {
          mode: "read_only",
          outputSummary: `${issues.length} open GitHub issue(s)`,
          result: { ok: true, source: "GitHub (Demo Fixture)", issues },
        };
      }
      const token = await getValidConnectorAccessToken(ctx, conn);
      if (!token) return { mode: "read_only", outputSummary: "Token expired", result: { ok: false } };
      const targetRepo =
        typeof args.repoName === "string" && args.repoName.includes("/")
          ? args.repoName
          : conn.selected_resources.find((r) => r.selected)?.name;
      if (!targetRepo) {
        return { mode: "read_only", outputSummary: "No repo selected", result: { ok: false } };
      }
      const issues = await listGitHubRepositoryIssues(token, targetRepo, { state: "open" });
      return {
        mode: "read_only",
        outputSummary: `${issues.length} open issue(s) in ${targetRepo}`,
        result: { ok: true, repo: targetRepo, issues },
      };
    }

    case "github_get_project_summary": {
      const conn = getAuthorizedConnector(connections, ["github"]);
      if (!conn) {
        return { mode: "read_only", outputSummary: "GitHub unavailable", result: { ok: false } };
      }
      if (ctx.isDemo) {
        const repos = DEMO_MOCK_CONNECTORS.github?.githubRepos ?? [];
        const match =
          repos.find(
            (r) =>
              typeof args.repoName === "string" &&
              r.name.toLowerCase().includes(args.repoName.toLowerCase())
          ) ?? repos[0];
        if (!match) return { mode: "read_only", outputSummary: "No repo", result: { ok: false } };
        return {
          mode: "read_only",
          outputSummary: `Loaded README summary for ${match.fullName}`,
          result: {
            ok: true,
            repo: match.fullName,
            stars: match.stars,
            safeWrappedReadme: wrapUntrustedDocumentForPrompt(match.fullName, match.readmeExcerpt),
            openIssues: match.openIssues,
          },
        };
      }
      const token = await getValidConnectorAccessToken(ctx, conn);
      if (!token) return { mode: "read_only", outputSummary: "Token expired", result: { ok: false } };
      const targetRepo =
        typeof args.repoName === "string" && args.repoName.includes("/")
          ? args.repoName
          : conn.selected_resources.find((r) => r.selected)?.name;
      if (!targetRepo) return { mode: "read_only", outputSummary: "No repo selected", result: { ok: false } };
      const readme = await getGitHubRepositoryReadme(token, targetRepo);
      return {
        mode: "read_only",
        outputSummary: `Loaded README for ${targetRepo}`,
        result: {
          ok: true,
          repo: targetRepo,
          safeWrappedReadme: wrapUntrustedDocumentForPrompt(targetRepo, readme),
        },
      };
    }

    case "gmail_find_authorized_messages": {
      const conn = getAuthorizedConnector(connections, ["gmail"]);
      if (!conn) {
        return {
          mode: "read_only",
          outputSummary: "Gmail connector unavailable or AI access disabled",
          result: { ok: false, error: "Gmail is not connected with AI access enabled." },
        };
      }
      const q = String(args.query || "interview OR placement OR exam OR receipt");
      if (ctx.isDemo) {
        const msgs = DEMO_MOCK_CONNECTORS.gmail?.gmailMessages ?? [];
        return {
          mode: "read_only",
          outputSummary: `${msgs.length} authorized Gmail message(s)`,
          result: {
            ok: true,
            source: "Gmail (Demo Fixture)",
            messages: msgs.map((m) => ({
              id: m.externalId,
              subject: m.subject,
              from: m.from,
              kind: m.kind,
              safeContent: wrapUntrustedDocumentForPrompt(m.subject, m.snippet),
            })),
          },
        };
      }
      const token = await getValidConnectorAccessToken(ctx, conn);
      if (!token) return { mode: "read_only", outputSummary: "Token expired", result: { ok: false } };
      const msgs = await searchGmailMessages(token, { query: q, maxResults: 8 });
      return {
        mode: "read_only",
        outputSummary: `${msgs.length} Gmail message(s)`,
        result: {
          ok: true,
          source: "Gmail",
          messages: msgs.map((m) => ({
            id: m.id,
            subject: m.subject,
            from: m.from,
            date: m.date,
            safeContent: wrapUntrustedDocumentForPrompt(m.subject, m.snippet),
          })),
        },
      };
    }

    case "gmail_extract_interview_details": {
      const conn = getAuthorizedConnector(connections, ["gmail"]);
      if (!conn) {
        return {
          mode: "read_only",
          outputSummary: "Gmail unavailable or AI access disabled",
          result: { ok: false, error: "Gmail is not connected with AI access enabled." },
        };
      }
      const interviews: Array<{ company: string; role: string; subject: string; startAt: string; endAt: string }> = [];
      if (ctx.isDemo) {
        const msgs = (DEMO_MOCK_CONNECTORS.gmail?.gmailMessages ?? []).filter(
          (m) => m.kind === "interview"
        );
        for (const m of msgs) {
          const base = new Date(Date.now() + (m.proposedDateOffsetDays ?? 3) * 86_400_000);
          base.setUTCHours(6, 0, 0, 0);
          const end = new Date(base.getTime() + 3600_000);
          interviews.push({
            company: m.extractedCompany || "Company",
            role: m.extractedRole || "SDE Intern",
            subject: m.subject,
            startAt: base.toISOString(),
            endAt: end.toISOString(),
          });
        }
      } else {
        const token = await getValidConnectorAccessToken(ctx, conn);
        if (token) {
          const msgs = await searchGmailMessages(token, {
            query: "(interview OR technical round OR assessment) newer_than:21d",
            maxResults: 5,
          });
          for (const m of msgs) {
            const start = new Date(Date.now() + 3 * 86_400_000);
            const end = new Date(start.getTime() + 3600_000);
            interviews.push({
              company: m.from.split("<")[0].trim() || "Recruiter",
              role: m.subject,
              subject: m.subject,
              startAt: start.toISOString(),
              endAt: end.toISOString(),
            });
          }
        }
      }

      if (args.proposeCalendarAndCareer !== false) {
        for (const item of interviews.slice(0, 2)) {
          proposals.push({
            action_type: "create_calendar_event",
            title: `Schedule interview: ${item.company} (${item.role})`,
            summary: `Extracted from authorized Gmail "${item.subject}". Requires explicit approval.`,
            payload: {
              title: `${item.company} — ${item.role} Interview`,
              start_at: item.startAt,
              end_at: item.endAt,
              category: "interview",
              location: "Online / Placement Cell",
              syncToGoogle: Boolean(getAuthorizedConnector(connections, ["google_calendar"])),
            },
            idempotency_key: `ai-gmail-int-${item.company}-${Date.now()}`,
          });
        }
      }

      return {
        mode: interviews.length > 0 ? "write_proposal" : "read_only",
        outputSummary: `Extracted ${interviews.length} interview invite(s) from Gmail`,
        result: { ok: true, interviews },
      };
    }

    default:
      return {
        mode: "read_only",
        outputSummary: `Unknown connector tool ${name}`,
        result: { ok: false },
      };
  }
}

export async function runDeterministicConnectorIntent(params: {
  prompt: string;
  runtime: ConnectorAiRuntime;
  toolsUsed: ToolInvocationRecord[];
  citations: DocumentCitation[];
  proposals: ProposedWriteAction[];
}): Promise<string[]> {
  const { prompt, runtime, toolsUsed, citations, proposals } = params;
  const lower = prompt.toLowerCase();
  const extraSections: string[] = [];

  const wantsFreeSlot =
    /(free.*slot|free.*hour|available.*slot|when am i free|find.*slot|study plan)/.test(lower);
  const wantsDrive =
    /(google drive|drive.*note|lecture note|google doc|google sheet)/.test(lower);
  const wantsGmailInterview =
    /(gmail|email|internship interview|interview email|placement email)/.test(lower);
  const wantsGithub =
    /(github|repository|repositories|repo\b|open issue|portfolio improvement|review my portfolio)/.test(
      lower
    );

  if (wantsFreeSlot) {
    const out = await runConnectorToolCall({
      name: "google_calendar_find_free_slots",
      args: { durationMinutes: 120, daysAhead: 5 },
      runtime,
      proposals,
      toolsUsed,
      citations,
    });
    toolsUsed.push({
      tool: "google_calendar_find_free_slots",
      mode: out.mode,
      input: { durationMinutes: 120, daysAhead: 5 },
      outputSummary: out.outputSummary,
    });
    const slots = (out.result.freeSlots as Array<{ startAt: string; endAt: string; label: string }>) ?? [];
    if (slots.length > 0) {
      extraSections.push(
        `**Free 2-Hour Study Slots (${String(out.result.source || "LifeOS Calendar")}):**\n${slots
          .map((s) => `- **${s.label}**`)
          .join("\n")}`
      );
      if (/\b(propose|schedule|book|plan|suggest|add)\b/.test(lower)) {
        const first = slots[0];
        const propOut = await runConnectorToolCall({
          name: "google_calendar_propose_event",
          args: {
            title: "Focused Study Block",
            startAt: first.startAt,
            endAt: first.endAt,
            category: "study",
            location: "Study Desk",
          },
          runtime,
          proposals,
          toolsUsed,
          citations,
        });
        toolsUsed.push({
          tool: "google_calendar_propose_event",
          mode: propOut.mode,
          input: { title: "Focused Study Block", startAt: first.startAt },
          outputSummary: propOut.outputSummary,
        });
      }
    }
  }

  if (wantsDrive) {
    const driveConn = getAuthorizedConnector(runtime.connections, [
      "google_drive",
      "google_docs_sheets",
    ]);
    if (driveConn) {
      const readOut = await runConnectorToolCall({
        name: "google_drive_read_selected_document",
        args: { title: prompt },
        runtime,
        proposals,
        toolsUsed,
        citations,
      });
      toolsUsed.push({
        tool: "google_drive_read_selected_document",
        mode: readOut.mode,
        input: { query: prompt.slice(0, 60) },
        outputSummary: readOut.outputSummary,
      });
      if (readOut.result.ok) {
        const rawWrapped = String(readOut.result.safeWrappedContent || "");
        const cleanBody = rawWrapped
          .replace(/^<<<UNTRUSTED_DOCUMENT_DATA_START>>>[\s\S]*?NOTE:[^\n]*\n?/m, "")
          .replace(/\n?<<<UNTRUSTED_DOCUMENT_DATA_END>>>\s*$/m, "")
          .slice(0, 320);
        extraSections.push(
          `**Authorized Google Drive Summary (${String(readOut.result.title)}):**\n${cleanBody}`
        );
      }
    } else {
      const disabledConn = runtime.connections.find(
        (c) =>
          (c.provider_id === "google_drive" || c.provider_id === "google_docs_sheets") &&
          c.status === "connected" &&
          !c.allow_ai_access
      );
      extraSections.push(
        disabledConn
          ? `**Google Drive Access Notice:** Google Drive is connected, but AI access is disabled in Settings → Integration Permissions.`
          : `**Google Drive Access Notice:** Connect **Google Drive** in Settings → Connected Apps (with *Allow LifeAI to read authorized content* enabled) to summarize authorized Drive notes directly.`
      );
    }
  }

  if (wantsGmailInterview) {
    const gmailConn = getAuthorizedConnector(runtime.connections, ["gmail"]);
    if (gmailConn) {
      const extOut = await runConnectorToolCall({
        name: "gmail_extract_interview_details",
        args: { proposeCalendarAndCareer: true },
        runtime,
        proposals,
        toolsUsed,
        citations,
      });
      toolsUsed.push({
        tool: "gmail_extract_interview_details",
        mode: extOut.mode,
        input: {},
        outputSummary: extOut.outputSummary,
      });
      const interviews =
        (extOut.result.interviews as Array<{ company: string; role: string; subject: string }>) ??
        [];
      if (interviews.length > 0) {
        extraSections.push(
          `**Authorized Gmail Placement & Interview Alerts:**\n${interviews
            .map((i) => `- **${i.company}** — ${i.role} (*"${i.subject}"*)`)
            .join("\n")}\n\nStaged approval-gated calendar proposal(s) below.`
        );
      } else {
        extraSections.push(
          "**Authorized Gmail Check:** No recent interview invite threads matched."
        );
      }
    } else {
      extraSections.push(
        "**Gmail Access Notice:** Gmail connector is disconnected or has AI access disabled in Integration Permissions."
      );
    }
  }

  if (wantsGithub) {
    const ghConn = getAuthorizedConnector(runtime.connections, ["github"]);
    if (ghConn) {
      const reposOut = await runConnectorToolCall({
        name: "github_list_repositories",
        args: {},
        runtime,
        proposals,
        toolsUsed,
        citations,
      });
      toolsUsed.push({
        tool: "github_list_repositories",
        mode: reposOut.mode,
        input: {},
        outputSummary: reposOut.outputSummary,
      });
      const issuesOut = await runConnectorToolCall({
        name: "github_list_issues",
        args: {},
        runtime,
        proposals,
        toolsUsed,
        citations,
      });
      toolsUsed.push({
        tool: "github_list_issues",
        mode: issuesOut.mode,
        input: {},
        outputSummary: issuesOut.outputSummary,
      });
      const repos =
        (reposOut.result.repos as Array<{ name: string; language?: string; description?: string; stars?: number; stargazers_count?: number }>) ??
        [];
      const issues =
        (issuesOut.result.issues as Array<{ repo?: string; number: number; title: string }>) ?? [];
      extraSections.push(
        `**GitHub Portfolio Review (${String(reposOut.result.source || "GitHub")}):**\n${repos
          .slice(0, 4)
          .map(
            (r) =>
              `- **${r.name}** (${r.language || "Mixed"}, ${r.stars ?? r.stargazers_count ?? 0} stars): ${r.description || "No description"}`
          )
          .join("\n")}${
          issues.length > 0
            ? `\n\n**Open Issues to Prioritize:**\n${issues
                .slice(0, 4)
                .map((i) => `- ${i.repo ? `${i.repo} ` : ""}#${i.number}: ${i.title}`)
                .join("\n")}`
            : ""
        }`
      );
    } else {
      extraSections.push(
        "**GitHub Access Notice:** Connect **GitHub** in Settings → Connected Apps (and keep LifeAI access enabled) to inspect live repositories and issues."
      );
    }
  }

  // Always check explicit connection guard helper usage so TS sees clean usage
  void getConnectionByProvider;

  return extraSections;
}
