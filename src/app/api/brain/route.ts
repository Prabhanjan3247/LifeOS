import { z } from "zod";
import { ApiError, handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { listTable } from "@/lib/data/repository";
import { chunkText, computeKeywordRelevance } from "@/lib/domain/rag";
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
  tags: z.array(z.string()).optional(),
});

const CreateBookmarkSchema = z.object({
  kind: z.literal("bookmark"),
  title: z.string().min(1).max(200),
  url: z.string().url(),
  description: z.string().max(500).default(""),
  folder: z.string().max(60).default("Reading"),
  tags: z.array(z.string()).default([]),
});

const BrainQuerySchema = z.object({
  kind: z.literal("ask"),
  query: z.string().min(2).max(500),
});

const BrainPostSchema = z.discriminatedUnion("kind", [
  CreateNoteSchema,
  UpdateNoteSchema,
  CreateBookmarkSchema,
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
        getDemoStore().notes.unshift(note);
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
        const note = getDemoStore().notes.find((n) => n.id === body.id);
        if (!note) throw new ApiError(404, "NOT_FOUND", "Note not found.");
        if (body.title !== undefined) note.title = body.title;
        if (body.content_md !== undefined) note.content_md = body.content_md;
        if (body.tags !== undefined) note.tags = body.tags;
        note.updated_at = new Date().toISOString();
        return ok({ note });
      }
      const { data, error } = await ctx.supabase
        .from("notes")
        .update({
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.content_md !== undefined ? { content_md: body.content_md } : {}),
          ...(body.tags !== undefined ? { tags: body.tags } : {}),
        })
        .eq("id", body.id)
        .eq("user_id", ctx.userId)
        .select("*")
        .single();
      if (error || !data) throw new ApiError(404, "NOT_FOUND", "Note not found.");
      return ok({ note: data });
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
        getDemoStore().bookmarks.unshift(bm);
      } else {
        const { error } = await ctx.supabase.from("bookmarks").insert(bm);
        if (error) throw error;
      }
      return ok({ bookmark: bm }, 201);
    }

    // ask BrainOS (strictly user-isolated RAG)
    const [notes, documents] = await Promise.all([
      listTable<KnowledgeNote>(ctx, "notes", (s) => s.notes),
      listTable<VaultDocument>(ctx, "documents", (s) => s.documents),
    ]);

    const matches = [
      ...notes.map((n) => ({
        sourceType: "note" as const,
        id: n.id,
        title: n.title,
        excerpt: n.content_md.slice(0, 260),
        score: computeKeywordRelevance(body.query, `${n.title} ${n.tags.join(" ")} ${n.content_md}`),
      })),
      ...documents.map((d) => ({
        sourceType: "document" as const,
        id: d.id,
        title: d.title,
        excerpt: d.summary || d.extracted_text.slice(0, 260),
        score: computeKeywordRelevance(
          body.query,
          `${d.title} ${d.tags.join(" ")} ${d.summary} ${d.extracted_text}`
        ),
      })),
    ]
      .filter((m) => m.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);

    const answer =
      matches.length > 0
        ? `Found ${matches.length} relevant source(s) in your personal BrainOS & VaultOS:\n\n` +
          matches.map((m) => `- **${m.title}** (${m.sourceType}): ${m.excerpt}`).join("\n")
        : "No matching notes or documents found for that query in your personal knowledge base.";

    return ok({ answer, sources: matches });
  } catch (err) {
    return handleApiError(err);
  }
}
