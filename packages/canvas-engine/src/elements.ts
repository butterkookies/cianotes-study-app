import { LaserPointer, type LaserPointerOptions } from '@excalidraw/laser-pointer';
import { decompressFrames, parseGIF } from 'gifuct-js';
import { nanoid } from 'nanoid';
import {
  UPLOAD_LIMITS,
  type BrushKind,
  type CanonicalInkToken,
  type CanvasElement,
  type RectPt,
  type StickyNoteElement,
  type StrokeGroupSticker,
  type TableElement,
} from '@cianotes/shared-types';
import { computeBBox, type Vec2 } from './geometry.js';

export const COLLAPSED_STICKY_TAB_SIZE_PT = 26;
export const DEFAULT_STICKY_WIDTH_PT = 180;
export const DEFAULT_STICKY_HEIGHT_PT = 150;
export const GIF_MAX_DECODED_BYTES = 64 * 1024 * 1024; // 64 MB cap per active GIF

// ---------------------------------------------------------------------------
// Markdown Template Baseline Snap
// ---------------------------------------------------------------------------

/** Snaps a Markdown text box Y coordinate onto ruled/grid/cornell baseline lines. */
export function snapYToTemplateBaseline(
  yPt: number,
  marginTopPt: number,
  spacingPt: number,
): number {
  if (!Number.isFinite(spacingPt) || spacingPt <= 0) return yPt;
  return marginTopPt + Math.round((yPt - marginTopPt) / spacingPt) * spacingPt;
}

// ---------------------------------------------------------------------------
// Muji Table Helpers & Parent/Child Anchor Lookups
// ---------------------------------------------------------------------------

export function tableCellKey(row: number, col: number): string {
  return `${row},${col}`;
}

export function parseTableCellKey(key: string): { row: number; col: number } | null {
  const sep = key.indexOf(',');
  if (sep === -1) return null;
  const row = Number(key.slice(0, sep));
  const col = Number(key.slice(sep + 1));
  if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || col < 0) return null;
  return { row, col };
}

export function getTableSizePt(table: Pick<TableElement, 'rowsPt' | 'colsPt'>): {
  widthPt: number;
  heightPt: number;
} {
  let widthPt = 0;
  for (const w of table.colsPt) widthPt += w;
  let heightPt = 0;
  for (const h of table.rowsPt) heightPt += h;
  return { widthPt, heightPt };
}

export function resizeTableRow(
  table: TableElement,
  rowIndex: number,
  newHeightPt: number,
  minHeightPt = 18,
): TableElement {
  if (rowIndex < 0 || rowIndex >= table.rowsPt.length) return table;
  const rowsPt = [...table.rowsPt];
  rowsPt[rowIndex] = Math.max(minHeightPt, newHeightPt);
  const { widthPt, heightPt } = getTableSizePt({ rowsPt, colsPt: table.colsPt });
  return {
    ...table,
    rowsPt,
    widthPt,
    heightPt,
    version: table.version + 1,
  };
}

export function resizeTableCol(
  table: TableElement,
  colIndex: number,
  newWidthPt: number,
  minWidthPt = 32,
): TableElement {
  if (colIndex < 0 || colIndex >= table.colsPt.length) return table;
  const colsPt = [...table.colsPt];
  colsPt[colIndex] = Math.max(minWidthPt, newWidthPt);
  const { widthPt, heightPt } = getTableSizePt({ rowsPt: table.rowsPt, colsPt });
  return {
    ...table,
    colsPt,
    widthPt,
    heightPt,
    version: table.version + 1,
  };
}

export function getTableCellRectPt(table: TableElement, row: number, col: number): RectPt | null {
  if (row < 0 || row >= table.rowsPt.length || col < 0 || col >= table.colsPt.length) {
    return null;
  }
  let x = table.xPt;
  for (let c = 0; c < col; c++) x += table.colsPt[c]!;
  let y = table.yPt;
  for (let r = 0; r < row; r++) y += table.rowsPt[r]!;
  return { x, y, w: table.colsPt[col]!, h: table.rowsPt[row]! };
}

export function getChildElements(
  elements: readonly CanvasElement[],
  parentId: string,
): CanvasElement[] {
  return elements.filter((el) => !el.isDeleted && el.parentId === parentId);
}

// ---------------------------------------------------------------------------
// Hybrid Collapsible Sticky Note Helpers
// ---------------------------------------------------------------------------

