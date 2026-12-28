import type {
  CanvasElement,
  InkStrokeElement,
  MarkdownTextBoxElement,
  PageDescriptor,
  RectPt,
  StickyNoteElement,
  StickyNoteStock,
  TableElement,
} from '@cianotes/shared-types';
import {
  DEFAULT_STICKY_HEIGHT_PT,
  DEFAULT_STICKY_WIDTH_PT,
  getTableSizePt,
  tableCellKey,
} from '@cianotes/canvas-engine';
import {
  decodeStrokePointsFromB64,
  encodeStrokePointsToB64,
  type StrokeSamplePoint,
} from '@cianotes/sync-client';
import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';
import { NOTEBOOK_IDS } from '../dashboard/sampleData.js';
import { BUILTIN_GIF_SHAS, createUuid } from '../stickers/stickerStore.js';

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

/**
 * Seeds realistic calm academic study elements for the initial demo pages:
 * - Handwritten gel/highlighter ink strokes
 * - A Markdown + KaTeX box snapped to template baseline
 * - A rectilinear Muji Table
 * - A collapsible matte sticky note WITH a child ink annotation (`parentId: sticky.id`)
 * - A pauseable animated GIF element
 */
export function createInitialWorkspaceElements(
  notebookId: string,
  pages: readonly PageDescriptor[],
): WorkspaceElementsByPage {
  const result: WorkspaceElementsByPage = {};
  const firstPage = pages[0];
  if (!firstPage) return result;

  const isBio = notebookId === NOTEBOOK_IDS.bio204;
  const isMath = notebookId === NOTEBOOK_IDS.math301;

  const keys = generateNKeysBetween(null, null, 7);
  const stickyId = isBio ? 'sticky-bio-atp' : `sticky-${firstPage.pageId.slice(0, 8)}`;
  const childInkId = isBio ? 'ink-bio-sticky-child' : `ink-child-${firstPage.pageId.slice(0, 8)}`;

  const hlStroke = createInkStrokeElement({
    id: `hl-${firstPage.pageId.slice(0, 8)}`,
    pageId: firstPage.pageId,
    index: keys[0] ?? 'a0',
    brush: 'chisel-highlighter',
    colorToken: 'hl-ochre',
    sizePt: 14,
    nibAngleRad: Math.PI / 6,
    samples: makeStrokeSamples([
      [54, 146],
      [140, 146],
      [230, 146],
      [296, 146],
    ]),
  });

  const gelStroke = createInkStrokeElement({
    id: `gel-${firstPage.pageId.slice(0, 8)}`,
    pageId: firstPage.pageId,
    index: keys[1] ?? 'a1',
    brush: 'muji-gel',
    colorToken: 'ink-crimson',
    sizePt: 1.5,
    samples: makeStrokeSamples([
      [52, 232],
      [96, 228],
      [144, 234],
      [188, 229],
    ]),
  });

  const mdBox = createMarkdownBoxElement({
    id: `md-${firstPage.pageId.slice(0, 8)}`,
    pageId: firstPage.pageId,
    index: keys[2] ?? 'a2',
    xPt: 52,
    yPt: 112,
    widthPt: 320,
    heightPt: 88,
    markdown: isBio
      ? '### Gibbs Free Energy\n\n$$\\Delta G = \\Delta G^{\\circ\\prime} + RT \\ln \\frac{[\\mathrm{ADP}][\\mathrm{P}_i]}{[\\mathrm{ATP}]}$$\n\n- [x] Verify units in kJ/mol'
      : isMath
        ? '### Eigenvalue Condition\n\n$$A\\mathbf{v} = \\lambda\\mathbf{v}, \\quad \\det(A - \\lambda I) = 0$$\n\n- [x] Check algebraic vs. geometric multiplicity'
        : '### Key Lecture Takeaway\n\nSummarize the core equation and link a review card.\n\n- [ ] Annotate example derivation',
  });

  const table = createMujiTableElement({
    id: `tbl-${firstPage.pageId.slice(0, 8)}`,
    pageId: firstPage.pageId,
    index: keys[3] ?? 'a3',
    xPt: 52,
    yPt: 292,
    rowsPt: [28, 28, 28],
    colsPt: [110, 110, 92],
    cells: isBio
      ? {
          [tableCellKey(0, 0)]: { row: 0, col: 0, markdown: '**Pathway**', align: 'left' },
          [tableCellKey(0, 1)]: { row: 0, col: 1, markdown: '**Location**', align: 'left' },
          [tableCellKey(0, 2)]: { row: 0, col: 2, markdown: '**Net ATP**', align: 'right' },
          [tableCellKey(1, 0)]: { row: 1, col: 0, markdown: 'Glycolysis', align: 'left' },
          [tableCellKey(1, 1)]: { row: 1, col: 1, markdown: 'Cytosol', align: 'left' },
          [tableCellKey(1, 2)]: { row: 1, col: 2, markdown: '2 ATP', align: 'right' },
          [tableCellKey(2, 0)]: { row: 2, col: 0, markdown: 'TCA Cycle', align: 'left' },
          [tableCellKey(2, 1)]: { row: 2, col: 1, markdown: 'Matrix', align: 'left' },
          [tableCellKey(2, 2)]: { row: 2, col: 2, markdown: '2 GTP', align: 'right' },
        }
      : {
          [tableCellKey(0, 0)]: { row: 0, col: 0, markdown: '**Concept**', align: 'left' },
          [tableCellKey(0, 1)]: { row: 0, col: 1, markdown: '**Formula**', align: 'left' },
          [tableCellKey(0, 2)]: { row: 0, col: 2, markdown: '**Status**', align: 'right' },
          [tableCellKey(1, 0)]: { row: 1, col: 0, markdown: 'Base Case', align: 'left' },
          [tableCellKey(1, 1)]: { row: 1, col: 1, markdown: '$n = 1$', align: 'left' },
          [tableCellKey(1, 2)]: { row: 1, col: 2, markdown: 'Done', align: 'right' },
          [tableCellKey(2, 0)]: { row: 2, col: 0, markdown: 'General', align: 'left' },
          [tableCellKey(2, 1)]: { row: 2, col: 1, markdown: '$\\forall n$', align: 'left' },
          [tableCellKey(2, 2)]: { row: 2, col: 2, markdown: 'Review', align: 'right' },
        },
  });

  const sticky = createStickyNoteElement({
    id: stickyId,
    pageId: firstPage.pageId,
    index: keys[4] ?? 'a4',
    xPt: 392,
    yPt: 92,
    widthPt: 168,
    heightPt: 146,
    stock: isBio ? 'kraft' : 'sage',
    title: isBio ? 'ATP Synthase Check' : 'Margin Note',
    markdown: isBio
      ? 'Proton motive force drives **F0–F1** rotation.'
      : 'Remember to verify boundary signs before exam.',
    collapsed: false,
  });

  // Child ink stroke coordinates stored relative to sticky top-left (0..widthPt, 0..heightPt).
  const stickyChildInk = createInkStrokeElement({
    id: childInkId,
    pageId: firstPage.pageId,
    index: keys[5] ?? 'a5',
    brush: 'fountain',
    colorToken: 'ink-blueblack',
    sizePt: 1.4,
    parentId: sticky.id,
    samples: makeStrokeSamples([
      [18, 96],
      [54, 88],
      [92, 102],
      [134, 90],
    ]),
  });

  const gifElement: CanvasElement = {
    id: `gif-${firstPage.pageId.slice(0, 8)}`,
    type: 'gif',
    pageId: firstPage.pageId,
    index: keys[6] ?? 'a6',
    layer: 'dom-overlay',
    xPt: 52,
    yPt: 472,
    widthPt: 164,
    heightPt: 84,
    angleRad: 0,
    version: 1,
    versionNonce: 1,
    isDeleted: false,
    locked: false,
    parentId: null,
    assetSha256: isBio ? BUILTIN_GIF_SHAS.membrane : BUILTIN_GIF_SHAS.wave,
    naturalWidthPx: 328,
    naturalHeightPx: 168,
    frameCount: 16,
    paused: false,
    pausedFrame: 0,
  };

  result[firstPage.pageId] = [hlStroke, gelStroke, mdBox, table, sticky, stickyChildInk, gifElement];

  // Also seed a sticky + child ink annotation on BIO 204 Page 3 (Cornell Notes) so Resume Page 3 shines!
  const thirdPage = pages[2];
  if (isBio && thirdPage) {
    const p3Keys = generateNKeysBetween(null, null, 4);
    const p3Sticky = createStickyNoteElement({
      id: 'sticky-bio-p3-cornell',
      pageId: thirdPage.pageId,
      index: p3Keys[1] ?? 'a1',
      xPt: 392,
      yPt: 108,
      widthPt: 168,
      heightPt: 140,
      stock: 'sage',
      title: 'Cornell Cue Reminder',
      markdown: 'Link **proton gradient** to Slide 2 diagram.',
      collapsed: false,
    });
    const p3ChildInk = createInkStrokeElement({
      id: 'ink-bio-p3-sticky-child',
      pageId: thirdPage.pageId,
      index: p3Keys[2] ?? 'a2',
      brush: 'muji-gel',
      colorToken: 'ink-crimson',
      sizePt: 1.4,
      parentId: p3Sticky.id,
      samples: makeStrokeSamples([
        [20, 92],
        [68, 98],
        [124, 86],
      ]),
    });
    const p3Md = createMarkdownBoxElement({
      id: 'md-bio-p3-cornell',
      pageId: thirdPage.pageId,
      index: p3Keys[0] ?? 'a0',
      xPt: 182,
      yPt: 120,
      widthPt: 196,
      heightPt: 92,
      markdown: '### Glycolysis Summary\n\nNet **2 ATP + 2 NADH** in the cytosol.',
    });
    const p3Gif: CanvasElement = {
      id: 'gif-bio-p3',
      type: 'gif',
      pageId: thirdPage.pageId,
      index: p3Keys[3] ?? 'a3',
      layer: 'dom-overlay',
      xPt: 182,
      yPt: 256,
      widthPt: 152,
      heightPt: 78,
      angleRad: 0,
      version: 1,
      versionNonce: 1,
      isDeleted: false,
      locked: false,
      parentId: null,
      assetSha256: BUILTIN_GIF_SHAS.membrane,
      naturalWidthPx: 304,
      naturalHeightPx: 156,
      frameCount: 16,
      paused: false,
      pausedFrame: 0,
    };
    result[thirdPage.pageId] = [p3Md, p3Sticky, p3ChildInk, p3Gif];
  }

  return result;
}
