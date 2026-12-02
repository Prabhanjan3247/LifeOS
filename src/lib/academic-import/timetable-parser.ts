import {
  extractCourseCodeCandidate,
  normalizeCourseCode,
} from "@/lib/academic-import/classify";
import type {
  OcrWordBox,
  ParsedTimetableSlot,
  TimetableSlotCandidate,
} from "@/lib/academic-import/types";

const WEEKDAYS: Array<{
  name: ParsedTimetableSlot["weekday"];
  short: RegExp;
  idx: number;
}> = [
  { name: "Monday", short: /^(?:Mon|Monday)\b/i, idx: 1 },
  { name: "Tuesday", short: /^(?:Tue|Tues|Tuesday)\b/i, idx: 2 },
  { name: "Wednesday", short: /^(?:Wed|Wednesday)\b/i, idx: 3 },
  { name: "Thursday", short: /^(?:Thu|Thur|Thurs|Thursday)\b/i, idx: 4 },
  { name: "Friday", short: /^(?:Fri|Friday)\b/i, idx: 5 },
  { name: "Saturday", short: /^(?:Sat|Saturday)\b/i, idx: 6 },
  { name: "Sunday", short: /^(?:Sun|Sunday)\b/i, idx: 0 },
];

const TIME_RANGE_REGEX =
  /(\d{1,2}:\d{2}\s*(?:AM|PM)?)\s*[-–—to]+\s*(\d{1,2}:\d{2}\s*(?:AM|PM)?)/i;

export function to24HourTime(raw: string): string {
  const clean = raw.trim().toUpperCase().replace(/\s+/g, " ");
  const m = clean.match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/);
  if (!m) return clean;
  let hh = Number(m[1]);
  const mm = m[2];
  const meridiem = m[3];
  if (meridiem === "PM" && hh < 12) hh += 12;
  if (meridiem === "AM" && hh === 12) hh = 0;
  return `${String(hh).padStart(2, "0")}:${mm}`;
}

export function extractTimeSlotHeadersFromText(line: string): Array<{
  label: string;
  startTime: string;
  endTime: string;
}> {
  const globalRegex =
    /(\d{1,2}:\d{2}\s*(?:AM|PM))\s*[-–—]\s*(\d{1,2}:\d{2}\s*(?:AM|PM))/gi;
  const slots: Array<{ label: string; startTime: string; endTime: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = globalRegex.exec(line)) !== null) {
    slots.push({
      label: `${m[1].trim()}-${m[2].trim()}`,
      startTime: to24HourTime(m[1]),
      endTime: to24HourTime(m[2]),
    });
  }
  return slots;
}

export function parseTimetableCellCandidates(
  cellText: string,
  defaultRoom: string = ""
): TimetableSlotCandidate[] {
  const clean = cellText.replace(/\s+/g, " ").trim();
  if (
    !clean ||
    /^(?:no\s*schedule|break|lunch|free|nil|-+|holiday)$/i.test(clean)
  ) {
    return [];
  }

  // Split by course code occurrences within the cell (supports multiple elective subjects per slot!)
  const codeRegex = /\b([A-Z]{2,4}\d{2}[A-Z]{1,4}\d{2,4}[A-Z0-9]{0,4})\b/gi;
  const matches: Array<{ code: string; start: number; end: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = codeRegex.exec(clean)) !== null) {
    matches.push({ code: m[1].toUpperCase(), start: m.index, end: m.index + m[0].length });
  }

  if (matches.length === 0) {
    return [];
  }

  const candidates: TimetableSlotCandidate[] = [];
  for (let i = 0; i < matches.length; i += 1) {
    const cur = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].start : clean.length;
    const slice = clean.slice(cur.end, nextStart).replace(/^[-–—:\s]+/, "").trim();

    let titlePart = slice;
    const facultyNames: string[] = [];
    let location = defaultRoom;

    // Extract Room / Lab hint if explicitly present
    const roomMatch = slice.match(/\b(?:Room|Lab|Hall)\s*[:\-]\s*([A-Z0-9\- ]{2,24})/i);
    if (roomMatch) {
      location = roomMatch[1].trim();
      titlePart = titlePart.replace(roomMatch[0], " ");
    }

    // Extract faculty after "F :" or "Faculty:"
    const facSplit = titlePart.split(/\bF(?:aculty)?\s*:\s*/i);
    const title = facSplit[0].replace(/[,;:\s]+$/, "").trim() || cur.code;
    if (facSplit[1]) {
      const facRaw = facSplit[1]
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length >= 2 && !/^(?:no schedule|break)$/i.test(s));
      facultyNames.push(...facRaw);
    }

    candidates.push({
      courseCode: cur.code,
      courseTitle: title,
      facultyNames,
      location:
        location && !/no\s*class\s*-/i.test(location) ? location : "",
      matchStatus: "unmatched",
      matchedCourseId: null,
      selectedForSchedule: false,
    });
  }

  return candidates;
}

