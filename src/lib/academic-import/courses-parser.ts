import {
  extractCourseCodeCandidate,
  normalizeCourseCode,
} from "@/lib/academic-import/classify";
import type { ParsedCourseItem } from "@/lib/academic-import/types";

const COURSE_TYPE_PATTERN = /\b(CC|EC|MC|FC|PC|PE|OE|LAB|PR|HS|BS|ES)\b/i;
const STATUS_PATTERN = /\b(Enrolled|Completed|Dropped|Registered|Waitlisted|In Progress)\b/i;

export function parseMyCoursesDocument(rawText: string): {
  courses: ParsedCourseItem[];
  warnings: string[];
} {
  const warnings: string[] = [];
  const lines = rawText
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const byCode = new Map<string, ParsedCourseItem>();

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (
      /^course\s+code\b/i.test(line) ||
      /^my\s+courses\b/i.test(line) ||
      /^select\s+semester\b/i.test(line)
    ) {
      continue;
    }

    // Handle pipe-delimited, CSV, or TSV row containing course code
    const rawCells = line.includes("|")
      ? line.split("|").map((c) => c.trim())
      : line.includes(",")
        ? line.split(",").map((c) => c.trim())
        : line.includes("\t")
          ? line.split("\t").map((c) => c.trim())
          : null;

    const candidateCode = extractCourseCodeCandidate(rawCells?.[0] || line);
    if (!candidateCode) continue;

    const normalizedCode = normalizeCourseCode(candidateCode);

    let title = "";
    let courseType = "";
    let enrollmentStatus = "Enrolled";
    let credits: number | null = null;

    if (rawCells && rawCells.length >= 2) {
      title = rawCells[1] || "";
      if (rawCells[2]) courseType = rawCells[2].toUpperCase();
      if (rawCells[3]) enrollmentStatus = rawCells[3];
      if (rawCells[4]) {
        const creditNum = Number(rawCells[4]);
        if (Number.isFinite(creditNum) && creditNum > 0 && creditNum <= 20) {
          credits = creditNum;
        }
      }
    } else {
      // Unstructured/OCR single-line or two-line row:
      // e.g. "UE24EC341A Digital Communication CC Enrolled"
      let working = line.slice(line.toUpperCase().indexOf(candidateCode) + candidateCode.length).trim();

      // Check explicit credits only when explicitly labelled (e.g. "4 Credits" or "Cr: 4")
      const explicitCreditMatch = working.match(/\b(\d(?:\.\d)?)\s*(?:credits?|cr)\b/i);
      if (explicitCreditMatch) {
        const cNum = Number(explicitCreditMatch[1]);
        if (Number.isFinite(cNum) && cNum > 0 && cNum <= 20) credits = cNum;
        working = working.replace(explicitCreditMatch[0], " ");
      }

      const statusMatch = working.match(STATUS_PATTERN);
      if (statusMatch) {
        enrollmentStatus = statusMatch[1];
        working = working.replace(statusMatch[0], " ");
      }

      const typeMatch = working.match(COURSE_TYPE_PATTERN);
      if (typeMatch) {
        courseType = typeMatch[1].toUpperCase();
        working = working.replace(typeMatch[0], " ");
      }

      // If title wasn't on same line, inspect next line if it doesn't contain a course code
      title = working.replace(/^[-:|]+/, "").replace(/\s+/g, " ").trim();
      if (!title && i + 1 < lines.length && !extractCourseCodeCandidate(lines[i + 1])) {
        title = lines[i + 1].trim();
        i += 1;
      }
    }

    if (!title) {
      title = normalizedCode;
    }

    const rowWarnings: string[] = [];
    if (credits === null) {
      rowWarnings.push("Credits unavailable in screenshot — confirm credits before saving.");
    }

    const isLikelyLab =
      /\blab(?:oratory)?\b/i.test(title) || courseType === "LAB" || credits === 5;

    byCode.set(normalizedCode, {
      courseCode: candidateCode,
      courseTitle: title,
      courseType: courseType || "CC",
      enrollmentStatus,
      credits,
      creditsMissing: credits === null,
      hasLab: isLikelyLab,
      gradingScheme: credits === 5 && isLikelyLab ? "five_credit_lab" : "standard",
      confidence: title !== normalizedCode ? 0.94 : 0.72,
      provenance: {
        code: "extracted",
        title: title !== normalizedCode ? "extracted" : "missing",
        credits: credits !== null ? "extracted" : "missing",
      },
      warnings: rowWarnings,
    });
  }

  const courses = Array.from(byCode.values());
  if (courses.length === 0) {
    warnings.push("No courses detected. Check image clarity or enter courses manually.");
  }

  return { courses, warnings };
}