export function getStickyBoundsPt(sticky: StickyNoteElement): RectPt {
  if (sticky.collapsed) {
    return {
      x: sticky.xPt,
      y: sticky.yPt,
      w: COLLAPSED_STICKY_TAB_SIZE_PT,
      h: COLLAPSED_STICKY_TAB_SIZE_PT,
    };
  }
  return {
    x: sticky.xPt,
    y: sticky.yPt,
    w: sticky.widthPt,
    h: sticky.heightPt,
  };
}

export function toggleStickyCollapsed(sticky: StickyNoteElement): StickyNoteElement {
  return {
    ...sticky,
    collapsed: !sticky.collapsed,
    version: sticky.version + 1,
  };
}

export function surfaceLocalToStickyLocal(
  sticky: Pick<StickyNoteElement, 'xPt' | 'yPt'>,
  lx: number,
  ly: number,
): Vec2 {
  return [lx - sticky.xPt, ly - sticky.yPt];
}

export function stickyLocalToSurfaceLocal(
  sticky: Pick<StickyNoteElement, 'xPt' | 'yPt'>,
  sx: number,
  sy: number,
): Vec2 {
  return [sx + sticky.xPt, sy + sticky.yPt];
}

export function isPointInsideSticky(sticky: StickyNoteElement, lx: number, ly: number): boolean {
  const b = getStickyBoundsPt(sticky);
  return lx >= b.x && lx <= b.x + b.w && ly >= b.y && ly <= b.y + b.h;
}

/**
 * Returns visible elements, hiding tombstones (`isDeleted: true`) and any child element
 * (such as sticky-local ink strokes) whose `parentId` references a collapsed or deleted sticky note.
 */
export function filterVisibleElements(elements: readonly CanvasElement[]): CanvasElement[] {
  const hiddenParentIds = new Set<string>();
  for (const el of elements) {
    if (el.type === 'sticky' && (el.collapsed || el.isDeleted)) {
      hiddenParentIds.add(el.id);
    }
  }
  return elements.filter((el) => {
    if (el.isDeleted) return false;
    if (el.parentId !== null && hiddenParentIds.has(el.parentId)) return false;
    return true;
  });
}

// ---------------------------------------------------------------------------
// GIF Validation, gifuct-js Fallback Decoder & Focus Pause Scheduler
// ---------------------------------------------------------------------------

export interface GifValidationResult {
  readonly ok: boolean;
  readonly reason?: string;
}

export interface DecodedGifFrame {
  readonly widthPx: number;
  readonly heightPx: number;
  readonly leftPx: number;
  readonly topPx: number;
  readonly delayMs: number;
  readonly disposalType: number;
  readonly rgba: Uint8ClampedArray;
}

export interface DecodedGif {
  readonly widthPx: number;
  readonly heightPx: number;
  readonly frameCount: number;
  readonly totalDecodedBytes: number;
  readonly frames: readonly DecodedGifFrame[];
}

function hasGifMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 6) return false;
  // ASCII: "GIF87a" or "GIF89a"
  return (
    bytes[0] === 0x47 && // G
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x38 && // 8
    (bytes[4] === 0x37 || bytes[4] === 0x39) && // 7 or 9
    bytes[5] === 0x61 // a
  );
}

