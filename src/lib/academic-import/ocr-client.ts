"use client";

import type { OcrWordBox } from "@/lib/academic-import/types";

export interface ClientOcrResult {
  extractedText: string;
  words: OcrWordBox[];
  overallConfidence: number;
  previewObjectUrl: string;
}

/**
 * Performs browser-side canvas preprocessing:
 * - Upscales low-resolution screenshots (>= 1400px wide)
 * - Optionally strips the top ~11% portal banner containing university logo / student profile header
 * - Applies gentle grayscale contrast normalization for sharper OCR
 */
async function preprocessImageForOcr(
  file: File,
  stripPortalBanner: boolean
): Promise<Blob> {
  if (typeof document === "undefined" || typeof createImageBitmap === "undefined") {
    return file;
  }
  try {
    const bitmap = await createImageBitmap(file);
    const cropTopPx = stripPortalBanner ? Math.round(bitmap.height * 0.1) : 0;
    const srcHeight = Math.max(10, bitmap.height - cropTopPx);
    const scale = bitmap.width < 1200 ? Math.min(2, 1400 / bitmap.width) : 1;

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(srcHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(
      bitmap,
      0,
      cropTopPx,
      bitmap.width,
      srcHeight,
      0,
      0,
      canvas.width,
      canvas.height
    );

    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      // Mild contrast stretch for sharp text on clean white portal tables
      const stretched = Math.max(0, Math.min(255, (lum - 128) * 1.18 + 132));
      d[i] = stretched;
      d[i + 1] = stretched;
      d[i + 2] = stretched;
    }
    ctx.putImageData(imgData, 0, 0);

    return await new Promise<Blob>((resolve) =>
      canvas.toBlob((blob) => resolve(blob || file), "image/png", 0.95)
    );
  } catch {
    return file;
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

  // On-device image OCR via tesseract.js
  const processedBlob = await preprocessImageForOcr(
    file,
    options?.stripPortalBanner !== false
  );

  const Tesseract = await import("tesseract.js");
  const result = await Tesseract.recognize(processedBlob, "eng");
  const rawWords = (
    (result.data as unknown as {
      words?: Array<{
        text: string;
        confidence: number;
        bbox: { x0: number; y0: number; x1: number; y1: number };
      }>;
    })?.words ?? []
  ).map((w) => ({
    text: w.text,
    confidence: w.confidence ?? 80,
    bbox: w.bbox ?? { x0: 0, y0: 0, x1: 0, y1: 0 },
  }));

  return {
    extractedText: result.data?.text || "",
    words: rawWords,
    overallConfidence: Math.round(result.data?.confidence ?? 70),
    previewObjectUrl,
  };
}
