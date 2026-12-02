"use client";

import * as React from "react";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  Download,
  Eye,
  FileText,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { VaultDocument } from "@/types/lifeos";

function VaultContent() {
  const searchParams = useSearchParams();
  const highlightedDocId = searchParams.get("docId");

  const [docs, setDocs] = React.useState<VaultDocument[]>([]);
  const [totalBytes, setTotalBytes] = React.useState(0);
  const [storageLimitBytes, setStorageLimitBytes] = React.useState(1024 * 1024 * 1024);
  const [loading, setLoading] = React.useState(true);
  const [search, setSearch] = React.useState("");
  const [catFilter, setCatFilter] = React.useState("all");
  const [folderFilter, setFolderFilter] = React.useState("all");
  const [uploading, setUploading] = React.useState(false);
  const [uploadCat, setUploadCat] = React.useState<VaultDocument["category"]>("other");
  const [uploadFolder, setUploadFolder] = React.useState("General");

  const [previewDoc, setPreviewDoc] = React.useState<{
    doc: VaultDocument;
    signedUrl: string | null;
    text: string;
  } | null>(null);

  const [editDoc, setEditDoc] = React.useState<VaultDocument | null>(null);
  const [editTitle, setEditTitle] = React.useState("");
  const [editFolder, setEditFolder] = React.useState("");
  const [editExpiry, setEditExpiry] = React.useState("");

  const loadDocs = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/vault", { cache: "no-store" });
      const json = await res.json();
      if (json.ok) {
        setDocs(json.data.documents || []);
        setTotalBytes(json.data.totalBytes || 0);
        if (json.data.storageLimitBytes) setStorageLimitBytes(json.data.storageLimitBytes);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadDocs();
  }, [loadDocs]);

  React.useEffect(() => {
    const onDataUpdated = () => {
      void loadDocs();
    };
    window.addEventListener("lifeos:data-updated", onDataUpdated);
    return () => window.removeEventListener("lifeos:data-updated", onDataUpdated);
  }, [loadDocs]);

  const actionHandledRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const action = new URLSearchParams(window.location.search).get("action");
    if (action === "upload" && actionHandledRef.current !== "upload") {
      actionHandledRef.current = "upload";
      const input = document.querySelector<HTMLInputElement>('input[aria-label="Upload file to VaultOS"]');
      input?.scrollIntoView({ behavior: "smooth", block: "center" });
      input?.focus();
      toast.info("Choose or drop a file below to store it securely in VaultOS.");
    }
  }, []);

  async function handleFileUpload(file: File) {
    const allowedExt = /\.(pdf|png|jpg|jpeg|webp|txt|csv|md)$/i;
    if (!allowedExt.test(file.name)) {
      toast.error("Unsupported file format. Supported: PDF, PNG, JPEG, WebP, TXT, CSV, MD.");
      return;
    }
    if (file.size === 0) {
      toast.error("Cannot upload empty or corrupt file (0 bytes).");
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      toast.error("File exceeds the 25 MB upload limit.");
      return;
    }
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
      form.append("folder", uploadFolder || "General");
      if (extractedText) form.append("extracted_text", extractedText);

      const res = await fetch("/api/vault", { method: "POST", body: form });
      const json = await res.json();
      if (!json.ok) {
        toast.error(json.error?.message || "Upload failed");
        return;
      }
      if (json.data.duplicateWarning) {
        toast.warning(`Note: Matches existing file "${json.data.duplicateWarning.title}".`);
      } else {
        toast.success("Document stored in private vault!");
      }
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

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editDoc) return;
    const res = await fetch("/api/vault", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: editDoc.id,
        title: editTitle,
        folder: editFolder,
        expiry_date: editExpiry || null,
      }),
    });
    if (res.ok) {
      toast.success("Document updated");
      setEditDoc(null);
      void loadDocs();
    }
  }

  async function handleRetryOcr(docId: string) {
    const res = await fetch("/api/vault", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: docId, retry_ocr: true }),
    });
    if (res.ok) {
      toast.success("OCR re-queued");
      void loadDocs();
    }
  }

  async function handleDeleteDoc(docId: string) {
    const res = await fetch(`/api/vault?id=${encodeURIComponent(docId)}`, { method: "DELETE" });
    if (res.ok) {
      toast.success("Document removed");
      void loadDocs();
    }
  }

  if (loading) return <Skeleton className="h-72" />;

  const folders = Array.from(new Set(docs.map((d) => d.folder || "General")));
  const expiringDocs = docs.filter((d) => d.expiry_date);
  const filtered = docs.filter((d) => {
    if (catFilter !== "all" && d.category !== catFilter) return false;
    if (folderFilter !== "all" && (d.folder || "General") !== folderFilter) return false;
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

  const usedMb = (totalBytes / (1024 * 1024)).toFixed(2);
  const limitMb = Math.round(storageLimitBytes / (1024 * 1024));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">VaultOS</h1>
          <p className="text-xs text-muted-foreground">
            Private document vault • {usedMb} MB / {limitMb} MB used • Short-lived signed URLs &amp; OCR
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label="Upload folder"
            value={uploadFolder}
            onChange={(e) => setUploadFolder(e.target.value)}
            placeholder="Folder"
            className="w-28"
          />
          <Select
            aria-label="Upload category"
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

          <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 text-xs font-medium text-primary-foreground hover:opacity-90">
            {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            Upload File (Max 25 MB)
            <input
              type="file"
              aria-label="Upload file to VaultOS"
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

      {expiringDocs.length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
          <strong>Expiry &amp; Renewal Reminders:</strong>{" "}
          {expiringDocs.map((d) => `${d.title} (${d.expiry_date})`).join(" • ")}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            aria-label="Search vault documents"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search document titles, summaries, or OCR text..."
            className="pl-8"
          />
        </div>
        <Select
          aria-label="Filter by folder"
          value={folderFilter}
          onChange={(e) => setFolderFilter(e.target.value)}
          className="w-36"
        >
          <option value="all">All Folders</option>
          {folders.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Filter by category"
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value)}
          className="w-40"
        >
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
          <Card
            key={doc.id}
            className={highlightedDocId === doc.id ? "ring-2 ring-indigo-500" : undefined}
          >
            <CardHeader className="pb-2">
              <div className="flex items-start justify-between gap-2">
                <CardTitle className="flex items-center gap-2 truncate">
                  <FileText className="h-4 w-4 shrink-0 text-indigo-500" />
                  <span className="truncate">{doc.title}</span>
                </CardTitle>
                <Badge variant="secondary">{doc.category}</Badge>
              </div>
              <CardDescription>
                {doc.folder || "General"} • {Math.max(1, Math.round(doc.size_bytes / 1024))} KB • OCR:{" "}
                {doc.ocr_status}
                {doc.expiry_date ? ` • Expires ${doc.expiry_date}` : ""}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <p className="line-clamp-3 text-muted-foreground">{doc.summary}</p>
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex gap-1">
                  <Button size="sm" variant="outline" onClick={() => void openPreview(doc)}>
                    <Eye className="h-3.5 w-3.5" /> Preview
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Edit ${doc.title}`}
                    onClick={() => {
                      setEditDoc(doc);
                      setEditTitle(doc.title);
                      setEditFolder(doc.folder || "General");
                      setEditExpiry(doc.expiry_date || "");
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  {doc.ocr_status === "failed" && (
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Retry OCR"
                      onClick={() => void handleRetryOcr(doc.id)}
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </Button>
                  )}
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Delete ${doc.title}`}
                    onClick={() => void handleDeleteDoc(doc.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-red-500" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Preview Dialog (PDF iframe / Image / Extracted Text + Download) */}
      <Dialog open={Boolean(previewDoc)} onOpenChange={(o) => !o && setPreviewDoc(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{previewDoc?.doc.title}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            {previewDoc?.signedUrl ? (
              <>
                <div className="flex justify-end">
                  <Button size="sm" variant="outline" asChild>
                    <a href={previewDoc.signedUrl} download={previewDoc.doc.title} target="_blank" rel="noreferrer">
                      <Download className="h-3.5 w-3.5" /> Download Private File
                    </a>
                  </Button>
                </div>
                {previewDoc.doc.mime_type === "application/pdf" ? (
                  <iframe
                    src={previewDoc.signedUrl}
                    title={previewDoc.doc.title}
                    className="h-80 w-full rounded-lg border border-border"
                  />
                ) : previewDoc.doc.mime_type.startsWith("image/") ? (
                  <img
                    src={previewDoc.signedUrl}
                    alt={previewDoc.doc.title}
                    className="max-h-80 w-auto rounded-lg border border-border mx-auto"
                  />
                ) : null}
              </>
            ) : (
              <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2">
                <span>Demo preview mode — download simulated text archive:</span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (!previewDoc) return;
                    const blob = new Blob([previewDoc.text], { type: "text/plain" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `${previewDoc.doc.title}.txt`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                >
                  <Download className="h-3.5 w-3.5" /> Download
                </Button>
              </div>
            )}
            <div className="rounded-lg border border-border bg-muted/40 p-3 whitespace-pre-wrap font-mono max-h-60 overflow-y-auto">
              {previewDoc?.text || "No extracted text preview available."}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit Document Dialog */}
      <Dialog open={Boolean(editDoc)} onOpenChange={(o) => !o && setEditDoc(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Edit Document Metadata</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveEdit} className="space-y-3">
            <div>
              <label htmlFor="doc-edit-title" className="text-xs font-medium">Title</label>
              <Input
                id="doc-edit-title"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="doc-edit-folder" className="text-xs font-medium">Folder</label>
              <Input
                id="doc-edit-folder"
                value={editFolder}
                onChange={(e) => setEditFolder(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="doc-edit-expiry" className="text-xs font-medium">Expiry Date</label>
              <Input
                id="doc-edit-expiry"
                type="date"
                value={editExpiry}
                onChange={(e) => setEditExpiry(e.target.value)}
              />
            </div>
            <Button type="submit" className="w-full">
              Save Changes
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function VaultPage() {
  return (
    <Suspense fallback={<Skeleton className="h-72" />}>
      <VaultContent />
    </Suspense>
  );
}
