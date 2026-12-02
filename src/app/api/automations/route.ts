import { z } from "zod";
import { ApiError, handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { listTable, loadFullSnapshot, recordAuditLog } from "@/lib/data/repository";
import { evaluateAutomationRules } from "@/lib/domain/automations";
import type { AutomationRule, AutomationRun } from "@/types/lifeos";

const CreateRuleSchema = z.object({
  kind: z.literal("create"),
  name: z.string().min(2).max(120),
  trigger_type: z.enum([
    "attendance_below_threshold",
    "budget_near_limit",
    "subscription_renewal_soon",
    "document_expiring_soon",
    "exam_upcoming",
    "interview_scheduled",
  ]),
  action_type: z.enum([
    "in_app_warning",
    "propose_revision_task",
    "propose_interview_prep",
  ]),
  condition_config: z.record(z.string(), z.unknown()).optional(),
});

const ToggleRuleSchema = z.object({
  kind: z.literal("toggle"),
  id: z.string().min(1),
  is_enabled: z.boolean(),
});

const EvaluateSchema = z.object({
  kind: z.literal("evaluate"),
});

const DeleteRuleSchema = z.object({
  kind: z.literal("delete"),
  id: z.string().min(1),
});

const PostAutomationSchema = z.discriminatedUnion("kind", [
  CreateRuleSchema,
  ToggleRuleSchema,
  EvaluateSchema,
  DeleteRuleSchema,
]);

export async function GET() {
  try {
    const ctx = await requireAuthContext("automations:get");
    const [rules, runs] = await Promise.all([
      listTable<AutomationRule>(
        ctx,
        "user_automation_rules",
        (s) => s.automationRules ?? [],
        { column: "created_at", ascending: false }
      ).catch(() => []),
      listTable<AutomationRun>(
        ctx,
        "user_automation_runs",
        (s) => s.automationRuns ?? [],
        { column: "created_at", ascending: false }
      ).catch(() => []),
    ]);
    return ok({ rules, runs: runs.slice(0, 30) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireAuthContext("automations:post");
    const body = PostAutomationSchema.parse(await req.json());

    if (body.kind === "create") {
      const rule: AutomationRule = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        name: body.name,
        trigger_type: body.trigger_type,
        condition_config: body.condition_config ?? {},
        action_type: body.action_type,
        is_enabled: true,
        last_triggered_at: null,
        created_at: new Date().toISOString(),
      };
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore(ctx).automationRules.unshift(rule);
      } else {
        const { error } = await ctx.supabase.from("user_automation_rules").insert(rule);
        if (error) throw error;
      }
      return ok({ rule }, 201);
    }

    if (body.kind === "toggle") {
      if (ctx.isDemo || !ctx.supabase) {
        const found = getDemoStore(ctx).automationRules.find((r) => r.id === body.id);
        if (!found) throw new ApiError(404, "NOT_FOUND", "Rule not found.");
        found.is_enabled = body.is_enabled;
        return ok({ rule: found });
      }
      const { data, error } = await ctx.supabase
        .from("user_automation_rules")
        .update({ is_enabled: body.is_enabled })
        .eq("id", body.id)
        .eq("user_id", ctx.userId)
        .select("*")
        .single();
      if (error || !data) throw new ApiError(404, "NOT_FOUND", "Rule not found.");
      return ok({ rule: data });
    }

    if (body.kind === "delete") {
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore(ctx).automationRules = getDemoStore(ctx).automationRules.filter((r) => r.id !== body.id);
      } else {
        await ctx.supabase
          .from("user_automation_rules")
          .delete()
          .eq("id", body.id)
          .eq("user_id", ctx.userId);
      }
      return ok({ deleted: true });
    }

    // Evaluate all enabled rules idempotently
    const [rules, existingRuns, snapshot] = await Promise.all([
      listTable<AutomationRule>(ctx, "user_automation_rules", (s) => s.automationRules ?? []).catch(() => []),
      listTable<AutomationRun>(ctx, "user_automation_runs", (s) => s.automationRuns ?? []).catch(() => []),
      loadFullSnapshot(ctx),
    ]);

    const result = evaluateAutomationRules({
      userId: ctx.userId,
      rules,
      existingRuns,
      snapshot,
    });

    if (ctx.isDemo || !ctx.supabase) {
      const store = getDemoStore(ctx);
      store.notifications.unshift(...result.notifications);
      store.approvalRequests.unshift(...result.proposals);
      store.automationRuns.unshift(...result.runs);
      for (const run of result.runs) {
        const ruleObj = store.automationRules.find((r) => r.id === run.rule_id);
        if (ruleObj) ruleObj.last_triggered_at = run.created_at;
      }
    } else {
      if (result.notifications.length > 0) {
        await ctx.supabase.from("notifications").insert(result.notifications);
      }
      if (result.proposals.length > 0) {
        await ctx.supabase.from("approval_requests").insert(result.proposals);
      }
      if (result.runs.length > 0) {
        await ctx.supabase.from("user_automation_runs").insert(result.runs);
      }
    }

    await recordAuditLog(ctx, {
      action: "automations.evaluated",
      entity_type: "user_automation_runs",
      metadata: {
        executedRuns: result.runs.length,
        notificationsCreated: result.notifications.length,
        proposalsStaged: result.proposals.length,
      },
    });

    return ok({
      evaluated: true,
      executedRuns: result.runs.length,
      notificationsCreated: result.notifications.length,
      proposalsStaged: result.proposals.length,
      runs: result.runs,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
