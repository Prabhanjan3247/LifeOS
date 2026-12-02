import { z } from "zod";
import { ApiError, handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { listTable } from "@/lib/data/repository";
import {
  chunkText,
  computeKeywordRelevance,
  MIN_RAG_RELEVANCE_THRESHOLD,
} from "@/lib/domain/rag";
import type { BookmarkItem, KnowledgeNote, VaultDocument } from "@/types/lifeos";

const CreateNoteSchema = z.object({
  kind: z.literal("note"),
  title: z.string().min(1).max(200),
  content_md: z.string().max(50_000).default(""),
  folder: z.string().max(60).default("General"),
  tags: z.array(z.string()).default([]),
  linked_note_ids: z.array(z.string()).default([]),
});

const UpdateNoteSchema = z.object({
  kind: z.literal("update_note"),
  id: z.string().min(1),
  title: z.string().min(1).max(200).optional(),
  content_md: z.string().max(50_000).optional(),
  folder: z.string().max(60).optional(),
  tags: z.array(z.string()).optional(),
  linked_note_ids: z.array(z.string()).optional(),
  is_pinned: z.boolean().optional(),
});

const DeleteNoteSchema = z.object({
  kind: z.literal("delete_note"),
  id: z.string().min(1),
});

const CreateBookmarkSchema = z.object({
  kind: z.literal("bookmark"),
  title: z.string().min(1).max(200),
  url: z.string().url(),
  description: z.string().max(500).default(""),
  folder: z.string().max(60).default("Reading"),
  tags: z.array(z.string()).default([]),
});

const DeleteBookmarkSchema = z.object({
  kind: z.literal("delete_bookmark"),
  id: z.string().min(1),
});

const BrainQuerySchema = z.object({
  kind: z.literal("ask"),
  query: z.string().min(2).max(500),
});

const BrainPostSchema = z.discriminatedUnion("kind", [
  CreateNoteSchema,
  UpdateNoteSchema,
  DeleteNoteSchema,
  CreateBookmarkSchema,
  DeleteBookmarkSchema,
  BrainQuerySchema,
]);

export async function GET() {
  try {
    const ctx = await requireAuthContext("brain:get");
    const [notes, bookmarks] = await Promise.all([
      listTable<KnowledgeNote>(ctx, "notes", (s) => s.notes, { column: "updated_at" }),
      listTable<BookmarkItem>(ctx, "bookmarks", (s) => s.bookmarks, { column: "created_at" }),
    ]);
    return ok({ notes, bookmarks });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireAuthContext("brain:post");
    const body = BrainPostSchema.parse(await req.json());

    if (body.kind === "note") {
      const note: KnowledgeNote = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        title: body.title,
        content_md: body.content_md,
        folder: body.folder,
        tags: body.tags,
        linked_note_ids: body.linked_note_ids,
        is_pinned: false,
        updated_at: new Date().toISOString(),
      };
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore(ctx).notes.unshift(note);
      } else {
        const { error } = await ctx.supabase.from("notes").insert(note);
        if (error) throw error;
        const chunks = chunkText(`${note.title}\n${note.content_md}`);
        if (chunks.length > 0) {
          await ctx.supabase.from("document_chunks").insert(
            chunks.map((c, idx) => ({
              user_id: ctx.userId,
              note_id: note.id,
              chunk_index: idx,
              content: c,
              token_count: Math.ceil(c.length / 4),
              metadata: { title: note.title, folder: note.folder },
            }))
          );
        }
      }
      return ok({ note }, 201);
    }

    if (body.kind === "update_note") {
      if (ctx.isDemo || !ctx.supabase) {
        const note = getDemoStore(ctx).notes.find((n) => n.id === body.id);
        if (!note) throw new ApiError(404, "NOT_FOUND", "Note not found.");
        if (body.title !== undefined) note.title = body.title;
        if (body.content_md !== undefined) note.content_md = body.content_md;
        if (body.folder !== undefined) note.folder = body.folder;
        if (body.tags !== undefined) note.tags = body.tags;
        if (body.linked_note_ids !== undefined) note.linked_note_ids = body.linked_note_ids;
        if (body.is_pinned !== undefined) note.is_pinned = body.is_pinned;
        note.updated_at = new Date().toISOString();
        return ok({ note });
      }
      const { data, error } = await ctx.supabase
        .from("notes")
        .update({
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.content_md !== undefined ? { content_md: body.content_md } : {}),
          ...(body.folder !== undefined ? { folder: body.folder } : {}),
          ...(body.tags !== undefined ? { tags: body.tags } : {}),
          ...(body.linked_note_ids !== undefined ? { linked_note_ids: body.linked_note_ids } : {}),
          ...(body.is_pinned !== undefined ? { is_pinned: body.is_pinned } : {}),
        })
        .eq("id", body.id)
        .eq("user_id", ctx.userId)
        .select("*")
        .single();
      if (error || !data) throw new ApiError(404, "NOT_FOUND", "Note not found.");
      return ok({ note: data });
    }

    if (body.kind === "delete_note") {
      if (ctx.isDemo || !ctx.supabase) {
        const store = getDemoStore(ctx);
        store.notes = store.notes.filter((n) => n.id !== body.id);
      } else {
        await ctx.supabase.from("notes").delete().eq("id", body.id).eq("user_id", ctx.userId);
      }
      return ok({ deleted: true });
    }

    if (body.kind === "bookmark") {
      const bm: BookmarkItem = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        title: body.title,
        url: body.url,
        description: body.description,
        folder: body.folder,
        tags: body.tags,
        created_at: new Date().toISOString(),
      };
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore(ctx).bookmarks.unshift(bm);
      } else {
        const { error } = await ctx.supabase.from("bookmarks").insert(bm);
        if (error) throw error;
      }
      return ok({ bookmark: bm }, 201);
    }

    if (body.kind === "delete_bookmark") {
      if (ctx.isDemo || !ctx.supabase) {
        const store = getDemoStore(ctx);
        store.bookmarks = store.bookmarks.filter((b) => b.id !== body.id);
      } else {
        await ctx.supabase.from("bookmarks").delete().eq("id", body.id).eq("user_id", ctx.userId);
      }
      return ok({ deleted: true });
    }

    // ask BrainOS (strictly user-isolated RAG with stop-word filtering & relevance threshold)
    const [notes, documents] = await Promise.all([
      listTable<KnowledgeNote>(ctx, "notes", (s) => s.notes),
      listTable<VaultDocument>(ctx, "documents", (s) => s.documents),
    ]);

    const matches = [
      ...notes.map((n) => ({
        sourceType: "note" as const,
        id: n.id,
        title: n.title,
        href: `/brain?noteId=${encodeURIComponent(n.id)}`,
        excerpt: n.content_md.slice(0, 260),
        score: computeKeywordRelevance(
          body.query,
          `${n.title} ${n.tags.join(" ")} ${n.content_md}`,
          n.title
        ),
      })),
      ...documents.map((d) => ({
        sourceType: "document" as const,
        id: d.id,
        title: d.title,
        href: `/vault?docId=${encodeURIComponent(d.id)}`,
        excerpt: d.summary || d.extracted_text.slice(0, 260),
        score: computeKeywordRelevance(
          body.query,
          `${d.title} ${d.tags.join(" ")} ${d.summary} ${d.extracted_text}`,
          d.title
        ),
      })),
    ]
      .filter((m) => m.score >= MIN_RAG_RELEVANCE_THRESHOLD)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);

    const answer =
      matches.length > 0
        ? `Found **${matches.length}** high-relevance source(s) in your BrainOS & VaultOS:\n\n` +
          matches
            .map(
              (m) =>
                `- **${m.title}** (${m.sourceType}, ${Math.round(m.score * 100)}% match): ${m.excerpt}`
            )
            .join("\n")
        : "No high-relevance notes or documents matched that query in your personal knowledge base.";

    return ok({ answer, sources: matches });
  } catch (err) {
    return handleApiError(err);
  }
}
