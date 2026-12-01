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

    const result = classifyAndExtractCapture(
      body.text,
      sanitizeFilename(body.fileName),
      profile.currency || "INR"
    );

    const docId = crypto.randomUUID();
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

    const doc: VaultDocument = {
      id: docId,
      user_id: ctx.userId,
      title: sanitizeFilename(body.fileName),
      category: mappedDocCategory,
      storage_path: `${ctx.userId}/capture-${docId}-${sanitizeFilename(body.fileName)}`,
      mime_type: body.mimeType,
      size_bytes: Buffer.byteLength(result.sanitizedText, "utf8"),
      ocr_status: "completed",
      extracted_text: result.sanitizedText,
      summary: `Captured ${result.detectedType.replace(/_/g, " ")} (${Math.round(result.confidence * 100)}% confidence).`,
      structured_metadata: result.extractedFields,
      tags: ["smart-capture", result.detectedType],
      is_archived: false,
      created_at: new Date().toISOString(),
    };

    const duplicateFlags: Array<{ actionTitle: string; duplicateTxId: string }> = [];
    const createdApprovals: ApprovalRequest[] = result.proposedActions.map((action, idx) => {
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
        payload: { ...action.payload, source_document_id: docId },
        proposed_links: [{ source_type: "document", source_id: docId }],
        status: "pending",
        idempotency_key: `capture-${docId}-${idx}`,
        created_at: new Date().toISOString(),
      };
    });

    if (ctx.isDemo || !ctx.supabase) {
      const store = getDemoStore();
      store.documents.unshift(doc);
      store.approvalRequests.unshift(...createdApprovals);
    } else {
      await ctx.supabase.from("documents").insert(doc);
      if (createdApprovals.length > 0) {
        await ctx.supabase.from("approval_requests").insert(createdApprovals);
      }
    }

    await recordAuditLog(ctx, {
      action: "smart_capture.analyzed",
      entity_type: "document",
      entity_id: docId,
      metadata: {
        detectedType: result.detectedType,
        proposedActionsCount: createdApprovals.length,
        duplicateWarnings: duplicateFlags.length,
      },
    });

    return ok(
      {
        document: doc,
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