export function reconstructTableFromWordBoxes(
  words: OcrWordBox[]
): Array<{
  weekday: ParsedTimetableSlot["weekday"];
  weekdayIndex: number;
  slotLabel: string;
  startTime: string;
  endTime: string;
  cellText: string;
}> {
  if (!words || words.length === 0) return [];

  // 1. Identify header row containing time intervals (y in top band)
  const sortedByY = [...words].sort((a, b) => a.bbox.y0 - b.bbox.y0);
  const timeTokenIndices = sortedByY.filter((w) =>
    /(\d{1,2}:\d{2}|AM|PM)/i.test(w.text)
  );
  if (timeTokenIndices.length === 0) return [];

  // Cluster time tokens along Y to find the header row
  const headerBaselineY = timeTokenIndices[0].bbox.y0;
  const headerWords = sortedByY
    .filter((w) => Math.abs(w.bbox.y0 - headerBaselineY) <= 28)
    .sort((a, b) => a.bbox.x0 - b.bbox.x0);

  // Merge adjacent header tokens belonging to the same time slot column
  const columns: Array<{
    label: string;
    startTime: string;
    endTime: string;
    xMin: number;
    xMax: number;
  }> = [];

  let currentText = "";
  let colX0 = 0;
  let colX1 = 0;

  const flushCol = () => {
    const trimmed = currentText.trim();
    const range = trimmed.match(TIME_RANGE_REGEX);
    if (range) {
      columns.push({
        label: `${range[1].trim()}-${range[2].trim()}`,
        startTime: to24HourTime(range[1]),
        endTime: to24HourTime(range[2]),
        xMin: colX0 - 12,
        xMax: colX1 + 12,
      });
    }
    currentText = "";
  };

  for (const w of headerWords) {
    if (!currentText) {
      currentText = w.text;
      colX0 = w.bbox.x0;
      colX1 = w.bbox.x1;
    } else if (w.bbox.x0 - colX1 <= 32) {
      currentText += " " + w.text;
      colX1 = Math.max(colX1, w.bbox.x1);
    } else {
      flushCol();
      currentText = w.text;
      colX0 = w.bbox.x0;
      colX1 = w.bbox.x1;
    }
  }
  flushCol();

  if (columns.length === 0) return [];

  // Widen column boundaries halfway to adjacent column centers so wrapped cell lines stay aligned
  for (let i = 0; i < columns.length; i += 1) {
    if (i > 0) {
      const mid = (columns[i - 1].xMax + columns[i].xMin) / 2;
      columns[i - 1].xMax = mid;
      columns[i].xMin = mid;
    }
  }

  // 2. Locate weekday labels along left margin
  const weekdayAnchors: Array<{
    weekday: ParsedTimetableSlot["weekday"];
    weekdayIndex: number;
    yCenter: number;
  }> = [];

  for (const w of sortedByY) {
    if (w.bbox.y0 <= headerBaselineY + 25) continue;
    const matchedDay = WEEKDAYS.find((d) => d.short.test(w.text.trim()));
    if (matchedDay && w.bbox.x0 < columns[0].xMin + 60) {
      const existing = weekdayAnchors.find((a) => a.weekday === matchedDay.name);
      if (!existing) {
        weekdayAnchors.push({
          weekday: matchedDay.name,
          weekdayIndex: matchedDay.idx,
          yCenter: (w.bbox.y0 + w.bbox.y1) / 2,
        });
      }
    }
  }

  if (weekdayAnchors.length === 0) return [];
  weekdayAnchors.sort((a, b) => a.yCenter - b.yCenter);

  // Build row Y bands from midpoints between weekday anchors
  const rowBands = weekdayAnchors.map((anchor, idx) => {
    const yMin =
      idx === 0
        ? headerBaselineY + 20
        : (weekdayAnchors[idx - 1].yCenter + anchor.yCenter) / 2;
    const yMax =
      idx + 1 < weekdayAnchors.length
        ? (anchor.yCenter + weekdayAnchors[idx + 1].yCenter) / 2
        : Number.MAX_SAFE_INTEGER;
    return { ...anchor, yMin, yMax };
  });

  // 3. Assign every non-header word into (rowBand, colBand)
  const cells: Array<{
    weekday: ParsedTimetableSlot["weekday"];
    weekdayIndex: number;
    slotLabel: string;
    startTime: string;
    endTime: string;
    cellText: string;
  }> = [];

  for (const row of rowBands) {
    for (const col of columns) {
      const boxWords = sortedByY
        .filter((w) => {
          const cx = (w.bbox.x0 + w.bbox.x1) / 2;
          const cy = (w.bbox.y0 + w.bbox.y1) / 2;
          return cy >= row.yMin && cy < row.yMax && cx >= col.xMin && cx < col.xMax;
        })
        .sort((a, b) =>
          Math.abs(a.bbox.y0 - b.bbox.y0) <= 8
            ? a.bbox.x0 - b.bbox.x0
            : a.bbox.y0 - b.bbox.y0
        );
      if (boxWords.length > 0) {
        cells.push({
          weekday: row.weekday,
          weekdayIndex: row.weekdayIndex,
          slotLabel: col.label,
          startTime: col.startTime,
          endTime: col.endTime,
          cellText: boxWords.map((w) => w.text).join(" "),
        });
      }
    }
  }

  return cells;
}

