import {
  extractCourseCodeCandidate,
  normalizeCourseCode,
} from "@/lib/academic-import/classify";
import type { ParsedAttendanceItem } from "@/lib/academic-import/types";

export function parseMyAttendanceDocument(
  rawText: string,
  effectiveDate: string = new Date().toISOString().slice(0, 10)
): {
  records: ParsedAttendanceItem[];
  warnings: string[];
} {
  const warnings: string[] = [];
  const lines = rawText
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const byCode = new Map<string, ParsedAttendanceItem>();

  for (const line of lines) {
    if (
      /^course\s+code\b/i.test(line) ||
      /^my\s+attendance\b/i.test(line) ||
      /^select\s+semester\b/i.test(line)
    ) {
      continue;
    }

    const code = extractCourseCodeCandidate(line);
    if (!code) continue;

    const fractionMatch = line.match(/(-?\d+)\s*\/\s*(-?\d+)/);
    if (!fractionMatch) continue;

    const attended = Number(fractionMatch[1]);
    const conducted = Number(fractionMatch[2]);

    // Extract optional trailing portal reported percentage after the fraction
    const afterFraction = line.slice((fractionMatch.index ?? 0) + fractionMatch[0].length).trim();
    const pctMatch = afterFraction.match(/(\d+(?:\.\d+)?)\s*%?/);
    const portalReportedPct = pctMatch ? Number(pctMatch[1]) : null;

    const codeEndIdx = line.toUpperCase().indexOf(code) + code.length;
    const nameSlice = line.slice(codeEndIdx, fractionMatch.index).replace(/^[-|,\t:\s]+|[-|,\t:\s]+$/g, "");
    const courseName = nameSlice || code;

    const rowWarnings: string[] = [];
    let isValid = true;

    if (attended < 0 || conducted < 0) {
      isValid = false;
      rowWarnings.push("Attendance counts cannot be negative.");
    } else if (attended > conducted) {
      isValid = false;
      rowWarnings.push(`Attended classes (${attended}) cannot exceed conducted classes (${conducted}).`);
    }

    const calculatedPct =
      isValid && conducted > 0
        ? Math.round((attended / conducted) * 10000) / 100
        : null;
    const displayCalculatedPct =
      !isValid
        ? "Invalid"
        : conducted === 0
          ? "N/A"
          : `${calculatedPct!.toFixed(2)}%`;

    let percentageDiscrepancyPct: number | null = null;
    if (calculatedPct !== null && portalReportedPct !== null) {
      percentageDiscrepancyPct =
        Math.round(Math.abs(calculatedPct - portalReportedPct) * 100) / 100;
      if (percentageDiscrepancyPct > 0.6) {
        rowWarnings.push(
          `Portal shows ${portalReportedPct}% while exact ratio ${attended}/${conducted} is ${calculatedPct.toFixed(2)}% (LifeOS uses exact calculation).`
        );
      }
    }

    byCode.set(normalizeCourseCode(code), {
      courseCode: code,
      courseName,
      attended,
      conducted,
      calculatedPct,
      displayCalculatedPct,
      portalReportedPct,
      percentageDiscrepancyPct,
      effectiveDate,
      isValid,
      confidence: isValid ? 0.95 : 0.4,
      warnings: rowWarnings,
    });
  }

  const records = Array.from(byCode.values());
  if (records.length === 0) {
    warnings.push("No attendance ratios (attended/conducted) found in this image or file.");
  }

  return { records, warnings };
}
