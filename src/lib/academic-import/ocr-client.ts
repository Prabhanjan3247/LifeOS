"use client";

import type { ExtractedTimetableGrid, OcrWordBox } from "@/lib/academic-import/types";

export interface ClientOcrResult {
  extractedText: string;
  words: OcrWordBox[];
  tableGrid?: ExtractedTimetableGrid;
  overallConfidence: number;
  previewObjectUrl: string;
}

interface TesseractLineLike {
  words?: Array<{
    text?: string;
    confidence?: number;
    bbox?: { x0: number; y0: number; x1: number; y1: number };
  }>;
}

interface TesseractParagraphLike {
  lines?: TesseractLineLike[];
}

interface TesseractBlockLike {
  paragraphs?: TesseractParagraphLike[];
}

/**
 * Extracts flat word bounding boxes from Tesseract.js v7 `Page` (`blocks -> paragraphs -> lines -> words`),
 * with TSV / legacy `words` fallback so spatial layout reconstruction always receives real boxes.
 */
export function extractWordsFromTesseractData(
  data: unknown,
  offsetX: number = 0,
  offsetY: number = 0
): OcrWordBox[] {
  if (!data || typeof data !== "object") return [];
  const page = data as {
    words?: Array<{
      text?: string;
      confidence?: number;
      bbox?: { x0: number; y0: number; x1: number; y1: number };
    }>;
    blocks?: TesseractBlockLike[] | null;
    tsv?: string | null;
  };

  const out: OcrWordBox[] = [];

  if (Array.isArray(page.blocks)) {
    for (const block of page.blocks) {
      for (const para of block.paragraphs ?? []) {
        for (const line of para.lines ?? []) {
          for (const w of line.words ?? []) {
            const txt = (w.text ?? "").trim();
            if (!txt) continue;
            const b = w.bbox ?? { x0: 0, y0: 0, x1: 0, y1: 0 };
            out.push({
              text: txt,
              confidence: Number.isFinite(w.confidence) ? Number(w.confidence) : 85,
              bbox: {
                x0: b.x0 + offsetX,
                y0: b.y0 + offsetY,
                x1: b.x1 + offsetX,
                y1: b.y1 + offsetY,
              },
            });
          }
        }
      }
    }
  }

  if (out.length === 0 && Array.isArray(page.words)) {
    for (const w of page.words) {
      const txt = (w.text ?? "").trim();
      if (!txt) continue;
      const b = w.bbox ?? { x0: 0, y0: 0, x1: 0, y1: 0 };
      out.push({
        text: txt,
        confidence: Number.isFinite(w.confidence) ? Number(w.confidence) : 85,
        bbox: {
          x0: b.x0 + offsetX,
          y0: b.y0 + offsetY,
          x1: b.x1 + offsetX,
          y1: b.y1 + offsetY,
        },
      });
    }
  }

  // TSV fallback if blocks & words were empty
  if (out.length === 0 && typeof page.tsv === "string" && page.tsv.trim()) {
    const lines = page.tsv.split(/\r?\n/).slice(1);
    for (const row of lines) {
      const cols = row.split("\t");
      if (cols.length < 12) continue;
      const level = Number(cols[0]);
      const left = Number(cols[6]);
      const top = Number(cols[7]);
      const width = Number(cols[8]);
      const height = Number(cols[9]);
      const conf = Number(cols[10]);
      const text = cols.slice(11).join("\t").trim();
      if (level !== 5 || !text || !Number.isFinite(left)) continue;
      out.push({
        text,
        confidence: Number.isFinite(conf) && conf >= 0 ? conf : 80,
        bbox: {
          x0: left + offsetX,
          y0: top + offsetY,
          x1: left + width + offsetX,
          y1: top + height + offsetY,
        },
      });
    }
  }

  return out;
}

/**
 * Detects portal chrome boundaries only when dark/blue navigation bars or portal headers exist,
 * avoiding blind top-cropping on tight screenshots that begin directly at the time-slot header row.
 */
