import { sanitizeUntrustedText } from "@/lib/security/sanitize";
import { parseToMinorUnits, zonedDateTimeToUtcIso } from "@/lib/utils";

export type CaptureDocType =
  | "upi_receipt"
  | "receipt"
  | "travel_ticket"
  | "university_notice"
  | "job_description"
  | "certificate"
  | "subscription_invoice"
  | "general_note";

export interface CaptureProposedAction {
  action_type:
    | "create_transaction"
    | "create_calendar_event"
    | "create_task"
    | "create_subscription"
    | "create_job_application"
    | "save_document";
  title: string;
  summary: string;
  payload: Record<string, unknown>;
}

export interface SmartCaptureResult {
  detectedType: CaptureDocType;
  confidence: number;
  fieldConfidences: Record<string, number>;
  fieldProvenance: Record<string, "extracted" | "inferred" | "missing">;
  sanitizedText: string;
  extractedFields: Record<string, unknown>;
  uncertainFields: string[];
  proposedActions: CaptureProposedAction[];
}

function cleanMerchantCandidate(raw: string): string {
  // Trim at date/reference/payment-method boundaries so "QA Sample Cafe on 2026-12-01. Reference QA12345" -> "QA Sample Cafe"
  const cut = raw
    .split(
      /\s+(?:on|at|dated|date|ref|reference|utr|txn|transaction|id|via|for|using)\b|[.\n\r,;:|(]/i
    )[0]
    ?.trim();
  const normalized = (cut || raw).replace(/\s+/g, " ").trim();
  return normalized.slice(0, 80);
}

function normalizeDateToYmd(rawDate: string | null): string | null {
  if (!rawDate) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) return rawDate;
  const parts = rawDate.split(/[\/-]/);
  if (parts.length === 3 && parts[2]?.length === 4) {
    const day = parts[0].padStart(2, "0");
    const month = parts[1].padStart(2, "0");
    return `${parts[2]}-${month}-${day}`;
  }
  return null;
}

const TZ_ABBREV_MAP: Record<string, string> = {
  IST: "Asia/Kolkata",
  UTC: "UTC",
  GMT: "UTC",
  EST: "America/New_York",
  EDT: "America/New_York",
  PST: "America/Los_Angeles",
  PDT: "America/Los_Angeles",
  BST: "Europe/London",
};

function extractTimeAndTz(text: string, defaultTimezone: string): {
  time24: string | null;
  timezone: string;
  explicitTimezoneFound: boolean;
} {
  const timeMatch = text.match(
    /(?:departure|dep|time|at|boarding|starts?|from)?\s*[:\-]?\s*\b([01]?\d|2[0-3]):([0-5]\d)\s*(am|pm)?\s*(ist|utc|gmt|est|edt|pst|pdt|bst)?\b/i
  );
  if (!timeMatch) {
    const amPmOnly = text.match(/\b(1[0-2]|0?[1-9])\s*(am|pm)\s*(ist|utc|gmt|est|edt|pst|pdt|bst)?\b/i);
    if (!amPmOnly) {
      return { time24: null, timezone: defaultTimezone, explicitTimezoneFound: false };
    }
    let h = Number(amPmOnly[1]);
    const meridiem = amPmOnly[2].toLowerCase();
    if (meridiem === "pm" && h < 12) h += 12;
    if (meridiem === "am" && h === 12) h = 0;
    const tzKey = amPmOnly[3]?.toUpperCase();
    return {
      time24: `${String(h).padStart(2, "0")}:00`,
      timezone: (tzKey && TZ_ABBREV_MAP[tzKey]) || defaultTimezone,
      explicitTimezoneFound: Boolean(tzKey && TZ_ABBREV_MAP[tzKey]),
    };
  }

  let hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const meridiem = timeMatch[3]?.toLowerCase();
  if (meridiem === "pm" && hour < 12) hour += 12;
  if (meridiem === "am" && hour === 12) hour = 0;
  const tzKey = timeMatch[4]?.toUpperCase();
  return {
    time24: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
    timezone: (tzKey && TZ_ABBREV_MAP[tzKey]) || defaultTimezone,
    explicitTimezoneFound: Boolean(tzKey && TZ_ABBREV_MAP[tzKey]),
  };
}