/**
 * Parses ICS VEVENT calendar content into timetable slots when an `.ics` timetable file is dropped.
 */
function parseIcsTimetable(rawText: string): ParsedTimetableSlot[] {
  const slots: ParsedTimetableSlot[] = [];
  const blocks = rawText.split(/BEGIN:VEVENT/i).slice(1);
  for (const block of blocks) {
    const endIdx = block.search(/END:VEVENT/i);
    const body = endIdx >= 0 ? block.slice(0, endIdx) : block;
    const summaryMatch = body.match(/SUMMARY:([^\r\n]+)/i);
    const dtStartMatch = body.match(/DTSTART[^:]*:(\d{8})T(\d{2})(\d{2})/i);
    const dtEndMatch = body.match(/DTEND[^:]*:(\d{8})T(\d{2})(\d{2})/i);
    const locMatch = body.match(/LOCATION:([^\r\n]+)/i);
    if (!summaryMatch || !dtStartMatch) continue;

    const summary = summaryMatch[1].trim();
    const y = Number(dtStartMatch[1].slice(0, 4));
    const mo = Number(dtStartMatch[1].slice(4, 6)) - 1;
    const d = Number(dtStartMatch[1].slice(6, 8));
    const weekdayIdx = new Date(Date.UTC(y, mo, d)).getUTCDay();
    const weekdayDef = WEEKDAYS.find((w) => w.idx === weekdayIdx) ?? WEEKDAYS[0];
    const startTime = `${dtStartMatch[2]}:${dtStartMatch[3]}`;
    const endTime = dtEndMatch
      ? `${dtEndMatch[2]}:${dtEndMatch[3]}`
      : `${String(Math.min(23, Number(dtStartMatch[2]) + 1)).padStart(2, "0")}:${dtStartMatch[3]}`;
    const code = extractCourseCodeCandidate(summary) || "COURSE";

    slots.push({
      weekday: weekdayDef.name,
      weekdayIndex: weekdayDef.idx,
      startTime,
      endTime,
      slotLabel: `${startTime}-${endTime}`,
      slotKey: `${weekdayDef.name}:${startTime}-${endTime}:${code}`,
      candidates: [
        {
          courseCode: code,
          courseTitle: summary.replace(code, "").replace(/^[-:\s]+/, "").trim() || summary,
          facultyNames: [],
          location: locMatch ? locMatch[1].trim() : "",
          matchStatus: "unmatched",
          matchedCourseId: null,
          selectedForSchedule: false,
        },
      ],
      rawText: summary,
      confidence: 0.96,
      warnings: [],
    });
  }
  return slots;
}

