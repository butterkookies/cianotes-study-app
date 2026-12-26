import {
  BlendMode,
  FillRule,
  PDFDocument,
  StandardFonts,
  degrees,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from '@cantoo/pdf-lib';
import {
  INK_PALETTE_LUT,
  UPLOAD_LIMITS,
  type CanonicalInkToken,
  type PageRotation,
  type PaperTemplate,
  type RectPt,
} from '@cianotes/shared-types';
import * as fontkit from 'fontkit';
import { validatePdfUploadBytes } from './security.js';

export const PAPER_BG_IVORY_HEX = '#FAF9F6';
export const PAPER_RULE_DEFAULT_HEX = '#DFDBD2';
export const PAPER_CUE_DEFAULT_HEX = '#D5CFC3';
export const STICKY_FILL_DEFAULT_HEX = '#F5ECCD';
export const STICKY_BORDER_DEFAULT_HEX = '#D5CCB8';
export const STICKY_TAPE_HEX = '#E8DFC0';
export const STICKY_TEXT_HEX = '#23211E';
export const HIGHLIGHTER_EXPORT_OPACITY = 0.42;

const A4_WIDTH_PT = 595.28;
const A4_HEIGHT_PT = 841.89;

export type StickyNoteExportMode = 'inline-expanded' | 'appendix';

export interface Rgb01 {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface ExportStrokePath {
  /** SVG outline path in SurfaceLocal 72-DPI pt (top-left origin). */
  readonly svgPathPt: string;
  /** Canonical palette token resolved via INK_PALETTE_LUT. */
  readonly colorToken: CanonicalInkToken;
  /** Optional opacity override (defaults to 0.42 for highlighters, 1 for pens). */
  readonly opacity?: number;
}

export interface ExportImageOverlay {
  /** Raw PNG or JPEG bytes (GIFs supply pausedFrame / Frame 0 fallback bytes). */
  readonly bytes: Uint8Array;
  readonly mimeType: 'image/png' | 'image/jpeg';
  /** Bounding rect in SurfaceLocal 72-DPI pt (top-left origin). */
  readonly bbox: RectPt;
  readonly opacity?: number;
}

export interface ExportStickyNote {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  /** Position & size in SurfaceLocal 72-DPI pt (top-left origin). */
  readonly bbox: RectPt;
  /** Optional card background override (default: `#F5ECCD`). */
  readonly fillHex?: string;
  /** Optional card border override (default: `#D5CCB8`). */
  readonly borderHex?: string;
  /** Optional sticky-local ink SVG outline paths clipped to the note bbox. */
  readonly localPaths?: readonly ExportStrokePath[];
}

export interface ExportTextBox {
  readonly text: string;
  readonly bbox: RectPt;
  readonly fontSizePt?: number;
  readonly colorToken?: CanonicalInkToken;
}

export interface ExportPageAnnotations {
  /** Chisel Highlighter SVG outline paths (`BlendMode.Multiply`, opacity `0.42`). */
  readonly highlighters?: readonly ExportStrokePath[];
  /** Muji Gel / Fountain Pen vector SVG outline paths (opacity `1`). */
  readonly penPaths?: readonly ExportStrokePath[];
  /** Pre-rendered 300-DPI Graphite Pencil PNG overlays. */
  readonly graphiteOverlays?: readonly ExportImageOverlay[];
  /** Raster images and frozen GIF Frame-0 / pausedFrame PNG/JPEG overlays. */
  readonly imageOverlays?: readonly ExportImageOverlay[];
  /** Plain-text / flattened Markdown text boxes. */
  readonly textBoxes?: readonly ExportTextBox[];
  /** Collapsible sticky notes rendered per `stickyNoteMode`. */
  readonly stickyNotes?: readonly ExportStickyNote[];
}

export type ExportPageSpec =
  | {
      readonly kind: 'pdf';
      readonly pageId: string;
      readonly sourceAssetId: string;
      readonly sourcePageIndex: number;
      readonly pdfRotationDelta?: PageRotation;
      readonly annotations?: ExportPageAnnotations;
    }
  | {
      readonly kind: 'paper';
      readonly pageId: string;
      readonly widthPt: number;
      readonly heightPt: number;
      readonly templateId: PaperTemplate;
      readonly spacingPt?: number;
      readonly annotations?: ExportPageAnnotations;
    };

export interface FlattenedPdfExportInput {
  readonly pages: readonly ExportPageSpec[];
  /** Map of `sourceAssetId` -> raw PDF bytes (validated via `validatePdfUploadBytes`). */
  readonly sourcePdfs?: Readonly<Record<string, Uint8Array>>;
  /** Draw `#FAF9F6` stock background and vector template lines on paper pages (default: true). */
  readonly includePaperBackground?: boolean;
  /** Optional single reusable grain PNG XObject tiled across all paper pages. */
  readonly paperGrainPngBytes?: Uint8Array;
  /** Opacity for the paper grain PNG overlay (default: `0.14`). */
  readonly paperGrainOpacity?: number;
  /** Sticky note layout mode (default: `'inline-expanded'`). */
  readonly stickyNoteMode?: StickyNoteExportMode;
  /** Optional trusted bundled TTF font bytes (subset via `fontkit`). Never pass untrusted fonts. */
  readonly trustedFontBytes?: Uint8Array;
  /** Optional PDF document title metadata. */
  readonly title?: string;
  /** Progress callback receiving integer percent `0..100` and stage label. */
  readonly onProgress?: (percent: number, stage: string) => void;
}

export interface PaperTemplateVectorOptions {
  readonly ruleColorHex?: string;
  readonly cueColorHex?: string;
  readonly spacingPt?: number;
  readonly lineWidthPt?: number;
}

const HEX_COLOR_RE = /^#?([0-9a-fA-F]{6})$/;

/** Converts a 6-digit hex color (`#RRGGBB` or `RRGGBB`) to normalized PDF RGB `0..1`. */
export function parseHexToRgb01(hex: string): Rgb01 {
  const match = HEX_COLOR_RE.exec(hex.trim());
  if (!match || !match[1]) {
    throw new Error(`Invalid 6-digit hex color: "${hex}"`);
  }
  const value = parseInt(match[1], 16);
  return {
    r: ((value >> 16) & 0xff) / 255,
    g: ((value >> 8) & 0xff) / 255,
    b: (value & 0xff) / 255,
  };
}

function toPdfRgb(hex: string) {
  const { r, g, b } = parseHexToRgb01(hex);
  return rgb(r, g, b);
}

function resolveCanonicalHex(token: CanonicalInkToken): string {
  return INK_PALETTE_LUT[token].lightHex;
}

function defaultTemplateSpacingPt(widthPt: number): number {
  if (widthPt <= 450) return 20;
  if (widthPt <= 530) return 21;
  return 24;
}

/**
 * Draws crisp `0.5pt` vector stationery templates (`blank`, `dot`, `grid`,
 * `ruled`, `cornell`, `planner`) onto a PDF page.
 */
export function drawPaperTemplateVector(
  page: PDFPage,
  templateId: PaperTemplate,
  options: PaperTemplateVectorOptions = {},
): void {
  if (templateId === 'blank') {
    return;
  }

  const width = page.getWidth();
  const height = page.getHeight();
  const spacing = options.spacingPt ?? defaultTemplateSpacingPt(width);
  const lineWidth = options.lineWidthPt ?? 0.5;
  const ruleColor = toPdfRgb(options.ruleColorHex ?? PAPER_RULE_DEFAULT_HEX);
  const cueColor = toPdfRgb(options.cueColorHex ?? PAPER_CUE_DEFAULT_HEX);

  if (templateId === 'ruled') {
    const marginX = Math.min(32, width * 0.06);
    const marginTop = Math.min(54, height * 0.08);
    const marginBottom = Math.min(40, height * 0.06);
    for (let yTop = marginTop; yTop <= height - marginBottom; yTop += spacing) {
      const yPdf = height - yTop;
      page.drawLine({
        start: { x: marginX, y: yPdf },
        end: { x: width - marginX, y: yPdf },
        thickness: lineWidth,
        color: ruleColor,
      });
    }
    return;
  }

  if (templateId === 'grid') {
    for (let x = spacing; x < width; x += spacing) {
      page.drawLine({
        start: { x, y: 0 },
        end: { x, y: height },
        thickness: lineWidth,
        color: ruleColor,
      });
    }
    for (let yTop = spacing; yTop < height; yTop += spacing) {
      const yPdf = height - yTop;
      page.drawLine({
        start: { x: 0, y: yPdf },
        end: { x: width, y: yPdf },
        thickness: lineWidth,
        color: ruleColor,
      });
    }
    return;
  }

  if (templateId === 'dot') {
    const dotRadius = 0.75;
    for (let yTop = spacing; yTop < height; yTop += spacing) {
      const yPdf = height - yTop;
      for (let x = spacing; x < width; x += spacing) {
        page.drawCircle({
          x,
          y: yPdf,
          size: dotRadius,
          color: ruleColor,
        });
      }
    }
    return;
  }

  if (templateId === 'cornell') {
    const marginX = Math.min(28, width * 0.05);
    const headerBottomTop = Math.min(60, height * 0.085);
    const summaryTopFromBottom = Math.max(110, height * 0.16);
    const cueX = Math.min(180, width * 0.29);

    const headerY = height - headerBottomTop;
    const summaryY = summaryTopFromBottom;

    // Outer header & summary horizontal rules
    page.drawLine({
      start: { x: marginX, y: headerY },
      end: { x: width - marginX, y: headerY },
      thickness: lineWidth * 1.5,
      color: cueColor,
    });
    page.drawLine({
      start: { x: marginX, y: summaryY },
      end: { x: width - marginX, y: summaryY },
      thickness: lineWidth * 1.5,
      color: cueColor,
    });
    // Left cue column vertical rule
    page.drawLine({
      start: { x: cueX, y: summaryY },
      end: { x: cueX, y: headerY },
      thickness: lineWidth * 1.5,
      color: cueColor,
    });
    // Ruled lines inside main note column
    for (let yTop = headerBottomTop + spacing; yTop < height - summaryTopFromBottom; yTop += spacing) {
      const yPdf = height - yTop;
      page.drawLine({
        start: { x: cueX + 8, y: yPdf },
        end: { x: width - marginX, y: yPdf },
        thickness: lineWidth,
        color: ruleColor,
      });
    }
    return;
  }

  if (templateId === 'planner') {
    const marginX = Math.min(28, width * 0.05);
    const headerTop = Math.min(54, height * 0.075);
    const footerTop = Math.min(36, height * 0.05);
    const midX = width / 2;

    const headerY = height - headerTop;
    const bottomY = footerTop;

    page.drawRectangle({
      x: marginX,
      y: bottomY,
      width: width - marginX * 2,
      height: headerY - bottomY,
      borderColor: cueColor,
      borderWidth: lineWidth * 1.5,
    });
    page.drawLine({
      start: { x: midX, y: bottomY },
      end: { x: midX, y: headerY },
      thickness: lineWidth * 1.5,
      color: cueColor,
    });

    for (let yTop = headerTop + spacing; yTop < height - footerTop; yTop += spacing) {
      const yPdf = height - yTop;
      page.drawLine({
        start: { x: marginX, y: yPdf },
        end: { x: width - marginX, y: yPdf },
        thickness: lineWidth,
        color: ruleColor,
      });
    }
  }
}

function sanitizeTextForFont(text: string, hasCustomUnicodeFont: boolean): string {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\t/g, '  ');
  if (hasCustomUnicodeFont) {
    return normalized;
  }
  return normalized
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2014/g, '--')
    .replace(/\u2013/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/\u2026/g, '...')
    .replace(/[^\n\x20-\x7e\xa0-\xff]/g, '?');
}

