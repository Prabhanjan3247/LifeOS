import { handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { loadFullSnapshot } from "@/lib/data/repository";
import { formatCurrencyMinor } from "@/lib/utils";

export async function GET(req: Request) {
  try {
    const ctx = await requireAuthContext("search:get");
    const q = (new URL(req.url).searchParams.get("q") || "").trim().toLowerCase();
    if (!q) {
      return ok({ results: [] });
    }

    const snapshot = await loadFullSnapshot(ctx);
    const currency = snapshot.profile.currency || "INR";
    const locale = snapshot.profile.locale || "en-IN";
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
        const month = tx.occurred_at.slice(0, 7);
        results.push({
          id: tx.id,
          module: "FinanceOS",
          title: tx.merchant || tx.description,
          subtitle: `${tx.type} • ${formatCurrencyMinor(tx.amount_minor, tx.currency || currency, locale)} • ${tx.occurred_at.slice(0, 10)}`,
          href: `/finance?tab=transactions&month=${encodeURIComponent(month)}&txId=${encodeURIComponent(tx.id)}`,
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
          href: `/time?tab=kanban&taskId=${encodeURIComponent(task.id)}`,
        });
      }
    }

    for (const ev of snapshot.calendarEvents) {
      if (ev.title.toLowerCase().includes(q) || ev.location.toLowerCase().includes(q)) {
        results.push({
          id: ev.id,
          module: "TimeOS",
          title: ev.title,
          subtitle: `Event • ${ev.start_at.slice(0, 10)}`,
          href: `/time?tab=calendar&eventId=${encodeURIComponent(ev.id)}`,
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
          href: `/academics?courseId=${encodeURIComponent(course.id)}`,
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
          href: `/career?jobId=${encodeURIComponent(job.id)}`,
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
          href: `/vault?docId=${encodeURIComponent(doc.id)}`,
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
          href: `/brain?noteId=${encodeURIComponent(note.id)}`,
        });
      }
    }

    return ok({ results: results.slice(0, 20) });
  } catch (err) {
    return handleApiError(err);
  }
}
