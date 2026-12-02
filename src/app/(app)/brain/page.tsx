"use client";

import * as React from "react";
import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { BookOpen, Bookmark, Link2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { MarkdownRenderer } from "@/components/ui/markdown-renderer";
import { Skeleton } from "@/components/ui/skeleton";
import type { BookmarkItem, KnowledgeNote } from "@/types/lifeos";

function BrainContent() {
  const searchParams = useSearchParams();
  const highlightedNoteId = searchParams.get("noteId");

  const [notes, setNotes] = React.useState<KnowledgeNote[]>([]);
  const [bookmarks, setBookmarks] = React.useState<BookmarkItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [query, setQuery] = React.useState("");
  const [qaResult, setQaResult] = React.useState<{
    answer: string;
    sources: Array<{ sourceType: string; id: string; title: string; href?: string; score: number }>;
  } | null>(null);

  const [noteModal, setNoteModal] = React.useState(false);
  const [editingNote, setEditingNote] = React.useState<KnowledgeNote | null>(null);
  const [editorPreview, setEditorPreview] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [folder, setFolder] = React.useState("General");
  const [content, setContent] = React.useState("");

  const [bmModal, setBmModal] = React.useState(false);
  const [bmTitle, setBmTitle] = React.useState("");
  const [bmUrl, setBmUrl] = React.useState("");
  const [bmDesc, setBmDesc] = React.useState("");

  const loadBrain = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/brain");
      const json = await res.json();
      if (json.ok) {
        setNotes(json.data.notes || []);
        setBookmarks(json.data.bookmarks || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadBrain();
  }, [loadBrain]);

  async function handleAsk(e: React.FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    const res = await fetch("/api/brain", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "ask", query }),
    });
    const json = await res.json();
    if (json.ok) setQaResult(json.data);
  }

  function openNewNoteModal() {
    setEditingNote(null);
    setTitle("");
    setFolder("General");
    setContent("");
    setEditorPreview(false);
    setNoteModal(true);
  }

  function openEditNoteModal(note: KnowledgeNote) {
    setEditingNote(note);
    setTitle(note.title);
    setFolder(note.folder);
    setContent(note.content_md);
    setEditorPreview(false);
    setNoteModal(true);
  }

  async function handleSaveNote(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/brain", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        editingNote
          ? { kind: "update_note", id: editingNote.id, title, folder, content_md: content }
          : { kind: "note", title, folder, content_md: content }
      ),
    });
    if (res.ok) {
      toast.success(editingNote ? "Note updated" : "Note saved & indexed!");
      setNoteModal(false);
      void loadBrain();
    }
  }

  async function handleDeleteNote(id: string) {
    const res = await fetch("/api/brain", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "delete_note", id }),
    });
    if (res.ok) {
      toast.success("Note deleted");
      void loadBrain();
    }
  }

  async function handleCreateBookmark(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/brain", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "bookmark", title: bmTitle, url: bmUrl, description: bmDesc }),
    });
    if (res.ok) {
      toast.success("Bookmark saved");
      setBmModal(false);
      setBmTitle("");
      setBmUrl("");
      setBmDesc("");
      void loadBrain();
    }
  }

  async function handleDeleteBookmark(id: string) {
    await fetch("/api/brain", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "delete_bookmark", id }),
    });
    void loadBrain();
  }

  const loadBrainRef = React.useRef(loadBrain);
  loadBrainRef.current = loadBrain;
  const openNewNoteRef = React.useRef(openNewNoteModal);
  openNewNoteRef.current = openNewNoteModal;

  React.useEffect(() => {
    const onDataUpdated = () => {
      void loadBrainRef.current();
    };
    window.addEventListener("lifeos:data-updated", onDataUpdated);
    return () => window.removeEventListener("lifeos:data-updated", onDataUpdated);
  }, []);

  const actionHandledRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const action = new URLSearchParams(window.location.search).get("action");
    if (action === "add" && actionHandledRef.current !== "add") {
      actionHandledRef.current = "add";
      openNewNoteRef.current();
    }
  }, []);

  if (loading) return <Skeleton className="h-72" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">BrainOS</h1>
          <p className="text-xs text-muted-foreground">
            Rendered Markdown knowledge base, linked notes, bookmarks &amp; relevance-filtered RAG
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setBmModal(true)}>
            <Plus className="h-3.5 w-3.5" /> Add Bookmark
          </Button>
          <Button size="sm" onClick={openNewNoteModal}>
            <Plus className="h-3.5 w-3.5" /> New Note
          </Button>
        </div>
      </div>

      {/* Knowledge Q&A */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Search className="h-4 w-4 text-indigo-500" />
            Ask Your Notes &amp; Documents
          </CardTitle>
          <CardDescription>
            Hybrid keyword relevance filtering excludes unrelated documents automatically
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <form onSubmit={handleAsk} className="flex gap-2">
            <Input
              aria-label="Search BrainOS notes and documents"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. deadlock avoidance using Banker's Algorithm, PostgreSQL indexing..."
            />
            <Button type="submit">Search</Button>
          </form>
          {qaResult && (
            <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-2">
              <MarkdownRenderer content={qaResult.answer} />
              {qaResult.sources.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {qaResult.sources.map((s) => (
                    <Link key={s.id} href={s.href || "/brain"}>
                      <Badge variant="outline" className="cursor-pointer hover:bg-muted">
                        Source: {s.title} ({s.score >= 0.7 ? "High match" : s.score >= 0.45 ? "Relevant" : "Partial"})
                      </Badge>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2 grid gap-4 sm:grid-cols-2">
          {notes.map((n) => {
            const linkedTitles = n.linked_note_ids
              .map((id) => notes.find((x) => x.id === id))
              .filter(Boolean) as KnowledgeNote[];
            return (
              <Card
                key={n.id}
                className={highlightedNoteId === n.id ? "ring-2 ring-indigo-500" : undefined}
              >
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="flex items-center gap-2">
                      <BookOpen className="h-4 w-4 text-indigo-500" />
                      {n.title}
                    </CardTitle>
                    <div className="flex items-center gap-1">
                      <Badge variant="secondary">{n.folder}</Badge>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Edit ${n.title}`}
                        onClick={() => openEditNoteModal(n)}
                        className="h-6 w-6"
                      >
                        <Pencil className="h-3 w-3" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Delete ${n.title}`}
                        onClick={() => void handleDeleteNote(n.id)}
                        className="h-6 w-6"
                      >
                        <Trash2 className="h-3 w-3 text-muted-foreground hover:text-red-500" />
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2 text-xs">
                  <div className="max-h-40 overflow-y-auto">
                    <MarkdownRenderer content={n.content_md} />
                  </div>
                  {linkedTitles.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1 pt-1 text-[11px] text-muted-foreground">
                      <Link2 className="h-3 w-3" />
                      {linkedTitles.map((ln) => (
                        <button
                          key={ln.id}
                          type="button"
                          onClick={() => openEditNoteModal(ln)}
                          className="rounded focus:outline-none focus:ring-1 focus:ring-primary"
                        >
                          <Badge variant="outline" className="text-[10px] hover:bg-muted cursor-pointer">
                            {ln.title}
                          </Badge>
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-1">
                    {n.tags.map((t) => (
                      <Badge key={t} variant="outline" className="text-[10px]">
                        #{t}
                      </Badge>
                    ))}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Bookmark className="h-4 w-4 text-indigo-500" />
              Bookmarks ({bookmarks.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {bookmarks.map((b) => (
              <div
                key={b.id}
                className="flex items-start justify-between gap-2 rounded-lg border border-border p-3 text-xs"
              >
                <a href={b.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1">
                  <div className="font-medium text-indigo-600 dark:text-indigo-400 hover:underline">
                    {b.title}
                  </div>
                  <div className="text-muted-foreground mt-0.5">{b.description}</div>
                </a>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Delete bookmark ${b.title}`}
                  onClick={() => void handleDeleteBookmark(b.id)}
                  className="h-6 w-6 shrink-0"
                >
                  <Trash2 className="h-3 w-3" />
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* Create / Edit Note Dialog with Markdown Live Preview */}
      <Dialog open={noteModal} onOpenChange={setNoteModal}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{editingNote ? "Edit Markdown Note" : "Create Markdown Note"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveNote} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <Input
                aria-label="Note title"
                placeholder="Note title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
              <Input
                aria-label="Note folder"
                placeholder="Folder"
                value={folder}
                onChange={(e) => setFolder(e.target.value)}
              />
            </div>

            <div className="flex justify-end">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setEditorPreview((p) => !p)}
              >
                {editorPreview ? "Edit Markdown" : "Live Preview"}
              </Button>
            </div>

            {editorPreview ? (
              <div className="min-h-[160px] rounded-lg border border-border bg-muted/30 p-3">
                <MarkdownRenderer content={content || "*Nothing to preview yet.*"} />
              </div>
            ) : (
              <Textarea
                aria-label="Note Markdown content"
                rows={7}
                placeholder="Markdown content..."
                value={content}
                onChange={(e) => setContent(e.target.value)}
                required
              />
            )}

            <Button type="submit" className="w-full">
              {editingNote ? "Update Note" : "Save & Index Note"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={bmModal} onOpenChange={setBmModal}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Save Bookmark</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateBookmark} className="space-y-3">
            <Input
              placeholder="Title"
              value={bmTitle}
              onChange={(e) => setBmTitle(e.target.value)}
              required
            />
            <Input
              type="url"
              placeholder="https://..."
              value={bmUrl}
              onChange={(e) => setBmUrl(e.target.value)}
              required
            />
            <Input
              placeholder="Short description"
              value={bmDesc}
              onChange={(e) => setBmDesc(e.target.value)}
            />
            <Button type="submit" className="w-full">
              Save Bookmark
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function BrainPage() {
  return (
    <Suspense fallback={<Skeleton className="h-72" />}>
      <BrainContent />
    </Suspense>
  );
}