function wrapTextLines(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
): string[] {
  if (maxWidth <= 0) {
    return [];
  }
  const paragraphs = text.split('\n');
  const result: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trimEnd();
    if (trimmed.length === 0) {
      result.push('');
      continue;
    }

    const words = trimmed.split(/\s+/);
    let currentLine = '';

    for (const word of words) {
      const candidate = currentLine.length === 0 ? word : `${currentLine} ${word}`;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        currentLine = candidate;
      } else {
        if (currentLine.length > 0) {
          result.push(currentLine);
        }
        if (font.widthOfTextAtSize(word, fontSize) <= maxWidth) {
          currentLine = word;
        } else {
          // Break unusually long tokens character-by-character.
          let chunk = '';
          for (const ch of word) {
            const next = chunk + ch;
            if (chunk.length > 0 && font.widthOfTextAtSize(next, fontSize) > maxWidth) {
              result.push(chunk);
              chunk = ch;
            } else {
              chunk = next;
            }
          }
          currentLine = chunk;
        }
      }
    }

    if (currentLine.length > 0) {
      result.push(currentLine);
    }
  }

  return result;
}

function drawGrainOverlay(
  page: PDFPage,
  grainImage: PDFImage,
  opacity: number,
): void {
  const pageWidth = page.getWidth();
  const pageHeight = page.getHeight();
  const tileW = Math.max(64, grainImage.width);
  const tileH = Math.max(64, grainImage.height);

  for (let yTop = 0; yTop < pageHeight; yTop += tileH) {
    const drawH = Math.min(tileH, pageHeight - yTop);
    const yPdf = pageHeight - yTop - drawH;
    for (let x = 0; x < pageWidth; x += tileW) {
      const drawW = Math.min(tileW, pageWidth - x);
      page.drawImage(grainImage, {
        x,
        y: yPdf,
        width: drawW,
        height: drawH,
        opacity,
      });
    }
  }
}

