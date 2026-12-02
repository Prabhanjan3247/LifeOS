import {
  classifyAcademicDocument,
  normalizeCourseCode,
} from "@/lib/academic-import/classify";
import { parseMyCoursesDocument } from "@/lib/academic-import/courses-parser";
import { parseMyAttendanceDocument } from "@/lib/academic-import/attendance-parser";
import { parseExamTimetableDocument } from "@/lib/academic-import/exam-parser";
import { parseResultsDocument } from "@/lib/academic-import/results-parser";
import {
  applyElectiveFiltering,
  buildTimetableColumnsMeta,
  parseTimetableDocument,
} from "@/lib/academic-import/timetable-parser";
import type {
  AcademicImportInputDocument,
  AcademicImportPreviewResponse,
  ParsedAttendanceItem,
  ParsedCourseItem,
  ParsedDocumentPreview,
  ParsedExamItem,
  ParsedResultItem,
  ParsedTimetableSlot,
  TimetableGridColumnMeta,
} from "@/lib/academic-import/types";
import { toDateTimeLocalInput, zonedDateTimeToUtcIso } from "@/lib/utils";
import { deterministicUuidFromSeed } from "@/lib/data/timetable";
import type {
  Assessment,
  CalendarEvent,
  Course,
  CourseAttendanceSnapshot,
  Semester,
} from "@/types/lifeos";

export interface ExistingAcademicContext {
  targetSemesterId: string;
  semesters: Semester[];
  courses: Course[];
  assessments: Assessment[];
  attendanceSnapshots: CourseAttendanceSnapshot[];
  calendarEvents: CalendarEvent[];
}

