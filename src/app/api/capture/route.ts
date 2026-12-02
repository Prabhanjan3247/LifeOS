import { z } from "zod";
import { handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { getProfile, listTable, recordAuditLog } from "@/lib/data/repository";
import { detectDuplicateTransaction } from "@/lib/domain/finance";
import { classifyAndExtractCapture } from "@/lib/domain/smart-capture";
import { sanitizeFilename } from "@/lib/security/sanitize";
import type { ApprovalRequest, Transaction, VaultDocument } from "@/types/lifeos";

const CaptureInputSchema = z.object({
  text: z.string().min(3).max(40_000),
  fileName: z.string().max(150).default("smart-capture.txt"),
  mimeType: z.string().max(80).default("text/plain"),
});

export async function POST(req: Request) {
  try {
    const ctx = await requireAuthContext("capture:post");
    const body = CaptureInputSchema.parse(await req.json());
    const [profile, existingTxs] = await Promise.all([
      getProfile(ctx),
      listTable<Transaction>(ctx, "transactions", (s) => s.transactions),
    ]);

    const safeFileName = sanitizeFilename(body.fileName);
    const result = classifyAndExtractCapture(
      body.text,
      safeFileName,
      profile.currency || "INR",
      profile.timezone || "Asia/Kolkata"
    );

    const stagedDocId = crypto.randomUUID();
    const mappedDocCategory: VaultDocument["category"] =
      result.detectedType === "travel_ticket"
        ? "travel_ticket"
        : result.detectedType === "upi_receipt" || result.detectedType === "receipt"
          ? "receipt"
          : result.detectedType === "subscription_invoice"
            ? "invoice"
            : result.detectedType === "university_notice"
              ? "academic"
              : result.detectedType === "certificate"
                ? "certificate"
                : "other";

    // Stage document metadata inside approval payload — NOTHING is saved to VaultOS until user approves!
    const stagedDocument: VaultDocument = {
      id: stagedDocId,
      user_id: ctx.userId,
      title: safeFileName,
      category: mappedDocCategory,
      folder: "Smart Capture",
      storage_path: `${ctx.userId}/capture-${stagedDocId}-${safeFileName}`,
      mime_type: body.mimeType,
      size_bytes: Buffer.byteLength(result.sanitizedText, "utf8"),
      ocr_status: "completed",
      extracted_text: result.sanitizedText,
      summary: `Captured ${result.detectedType.replace(/_/g, " ")}${
        result.uncertainFields.length > 0
          ? ` — missing/review needed: ${result.uncertainFields.join(", ")}`
          : " — fields verified"
      }.`,
      structured_metadata: {
        ...result.extractedFields,
        fieldProvenance: result.fieldProvenance,
      },
      tags: ["smart-capture", result.detectedType],
      is_archived: false,
      created_at: new Date().toISOString(),
    };

    const duplicateFlags: Array<{ actionTitle: string; duplicateTxId: string }> = [];

    const actionsToStage =
      result.proposedActions.length > 0
        ? result.proposedActions
        : [
            {
              action_type: "save_document" as const,
              title: `Save "${safeFileName}" to VaultOS`,
              summary: "Store extracted capture in your private document vault.",
              payload: { title: safeFileName, category: mappedDocCategory },
            },
          ];

    const createdApprovals: ApprovalRequest[] = actionsToStage.map((action, idx) => {
      if (action.action_type === "create_transaction" && typeof action.payload.amount_minor === "number") {
        const dup = detectDuplicateTransaction(
          {
            amount_minor: action.payload.amount_minor,
            merchant: String(action.payload.merchant || ""),
            occurred_at: String(action.payload.occurred_at || new Date().toISOString()),
            type: String(action.payload.type || "expense"),
          },
          existingTxs
        );
        if (dup) {
          duplicateFlags.push({ actionTitle: action.title, duplicateTxId: dup.id });
        }
      }

      return {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        source: "smart_capture",
        action_type: action.action_type,
        title: action.title,
        summary: action.summary,
        payload: {
          ...action.payload,
          staged_document: stagedDocument,
          save_source_document: false,
        },
        proposed_links: [{ source_type: "document", source_id: stagedDocId }],
        status: "pending",
        idempotency_key: `capture-${stagedDocId}-${idx}`,
        created_at: new Date().toISOString(),
      };
    });

    if (ctx.isDemo || !ctx.supabase) {
      getDemoStore(ctx).approvalRequests.unshift(...createdApprovals);
    } else if (createdApprovals.length > 0) {
      const { error } = await ctx.supabase.from("approval_requests").insert(createdApprovals);
      if (error) throw error;
    }

    await recordAuditLog(ctx, {
      action: "smart_capture.analyzed",
      entity_type: "approval_request",
      entity_id: createdApprovals[0]?.id ?? null,
      metadata: {
        detectedType: result.detectedType,
        stagedOnly: true,
        proposedActionsCount: createdApprovals.length,
        duplicateWarnings: duplicateFlags.length,
      },
    });

    return ok(
      {
        stagedOnly: true,
        stagedDocument,
        analysis: result,
        approvals: createdApprovals,
        duplicateFlags,
      },
      201
    );
  } catch (err) {
    return handleApiError(err);
  }
}
