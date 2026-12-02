import {
  extractCourseCodeCandidate,
  normalizeCourseCode,
} from "@/lib/academic-import/classify";
import type { ParsedResultItem } from "@/lib/academic-import/types";

const LABEL_MAP: Array<{
  regex: RegExp;
  label: string;
  kind: ParsedResultItem["kind"];
  defaultMax: number | null;
}> = [
  { regex: /\bFINAL\s+ISA\b/i, label: "Final ISA", kind: "final_isa", defaultMax: 50 },
  { regex: /\bISA\s*[-]?\s*1\b/i, label: "ISA 1", kind: "isa", defaultMax: 40 },
  { regex: /\bISA\s*[-]?\s*2\b/i, label: "ISA 2", kind: "isa", defaultMax: 40 },
  { regex: /\bESA\b/i, label: "ESA", kind: "esa", defaultMax: 100 },
  { regex: /\bLAB(?:ORATORY)?(?:\s+EXAM(?:INATION)?)?\b/i, label: "Laboratory Examination", kind: "lab", defaultMax: 20 },
  { regex: /\bASSIGNMENTS?\b/i, label: "Assignments", kind: "assignment", defaultMax: 10 },
  { regex: /\bGRADE\b/i, label: "Grade", kind: "grade", defaultMax: null },
  { regex: /\bSGPA\b/i, label: "SGPA", kind: "sgpa", defaultMax: 10 },
  { regex: /\bCGPA\b/i, label: "CGPA", kind: "cgpa", defaultMax: 10 },
];