async function embedOverlayImage(
  outDoc: PDFDocument,
  overlay: ExportImageOverlay,
): Promise<PDFImage> {
  if (overlay.mimeType === 'image/png') {
    return outDoc.embedPng(overlay.bytes);
  }
  return outDoc.embedJpg(overlay.bytes);
}

interface AppendixStickyEntry {
  readonly number: number;
  readonly pageNumber: number;
  readonly note: ExportStickyNote;
}

function drawStickyCardInline(
  page: PDFPage,
  note: ExportStickyNote,
  bodyFont: PDFFont,
  boldFont: PDFFont,
  hasCustomUnicodeFont: boolean,
): void {
  const pageHeight = page.getHeight();
  const cardX = note.bbox.x;
  const cardW = note.bbox.w;
  const cardH = note.bbox.h;
  const cardY = pageHeight - note.bbox.y - cardH;

  page.drawRectangle({
    x: cardX,
    y: cardY,
    width: cardW,
    height: cardH,
    color: toPdfRgb(note.fillHex ?? STICKY_FILL_DEFAULT_HEX),
    borderColor: toPdfRgb(note.borderHex ?? STICKY_BORDER_DEFAULT_HEX),
    borderWidth: 1,
  });

  // Subtle 3pt top washi-tape bar
  page.drawRectangle({
    x: cardX,
    y: cardY + cardH - 3,
    width: cardW,
    height: 3,
    color: toPdfRgb(STICKY_TAPE_HEX),
  });

  const padX = 8;
  const maxTextWidth = Math.max(0, cardW - padX * 2);
  let cursorY = cardY + cardH - 14;
  const minY = cardY + 6;
  const inkColor = toPdfRgb(STICKY_TEXT_HEX);

  const safeTitle = sanitizeTextForFont(note.title.trim(), hasCustomUnicodeFont);
  if (safeTitle.length > 0 && cursorY >= minY) {
    const titleSize = 9;
    const titleLines = wrapTextLines(safeTitle, boldFont, titleSize, maxTextWidth);
    for (const line of titleLines) {
      if (cursorY < minY) break;
      page.drawText(line, {
        x: cardX + padX,
        y: cursorY,
        size: titleSize,
        font: boldFont,
        color: inkColor,
      });
      cursorY -= titleSize + 3;
    }
    cursorY -= 2;
  }

  const safeBody = sanitizeTextForFont(note.body, hasCustomUnicodeFont);
  if (safeBody.length > 0 && cursorY >= minY) {
    const bodySize = 8;
    const bodyLines = wrapTextLines(safeBody, bodyFont, bodySize, maxTextWidth);
    for (const line of bodyLines) {
      if (cursorY < minY) break;
      page.drawText(line, {
        x: cardX + padX,
        y: cursorY,
        size: bodySize,
        font: bodyFont,
        color: inkColor,
      });
      cursorY -= bodySize + 3;
    }
  }

  if (note.localPaths && note.localPaths.length > 0) {
    const clipRect = {
      topLeft: { x: cardX, y: cardY + cardH },
      topRight: { x: cardX + cardW, y: cardY + cardH },
      bottomRight: { x: cardX + cardW, y: cardY },
      bottomLeft: { x: cardX, y: cardY },
    };
    for (const stroke of note.localPaths) {
      if (stroke.svgPathPt.trim().length === 0) continue;
      const entry = INK_PALETTE_LUT[stroke.colorToken];
      page.drawSvgPath(stroke.svgPathPt, {
        x: cardX,
        y: cardY + cardH,
        scale: 1,
        color: toPdfRgb(entry.lightHex),
        opacity: stroke.opacity ?? (entry.isHighlighter ? HIGHLIGHTER_EXPORT_OPACITY : 1),
        blendMode: entry.isHighlighter ? BlendMode.Multiply : BlendMode.Normal,
        fillRule: FillRule.NonZero,
        clipSpaces: [clipRect],
      });
    }
  }
}

