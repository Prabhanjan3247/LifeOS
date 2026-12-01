import { z } from "zod";
import { ApiError, handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { listTable, recordAuditLog } from "@/lib/data/repository";
import type {
  ApprovalRequest,
  CalendarEvent,
  EntityLink,
  FinancialAccount,
  JobApplication,
  Subscription,
  TaskItem,
  Transaction,
} from "@/types/lifeos";

const ReviewApprovalSchema = z.object({
  id: z.string().min(1),
  decision: z.enum(["approve", "reject"]),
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
    const { id, decision } = ReviewApprovalSchema.parse(await req.json());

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
    if (approval.status !== "pending") {
      // Idempotent guard: already reviewed/executed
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
          .eq("user_id", ctx.userId);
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

    // Execute approved action deterministically
    let createdEntityType = "";
    let createdEntityId = "";
    const p = approval.payload;

    if (approval.action_type === "create_transaction") {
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
        category_id: null,
        type: (p.type as Transaction["type"]) || "expense",
        amount_minor: Math.max(1, Math.round(Number(p.amount_minor || 100))),
        currency: String(p.currency || "INR"),
        merchant: String(p.merchant || "Captured Expense"),
        description: approval.summary,
        occurred_at: String(p.occurred_at || new Date().toISOString()),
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
      }
      createdEntityType = "transaction";
      createdEntityId = tx.id;
    } else if (approval.action_type === "create_task") {
      const task: TaskItem = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        title: String(p.title || approval.title),
        description: approval.summary,
        status: "todo",
        priority: (p.priority as TaskItem["priority"]) || "medium",
        due_at: p.due_at ? String(p.due_at) : null,
        tags: Array.isArray(p.tags) ? (p.tags as string[]) : ["approved"],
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
        currency: String(p.currency || "INR"),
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

    // Create cross-module entity link if source_document_id is attached
    const sourceDocId = p.source_document_id ? String(p.source_document_id) : null;
    if (sourceDocId && createdEntityId) {
      const link: EntityLink = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        source_type: "document",
        source_id: sourceDocId,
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
      approval.status = "executed";
      approval.executed_result = executedResult;
    } else {
      await ctx.supabase
        .from("approval_requests")
        .update({
          status: "executed",
          executed_result: executedResult,
          reviewed_at: new Date().toISOString(),
        })
        .eq("id", id)
        .eq("user_id", ctx.userId);
      approval.status = "executed";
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
  } catch (err) {
    return handleApiError(err);
  }
}