function detectContentCropRect(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  stripPortalChrome: boolean
): { x: number; y: number; w: number; h: number } {
  if (!stripPortalChrome || width < 200 || height < 200) {
    return { x: 0, y: 0, w: width, h: height };
  }

  const img = ctx.getImageData(0, 0, width, height).data;
  let cropLeft = 0;

  // Detect PESU dark-blue/navy navigation sidebar on left (~10%..22% width)
  const maxSidebarScanX = Math.round(width * 0.28);
  let sidebarEnd = 0;
  let inSidebar = false;
  for (let x = 0; x < maxSidebarScanX; x += 2) {
    let darkBlueCount = 0;
    let samples = 0;
    for (let y = Math.round(height * 0.15); y < Math.round(height * 0.9); y += 6) {
      const idx = (y * width + x) * 4;
      const r = img[idx];
      const g = img[idx + 1];
      const b = img[idx + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum < 145 || (b > r + 25 && b > 80 && r < 95)) {
        darkBlueCount += 1;
      }
      samples += 1;
    }
    const ratio = samples > 0 ? darkBlueCount / samples : 0;
    if (ratio >= 0.55) {
      inSidebar = true;
      sidebarEnd = x + 2;
    } else if (inSidebar && x > Math.round(width * 0.08)) {
      break;
    }
  }
  if (sidebarEnd > Math.round(width * 0.07) && sidebarEnd < Math.round(width * 0.28)) {
    cropLeft = sidebarEnd;
  }

  // Only strip top chrome if top ~5-7% ends with a clear horizontal divider bar AND table still lies below
  let cropTop = 0;
  const maxTopScanY = Math.round(height * 0.085);
  for (let y = Math.round(height * 0.03); y < maxTopScanY; y += 1) {
    let borderPixels = 0;
    let total = 0;
    for (let x = cropLeft + 10; x < width - 10; x += 4) {
      const idx = (y * width + x) * 4;
      const lum = 0.299 * img[idx] + 0.587 * img[idx + 1] + 0.114 * img[idx + 2];
      if (lum < 215 && lum > 110) borderPixels += 1;
      total += 1;
    }
    if (total > 0 && borderPixels / total > 0.72) {
      cropTop = y + 2;
    }
  }

  return {
    x: cropLeft,
    y: cropTop,
    w: Math.max(40, width - cropLeft),
    h: Math.max(40, height - cropTop),
  };
}

function clusterAxisLines(indices: number[], minGap: number = 8): number[] {
  if (indices.length === 0) return [];
  const clusters: number[] = [];
  let sum = indices[0];
  let count = 1;
  let last = indices[0];
  for (let i = 1; i < indices.length; i += 1) {
    if (indices[i] - last <= minGap) {
      sum += indices[i];
      count += 1;
    } else {
      clusters.push(Math.round(sum / count));
      sum = indices[i];
      count = 1;
    }
    last = indices[i];
  }
  clusters.push(Math.round(sum / count));
  return clusters;
}

/**
 * Detects an HTML/portal grid table (`hLines` rows, `vLines` columns) on a luminance-normalized canvas.
 */
function detectTableGridLines(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): { hLines: number[]; vLines: number[] } | null {
  const data = ctx.getImageData(0, 0, width, height).data;

  // Estimate dominant table background luminance (typically ~245..255 white/off-white)
  const rawHLines: number[] = [];
  const scanXStart = Math.round(width * 0.05);
  const scanXEnd = Math.round(width * 0.95);
  const spanX = Math.max(1, scanXEnd - scanXStart);

  for (let y = 4; y < height - 4; y += 1) {
    let linePixels = 0;
    let brightPixels = 0;
    for (let x = scanXStart; x < scanXEnd; x += 2) {
      const idx = (y * width + x) * 4;
      const lum = Math.round(0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]);
      if (lum <= 247 && lum >= 70) linePixels += 1;
      if (lum > 247) brightPixels += 1;
    }
    const samples = Math.ceil(spanX / 2);
    // Horizontal table rules span most of the table width uniformly without large pure-white breaks
    if (linePixels / samples >= 0.54 && brightPixels / samples <= 0.4) {
      rawHLines.push(y);
    }
  }

  const hLines = clusterAxisLines(rawHLines, 10);
  if (hLines.length < 4) return null;

  const yTop = hLines[0];
  const yBot = hLines[hLines.length - 1];
  const tableH = yBot - yTop;
  if (tableH < height * 0.25) return null;

  const rawVLines: number[] = [];
  for (let x = 2; x < width - 2; x += 1) {
    let linePixels = 0;
    let samples = 0;
    for (let y = yTop + 4; y < yBot - 4; y += 2) {
      const idx = (y * width + x) * 4;
      const lum = Math.round(0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]);
      if (lum <= 247 && lum >= 70) linePixels += 1;
      samples += 1;
    }
    if (samples > 0 && linePixels / samples >= 0.52) {
      rawVLines.push(x);
    }
  }

  let vLines = clusterAxisLines(rawVLines, 8);
  // Ensure outer left/right edges exist cleanly
  if (vLines.length > 0 && vLines[0] > 40) {
    vLines = [0, ...vLines];
  }
  if (vLines.length > 0 && width - vLines[vLines.length - 1] > 40) {
    vLines = [...vLines, width];
  }

  if (vLines.length < 4) return null;
  return { hLines, vLines };
}

