import {
  UPLOAD_LIMITS,
  type CoverBinding,
  type CoverSpec,
  type CoverStock,
  type PaperSizePreset,
} from '@cianotes/shared-types';

export interface CoverPixelSize {
  readonly width: number;
  readonly height: number;
  readonly label: string;
  readonly physicalLabel: string;
}

/** True physical paper aspect ratios rendered strictly straight-on on the shelf. */
export const COVER_DIMENSIONS_PX: Record<PaperSizePreset, CoverPixelSize> = {
  A4: { width: 188, height: 266, label: 'A4 Portrait', physicalLabel: '210 × 297 mm' },
  B5: { width: 172, height: 243, label: 'B5 JIS Portrait', physicalLabel: '182 × 257 mm' },
  A5: { width: 150, height: 213, label: 'A5 Portrait', physicalLabel: '148 × 210 mm' },
  SLIDE_16_9: { width: 240, height: 135, label: 'Slide 16:9', physicalLabel: '16:9 Landscape' },
  SLIDE_4_3: { width: 220, height: 165, label: 'Slide 4:3', physicalLabel: '4:3 Landscape' },
};

export const COVER_STOCK_DEFAULTS: Record<CoverStock, { label: string; hex: string }> = {
  kraft: { label: 'Unbleached Kraft', hex: '#DFD3BE' },
  ivory: { label: 'Ivory Board', hex: '#FAF9F6' },
  linen: { label: 'Woven Linen', hex: '#D6D1C6' },
  slate: { label: 'Slate Charcoal', hex: '#2D3236' },
};

export const COVER_BINDING_OPTIONS: readonly { id: CoverBinding; label: string; description: string }[] = [
  { id: 'muji-cloth-tape', label: 'Muji Cloth Tape', description: 'Matte woven 14% spine tape with pressed seam' },
  { id: 'double-ring-spiral', label: 'Double-Ring Spiral', description: 'Die-cut square holes and matte steel wire loops' },
  { id: 'hardcover-linen', label: 'Hardcover Linen', description: 'Cross-woven book linen with French-joint hinge' },
  { id: 'translucent-frosted-pp', label: 'Frosted PP', description: 'Translucent polypropylene sheet over Page 1 preview' },
];

export const COVER_COLOR_SWATCHES: readonly { hex: string; name: string }[] = [
  { hex: '#DFD3BE', name: 'Kraft Paper' },
  { hex: '#FAF9F6', name: 'Ivory Stock' },
  { hex: '#D6D1C6', name: 'Natural Linen' },
  { hex: '#2D3236', name: 'Sumi Slate' },
  { hex: '#273445', name: 'Indigo Navy' },
  { hex: '#2D4739', name: 'Forest Pine' },
  { hex: '#8A332C', name: 'Muji Crimson' },
  { hex: '#B9B4AA', name: 'Warm Stone' },
];

export const SPINE_COLOR_SWATCHES: readonly { hex: string; name: string }[] = [
  { hex: '#2C2A27', name: 'Charcoal Cloth' },
  { hex: '#273445', name: 'Navy Cloth' },
  { hex: '#8A332C', name: 'Crimson Cloth' },
  { hex: '#2D4739', name: 'Forest Cloth' },
];

export type AllowedCoverMime = 'image/png' | 'image/jpeg' | 'image/webp';

export type CoverImageValidationResult =
  | { ok: true; mimeType: AllowedCoverMime; byteSize: number }
  | { ok: false; reason: string };

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

function startsWithBytes(bytes: Uint8Array, prefix: readonly number[]): boolean {
  if (bytes.byteLength < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (bytes[i] !== prefix[i]) return false;
  }
  return true;
}

function asciiSlice(bytes: Uint8Array, start: number, end: number): string {
  const limit = Math.min(bytes.byteLength, end);
  let out = '';
  for (let i = start; i < limit; i++) {
    out += String.fromCharCode(bytes[i] ?? 0);
  }
  return out;
}

/**
 * Validates raw uploaded cover image bytes strictly by magic bytes.
 * Permits PNG, JPEG, and WebP <= 15 MB. Explicitly rejects raw SVG, XML, HTML, and PDF.
 */
