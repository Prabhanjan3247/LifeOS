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

export function getCurrentMonthKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function formatRelativeDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}
