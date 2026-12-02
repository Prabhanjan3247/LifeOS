import { z } from "zod";
import { handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { loadFullSnapshot, recordAuditLog } from "@/lib/data/repository";
import type { ApprovalRequest } from "@/types/lifeos";

export const dynamic = "force-dynamic";

function toIcsUtcTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "20260101T000000Z";
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function escapeIcsText(val: string): string {
  return val
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function parseIcsTimestamp(raw: string): string {
  const clean = raw.trim();
  const m = clean.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m) return new Date(Date.now() + 86400_000).toISOString();
  const [, y, mo, d, h = "09", mi = "00", s = "00"] = m;
  return new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s))).toISOString();
}

export async function GET() {
  try {
    const ctx = await requireAuthContext("time:ics_export");
    const snap = await loadFullSnapshot(ctx);

    const lines: string[] = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//LifeOS//Horizon Calendar//EN",
      "CALSCALE:GREGORIAN",
    ];

    for (const ev of snap.calendarEvents.filter((e) => !e.is_cancelled)) {
      lines.push(
        "BEGIN:VEVENT",
        `UID:lifeos-ev-${ev.id}@lifeosly.vercel.app`,
        `DTSTAMP:${toIcsUtcTimestamp(new Date().toISOString())}`,
        `DTSTART:${toIcsUtcTimestamp(ev.start_at)}`,
        `DTEND:${toIcsUtcTimestamp(ev.end_at)}`,
        `SUMMARY:${escapeIcsText(ev.title)}`,
        ...(ev.location ? [`LOCATION:${escapeIcsText(ev.location)}`] : []),
        ...(ev.description ? [`DESCRIPTION:${escapeIcsText(ev.description)}`] : []),
        "END:VEVENT"
      );
    }

    for (const ass of snap.assessments) {
      if (!ass.due_at) continue;
      const c = snap.courses.find((x) => x.id === ass.course_id);
      const summary = c ? `${c.code} ${ass.title}` : ass.title;
      const start = ass.due_at;
      const end = new Date(new Date(start).getTime() + 2 * 3600_000).toISOString();
      lines.push(
        "BEGIN:VEVENT",
        `UID:lifeos-exam-${ass.id}@lifeosly.vercel.app`,
        `DTSTAMP:${toIcsUtcTimestamp(new Date().toISOString())}`,
        `DTSTART:${toIcsUtcTimestamp(start)}`,
        `DTEND:${toIcsUtcTimestamp(end)}`,
        `SUMMARY:${escapeIcsText(summary)}`,
        "END:VEVENT"
      );
    }

    lines.push("END:VCALENDAR");

    return new Response(lines.join("\r\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `attachment; filename="lifeos-calendar-${new Date().toISOString().slice(0, 10)}.ics"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const ImportIcsSchema = z.object({
  icsContent: z.string().min(10).max(200_000),
});

export async function POST(req: Request) {
  try {
    const ctx = await requireAuthContext("time:ics_import");
    const { icsContent } = ImportIcsSchema.parse(await req.json());

    const blocks = icsContent.split(/BEGIN:VEVENT/i).slice(1);
    const parsedEvents: Array<{ title: string; start_at: string; end_at: string; location: string }> = [];

    for (const block of blocks.slice(0, 20)) {
      const endSplit = block.split(/END:VEVENT/i)[0] ?? block;
      const summaryMatch = endSplit.match(/^SUMMARY(?:;[^:]*)?:(.*)$/im);
      const startMatch = endSplit.match(/^DTSTART(?:;[^:]*)?:(.*)$/im);
      const endMatch = endSplit.match(/^DTEND(?:;[^:]*)?:(.*)$/im);
      const locMatch = endSplit.match(/^LOCATION(?:;[^:]*)?:(.*)$/im);
      if (!summaryMatch?.[1] || !startMatch?.[1]) continue;

      const startIso = parseIcsTimestamp(startMatch[1]);
      const endIso = endMatch?.[1]
        ? parseIcsTimestamp(endMatch[1])
        : new Date(new Date(startIso).getTime() + 3600_000).toISOString();

      parsedEvents.push({
        title: summaryMatch[1].trim().replace(/\\([,;\\])/g, "$1").slice(0, 160),
        start_at: startIso,
        end_at: endIso,
        location: (locMatch?.[1] ?? "").trim().replace(/\\([,;\\])/g, "$1").slice(0, 120),
      });
    }

    if (parsedEvents.length === 0) {
      return ok({ staged: 0, message: "No valid VEVENT entries found in .ics content." });
    }

    const approval: ApprovalRequest = {
      id: crypto.randomUUID(),
      user_id: ctx.userId,
      source: "smart_capture",
      action_type: "create_study_schedule",
      title: `Import ${parsedEvents.length} ICS calendar event(s)`,
      summary: "Review parsed ICS events before adding to TimeOS calendar.",
      payload: {
        title: "Imported ICS Calendar Events",
        sessions: parsedEvents,
      },
      proposed_links: [],
      status: "pending",
      idempotency_key: `ics-import-${Date.now()}-${parsedEvents.length}`,
      created_at: new Date().toISOString(),
    };

    if (ctx.isDemo || !ctx.supabase) {
      getDemoStore(ctx).approvalRequests.unshift(approval);
    } else {
      await ctx.supabase.from("approval_requests").insert(approval);
    }

    await recordAuditLog(ctx, {
      action: "time.ics_staged",
      entity_type: "approval_request",
      entity_id: approval.id,
      metadata: { eventsCount: parsedEvents.length },
    });

    return ok({ staged: parsedEvents.length, approval, events: parsedEvents }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
