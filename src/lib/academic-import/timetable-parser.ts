import {
  extractCourseCodeCandidate,
  normalizeCourseCode,
} from "@/lib/academic-import/classify";
import type {
  ExtractedTimetableGrid,
  OcrWordBox,
  ParsedTimetableSlot,
  TimetableGridColumnMeta,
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

/**
 * Normalizes common OCR confusions inside time strings (e.g. `O8:00 AM`, `10.30AM–11:30AM`, `01:15 P.M.`).
 */
function normalizeOcrTimeFragment(raw: string): string {
  return raw
    .replace(/\bO(\d)/g, "0$1")
    .replace(/(\d)[oO](\d)/g, "$10$2")
    .replace(/(\d)[oO](?=[:.])/g, "$10")
    .replace(/(\d)\.(\d{2})/g, "$1:$2")
    .replace(/\b([AaPp])\s*\.?\s*[Mm]\.?\b/g, (_, ap: string) => `${ap.toUpperCase()}M`)
    .replace(/[–—~]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

const TIME_RANGE_REGEX =
  /(\d{1,2}:\d{2}\s*(?:AM|PM)?)\s*(?:-|to)\s*(\d{1,2}:\d{2}\s*(?:AM|PM)?)/i;

function parseTimeTokenParts(raw: string): {
  hh: number;
  mm: number;
  meridiem: "AM" | "PM" | null;
} | null {
  const clean = normalizeOcrTimeFragment(raw).toUpperCase();
  const m = clean.match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  const meridiem = (m[3] as "AM" | "PM" | undefined) ?? null;
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || mm < 0 || mm > 59) return null;
  if (meridiem && (hh < 1 || hh > 12)) return null;
  if (!meridiem && (hh < 0 || hh > 23)) return null;
  return { hh, mm, meridiem };
}

function formatHm(hh: number, mm: number): string {
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export function to24HourTime(raw: string): string {
  const parsed = parseTimeTokenParts(raw);
  if (!parsed) return normalizeOcrTimeFragment(raw);
  let { hh } = parsed;
  if (parsed.meridiem === "PM" && hh < 12) hh += 12;
  if (parsed.meridiem === "AM" && hh === 12) hh = 0;
  return formatHm(hh, parsed.mm);
}

/**
 * Parses a time range pair while resolving omitted meridiem cleanly
 * (e.g. `01:15 PM-02:15` -> `13:15` to `14:15`, `01:15-02:15 PM` -> `13:15` to `14:15`).
 */
export function parseTimeRangePair(
  startRaw: string,
  endRaw: string,
  forceAfternoonIfUnmarked: boolean = false
): {
  startTime: string;
  endTime: string;
  explicitStartMeridiem: "AM" | "PM" | null;
  explicitEndMeridiem: "AM" | "PM" | null;
} {
  const s = parseTimeTokenParts(startRaw);
  const e = parseTimeTokenParts(endRaw);
  if (!s || !e) {
    return {
      startTime: to24HourTime(startRaw),
      endTime: to24HourTime(endRaw),
      explicitStartMeridiem: s?.meridiem ?? null,
      explicitEndMeridiem: e?.meridiem ?? null,
    };
  }

  let sHh = s.hh;
  let eHh = e.hh;

  if (s.meridiem === "PM" && sHh < 12) sHh += 12;
  if (s.meridiem === "AM" && sHh === 12) sHh = 0;
  if (e.meridiem === "PM" && eHh < 12) eHh += 12;
  if (e.meridiem === "AM" && eHh === 12) eHh = 0;

  // Inherit PM across the pair when OCR drops PM from one half of a range
  if (sHh >= 12 && !e.meridiem && eHh >= 1 && eHh < 12) {
    eHh += 12;
  }
  if (e.meridiem === "PM" && !s.meridiem && sHh >= 1 && sHh < 12 && sHh <= (e.hh === 12 ? 12 : e.hh)) {
    sHh += 12;
  }

  // Subsequent afternoon columns in a sequential timetable (01:xx..07:xx after 12:00/PM)
  if (forceAfternoonIfUnmarked) {
    if (!s.meridiem && sHh >= 1 && sHh <= 7) sHh += 12;
    if (!e.meridiem && eHh >= 1 && eHh <= 7) eHh += 12;
  }

  return {
    startTime: formatHm(sHh, s.mm),
    endTime: formatHm(eHh, e.mm),
    explicitStartMeridiem: s.meridiem,
    explicitEndMeridiem: e.meridiem,
  };
}

export function extractTimeSlotHeadersFromText(line: string): Array<{
  label: string;
  startTime: string;
  endTime: string;
}> {
  const norm = normalizeOcrTimeFragment(line);
  const globalRegex =
    /(\d{1,2}:\d{2}\s*(?:AM|PM))\s*(?:-|to)\s*(\d{1,2}:\d{2}\s*(?:AM|PM))/gi;
  const slots: Array<{ label: string; startTime: string; endTime: string }> = [];
  let m: RegExpExecArray | null;
  let seenNoonOrPm = false;
  while ((m = globalRegex.exec(norm)) !== null) {
    const parsed = parseTimeRangePair(m[1], m[2], seenNoonOrPm);
    if (parsed.startTime >= "12:00" || parsed.endTime >= "12:00") {
      seenNoonOrPm = true;
    }
    slots.push({
      label: `${m[1].trim()}-${m[2].trim()}`,
      startTime: parsed.startTime,
      endTime: parsed.endTime,
    });
  }
  return slots;
}

function isNonClassCellText(text: string): boolean {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return true;
  return /^(?:no\s*schedule|no\s*class(?:es)?|b\s*r\s*e\s*a\s*k|lunch(?:\s*break)?|free(?:\s*period)?|nil|-+|holiday|tbd)$/i.test(
    clean
  );
}

export function parseTimetableCellCandidates(
  cellText: string,
  defaultRoom: string = ""
): TimetableSlotCandidate[] {
  const clean = cellText
    .replace(/\bNo\s*Schedule\b/gi, " ")
    .replace(/\s+\b(?:Break|Lunch(?:\s*Break)?)\b(?=\s|$)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (isNonClassCellText(clean)) {
    return [];
  }

  // Split by course code occurrences within the cell (supports PESU codes, standard codes CS301, and slash-separated codes!)
  // Handles separators like `UE24EC352A-COMPUTER`, `UE24EC343AB2/UE24EC342AB3/UE24EC343AC1`, or `CS301-Operating Systems`
  const codeRegex = /(?:^|[^A-Z0-9])([A-Z]{2,4}\d{2}[A-Z]{1,4}\d{2,4}[A-Z0-9]{0,4}|[A-Z]{2,6}\d{3,4}[A-Z]{0,3})(?=[^A-Z0-9]|$)/gi;
  const matches: Array<{ code: string; start: number; end: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = codeRegex.exec(clean)) !== null) {
    const code = m[1].toUpperCase();
    const codeStart = m.index + (m[0].length - m[1].length);
    matches.push({ code, start: codeStart, end: codeStart + code.length });
  }

  if (matches.length === 0) {
    return [];
  }

  const candidates: TimetableSlotCandidate[] = [];
  for (let i = 0; i < matches.length; i += 1) {
    const cur = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].start : clean.length;
    const rawSlice = clean.slice(cur.end, nextStart);
    const slice = rawSlice.replace(/^[-–—_:/\s]+/, "").trim();

    let titlePart = slice;
    const facultyNames: string[] = [];
    let location = defaultRoom;

    // Extract Room / Lab hint if explicitly present
    const roomMatch = slice.match(/\b(?:Room|Lab|Hall)\s*[:\-]\s*([A-Z0-9\- ]{2,24})/i);
    if (roomMatch && !/no\s*class\s*-/i.test(roomMatch[1])) {
      location = roomMatch[1].trim();
      titlePart = titlePart.replace(roomMatch[0], " ");
    }

    // Extract optional faculty after "F :", "Faculty:", "F -", "F ;" or lone OCR "F <NAME>"
    const facSplit = titlePart.split(
      /\bF(?:aculty)?\s*[:;\-–—.]\s*|\s+\bF\s+(?=[A-Z]{2,}[A-Z.\s,]*)/i
    );
    const title = facSplit[0]
      .replace(/\bNo\s*Schedule\b/gi, "")
      .replace(/[,;:\-–—/\s]+$/, "")
      .trim() || cur.code;
    if (facSplit[1]) {
      const facRaw = facSplit[1]
        .split(",")
        .map((s) => s.replace(/[,;:\s]+$/, "").trim())
        .filter((s) => s.length >= 2 && !isNonClassCellText(s));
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

  // If slash-separated shared codes (e.g. `UE24EC343AB2/UE24EC342AB3/UE24EC343AC1 ELECTIVE TITLE`),
  // propagate extracted title down to empty slash-grouped codes so none render blank/code-only.
  const sharedNamed = candidates.find(
    (c) => c.courseTitle && c.courseTitle.toUpperCase() !== c.courseCode.toUpperCase()
  );
  if (sharedNamed) {
    for (const c of candidates) {
      if (!c.courseTitle || c.courseTitle.toUpperCase() === c.courseCode.toUpperCase()) {
        c.courseTitle = sharedNamed.courseTitle;
      }
    }
  }

  return candidates;
}

function findHeaderBandBaselineY(words: OcrWordBox[]): number | null {
  const timeWords = words.filter((w) =>
    /(\d{1,2}[:.]\d{2}|AM|PM)/i.test(normalizeOcrTimeFragment(w.text))
  );
  if (timeWords.length === 0) return null;

  // Cluster along Y to pick the band with the MOST time tokens (avoids false header hits like timestamps)
  let bestY = timeWords[0].bbox.y0;
  let bestCount = 0;
  for (const anchor of timeWords) {
    const count = timeWords.filter((w) => Math.abs(w.bbox.y0 - anchor.bbox.y0) <= 32).length;
    if (count > bestCount) {
      bestCount = count;
      bestY = anchor.bbox.y0;
    }
  }
  return bestY;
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

  const sortedByY = [...words].sort((a, b) => a.bbox.y0 - b.bbox.y0);
  const headerBaselineY = findHeaderBandBaselineY(sortedByY);
  if (headerBaselineY === null) return [];

  const headerWords = sortedByY
    .filter((w) => Math.abs(w.bbox.y0 - headerBaselineY) <= 44)
    .sort((a, b) => a.bbox.x0 - b.bbox.x0);

  // Merge adjacent header tokens belonging to the same time-slot column (handles 2-line wrapped headers!)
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

  let seenNoonOrPm = false;
  const flushCol = () => {
    const normalized = normalizeOcrTimeFragment(currentText);
    const range = normalized.match(TIME_RANGE_REGEX);
    if (range) {
      const parsed = parseTimeRangePair(range[1], range[2], seenNoonOrPm);
      if (parsed.startTime >= "12:00" || parsed.endTime >= "12:00") {
        seenNoonOrPm = true;
      }
      columns.push({
        label: `${range[1].trim()}-${range[2].trim()}`,
        startTime: parsed.startTime,
        endTime: parsed.endTime,
        xMin: colX0 - 14,
        xMax: colX1 + 14,
      });
    }
    currentText = "";
  };

  for (const w of headerWords) {
    const token = normalizeOcrTimeFragment(w.text);
    const matchesTimeToken = /(\d{1,2}:\d{2}|AM|PM|-|to)/i.test(token);
    if (!matchesTimeToken && !currentText) continue;

    if (!currentText) {
      currentText = w.text;
      colX0 = w.bbox.x0;
      colX1 = w.bbox.x1;
    } else {
      const candidateMerged = normalizeOcrTimeFragment(`${currentText} ${w.text}`);
      const sameHorizontalGroup =
        w.bbox.x0 - colX1 <= 38 ||
        (Math.abs((w.bbox.x0 + w.bbox.x1) / 2 - (colX0 + colX1) / 2) <= 55 &&
          !TIME_RANGE_REGEX.test(normalizeOcrTimeFragment(currentText)));
      if (sameHorizontalGroup && candidateMerged.length <= 28) {
        currentText += " " + w.text;
        colX0 = Math.min(colX0, w.bbox.x0);
        colX1 = Math.max(colX1, w.bbox.x1);
      } else {
        flushCol();
        currentText = matchesTimeToken ? w.text : "";
        colX0 = w.bbox.x0;
        colX1 = w.bbox.x1;
      }
    }
  }
  flushCol();

  if (columns.length === 0) return [];

  // Widen column boundaries proportionally without encroaching on empty Break gaps (> 70px empty band)
  for (let i = 1; i < columns.length; i += 1) {
    const gap = columns[i].xMin - columns[i - 1].xMax;
    if (gap > 0) {
      const mid = (columns[i - 1].xMax + columns[i].xMin) / 2;
      columns[i - 1].xMax = mid;
      columns[i].xMin = mid;
    } else {
      const mid = (columns[i - 1].xMax + columns[i].xMin) / 2;
      columns[i - 1].xMax = mid;
      columns[i].xMin = mid;
    }
  }

  // Locate weekday labels along left margin
  const weekdayAnchors: Array<{
    weekday: ParsedTimetableSlot["weekday"];
    weekdayIndex: number;
    yCenter: number;
  }> = [];

  for (const w of sortedByY) {
    if (w.bbox.y0 <= headerBaselineY + 20) continue;
    const matchedDay = WEEKDAYS.find((d) => d.short.test(w.text.trim()));
    if (matchedDay && w.bbox.x0 < columns[0].xMin + 80) {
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

  // Use whitespace gap clustering in the table body (above symmetric midpoints!)
  // so tall rows like double-elective Tuesday do not get sliced by midpoint math.
  const bodyWords = sortedByY.filter(
    (w) =>
      w.bbox.y0 > headerBaselineY + 25 &&
      (w.bbox.x0 + w.bbox.x1) / 2 >= columns[0].xMin - 8
  );
  const splitYs: number[] = [];

  for (let idx = 1; idx < weekdayAnchors.length; idx += 1) {
    const prevY = weekdayAnchors[idx - 1].yCenter;
    const curY = weekdayAnchors[idx].yCenter;
    const inBetween = bodyWords
      .filter((w) => {
        const cy = (w.bbox.y0 + w.bbox.y1) / 2;
        return cy >= prevY - 10 && cy <= curY + 10;
      })
      .sort((a, b) => a.bbox.y0 - b.bbox.y0);

    let bestGapY = (prevY + curY) / 2;
    let bestGapSize = 0;

    if (inBetween.length >= 2) {
      let runningMaxY = inBetween[0].bbox.y1;
      for (let k = 1; k < inBetween.length; k += 1) {
        const gap = inBetween[k].bbox.y0 - runningMaxY;
        if (gap > bestGapSize) {
          bestGapSize = gap;
          bestGapY = (runningMaxY + inBetween[k].bbox.y0) / 2;
        }
        runningMaxY = Math.max(runningMaxY, inBetween[k].bbox.y1);
      }
    }
    splitYs.push(bestGapSize >= 8 ? bestGapY : (prevY + curY) / 2);
  }

  const rowBands = weekdayAnchors.map((anchor, idx) => ({
    ...anchor,
    yMin: idx === 0 ? headerBaselineY + 24 : splitYs[idx - 1],
    yMax: idx + 1 < weekdayAnchors.length ? splitYs[idx] : Number.MAX_SAFE_INTEGER,
  }));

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
        const joined = boxWords.map((w) => w.text).join(" ");
        if (!isNonClassCellText(joined)) {
          cells.push({
            weekday: row.weekday,
            weekdayIndex: row.weekdayIndex,
            slotLabel: col.label,
            startTime: col.startTime,
            endTime: col.endTime,
            cellText: joined,
          });
        }
      }
    }
  }

  return cells;
}

/**
 * Infers structured column headers including break intervals between non-adjacent teaching slots.
 */
export function buildTimetableColumnsMeta(
  slotHeaders: Array<{ label: string; startTime: string; endTime: string }>,
  rawHeaders?: string[]
): TimetableGridColumnMeta[] {
  const seen = new Set<string>();
  const cols: TimetableGridColumnMeta[] = [];

  if (rawHeaders && rawHeaders.length > 0) {
    let seenNoonOrPm = false;
    for (const h of rawHeaders) {
      const norm = normalizeOcrTimeFragment(h);
      const range = norm.match(TIME_RANGE_REGEX);
      if (range) {
        const parsed = parseTimeRangePair(range[1], range[2], seenNoonOrPm);
        if (parsed.startTime >= "12:00" || parsed.endTime >= "12:00") {
          seenNoonOrPm = true;
        }
        const key = `${parsed.startTime}-${parsed.endTime}`;
        if (!seen.has(key)) {
          seen.add(key);
          cols.push({
            label: `${range[1].trim()}-${range[2].trim()}`,
            startTime: parsed.startTime,
            endTime: parsed.endTime,
            isBreak: false,
          });
        }
      } else if (/break|lunch/i.test(h)) {
        cols.push({
          label: "Break",
          startTime: "",
          endTime: "",
          isBreak: true,
        });
      }
    }
    if (cols.length > 0) return cols;
  }

  const ordered = [...slotHeaders].sort((a, b) => a.startTime.localeCompare(b.startTime));
  for (let i = 0; i < ordered.length; i += 1) {
    const cur = ordered[i];
    const key = `${cur.startTime}-${cur.endTime}`;
    if (seen.has(key)) continue;
    if (i > 0 && cols.length > 0) {
      const prevEnd = cols[cols.length - 1].endTime;
      if (prevEnd && cur.startTime > prevEnd) {
        cols.push({
          label: `Break (${prevEnd}–${cur.startTime})`,
          startTime: prevEnd,
          endTime: cur.startTime,
          isBreak: true,
        });
      }
    }
    seen.add(key);
    cols.push({ ...cur, isBreak: false });
  }
  return cols;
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
      classType: /\blab/i.test(summary) ? "lab" : "lecture",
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
  tableGrid?: ExtractedTimetableGrid;
  enrolledCourses?: Array<{ id?: string | null; code: string; title: string; courseType?: string }>;
  semesterNumber?: number | null;
  defaultRoom?: string;
}): {
  slots: ParsedTimetableSlot[];
  columnsMeta: TimetableGridColumnMeta[];
  warnings: string[];
} {
  const { rawText, words, tableGrid, enrolledCourses = [], semesterNumber, defaultRoom = "" } = options;
  const warnings: string[] = [];

  if (/BEGIN:VCALENDAR/i.test(rawText) && /BEGIN:VEVENT/i.test(rawText)) {
    const icsSlots = applyElectiveFiltering(parseIcsTimetable(rawText), enrolledCourses);
    const cols = buildTimetableColumnsMeta(
      icsSlots.map((s) => ({ label: s.slotLabel, startTime: s.startTime, endTime: s.endTime }))
    );
    return { slots: icsSlots, columnsMeta: cols, warnings };
  }

  let parsedSlots: ParsedTimetableSlot[] = [];
  let rawHeadersForMeta: string[] | undefined;

  // 1. Prefer exact pixel-grid cell extraction when canvas table borders were detected
  if (tableGrid && tableGrid.headers.length >= 2 && tableGrid.rows.length > 0) {
    rawHeadersForMeta = tableGrid.headers;
    let seenNoonOrPm = false;
    const headerDefs = tableGrid.headers.map((hdr) => {
      const norm = normalizeOcrTimeFragment(hdr);
      const range = norm.match(TIME_RANGE_REGEX);
      if (!range) {
        return { isBreak: true, label: hdr, startTime: "", endTime: "" };
      }
      const parsed = parseTimeRangePair(range[1], range[2], seenNoonOrPm);
      if (parsed.startTime >= "12:00" || parsed.endTime >= "12:00") {
        seenNoonOrPm = true;
      }
      return {
        isBreak: false,
        label: `${range[1].trim()}-${range[2].trim()}`,
        startTime: parsed.startTime,
        endTime: parsed.endTime,
      };
    });

    for (const row of tableGrid.rows) {
      const dayMatch = WEEKDAYS.find((d) => d.short.test(row.weekday.trim()));
      if (!dayMatch) continue;
      for (let colIdx = 0; colIdx < row.cells.length; colIdx += 1) {
        const hdr = headerDefs[colIdx];
        if (!hdr || hdr.isBreak) continue;
        const cands = parseTimetableCellCandidates(row.cells[colIdx], defaultRoom);
        if (cands.length === 0) continue;
        parsedSlots.push({
          weekday: dayMatch.name,
          weekdayIndex: dayMatch.idx,
          startTime: hdr.startTime,
          endTime: hdr.endTime,
          slotLabel: hdr.label,
          slotKey: `sem-${semesterNumber ?? "x"}:${dayMatch.name}:${hdr.startTime}-${hdr.endTime}`,
          candidates: cands,
          rawText: row.cells[colIdx],
          confidence: 0.94,
          warnings: [],
        });
      }
    }
  }

  // 2. Next prefer bounding-box table reconstruction when OCR word coordinates exist
  if (parsedSlots.length === 0 && words && words.length > 0) {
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

  // 3. Fallback: structured pipe/tab/text rows with weekday headers & time columns
  if (parsedSlots.length === 0) {
    const lines = rawText
      .replace(/\r/g, "")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

    let headerSlots: Array<{ label: string; startTime: string; endTime: string }> = [];
    for (const line of lines) {
      const found = extractTimeSlotHeadersFromText(line);
      if (found.length >= 2) {
        headerSlots = found;
        break;
      }
    }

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
          const explicitTime = normalizeOcrTimeFragment(parts[1] || "").match(TIME_RANGE_REGEX);
          if (explicitTime) {
            const cands = parseTimetableCellCandidates(parts.slice(2).join(" "), defaultRoom);
            if (cands.length > 0) {
              const parsed = parseTimeRangePair(explicitTime[1], explicitTime[2]);
              const startTime = parsed.startTime;
              const endTime = parsed.endTime;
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

      const leadingDay = WEEKDAYS.find((d) =>
        new RegExp(`^${d.name}\\b|^${d.name.slice(0, 3)}\\b`, "i").test(line)
      );
      if (leadingDay) {
        currentDay = leadingDay;
      }
      const lineTimeMatch = normalizeOcrTimeFragment(line).match(TIME_RANGE_REGEX);
      if (currentDay && lineTimeMatch) {
        const afterTime = line
          .slice((lineTimeMatch.index ?? 0) + lineTimeMatch[0].length)
          .trim();
        const cands = parseTimetableCellCandidates(afterTime || line, defaultRoom);
        if (cands.length > 0) {
          const parsed = parseTimeRangePair(lineTimeMatch[1], lineTimeMatch[2]);
          const startTime = parsed.startTime;
          const endTime = parsed.endTime;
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

  // Apply elective cross-referencing & infer class types + consecutive lab continuations
  parsedSlots = applyElectiveFiltering(parsedSlots, enrolledCourses);
  const byDay = new Map<string, ParsedTimetableSlot[]>();
  for (const s of parsedSlots) {
    const list = byDay.get(s.weekday) ?? [];
    list.push(s);
    byDay.set(s.weekday, list);
  }
  for (const list of byDay.values()) {
    list.sort((a, b) => a.startTime.localeCompare(b.startTime));
    for (let i = 0; i < list.length; i += 1) {
      const slot = list[i];
      const primary = slot.candidates.find((c) => c.selectedForSchedule) ?? slot.candidates[0];
      const matchedCourse = primary
        ? enrolledCourses.find(
            (c) => normalizeCourseCode(c.code) === normalizeCourseCode(primary.courseCode)
          )
        : undefined;

      if (i > 0) {
        const prevPrimary =
          list[i - 1].candidates.find((c) => c.selectedForSchedule) ?? list[i - 1].candidates[0];
        if (
          prevPrimary &&
          primary &&
          normalizeCourseCode(prevPrimary.courseCode) === normalizeCourseCode(primary.courseCode) &&
          list[i - 1].endTime === slot.startTime
        ) {
          slot.isConsecutiveContinuation = true;
          list[i - 1].classType =
            list[i - 1].classType === "elective" ? "elective" : "lab";
          slot.classType = "lab";
        }
      }

      if (!slot.classType) {
        if (slot.candidates.length > 1 || matchedCourse?.courseType === "EC") {
          slot.classType = "elective";
        } else if (
          primary &&
          (/\blab(?:oratory)?\b/i.test(primary.courseTitle) || primary.facultyNames.length >= 2)
        ) {
          slot.classType = "lab";
        } else {
          slot.classType = "lecture";
        }
      }
    }
  }

  if (parsedSlots.length === 0) {
    warnings.push(
      "Could not detect weekday/time-slot cells from this screenshot. Verify column time headers and weekday rows are visible, paste table text, or add slots manually below."
    );
  }

  if (enrolledCourses.length === 0 && parsedSlots.length > 0) {
    warnings.push(
      "Import your My Courses screenshot alongside the timetable so elective slots and unregistered subjects are verified accurately."
    );
  }

  const slotHeaders = parsedSlots.map((s) => ({
    label: s.slotLabel,
    startTime: s.startTime,
    endTime: s.endTime,
  }));
  const columnsMeta = buildTimetableColumnsMeta(slotHeaders, rawHeadersForMeta);

  return { slots: parsedSlots, columnsMeta, warnings };
}

export function applyElectiveFiltering(
  slots: ParsedTimetableSlot[],
  enrolledCourses: Array<{ id?: string | null; code: string; title: string; courseType?: string }>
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
          courseTitle: enrolled.title?.trim() ? enrolled.title.trim() : cand.courseTitle,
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
      for (const c of finalCandidates) {
        const normCode = normalizeCourseCode(c.courseCode);
        const prefix = normCode.slice(0, Math.max(6, normCode.length - 3));
        const relatedEnrolled = enrolledCourses.find((ec) =>
          normalizeCourseCode(ec.code).startsWith(prefix)
        );
        if (relatedEnrolled) {
          slotWarnings.push(
            `Elective/registration discrepancy: timetable shows unregistered ${c.courseCode} (${c.courseTitle}), while you are registered for ${relatedEnrolled.code} (${relatedEnrolled.title}). Review & confirm before scheduling.`
          );
        } else {
          slotWarnings.push(
            `Course ${c.courseCode} (${c.courseTitle}) is not in your enrolled My Courses list — held from automatic scheduling until confirmed.`
          );
        }
      }
    }

    return {
      ...slot,
      candidates: finalCandidates,
      diffStatus: !anyEnrolled ? "unmatched" : slot.diffStatus ?? "new",
      warnings: Array.from(new Set(slotWarnings)),
    };
  });
}
