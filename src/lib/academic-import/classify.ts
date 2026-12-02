import type { DocumentClassification } from "@/lib/academic-import/types";

export function normalizeCourseCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .trim();
}

export function extractCourseCodeCandidate(raw: string): string | null {
  const match = raw.toUpperCase().match(/\b([A-Z]{2,4}\d{2}[A-Z]{1,4}\d{2,4}[A-Z0-9]{0,4})\b/);
  if (match) return match[1];
  const generic = raw.toUpperCase().match(/\b([A-Z]{2,6}\d{3,5}[A-Z0-9]{0,3})\b/);
  return generic ? generic[1] : null;
}

export function normalizeSemesterInfo(text: string): {
  semesterNumber: number | null;
  semesterLabel: string;
} {
  const m =
    text.match(/(?:Select\s+Semester|Semester|Class\s+Name|Sem)[-\s:]*(\d{1,2})\b/i) ??
    text.match(/\bSem[-\s]?(\d{1,2})\b/i);
  if (m) {
    const num = Number(m[1]);
    if (Number.isInteger(num) && num >= 1 && num <= 12) {
      return { semesterNumber: num, semesterLabel: `Semester ${num}` };
    }
  }
  return { semesterNumber: null, semesterLabel: "" };
}

/**
 * Strips portal chrome, navigation sidebar noise, and personal greeting lines before parsing
 * so student profile photos/names from university headers are not processed unnecessarily.
 */
export function stripPortalHeaderNoise(rawText: string): {
  sanitizedText: string;
  strippedHeaderLines: number;
} {
  const lines = rawText.replace(/\r/g, "").split("\n");
  const navKeywords = [
    "online payments",
    "student grievance redressal",
    "neft/rtgs details",
    "bank consent",
    "seating info",
    "my quizzes",
    "entrance exam",
    "user vehicle",
    "backlog registration",
    "my projects/publications",
    "disclaimer: incase of any discrepancies",
  ];
  let stripped = 0;
  const kept: string[] = [];

  for (const line of lines) {
    const clean = line.trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (navKeywords.some((kw) => lower.includes(kw))) {
      stripped += 1;
      continue;
    }
    kept.push(clean);
  }

  return {
    sanitizedText: kept.join("\n"),
    strippedHeaderLines: stripped,
  };
}

export function classifyAcademicDocument(
  rawText: string,
  fileName: string = ""
): DocumentClassification {
  const { sanitizedText, strippedHeaderLines } = stripPortalHeaderNoise(rawText);
  const combined = `${fileName}\n${sanitizedText}`.toLowerCase();
  const { semesterNumber, semesterLabel } = normalizeSemesterInfo(sanitizedText);

  const sectionMatch = sanitizedText.match(/Section\s*:\s*([^\n\r|]+)/i);
  const batchMatch = sanitizedText.match(/Batch\s*:\s*([^\n\r|]+)/i);
  const deptMatch = sanitizedText.match(/Department\s*:\s*([^\n\r|]+)/i);
  const roomMatch = sanitizedText.match(/Room\s*:\s*([^\n\r|]+)/i);

  const isProvisional =
    combined.includes("provisional results") || /\bprovisional\b/.test(combined);
  const isExplicitFinal = combined.includes("final results");
  const resultSourceExplicit = isProvisional || isExplicitFinal;
  const resultSource: "final" | "provisional" = isProvisional ? "provisional" : "final";

  let docType: DocumentClassification["docType"] = "unknown";
  let confidence = 0.55;

  const hasTimeSlots =
    /\d{1,2}:\d{2}\s*(?:AM|PM)\s*[-–—]\s*\d{1,2}:\d{2}\s*(?:AM|PM)/i.test(sanitizedText) ||
    /begin:vcalendar/i.test(sanitizedText);
  const hasWeekdays = /\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)\b/i.test(sanitizedText);

  if (
    hasTimeSlots ||
    (hasWeekdays && (combined.includes("time table") || combined.includes("timetable") || combined.includes("no schedule")))
  ) {
    docType = "timetable";
    confidence = hasTimeSlots && hasWeekdays ? 0.96 : 0.84;
  } else if (
    combined.includes("my attendance") ||
    combined.includes("total classes") ||
    (/\b\d+\s*\/\s*\d+\b/.test(sanitizedText) && combined.includes("percentage"))
  ) {
    docType = "my_attendance";
    confidence = 0.95;
  } else if (
    combined.includes("isa 1") ||
    combined.includes("isa1") ||
    combined.includes("final isa") ||
    combined.includes("final results") ||
    combined.includes("provisional results") ||
    (combined.includes("esa") && /\bna\b|\btal\b|\/\s*40(?:\.0)?/i.test(sanitizedText))
  ) {
    docType = "results";
    confidence = 0.95;
  } else if (
    combined.includes("my courses") ||
    (combined.includes("course type") && combined.includes("status")) ||
    /\b(?:enrolled|completed|registered)\b/i.test(sanitizedText)
  ) {
    docType = "my_courses";
    confidence = 0.93;
  } else if (
    combined.includes("exam timetable") ||
    combined.includes("examination") ||
    combined.includes("seating") ||
    combined.includes("hall ticket")
  ) {
    docType = "exam_timetable";
    confidence = 0.88;
  }

  return {
    docType,
    confidence,
    semesterNumber,
    semesterLabel,
    section: sectionMatch ? sectionMatch[1].trim() : "",
    batch: batchMatch ? batchMatch[1].trim() : "",
    department: deptMatch ? deptMatch[1].trim() : "",
    room: roomMatch ? roomMatch[1].trim() : "",
    resultSource,
    resultSourceExplicit,
    sanitizedText,
    strippedHeaderLines,
  };
}