function measureCellInkRatio(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  w: number,
  h: number
): number {
  if (w <= 4 || h <= 4) return 0;
  const img = ctx.getImageData(x0, y0, w, h).data;
  let ink = 0;
  const total = w * h;
  for (let i = 0; i < img.length; i += 4) {
    if (img[i] < 195) ink += 1;
  }
  return total > 0 ? ink / total : 0;
}

function renderCroppedRegionCanvas(
  srcCanvas: HTMLCanvasElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  upscaleFactor: number = 2.2
): HTMLCanvasElement {
  const pad = 20;
  const targetW = Math.max(48, Math.round(sw * upscaleFactor) + pad * 2);
  const targetH = Math.max(36, Math.round(sh * upscaleFactor) + pad * 2);
  const c = document.createElement("canvas");
  c.width = targetW;
  c.height = targetH;
  const cctx = c.getContext("2d");
  if (!cctx) return srcCanvas;
  cctx.fillStyle = "#FFFFFF";
  cctx.fillRect(0, 0, targetW, targetH);
  cctx.imageSmoothingEnabled = true;
  cctx.imageSmoothingQuality = "high";
  cctx.drawImage(
    srcCanvas,
    sx + 2,
    sy + 2,
    Math.max(1, sw - 4),
    Math.max(1, sh - 4),
    pad,
    pad,
    Math.round(sw * upscaleFactor),
    Math.round(sh * upscaleFactor)
  );
  return c;
}

/**
 * Performs browser-side canvas preprocessing:
 * - Smart chrome removal (blue portal sidebar & top bar only when present; preserves cropped tables)
 * - Detects table borders on un-stretched pixels BEFORE contrast washout
 * - Upscales low-resolution screenshots (>= 2200px wide) and sharpens blue/gray portal text
 */
async function preprocessImageToCanvas(
  file: File,
  stripPortalBanner: boolean
): Promise<{
  ocrCanvas: HTMLCanvasElement;
  gridLines: { hLines: number[]; vLines: number[] } | null;
} | null> {
  if (typeof document === "undefined" || typeof createImageBitmap === "undefined") {
    return null;
  }
  try {
    const bitmap = await createImageBitmap(file);
    const rawCanvas = document.createElement("canvas");
    rawCanvas.width = bitmap.width;
    rawCanvas.height = bitmap.height;
    const rawCtx = rawCanvas.getContext("2d");
    if (!rawCtx) return null;
    rawCtx.drawImage(bitmap, 0, 0);

    const rect = detectContentCropRect(rawCtx, bitmap.width, bitmap.height, stripPortalBanner);
    const scale =
      rect.w < 2200 ? Math.min(2.6, Math.max(1.35, 2200 / rect.w)) : 1;

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(rect.w * scale);
    canvas.height = Math.round(rect.h * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(rawCanvas, rect.x, rect.y, rect.w, rect.h, 0, 0, canvas.width, canvas.height);

    // Detect crisp HTML/canvas grid borders BEFORE high-contrast normalization washes out light grey borders
    const gridLines = detectTableGridLines(ctx, canvas.width, canvas.height);

    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      let lum = 0.299 * r + 0.587 * g + 0.114 * b;
      // Darken light-blue university link/faculty text so Tesseract reads it as crisp dark ink
      if (b > r + 16 && b > 75 && lum < 225) {
        lum *= 0.68;
      }
      const stretched =
        lum > 240
          ? 255
          : Math.max(0, Math.min(255, (lum - 165) * 1.42 + 120));
      d[i] = stretched;
      d[i + 1] = stretched;
      d[i + 2] = stretched;
    }
    ctx.putImageData(imgData, 0, 0);
    return { ocrCanvas: canvas, gridLines };
  } catch {
    return null;
  }
}

