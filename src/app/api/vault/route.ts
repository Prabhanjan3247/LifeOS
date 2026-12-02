import crypto from "node:crypto";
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
  folder: z.string().max(60).default("General"),
  mime_type: z.string().default("text/plain"),
  size_bytes: z.number().int().min(0).max(MAX_FILE_BYTES).default(0),
  extracted_text: z.string().max(100_000).default(""),
  tags: z.array(z.string()).default([]),
  expiry_date: z.string().nullable().optional(),
});

const PatchDocSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1).max(200).optional(),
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
    .optional(),
  folder: z.string().max(60).optional(),
  tags: z.array(z.string()).optional(),
  expiry_date: z.string().nullable().optional(),
  retry_ocr: z.boolean().optional(),
});

export async function GET(req: Request) {
  try {
    const ctx = await requireAuthContext("vault:get");
    const url = new URL(req.url);
    const signDocId = url.searchParams.get("sign");

    if (signDocId) {
      if (ctx.isDemo || !ctx.supabase) {
        const doc = getDemoStore(ctx).documents.find((d) => d.id === signDocId);
        if (!doc) throw new ApiError(404, "NOT_FOUND", "Document not found.");
        return ok({
          signedUrl: null,
          previewText: doc.extracted_text || doc.summary,
          mimeType: doc.mime_type,
          title: doc.title,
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
      return ok({
        signedUrl: signed.signedUrl,
        expiresInSeconds: 120,
        mimeType: doc.mime_type,
        title: doc.title,
        previewText: doc.extracted_text || doc.summary,
      });
    }

    const documents = await listTable<VaultDocument>(ctx, "documents", (s) => s.documents, {
      column: "created_at",
    });
    const totalBytes = documents.reduce((acc, d) => acc + (d.size_bytes || 0), 0);
    return ok({ documents, totalBytes, storageLimitBytes: 1024 * 1024 * 1024 });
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
    let folder = "General";
    let mimeType = "text/plain";
    let sizeBytes = 0;
    let extractedText = "";
    let tags: string[] = [];
    let expiryDate: string | null = null;
    let fileBuffer: ArrayBuffer | null = null;
    let fileHash: string | null = null;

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
        fileHash = crypto.createHash("sha256").update(Buffer.from(fileBuffer)).digest("hex");
        if (mimeType.startsWith("text/")) {
          extractedText = new TextDecoder().decode(fileBuffer);
        }
      }
      category = (String(form.get("category") || "other") as VaultDocument["category"]) || "other";
      folder = String(form.get("folder") || "General").slice(0, 60);
      const rawExpiry = String(form.get("expiry_date") || "");
      if (rawExpiry) expiryDate = rawExpiry;
      const rawTags = String(form.get("tags") || "");
      if (rawTags) {
        tags = rawTags.split(",").map((s) => s.trim()).filter(Boolean);
      }
      const extraText = String(form.get("extracted_text") || "");
      if (extraText) extractedText = extraText;
    } else {
      const parsed = CreateDocSchema.parse(await req.json());
      if (!ALLOWED_MIME_TYPES.has(parsed.mime_type)) {
        throw new ApiError(400, "UNSUPPORTED_FILE_TYPE", `MIME type ${parsed.mime_type} is not allowed.`);
      }
      title = sanitizeFilename(parsed.title);
      category = parsed.category;
      folder = parsed.folder;
      mimeType = parsed.mime_type;
      sizeBytes = parsed.size_bytes;
      extractedText = parsed.extracted_text;
      tags = parsed.tags;
      expiryDate = parsed.expiry_date ?? null;
      if (extractedText) {
        fileHash = crypto.createHash("sha256").update(extractedText).digest("hex");
      }
    }

    const existingDocs = await listTable<VaultDocument>(ctx, "documents", (s) => s.documents);
    const duplicateDoc = fileHash
      ? existingDocs.find((d) => d.file_hash && d.file_hash === fileHash)
      : existingDocs.find((d) => d.title === title && d.size_bytes === sizeBytes && sizeBytes > 0);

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
      folder,
      storage_path: storagePath,
      mime_type: mimeType,
      size_bytes: sizeBytes,
      file_hash: fileHash,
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
      getDemoStore(ctx).documents.unshift(doc);
    } else {
      if (fileBuffer) {
        const { error: uploadErr } = await ctx.supabase.storage
          .from("vault")
          .upload(storagePath, fileBuffer, { contentType: mimeType, upsert: false });
        if (uploadErr) throw uploadErr;
      }

      const { error: insertErr } = await ctx.supabase.from("documents").insert(doc);
      if (insertErr) throw insertErr;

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

    return ok({ document: doc, duplicateWarning: duplicateDoc ?? null }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const ctx = await requireAuthContext("vault:patch");
    const body = PatchDocSchema.parse(await req.json());

    if (ctx.isDemo || !ctx.supabase) {
      const doc = getDemoStore(ctx).documents.find((d) => d.id === body.id);
      if (!doc) throw new ApiError(404, "NOT_FOUND", "Document not found.");
      if (body.title !== undefined) doc.title = sanitizeFilename(body.title);
      if (body.category !== undefined) doc.category = body.category;
      if (body.folder !== undefined) doc.folder = body.folder;
      if (body.tags !== undefined) doc.tags = body.tags;
      if (body.expiry_date !== undefined) doc.expiry_date = body.expiry_date;
      if (body.retry_ocr) doc.ocr_status = "completed";
      return ok({ document: doc });
    }

    const updates: Record<string, unknown> = {};
    if (body.title !== undefined) updates.title = sanitizeFilename(body.title);
    if (body.category !== undefined) updates.category = body.category;
    if (body.folder !== undefined) updates.folder = body.folder;
    if (body.tags !== undefined) updates.tags = body.tags;
    if (body.expiry_date !== undefined) updates.expiry_date = body.expiry_date;
    if (body.retry_ocr) updates.ocr_status = "pending";

    const { data, error } = await ctx.supabase
      .from("documents")
      .update(updates)
      .eq("id", body.id)
      .eq("user_id", ctx.userId)
      .select("*")
      .single();
    if (error || !data) throw new ApiError(404, "NOT_FOUND", "Document not found.");

    if (body.retry_ocr) {
      await ctx.supabase.from("background_jobs").insert({
        user_id: ctx.userId,
        job_type: "ocr_document",
        payload: { document_id: data.id, storage_path: data.storage_path, mime_type: data.mime_type },
        idempotency_key: `doc-retry-${data.id}-${Date.now()}`,
      });
    }

    return ok({ document: data });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const ctx = await requireAuthContext("vault:delete");
    const id = new URL(req.url).searchParams.get("id");
    if (!id) throw new ApiError(400, "MISSING_ID", "Document id is required.");

    if (ctx.isDemo || !ctx.supabase) {
      const store = getDemoStore(ctx);
      store.documents = store.documents.filter((d) => d.id !== id);
      return ok({ deleted: true });
    }

    const { data: doc } = await ctx.supabase
      .from("documents")
      .select("storage_path")
      .eq("id", id)
      .eq("user_id", ctx.userId)
      .single();
    if (!doc) throw new ApiError(404, "NOT_FOUND", "Document not found.");

    await ctx.supabase.storage.from("vault").remove([doc.storage_path]);
    await ctx.supabase.from("documents").delete().eq("id", id).eq("user_id", ctx.userId);
    return ok({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
