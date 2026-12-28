import type {
  CanvasElement,
  InkStrokeElement,
  MarkdownTextBoxElement,
  RectPt,
  StickyNoteElement,
  StickyNoteStock,
  TableElement,
} from '@cianotes/shared-types';
import {
  DEFAULT_STICKY_HEIGHT_PT,
  DEFAULT_STICKY_WIDTH_PT,
  getTableSizePt,
} from '@cianotes/canvas-engine';
import {
  decodeStrokePointsFromB64,
  encodeStrokePointsToB64,
  type StrokeSamplePoint,
} from '@cianotes/sync-client';
import { generateKeyBetween } from 'fractional-indexing';
import { createUuid } from '../stickers/stickerStore.js';

export type WorkspaceTool =
  | 'select'
  | 'pen'
  | 'eraser'
  | 'shape'
  | 'lasso'
  | 'text'
  | 'sticky'
  | 'table'
  | 'laser';

export type EraserMode = 'whole' | 'split';

export type DockSide = 'left' | 'right';

export interface JumpHighlightTarget {
  readonly pageId: string;
  readonly rectPt: RectPt;
}

export interface LassoContextPayload {
  readonly pageId: string;
  readonly pageNumber: number;
  readonly lassoPngBase64: string;
  readonly rectPt: RectPt;
  readonly slideText?: string;
}

export type WorkspaceElementsByPage = Record<string, CanvasElement[]>;

export function makeStrokeSamples(
  coords: readonly (readonly [number, number])[],
  pressure = 0.6,
  tiltX = 0,
  tiltY = 0,
): StrokeSamplePoint[] {
  return coords.map(([x, y], idx) => ({
    x,
    y,
    pressure,
    tiltX,
    tiltY,
    dt: idx === 0 ? 0 : 12,
  }));
}

export function decodeStrokeToSamples(stroke: Pick<InkStrokeElement, 'samplesPackedB64'>) {
  return decodeStrokePointsFromB64(stroke.samplesPackedB64).map((p) => ({
    x: p.x,
    y: p.y,
    pressure: p.pressure,
    tiltX: p.tiltX,
    tiltY: p.tiltY,
  }));
}

export function getStrokeBoundsPt(
  points: readonly { readonly x: number; readonly y: number }[],
  sizePt: number,
): { xPt: number; yPt: number; widthPt: number; heightPt: number } {
  if (points.length === 0) {
    return { xPt: 0, yPt: 0, widthPt: Math.max(1, sizePt), heightPt: Math.max(1, sizePt) };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const pad = Math.max(1, sizePt * 0.6);
  return {
    xPt: minX - pad,
    yPt: minY - pad,
    widthPt: Math.max(1, maxX - minX + pad * 2),
    heightPt: Math.max(1, maxY - minY + pad * 2),
  };
}

export function createInkStrokeElement(params: {
  id?: string;
  pageId: string;
  index: string;
  brush: InkStrokeElement['brush'];
  colorToken: InkStrokeElement['colorToken'];
  sizePt: number;
  nibAngleRad?: number;
  samples: readonly StrokeSamplePoint[];
  parentId?: string | null;
  capStart?: boolean;
  capEnd?: boolean;
}): InkStrokeElement {
  const bounds = getStrokeBoundsPt(params.samples, params.sizePt);
  return {
    id: params.id ?? createUuid(),
    type: 'stroke',
    pageId: params.pageId,
    index: params.index,
    layer: params.brush === 'chisel-highlighter' ? 'highlighter' : 'ink-and-shapes',
    xPt: bounds.xPt,
    yPt: bounds.yPt,
    widthPt: bounds.widthPt,
    heightPt: bounds.heightPt,
    angleRad: 0,
    version: 1,
    versionNonce: 1,
    isDeleted: false,
    locked: false,
    parentId: params.parentId ?? null,
    brush: params.brush,
    colorToken: params.colorToken,
    sizePt: params.sizePt,
    ...(params.nibAngleRad !== undefined ? { nibAngleRad: params.nibAngleRad } : {}),
    samplesPackedB64: encodeStrokePointsToB64(params.samples),
    sampleCount: params.samples.length,
    capStart: params.capStart ?? true,
    capEnd: params.capEnd ?? true,
  };
}

export function createStickyNoteElement(params: {
  id?: string;
  pageId: string;
  index: string;
  xPt: number;
  yPt: number;
  widthPt?: number;
  heightPt?: number;
  stock?: StickyNoteStock;
  title: string;
  markdown: string;
  collapsed?: boolean;
}): StickyNoteElement {
  return {
    id: params.id ?? createUuid(),
    type: 'sticky',
    pageId: params.pageId,
    index: params.index,
    layer: 'dom-overlay',
    xPt: params.xPt,
    yPt: params.yPt,
    widthPt: params.widthPt ?? DEFAULT_STICKY_WIDTH_PT,
    heightPt: params.heightPt ?? DEFAULT_STICKY_HEIGHT_PT,
    angleRad: 0,
    version: 1,
    versionNonce: 1,
    isDeleted: false,
    locked: false,
    parentId: null,
    collapsed: params.collapsed ?? false,
    stock: params.stock ?? 'kraft',
    title: params.title,
    markdown: params.markdown,
  };
}

export function createMarkdownBoxElement(params: {
  id?: string;
  pageId: string;
  index: string;
  xPt: number;
  yPt: number;
  widthPt?: number;
  heightPt?: number;
  markdown: string;
  fontFamily?: MarkdownTextBoxElement['fontFamily'];
  snapToTemplateLines?: boolean;
}): MarkdownTextBoxElement {
  return {
    id: params.id ?? createUuid(),
    type: 'markdown',
    pageId: params.pageId,
    index: params.index,
    layer: 'dom-overlay',
    xPt: params.xPt,
    yPt: params.yPt,
    widthPt: params.widthPt ?? 300,
    heightPt: params.heightPt ?? 84,
    angleRad: 0,
    version: 1,
    versionNonce: 1,
    isDeleted: false,
    locked: false,
    parentId: null,
    markdown: params.markdown,
    fontFamily: params.fontFamily ?? 'serif',
    fontSizePt: 11.5,
    colorToken: 'ink-sumi',
    snapToTemplateLines: params.snapToTemplateLines ?? true,
  };
}

export function createMujiTableElement(params: {
  id?: string;
  pageId: string;
  index: string;
  xPt: number;
  yPt: number;
  rowsPt: number[];
  colsPt: number[];
  cells: TableElement['cells'];
}): TableElement {
  const { widthPt, heightPt } = getTableSizePt({ rowsPt: params.rowsPt, colsPt: params.colsPt });
  return {
    id: params.id ?? createUuid(),
    type: 'table',
    pageId: params.pageId,
    index: params.index,
    layer: 'dom-overlay',
    xPt: params.xPt,
    yPt: params.yPt,
    widthPt,
    heightPt,
    angleRad: 0,
    version: 1,
    versionNonce: 1,
    isDeleted: false,
    locked: false,
    parentId: null,
    rowsPt: params.rowsPt,
    colsPt: params.colsPt,
    cells: params.cells,
  };
}

export function nextElementIndex(elements: readonly CanvasElement[]): string {
  let maxKey: string | null = null;
  for (const el of elements) {
    if (maxKey === null || el.index > maxKey) {
      maxKey = el.index;
    }
  }
  return generateKeyBetween(maxKey, null);
}