export function parseResultsDocument(
  rawText: string,
  resultSource: "final" | "provisional" = "final"
): {
  results: ParsedResultItem[];
  warnings: string[];
} {
  const warnings: string[] = [];
  const lines = rawText
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const items: ParsedResultItem[] = [];
  let currentCourseCode = "";
  let currentCourseName = "";

  const pushCardValues = (
    courseCode: string,
    courseName: string,
    chunk: string
  ) => {
    // Match sequential assessment tokens in card text, e.g.:
    // "ISA 1 22 /40.0 FINAL ISA 0 ESA NA"
    const tokenPattern =
      /\b(ISA\s*[-]?\s*1|ISA\s*[-]?\s*2|FINAL\s+ISA|ASSIGNMENTS?|LAB(?:ORATORY)?(?:\s+EXAM(?:INATION)?)?|ESA|GRADE|SGPA|CGPA)\b/gi;
    const positions: Array<{
      matched: string;
      start: number;
      end: number;
      meta: (typeof LABEL_MAP)[number];
    }> = [];

    let m: RegExpExecArray | null;
    while ((m = tokenPattern.exec(chunk)) !== null) {
      const tokenStr = m[1];
      const meta = LABEL_MAP.find((l) => l.regex.test(tokenStr));
      if (meta) {
        positions.push({
          matched: tokenStr,
          start: m.index,
          end: m.index + m[0].length,
          meta,
        });
      }
    }

    for (let i = 0; i < positions.length; i += 1) {
      const cur = positions[i];
      const nextStart = i + 1 < positions.length ? positions[i + 1].start : chunk.length;
      const valSlice = chunk.slice(cur.end, nextStart).replace(/^[:\-\s]+/, "").trim();

      if (!valSlice) continue;

      if (cur.meta.kind === "grade") {
        const gradeMatch = valSlice.match(/^([SABCDEF]\+?)\b/i);
        if (gradeMatch && !/^(?:NA|TAL)$/i.test(gradeMatch[1])) {
          items.push({
            courseCode,
            courseName,
            assessmentLabel: "Grade",
            kind: "grade",
            obtainedMarks: null,
            maxMarks: null,
            letterGrade: gradeMatch[1].toUpperCase(),
            status: resultSource === "provisional" ? "provisional" : "published",
            resultSource,
            rawValue: valSlice,
            isLikelyPlaceholder: false,
            confidence: 0.9,
            warnings: [],
          });
        }
        continue;
      }

      // Check NA / TAL / TBA / "--" unavailable markers BEFORE numeric parsing
      if (/^(?:NA|N\/A|TAL|TBA|AB|ABSENT|--|-)$/i.test(valSlice.split(/\s+/)[0] || "")) {
        items.push({
          courseCode,
          courseName,
          assessmentLabel: cur.meta.label,
          kind: cur.meta.kind,
          obtainedMarks: null,
          maxMarks: cur.meta.defaultMax,
          status: "unavailable",
          resultSource,
          rawValue: valSlice,
          isLikelyPlaceholder: false,
          confidence: 0.96,
          warnings: [
            `${cur.meta.label} is marked "${valSlice}" — kept unreleased (never converted to 0).`,
          ],
        });
        continue;
      }

      const numMatch = valSlice.match(/^(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+(?:\.\d+)?))?/);
      if (!numMatch) continue;

      const obtained = Number(numMatch[1]);
      const maxMarks = numMatch[2] ? Number(numMatch[2]) : cur.meta.defaultMax;

      const isFinalIsaZero = cur.meta.kind === "final_isa" && obtained === 0;
      const itemWarnings: string[] = [];

      if (isFinalIsaZero) {
        itemWarnings.push(
          "Final ISA shows 0 while internal assessments are still incomplete — treated as a portal placeholder (not 0 marks or ISA 2)."
        );
      }

      if (resultSource === "provisional") {
        itemWarnings.push(
          "Extracted from Provisional Results — will not overwrite confirmed final results without approval."
        );
      }

      items.push({
        courseCode,
        courseName,
        assessmentLabel: cur.meta.label,
        kind: cur.meta.kind,
        obtainedMarks: isFinalIsaZero ? null : obtained,
        maxMarks,
        status: isFinalIsaZero
          ? "placeholder"
          : resultSource === "provisional"
            ? "provisional"
            : "published",
        resultSource,
        rawValue: numMatch[0],
        isLikelyPlaceholder: isFinalIsaZero,
        confidence: 0.94,
        warnings: itemWarnings,
      });
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (
      /^(?:results|final\s+results|provisional\s+results|semester\s*:|disclaimer|\*\s*tal)/i.test(
        line
      )
    ) {
      continue;
    }

    const code = extractCourseCodeCandidate(line);
    if (code) {
      currentCourseCode = code;
      const afterCode = line
        .slice(line.toUpperCase().indexOf(code) + code.length)
        .replace(/^[\s\-–—:]+/, "");

      // Check if course header line also contains assessment tokens on same line
      const firstAssIdx = afterCode.search(
        /\b(?:ISA\s*[-]?\s*1|ISA\s*[-]?\s*2|FINAL\s+ISA|ASSIGNMENTS?|ESA|LAB|GRADE)\b/i
      );
      if (firstAssIdx >= 0) {
        currentCourseName = afterCode.slice(0, firstAssIdx).trim() || code;
        pushCardValues(currentCourseCode, currentCourseName, afterCode.slice(firstAssIdx));
      } else {
        currentCourseName = afterCode.trim() || code;
      }
      continue;
    }

    // Card continuation lines belonging to currentCourseCode (or standalone SGPA/CGPA line)
    if (/\b(?:SGPA|CGPA)\b/i.test(line) && !currentCourseCode) {
      pushCardValues("SEMESTER", "Semester Summary", line);
      continue;
    }

    if (currentCourseCode) {
      // Merge short multi-line value pairs like "ISA 1" followed by "22 /40.0"
      const combinedChunk =
        i + 1 < lines.length &&
        !extractCourseCodeCandidate(lines[i + 1]) &&
        /^(?:NA|TAL|\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?)/i.test(lines[i + 1])
          ? `${line} ${lines[i + 1]}`
          : line;
      pushCardValues(currentCourseCode, currentCourseName, combinedChunk);
      if (combinedChunk !== line) i += 1;
    }
  }

  // Deduplicate identical (courseCode, assessmentLabel) preferring published numeric over placeholder
  const deduped = new Map<string, ParsedResultItem>();
  for (const item of items) {
    const key = `${normalizeCourseCode(item.courseCode)}::${item.assessmentLabel.toLowerCase()}`;
    const existing = deduped.get(key);
    if (!existing || (existing.obtainedMarks === null && item.obtainedMarks !== null)) {
      deduped.set(key, item);
    }
  }

  const finalItems = Array.from(deduped.values());
  if (finalItems.length === 0) {
    warnings.push("No assessment marks or placeholders found in the uploaded Results content.");
  }

  return { results: finalItems, warnings };
}
