import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const ZERO_DECIMAL_CURRENCIES = new Set(["JPY", "KRW", "VND"]);

/**
 * Formats integer minor units (e.g. paise for INR, cents for USD) using locale-aware
 * formatting without floating-point arithmetic errors for whole totals.
 */
export function formatCurrencyMinor(
  amountMinor: number,
  currency: string = "INR",
  locale: string = "en-IN",
  options?: { compact?: boolean; showSign?: boolean }
): string {
  const code = currency.toUpperCase();
  const divisor = ZERO_DECIMAL_CURRENCIES.has(code) ? 1 : 100;
  const resolvedLocale = code === "INR" && !locale ? "en-IN" : locale || "en-US";
  const value = amountMinor / divisor;

  const formatted = new Intl.NumberFormat(resolvedLocale, {
    style: "currency",
    currency: code,
    notation: options?.compact ? "compact" : "standard",
    minimumFractionDigits: divisor === 1 ? 0 : amountMinor % divisor === 0 ? 0 : 2,
    maximumFractionDigits: divisor === 1 ? 0 : 2,
  }).format(Math.abs(value));

  if (amountMinor < 0) {
    return `-${formatted}`;
  }
  if (options?.showSign && amountMinor > 0) {
    return `+${formatted}`;
  }
  return formatted;
}

/**
 * Parses a decimal string or number input into integer minor units safely
 * using string splitting rather than binary float multiplication.
 */
export function parseToMinorUnits(input: string | number, currency: string = "INR"): number {
  const code = currency.toUpperCase();
  const decimals = ZERO_DECIMAL_CURRENCIES.has(code) ? 0 : 2;
  const raw = String(input).trim().replace(/[,\s₹$€£]/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(raw)) {
    throw new Error(`Invalid monetary amount: ${input}`);
  }
  const negative = raw.startsWith("-");
  const unsigned = negative ? raw.slice(1) : raw;
  const [wholePart, fracPart = ""] = unsigned.split(".");
  if (decimals === 0) {
    const minor = Number.parseInt(wholePart, 10);
    return negative ? -minor : minor;
  }
  const paddedFrac = (fracPart + "00").slice(0, 2);
  const minor = Number.parseInt(wholePart, 10) * 100 + Number.parseInt(paddedFrac, 10);
  return negative ? -minor : minor;
}

export function formatIndianNumber(value: number): string {
  return new Intl.NumberFormat("en-IN").format(value);
}

export function getCurrentMonthKey(date: Date = new Date(), timezone?: string): string {
  if (timezone) {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone,
        year: "numeric",
        month: "2-digit",
      }).formatToParts(date);
      const y = parts.find((p) => p.type === "year")?.value;
      const m = parts.find((p) => p.type === "month")?.value;
      if (y && m) return `${y}-${m}`;
    } catch {
      // fall through
    }
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function formatRelativeDate(
  isoDate: string,
  timezone: string = "Asia/Kolkata",
  locale: string = "en-IN"
): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: timezone,
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function formatDateTimeInTz(
  isoDate: string,
  timezone: string = "Asia/Kolkata",
  locale: string = "en-IN"
): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: timezone,
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

export function formatTimeInTz(
  isoDate: string,
  timezone: string = "Asia/Kolkata",
  locale: string = "en-IN"
): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return date.toLocaleTimeString();
  }
}

export function toDateTimeLocalInput(isoDate: string, timezone: string = "Asia/Kolkata"): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(date);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
    const h = get("hour") === "24" ? "00" : get("hour");
    return `${get("year")}-${get("month")}-${get("day")}T${h}:${get("minute")}`;
  } catch {
    return isoDate.slice(0, 16);
  }
}

export function formatDateKeyInTz(isoDate: string | Date, timezone: string = "Asia/Kolkata"): string {
  const date = typeof isoDate === "string" ? new Date(isoDate) : isoDate;
  if (Number.isNaN(date.getTime())) {
    return typeof isoDate === "string" ? isoDate.slice(0, 10) : new Date().toISOString().slice(0, 10);
  }
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "01";
    return `${get("year")}-${get("month")}-${get("day")}`;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function getTzWallClockUtcMs(utcMs: number, timezone: string): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(new Date(utcMs));
  const getNum = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? "0");
  const hour = getNum("hour") % 24;
  return Date.UTC(getNum("year"), getNum("month") - 1, getNum("day"), hour, getNum("minute"), getNum("second"), 0);
}