export function validateGifBytes(
  bytes: Uint8Array,
  meta?: { widthPx?: number; heightPx?: number; frameCount?: number },
): GifValidationResult {
  if (!hasGifMagicBytes(bytes)) {
    return { ok: false, reason: 'Invalid GIF magic bytes (expected GIF87a or GIF89a)' };
  }
  if (bytes.byteLength > UPLOAD_LIMITS.gifMaxBytes) {
    return { ok: false, reason: `GIF exceeds ${UPLOAD_LIMITS.gifMaxBytes} byte limit` };
  }

  let widthPx = meta?.widthPx;
  let heightPx = meta?.heightPx;
  if ((widthPx === undefined || heightPx === undefined) && bytes.byteLength >= 10) {
    // GIF Logical Screen Descriptor little-endian uint16 width/height at offsets 6..9.
    widthPx = bytes[6]! | (bytes[7]! << 8);
    heightPx = bytes[8]! | (bytes[9]! << 8);
  }

  if (widthPx !== undefined && heightPx !== undefined) {
    if (
      widthPx <= 0 ||
      heightPx <= 0 ||
      widthPx > UPLOAD_LIMITS.gifMaxDimensionPx ||
      heightPx > UPLOAD_LIMITS.gifMaxDimensionPx
    ) {
      return {
        ok: false,
        reason: `GIF dimensions ${widthPx}x${heightPx} exceed ${UPLOAD_LIMITS.gifMaxDimensionPx}px limit`,
      };
    }
  }

  if (meta?.frameCount !== undefined) {
    if (meta.frameCount <= 0 || meta.frameCount > UPLOAD_LIMITS.gifMaxFrames) {
      return {
        ok: false,
        reason: `GIF frame count ${meta.frameCount} exceeds ${UPLOAD_LIMITS.gifMaxFrames} frame limit`,
      };
    }
    if (widthPx !== undefined && heightPx !== undefined) {
      const estBytes = widthPx * heightPx * 4 * meta.frameCount;
      if (estBytes > GIF_MAX_DECODED_BYTES) {
        return {
          ok: false,
          reason: `GIF decoded RGBA size (${estBytes} bytes) exceeds ${GIF_MAX_DECODED_BYTES} byte limit`,
        };
      }
    }
  }

  return { ok: true };
}

/**
 * Pure-JS `gifuct-js` fallback decoder enforcing <=15 MB, <=2048px, <=400 frames,
 * and <=64 MB total decoded RGBA memory guards.
 */
export function decodeGifFallback(bytes: Uint8Array): DecodedGif {
  const headerCheck = validateGifBytes(bytes);
  if (!headerCheck.ok) {
    throw new Error(headerCheck.reason ?? 'Invalid GIF');
  }

  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const parsed = parseGIF(copy.buffer);
  const widthPx = parsed.lsd.width;
  const heightPx = parsed.lsd.height;
  const dimCheck = validateGifBytes(bytes, { widthPx, heightPx });
  if (!dimCheck.ok) {
    throw new Error(dimCheck.reason ?? 'GIF dimensions out of bounds');
  }

  const rawFrames = decompressFrames(parsed, true);
  if (rawFrames.length === 0 || rawFrames.length > UPLOAD_LIMITS.gifMaxFrames) {
    throw new Error(
      `GIF frame count ${rawFrames.length} outside [1, ${UPLOAD_LIMITS.gifMaxFrames}]`,
    );
  }

  let totalDecodedBytes = 0;
  const frames: DecodedGifFrame[] = [];
  for (const frame of rawFrames) {
    totalDecodedBytes += frame.patch.byteLength;
    if (totalDecodedBytes > GIF_MAX_DECODED_BYTES) {
      throw new Error(`GIF decoded memory exceeds ${GIF_MAX_DECODED_BYTES} byte cap`);
    }
    frames.push({
      widthPx: frame.dims.width,
      heightPx: frame.dims.height,
      leftPx: frame.dims.left,
      topPx: frame.dims.top,
      delayMs: Math.max(20, frame.delay || 100),
      disposalType: frame.disposalType,
      rgba: frame.patch,
    });
  }

  return {
    widthPx,
    heightPx,
    frameCount: frames.length,
    totalDecodedBytes,
    frames,
  };
}

interface ScheduledGifState {
  readonly delaysMs: readonly number[];
  frameIndex: number;
  elapsedMs: number;
  paused: boolean;
}

/**
 * Coordinates animated GIF playback with a global `focusPauseGifs` override
 * and independent per-GIF pause toggles so animations never re-bake ink tiles.
 */
export class GifFrameScheduler {
  private focusPauseGifs = false;
  private readonly entries = new Map<string, ScheduledGifState>();

  getFocusPauseGifs(): boolean {
    return this.focusPauseGifs;
  }

  setFocusPauseGifs(paused: boolean): void {
    this.focusPauseGifs = paused;
  }

  registerGif(
    id: string,
    delaysMs: readonly number[],
    options: { initialFrame?: number; paused?: boolean } = {},
  ): void {
    const safeDelays = delaysMs.length > 0 ? delaysMs.map((d) => Math.max(20, d)) : [100];
    const initialFrame = Math.max(0, Math.min(safeDelays.length - 1, options.initialFrame ?? 0));
    this.entries.set(id, {
      delaysMs: safeDelays,
      frameIndex: initialFrame,
      elapsedMs: 0,
      paused: options.paused ?? false,
    });
  }

  unregisterGif(id: string): void {
    this.entries.delete(id);
  }