export function validateCoverImageBytes(bytes: Uint8Array): CoverImageValidationResult {
  if (bytes.byteLength === 0) {
    return { ok: false, reason: 'File is empty.' };
  }
  if (bytes.byteLength > UPLOAD_LIMITS.rasterMaxBytes) {
    return {
      ok: false,
      reason: `Cover artwork exceeds ${Math.round(UPLOAD_LIMITS.rasterMaxBytes / (1024 * 1024))} MB limit.`,
    };
  }

  // Explicitly reject SVG, XML, HTML, and PDF text payloads (including polyglot headers).
  const headText = asciiSlice(bytes, 0, 512).replace(/^\uFEFF/, '').trimStart().toLowerCase();
  if (
    headText.startsWith('<svg') ||
    headText.includes('<svg') ||
    headText.startsWith('<?xml') ||
    headText.startsWith('<!doctype html') ||
    headText.startsWith('<html') ||
    headText.includes('<script')
  ) {
    return {
      ok: false,
      reason: 'Raw SVG, XML, and HTML uploads are not allowed. Upload PNG, JPEG, or WebP raster artwork.',
    };
  }
  if (headText.startsWith('%pdf-')) {
    return {
      ok: false,
      reason: 'PDF files cannot be used as cover artwork. Upload PNG, JPEG, or WebP.',
    };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (startsWithBytes(bytes, PNG_MAGIC)) {
    return { ok: true, mimeType: 'image/png', byteSize: bytes.byteLength };
  }

  // JPEG: FF D8 FF
  if (bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ok: true, mimeType: 'image/jpeg', byteSize: bytes.byteLength };
  }

  // WebP: RIFF....WEBP
  if (
    bytes.byteLength >= 12 &&
    asciiSlice(bytes, 0, 4) === 'RIFF' &&
    asciiSlice(bytes, 8, 12) === 'WEBP'
  ) {
    return { ok: true, mimeType: 'image/webp', byteSize: bytes.byteLength };
  }

  return {
    ok: false,
    reason: 'Unsupported file format. Only validated PNG, JPEG, or WebP images are accepted.',
  };
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export type CoverArtDrawable = ImageBitmap | HTMLImageElement;

export interface DecodedCoverArt {
  image: CoverArtDrawable;
  mimeType: AllowedCoverMime;
  sha256: string;
  width: number;
  height: number;
}

/**
 * Validates magic bytes and decodes uploaded artwork safely via createImageBitmap
 * (stripping EXIF and trailing polyglot bytes), enforcing <= 8192x8192 px.
 */
export async function decodeValidatedCoverArt(bytes: Uint8Array): Promise<DecodedCoverArt> {
  const validation = validateCoverImageBytes(bytes);
  if (!validation.ok) {
    throw new Error(validation.reason);
  }

  const hash = await sha256Hex(bytes);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([buffer], { type: validation.mimeType });

  if (typeof globalThis.createImageBitmap === 'function') {
    const bitmap = await globalThis.createImageBitmap(blob);
    if (
      bitmap.width > UPLOAD_LIMITS.rasterMaxDimensionPx ||
      bitmap.height > UPLOAD_LIMITS.rasterMaxDimensionPx
    ) {
      bitmap.close();
      throw new Error(
        `Cover artwork exceeds ${UPLOAD_LIMITS.rasterMaxDimensionPx}×${UPLOAD_LIMITS.rasterMaxDimensionPx} px limit.`,
      );
    }
    return {
      image: bitmap,
      mimeType: validation.mimeType,
      sha256: hash,
      width: bitmap.width,
      height: bitmap.height,
    };
  }

  throw new Error('Image decoding is unavailable in this browser environment.');
}

function parseHexColor(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
    return { r: 223, g: 211, b: 190 };
  }
  return { r, g, b };
}