export function buildAcademicImportPreview(
  inputs: AcademicImportInputDocument[],
  ctx: ExistingAcademicContext
): AcademicImportPreviewResponse {
  // 1. Classify every uploaded document first (regardless of upload order!)
  const classifiedDocs = inputs.map((doc) => {
    const classification = classifyAcademicDocument(doc.extractedText, doc.fileName);
    if (doc.forcedDocType && doc.forcedDocType !== "unknown") {
      classification.docType = doc.forcedDocType;
    }
    return { doc, classification };
  });

  const detectedSemesterNumbers = classifiedDocs
    .map((d) => d.classification.semesterNumber)
    .filter((n): n is number => n !== null);
  const targetSemesterObj =
    ctx.semesters.find((s) => s.id === ctx.targetSemesterId) ??
    ctx.semesters.find((s) => s.is_current) ??
    ctx.semesters[0];

  const resolvedSemesterNumber =
    detectedSemesterNumbers[0] ?? targetSemesterObj?.term_number ?? null;
  const resolvedSemesterLabel =
    resolvedSemesterNumber !== null
      ? `Semester ${resolvedSemesterNumber}`
      : targetSemesterObj?.name ?? "Target Semester";
  const detectedSemesterNumber = detectedSemesterNumbers[0] ?? null;
  const targetSemesterNumber = targetSemesterObj?.term_number ?? null;
  const targetSemesterMismatch = Boolean(
    detectedSemesterNumber !== null &&
      targetSemesterNumber !== null &&
      detectedSemesterNumber !== targetSemesterNumber
  );

  const semCourses = ctx.courses.filter((c) => c.semester_id === ctx.targetSemesterId);

  // 2. Process My Courses documents FIRST so Timetable, Attendance & Results resolve against them
  const courseMap = new Map<string, ParsedCourseItem>();
  const docPreviewsMap = new Map<string, ParsedDocumentPreview>();

  for (const { doc, classification } of classifiedDocs) {
    if (classification.docType !== "my_courses") continue;
    const parsed = parseMyCoursesDocument(classification.sanitizedText);

    const enrichedCourses = parsed.courses.map((item) => {
      const existing = semCourses.find(
        (c) => normalizeCourseCode(c.code) === normalizeCourseCode(item.courseCode)
      );
      const enriched: ParsedCourseItem = {
        ...item,
        credits: item.credits ?? existing?.credits ?? null,
        creditsMissing: item.credits === null && existing?.credits === undefined,
        existingCourseId: existing?.id ?? null,
        diffStatus: existing
          ? existing.title === item.courseTitle &&
            (existing.course_type || "CC") === item.courseType
            ? "unchanged"
            : "updated"
          : "new",
      };
      courseMap.set(normalizeCourseCode(item.courseCode), enriched);
      return enriched;
    });

    docPreviewsMap.set(doc.fileId, {
      fileId: doc.fileId,
      fileName: doc.fileName,
      classification,
      courses: enrichedCourses,
      timetableSlots: [],
      attendance: [],
      results: [],
      exams: [],
      warnings: parsed.warnings,
    });
  }

  // Combined enrolled course lookup: newly parsed My Courses + existing semester courses
  const enrolledPool: Array<{ id?: string | null; code: string; title: string; courseType?: string }> = [
    ...Array.from(courseMap.values()).map((c) => ({
      id: c.existingCourseId ?? null,
      code: c.courseCode,
      title: c.courseTitle,
      courseType: c.courseType,
    })),
    ...semCourses
      .filter((c) => !courseMap.has(normalizeCourseCode(c.code)))
      .map((c) => ({ id: c.id, code: c.code, title: c.title, courseType: c.course_type })),
  ];

  // Existing imported timetable events for diff comparison
  const existingImportedEvents = ctx.calendarEvents.filter(
    (e) => e.source === "smart_import" && e.timetable_slot_key && !e.is_cancelled
  );
  const existingSlotByKey = new Map<string, CalendarEvent>();
  for (const ev of existingImportedEvents) {
    if (ev.timetable_slot_key && !existingSlotByKey.has(ev.timetable_slot_key)) {
      existingSlotByKey.set(ev.timetable_slot_key, ev);
    }
  }

  // 3. Parse Timetable, Attendance, Results & Exams using the resolved enrolled course list
  const allTimetableSlots = new Map<string, ParsedTimetableSlot>();
  let combinedTimetableColumns: TimetableGridColumnMeta[] = [];
  const allAttendance = new Map<string, ParsedAttendanceItem>();
  const allResults: ParsedResultItem[] = [];
  const allExams: ParsedExamItem[] = [];
  let hasFullTimetableUpload = false;

  for (const { doc, classification } of classifiedDocs) {
    if (classification.docType === "my_courses") continue;

    if (classification.docType === "timetable") {
      if (!doc.isCroppedHint) hasFullTimetableUpload = true;
      const parsed = parseTimetableDocument({
        rawText: classification.sanitizedText,
        words: doc.words,
        tableGrid: doc.tableGrid,
        enrolledCourses: enrolledPool,
        semesterNumber: resolvedSemesterNumber ?? classification.semesterNumber,
        defaultRoom: classification.room,
      });
      if (parsed.columnsMeta.length > combinedTimetableColumns.length) {
        combinedTimetableColumns = parsed.columnsMeta;
      }

      const diffedSlots = parsed.slots.map((slot) => {
        const primary = slot.candidates.find((c) => c.selectedForSchedule);
        const existingEv = existingSlotByKey.get(slot.slotKey);
        let diffStatus = slot.diffStatus;
        if (primary) {
          if (!existingEv) {
            diffStatus = "new";
          } else if (
            normalizeCourseCode(existingEv.course_code || "") ===
            normalizeCourseCode(primary.courseCode)
          ) {
            diffStatus = "unchanged";
          } else {
            diffStatus = "changed";
          }
        }
        const enriched: ParsedTimetableSlot = { ...slot, diffStatus };
        allTimetableSlots.set(slot.slotKey, enriched);
        return enriched;
      });

      docPreviewsMap.set(doc.fileId, {
        fileId: doc.fileId,
        fileName: doc.fileName,
        classification,
        courses: [],
        timetableSlots: diffedSlots,
        attendance: [],
        results: [],
        exams: [],
        warnings: parsed.warnings,
      });
    } else if (classification.docType === "my_attendance") {
      const effectiveDate =
        doc.screenshotDateHint || new Date().toISOString().slice(0, 10);
      const parsed = parseMyAttendanceDocument(
        classification.sanitizedText,
        effectiveDate
      );

      const diffedAttendance = parsed.records.map((rec) => {
        const matched = enrolledPool.find(
          (c) => normalizeCourseCode(c.code) === normalizeCourseCode(rec.courseCode)
        );
        const prevSnap = matched?.id
          ? [...ctx.attendanceSnapshots]
              .filter((s) => s.course_id === matched.id)
              .sort((a, b) => b.effective_date.localeCompare(a.effective_date))[0]
          : undefined;

        const rowWarnings = [...rec.warnings];
        let diffStatus: ParsedAttendanceItem["diffStatus"] = matched ? "new" : "unmatched";

        if (!matched) {
          rowWarnings.push("Course not found in target semester — verify course code or import My Courses first.");
        } else if (prevSnap) {
          if (rec.conducted < prevSnap.conducted_classes) {
            diffStatus = "older_or_reduced";
            rowWarnings.push(
              `Conducted count (${rec.conducted}) is lower than existing snapshot (${prevSnap.conducted_classes}) — older screenshot? Confirm before overwriting.`
            );
          } else if (
            rec.attended === prevSnap.attended_classes &&
            rec.conducted === prevSnap.conducted_classes
          ) {
            diffStatus = "unchanged";
          } else {
            diffStatus = "updated";
          }
        }

        const enriched: ParsedAttendanceItem = {
          ...rec,
          matchedCourseId: matched?.id ?? null,
          previousAttended: prevSnap?.attended_classes ?? null,
          previousConducted: prevSnap?.conducted_classes ?? null,
          diffStatus,
          warnings: Array.from(new Set(rowWarnings)),
        };
        allAttendance.set(normalizeCourseCode(rec.courseCode), enriched);
        return enriched;
      });

      docPreviewsMap.set(doc.fileId, {
        fileId: doc.fileId,
        fileName: doc.fileName,
        classification,
        courses: [],
        timetableSlots: [],
        attendance: diffedAttendance,
        results: [],
        exams: [],
        warnings: parsed.warnings,
      });
    } else if (classification.docType === "results") {
      const parsed = parseResultsDocument(
        classification.sanitizedText,
        classification.resultSource
      );

      const diffedResults = parsed.results.map((resItem) => {
        const matched = enrolledPool.find(
          (c) => normalizeCourseCode(c.code) === normalizeCourseCode(resItem.courseCode)
        );
        const existingAss = matched?.id
          ? ctx.assessments.find(
              (a) =>
                a.course_id === matched.id &&
                a.title.toLowerCase().includes(resItem.assessmentLabel.toLowerCase())
            )
          : undefined;

        let diffStatus: ParsedResultItem["diffStatus"] = "new";
        const rowWarnings = [...resItem.warnings];

        if (resItem.status === "placeholder" || resItem.status === "unavailable") {
          diffStatus = "skipped_placeholder";
        } else if (existingAss) {
          if (
            resItem.resultSource === "provisional" &&
            existingAss.result_status === "published" &&
            existingAss.obtained_marks !== null
          ) {
            diffStatus = "conflict_final_protection";
            rowWarnings.push(
              `Confirmed final mark (${existingAss.obtained_marks}/${existingAss.max_marks}) already exists — provisional data will not overwrite unless confirmed.`
            );
          } else if (existingAss.obtained_marks === resItem.obtainedMarks) {
            diffStatus = "unchanged";
          } else {
            diffStatus = "updated";
          }
        }

        const enriched: ParsedResultItem = {
          ...resItem,
          matchedCourseId: matched?.id ?? null,
          diffStatus,
          warnings: Array.from(new Set(rowWarnings)),
        };
        allResults.push(enriched);
        return enriched;
      });

      docPreviewsMap.set(doc.fileId, {
        fileId: doc.fileId,
        fileName: doc.fileName,
        classification,
        courses: [],
        timetableSlots: [],
        attendance: [],
        results: diffedResults,
        exams: [],
        warnings: [
          ...parsed.warnings,
          ...(!classification.resultSourceExplicit
            ? ["Results document does not clearly state Final or Provisional — please confirm result classification."]
            : []),
        ],
      });
    } else if (classification.docType === "exam_timetable") {
      const parsed = parseExamTimetableDocument(classification.sanitizedText);
      const diffedExams = parsed.exams.map((ex) => {
        const alreadyExists = Boolean(
          ex.examDate &&
            ctx.calendarEvents.some(
              (ev) =>
                ev.category === "exam" &&
                normalizeCourseCode(ev.course_code || ev.title) ===
                  normalizeCourseCode(ex.courseCode) &&
                ev.start_at.slice(0, 10) === ex.examDate
            )
        );
        const enriched: ParsedExamItem = {
          ...ex,
          diffStatus: ex.ambiguousDate
            ? "needs_date_clarification"
            : alreadyExists
              ? "existing"
              : "new",
        };
        allExams.push(enriched);
        return enriched;
      });

      docPreviewsMap.set(doc.fileId, {
        fileId: doc.fileId,
        fileName: doc.fileName,
        classification,
        courses: [],
        timetableSlots: [],
        attendance: [],
        results: [],
        exams: diffedExams,
        warnings: parsed.warnings,
      });
    } else {
      docPreviewsMap.set(doc.fileId, {
        fileId: doc.fileId,
        fileName: doc.fileName,
        classification,
        courses: [],
        timetableSlots: [],
        attendance: [],
        results: [],
        exams: [],
        warnings: [
          "Could not automatically classify document type. Select the document type manually or use manual entry.",
        ],
      });
    }
  }

  // Re-run elective filter across combined timetable if courses were parsed in same batch
  const finalSlots = applyElectiveFiltering(
    Array.from(allTimetableSlots.values()),
    enrolledPool
  ).map((s) => {
    const existingEv = existingSlotByKey.get(s.slotKey);
    const primary = s.candidates.find((c) => c.selectedForSchedule);
    if (!primary) return { ...s, diffStatus: "unmatched" as const };
    if (!existingEv) return { ...s, diffStatus: "new" as const };

    const sameCode =
      normalizeCourseCode(existingEv.course_code || "") ===
      normalizeCourseCode(primary.courseCode);
    const existingLoc = (existingEv.location || "").trim();
    const proposedLoc = (primary.location || "").trim();
    const existingFacLine = (existingEv.description || "")
      .split("\n")
      .find((l) => l.startsWith("Faculty:"))
      ?.replace("Faculty:", "")
      .trim() || "";
    const proposedFacLine = primary.facultyNames.join(", ").trim();

    if (sameCode && existingLoc === proposedLoc && existingFacLine === proposedFacLine) {
      return { ...s, diffStatus: "unchanged" as const };
    }
    return { ...s, diffStatus: "changed" as const };
  });

  const electiveConflicts = finalSlots
    .filter((s) => s.candidates.some((c) => c.matchStatus === "elective_rejected"))
    .map((s) => {
      const kept = s.candidates.find((c) => c.selectedForSchedule);
      const rejected = s.candidates.filter((c) => c.matchStatus === "elective_rejected");
      return {
        slotKey: s.slotKey,
        weekday: s.weekday,
        slotLabel: s.slotLabel,
        keptCode: kept?.courseCode ?? "",
        rejectedCodes: rejected.map((r) => r.courseCode),
        reason: `Auto-selected enrolled ${kept?.courseCode ?? ""} (${kept?.courseTitle ?? ""}); excluded ${rejected.map((r) => r.courseCode).join(", ")}.`,
      };
    });

  if (combinedTimetableColumns.length === 0 && finalSlots.length > 0) {
    combinedTimetableColumns = buildTimetableColumnsMeta(
      finalSlots.map((s) => ({
        label: s.slotLabel,
        startTime: s.startTime,
        endTime: s.endTime,
      }))
    );
  }

  // Identify potentially removed slots ONLY when a full uncropped timetable was uploaded
  const removedTimetableSlots =
    hasFullTimetableUpload && finalSlots.length > 0
      ? Array.from(existingSlotByKey.entries())
          .filter(([key]) => !allTimetableSlots.has(key))
          .map(([key, ev]) => {
            const timeMatch = key.match(/(\d{2}:\d{2})-(\d{2}:\d{2})/);
            const localDt = toDateTimeLocalInput(ev.start_at, "Asia/Kolkata");
            return {
              slotKey: key,
              title: ev.title,
              weekday:
                ev.recurrence_rule?.replace("WEEKLY:", "") ||
                key.split(":")[1] ||
                "",
              startTime:
                timeMatch?.[1] ||
                (localDt.length >= 16 ? localDt.slice(11, 16) : ""),
            };
          })
      : [];

  const orderedDocPreviews = inputs
    .map((d) => docPreviewsMap.get(d.fileId))
    .filter((d): d is ParsedDocumentPreview => Boolean(d));

  const globalWarnings = Array.from(
    new Set([
      ...(targetSemesterMismatch
        ? [
            `Semester mismatch: screenshots show Semester ${detectedSemesterNumber}, but LifeOS target semester is ${targetSemesterObj?.name ?? `Semester ${targetSemesterNumber}`}. Switch Target Semester or confirm cross-semester import.`,
          ]
        : []),
      ...orderedDocPreviews.flatMap((d) => d.warnings),
      ...finalSlots.flatMap((s) => s.warnings),
      ...Array.from(allAttendance.values()).flatMap((a) => a.warnings),
      ...allResults.flatMap((r) => r.warnings),
      ...allExams.flatMap((e) => e.warnings),
    ])
  );

  const coursesList = Array.from(courseMap.values());
  const attendanceList = Array.from(allAttendance.values());
  const unmatchedTimetableCount = finalSlots.filter(
    (s) => s.diffStatus === "unmatched"
  ).length;
  const classesScheduled = finalSlots.filter((s) =>
    s.candidates.some((c) => c.selectedForSchedule)
  ).length;
  const skippedElectivesCount = finalSlots.reduce(
    (acc, s) =>
      acc + s.candidates.filter((c) => c.matchStatus === "elective_rejected").length,
    0
  );
  const duplicatesCount =
    coursesList.filter((c) => c.diffStatus === "unchanged").length +
    finalSlots.filter((s) => s.diffStatus === "unchanged").length +
    attendanceList.filter((a) => a.diffStatus === "unchanged").length;

  return {
    semesterNumber: resolvedSemesterNumber,
    semesterLabel: resolvedSemesterLabel,
    detectedSemesterNumber,
    targetSemesterNumber,
    targetSemesterMismatch,
    hasEnrolledCoursesContext: enrolledPool.length > 0,
    enrolledCourseCodes: enrolledPool.map((c) => c.code),
    documents: orderedDocPreviews,
    courses: coursesList,
    timetableSlots: finalSlots,
    timetableColumns: combinedTimetableColumns,
    electiveConflicts,
    attendance: attendanceList,
    results: allResults,
    exams: allExams,
    removedTimetableSlots,
    summary: {
      coursesCount: coursesList.length,
      timetableSlotsCount: finalSlots.length,
      classesDetected: finalSlots.length,
      classesScheduled,
      unmatchedTimetableCount,
      electiveConflictsCount: electiveConflicts.length,
      skippedElectivesCount,
      duplicatesCount,
      attendanceCount: attendanceList.length,
      resultsCount: allResults.length,
      examsCount: allExams.length,
      warningsCount: globalWarnings.length,
    },
    warnings: globalWarnings,
  };
}