export function classifyAndExtractCapture(
  rawText: string,
  fileName: string = "capture.txt",
  currency: string = "INR",
  userTimezone: string = "Asia/Kolkata"
): SmartCaptureResult {
  const sanitized = sanitizeUntrustedText(rawText, 12000);
  const lower = `${fileName} ${sanitized}`.toLowerCase();
  const uncertainFields: string[] = [];
  const proposedActions: CaptureProposedAction[] = [];
  const fieldConfidences: Record<string, number> = {};
  const fieldProvenance: Record<string, "extracted" | "inferred" | "missing"> = {};

  // Extract monetary amount (INR / USD / generic)
  const amountMatch = sanitized.match(
    /(?:₹|rs\.?|inr|usd|\$)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i
  );
  let amountMinor: number | null = null;
  if (amountMatch?.[1]) {
    try {
      amountMinor = parseToMinorUnits(amountMatch[1], currency);
      fieldConfidences.amount = 0.96;
    } catch {
      amountMinor = null;
    }
  }

  // Extract date (YYYY-MM-DD or DD/MM/YYYY) and wall-clock time in source/user timezone
  const isoDateMatch = sanitized.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  const slashDateMatch = sanitized.match(/\b(\d{1,2}[\/-]\d{1,2}[\/-]20\d{2})\b/);
  const extractedDate = normalizeDateToYmd(isoDateMatch?.[1] ?? slashDateMatch?.[1] ?? null);
  const { time24, timezone: sourceTz } = extractTimeAndTz(sanitized, userTimezone);
  if (extractedDate) {
    fieldConfidences.date = isoDateMatch ? 0.96 : 0.85;
  }
  if (time24) {
    fieldConfidences.time = 0.94;
  }

  let detectedType: CaptureDocType = "general_note";
  let confidence = 0.65;
  const extractedFields: Record<string, unknown> = {
    source_file: fileName,
    source_timezone: sourceTz,
  };

  if (/flight|pnr|boarding|indigo|air india|vistara|akasa|spicejet|irctc|train|ticket/.test(lower)) {
    detectedType = "travel_ticket";
    const pnrMatch = sanitized.match(/\b(?:pnr|booking\s*ref)[:\s#-]*([A-Z0-9]{5,10})\b/i);
    const routeMatch = sanitized.match(/\b([A-Z]{3})\s*(?:->|to|-)\s*([A-Z]{3})\b/);
    const carrierMatch = sanitized.match(
      /\b(IndiGo|Air\s+India(?:\s+Express)?|Vistara|Akasa\s+Air|SpiceJet|IRCTC)\b/i
    );
    const carrier = carrierMatch ? carrierMatch[1].replace(/\s+/g, " ") : null;

    extractedFields.carrier = carrier;
    extractedFields.pnr = pnrMatch?.[1] ?? null;
    extractedFields.route = routeMatch ? `${routeMatch[1]} -> ${routeMatch[2]}` : "Travel Journey";
    extractedFields.amount_minor = amountMinor;
    extractedFields.travel_date = extractedDate;
    extractedFields.departure_time = time24;
    fieldConfidences.route = routeMatch ? 0.94 : 0.55;
    fieldConfidences.pnr = pnrMatch ? 0.95 : 0.4;

    fieldProvenance.carrier = carrier ? "extracted" : "missing";
    fieldProvenance.route = routeMatch ? "extracted" : "missing";
    fieldProvenance.travel_date = extractedDate ? "extracted" : "missing";
    fieldProvenance.departure_time = time24 ? "extracted" : "missing";
    fieldProvenance.purchase_date = "missing";
    fieldProvenance.amount = amountMinor ? "extracted" : "missing";

    if (!carrier) uncertainFields.push("merchant_carrier");
    if (!extractedDate) uncertainFields.push("travel_date");
    if (!time24) uncertainFields.push("departure_time");
    uncertainFields.push("purchase_date");
    if (!amountMinor) uncertainFields.push("amount");

    confidence = routeMatch && extractedDate ? 0.9 : 0.72;

    const startIso = extractedDate
      ? zonedDateTimeToUtcIso(extractedDate, time24 ?? "09:00", sourceTz)
      : new Date(Date.now() + 3 * 86400_000).toISOString();
    const endIso = new Date(new Date(startIso).getTime() + 2 * 3600_000).toISOString();

    const eventTitle = carrier
      ? `${carrier} Flight ${extractedFields.route}`
      : `Travel: ${extractedFields.route}`;

    proposedActions.push({
      action_type: "create_calendar_event",
      title: eventTitle,
      summary: time24
        ? `Add itinerary${pnrMatch?.[1] ? ` (PNR ${pnrMatch[1]})` : ""} to TimeOS.`
        : `Departure time missing in source; defaulted preview to 09:00 ${sourceTz} — please confirm before approving.`,
      payload: {
        title: eventTitle,
        start_at: startIso,
        end_at: endIso,
        category: "travel",
        description: `Captured from ${fileName}${time24 ? "" : " [Missing departure time]"}`,
        departure_time_missing: !time24,
      },
    });

    if (amountMinor && amountMinor > 0) {
      proposedActions.push({
        action_type: "create_transaction",
        title: `Log ticket expense (${carrier || String(extractedFields.route)})`,
        summary: "Purchase date was not on ticket; confirm transaction date before committing to FinanceOS.",
        payload: {
          type: "expense",
          amount_minor: amountMinor,
          merchant: carrier || String(extractedFields.route),
          category_name: "Transport & Travel",
          payment_method: "card",
          // Never conflate flight departure date with unknown purchase date:
          occurred_at: "",
          purchase_date_missing: true,
          description: `Route ${extractedFields.route}${pnrMatch?.[1] ? ` (PNR ${pnrMatch[1]})` : ""}`,
        },
      });
    }

    proposedActions.push({
      action_type: "create_task",
      title: "Travel preparation & check-in checklist",
      summary: "Create web check-in and ID document packing task.",
      payload: {
        title: `Complete check-in & pack ID for ${carrier ? `${carrier} ` : ""}${extractedFields.route}`,
        priority: "high",
        due_at: startIso,
        tags: ["travel", "checklist"],
      },
    });
  } else if (/upi|gpay|phonepe|paytm|utr|vpa|paid to|debited|paid\s+(?:₹|rs|inr)/i.test(lower)) {
    detectedType = "upi_receipt";
    const merchantMatch =
      sanitized.match(/(?:paid\s+to|sent\s+to|merchant|payee|to)\s*[:\-]?\s*([A-Za-z0-9 &._'-]{2,80})/i);
    const rawMerchant = merchantMatch?.[1] ?? "";
    const merchant = rawMerchant ? cleanMerchantCandidate(rawMerchant) : "UPI Merchant";
    const hasCleanMerchant = Boolean(rawMerchant && merchant && merchant !== "UPI Merchant");

    extractedFields.merchant = merchant;
    extractedFields.amount_minor = amountMinor;
    extractedFields.date = extractedDate;
    fieldConfidences.merchant = hasCleanMerchant ? 0.9 : 0.45;
    if (!hasCleanMerchant) uncertainFields.push("merchant");
    if (!amountMinor) uncertainFields.push("amount");

    confidence =
      Math.round(
        (((fieldConfidences.amount ?? 0.4) +
          (fieldConfidences.merchant ?? 0.45) +
          (fieldConfidences.date ?? 0.6)) /
          3) *
          100
      ) / 100;

    if (amountMinor && amountMinor > 0) {
      proposedActions.push({
        action_type: "create_transaction",
        title: `Log UPI payment to ${merchant}`,
        summary: `Record ${(amountMinor / 100).toFixed(2)} ${currency} expense in FinanceOS.`,
        payload: {
          type: "expense",
          amount_minor: amountMinor,
          merchant,
          payment_method: "upi",
          occurred_at: extractedDate
            ? zonedDateTimeToUtcIso(extractedDate, time24 ?? "12:00", sourceTz)
            : new Date().toISOString(),
        },
      });
    }
  } else if (/exam|isa|esa|syllabus|assignment|submission|university|semester|timetable/.test(lower)) {
    detectedType = "university_notice";
    confidence = extractedDate ? 0.88 : 0.72;
    const dueIso = extractedDate
      ? zonedDateTimeToUtcIso(extractedDate, time24 ?? "09:00", sourceTz)
      : new Date(Date.now() + 5 * 86400_000).toISOString();
    extractedFields.deadline = extractedDate;
    fieldConfidences.deadline = extractedDate ? 0.92 : 0.4;
    if (!extractedDate) uncertainFields.push("deadline");

    proposedActions.push({
      action_type: "create_task",
      title: `Academic task from ${fileName}`,
      summary: "Create study/submission task in TimeOS linked to AcademicOS.",
      payload: {
        title: sanitized.split("\n")[0].slice(0, 120) || "Academic Deadline",
        priority: "high",
        due_at: dueIso,
        tags: ["academic", "smart-capture"],
      },
    });
    proposedActions.push({
      action_type: "create_calendar_event",
      title: "Academic milestone / exam date",
      summary: "Schedule academic deadline on calendar.",
      payload: {
        title: sanitized.split("\n")[0].slice(0, 120) || "Academic Milestone",
        start_at: dueIso,
        end_at: new Date(new Date(dueIso).getTime() + 3600_000).toISOString(),
        category: "exam",
      },
    });
  } else if (/job description|responsibilities|qualifications|intern|software engineer|apply by/.test(lower)) {
    detectedType = "job_description";
    confidence = 0.86;
    const lines = sanitized.split("\n").map((l) => l.trim()).filter(Boolean);
    extractedFields.title_hint = lines[0]?.slice(0, 100) ?? "Software Role";
    fieldConfidences.title_hint = 0.85;
    proposedActions.push({
      action_type: "create_job_application",
      title: `Track role: ${extractedFields.title_hint}`,
      summary: "Add to CareerOS application pipeline and run skill-gap analysis.",
      payload: {
        company: "Target Company",
        role: String(extractedFields.title_hint),
        stage: "wishlist",
        job_description: sanitized.slice(0, 4000),
      },
    });
  } else if (/subscription|renewal|monthly plan|annual plan|billing cycle/.test(lower)) {
    detectedType = "subscription_invoice";
    confidence = amountMinor ? 0.86 : 0.65;
    if (amountMinor && amountMinor > 0) {
      proposedActions.push({
        action_type: "create_subscription",
        title: `Track recurring subscription (${fileName})`,
        summary: "Register subscription renewal reminder in FinanceOS.",
        payload: {
          name: fileName.replace(/\.[^.]+$/, ""),
          amount_minor: amountMinor,
          billing_cycle: "monthly",
          next_renewal_date: new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10),
        },
      });
    }
  } else if (/receipt|invoice|gst|total|subtotal|bill/.test(lower)) {
    detectedType = "receipt";
    confidence = amountMinor ? 0.84 : 0.6;
    const firstLineMerchant = cleanMerchantCandidate(sanitized.split("\n")[0] || fileName.replace(/\.[^.]+$/, ""));
    if (amountMinor && amountMinor > 0) {
      proposedActions.push({
        action_type: "create_transaction",
        title: `Log receipt expense (${firstLineMerchant})`,
        summary: "Record receipt amount in FinanceOS.",
        payload: {
          type: "expense",
          amount_minor: amountMinor,
          merchant: firstLineMerchant || "Receipt Merchant",
          payment_method: "card",
          occurred_at: extractedDate
            ? zonedDateTimeToUtcIso(extractedDate, time24 ?? "12:00", sourceTz)
            : new Date().toISOString(),
        },
      });
    } else {
      uncertainFields.push("amount");
    }
  } else if (/certificate|certified|completion|credential|coursera|udemy|aws/.test(lower)) {
    detectedType = "certificate";
    confidence = 0.88;
  }

  return {
    detectedType,
    confidence,
    fieldConfidences,
    fieldProvenance,
    sanitizedText: sanitized,
    extractedFields,
    uncertainFields,
    proposedActions,
  };
}
