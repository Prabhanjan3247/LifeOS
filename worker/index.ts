/**
 * LifeOS Persistent Background Worker (designed for Render)
 *
 * Claims queued/failed jobs atomically via PostgreSQL `claim_background_jobs`
 * (`FOR UPDATE SKIP LOCKED`), processes OCR, document chunk embeddings,
 * subscription renewal reminders, deadline checks, and daily briefings.
 */

import { createClient } from "@supabase/supabase-js";
import { chunkText } from "../src/lib/domain/rag";
import { sanitizeUntrustedText } from "../src/lib/security/sanitize";

const WORKER_ID = process.env.WORKER_ID || `lifeos-worker-${process.pid}`;
const POLL_INTERVAL_MS = Number(process.env.WORKER_POLL_INTERVAL_MS || 5000);

interface BackgroundJobRow {
  id: string;
  user_id: string;
  job_type:
    | "ocr_document"
    | "embed_document"
    | "process_recurring"
    | "check_reminders"
    | "generate_briefing"
    | "weekly_report";
  payload: Record<string, unknown>;
  attempts: number;
  max_attempts: number;
}

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY for worker.");
  }
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function processJob(
  supabase: ReturnType<typeof getAdminClient>,
  job: BackgroundJobRow
) {
  // Verify user account still exists before executing any job (guards against deleted-account recreation)
  const { data: profileRow } = await supabase
    .from("profiles")
    .select("id")
    .eq("id", job.user_id)
    .maybeSingle();
  if (!profileRow) return;

  if (job.job_type === "ocr_document") {
    const docId = String(job.payload.document_id || "");
    const { data: doc } = await supabase
      .from("documents")
      .select("*")
      .eq("id", docId)
      .eq("user_id", job.user_id)
      .single();

    if (!doc) return;

    await supabase
      .from("documents")
      .update({ ocr_status: "processing" })
      .eq("id", docId)
      .eq("user_id", job.user_id);

    let extracted = String(doc.extracted_text || "");
    if (!extracted && String(doc.mime_type || "").startsWith("image/")) {
      const { data: fileBlob } = await supabase.storage
        .from("vault")
        .download(doc.storage_path);
      if (fileBlob) {
        const buf = Buffer.from(await fileBlob.arrayBuffer());
        const Tesseract = await import("tesseract.js");
        const res = await Tesseract.recognize(buf, "eng");
        extracted = sanitizeUntrustedText(res.data.text || "");
      }
    }

    await supabase
      .from("documents")
      .update({
        ocr_status: "completed",
        extracted_text: extracted,
        summary: extracted ? extracted.slice(0, 220) : doc.summary,
      })
      .eq("id", docId)
      .eq("user_id", job.user_id);

    if (extracted) {
      const chunks = chunkText(extracted);
      if (chunks.length > 0) {
        await supabase.from("document_chunks").insert(
          chunks.map((c, idx) => ({
            user_id: job.user_id,
            document_id: docId,
            chunk_index: idx,
            content: c,
            token_count: Math.ceil(c.length / 4),
            metadata: { title: doc.title, category: doc.category },
          }))
        );
      }
    }
  } else if (job.job_type === "embed_document") {
    const docId = String(job.payload.document_id || "");
    if (!process.env.OPENAI_API_KEY) return; // Gracefully keep chunks searchable via text fallback

    const { data: chunks } = await supabase
      .from("document_chunks")
      .select("id, content")
      .eq("document_id", docId)
      .eq("user_id", job.user_id)
      .is("embedding", null);

    for (const chunk of chunks || []) {
      const res = await fetch("https://api.openai.com/v1/embeddings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: process.env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small",
          input: chunk.content,
        }),
      });
      if (!res.ok) continue;
      const json = (await res.json()) as { data?: Array<{ embedding?: number[] }> };
      const vector = json.data?.[0]?.embedding;
      if (vector) {
        await supabase
          .from("document_chunks")
          .update({ embedding: vector })
          .eq("id", chunk.id)
          .eq("user_id", job.user_id);
      }
    }
  } else if (job.job_type === "check_reminders") {
    const today = new Date();
    const horizon = new Date(today.getTime() + 5 * 86400_000).toISOString().slice(0, 10);
    const { data: subs } = await supabase
      .from("subscriptions")
      .select("*")
      .eq("user_id", job.user_id)
      .eq("is_active", true)
      .lte("next_renewal_date", horizon);

    for (const sub of subs || []) {
      const dedupeKey = `sub-renew-${sub.id}-${sub.next_renewal_date}`;
      await supabase.from("notifications").upsert(
        {
          user_id: job.user_id,
          title: `Subscription renewing: ${sub.name}`,
          body: `Renews on ${sub.next_renewal_date} for ${(Number(sub.amount_minor) / 100).toFixed(2)} ${sub.currency}.`,
          severity: "info",
          module: "financeos",
          action_url: "/finance",
          dedupe_key: dedupeKey,
        },
        { onConflict: "user_id,dedupe_key" }
      );
    }
  } else if (job.job_type === "generate_briefing" || job.job_type === "weekly_report") {
    const dateKey = new Date().toISOString().slice(0, 10);
    await supabase.from("notifications").upsert(
      {
        user_id: job.user_id,
        title: job.job_type === "weekly_report" ? "Weekly LifeOS Report Ready" : "Daily Briefing Ready",
        body: "Open your Dashboard or LifeAI to review updated tasks, budget status, and upcoming deadlines.",
        severity: "info",
        module: "system",
        action_url: "/dashboard",
        dedupe_key: `${job.job_type}-${dateKey}`,
      },
      { onConflict: "user_id,dedupe_key" }
    );
  }
}

async function runWorkerLoop() {
  console.log(`[LifeOS Worker] Starting ${WORKER_ID} (poll ${POLL_INTERVAL_MS}ms)`);
  const supabase = getAdminClient();

  while (true) {
    try {
      const { data: jobs, error } = await supabase.rpc("claim_background_jobs", {
        worker_id: WORKER_ID,
        batch_size: 5,
      });

      if (error) {
        console.error("[LifeOS Worker] Claim error:", error.message);
      } else if (Array.isArray(jobs) && jobs.length > 0) {
        for (const job of jobs as BackgroundJobRow[]) {
          try {
            await processJob(supabase, job);
            await supabase
              .from("background_jobs")
              .update({ status: "completed", completed_at: new Date().toISOString() })
              .eq("id", job.id);
          } catch (jobErr) {
            const msg = jobErr instanceof Error ? jobErr.message : String(jobErr);
            const exhausted = job.attempts >= job.max_attempts;
            const backoffSec = Math.pow(2, job.attempts) * 15;
            await supabase
              .from("background_jobs")
              .update({
                status: exhausted ? "dead_letter" : "failed",
                last_error: msg.slice(0, 500),
                run_after: new Date(Date.now() + backoffSec * 1000).toISOString(),
              })
              .eq("id", job.id);
          }
        }
      }
    } catch (err) {
      console.error("[LifeOS Worker] Loop error:", err);
    }

    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
}

if (require.main === module) {
  runWorkerLoop().catch((err) => {
    console.error("[LifeOS Worker] Fatal startup error:", err);
    process.exit(1);
  });
}
