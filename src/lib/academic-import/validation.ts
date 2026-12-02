export interface FieldValidationResult {
  valid: boolean;
  blockingError: string | null;
  warnings: string[];
  displayValue?: string;
}

export function validateAttendanceInput(input: {
  attended: number | string;
  conducted: number | string;
  effectiveDate?: string;
  effectiveDateConfirmed?: boolean;
}): FieldValidationResult & {
  attendedNum: number | null;
  conductedNum: number | null;
  calculatedPct: number | null;
} {
  const warnings: string[] = [];
  const rawAtt = typeof input.attended === "string" ? input.attended.trim() : String(input.attended);
  const rawCond = typeof input.conducted === "string" ? input.conducted.trim() : String(input.conducted);

  const attendedNum = rawAtt === "" ? NaN : Number(rawAtt);
  const conductedNum = rawCond === "" ? NaN : Number(rawCond);

  if (!Number.isInteger(attendedNum) || attendedNum < 0) {
    return {
      valid: false,
      blockingError: "Attended classes must be a non-negative whole number.",
      warnings,
      attendedNum: null,
      conductedNum: Number.isFinite(conductedNum) ? conductedNum : null,
      calculatedPct: null,
      displayValue: "Invalid",
    };
  }

  if (!Number.isInteger(conductedNum) || conductedNum < 0) {
    return {
      valid: false,
      blockingError: "Conducted classes must be a non-negative whole number.",
      warnings,
      attendedNum,
      conductedNum: null,
      calculatedPct: null,
      displayValue: "Invalid",
    };
  }

  if (attendedNum > conductedNum) {
    return {
      valid: false,
      blockingError: `Attended classes (${attendedNum}) cannot exceed conducted classes (${conductedNum}).`,
      warnings,
      attendedNum,
      conductedNum,
      calculatedPct: null,
      displayValue: "Invalid attendance",
    };
  }

  if (input.effectiveDateConfirmed === false || !input.effectiveDate) {
    warnings.push("Confirm the screenshot capture/effective date so manual logs reconcile accurately.");
  }

  if (conductedNum === 0) {
    return {
      valid: true,
      blockingError: null,
      warnings,
      attendedNum: 0,
      conductedNum: 0,
      calculatedPct: null,
      displayValue: "N/A",
    };
  }

  const pct = Math.round((attendedNum / conductedNum) * 10000) / 100;
  return {
    valid: true,
    blockingError: null,
    warnings,
    attendedNum,
    conductedNum,
    calculatedPct: pct,
    displayValue: `${pct.toFixed(2)}%`,
  };
}

export function validateAssessmentMarksInput(input: {
  obtainedMarks: number | string | null | undefined;
  maxMarks: number | string | null | undefined;
  status?: string;
  include?: boolean;
}): FieldValidationResult & {
  obtainedNum: number | null;
  maxNum: number | null;
} {
  const warnings: string[] = [];
  const rawObt =
    input.obtainedMarks === null || input.obtainedMarks === undefined
      ? ""
      : String(input.obtainedMarks).trim();
  const rawMax =
    input.maxMarks === null || input.maxMarks === undefined
      ? ""
      : String(input.maxMarks).trim();

  // Unavailable/placeholder tokens never produce numeric errors unless user tries to save as marks
  if (/^(?:|na|n\/a|tal|tba|ab|--|-)$/i.test(rawObt)) {
    const maxNum = rawMax !== "" ? Number(rawMax) : null;
    if (input.include && input.status === "published") {
      return {
        valid: false,
        blockingError: "Enter a numeric mark or mark as Unavailable before saving.",
        warnings,
        obtainedNum: null,
        maxNum: maxNum && Number.isFinite(maxNum) ? maxNum : null,
      };
    }
    return {
      valid: true,
      blockingError: null,
      warnings,
      obtainedNum: null,
      maxNum: maxNum && Number.isFinite(maxNum) ? maxNum : null,
    };
  }

  const obtainedNum = Number(rawObt);
  if (!Number.isFinite(obtainedNum) || obtainedNum < 0) {
    return {
      valid: false,
      blockingError: "Marks must be a valid non-negative number (decimals allowed).",
      warnings,
      obtainedNum: null,
      maxNum: null,
    };
  }

  const maxNum = rawMax === "" ? null : Number(rawMax);
  if (input.include && (maxNum === null || !Number.isFinite(maxNum) || maxNum <= 0)) {
    return {
      valid: false,
      blockingError: "Confirm a valid positive maximum mark before saving.",
      warnings,
      obtainedNum,
      maxNum: null,
    };
  }

  if (maxNum !== null && Number.isFinite(maxNum) && maxNum > 0 && obtainedNum > maxNum) {
    return {
      valid: false,
      blockingError: `Marks (${obtainedNum}) cannot exceed maximum marks (${maxNum}).`,
      warnings,
      obtainedNum,
      maxNum,
    };
  }

  return {
    valid: true,
    blockingError: null,
    warnings,
    obtainedNum,
    maxNum,
  };
}

const VALID_WEEKDAYS = new Set([
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
]);

export function validateTimetableSlotInput(slot: {
  weekday: string;
  startTime: string;
  endTime: string;
  courseCode: string;
  courseTitle?: string;
  include?: boolean;
}): FieldValidationResult {
  const warnings: string[] = [];
  if (!slot.include) {
    return { valid: true, blockingError: null, warnings };
  }
  if (!VALID_WEEKDAYS.has(slot.weekday)) {
    return {
      valid: false,
      blockingError: "Select a valid weekday (Monday–Sunday).",
      warnings,
    };
  }
  if (!slot.courseCode.trim()) {
    return {
      valid: false,
      blockingError: "Course code is required for scheduled slots.",
      warnings,
    };
  }
  if (slot.courseTitle !== undefined && !slot.courseTitle.trim()) {
    return {
      valid: false,
      blockingError: "Subject / course title is required for scheduled slots.",
      warnings,
    };
  }
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(slot.startTime) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(slot.endTime)) {
    return {
      valid: false,
      blockingError: "Start and end times must use valid HH:MM 24-hour format.",
      warnings,
    };
  }
  if (slot.startTime >= slot.endTime) {
    return {
      valid: false,
      blockingError: `Start time (${slot.startTime}) must be earlier than end time (${slot.endTime}).`,
      warnings,
    };
  }
  return { valid: true, blockingError: null, warnings };
}

export function detectTimetableSlotOverlaps<
  T extends { weekday: string; startTime: string; endTime: string; include?: boolean }
>(slots: T[]): Set<number> {
  const conflictingIndices = new Set<number>();
  for (let i = 0; i < slots.length; i += 1) {
    if (!slots[i].include) continue;
    for (let j = i + 1; j < slots.length; j += 1) {
      if (!slots[j].include) continue;
      if (slots[i].weekday !== slots[j].weekday) continue;
      if (slots[i].startTime < slots[j].endTime && slots[j].startTime < slots[i].endTime) {
        conflictingIndices.add(i);
        conflictingIndices.add(j);
      }
    }
  }
  return conflictingIndices;
}

export function validateSemesterDateRange(start: string, end: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) {
    return "Select both Semester Start and Semester End dates.";
  }
  if (start > end) {
    return "Semester Start Date cannot be later than Semester End Date.";
  }
  return null;
}