export function parseTimetableDocument(options: {
  rawText: string;
  words?: OcrWordBox[];
  enrolledCourses?: Array<{ id?: string | null; code: string; title: string }>;
  semesterNumber?: number | null;
  defaultRoom?: string;
}): {
  slots: ParsedTimetableSlot[];
  warnings: string[];
} {
  const { rawText, words, enrolledCourses = [], semesterNumber, defaultRoom = "" } = options;
  const warnings: string[] = [];

  if (/BEGIN:VCALENDAR/i.test(rawText) && /BEGIN:VEVENT/i.test(rawText)) {
    const icsSlots = applyElectiveFiltering(parseIcsTimetable(rawText), enrolledCourses);
    return { slots: icsSlots, warnings };
  }

  let parsedSlots: ParsedTimetableSlot[] = [];

  // 1. Prefer bounding-box table reconstruction when OCR word coordinates exist
  if (words && words.length > 0) {
    const gridCells = reconstructTableFromWordBoxes(words);
    for (const cell of gridCells) {
      const candidates = parseTimetableCellCandidates(cell.cellText, defaultRoom);
      if (candidates.length === 0) continue;
      parsedSlots.push({
        weekday: cell.weekday,
        weekdayIndex: cell.weekdayIndex,
        startTime: cell.startTime,
        endTime: cell.endTime,
        slotLabel: cell.slotLabel,
        slotKey: `sem-${semesterNumber ?? "x"}:${cell.weekday}:${cell.startTime}-${cell.endTime}`,
        candidates,
        rawText: cell.cellText,
        confidence: 0.92,
        warnings: [],
      });
    }
  }

  // 2. Fallback: structured pipe/tab/text rows with weekday headers & time columns
  if (parsedSlots.length === 0) {
    const lines = rawText
      .replace(/\r/g, "")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

    // Find header row with multiple time slots
    let headerSlots: Array<{ label: string; startTime: string; endTime: string }> = [];
    for (const line of lines) {
      const found = extractTimeSlotHeadersFromText(line);
      if (found.length >= 2) {
        headerSlots = found;
        break;
      }
    }

    // Track pipe-delimited rows OR slot-prefixed lines (e.g. "Monday | 08:00 AM-09:00 AM | UE24EC352A-...")
    let currentDay: (typeof WEEKDAYS)[number] | null = null;

    for (const line of lines) {
      if (line.includes("|") || line.includes("\t")) {
        const delim = line.includes("|") ? "|" : "\t";
        const parts = line
          .split(delim)
          .map((p) => p.trim())
          .filter((p) => !/^(?:break|lunch)$/i.test(p));

        const dayMatch = WEEKDAYS.find((d) => d.short.test(parts[0] || ""));
        if (dayMatch) {
          // If second cell is itself an explicit time range (line-by-line table export)
          const explicitTime = parts[1]?.match(TIME_RANGE_REGEX);
          if (explicitTime) {
            const cands = parseTimetableCellCandidates(parts.slice(2).join(" "), defaultRoom);
            if (cands.length > 0) {
              const startTime = to24HourTime(explicitTime[1]);
              const endTime = to24HourTime(explicitTime[2]);
              parsedSlots.push({
                weekday: dayMatch.name,
                weekdayIndex: dayMatch.idx,
                startTime,
                endTime,
                slotLabel: `${explicitTime[1]}-${explicitTime[2]}`,
                slotKey: `sem-${semesterNumber ?? "x"}:${dayMatch.name}:${startTime}-${endTime}`,
                candidates: cands,
                rawText: parts.slice(2).join(" "),
                confidence: 0.94,
                warnings: [],
              });
            }
            continue;
          }

          // Multi-column horizontal row aligned to headerSlots
          const cellCols = parts.slice(1);
          for (let colIdx = 0; colIdx < cellCols.length; colIdx += 1) {
            const slotMeta = headerSlots[colIdx];
            if (!slotMeta) continue;
            const cands = parseTimetableCellCandidates(cellCols[colIdx], defaultRoom);
            if (cands.length === 0) continue;
            parsedSlots.push({
              weekday: dayMatch.name,
              weekdayIndex: dayMatch.idx,
              startTime: slotMeta.startTime,
              endTime: slotMeta.endTime,
              slotLabel: slotMeta.label,
              slotKey: `sem-${semesterNumber ?? "x"}:${dayMatch.name}:${slotMeta.startTime}-${slotMeta.endTime}`,
              candidates: cands,
              rawText: cellCols[colIdx],
              confidence: 0.93,
              warnings: [],
            });
          }
          continue;
        }
      }

      // Line-oriented fallback: e.g. "Monday" then "08:00 AM-09:00 AM UE24EC352A-..."
      const leadingDay = WEEKDAYS.find((d) =>
        new RegExp(`^${d.name}\\b|^${d.name.slice(0, 3)}\\b`, "i").test(line)
      );
      if (leadingDay) {
        currentDay = leadingDay;
      }
      const lineTimeMatch = line.match(TIME_RANGE_REGEX);
      if (currentDay && lineTimeMatch) {
        const afterTime = line
          .slice((lineTimeMatch.index ?? 0) + lineTimeMatch[0].length)
          .trim();
        const cands = parseTimetableCellCandidates(afterTime || line, defaultRoom);
        if (cands.length > 0) {
          const startTime = to24HourTime(lineTimeMatch[1]);
          const endTime = to24HourTime(lineTimeMatch[2]);
          parsedSlots.push({
            weekday: currentDay.name,
            weekdayIndex: currentDay.idx,
            startTime,
            endTime,
            slotLabel: `${lineTimeMatch[1].trim()}-${lineTimeMatch[2].trim()}`,
            slotKey: `sem-${semesterNumber ?? "x"}:${currentDay.name}:${startTime}-${endTime}`,
            candidates: cands,
            rawText: afterTime || line,
            confidence: 0.85,
            warnings: [],
          });
        }
      }
    }
  }

  // Mark consecutive periods of the same primary course code on the same day
  parsedSlots = applyElectiveFiltering(parsedSlots, enrolledCourses);
  const byDay = new Map<string, ParsedTimetableSlot[]>();
  for (const s of parsedSlots) {
    const list = byDay.get(s.weekday) ?? [];
    list.push(s);
    byDay.set(s.weekday, list);
  }
  for (const list of byDay.values()) {
    list.sort((a, b) => a.startTime.localeCompare(b.startTime));
    for (let i = 1; i < list.length; i += 1) {
      const prevPrimary = list[i - 1].candidates.find((c) => c.selectedForSchedule) ?? list[i - 1].candidates[0];
      const curPrimary = list[i].candidates.find((c) => c.selectedForSchedule) ?? list[i].candidates[0];
      if (
        prevPrimary &&
        curPrimary &&
        normalizeCourseCode(prevPrimary.courseCode) === normalizeCourseCode(curPrimary.courseCode) &&
        list[i - 1].endTime === list[i].startTime
      ) {
        list[i].isConsecutiveContinuation = true;
      }
    }
  }

  if (parsedSlots.length === 0) {
    warnings.push(
      "Could not detect weekday/time-slot cells. Ensure the column time headers and weekday rows are visible or use manual timetable entry."
    );
  }

  if (enrolledCourses.length === 0 && parsedSlots.length > 0) {
    warnings.push(
      "Import your My Courses screenshot first so elective slots can be automatically matched and filtered."
    );
  }

  return { slots: parsedSlots, warnings };
}