function relativeLuminance(hex: string): number {
  const { r, g, b } = parseHexColor(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function seededRand(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

const grainTileCache = new Map<CoverStock, HTMLCanvasElement>();

function getGrainTile(stock: CoverStock): HTMLCanvasElement | null {
  const cached = grainTileCache.get(stock);
  if (cached) return cached;
  if (typeof document === 'undefined') return null;

  const tile = document.createElement('canvas');
  tile.width = 256;
  tile.height = 256;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;

  const rand = seededRand(
    stock === 'kraft' ? 104729 : stock === 'linen' ? 224737 : stock === 'slate' ? 350377 : 479909,
  );

  tctx.fillStyle = '#FFFFFF';
  tctx.fillRect(0, 0, 256, 256);

  if (stock === 'linen') {
    // Cross-woven bookcloth warp and weft threads
    for (let y = 0; y < 256; y += 3) {
      const shade = 205 + Math.floor(rand() * 28);
      tctx.fillStyle = `rgb(${shade}, ${shade - 2}, ${shade - 6})`;
      tctx.fillRect(0, y, 256, 1);
    }
    for (let x = 0; x < 256; x += 3) {
      const shade = 198 + Math.floor(rand() * 34);
      tctx.fillStyle = `rgba(${shade}, ${shade - 2}, ${shade - 5}, 0.55)`;
      tctx.fillRect(x, 0, 1, 256);
    }
  } else if (stock === 'kraft') {
    // Organic unbleached fibers + warm mineral flecks
    for (let i = 0; i < 4200; i++) {
      const x = Math.floor(rand() * 256);
      const y = Math.floor(rand() * 256);
      const shade = 175 + Math.floor(rand() * 72);
      tctx.fillStyle = `rgba(${shade}, ${shade - 10}, ${shade - 24}, 0.45)`;
      tctx.fillRect(x, y, 1 + Math.floor(rand() * 2), 1);
    }
    for (let i = 0; i < 240; i++) {
      const x = rand() * 256;
      const y = rand() * 256;
      const len = 3 + rand() * 9;
      const angle = rand() * Math.PI * 2;
      tctx.strokeStyle = rand() > 0.35 ? 'rgba(130, 108, 82, 0.25)' : 'rgba(92, 74, 54, 0.2)';
      tctx.lineWidth = 0.7;
      tctx.beginPath();
      tctx.moveTo(x, y);
      tctx.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len);
      tctx.stroke();
    }
  } else if (stock === 'slate') {
    for (let i = 0; i < 5200; i++) {
      const x = Math.floor(rand() * 256);
      const y = Math.floor(rand() * 256);
      const shade = 190 + Math.floor(rand() * 58);
      tctx.fillStyle = `rgba(${shade}, ${shade}, ${shade + 4}, 0.28)`;
      tctx.fillRect(x, y, 1, 1);
    }
  } else {
    // Cold-press ivory cotton tooth
    for (let i = 0; i < 3600; i++) {
      const x = Math.floor(rand() * 256);
      const y = Math.floor(rand() * 256);
      const shade = 212 + Math.floor(rand() * 38);
      tctx.fillStyle = `rgba(${shade}, ${shade - 3}, ${shade - 8}, 0.4)`;
      tctx.fillRect(x, y, 2, 2);
    }
  }

  grainTileCache.set(stock, tile);
  return tile;
}

function drawCoverImageCoverFit(
  ctx: CanvasRenderingContext2D,
  image: CoverArtDrawable,
  w: number,
  h: number,
): void {
  const srcW = image.width;
  const srcH = image.height;
  if (srcW <= 0 || srcH <= 0) return;

  const targetRatio = w / h;
  const srcRatio = srcW / srcH;

  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;

  if (srcRatio > targetRatio) {
    sw = srcH * targetRatio;
    sx = (srcW - sw) / 2;
  } else {
    sh = srcW / targetRatio;
    sy = (srcH - sh) / 2;
  }

  ctx.drawImage(image, sx, sy, sw, sh, 0, 0, w, h);
}

function drawDesaturatedPagePreview(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isLandscape: boolean,
): void {
  ctx.save();
  ctx.fillStyle = '#F6F4EE';
  ctx.fillRect(0, 0, w, h);

  const marginX = w * 0.2;
  const topY = h * 0.14;
  ctx.strokeStyle = 'rgba(70, 66, 59, 0.28)';
  ctx.fillStyle = 'rgba(70, 66, 59, 0.2)';
  ctx.lineWidth = 1;

  if (isLandscape) {
    // Faint lecture slide outline beneath frosted PP
    ctx.fillRect(marginX, topY, w * 0.56, 8);
    ctx.fillStyle = 'rgba(70, 66, 59, 0.12)';
    ctx.fillRect(marginX, topY + 18, w * 0.42, 4);
    ctx.fillRect(marginX, topY + 28, w * 0.48, 4);
    ctx.strokeRect(marginX, topY + 46, w * 0.68, h * 0.42);
    ctx.beginPath();
    ctx.moveTo(marginX + 10, topY + 46 + h * 0.3);
    ctx.lineTo(marginX + w * 0.28, topY + 46 + h * 0.14);
    ctx.lineTo(marginX + w * 0.48, topY + 46 + h * 0.22);
    ctx.lineTo(marginX + w * 0.64, topY + 46 + h * 0.08);
    ctx.stroke();
  } else {
    // Faint Cornell / ruled note outline beneath frosted PP
    ctx.fillRect(marginX, topY, w * 0.52, 7);
    ctx.beginPath();
    ctx.moveTo(marginX - 4, topY + 18);
    ctx.lineTo(w - 14, topY + 18);
    ctx.moveTo(marginX + w * 0.18, topY + 18);
    ctx.lineTo(marginX + w * 0.18, h - 22);
    ctx.stroke();
    for (let y = topY + 30; y < h - 24; y += 12) {
      ctx.strokeStyle = 'rgba(118, 113, 104, 0.22)';
      ctx.beginPath();
      ctx.moveTo(marginX - 4, y);
      ctx.lineTo(w - 14, y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0] ?? '';

  for (let i = 1; i < words.length; i++) {
    const word = words[i] ?? '';
    const candidate = `${current} ${word}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      if (lines.length === maxLines - 1) {
        current = word;
        // Append remaining truncated safely
        for (let j = i + 1; j < words.length; j++) {
          const nextCandidate = `${current} ${words[j] ?? ''}`;
          if (ctx.measureText(`${nextCandidate}…`).width <= maxWidth) {
            current = nextCandidate;
          } else {
            current = `${current}…`;
            break;
          }
        }
        lines.push(current);
        return lines;
      }
      current = word;
    }
  }

  lines.push(current);
  return lines.slice(0, maxLines);
}

export interface CoverComposeOptions {
  customArtImage?: CoverArtDrawable | null;
  pageCount?: number;
  scale?: number;
}

const dataUrlCache = new Map<string, string>();

/**
 * 6-pass orthographic front-view cover compositor:
 * 1) Base stock or sanitized uploaded raster artwork
 * 2) Tileable procedural kraft/linen/cotton/slate grain (multiply + soft-light)
 * 3) Spine crease & French-joint groove shading at x = 14%
 * 4) Left-edge binding hardware (cloth tape / double-ring spiral / hardcover linen / frosted PP)
 * 5) Muji paper label, stamped foil, or minimal ink typography
 * 6) Returns the rendered canvas (and optional cached 2x data URL helper below)
 */
export function composeCoverCanvas(
  canvas: HTMLCanvasElement,
  spec: CoverSpec,
  options: CoverComposeOptions = {},
): HTMLCanvasElement {
  const dims = COVER_DIMENSIONS_PX[spec.sizePreset];
  const scale = options.scale ?? 2;
  const w = dims.width;
  const h = dims.height;

  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.save();
  ctx.scale(scale, scale);

  const isLandscape = spec.sizePreset === 'SLIDE_16_9' || spec.sizePreset === 'SLIDE_4_3';
  const spineX = Math.round(w * 0.14);

  // Pass 1: Base stock or validated uploaded art (frosted PP shows desaturated Page 1 underneath)
  if (spec.binding === 'translucent-frosted-pp' && !options.customArtImage) {
    drawDesaturatedPagePreview(ctx, w, h, isLandscape);
    const { r, g, b } = parseHexColor(spec.colorToken);
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.80)`;
    ctx.fillRect(0, 0, w, h);
  } else if (options.customArtImage) {
    drawCoverImageCoverFit(ctx, options.customArtImage, w, h);
    if (spec.binding === 'translucent-frosted-pp') {
      ctx.fillStyle = 'rgba(244, 241, 234, 0.24)';
      ctx.fillRect(0, 0, w, h);
    }
  } else {
    ctx.fillStyle = spec.colorToken;
    ctx.fillRect(0, 0, w, h);
  }

  // Pass 2: Material grain overlay (multiply @ 0.14 + soft-light @ 0.22)
  const grainTile = getGrainTile(spec.stock);
  if (grainTile) {
    const pattern = ctx.createPattern(grainTile, 'repeat');
    if (pattern) {
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();

      ctx.save();
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
  }

  // Pass 3: Spine crease & French-joint groove shading at x = 14%
  if (spec.binding !== 'double-ring-spiral') {
    ctx.fillStyle = 'rgba(25, 22, 18, 0.26)';
    ctx.fillRect(spineX, 0, 1, h);
    ctx.fillStyle = 'rgba(255, 250, 240, 0.22)';
    ctx.fillRect(spineX + 1, 0, 2, h);
    ctx.fillStyle = 'rgba(25, 22, 18, 0.08)';
    ctx.fillRect(spineX + 3, 0, 2, h);
  }

  // Pass 4: Left-edge binding hardware overlay
  if (spec.binding === 'muji-cloth-tape') {
    const spineColor = spec.spineColorToken ?? '#2C2A27';
    ctx.fillStyle = spineColor;
    ctx.fillRect(0, 0, spineX, h);

    // Subtle matte woven tape vertical grain
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    for (let x = 1; x < spineX; x += 2) {
      ctx.fillRect(x, 0, 1, h);
    }
    ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
    for (let y = 0; y < h; y += 3) {
      ctx.fillRect(0, y, spineX, 1);
    }
    ctx.fillStyle = 'rgba(20, 18, 16, 0.35)';
    ctx.fillRect(spineX - 1, 0, 1, h);
    ctx.fillStyle = 'rgba(255, 252, 245, 0.18)';
    ctx.fillRect(spineX, 0, 1, h);
  } else if (spec.binding === 'double-ring-spiral') {
    const holeX = 11;
    const step = 13;
    const startY = 12;
    const endY = h - 10;

    // Slight margin groove behind spiral holes
    ctx.fillStyle = 'rgba(25, 22, 18, 0.06)';
    ctx.fillRect(0, 0, 20, h);

    for (let y = startY; y < endY; y += step) {
      // Punched 4x4px rectilinear die-cut holes
      ctx.fillStyle = '#33302B';
      ctx.fillRect(holeX, y, 4, 4);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
      ctx.fillRect(holeX, y, 4, 1);

      // 1px contact shadow cast by twin-loop wire rings
      ctx.fillStyle = 'rgba(25, 22, 18, 0.28)';
      ctx.fillRect(0, y + 1, holeX + 3, 1);
      ctx.fillRect(0, y + 4, holeX + 3, 1);

      // Gunmetal twin-loop matte wire rings
      ctx.fillStyle = '#6A6965';
      ctx.fillRect(0, y, holeX + 3, 1.4);
      ctx.fillRect(0, y + 2.6, holeX + 3, 1.4);
      ctx.fillStyle = '#9D9B95';
      ctx.fillRect(1, y, holeX, 0.7);
      ctx.fillRect(1, y + 2.6, holeX, 0.7);
    }
  } else if (spec.binding === 'hardcover-linen') {
    // Deepened linen spine hinge crease at x = 14%
    ctx.fillStyle = 'rgba(0, 0, 0, 0.08)';
    ctx.fillRect(0, 0, spineX, h);
    ctx.fillStyle = 'rgba(20, 18, 16, 0.34)';
    ctx.fillRect(spineX, 0, 2, h);
    ctx.fillStyle = 'rgba(255, 250, 240, 0.24)';
    ctx.fillRect(spineX + 2, 0, 1.5, h);
    // Debossed blind border inset rule on front cover face
    ctx.strokeStyle =
      relativeLuminance(spec.colorToken) > 0.5
        ? 'rgba(35, 33, 30, 0.14)'
        : 'rgba(230, 226, 216, 0.14)';
    ctx.lineWidth = 1;
    ctx.strokeRect(spineX + 9, 10, w - spineX - 19, h - 20);
  } else {
    // translucent-frosted-pp edge sheen & faint binding margin
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.fillRect(0, 0, 2, h);
    ctx.fillStyle = 'rgba(35, 33, 30, 0.12)';
    ctx.fillRect(spineX - 2, 0, 1, h);
    for (let y = 16; y < h - 14; y += 22) {
      ctx.fillStyle = 'rgba(35, 33, 30, 0.14)';
      ctx.fillRect(6, y, 4, 4);
    }
  }

  // Pass 5: Cover Label & Typography
  if (spec.label.position !== 'none') {
    const faceLeft = spec.binding === 'double-ring-spiral' ? 22 : spineX + 10;
    const faceRight = w - 12;
    const faceWidth = faceRight - faceLeft;
    const labelW = Math.min(faceWidth, isLandscape ? 148 : faceWidth - 6);
    const labelH = isLandscape ? 54 : 68;

    let labelX = faceLeft + (faceWidth - labelW) / 2;
    let labelY = (h - labelH) / 2;

    if (spec.label.position === 'top-center') {
      labelY = isLandscape ? 16 : 26;
    } else if (spec.label.position === 'lower-left') {
      labelX = faceLeft + 2;
      labelY = h - labelH - (isLandscape ? 14 : 20);
    }

    const darkBase = relativeLuminance(spec.colorToken) < 0.45 && !options.customArtImage;

    let titleColor = '#23211E';
    let metaColor = '#767168';

    if (spec.label.style === 'paper-label') {
      ctx.fillStyle = 'rgba(35, 33, 30, 0.08)';
      ctx.fillRect(labelX + 1, labelY + 1.5, labelW, labelH);
      ctx.fillStyle = '#FAF9F6';
      ctx.fillRect(labelX, labelY, labelW, labelH);
      ctx.strokeStyle = '#C8C2B6';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(labelX + 0.4, labelY + 0.4, labelW - 0.8, labelH - 0.8);
      // Small crimson stamp rule at top-left of Muji sticker
      ctx.fillStyle = '#9E3B33';
      ctx.fillRect(labelX + 8, labelY + 8, 14, 1.5);
    } else if (spec.label.style === 'stamped-foil') {
      titleColor = darkBase ? '#D7C49E' : '#6F5834';
      metaColor = darkBase ? 'rgba(215, 196, 158, 0.78)' : 'rgba(111, 88, 52, 0.78)';
      ctx.strokeStyle = metaColor;
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(labelX + 8, labelY + 10);
      ctx.lineTo(labelX + labelW - 8, labelY + 10);
      ctx.stroke();
    } else {
      // minimal-ink
      if (darkBase) {
        titleColor = '#E6E2D8';
        metaColor = '#B8B2A6';
      } else if (options.customArtImage) {
        ctx.fillStyle = 'rgba(250, 249, 246, 0.86)';
        ctx.fillRect(labelX, labelY, labelW, labelH);
      }
      ctx.fillStyle = metaColor;
      ctx.fillRect(labelX + 8, labelY + 8, 18, 1);
    }

    const innerX = labelX + 8;
    const innerW = labelW - 16;
    let cursorY = labelY + (spec.label.style === 'paper-label' ? 20 : 18);

    if (spec.label.courseCode) {
      ctx.font = '600 8px Inter, system-ui, sans-serif';
      ctx.fillStyle = spec.label.style === 'paper-label' ? '#9E3B33' : metaColor;
      ctx.fillText(spec.label.courseCode.trim(), innerX, cursorY, innerW);
      cursorY += 12;
    }

    ctx.font = `600 ${isLandscape ? 10.5 : 11.5}px Inter, system-ui, sans-serif`;
    ctx.fillStyle = titleColor;
    const titleLines = wrapTextLines(ctx, spec.label.title, innerW, 2);
    for (const line of titleLines) {
      ctx.fillText(line, innerX, cursorY, innerW);
      cursorY += 13;
    }

    const footerParts: string[] = [];
    if (spec.label.term) footerParts.push(spec.label.term.trim());
    if (options.pageCount !== undefined) {
      footerParts.push(`p. ${String(options.pageCount).padStart(3, '0')}`);
    }
    if (footerParts.length > 0) {
      ctx.font = '400 7.5px Inter, system-ui, sans-serif';
      ctx.fillStyle = metaColor;
      ctx.fillText(footerParts.join(' · '), innerX, labelY + labelH - 8, innerW);
    }
  }

  // Outer crisp 1px cover hairline border
  ctx.strokeStyle = 'rgba(35, 33, 30, 0.22)';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, w - 1, h - 1);

  ctx.restore();
  return canvas;
}

/**
 * Pass 6 helper: renders and caches a 2x cover bitmap data URL for instant shelf display.
 */
export function renderCoverDataUrl(spec: CoverSpec, options: CoverComposeOptions = {}): string | null {
  if (typeof document === 'undefined') return null;
  const cacheKey = options.customArtImage
    ? null
    : JSON.stringify([spec, options.pageCount ?? null, options.scale ?? 2]);

  if (cacheKey) {
    const hit = dataUrlCache.get(cacheKey);
    if (hit) return hit;
  }

  const canvas = document.createElement('canvas');
  composeCoverCanvas(canvas, spec, options);
  if (typeof canvas.toDataURL !== 'function') return null;
  try {
    const url = canvas.toDataURL('image/png');
    if (cacheKey && url) {
      dataUrlCache.set(cacheKey, url);
    }
    return url;
  } catch {
    return null;
  }
}
