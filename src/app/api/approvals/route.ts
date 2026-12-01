import { z } from "zod";
import { ApiError, handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { getProfile, listTable, recordAuditLog } from "@/lib/data/repository";
import { parseUserDateTimeToUtcIso } from "@/lib/utils";
import type {
  ApprovalRequest,
  CalendarEvent,
  EntityLink,
  FinancialAccount,
  JobApplication,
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
      approval = getDemoStore().approvalRequests.find((a) => a.id === id);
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
        const store = getDemoStore();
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
            getDemoStore().documents.unshift(stagedDoc);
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
          const store = getDemoStore();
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
        const task: TaskItem = {
          id: crypto.randomUUID(),
          user_id: ctx.userId,
          title: String(p.title || approval.title),
          description: String(p.description || approval.summary),
          status: "todo",
          priority: (p.priority as TaskItem["priority"]) || "medium",
          due_at: p.due_at ? String(p.due_at) : null,
          tags: Array.isArray(p.tags) ? (p.tags as string[]) : ["approved"],
          subtasks: [],
          created_at: new Date().toISOString(),
        };
        if (ctx.isDemo || !ctx.supabase) {
          getDemoStore().tasks.unshift(task);
        } else {
          const { error } = await ctx.supabase.from("tasks").insert(task);
          if (error) throw error;
        }
        createdEntityType = "task";
        createdEntityId = task.id;
      } else if (approval.action_type === "create_calendar_event") {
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
        };
        if (ctx.isDemo || !ctx.supabase) {
          getDemoStore().calendarEvents.push(ev);
          getDemoStore().calendarEvents.sort(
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
          getDemoStore().subscriptions.push(sub);
        } else {
          const { error } = await ctx.supabase.from("subscriptions").insert(sub);
          if (error) throw error;
        }
        createdEntityType = "subscription";
        createdEntityId = sub.id;
      } else if (approval.action_type === "create_job_application") {
        const job: JobApplication = {
          id: crypto.randomUUID(),
          user_id: ctx.userId,
          company: String(p.company || "Target Company"),
          role: String(p.role || approval.title),
          location: "",
          stage: "wishlist",
          job_type: "internship",
          compensation_text: "",
          job_url: "",
          job_description: String(p.job_description || ""),
          checklist: [],
          notes: "Created via Smart Capture",
          created_at: new Date().toISOString(),
        };
        if (ctx.isDemo || !ctx.supabase) {
          getDemoStore().jobApplications.unshift(job);
        } else {
          const { error } = await ctx.supabase.from("job_applications").insert(job);
          if (error) throw error;
        }
        createdEntityType = "job_application";
        createdEntityId = job.id;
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
          getDemoStore().entityLinks.unshift(link);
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

      return ok({ approval, executedResult });
    } catch (execErr) {
      await rollbackClaim();
      throw execErr;
    }
  } catch (err) {
    return handleApiError(err);
  }
}
