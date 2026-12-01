"use client";

import * as React from "react";
import { toast } from "sonner";
import { BookOpen, Bookmark, Plus, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { BookmarkItem, KnowledgeNote } from "@/types/lifeos";

export default function BrainPage() {
  const [notes, setNotes] = React.useState<KnowledgeNote[]>([]);
  const [bookmarks, setBookmarks] = React.useState<BookmarkItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [query, setQuery] = React.useState("");
  const [qaResult, setQaResult] = React.useState<{
    answer: string;
    sources: Array<{ sourceType: string; id: string; title: string; score: number }>;
  } | null>(null);

  const [noteModal, setNoteModal] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [folder, setFolder] = React.useState("General");
  const [content, setContent] = React.useState("");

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

  async function handleCreateNote(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/brain", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "note", title, folder, content_md: content }),
    });
    if (res.ok) {
      toast.success("Note saved & indexed!");
      setNoteModal(false);
      setTitle("");
      setContent("");
      void loadBrain();
    }
  }

  if (loading) return <Skeleton className="h-72" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">BrainOS</h1>
          <p className="text-xs text-muted-foreground">
            Personal Markdown knowledge base, linked notes, bookmarks &amp; user-isolated RAG search
          </p>
        </div>
        <Button size="sm" onClick={() => setNoteModal(true)}>
          <Plus className="h-3.5 w-3.5" /> New Note
        </Button>
      </div>

      {/* Knowledge Q&A */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Search className="h-4 w-4 text-indigo-500" />
            Ask Your Notes &amp; Documents
          </CardTitle>
          <CardDescription>
            Retrieves strictly from your authenticated personal BrainOS &amp; VaultOS index
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <form onSubmit={handleAsk} className="flex gap-2">
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. PostgreSQL indexing, deadlock avoidance, IndiGo flight..."
            />
            <Button type="submit">Search</Button>
          </form>
          {qaResult && (
            <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs space-y-2">
              <div className="whitespace-pre-wrap">{qaResult.answer}</div>
              {qaResult.sources.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {qaResult.sources.map((s) => (
                    <Badge key={s.id} variant="outline">
                      Source: {s.title} ({s.sourceType})
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2 grid gap-4 sm:grid-cols-2">
          {notes.map((n) => (
            <Card key={n.id}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-indigo-500" />
                    {n.title}
                  </CardTitle>
                  <Badge variant="secondary">{n.folder}</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <p className="line-clamp-4 whitespace-pre-wrap text-muted-foreground">
                  {n.content_md}
                </p>
                <div className="flex flex-wrap gap-1">
                  {n.tags.map((t) => (
                    <Badge key={t} variant="outline" className="text-[10px]">
                      #{t}
                    </Badge>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Bookmark className="h-4 w-4 text-indigo-500" />
              Bookmarks
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {bookmarks.map((b) => (
              <a
                key={b.id}
                href={b.url}
                target="_blank"
                rel="noreferrer"
                className="block rounded-lg border border-border p-3 text-xs hover:bg-muted/60"
              >
                <div className="font-medium text-indigo-600 dark:text-indigo-400">{b.title}</div>
                <div className="text-muted-foreground mt-0.5">{b.description}</div>
              </a>
            ))}
          </CardContent>
        </Card>
      </div>

      <Dialog open={noteModal} onOpenChange={setNoteModal}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Create Markdown Note</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateNote} className="space-y-3">
            <Input
              placeholder="Note title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
            <Input
              placeholder="Folder (e.g. Systems & DB)"
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
            />
            <Textarea
              rows={6}
              placeholder="Markdown content..."
              value={content}
              onChange={(e) => setContent(e.target.value)}
              required
            />
            <Button type="submit" className="w-full">
              Save &amp; Index Note
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