function drawStickyAppendixMarker(
  page: PDFPage,
  note: ExportStickyNote,
  markerNumber: number,
  boldFont: PDFFont,
): void {
  const pageHeight = page.getHeight();
  const label = `[${markerNumber}]`;
  const fontSize = 8;
  const badgeW = Math.max(20, boldFont.widthOfTextAtSize(label, fontSize) + 8);
  const badgeH = 14;
  const x = note.bbox.x;
  const y = pageHeight - note.bbox.y - badgeH;

  page.drawRectangle({
    x,
    y,
    width: badgeW,
    height: badgeH,
    color: toPdfRgb(note.fillHex ?? STICKY_FILL_DEFAULT_HEX),
    borderColor: toPdfRgb(note.borderHex ?? STICKY_BORDER_DEFAULT_HEX),
    borderWidth: 0.75,
  });
  page.drawText(label, {
    x: x + 4,
    y: y + 4,
    size: fontSize,
    font: boldFont,
    color: toPdfRgb(STICKY_TEXT_HEX),
  });
}

function appendStickyNotesAppendix(
  outDoc: PDFDocument,
  entries: readonly AppendixStickyEntry[],
  bodyFont: PDFFont,
  boldFont: PDFFont,
  hasCustomUnicodeFont: boolean,
  includePaperBackground: boolean,
): void {
  if (entries.length === 0) return;

  const marginX = 40;
  const marginTop = 44;
  const marginBottom = 40;
  const cardWidth = A4_WIDTH_PT - marginX * 2;
  const pad = 10;
  const textMaxW = cardWidth - pad * 2;
  const inkColor = toPdfRgb(STICKY_TEXT_HEX);

  const createAppendixPage = (): PDFPage => {
    const p = outDoc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT]);
    if (includePaperBackground) {
      p.drawRectangle({
        x: 0,
        y: 0,
        width: A4_WIDTH_PT,
        height: A4_HEIGHT_PT,
        color: toPdfRgb(PAPER_BG_IVORY_HEX),
      });
    }
    p.drawText('Sticky Notes Appendix', {
      x: marginX,
      y: A4_HEIGHT_PT - marginTop,
      size: 14,
      font: boldFont,
      color: inkColor,
    });
    p.drawLine({
      start: { x: marginX, y: A4_HEIGHT_PT - marginTop - 8 },
      end: { x: A4_WIDTH_PT - marginX, y: A4_HEIGHT_PT - marginTop - 8 },
      thickness: 0.75,
      color: toPdfRgb(PAPER_CUE_DEFAULT_HEX),
    });
    return p;
  };

  let page = createAppendixPage();
  let cursorTopY = marginTop + 26;

  for (const item of entries) {
    const headerRaw = item.note.title.trim()
      ? `[${item.number}] Page ${item.pageNumber} - ${item.note.title.trim()}`
      : `[${item.number}] Page ${item.pageNumber}`;
    const headerText = sanitizeTextForFont(headerRaw, hasCustomUnicodeFont);
    const bodyText = sanitizeTextForFont(item.note.body, hasCustomUnicodeFont);

    const headerLines = wrapTextLines(headerText, boldFont, 10, textMaxW);
    const bodyLines = bodyText.length > 0 ? wrapTextLines(bodyText, bodyFont, 9, textMaxW) : [];

    const cardHeight = pad * 2 + headerLines.length * 13 + (bodyLines.length > 0 ? 4 + bodyLines.length * 12 : 0);
    const maxCardSpace = A4_HEIGHT_PT - marginTop - 26 - marginBottom;

    if (cursorTopY + cardHeight > A4_HEIGHT_PT - marginBottom && cursorTopY > marginTop + 26) {
      page = createAppendixPage();
      cursorTopY = marginTop + 26;
    }

    const clampedHeight = Math.min(cardHeight, maxCardSpace);
    const cardBottomY = A4_HEIGHT_PT - cursorTopY - clampedHeight;

    page.drawRectangle({
      x: marginX,
      y: cardBottomY,
      width: cardWidth,
      height: clampedHeight,
      color: toPdfRgb(item.note.fillHex ?? STICKY_FILL_DEFAULT_HEX),
      borderColor: toPdfRgb(item.note.borderHex ?? STICKY_BORDER_DEFAULT_HEX),
      borderWidth: 0.75,
    });

    let lineY = cardBottomY + clampedHeight - pad - 9;
    const minLineY = cardBottomY + pad;

    for (const line of headerLines) {
      if (lineY < minLineY) break;
      page.drawText(line, {
        x: marginX + pad,
        y: lineY,
        size: 10,
        font: boldFont,
        color: inkColor,
      });
      lineY -= 13;
    }
    lineY -= 4;
    for (const line of bodyLines) {
      if (lineY < minLineY) break;
      page.drawText(line, {
        x: marginX + pad,
        y: lineY,
        size: 9,
        font: bodyFont,
        color: inkColor,
      });
      lineY -= 12;
    }

    cursorTopY += clampedHeight + 12;
  }
}