/**
 * Converts a local wall-clock date ("YYYY-MM-DD") and optional time ("HH:MM") in an IANA
 * timezone (or explicit offset like "+05:30") into an exact UTC ISO timestamp.
 */
export function zonedDateTimeToUtcIso(
  dateYmd: string,
  timeHm: string = "12:00",
  timezone: string = "Asia/Kolkata"
): string {
  const [y, m, d] = dateYmd.split("-").map(Number);
  const [hh, mm] = (timeHm || "12:00").split(":").map(Number);
  if (!y || !m || !d) return new Date().toISOString();

  const targetWallUtcMs = Date.UTC(y, m - 1, d, Number.isFinite(hh) ? hh : 12, Number.isFinite(mm) ? mm : 0, 0, 0);
  try {
    const offset1 = getTzWallClockUtcMs(targetWallUtcMs, timezone) - targetWallUtcMs;
    const candidate1 = targetWallUtcMs - offset1;
    const offset2 = getTzWallClockUtcMs(candidate1, timezone) - candidate1;
    return new Date(targetWallUtcMs - offset2).toISOString();
  } catch {
    return new Date(targetWallUtcMs).toISOString();
  }
}

/**
 * Parses a user-entered date or datetime string into an exact UTC ISO string.
 * - Explicit timezone offsets (Z or +/-HH:MM) are preserved faithfully.
 * - Naive "YYYY-MM-DD" defaults to 12:00 PM in `timezone` so UTC day boundaries never shift dates.
 * - Naive "YYYY-MM-DDTHH:MM" converts wall-clock time in `timezone` to UTC.
 */
export function parseUserDateTimeToUtcIso(
  rawInput?: string | null,
  timezone: string = "Asia/Kolkata"
): string {
  if (!rawInput || !rawInput.trim()) return new Date().toISOString();
  const trimmed = rawInput.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return zonedDateTimeToUtcIso(trimmed, "12:00", timezone);
  }
  const naiveLocalMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2})?$/);
  if (naiveLocalMatch) {
    return zonedDateTimeToUtcIso(naiveLocalMatch[1], naiveLocalMatch[2], timezone);
  }
  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

const AUDIT_ACTION_LABELS: Record<string, string> = {
  "finance.transaction_created": "Recorded a transaction",
  "finance.transaction_updated": "Updated a transaction",
  "finance.transaction_deleted": "Removed a transaction",
  "finance.account_created": "Added a financial account",
  "finance.account_updated": "Updated a financial account",
  "finance.csv_imported": "Imported bank CSV transactions",
  "time.task_created": "Created a task",
  "time.task_updated": "Updated a task",
  "time.project_created": "Created a project",
  "academics.course_updated": "Updated course details",
  "academics.semester_updated": "Updated semester record",
  "academics.assessment_updated": "Updated assessment details",
  "vault.document_uploaded": "Uploaded a document to Vault",
  "smart_capture.analyzed": "Analyzed an uploaded capture",
  "smart_capture.approved_flight_bundle": "Approved travel capture bundle",
  "smart_capture.discarded": "Discarded a staged capture",
  "approval.rejected": "Declined a suggested action",
  "approval.executed.create_transaction": "Approved & logged a transaction",
  "approval.executed.create_task": "Approved & created a task",
  "approval.executed.create_calendar_event": "Approved & scheduled an event",
  "approval.executed.create_subscription": "Approved & tracked a subscription",
  "approval.executed.create_job_application": "Approved & added a job application",
  "approval.executed.save_document": "Approved & saved a document",
  "lifeai.query_executed": "Asked LifeAI a question",
  "profile.updated": "Updated profile preferences",
  "profile.data_exported": "Exported personal workspace archive",
  "cross_module.link_created": "Linked two LifeOS records",
};

export function humanizeAuditAction(action: string): string {
  if (AUDIT_ACTION_LABELS[action]) return AUDIT_ACTION_LABELS[action];
  return action
    .replace(/\./g, " — ")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