export function applyElectiveFiltering(
  slots: ParsedTimetableSlot[],
  enrolledCourses: Array<{ id?: string | null; code: string; title: string }>
): ParsedTimetableSlot[] {
  const enrolledMap = new Map<string, { id?: string | null; code: string; title: string }>();
  for (const c of enrolledCourses) {
    enrolledMap.set(normalizeCourseCode(c.code), c);
  }

  return slots.map((slot) => {
    let anyEnrolled = false;
    const mappedCandidates: TimetableSlotCandidate[] = slot.candidates.map((cand) => {
      const enrolled = enrolledMap.get(normalizeCourseCode(cand.courseCode));
      if (enrolled) {
        anyEnrolled = true;
        return {
          ...cand,
          matchStatus: "enrolled_match",
          matchedCourseId: enrolled.id ?? null,
          selectedForSchedule: true,
        };
      }
      return {
        ...cand,
        matchStatus: "unmatched",
        matchedCourseId: null,
        selectedForSchedule: false,
      };
    });

    // If at least one candidate is enrolled, mark non-enrolled alternatives in the same cell as elective_rejected
    const finalCandidates = mappedCandidates.map((cand) => {
      if (anyEnrolled && cand.matchStatus !== "enrolled_match") {
        return {
          ...cand,
          matchStatus: "elective_rejected" as const,
          selectedForSchedule: false,
        };
      }
      return cand;
    });

    const slotWarnings = [...slot.warnings];
    if (!anyEnrolled && finalCandidates.length > 0) {
      const codes = finalCandidates.map((c) => c.courseCode).join(", ");
      slotWarnings.push(
        `Course ${codes} not in enrolled My Courses list — skipped from automatic scheduling until manually resolved.`
      );
    }

    return {
      ...slot,
      candidates: finalCandidates,
      diffStatus: !anyEnrolled ? "unmatched" : slot.diffStatus ?? "new",
      warnings: Array.from(new Set(slotWarnings)),
    };
  });
}