export async function runOnDeviceAcademicOcr(
  file: File,
  options?: { stripPortalBanner?: boolean }
): Promise<ClientOcrResult> {
  const previewObjectUrl = URL.createObjectURL(file);

  // Text / CSV / ICS files require zero OCR — read directly in-browser
  if (
    file.type.startsWith("text/") ||
    /\.(csv|ics|txt|tsv)$/i.test(file.name)
  ) {
    const text = await file.text();
    return {
      extractedText: text,
      words: [],
      overallConfidence: 99,
      previewObjectUrl,
    };
  }

  // PDF text-layer lightweight extractor fallback if PDF contains ASCII text streams
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    const buf = new Uint8Array(await file.arrayBuffer());
    const decoded = new TextDecoder("latin1").decode(buf);
    const printableMatches = decoded.match(/[A-Za-z0-9:/.,\-() \t]{5,}/g) ?? [];
    const cleaned = printableMatches
      .filter((s) => !/^(?:obj|endobj|stream|endstream|xref|trailer)$/i.test(s.trim()))
      .join("\n");
    return {
      extractedText: cleaned,
      words: [],
      overallConfidence: cleaned.length > 40 ? 75 : 35,
      previewObjectUrl,
    };
  }

  const pre = await preprocessImageToCanvas(
    file,
    options?.stripPortalBanner !== false
  );
  const processedCanvas = pre?.ocrCanvas ?? null;

  const Tesseract = await import("tesseract.js");
  const worker = await Tesseract.createWorker("eng");

  try {
    const targetInput: HTMLCanvasElement | File = processedCanvas ?? file;
    const processedCtx = processedCanvas?.getContext("2d") ?? null;
    const gridLines = pre?.gridLines ?? null;

    // Path A: Spatial Bordered Table OCR (per-header & per-cell high-res recognition)
    if (processedCanvas && processedCtx && gridLines && gridLines.hLines.length >= 4 && gridLines.vLines.length >= 4) {
      const { hLines, vLines } = gridLines;
      const allWords: OcrWordBox[] = [];
      const confidences: number[] = [];
      const textParts: string[] = [];

      // 1. Metadata strip above table (Batch, Class Name : Sem-5, Section : Section B, Time Table)
      if (hLines[0] > 28) {
        const metaCanvas = renderCroppedRegionCanvas(
          processedCanvas,
          0,
          0,
          processedCanvas.width,
          hLines[0],
          1.4
        );
        const metaRes = await worker.recognize(metaCanvas, {}, { blocks: true, text: true });
        const metaTxt = (metaRes.data?.text || "").trim();
        if (metaTxt) textParts.push(metaTxt);
        if (Number.isFinite(metaRes.data?.confidence)) {
          confidences.push(Number(metaRes.data.confidence));
        }
        allWords.push(...extractWordsFromTesseractData(metaRes.data, 0, 0));
      }

      // 2. Column headers from row 0 (hLines[0] .. hLines[1])
      const headers: string[] = [];
      const colWidths = vLines.slice(1).map((x1, idx) => x1 - vLines[idx]);
      const medianColW = [...colWidths].sort((a, b) => a - b)[Math.floor(colWidths.length / 2)] || 160;
      const isNarrowBreakCol: boolean[] = colWidths.map((w, idx) => idx > 0 && w < medianColW * 0.48);

      for (let c = 0; c < vLines.length - 1; c += 1) {
        const x0 = vLines[c];
        const x1 = vLines[c + 1];
        const y0 = hLines[0];
        const y1 = hLines[1];
        const cw = x1 - x0;
        const ch = y1 - y0;

        if (isNarrowBreakCol[c] || measureCellInkRatio(processedCtx, x0 + 2, y0 + 2, cw - 4, ch - 4) < 0.002) {
          headers.push(isNarrowBreakCol[c] ? "Break" : "");
          continue;
        }

        const hdrCanvas = renderCroppedRegionCanvas(processedCanvas, x0, y0, cw, ch, 2.0);
        const hdrRes = await worker.recognize(hdrCanvas, {}, { blocks: true, text: true });
        const hdrTxt = (hdrRes.data?.text || "").replace(/\s+/g, " ").trim();
        headers.push(hdrTxt);
        allWords.push(...extractWordsFromTesseractData(hdrRes.data, x0, y0));
      }

      // If row 0 contains time ranges in >= 2 columns, extract every cell cleanly row by row!
      const headerTimeCount = headers.filter((h) => /\d{1,2}[:.]\d{2}/.test(h)).length;
      if (headerTimeCount >= 2) {
        const gridRows: Array<{ weekday: string; cells: string[] }> = [];
        for (let r = 1; r < hLines.length - 1; r += 1) {
          const y0 = hLines[r];
          const y1 = hLines[r + 1];
          const rh = y1 - y0;
          if (rh < 20) continue;

          // Column 0: Weekday label
          const dayCanvas = renderCroppedRegionCanvas(
            processedCanvas,
            vLines[0],
            y0,
            vLines[1] - vLines[0],
            rh,
            2.0
          );
          const dayRes = await worker.recognize(dayCanvas, {}, { blocks: true, text: true });
          const weekdayText = (dayRes.data?.text || "").replace(/\s+/g, " ").trim();
          allWords.push(...extractWordsFromTesseractData(dayRes.data, vLines[0], y0));

          const rowCells: string[] = [];
          for (let c = 1; c < vLines.length - 1; c += 1) {
            const x0 = vLines[c];
            const cw = vLines[c + 1] - x0;
            if (isNarrowBreakCol[c]) {
              rowCells.push("Break");
              continue;
            }
            const ink = measureCellInkRatio(processedCtx, x0 + 3, y0 + 3, cw - 6, rh - 6);
            if (ink < 0.003) {
              rowCells.push("");
              continue;
            }
            const cellCanvas = renderCroppedRegionCanvas(processedCanvas, x0, y0, cw, rh, 1.85);
            const cellRes = await worker.recognize(cellCanvas, {}, { blocks: true, text: true });
            const cellTxt = (cellRes.data?.text || "").replace(/\s+/g, " ").trim();
            if (Number.isFinite(cellRes.data?.confidence)) {
              confidences.push(Number(cellRes.data.confidence));
            }
            rowCells.push(cellTxt);
            allWords.push(...extractWordsFromTesseractData(cellRes.data, x0, y0));
          }

          if (weekdayText || rowCells.some(Boolean)) {
            gridRows.push({ weekday: weekdayText, cells: rowCells });
          }
        }

        if (gridRows.length > 0) {
          const tableLines = [
            ["Day", ...headers.slice(1)].join(" | "),
            ...gridRows.map((row) => [row.weekday, ...row.cells].join(" | ")),
          ];
          const avgConf =
            confidences.length > 0
              ? Math.round(confidences.reduce((a, b) => a + b, 0) / confidences.length)
              : 84;
          return {
            extractedText: [...textParts, ...tableLines].filter(Boolean).join("\n"),
            words: allWords,
            tableGrid: {
              headers: headers.slice(1),
              rows: gridRows,
            },
            overallConfidence: avgConf,
            previewObjectUrl,
          };
        }
      }
    }

    // Path B: Full-image spatial OCR with `blocks: true` & `tsv: true` (always emits word bounding boxes!)
    const result = await worker.recognize(targetInput, {}, { blocks: true, text: true, tsv: true });
    const rawWords = extractWordsFromTesseractData(result.data);

    return {
      extractedText: result.data?.text || "",
      words: rawWords,
      overallConfidence: Math.round(result.data?.confidence ?? 75),
      previewObjectUrl,
    };
  } finally {
    await worker.terminate();
  }
}
