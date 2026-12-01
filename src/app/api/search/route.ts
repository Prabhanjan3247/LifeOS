import { handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { loadFullSnapshot } from "@/lib/data/repository";

export async function GET(req: Request) {
  try {
    const ctx = await requireAuthContext("search:get");
    const q = (new URL(req.url).searchParams.get("q") || "").trim().toLowerCase();
    if (!q) {
      return ok({ results: [] });
    }

    const snapshot = await loadFullSnapshot(ctx);
    const results: Array<{
      id: string;
      module: string;
      title: string;
      subtitle: string;
      href: string;
    }> = [];

    for (const tx of snapshot.transactions) {
      if (
        tx.merchant.toLowerCase().includes(q) ||
        tx.description.toLowerCase().includes(q)
      ) {
        results.push({
          id: tx.id,
          module: "FinanceOS",
          title: tx.merchant || tx.description,
          subtitle: `${tx.type} • ${(tx.amount_minor / 100).toFixed(2)} ${tx.currency}`,
          href: "/finance",
        });
      }
    }

    for (const task of snapshot.tasks) {
      if (task.title.toLowerCase().includes(q) || task.description.toLowerCase().includes(q)) {
        results.push({
          id: task.id,
          module: "TimeOS",
          title: task.title,
          subtitle: `Task • ${task.status} (${task.priority})`,
          href: "/time",
        });
      }
    }

    for (const course of snapshot.courses) {
      if (course.title.toLowerCase().includes(q) || course.code.toLowerCase().includes(q)) {
        results.push({
          id: course.id,
          module: "AcademicOS",
          title: `${course.code} ${course.title}`,
          subtitle: `${course.credits} credits`,
          href: "/academics",
        });
      }
    }

    for (const job of snapshot.jobApplications) {
      if (job.company.toLowerCase().includes(q) || job.role.toLowerCase().includes(q)) {
        results.push({
          id: job.id,
          module: "CareerOS",
          title: `${job.company} — ${job.role}`,
          subtitle: `Stage: ${job.stage}`,
          href: "/career",
        });
      }
    }

    for (const doc of snapshot.documents) {
      if (
        doc.title.toLowerCase().includes(q) ||
        doc.summary.toLowerCase().includes(q) ||
        doc.extracted_text.toLowerCase().includes(q)
      ) {
        results.push({
          id: doc.id,
          module: "VaultOS",
          title: doc.title,
          subtitle: `${doc.category} • ${doc.ocr_status}`,
          href: "/vault",
        });
      }
    }

    for (const note of snapshot.notes) {
      if (note.title.toLowerCase().includes(q) || note.content_md.toLowerCase().includes(q)) {
        results.push({
          id: note.id,
          module: "BrainOS",
          title: note.title,
          subtitle: `Folder: ${note.folder}`,
          href: "/brain",
        });
      }
    }

    return ok({ results: results.slice(0, 20) });
  } catch (err) {
    return handleApiError(err);
  }
}