  setGifPaused(id: string, paused: boolean): void {
    const entry = this.entries.get(id);
    if (entry) entry.paused = paused;
  }

  toggleGifPaused(id: string): boolean {
    const entry = this.entries.get(id);
    if (!entry) return false;
    entry.paused = !entry.paused;
    return entry.paused;
  }

  isGifEffectivelyPaused(id: string): boolean {
    if (this.focusPauseGifs) return true;
    return this.entries.get(id)?.paused ?? false;
  }

  getFrameIndex(id: string): number {
    return this.entries.get(id)?.frameIndex ?? 0;
  }

  advance(dtMs: number): Record<string, number> {
    const safeDt = Math.max(0, dtMs);
    const snapshot: Record<string, number> = {};

    for (const [id, entry] of this.entries) {
      if (!this.focusPauseGifs && !entry.paused && entry.delaysMs.length > 1) {
        entry.elapsedMs += safeDt;
        let currentDelay = entry.delaysMs[entry.frameIndex]!;
        while (entry.elapsedMs >= currentDelay) {
          entry.elapsedMs -= currentDelay;
          entry.frameIndex = (entry.frameIndex + 1) % entry.delaysMs.length;
          currentDelay = entry.delaysMs[entry.frameIndex]!;
        }
      }
      snapshot[id] = entry.frameIndex;
    }

    return snapshot;
  }
}

// ---------------------------------------------------------------------------
// StrokeGroupSticker Normalization & Creation Helpers
// ---------------------------------------------------------------------------

export interface StrokeGroupStickerItemInput {
  readonly brush: BrushKind;
  readonly colorToken: CanonicalInkToken;
  readonly sizePt: number;
  readonly samplesPackedB64: string;
  readonly sampleCount: number;
}

export function normalizeStrokeGroupBounds(
  strokes: readonly (readonly Vec2[])[],
  paddingPt = 4,
): {
  originX: number;
  originY: number;
  widthPt: number;
  heightPt: number;
  normalizedStrokes: Vec2[][];
} {
  const flat: Vec2[] = [];
  for (const s of strokes) {
    for (const p of s) flat.push(p);
  }
  if (flat.length === 0) {
    return { originX: 0, originY: 0, widthPt: 1, heightPt: 1, normalizedStrokes: [] };
  }
  const bbox = computeBBox(flat);
  const pad = Math.max(0, paddingPt);
  const originX = bbox.minX - pad;
  const originY = bbox.minY - pad;
  const widthPt = Math.max(1, bbox.maxX - bbox.minX + pad * 2);
  const heightPt = Math.max(1, bbox.maxY - bbox.minY + pad * 2);
  const normalizedStrokes = strokes.map((s) =>
    s.map((p) => [p[0] - originX, p[1] - originY] as Vec2),
  );
  return { originX, originY, widthPt, heightPt, normalizedStrokes };
}

export function createStrokeGroupSticker(
  strokes: readonly StrokeGroupStickerItemInput[],
  bounds: { readonly widthPt: number; readonly heightPt: number },
): StrokeGroupSticker {
  if (strokes.length < 1 || strokes.length > 500) {
    throw new Error(`StrokeGroupSticker must contain 1..500 strokes (got ${strokes.length})`);
  }
  if (!Number.isFinite(bounds.widthPt) || bounds.widthPt <= 0) {
    throw new Error('StrokeGroupSticker widthPt must be positive');
  }
  if (!Number.isFinite(bounds.heightPt) || bounds.heightPt <= 0) {
    throw new Error('StrokeGroupSticker heightPt must be positive');
  }
  for (const s of strokes) {
    if (!s.samplesPackedB64 || s.sampleCount <= 0 || s.sizePt <= 0 || s.sizePt > 48) {
      throw new Error('Invalid stroke item inside StrokeGroupSticker');
    }
  }
  return {
    widthPt: bounds.widthPt,
    heightPt: bounds.heightPt,
    strokes: strokes.map((s) => ({
      brush: s.brush,
      colorToken: s.colorToken,
      sizePt: s.sizePt,
      samplesPackedB64: s.samplesPackedB64,
      sampleCount: s.sampleCount,
    })),
  };
}

// ---------------------------------------------------------------------------
// Laser Pointer Controller (wraps @excalidraw/laser-pointer MIT)
// ---------------------------------------------------------------------------

