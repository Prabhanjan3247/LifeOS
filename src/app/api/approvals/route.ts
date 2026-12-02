import { z } from "zod";
import { ApiError, handleApiError, ok } from "@/lib/api/http";
import { persistDemoSyncCookie, requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { getProfile, listTable, recordAuditLog } from "@/lib/data/repository";
import {
  getConnectionByProvider,
  getValidConnectorAccessToken,
} from "@/lib/connectors/sync-engine";
import { createGoogleCalendarEvent, createGoogleTask } from "@/lib/connectors/providers/google";
import { parseUserDateTimeToUtcIso } from "@/lib/utils";
import type {
  ApprovalRequest,
  CalendarEvent,
  EntityLink,
  FinancialAccount,
  Habit,
  HabitLog,
  JobApplication,
  KnowledgeNote,
  Subscription,
  TaskItem,
  Transaction,
  VaultDocument,
} from "@/types/lifeos";

const ReviewApprovalSchema = z.object({
  id: z.string().min(1),
  decision: z.enum(["approve", "reject", "discard"]),
  editedPayload: z.record(z.string(), z.unknown()).optional(),
});

export async function GET() {
  try {
    const ctx = await requireAuthContext("approvals:get");
    const approvals = await listTable<ApprovalRequest>(
      ctx,
      "approval_requests",
      (s) => s.approvalRequests,
      { column: "created_at" }
    );
    return ok({ approvals });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireAuthContext("approvals:post");
    const { id, decision, editedPayload } = ReviewApprovalSchema.parse(await req.json());

    let approval: ApprovalRequest | undefined;
    if (ctx.isDemo || !ctx.supabase) {
      approval = getDemoStore(ctx).approvalRequests.find((a) => a.id === id);
    } else {
      const { data } = await ctx.supabase
        .from("approval_requests")
        .select("*")
        .eq("id", id)
        .eq("user_id", ctx.userId)
        .single();
      approval = data as ApprovalRequest | undefined;
    }

    if (!approval) throw new ApiError(404, "NOT_FOUND", "Approval request not found.");

    if (decision === "discard") {
      if (ctx.isDemo || !ctx.supabase) {
        const store = getDemoStore(ctx);
        store.approvalRequests = store.approvalRequests.filter((a) => a.id !== id);
      } else {
        await ctx.supabase
          .from("approval_requests")
          .delete()
          .eq("id", id)
          .eq("user_id", ctx.userId);
      }
      await recordAuditLog(ctx, {
        actor: "user",
        action: "smart_capture.discarded",
        entity_type: "approval_request",
        entity_id: id,
      });
      return ok({ discarded: true, id });
    }

    if (approval.status !== "pending") {
      return ok({ approval, alreadyProcessed: true });
    }

    if (decision === "reject") {
      if (ctx.isDemo || !ctx.supabase) {
        approval.status = "rejected";
      } else {
        await ctx.supabase
          .from("approval_requests")
          .update({ status: "rejected", reviewed_at: new Date().toISOString() })
          .eq("id", id)
          .eq("user_id", ctx.userId)
          .eq("status", "pending");
        approval.status = "rejected";
      }
      await recordAuditLog(ctx, {
        actor: "user",
        action: "approval.rejected",
        entity_type: "approval_request",
        entity_id: id,
      });
      return ok({ approval });
    }

    // Atomic concurrency claim BEFORE executing side effects to prevent double-click duplicates
    if (ctx.isDemo || !ctx.supabase) {
      approval.status = "executed";
    } else {
      const { data: claimed } = await ctx.supabase
        .from("approval_requests")
        .update({ status: "executed", reviewed_at: new Date().toISOString() })
        .eq("id", id)
        .eq("user_id", ctx.userId)
        .eq("status", "pending")
        .select("*")
        .maybeSingle();
      if (!claimed) {
        return ok({ approval, alreadyProcessed: true });
      }
    }

    const rollbackClaim = async () => {
      if (ctx.isDemo || !ctx.supabase) {
        approval.status = "pending";
      } else {
        await ctx.supabase
          .from("approval_requests")
          .update({ status: "pending", reviewed_at: null })
          .eq("id", id)
          .eq("user_id", ctx.userId);
      }
    };

    try {
      const profile = await getProfile(ctx);
      const tz = profile.timezone || "Asia/Kolkata";

      // Merge user edits from editable Smart Capture / LifeAI review preview
      const p: Record<string, unknown> = {
        ...approval.payload,
        ...(editedPayload ?? {}),
      };

      // Persist staged VaultDocument ONLY upon explicit approval when requested
      let linkedDocId: string | null = p.source_document_id ? String(p.source_document_id) : null;
      const stagedDoc = p.staged_document as VaultDocument | undefined;
      const shouldSaveStagedDoc = Boolean(stagedDoc && p.save_source_document !== false);

      if (shouldSaveStagedDoc && stagedDoc) {
        const existingDocs = await listTable<VaultDocument>(ctx, "documents", (s) => s.documents);
        if (!existingDocs.some((d) => d.id === stagedDoc.id)) {
          if (ctx.isDemo || !ctx.supabase) {
            getDemoStore(ctx).documents.unshift(stagedDoc);
          } else {
            await ctx.supabase.from("documents").insert(stagedDoc);
          }
        }
        linkedDocId = stagedDoc.id;
      }

      let createdEntityType = "";
      let createdEntityId = "";

      if (approval.action_type === "save_document") {
        createdEntityType = "document";
        createdEntityId = linkedDocId || "";
      } else if (approval.action_type === "create_transaction") {
        const accounts = await listTable<FinancialAccount>(
          ctx,
          "financial_accounts",
          (s) => s.accounts
        );
        const targetAccountId = String(p.account_id || accounts[0]?.id || "");
        if (!targetAccountId) {
          throw new ApiError(400, "NO_ACCOUNT", "Create a FinanceOS account before approving transactions.");
        }

        const tx: Transaction = {
          id: crypto.randomUUID(),
          user_id: ctx.userId,
          account_id: targetAccountId,
          category_id: p.category_id ? String(p.category_id) : null,
          type: (p.type as Transaction["type"]) || "expense",
          amount_minor: Math.max(1, Math.round(Number(p.amount_minor || 100))),
          currency: String(p.currency || profile.currency || "INR"),
          merchant: String(p.merchant || "Captured Expense"),
          description: String(p.description || approval.summary),
          occurred_at: p.occurred_at
            ? parseUserDateTimeToUtcIso(String(p.occurred_at), tz)
            : new Date().toISOString(),
          payment_method: String(p.payment_method || "upi"),
          status: "cleared",
          source: approval.source === "smart_capture" ? "smart_capture" : "manual",
          is_shared: false,
          tags: ["approved-capture"],
          created_at: new Date().toISOString(),
        };
        if (ctx.isDemo || !ctx.supabase) {
          const store = getDemoStore(ctx);
          store.transactions.unshift(tx);
          const acc = store.accounts.find((a) => a.id === targetAccountId);
          if (acc) acc.balance_minor += tx.type === "income" ? tx.amount_minor : -tx.amount_minor;
        } else {
          const { error } = await ctx.supabase.from("transactions").insert(tx);
          if (error) throw error;
          const delta = tx.type === "income" ? tx.amount_minor : -tx.amount_minor;
          const { data: acc } = await ctx.supabase
            .from("financial_accounts")
            .select("balance_minor")
            .eq("id", targetAccountId)
            .eq("user_id", ctx.userId)
            .single();
          if (acc) {
            await ctx.supabase
              .from("financial_accounts")
              .update({ balance_minor: Number(acc.balance_minor) + delta })
              .eq("id", targetAccountId)
              .eq("user_id", ctx.userId);
          }
        }
        createdEntityType = "transaction";
        createdEntityId = tx.id;
      } else if (approval.action_type === "create_task") {
        let externalProvider: string | undefined;
        let externalTaskNote = String(p.description || approval.summary);
        if (p.syncToGoogle === true) {
          const gTasksConn = await getConnectionByProvider(ctx, "google_tasks");
          if (
            gTasksConn &&
            gTasksConn.status === "connected" &&
            (gTasksConn.sync_mode === "two_way" || gTasksConn.sync_mode === "export_only")
          ) {
            externalProvider = "google_tasks";
            if (!ctx.isDemo) {
              const token = await getValidConnectorAccessToken(ctx, gTasksConn);
              if (token) {
                const listId =
                  gTasksConn.selected_resources.find((r) => r.selected)?.id || "@default";
                const createdTask = await createGoogleTask(token, listId, {
                  title: String(p.title || approval.title),
                  notes: externalTaskNote,
                  dueIso: p.due_at ? String(p.due_at) : undefined,
                });
                externalTaskNote = `${externalTaskNote}\n[Synced to Google Tasks #${createdTask.id}]`;
              }
            }
          }
        }
        const task: TaskItem = {
          id: crypto.randomUUID(),
          user_id: ctx.userId,
          title: String(p.title || approval.title),
          description: externalTaskNote,
          status: "todo",
          priority: (p.priority as TaskItem["priority"]) || "medium",
          due_at: p.due_at ? String(p.due_at) : null,
          tags: Array.isArray(p.tags)
            ? (p.tags as string[])
            : externalProvider
              ? ["approved", "google-tasks"]
              : ["approved"],
          subtasks: [],
          created_at: new Date().toISOString(),
        };
        if (ctx.isDemo || !ctx.supabase) {
          getDemoStore(ctx).tasks.unshift(task);
        } else {
          const { error } = await ctx.supabase.from("tasks").insert(task);
          if (error) throw error;
        }
        createdEntityType = "task";
        createdEntityId = task.id;
      } else if (approval.action_type === "create_calendar_event") {
        let extProvider: string | null = null;
        let extEventId: string | null = null;
        if (p.syncToGoogle === true) {
          const gCalConn = await getConnectionByProvider(ctx, "google_calendar");
          if (
            gCalConn &&
            gCalConn.status === "connected" &&
            (gCalConn.sync_mode === "two_way" || gCalConn.sync_mode === "export_only")
          ) {
            extProvider = "google_calendar";
            if (!ctx.isDemo) {
              const token = await getValidConnectorAccessToken(ctx, gCalConn);
              if (token) {
                const calId =
                  gCalConn.selected_resources.find((r) => r.selected)?.id || "primary";
                const createdRemote = await createGoogleCalendarEvent(token, calId, {
                  summary: String(p.title || approval.title),
                  description: String(p.description || approval.summary),
                  location: String(p.location || ""),
                  startTime: String(p.start_at || new Date().toISOString()),
                  endTime: String(p.end_at || new Date(Date.now() + 3600_000).toISOString()),
                });
                extEventId = createdRemote.id;
              }
            } else {
              extEventId = `demo-exported-${Date.now()}`;
            }
          }
        }
        const ev: CalendarEvent = {
          id: crypto.randomUUID(),
          user_id: ctx.userId,
          title: String(p.title || approval.title),
          description: String(p.description || approval.summary),
          start_at: String(p.start_at || new Date().toISOString()),
          end_at: String(p.end_at || new Date(Date.now() + 3600_000).toISOString()),
          all_day: false,
          location: String(p.location || ""),
          category: (p.category as CalendarEvent["category"]) || "general",
          ...(extProvider ? { external_provider: extProvider, external_event_id: extEventId } : {}),
        };
        if (ctx.isDemo || !ctx.supabase) {
          getDemoStore(ctx).calendarEvents.push(ev);
          getDemoStore(ctx).calendarEvents.sort(
            (a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime()
          );
        } else {
          const { error } = await ctx.supabase.from("calendar_events").insert(ev);
          if (error) throw error;
        }
        createdEntityType = "calendar_event";
        createdEntityId = ev.id;
      } else if (approval.action_type === "create_subscription") {
        const sub: Subscription = {
          id: crypto.randomUUID(),
          user_id: ctx.userId,
          name: String(p.name || approval.title),
          amount_minor: Math.max(1, Math.round(Number(p.amount_minor || 100))),
          currency: String(p.currency || profile.currency || "INR"),
          billing_cycle: (p.billing_cycle as Subscription["billing_cycle"]) || "monthly",
          next_renewal_date: String(p.next_renewal_date || new Date().toISOString().slice(0, 10)),
          reminder_days_before: 3,
          is_active: true,
          auto_create_transaction: false,
        };
        if (ctx.isDemo || !ctx.supabase) {
          getDemoStore(ctx).subscriptions.push(sub);
        } else {
          const { error } = await ctx.supabase.from("subscriptions").insert(sub);
          if (error) throw error;
        }
        createdEntityType = "subscription";
        createdEntityId = sub.id;
      } else if (approval.action_type === "create_job_application") {
        const validStages = ["wishlist", "applied", "assessment", "interview", "selected", "rejected"];
        const stageVal = validStages.includes(String(p.stage))
          ? (String(p.stage) as JobApplication["stage"])
          : "wishlist";
        const job: JobApplication = {
          id: crypto.randomUUID(),
          user_id: ctx.userId,
          company: String(p.company || "Target Company"),
          role: String(p.role || approval.title),
          location: String(p.location || ""),
          stage: stageVal,
          job_type: "internship",
          compensation_text: "",
          job_url: "",
          job_description: String(p.job_description || ""),
          checklist: [],
          notes: String(p.notes || "Created via Smart Capture"),
          created_at: new Date().toISOString(),
        };
        if (ctx.isDemo || !ctx.supabase) {
          getDemoStore(ctx).jobApplications.unshift(job);
        } else {
          const { error } = await ctx.supabase.from("job_applications").insert(job);
          if (error) throw error;
        }
        createdEntityType = "job_application";
        createdEntityId = job.id;
      } else if (approval.action_type === "create_note") {
        const note: KnowledgeNote = {
          id: crypto.randomUUID(),
          user_id: ctx.userId,
          title: String(p.title || approval.title),
          content_md: String(p.content_md || ""),
          folder: String(p.folder || "General"),
          tags: Array.isArray(p.tags) ? (p.tags as string[]) : ["lifeai"],
          linked_note_ids: [],
          is_pinned: false,
          updated_at: new Date().toISOString(),
        };
        if (ctx.isDemo || !ctx.supabase) {
          getDemoStore(ctx).notes.unshift(note);
        } else {
          const { error } = await ctx.supabase.from("knowledge_notes").insert(note);
          if (error) throw error;
        }
        createdEntityType = "knowledge_note";
        createdEntityId = note.id;
      } else if (approval.action_type === "create_study_schedule") {
        const rawSessions = Array.isArray(p.sessions)
          ? (p.sessions as Array<Record<string, unknown>>)
          : [];
        const createdIds: string[] = [];
        const events: CalendarEvent[] = rawSessions.map((s) => {
          const eid = crypto.randomUUID();
          createdIds.push(eid);
          return {
            id: eid,
            user_id: ctx.userId,
            title: String(s.title || p.title || "Study Session"),
            description: p.course_code ? `Study schedule for ${String(p.course_code)}` : approval.summary,
            start_at: parseUserDateTimeToUtcIso(String(s.start_at || new Date().toISOString()), tz),
            end_at: parseUserDateTimeToUtcIso(
              String(s.end_at || new Date(Date.now() + 3600_000).toISOString()),
              tz
            ),
            all_day: false,
            location: String(s.location || "Study Desk"),
            category: "study",
          };
        });
        if (events.length > 0) {
          if (ctx.isDemo || !ctx.supabase) {
            const store = getDemoStore(ctx);
            store.calendarEvents.push(...events);
            store.calendarEvents.sort(
              (a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime()
            );
          } else {
            const { error } = await ctx.supabase.from("calendar_events").insert(events);
            if (error) throw error;
          }
        }
        createdEntityType = "calendar_event";
        createdEntityId = createdIds[0] || approval.id;
      } else if (approval.action_type === "create_habit_log") {
        const habits = await listTable<Habit>(ctx, "habits", (s) => s.habits);
        let habitId = p.habit_id ? String(p.habit_id) : "";
        if (!habitId && p.habit_name) {
          const nameLower = String(p.habit_name).toLowerCase();
          habitId = habits.find((h) => h.name.toLowerCase().includes(nameLower))?.id ?? "";
        }
        if (!habitId) {
          throw new ApiError(400, "HABIT_NOT_FOUND", "Matching habit could not be found.");
        }
        const logDate = String(p.log_date || new Date().toISOString().slice(0, 10));
        const logEntry: HabitLog = {
          id: crypto.randomUUID(),
          user_id: ctx.userId,
          habit_id: habitId,
          log_date: logDate,
          completed: p.completed !== false,
          notes: String(p.notes || "Approved via LifeAI"),
        };
        if (ctx.isDemo || !ctx.supabase) {
          const store = getDemoStore(ctx);
          const idx = store.habitLogs.findIndex(
            (l) => l.habit_id === habitId && l.log_date === logDate
          );
          if (idx >= 0) {
            store.habitLogs[idx] = { ...store.habitLogs[idx], ...logEntry, id: store.habitLogs[idx].id };
          } else {
            store.habitLogs.unshift(logEntry);
          }
        } else {
          const { error } = await ctx.supabase
            .from("habit_logs")
            .upsert(logEntry, { onConflict: "habit_id,log_date" });
          if (error) throw error;
        }
        createdEntityType = "habit_log";
        createdEntityId = logEntry.id;
      } else if (approval.action_type === "update_record") {
        const entityType = String(p.entity_type || "");
        const entityId = String(p.entity_id || "");
        const updates = (p.updates as Record<string, unknown> | undefined) ?? {};
        if (!entityId) {
          throw new ApiError(400, "MISSING_ENTITY_ID", "Record ID is required to apply update.");
        }
        if (entityType === "task") {
          const patch = {
            ...(typeof updates.title === "string" ? { title: updates.title } : {}),
            ...(typeof updates.status === "string" ? { status: updates.status as TaskItem["status"] } : {}),
            ...(typeof updates.priority === "string" ? { priority: updates.priority as TaskItem["priority"] } : {}),
            ...(Array.isArray(updates.tags) ? { tags: updates.tags as string[] } : {}),
          };
          if (ctx.isDemo || !ctx.supabase) {
            const target = getDemoStore(ctx).tasks.find((t) => t.id === entityId);
            if (target) Object.assign(target, patch);
          } else {
            const { error } = await ctx.supabase
              .from("tasks")
              .update(patch)
              .eq("id", entityId)
              .eq("user_id", ctx.userId);
            if (error) throw error;
          }
          createdEntityType = "task";
          createdEntityId = entityId;
        } else if (entityType === "note") {
          const patch = {
            ...(typeof updates.title === "string" ? { title: updates.title } : {}),
            ...(typeof updates.content_md === "string" ? { content_md: updates.content_md } : {}),
            ...(Array.isArray(updates.tags) ? { tags: updates.tags as string[] } : {}),
            updated_at: new Date().toISOString(),
          };
          if (ctx.isDemo || !ctx.supabase) {
            const target = getDemoStore(ctx).notes.find((n) => n.id === entityId);
            if (target) Object.assign(target, patch);
          } else {
            const { error } = await ctx.supabase
              .from("knowledge_notes")
              .update(patch)
              .eq("id", entityId)
              .eq("user_id", ctx.userId);
            if (error) throw error;
          }
          createdEntityType = "knowledge_note";
          createdEntityId = entityId;
        } else if (entityType === "calendar_event") {
          const patch = {
            ...(typeof updates.title === "string" ? { title: updates.title } : {}),
          };
          if (ctx.isDemo || !ctx.supabase) {
            const target = getDemoStore(ctx).calendarEvents.find((ev) => ev.id === entityId);
            if (target) Object.assign(target, patch);
          } else {
            const { error } = await ctx.supabase
              .from("calendar_events")
              .update(patch)
              .eq("id", entityId)
              .eq("user_id", ctx.userId);
            if (error) throw error;
          }
          createdEntityType = "calendar_event";
          createdEntityId = entityId;
        } else {
          throw new ApiError(400, "UNSUPPORTED_ENTITY", "Unsupported update_record entity type.");
        }
      }

      if (linkedDocId && createdEntityId && createdEntityType !== "document") {
        const link: EntityLink = {
          id: crypto.randomUUID(),
          user_id: ctx.userId,
          source_type: "document",
          source_id: linkedDocId,
          target_type: createdEntityType,
          target_id: createdEntityId,
          relationship: `approved_${approval.action_type}`,
          metadata: { approval_id: approval.id },
          created_at: new Date().toISOString(),
        };
        if (ctx.isDemo || !ctx.supabase) {
          getDemoStore(ctx).entityLinks.unshift(link);
        } else {
          await ctx.supabase.from("entity_links").insert(link);
        }
      }

      const executedResult = { entity_type: createdEntityType, entity_id: createdEntityId };
      if (ctx.isDemo || !ctx.supabase) {
        approval.payload = p;
        approval.executed_result = executedResult;
      } else {
        await ctx.supabase
          .from("approval_requests")
          .update({
            payload: p,
            executed_result: executedResult,
          })
          .eq("id", id)
          .eq("user_id", ctx.userId);
        approval.payload = p;
        approval.executed_result = executedResult;
      }

      await recordAuditLog(ctx, {
        actor: "ai_approved",
        action: `approval.executed.${approval.action_type}`,
        entity_type: createdEntityType || "approval_request",
        entity_id: createdEntityId || id,
        metadata: { source: approval.source },
      });

      await persistDemoSyncCookie(ctx);
      return ok({ approval, executedResult });
    } catch (execErr) {
      await rollbackClaim();
      throw execErr;
    }
  } catch (err) {
    return handleApiError(err);
  }
}