/**
 * Produces a flattened, vector-crisp PDF document using `@cantoo/pdf-lib`
 * (client worker only — never call on the Node/Hono backend).
 */
export async function exportFlattenedPdf(
  input: FlattenedPdfExportInput,
): Promise<Uint8Array> {
  if (input.pages.length > UPLOAD_LIMITS.pdfMaxPages) {
    throw new Error(
      `Export page count ${input.pages.length} exceeds maximum ${UPLOAD_LIMITS.pdfMaxPages} pages`,
    );
  }

  const report = (percent: number, stage: string) => {
    input.onProgress?.(Math.max(0, Math.min(100, Math.round(percent))), stage);
  };

  report(0, 'init');

  const outDoc = await PDFDocument.create();
  if (input.title) {
    outDoc.setTitle(input.title);
  }
  outDoc.setCreator('CiaNotes');

  let hasCustomUnicodeFont = false;
  let bodyFont: PDFFont;
  let boldFont: PDFFont;

  if (input.trustedFontBytes && input.trustedFontBytes.byteLength > 0) {
    outDoc.registerFontkit(
      { create: fontkit.create } as unknown as Parameters<PDFDocument['registerFontkit']>[0],
    );
    const embedded = await outDoc.embedFont(input.trustedFontBytes, { subset: true });
    bodyFont = embedded;
    boldFont = embedded;
    hasCustomUnicodeFont = true;
  } else {
    bodyFont = await outDoc.embedFont(StandardFonts.Helvetica);
    boldFont = await outDoc.embedFont(StandardFonts.HelveticaBold);
  }

  const includePaperBackground = input.includePaperBackground ?? true;
  const stickyNoteMode: StickyNoteExportMode = input.stickyNoteMode ?? 'inline-expanded';

  // Embed optional paper-grain PNG once as a single reused PDF XObject.
  let paperGrainImage: PDFImage | null = null;
  if (includePaperBackground && input.paperGrainPngBytes && input.paperGrainPngBytes.byteLength > 0) {
    paperGrainImage = await outDoc.embedPng(input.paperGrainPngBytes);
  }

  // Load each unique source PDF once and validate before parsing.
  const sourceDocCache = new Map<string, PDFDocument>();
  const sourcePdfs = input.sourcePdfs ?? {};

  const getSourceDoc = async (assetId: string): Promise<PDFDocument> => {
    const cached = sourceDocCache.get(assetId);
    if (cached) {
      return cached;
    }
    const bytes = sourcePdfs[assetId];
    if (!bytes) {
      throw new Error(`Missing source PDF bytes for asset "${assetId}"`);
    }
    const validation = validatePdfUploadBytes(bytes);
    if (!validation.ok) {
      throw new Error(`Invalid source PDF "${assetId}": ${validation.reason}`);
    }
    const loaded = await PDFDocument.load(bytes);
    if (loaded.getPageCount() > UPLOAD_LIMITS.pdfMaxPages) {
      throw new Error(
        `Source PDF "${assetId}" page count ${loaded.getPageCount()} exceeds maximum ${UPLOAD_LIMITS.pdfMaxPages}`,
      );
    }
    sourceDocCache.set(assetId, loaded);
    return loaded;
  };

  const appendixEntries: AppendixStickyEntry[] = [];
  let nextStickyNumber = 1;
  const totalPages = input.pages.length;

  for (let i = 0; i < totalPages; i++) {
    const spec = input.pages[i];
    if (!spec) continue;

    let page: PDFPage;

    if (spec.kind === 'pdf') {
      const srcDoc = await getSourceDoc(spec.sourceAssetId);
      const srcPageCount = srcDoc.getPageCount();
      if (
        !Number.isInteger(spec.sourcePageIndex) ||
        spec.sourcePageIndex < 0 ||
        spec.sourcePageIndex >= srcPageCount
      ) {
        throw new Error(
          `Source page index ${spec.sourcePageIndex} out of bounds for asset "${spec.sourceAssetId}" (${srcPageCount} pages)`,
        );
      }
      const [copied] = await outDoc.copyPages(srcDoc, [spec.sourcePageIndex]);
      if (!copied) {
        throw new Error(`Failed to copy page ${spec.sourcePageIndex} from asset "${spec.sourceAssetId}"`);
      }
      page = outDoc.addPage(copied);
      const baseAngle = page.getRotation().angle;
      const rotationDelta = spec.pdfRotationDelta ?? 0;
      const nextAngle = ((baseAngle + rotationDelta) % 360 + 360) % 360;
      page.setRotation(degrees(nextAngle));
    } else {
      page = outDoc.addPage([spec.widthPt, spec.heightPt]);
      if (includePaperBackground) {
        page.drawRectangle({
          x: 0,
          y: 0,
          width: spec.widthPt,
          height: spec.heightPt,
          color: toPdfRgb(PAPER_BG_IVORY_HEX),
        });
        if (paperGrainImage) {
          drawGrainOverlay(page, paperGrainImage, input.paperGrainOpacity ?? 0.14);
        }
        drawPaperTemplateVector(page, spec.templateId, {
          ...(spec.spacingPt !== undefined ? { spacingPt: spec.spacingPt } : {}),
        });
      }
    }

    const pageHeight = page.getHeight();
    const annotations = spec.annotations;

    if (annotations) {
      // Layer 1b: Raster images & frozen GIF Frame-0 / pausedFrame overlays
      if (annotations.imageOverlays) {
        for (const overlay of annotations.imageOverlays) {
          const embeddedImg = await embedOverlayImage(outDoc, overlay);
          page.drawImage(embeddedImg, {
            x: overlay.bbox.x,
            y: pageHeight - overlay.bbox.y - overlay.bbox.h,
            width: overlay.bbox.w,
            height: overlay.bbox.h,
            opacity: overlay.opacity ?? 1,
          });
        }
      }

      // Layer 2: Chisel Highlighters (BlendMode.Multiply, canonical daytime RGB)
      if (annotations.highlighters) {
        for (const hl of annotations.highlighters) {
          if (hl.svgPathPt.trim().length === 0) continue;
          page.drawSvgPath(hl.svgPathPt, {
            x: 0,
            y: pageHeight,
            scale: 1,
            color: toPdfRgb(resolveCanonicalHex(hl.colorToken)),
            opacity: hl.opacity ?? HIGHLIGHTER_EXPORT_OPACITY,
            blendMode: BlendMode.Multiply,
            fillRule: FillRule.NonZero,
          });
        }
      }

      // Layer 3a: Pre-rendered 300-DPI Graphite Pencil PNG stamps
      if (annotations.graphiteOverlays) {
        for (const stamp of annotations.graphiteOverlays) {
          if (stamp.mimeType !== 'image/png') {
            throw new Error('Graphite pencil overlays must be PNG byte buffers');
          }
          const embeddedStamp = await outDoc.embedPng(stamp.bytes);
          page.drawImage(embeddedStamp, {
            x: stamp.bbox.x,
            y: pageHeight - stamp.bbox.y - stamp.bbox.h,
            width: stamp.bbox.w,
            height: stamp.bbox.h,
            opacity: stamp.opacity ?? 1,
          });
        }
      }

      // Layer 3b: Muji Gel / Fountain Pen vector SVG paths
      if (annotations.penPaths) {
        for (const stroke of annotations.penPaths) {
          if (stroke.svgPathPt.trim().length === 0) continue;
          page.drawSvgPath(stroke.svgPathPt, {
            x: 0,
            y: pageHeight,
            scale: 1,
            color: toPdfRgb(resolveCanonicalHex(stroke.colorToken)),
            opacity: stroke.opacity ?? 1,
            fillRule: FillRule.NonZero,
          });
        }
      }

      // Layer 6a: Plain-text / flattened Markdown boxes
      if (annotations.textBoxes) {
        for (const box of annotations.textBoxes) {
          const safeText = sanitizeTextForFont(box.text, hasCustomUnicodeFont);
          if (safeText.length === 0) continue;
          const fontSize = box.fontSizePt ?? 11;
          const lines = wrapTextLines(safeText, bodyFont, fontSize, box.bbox.w);
          const color = toPdfRgb(resolveCanonicalHex(box.colorToken ?? 'ink-sumi'));
          let cursorY = pageHeight - box.bbox.y - fontSize;
          const minY = pageHeight - box.bbox.y - box.bbox.h;
          for (const line of lines) {
            if (cursorY < minY) break;
            page.drawText(line, {
              x: box.bbox.x,
              y: cursorY,
              size: fontSize,
              font: bodyFont,
              color,
            });
            cursorY -= fontSize * 1.3;
          }
        }
      }

      // Layer 6b: Collapsible Sticky Notes
      if (annotations.stickyNotes) {
        for (const note of annotations.stickyNotes) {
          if (stickyNoteMode === 'inline-expanded') {
            drawStickyCardInline(page, note, bodyFont, boldFont, hasCustomUnicodeFont);
          } else {
            const markerNumber = nextStickyNumber++;
            drawStickyAppendixMarker(page, note, markerNumber, boldFont);
            appendixEntries.push({
              number: markerNumber,
              pageNumber: i + 1,
              note,
            });
          }
        }
      }
    }

    report(((i + 1) / Math.max(1, totalPages)) * 90, `page-${i + 1}`);
  }

  if (stickyNoteMode === 'appendix' && appendixEntries.length > 0) {
    report(95, 'appendix');
    appendStickyNotesAppendix(
      outDoc,
      appendixEntries,
      bodyFont,
      boldFont,
      hasCustomUnicodeFont,
      includePaperBackground,
    );
  }

  report(98, 'save');
  const savedBytes = await outDoc.save();
  report(100, 'done');
  return savedBytes;
}
