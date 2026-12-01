"use client";

import * as React from "react";
import { toast } from "sonner";
import { Eye, FileText, Loader2, Search, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { VaultDocument } from "@/types/lifeos";

export default function VaultPage() {
  const [docs, setDocs] = React.useState<VaultDocument[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [search, setSearch] = React.useState("");
  const [catFilter, setCatFilter] = React.useState("all");
  const [uploading, setUploading] = React.useState(false);
  const [uploadCat, setUploadCat] = React.useState<VaultDocument["category"]>("other");
  const [previewDoc, setPreviewDoc] = React.useState<{
    doc: VaultDocument;
    signedUrl: string | null;
    text: string;
  } | null>(null);

  const loadDocs = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/vault");
      const json = await res.json();
      if (json.ok) setDocs(json.data.documents || []);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadDocs();
  }, [loadDocs]);

  async function handleFileUpload(file: File) {
    setUploading(true);
    try {
      let extractedText = "";
      if (file.type.startsWith("image/")) {
        try {
          const Tesseract = await import("tesseract.js");
          const ocr = await Tesseract.recognize(file, "eng");
          extractedText = ocr.data.text?.trim() || "";
        } catch {
          // Worker OCR fallback
        }
      }

      const form = new FormData();
      form.append("file", file);
      form.append("title", file.name);
      form.append("category", uploadCat);
      if (extractedText) form.append("extracted_text", extractedText);

      const res = await fetch("/api/vault", { method: "POST", body: form });
      const json = await res.json();
      if (!json.ok) {
        toast.error(json.error?.message || "Upload failed");
        return;
      }
      toast.success("Document encrypted & stored in private vault!");
      void loadDocs();
    } finally {
      setUploading(false);
    }
  }

  async function openPreview(doc: VaultDocument) {
    const res = await fetch(`/api/vault?sign=${encodeURIComponent(doc.id)}`);
    const json = await res.json();
    if (json.ok) {
      setPreviewDoc({
        doc,
        signedUrl: json.data.signedUrl || null,
        text: json.data.previewText || doc.extracted_text || doc.summary,
      });
    }
  }

  if (loading) return <Skeleton className="h-72" />;

  const filtered = docs.filter((d) => {
    if (catFilter !== "all" && d.category !== catFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        d.title.toLowerCase().includes(q) ||
        d.summary.toLowerCase().includes(q) ||
        d.extracted_text.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">VaultOS</h1>
          <p className="text-xs text-muted-foreground">
            Private Supabase Storage with short-lived signed URLs, OCR extraction &amp; expiry tracking
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Select
            value={uploadCat}
            onChange={(e) => setUploadCat(e.target.value as VaultDocument["category"])}
            className="w-36"
          >
            <option value="other">Auto / Other</option>
            <option value="receipt">Receipt</option>
            <option value="invoice">Invoice</option>
            <option value="travel_ticket">Travel Ticket</option>
            <option value="certificate">Certificate</option>
            <option value="academic">Academic</option>
            <option value="resume">Resume</option>
            <option value="warranty">Warranty</option>
          </Select>

          <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-indigo-600 px-4 text-xs font-medium text-white hover:bg-indigo-700">
            {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            Upload File
            <input
              type="file"
              className="sr-only"
              accept=".pdf,image/*,.txt,.csv,.md"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFileUpload(f);
              }}
            />
          </label>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search document titles, summaries, or OCR text..."
            className="pl-8"
          />
        </div>
        <Select value={catFilter} onChange={(e) => setCatFilter(e.target.value)} className="w-40">
          <option value="all">All Categories</option>
          <option value="travel_ticket">Travel Tickets</option>
          <option value="receipt">Receipts</option>
          <option value="certificate">Certificates</option>
          <option value="resume">Resumes</option>
          <option value="academic">Academic</option>
          <option value="warranty">Warranties</option>
        </Select>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {filtered.map((doc) => (
          <Card key={doc.id}>
            <CardHeader className="pb-2">
              <div className="flex items-start justify-between gap-2">
                <CardTitle className="flex items-center gap-2 truncate">
                  <FileText className="h-4 w-4 shrink-0 text-indigo-500" />
                  <span className="truncate">{doc.title}</span>
                </CardTitle>
                <Badge variant="secondary">{doc.category}</Badge>
              </div>
              <CardDescription>
                {Math.max(1, Math.round(doc.size_bytes / 1024))} KB • OCR: {doc.ocr_status}
                {doc.expiry_date ? ` • Expires ${doc.expiry_date}` : ""}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <p className="line-clamp-3 text-muted-foreground">{doc.summary}</p>
              <div className="flex items-center justify-between">
                <div className="flex flex-wrap gap-1">
                  {doc.tags.slice(0, 3).map((t) => (
                    <Badge key={t} variant="outline" className="text-[10px]">
                      {t}
                    </Badge>
                  ))}
                </div>
                <Button size="sm" variant="outline" onClick={() => void openPreview(doc)}>
                  <Eye className="h-3.5 w-3.5" /> Preview
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={Boolean(previewDoc)} onOpenChange={(o) => !o && setPreviewDoc(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{previewDoc?.doc.title}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            {previewDoc?.signedUrl && (
              <a
                href={previewDoc.signedUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-block text-indigo-600 underline dark:text-indigo-400"
              >
                Open Signed Private File URL (expires in 120s)
              </a>
            )}
            <div className="rounded-lg border border-border bg-muted/40 p-3 whitespace-pre-wrap font-mono">
              {previewDoc?.text || "No extracted text preview available."}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
