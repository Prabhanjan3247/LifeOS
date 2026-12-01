import { z } from "zod";
import { ApiError, handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { listTable, recordAuditLog } from "@/lib/data/repository";
import { chunkText } from "@/lib/domain/rag";
import { sanitizeFilename, sanitizeUntrustedText } from "@/lib/security/sanitize";
import type { VaultDocument } from "@/types/lifeos";

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "text/plain",
  "text/csv",
  "text/markdown",
]);

const MAX_FILE_BYTES = 25 * 1024 * 1024; // 25 MB

const CreateDocSchema = z.object({
  title: z.string().min(1).max(200),
  category: z
    .enum([
      "certificate",
      "receipt",
      "invoice",
      "travel_ticket",
      "academic",
      "resume",
      "warranty",
      "personal",
      "other",
    ])
    .default("other"),
  mime_type: z.string().default("text/plain"),
  size_bytes: z.number().int().min(0).max(MAX_FILE_BYTES).default(0),
  extracted_text: z.string().max(100_000).default(""),
  tags: z.array(z.string()).default([]),
  expiry_date: z.string().nullable().optional(),
});

export async function GET(req: Request) {
  try {
    const ctx = await requireAuthContext("vault:get");
    const url = new URL(req.url);
    const signDocId = url.searchParams.get("sign");

    if (signDocId) {
      if (ctx.isDemo || !ctx.supabase) {
        const doc = getDemoStore().documents.find((d) => d.id === signDocId);
        if (!doc) throw new ApiError(404, "NOT_FOUND", "Document not found.");
        return ok({
          signedUrl: null,
          previewText: doc.extracted_text || doc.summary,
          isDemoPreview: true,
        });
      }
      const { data: doc } = await ctx.supabase
        .from("documents")
        .select("*")
        .eq("id", signDocId)
        .eq("user_id", ctx.userId)
        .single();
      if (!doc) throw new ApiError(404, "NOT_FOUND", "Document not found.");
      const { data: signed, error } = await ctx.supabase.storage
        .from("vault")
        .createSignedUrl(doc.storage_path, 120);
      if (error) throw error;
      return ok({ signedUrl: signed.signedUrl, expiresInSeconds: 120 });
    }

    const documents = await listTable<VaultDocument>(ctx, "documents", (s) => s.documents, {
      column: "created_at",
    });
    return ok({ documents });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireAuthContext("vault:post");
    const contentType = req.headers.get("content-type") || "";

    let title = "";
    let category: VaultDocument["category"] = "other";
    let mimeType = "text/plain";
    let sizeBytes = 0;
    let extractedText = "";
    let tags: string[] = [];
    let expiryDate: string | null = null;
    let fileBuffer: ArrayBuffer | null = null;

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      if (file instanceof File) {
        if (!ALLOWED_MIME_TYPES.has(file.type || "text/plain")) {
          throw new ApiError(400, "UNSUPPORTED_FILE_TYPE", `File type ${file.type} is not allowed.`);
        }
        if (file.size > MAX_FILE_BYTES) {
          throw new ApiError(400, "FILE_TOO_LARGE", "Maximum file size is 25 MB.");
        }
        title = sanitizeFilename(String(form.get("title") || file.name));
        mimeType = file.type || "text/plain";
        sizeBytes = file.size;
        fileBuffer = await file.arrayBuffer();
        if (mimeType.startsWith("text/")) {
          extractedText = new TextDecoder().decode(fileBuffer);
        }
      }
      category = (String(form.get("category") || "other") as VaultDocument["category"]) || "other";
      const extraText = String(form.get("extracted_text") || "");
      if (extraText) extractedText = extraText;
    } else {
      const parsed = CreateDocSchema.parse(await req.json());
      if (!ALLOWED_MIME_TYPES.has(parsed.mime_type)) {
        throw new ApiError(400, "UNSUPPORTED_FILE_TYPE", `MIME type ${parsed.mime_type} is not allowed.`);
      }
      title = sanitizeFilename(parsed.title);
      category = parsed.category;
      mimeType = parsed.mime_type;
      sizeBytes = parsed.size_bytes;
      extractedText = parsed.extracted_text;
      tags = parsed.tags;
      expiryDate = parsed.expiry_date ?? null;
    }

    const docId = crypto.randomUUID();
    const safeText = sanitizeUntrustedText(extractedText);
    const storagePath = `${ctx.userId}/${docId}-${title}`;
    const summary = safeText
      ? safeText.slice(0, 220) + (safeText.length > 220 ? "..." : "")
      : `Stored ${category} document (${title}).`;

    const doc: VaultDocument = {
      id: docId,
      user_id: ctx.userId,
      title,
      category,
      storage_path: storagePath,
      mime_type: mimeType,
      size_bytes: sizeBytes,
      ocr_status: safeText ? "completed" : "pending",
      extracted_text: safeText,
      summary,
      structured_metadata: {},
      tags,
      expiry_date: expiryDate,
      is_archived: false,
      created_at: new Date().toISOString(),
    };

    if (ctx.isDemo || !ctx.supabase) {
      getDemoStore().documents.unshift(doc);
    } else {
      if (fileBuffer) {
        const { error: uploadErr } = await ctx.supabase.storage
          .from("vault")
          .upload(storagePath, fileBuffer, { contentType: mimeType, upsert: false });
        if (uploadErr) throw uploadErr;
      }

      const { error: insertErr } = await ctx.supabase.from("documents").insert(doc);
      if (insertErr) throw insertErr;

      // Chunk extracted text & enqueue background OCR/embedding job
      if (safeText) {
        const chunks = chunkText(safeText);
        if (chunks.length > 0) {
          await ctx.supabase.from("document_chunks").insert(
            chunks.map((c, idx) => ({
              user_id: ctx.userId,
              document_id: docId,
              chunk_index: idx,
              content: c,
              token_count: Math.ceil(c.length / 4),
              metadata: { title, category },
            }))
          );
        }
      }

      await ctx.supabase.from("background_jobs").insert({
        user_id: ctx.userId,
        job_type: safeText ? "embed_document" : "ocr_document",
        payload: { document_id: docId, storage_path: storagePath, mime_type: mimeType },
        idempotency_key: `doc-${docId}-${safeText ? "embed" : "ocr"}`,
      });
    }

    await recordAuditLog(ctx, {
      action: "vault.document_uploaded",
      entity_type: "document",
      entity_id: doc.id,
      metadata: { category: doc.category, size_bytes: doc.size_bytes },
    });

    return ok({ document: doc }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