export class LaserPointerController {
  private readonly options: Partial<LaserPointerOptions>;
  private pointer: LaserPointer | null = null;
  private active = false;

  constructor(options: Partial<LaserPointerOptions> = {}) {
    this.options = {
      size: 6,
      streamline: 0.4,
      keepHead: true,
      ...options,
    };
  }

  start(x: number, y: number, pressure = 0.5): void {
    this.pointer = new LaserPointer(this.options);
    this.pointer.addPoint([x, y, pressure]);
    this.active = true;
  }

  addPoint(x: number, y: number, pressure = 0.5): void {
    if (!this.pointer) {
      this.start(x, y, pressure);
      return;
    }
    this.pointer.addPoint([x, y, pressure]);
  }

  end(): void {
    if (!this.pointer) return;
    this.pointer.close();
    this.active = false;
  }

  isActive(): boolean {
    return this.active;
  }

  getOutline(sizeOverride?: number): Vec2[] {
    if (!this.pointer) return [];
    const raw = this.pointer.getStrokeOutline(sizeOverride);
    return raw.map((pt) => [pt[0], pt[1]] as Vec2);
  }

  getSvgPath(sizeOverride?: number): string {
    const outline = this.getOutline(sizeOverride);
    if (outline.length === 0) return '';
    const first = outline[0]!;
    const parts = [`M ${first[0].toFixed(2)} ${first[1].toFixed(2)}`];
    for (let i = 1; i < outline.length; i++) {
      const p = outline[i]!;
      parts.push(`L ${p[0].toFixed(2)} ${p[1].toFixed(2)}`);
    }
    parts.push('Z');
    return parts.join(' ');
  }

  clear(): void {
    this.pointer = null;
    this.active = false;
  }
}

// ---------------------------------------------------------------------------
// Property-Delta Local Undo/Redo Stack (Excalidraw MIT history pattern)
// ---------------------------------------------------------------------------

export interface HistoryDelta {
  readonly targetId: string;
  readonly before: Readonly<Record<string, unknown>>;
  readonly after: Readonly<Record<string, unknown>>;
}

export interface HistoryEntry {
  readonly id: string;
  readonly label?: string;
  readonly deltas: readonly HistoryDelta[];
  readonly timestampMs: number;
}

export class DeltaHistoryStack {
  private readonly maxDepth: number;
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];

  constructor(maxDepth = 200) {
    this.maxDepth = Math.max(1, maxDepth);
  }

  record(deltas: readonly HistoryDelta[], label?: string, timestampMs = Date.now()): void {
    if (deltas.length === 0) return;
    this.undoStack.push({
      id: nanoid(10),
      ...(label !== undefined ? { label } : {}),
      deltas,
      timestampMs,
    });
    if (this.undoStack.length > this.maxDepth) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  recordElementChange(
    targetId: string,
    prev: Readonly<Record<string, unknown>>,
    next: Readonly<Record<string, unknown>>,
    label?: string,
  ): boolean {
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
    let changed = false;

    for (const key of keys) {
      const pv = prev[key];
      const nv = next[key];
      if (!Object.is(pv, nv)) {
        before[key] = pv;
        after[key] = nv;
        changed = true;
      }
    }

    if (!changed) return false;
    this.record([{ targetId, before, after }], label);
    return true;
  }

  undo(): HistoryDelta[] | null {
    const entry = this.undoStack.pop();
    if (!entry) return null;
    this.redoStack.push(entry);
    // Return deltas in reverse order so multi-step edits unwind cleanly.
    return [...entry.deltas].reverse().map((d) => ({
      targetId: d.targetId,
      before: d.after,
      after: d.before,
    }));
  }

  redo(): HistoryDelta[] | null {
    const entry = this.redoStack.pop();
    if (!entry) return null;
    this.undoStack.push(entry);
    return [...entry.deltas];
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoCount(): number {
    return this.undoStack.length;
  }

  get redoCount(): number {
    return this.redoStack.length;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}

export function applyHistoryDeltas<T extends Record<string, unknown>>(
  stateMap: ReadonlyMap<string, T>,
  deltas: readonly HistoryDelta[],
): Map<string, T> {
  const next = new Map(stateMap);
  for (const delta of deltas) {
    const current = next.get(delta.targetId);
    if (!current) continue;
    next.set(delta.targetId, {
      ...current,
      ...delta.after,
    });
  }
  return next;
}
