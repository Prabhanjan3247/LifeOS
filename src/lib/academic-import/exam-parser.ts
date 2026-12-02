import { extractCourseCodeCandidate } from "@/lib/academic-import/classify";
import { to24HourTime } from "@/lib/academic-import/timetable-parser";
import type { ParsedExamItem } from "@/lib/academic-import/types";

const MONTH_MAP: Record<string, string> = {
  jan: "01",
  feb: "02",
  mar: "03",
  apr: "04",
  may: "05",
  jun: "06",
  jul: "07",
  aug: "08",
  sep: "09",
  oct: "10",
  nov: "11",
  dec: "12",
};

export function parseExamDateString(raw: string): {
  isoDate: string | null;
  ambiguous: boolean;
  candidates: string[];
} {
  const clean = raw.trim();

  // Unambiguous YYYY-MM-DD
  const isoMatch = clean.match(/\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return {
        isoDate: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
        ambiguous: false,
        candidates: [],
      };
    }
  }

  // Named month e.g. "18 Dec 2026" or "Dec 18, 2026"
  const namedA = clean.match(/\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[\s,]+(\d{4})\b/i);
  if (namedA) {
    const m = MONTH_MAP[namedA[2].slice(0, 3).toLowerCase()];
    return {
      isoDate: `${namedA[3]}-${m}-${String(Number(namedA[1])).padStart(2, "0")}`,
      ambiguous: false,
      candidates: [],
    };
  }
  const namedB = clean.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2})[\s,]+(\d{4})\b/i);
  if (namedB) {
    const m = MONTH_MAP[namedB[1].slice(0, 3).toLowerCase()];
    return {
      isoDate: `${namedB[3]}-${m}-${String(Number(namedB[2])).padStart(2, "0")}`,
      ambiguous: false,
      candidates: [],
    };
  }

  // Slash/dash numeric date: DD/MM/YYYY or MM/DD/YYYY
  const slashMatch = clean.match(/\b(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})\b/);
  if (slashMatch) {
    const a = Number(slashMatch[1]);
    const b = Number(slashMatch[2]);
    const yRaw = Number(slashMatch[3]);
    const y = yRaw < 100 ? 2000 + yRaw : yRaw;

    if (a > 12 && b <= 12) {
      return {
        isoDate: `${y}-${String(b).padStart(2, "0")}-${String(a).padStart(2, "0")}`,
        ambiguous: false,
        candidates: [],
      };
    }
    if (b > 12 && a <= 12) {
      return {
        isoDate: `${y}-${String(a).padStart(2, "0")}-${String(b).padStart(2, "0")}`,
        ambiguous: false,
        candidates: [],
      };
    }
    if (a <= 12 && b <= 12 && a !== b) {
      // Both DD/MM and MM/DD are valid dates -> flag ambiguity cleanly instead of guessing!
      const ddmmyyyy = `${y}-${String(b).padStart(2, "0")}-${String(a).padStart(2, "0")}`;
      const mmddyyyy = `${y}-${String(a).padStart(2, "0")}-${String(b).padStart(2, "0")}`;
      return {
        isoDate: null,
        ambiguous: true,
        candidates: [ddmmyyyy, mmddyyyy],
      };
    }
    if (a <= 12 && a === b) {
      return {
        isoDate: `${y}-${String(a).padStart(2, "0")}-${String(b).padStart(2, "0")}`,
        ambiguous: false,
        candidates: [],
      };
    }
  }

  return { isoDate: null, ambiguous: false, candidates: [] };
}

export function parseExamTimetableDocument(rawText: string): {
  exams: ParsedExamItem[];
  warnings: string[];
} {
  const warnings: string[] = [];
  const lines = rawText
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const exams: ParsedExamItem[] = [];

  for (const line of lines) {
    const code = extractCourseCodeCandidate(line);
    if (!code) continue;

    const dateRes = parseExamDateString(line);
    const timeMatch = line.match(
      /(\d{1,2}:\d{2}\s*(?:AM|PM)?)\s*[-–—to]+\s*(\d{1,2}:\d{2}\s*(?:AM|PM)?)/i
    );
    const venueMatch = line.match(/\b(?:Room|Hall|Venue|Block)\s*[:\-]\s*([A-Za-z0-9\- ]{2,25})/i);
    const seatMatch = line.match(/\b(?:Seat(?:\s*No\.?)?|Bench|Desk)\s*[:\-#]?\s*([A-Z0-9\-]{1,12})/i);
    const venueLabel = [
      venueMatch ? venueMatch[1].trim() : "",
      seatMatch ? `Seat ${seatMatch[1].trim()}` : "",
    ]
      .filter(Boolean)
      .join(" • ");
    const typeMatch = line.match(/\b(ESA|ISA\s*1|ISA\s*2|Mid\s*Term|End\s*Sem|Lab\s*Exam|Makeup|Seating)\b/i);

    const examType = typeMatch ? typeMatch[1].toUpperCase() : "ESA";
    const startTime = timeMatch ? to24HourTime(timeMatch[1]) : "09:30";
    const endTime = timeMatch ? to24HourTime(timeMatch[2]) : "12:30";

    const namePart = line
      .slice(line.toUpperCase().indexOf(code) + code.length)
      .split(/\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/i)[0]
      .replace(/^[-|,\t:\s]+|[-|,\t:\s]+$/g, "");

    const rowWarnings: string[] = [];
    if (dateRes.ambiguous) {
      rowWarnings.push(
        `Ambiguous exam date "${line.match(/\b\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\b/)?.[0] || ""}" — confirm DD/MM vs MM/DD.`
      );
    } else if (!dateRes.isoDate) {
      rowWarnings.push("Exam date could not be parsed cleanly — select date manually.");
    }

    exams.push({
      examTitle: `${code} ${examType}`,
      courseCode: code,
      courseName: namePart || code,
      examDate: dateRes.isoDate,
      rawDateText:
        line.match(/\b(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})\b/)?.[0] ||
        "",
      ambiguousDate: dateRes.ambiguous,
      dateFormatCandidates: dateRes.candidates,
      startTime,
      endTime,
      venue: venueLabel,
      examType,
      diffStatus: dateRes.ambiguous ? "needs_date_clarification" : "new",
      confidence: dateRes.isoDate ? 0.9 : 0.65,
      warnings: rowWarnings,
    });
  }

  if (exams.length === 0) {
    warnings.push("No exam schedule rows detected.");
  }

  return { exams, warnings };
}