/**
 * Generates timezone-aware recurring class CalendarEvents bounded between semesterStart and semesterEnd.
 * Never creates indefinitely recurring events.
 */
export function expandWeeklyTimetableEvents(options: {
  userId: string;
  semesterId: string;
  slot: ParsedTimetableSlot;
  courseCode: string;
  courseTitle: string;
  facultyNames: string[];
  location: string;
  semesterStart: string;
  semesterEnd: string;
  timezone: string;
}): CalendarEvent[] {
  const {
    userId,
    semesterId,
    slot,
    courseCode,
    courseTitle,
    facultyNames,
    location,
    semesterStart,
    semesterEnd,
    timezone,
  } = options;

  const startMs = new Date(`${semesterStart}T00:00:00Z`).getTime();
  const endMs = new Date(`${semesterEnd}T23:59:59Z`).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return [];
  }

  const events: CalendarEvent[] = [];
  const oneDayMs = 86_400_000;
  // Cap at 180 days per slot for safety against erroneous dates
  const cappedEndMs = Math.min(endMs, startMs + 180 * oneDayMs);

  for (let t = startMs; t <= cappedEndMs; t += oneDayMs) {
    const dt = new Date(t);
    if (dt.getUTCDay() !== slot.weekdayIndex) continue;
    const ymd = dt.toISOString().slice(0, 10);
    const startAt = zonedDateTimeToUtcIso(ymd, slot.startTime, timezone);
    const endAt = zonedDateTimeToUtcIso(ymd, slot.endTime, timezone);

    events.push({
      id: deterministicUuidFromSeed(`tt|${userId}|${slot.slotKey}|${ymd}`),
      user_id: userId,
      title: `${courseCode} — ${courseTitle}`,
      description: [
        `Imported Class Timetable (${slot.classType ? slot.classType.toUpperCase() : "LECTURE"})`,
        facultyNames.length > 0 ? `Faculty: ${facultyNames.join(", ")}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
      start_at: startAt,
      end_at: endAt,
      all_day: false,
      location: location || "",
      category: /\blab/i.test(courseTitle) ? "study" : "study",
      recurrence_rule: `WEEKLY:${slot.weekday}`,
      source: "smart_import",
      semester_id: semesterId,
      course_code: courseCode,
      timetable_slot_key: slot.slotKey,
      is_cancelled: false,
    });
  }

  return events;
}
