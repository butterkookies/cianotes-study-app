import { describe, expect, it, vi } from 'vitest';
import type {
  InkStrokeElement,
  PageDescriptor,
  StickyNoteElement,
  TableElement,
} from '@cianotes/shared-types';
import {
  COLLAPSED_STICKY_TAB_SIZE_PT,
  CanvasInputFsm,
  DEFAULT_PINNED_PEN_PRESETS,
  DeltaHistoryStack,
  DwellHoldDetector,
  FOUNTAIN_FRAG,
  FOUNTAIN_VERT,
  GIF_MAX_DECODED_BYTES,
  GRAPHITE_FRAG,
  GRAPHITE_VERT,
  GifFrameScheduler,
  LaserPointerController,
  MUJI_GEL_SIZES_PT,
  OneEuroFilter2D,
  PF_SCALE,
  POST_LIFT_COOLDOWN_MS,
  SharedWebGLInkRenderer,
  SurfaceSpatialIndex,
  applyHistoryDeltas,
  classifyScribbleErase,
  computeFountainEffectivePressure,
  computeGraphiteParams,
  computeShapeMoments,
  computeStylusTilt,
  computeSurfacePlacements,
  convexHull,
  createStrokeGroupSticker,
  createSurfaceAdapter,
  cutStroke,
  cutStrokeWithMeta,
  decodeGifFallback,
  filterVisibleElements,
  findWholeStrokesToErase,
  fitCircleTaubin,
  fitEllipseTaubin,
  generateChiselHighlighterRibbon,
  generateFountainOutline,
  generateGraphiteStripVertices,
  generateMujiGelOutline,
  generateProceduralPaperGrainData,
  getCameraClampBounds,
  getChildElements,
  getDirtyTileKeysForBounds,
  getStickyBoundsPt,
  getTableCellRectPt,
  getTableSizePt,
  isHardwarePressureSupported,
  normalizeStrokeGroupBounds,
  outlineToPoints,
  outlineToQuadraticSvgPath,
  parseTableCellKey,
  parseTileKey,
  pointInPolygon,
  pointToSegmentDistance,
  polygonArea,
  polylineArcLength,
  principalAxes,
  rdpSimplify,
  refit,
  requestDelegatedInkTrail,
  resamplePolyline,
  resizeTableCol,
  resizeTableRow,
  resolveInkColorForTheme,
  resolveStylusToolOverride,
  screenToWorld,
  segmentsIntersect,
  snapYToTemplateBaseline,
  surfaceLocalToStickyLocal,
  surfaceLocalToWorld,
  tableCellKey,
  toggleStickyCollapsed,
  trySnapShape,
  validateGifBytes,
  vecDist,
  vecDot,
  worldToScreen,
  worldToSurfaceLocal,
  type EraserStroke,
  type StrokeSample,
  type Vec2,
} from '../index.js';

const PAGE_1 = '11111111-1111-4111-8111-111111111111';
const PAGE_2 = '22222222-2222-4222-8222-222222222222';
const PAGE_3 = '33333333-3333-4333-8333-333333333333';
const PAGE_INF = '44444444-4444-4444-8444-444444444444';

type PaperPageDescriptor = Extract<PageDescriptor, { kind: 'paper' }>;
type InfinitePageDescriptor = Extract<PageDescriptor, { kind: 'infinite' }>;

function makePaperPage(pageId: string, w: number, h: number, index: string): PaperPageDescriptor {
  return {
    pageId,
    kind: 'paper',
    index,
    templateId: 'ruled',
    paperStock: 'muji-ivory',
    grainIntensity: 'subtle',
    widthPt: w,
    heightPt: h,
    bookmarked: false,
    hasAnnotations: false,
    thumbRev: 0,
  };
}

function makeInfinitePage(pageId: string, index: string): InfinitePageDescriptor {
  return {
    pageId,
    kind: 'infinite',
    index,
    bounds: null,
    templateId: 'dot',
    paperStock: 'muji-ivory',
    grainIntensity: 'subtle',
    bookmarked: false,
    hasAnnotations: false,
    thumbRev: 0,
  };
}

function makeRegularPolygon(cx: number, cy: number, r: number, sides: number, rotRad = 0, stepsPerEdge = 10): Vec2[] {
  const verts: Vec2[] = [];
  for (let i = 0; i < sides; i++) {
    const a = rotRad + (i / sides) * Math.PI * 2;
    verts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  const pts: Vec2[] = [];
  for (let i = 0; i < sides; i++) {
    const a = verts[i]!;
    const b = verts[(i + 1) % sides]!;
    for (let s = 0; s < stepsPerEdge; s++) {
      const t = s / stepsPerEdge;
      pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  pts.push(verts[0]!);
  return pts;
}

function makeScribblePoints(
  x0: number,
  y0: number,
  width: number,
  height: number,
  passes: number,
  tStart: number,
  tEnd: number,
  tiltMag = 0.1,
): StrokeSample[] {
  const pts: StrokeSample[] = [];
  const totalSamples = passes * 10;
  for (let i = 0; i <= totalSamples; i++) {
    const u = i / totalSamples;
    const passFloat = u * passes;
    const passIdx = Math.min(passes - 1, Math.floor(passFloat));
    const localT = passFloat - passIdx;
    const x = passIdx % 2 === 0 ? x0 + localT * width : x0 + (1 - localT) * width;
    const y = y0 + u * height;
    pts.push({
      x,
      y,
      pressure: 0.6,
      tMs: tStart + u * (tEnd - tStart),
      tiltMag,
      tiltAzimuth: 0,
    });
  }
  return pts;
}

/** Minimal valid 1x1 animated 1-frame GIF89a binary for gifuct-js decoding test. */
function makeMinimalGif89a(): Uint8Array {
  return new Uint8Array([
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61, // Header GIF89a
    0x01, 0x00, 0x01, 0x00, // Logical screen 1x1
    0x80, 0x00, 0x00, // GCT flag, 2 colors
    0xff, 0x00, 0x00, // Color 0: red
    0x00, 0x00, 0x00, // Color 1: black
    0x21, 0xf9, 0x04, 0x00, 0x0a, 0x00, 0x00, 0x00, // GCE delay 100ms
    0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, // Image descriptor 1x1
    0x02, 0x02, 0x44, 0x01, 0x00, // LZW image data
    0x3b, // Trailer
  ]);
}

describe('geometry.ts', () => {
  it('computes vector, segment distance, and intersection accurately', () => {
    expect(vecDist([0, 0], [3, 4])).toBeCloseTo(5);
    expect(vecDot([2, 3], [4, -1])).toBe(5);
    expect(pointToSegmentDistance([5, 3], [0, 0], [10, 0])).toBeCloseTo(3);
    expect(segmentsIntersect([0, 0], [10, 10], [0, 10], [10, 0])).toBe(true);
    expect(segmentsIntersect([0, 0], [4, 0], [5, 0], [9, 0])).toBe(false);
  });

  it('computes convex hull, area, and point-in-polygon', () => {
    const pts: Vec2[] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [5, 5],
      [2, 8],
    ];
    const hull = convexHull(pts);
    expect(hull).toHaveLength(4);
    expect(polygonArea(hull)).toBeCloseTo(100);
    expect(pointInPolygon([5, 5], hull)).toBe(true);
    expect(pointInPolygon([12, 5], hull)).toBe(false);
  });

  it('simplifies via RDP and resamples to exactly 64 equidistant samples', () => {
    const line: Vec2[] = [
      [0, 0],
      [10, 0.1],
      [20, -0.1],
      [30, 0],
    ];
    expect(rdpSimplify(line, 0.5)).toEqual([
      [0, 0],
      [30, 0],
    ]);
    const resampled = resamplePolyline([[0, 0], [100, 0]], 64);
    expect(resampled).toHaveLength(64);
    expect(polylineArcLength(resampled)).toBeCloseTo(100, 4);
    expect(vecDist(resampled[0]!, resampled[1]!)).toBeCloseTo(100 / 63, 4);
  });

  it('fits circles and rotated ellipses via Taubin / Halir-Flusser', () => {
    const circlePts: Vec2[] = [];
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      circlePts.push([50 + Math.cos(a) * 30, -20 + Math.sin(a) * 30]);
    }
    const cf = fitCircleTaubin(circlePts);
    expect(cf).not.toBeNull();
    expect(cf!.cx).toBeCloseTo(50, 2);
    expect(cf!.cy).toBeCloseTo(-20, 2);
    expect(cf!.radius).toBeCloseTo(30, 2);
    expect(cf!.normalizedError).toBeLessThan(1e-4);

    const rot = Math.PI / 6;
    const ellipsePts: Vec2[] = [];
    for (let i = 0; i < 64; i++) {
      const t = (i / 64) * Math.PI * 2;
      const lx = Math.cos(t) * 60;
      const ly = Math.sin(t) * 30;
      ellipsePts.push([
        100 + lx * Math.cos(rot) - ly * Math.sin(rot),
        80 + lx * Math.sin(rot) + ly * Math.cos(rot),
      ]);
    }
    const ef = fitEllipseTaubin(ellipsePts);
    expect(ef).not.toBeNull();
    expect(ef!.cx).toBeCloseTo(100, 1);
    expect(ef!.cy).toBeCloseTo(80, 1);
    expect(ef!.rx).toBeCloseTo(60, 1);
    expect(ef!.ry).toBeCloseTo(30, 1);
    expect(ef!.aspectRatio).toBeCloseTo(2, 1);
    expect(ef!.normalizedError).toBeLessThan(1e-3);
  });

  it('computes PCA and shape moments matching rect vs ellipse vs diamond', () => {
    const linePts: Vec2[] = [
      [0, 0],
      [50, 0],
      [100, 0],
    ];
    const linePca = principalAxes(linePts);
    expect(linePca.elongation).toBeCloseTo(0, 6);

    const rectPts = makeRegularPolygon(0, 0, 50, 4, Math.PI / 4, 16);
    const rectM = computeShapeMoments(rectPts);
    expect(rectM.hullFillRatio).toBeGreaterThan(0.92);
    expect(rectM.kurtosisProduct).toBeLessThan(2.1);

    const circlePts: Vec2[] = [];
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      circlePts.push([Math.cos(a) * 50, Math.sin(a) * 50]);
    }
    const circleM = computeShapeMoments(circlePts);
    expect(circleM.kurtosisProduct).toBeCloseTo(2.25, 1);
    expect(circleM.hullFillRatio).toBeCloseTo(Math.PI / 4, 1);
  });
});

describe('surface.ts', () => {
  it('places heterogeneous pages in continuous-vertical, single-page, and two-page-spread', () => {
    const slide = makePaperPage(PAGE_1, 960, 540, 'a0');
    const a4 = makePaperPage(PAGE_2, 595.28, 841.89, 'a1');
    const b5 = makePaperPage(PAGE_3, 515.91, 728.5, 'a2');

    const vert = computeSurfacePlacements([slide, a4, b5], 'continuous-vertical');
    expect(vert).toHaveLength(3);
    expect(vert[0]).toMatchObject({ worldOriginXPt: -480, worldOriginYPt: 0 });
    expect(vert[1]!.worldOriginXPt).toBeCloseTo(-595.28 / 2);
    expect(vert[1]!.worldOriginYPt).toBeCloseTo(540 + 24);
    expect(vert[2]!.worldOriginYPt).toBeCloseTo(540 + 24 + 841.89 + 24);

    const single = computeSurfacePlacements([slide, a4], 'single-page', { activePageIndex: 1 });
    expect(single).toHaveLength(1);
    expect(single[0]!.worldOriginXPt).toBeCloseTo(-595.28 / 2);
    expect(single[0]!.worldOriginYPt).toBe(0);

    const spread = computeSurfacePlacements([slide, a4], 'two-page-spread');
    expect(spread).toHaveLength(2);
    expect(spread[0]!.worldOriginXPt).toBeCloseTo(-960 - 8);
    expect(spread[1]!.worldOriginXPt).toBeCloseTo(8);
  });

  it('supports InfinitePage (boundsPt: null) with disabled camera clamp and negative tile hashing', () => {
    const inf: PageDescriptor = makeInfinitePage(PAGE_INF, 'a0');
    const placements = computeSurfacePlacements([inf], 'infinite');
    expect(placements[0]).toEqual({
      pageId: PAGE_INF,
      worldOriginXPt: 0,
      worldOriginYPt: 0,
      boundsPt: null,
    });

    const clampBounds = getCameraClampBounds(placements);
    expect(clampBounds?.clampCamera).toBe(false);

    const adapter = createSurfaceAdapter(inf, placements[0]!);
    expect(adapter.clampCamera).toBe(false);
    expect(adapter.containsWorldPoint(-50000, 99999)).toBe(true);

    const cam = { xPt: -100, yPt: -50, zoom: 2, viewportWidthPx: 800, viewportHeightPx: 600 };
    const world = screenToWorld(200, 100, cam);
    expect(world).toEqual([0, 0]);
    expect(worldToScreen(0, 0, cam)).toEqual([200, 100]);
    expect(worldToSurfaceLocal(25, 35, placements[0]!)).toEqual([25, 35]);
    expect(surfaceLocalToWorld(25, 35, placements[0]!)).toEqual([25, 35]);

    const keys = getDirtyTileKeysForBounds({ x: -100, y: -600, w: 700, h: 700 }, 512, 1);
    expect(keys).toContain('-1:-2');
    expect(keys).toContain('0:0');
    expect(keys).toContain('1:0');
    expect(parseTileKey('-1:-2')).toEqual({ tx: -1, ty: -2 });
  });
});

describe('filters.ts', () => {
  it('smooths slow jitter with 1-Euro filter and detects constant stylus pressure', () => {
    const f = new OneEuroFilter2D({ minCutoff: 1.4, beta: 0.035 });
    const noisy = Array.from({ length: 20 }, (_, i) => ({
      x: i * 0.5 + (i % 2 === 0 ? 1.5 : -1.5),
      y: i % 2 === 0 ? 1.5 : -1.5,
      tMs: i * 8,
    }));
    const filtered = f.filterBatch(noisy);
    const rawVar = noisy.reduce((acc, p) => acc + p.y * p.y, 0) / noisy.length;
    const filtVar = filtered.reduce((acc, p) => acc + p.y * p.y, 0) / filtered.length;
    expect(filtVar).toBeLessThan(rawVar * 0.35);

    expect(
      isHardwarePressureSupported([{ pressure: 0.5 }, { pressure: 0.5 }, { pressure: 0.5 }]),
    ).toBe(false);
    expect(
      isHardwarePressureSupported([{ pressure: 0.2 }, { pressure: 0.5 }, { pressure: 0.8 }]),
    ).toBe(true);
  });

  it('bounds refit() movement to <= 0.6pt and pins sharp corners >= 70°', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 20, y: 0 }, // 90° corner follows
      { x: 20, y: 10 },
      { x: 20, y: 20 },
    ];
    const smoothed = refit(pts, 70, 0.6);
    expect(smoothed[0]).toEqual({ x: 0, y: 0 });
    expect(smoothed[2]).toEqual({ x: 20, y: 0 }); // Sharp 90° corner pinned exactly
    expect(smoothed[4]).toEqual({ x: 20, y: 20 });

    const jittery = Array.from({ length: 12 }, (_, i) => ({
      x: i * 2,
      y: i % 2 === 0 ? 0 : 4,
    }));
    const clamped = refit(jittery, 70, 0.6);
    for (let i = 0; i < jittery.length; i++) {
      const d = Math.hypot(clamped[i]!.x - jittery[i]!.x, clamped[i]!.y - jittery[i]!.y);
      expect(d).toBeLessThanOrEqual(0.6 + 1e-9);
    }
  });
});

describe('brushes.ts & shaders.ts', () => {
  it('exposes calibrated Muji sizes, PF_SCALE=4, 6 pinned presets, and theme LUT resolution', () => {
    expect(PF_SCALE).toBe(4);
    expect(MUJI_GEL_SIZES_PT).toEqual({ '0.38mm': 1.08, '0.5mm': 1.42, '0.7mm': 1.98 });
    expect(DEFAULT_PINNED_PEN_PRESETS).toHaveLength(6);

    expect(resolveInkColorForTheme('ink-sumi', 'light')).toMatchObject({
      hex: '#23211E',
      blendMode: 'source-over',
    });
    expect(resolveInkColorForTheme('ink-sumi', 'night')).toMatchObject({
      hex: '#EAE5DC',
      blendMode: 'source-over',
    });
    expect(resolveInkColorForTheme('hl-ochre', 'light')).toMatchObject({
      blendMode: 'multiply',
      alpha: 0.38,
      isHighlighter: true,
    });
    expect(resolveInkColorForTheme('hl-ochre', 'night')).toMatchObject({
      blendMode: 'screen',
      alpha: 0.28,
      isHighlighter: true,
    });
  });

  it('generates Gel, Fountain, 30° Chisel Ribbon, and Graphite tilt vertices', () => {
    const samples: StrokeSample[] = [
      { x: 10, y: 10, pressure: 0.5, tMs: 0, tiltX: 0, tiltY: 0 },
      { x: 30, y: 10, pressure: 0.7, tMs: 40, tiltX: 30, tiltY: 40 },
      { x: 50, y: 20, pressure: 0.4, tMs: 80, tiltX: 45, tiltY: 45 },
    ];
    const gel = generateMujiGelOutline(samples, MUJI_GEL_SIZES_PT['0.5mm']);
    expect(gel.length).toBeGreaterThan(6);
    expect(outlineToQuadraticSvgPath(gel)).toMatch(/^M .+ Q .+ Z$/);
    expect(outlineToPoints([[4, 8]])).toEqual([[1, 2]]);

    const fountain = generateFountainOutline(samples, 1.42);
    expect(fountain.length).toBeGreaterThan(6);
    const pSlow = computeFountainEffectivePressure(0.5, 50, Math.PI / 2, 0);
    const pFast = computeFountainEffectivePressure(0.5, 1100, 0, 0);
    expect(pSlow).toBeGreaterThan(pFast);

    const chisel = generateChiselHighlighterRibbon(samples, 12);
    expect(chisel.polygon).toHaveLength(6);
    expect(chisel.svgPath).toContain('Z');

    const tilt = computeStylusTilt(39, 52); // hypot = 65 -> tau = 1
    expect(tilt.tiltMag).toBeCloseTo(1);
    const gParamsFlat = computeGraphiteParams(2, 1);
    expect(gParamsFlat.widthPt).toBeCloseTo(8.4);
    expect(gParamsFlat.maxAlpha).toBeCloseTo(0.42);
    const gParamsUpright = computeGraphiteParams(2, 0);
    expect(gParamsUpright.widthPt).toBeCloseTo(2);
    expect(gParamsUpright.maxAlpha).toBeCloseTo(0.88);

    const strip = generateGraphiteStripVertices(samples, 1.6);
    expect(strip.vertexCount).toBe(6);
    expect(strip.surfacePts.length).toBe(12);
  });

  it('uses world-UV v_surfacePt / 64.0 and never gl_FragCoord in GLSL ES 3.00 shaders', () => {
    expect(GRAPHITE_VERT).toContain('#version 300 es');
    expect(GRAPHITE_FRAG).toContain('#version 300 es');
    expect(GRAPHITE_FRAG).toContain('v_surfacePt / 64.0');
    expect(GRAPHITE_FRAG).not.toContain('gl_FragCoord');
    expect(FOUNTAIN_VERT).toContain('#version 300 es');
    expect(FOUNTAIN_FRAG).toContain('smoothstep(0.65, 0.95, v_edgeDist) * 0.14');
    expect(FOUNTAIN_FRAG).not.toContain('gl_FragCoord');

    const grain = generateProceduralPaperGrainData(64);
    expect(grain).toBeInstanceOf(Uint8Array);
    expect(grain.byteLength).toBe(64 * 64);
  });

  it('wires webglcontextlost and webglcontextrestored listeners in SharedWebGLInkRenderer', () => {
    const listeners = new Map<string, EventListener>();
    const fakeCanvas = {
      addEventListener: vi.fn((type: string, cb: EventListener) => listeners.set(type, cb)),
      removeEventListener: vi.fn((type: string) => listeners.delete(type)),
      getContext: vi.fn(() => null),
    } as unknown as HTMLCanvasElement;

    const onLost = vi.fn();
    const onRestored = vi.fn();
    const renderer = new SharedWebGLInkRenderer(fakeCanvas, {
      onContextLost: onLost,
      onContextRestored: onRestored,
    });
    expect(renderer.init()).toBe(false);
    expect(listeners.has('webglcontextlost')).toBe(true);
    expect(listeners.has('webglcontextrestored')).toBe(true);

    const preventDefault = vi.fn();
    listeners.get('webglcontextlost')?.({ preventDefault } as unknown as Event);
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(renderer.isLost).toBe(true);
    expect(onLost).toHaveBeenCalledTimes(1);

    listeners.get('webglcontextrestored')?.({} as Event);
    expect(renderer.isLost).toBe(false);
    expect(onRestored).toHaveBeenCalledTimes(1);

    renderer.dispose();
    expect(listeners.size).toBe(0);
  });
});

describe('spatial.ts & eraser.ts', () => {
  it('indexes, updates, queries, and erases unlocked whole strokes via RBush', () => {
    const index = new SurfaceSpatialIndex();
    const s1: EraserStroke = {
      id: 's1',
      pageId: PAGE_1,
      sizePt: 2,
      points: [
        { x: 0, y: 10, pressure: 0.5, tiltMag: 0, tiltAzimuth: 0 },
        { x: 100, y: 10, pressure: 0.5, tiltMag: 0, tiltAzimuth: 0 },
      ],
    };
    const sLocked: EraserStroke = {
      id: 's2',
      pageId: PAGE_1,
      sizePt: 2,
      locked: true,
      points: [
        { x: 0, y: 10, pressure: 0.5, tiltMag: 0, tiltAzimuth: 0 },
        { x: 100, y: 10, pressure: 0.5, tiltMag: 0, tiltAzimuth: 0 },
      ],
    };

    index.upsert({ id: 's1', pageId: PAGE_1, minX: 0, minY: 9, maxX: 100, maxY: 11, locked: false, createdAtMs: 0, kind: 'stroke' });
    index.upsert({ id: 's2', pageId: PAGE_1, minX: 0, minY: 9, maxX: 100, maxY: 11, locked: true, createdAtMs: 0, kind: 'stroke' });
    expect(index.size(PAGE_1)).toBe(2);

    const map = new Map([
      ['s1', s1],
      ['s2', sLocked],
    ]);
    expect(findWholeStrokesToErase(index, PAGE_1, map, [50, 0], [50, 20], 4)).toEqual(['s1']);

    index.remove('s1');
    expect(index.size(PAGE_1)).toBe(1);
    index.clear(PAGE_1);
    expect(index.size()).toBe(0);
  });

  it('splits a stroke into 2 children via 14-iteration cutStroke() with flat cut caps', () => {
    let seq = 0;
    const stroke: EraserStroke = {
      id: 'orig',
      pageId: PAGE_1,
      sizePt: 2,
      capStart: true,
      capEnd: true,
      points: [
        { x: 0, y: 0, pressure: 0.2, tiltMag: 0.1, tiltAzimuth: 0 },
        { x: 100, y: 0, pressure: 0.8, tiltMag: 0.5, tiltAzimuth: 1.0 },
      ],
    };

    const res = cutStrokeWithMeta(stroke, [50, -5], [50, 5], 10, () => `cut-${++seq}`);
    expect(res.changed).toBe(true);
    expect(res.pieces).toHaveLength(2);

    const left = res.pieces[0]!;
    const right = res.pieces[1]!;
    expect(left.capStart).toBe(true);
    expect(left.capEnd).toBe(false);
    expect(right.capStart).toBe(false);
    expect(right.capEnd).toBe(true);

    // Radius = eraserRadius (10) + sizePt/2 (1) = 11 -> cut around x = 39 and x = 61
    expect(left.points[left.points.length - 1]!.x).toBeCloseTo(39, 1);
    expect(right.points[0]!.x).toBeCloseTo(61, 1);
    expect(left.points[left.points.length - 1]!.pressure).toBeCloseTo(0.2 + 0.6 * 0.39, 2);
    expect(right.points[0]!.tiltMag).toBeCloseTo(0.1 + 0.4 * 0.61, 2);

    // Erasing entire stroke returns 0 pieces.
    expect(cutStroke(stroke, [0, 0], [100, 0], 10)).toHaveLength(0);

    // Erasing start trims into 1 piece with capStart = false, capEnd = true.
    const trimmed = cutStroke(stroke, [0, 0], [20, 0], 5);
    expect(trimmed).toHaveLength(1);
    expect(trimmed[0]!.capStart).toBe(false);
    expect(trimmed[0]!.capEnd).toBe(true);
  });
});

describe('scribbleErase.ts', () => {
  function setupTarget(pageId = PAGE_1, createdAtMs = 0, locked = false) {
    const index = new SurfaceSpatialIndex();
    const targetPts: Vec2[] = [
      [15, 25],
      [85, 25],
    ];
    index.upsert({
      id: 't1',
      pageId,
      minX: 15,
      minY: 24,
      maxX: 85,
      maxY: 26,
      locked,
      createdAtMs,
      kind: 'stroke',
    });
    const targets = new Map([
      ['t1', { id: 't1', pageId, points: targetPts, locked, createdAtMs }],
    ]);
    return { index, targets };
  }

  it('passes all 6 gates on valid zigzag scratch-out over underlying ink', () => {
    const { index, targets } = setupTarget(PAGE_1, 0, false);
    const scribble = makeScribblePoints(10, 10, 80, 30, 6, 1000, 1600, 0.1);
    const res = classifyScribbleErase(
      {
        tool: 'muji-gel',
        points: scribble,
        startTimeMs: 1000,
        endTimeMs: 1600,
        zoom: 1,
        pageId: PAGE_1,
        strokeSizePt: 1.42,
      },
      index,
      targets,
    );
    expect(res.isScribbleErase).toBe(true);
    expect(res.failedGate).toBeNull();
    expect(res.targetIds).toEqual(['t1']);
  });

  it('enforces Gate 1 (pencil tilt exemption), Gate 2..5, and Gate 6 Empty-Paper Rule', () => {
    const { index, targets } = setupTarget(PAGE_1, 0, false);
    const basePts = makeScribblePoints(10, 10, 80, 30, 6, 1000, 1600, 0.6);

    // Gate 1: Graphite pencil broad-side tilt > 0.48 aborts immediately.
    const g1 = classifyScribbleErase(
      { tool: 'graphite-pencil', points: basePts, startTimeMs: 1000, endTimeMs: 1600, zoom: 1, pageId: PAGE_1 },
      index,
      targets,
    );
    expect(g1.isScribbleErase).toBe(false);
    expect(g1.failedGate).toBe('gate-1-pencil-tilt');

    // Gate 2: Too short duration / length.
    const g2 = classifyScribbleErase(
      { tool: 'muji-gel', points: basePts, startTimeMs: 1000, endTimeMs: 1050, zoom: 1, pageId: PAGE_1 },
      index,
      targets,
    );
    expect(g2.failedGate).toBe('gate-2-duration-length');

    // Gate 3: Straight monotonic stroke fails tortuosity.
    const monotonic: StrokeSample[] = Array.from({ length: 20 }, (_, i) => ({
      x: i * 6,
      y: 25,
      pressure: 0.5,
      tMs: 1000 + i * 20,
    }));
    const g3 = classifyScribbleErase(
      { tool: 'muji-gel', points: monotonic, startTimeMs: 1000, endTimeMs: 1400, zoom: 1, pageId: PAGE_1 },
      index,
      targets,
    );
    expect(g3.failedGate).toBe('gate-3-tortuosity');

    // Gate 4: Smooth circular coil has high tortuosity but < 3 PCA hairpin reversals.
    const coil: StrokeSample[] = Array.from({ length: 80 }, (_, i) => {
      const a = (i / 20) * Math.PI * 2;
      const r = 30;
      return { x: 50 + Math.cos(a) * r, y: 25 + Math.sin(a) * r, pressure: 0.5, tMs: 1000 + i * 10 };
    });
    const g4 = classifyScribbleErase(
      { tool: 'muji-gel', points: coil, startTimeMs: 1000, endTimeMs: 1800, zoom: 1, pageId: PAGE_1 },
      index,
      targets,
    );
    expect(g4.failedGate).toBe('gate-4-pca-reversals');

    // Gate 5: Wide sparse zigzag fails hull density (< 0.32).
    const sparse = makeScribblePoints(0, 0, 200, 120, 4, 1000, 1600, 0);
    const g5 = classifyScribbleErase(
      { tool: 'muji-gel', points: sparse, startTimeMs: 1000, endTimeMs: 1600, zoom: 1, pageId: PAGE_1, strokeSizePt: 1.08 },
      index,
      targets,
    );
    expect(g5.failedGate).toBe('gate-5-hull-density');

    // Gate 6: Empty-Paper Rule (no underlying target strokes -> keeps scribble as ink).
    const emptyIdx = new SurfaceSpatialIndex();
    const g6Empty = classifyScribbleErase(
      {
        tool: 'muji-gel',
        points: makeScribblePoints(10, 10, 80, 30, 6, 1000, 1600, 0.1),
        startTimeMs: 1000,
        endTimeMs: 1600,
        zoom: 1,
        pageId: PAGE_1,
      },
      emptyIdx,
      new Map(),
    );
    expect(g6Empty.isScribbleErase).toBe(false);
    expect(g6Empty.failedGate).toBe('gate-6-target-coverage');

    // Gate 6: Locked or too-recent targets (age <= 150ms) are protected.
    const recent = setupTarget(PAGE_1, 900, false);
    const g6Recent = classifyScribbleErase(
      {
        tool: 'muji-gel',
        points: makeScribblePoints(10, 10, 80, 30, 6, 1000, 1600, 0.1),
        startTimeMs: 1000,
        endTimeMs: 1600,
        zoom: 1,
        pageId: PAGE_1,
      },
      recent.index,
      recent.targets,
    );
    expect(g6Recent.isScribbleErase).toBe(false);
    expect(g6Recent.failedGate).toBe('gate-6-target-coverage');
  });
});

describe('holdToSnap.ts', () => {
  it('triggers DwellHoldDetector after 380ms within 4.5 CSS px and >= 24px path length', () => {
    const detector = new DwellHoldDetector();
    expect(detector.push(0, 0, 0)).toBe(false);
    expect(detector.push(40, 0, 100)).toBe(false);
    expect(detector.push(41, 1, 300)).toBe(false); // 200ms dwell < 380ms
    expect(detector.push(42, 1, 480)).toBe(true); // 380ms dwell within 4.5px!
    expect(detector.push(42, 1, 600)).toBe(false); // fires once
    detector.reset();
    expect(detector.hasTriggered).toBe(false);
  });

  it('snaps line, arrow, circle, rectangle, triangle, diamond, and hexagon', () => {
    // Line with 2° cardinal soft-snap
    const linePts: Vec2[] = Array.from({ length: 16 }, (_, i) => [
      i * 10,
      i * 10 * Math.tan((2 * Math.PI) / 180),
    ]);
    const line = trySnapShape(linePts);
    expect(line?.shape).toBe('line');
    expect(line?.snappedCardinal).toBe(true);
    expect(line?.angleRad).toBeCloseTo(0, 5);

    // Single-stroke arrow (shaft + sharp barb returning back along tip)
    const arrowPts: Vec2[] = [
      ...Array.from({ length: 12 }, (_, i) => [i * 10, 0] as Vec2),
      [96, -10],
      [84, -20],
    ];
    expect(trySnapShape(arrowPts)?.shape).toBe('arrow');

    // Circle
    const circlePts: Vec2[] = Array.from({ length: 49 }, (_, i) => {
      const a = (i / 48) * Math.PI * 2;
      return [100 + Math.cos(a) * 50, 100 + Math.sin(a) * 50];
    });
    const circle = trySnapShape(circlePts);
    expect(circle?.shape).toBe('circle');
    expect(circle?.radiusPt).toBeCloseTo(50, 0);

    // Rectangle
    const rect = trySnapShape(makeRegularPolygon(0, 0, 60, 4, Math.PI / 4, 10));
    expect(rect?.shape).toBe('rectangle');

    // Diamond
    const diamond = trySnapShape(makeRegularPolygon(0, 0, 60, 4, 0, 10));
    expect(diamond?.shape).toBe('diamond');

    // Triangle
    const tri = trySnapShape(makeRegularPolygon(0, 0, 60, 3, -Math.PI / 2, 10));
    expect(tri?.shape).toBe('triangle');

    // Hexagon (chemistry ring)
    const hex = trySnapShape(makeRegularPolygon(0, 0, 60, 6, 0, 8));
    expect(hex?.shape).toBe('hexagon');
  });
});

describe('elements.ts', () => {
  it('snaps Markdown Y to ruled template baselines and manages Muji Table resizing', () => {
    expect(snapYToTemplateBaseline(57, 48, 24)).toBe(48);
    expect(snapYToTemplateBaseline(65, 48, 24)).toBe(72);

    const table: TableElement = {
      id: 'tbl-1',
      type: 'table',
      pageId: PAGE_1,
      index: 'a0',
      layer: 'dom-overlay',
      xPt: 20,
      yPt: 30,
      widthPt: 200,
      heightPt: 60,
      angleRad: 0,
      version: 1,
      versionNonce: 1,
      isDeleted: false,
      locked: false,
      parentId: null,
      rowsPt: [30, 30],
      colsPt: [100, 100],
      cells: { [tableCellKey(1, 0)]: { row: 1, col: 0, markdown: 'Cell', align: 'left' } },
    };
    expect(parseTableCellKey(tableCellKey(1, 2))).toEqual({ row: 1, col: 2 });
    expect(getTableCellRectPt(table, 1, 1)).toEqual({ x: 120, y: 60, w: 100, h: 30 });
    const resized = resizeTableCol(resizeTableRow(table, 0, 45), 1, 140);
    expect(getTableSizePt(resized)).toEqual({ widthPt: 240, heightPt: 75 });
  });

  it('collapses Sticky Note to 26x26 tab and hides child parentId ink strokes', () => {
    const sticky: StickyNoteElement = {
      id: 'sticky-1',
      type: 'sticky',
      pageId: PAGE_1,
      index: 'a0',
      layer: 'dom-overlay',
      xPt: 100,
      yPt: 80,
      widthPt: 180,
      heightPt: 150,
      angleRad: 0,
      version: 1,
      versionNonce: 1,
      isDeleted: false,
      locked: false,
      parentId: null,
      collapsed: false,
      stock: 'kraft',
      title: 'Key Lemma',
      markdown: 'Notes',
    };
    const childInk: InkStrokeElement = {
      id: 'child-stroke',
      type: 'stroke',
      pageId: PAGE_1,
      index: 'a1',
      layer: 'ink-and-shapes',
      xPt: 10,
      yPt: 20,
      widthPt: 40,
      heightPt: 10,
      angleRad: 0,
      version: 1,
      versionNonce: 1,
      isDeleted: false,
      locked: false,
      parentId: 'sticky-1',
      brush: 'muji-gel',
      colorToken: 'ink-sumi',
      sizePt: 1.42,
      samplesPackedB64: 'AAAA',
      sampleCount: 1,
      capStart: true,
      capEnd: true,
    };

    expect(surfaceLocalToStickyLocal(sticky, 120, 100)).toEqual([20, 20]);
    expect(getChildElements([sticky, childInk], 'sticky-1')).toHaveLength(1);
    expect(filterVisibleElements([sticky, childInk])).toHaveLength(2);

    const collapsed = toggleStickyCollapsed(sticky);
    expect(getStickyBoundsPt(collapsed)).toEqual({
      x: 100,
      y: 80,
      w: COLLAPSED_STICKY_TAB_SIZE_PT,
      h: COLLAPSED_STICKY_TAB_SIZE_PT,
    });
    const visible = filterVisibleElements([collapsed, childInk]);
    expect(visible.map((e) => e.id)).toEqual(['sticky-1']);
  });

  it('validates/decodes GIFs under caps and honors Focus Pause + per-GIF toggle', () => {
    expect(validateGifBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47])).ok).toBe(false);
    const gifBytes = makeMinimalGif89a();
    expect(validateGifBytes(gifBytes).ok).toBe(true);
    expect(validateGifBytes(gifBytes, { widthPx: 4096, heightPx: 100 }).ok).toBe(false);
    expect(validateGifBytes(gifBytes, { widthPx: 100, heightPx: 100, frameCount: 401 }).ok).toBe(false);
    expect(validateGifBytes(gifBytes, { widthPx: 1024, heightPx: 1024, frameCount: 20 }).ok).toBe(false); // 80MB > 64MB
    expect(GIF_MAX_DECODED_BYTES).toBe(64 * 1024 * 1024);

    const decoded = decodeGifFallback(gifBytes);
    expect(decoded.widthPx).toBe(1);
    expect(decoded.heightPx).toBe(1);
    expect(decoded.frameCount).toBe(1);

    const scheduler = new GifFrameScheduler();
    scheduler.registerGif('g1', [100, 100, 100]);
    scheduler.registerGif('g2', [100, 100], { paused: true });
    expect(scheduler.advance(150)).toEqual({ g1: 1, g2: 0 });
    scheduler.setFocusPauseGifs(true);
    expect(scheduler.isGifEffectivelyPaused('g1')).toBe(true);
    expect(scheduler.advance(500)).toEqual({ g1: 1, g2: 0 });
    scheduler.setFocusPauseGifs(false);
    expect(scheduler.toggleGifPaused('g2')).toBe(false);
    expect(scheduler.advance(110)).toEqual({ g1: 2, g2: 1 });
  });

  it('normalizes StrokeGroupSticker, wraps LaserPointer, and tracks DeltaHistoryStack undo/redo', () => {
    const norm = normalizeStrokeGroupBounds([
      [
        [100, 200],
        [140, 230],
      ],
    ], 4);
    expect(norm.originX).toBe(96);
    expect(norm.originY).toBe(196);
    expect(norm.widthPt).toBe(48);
    expect(norm.heightPt).toBe(38);
    const sticker = createStrokeGroupSticker(
      [
        {
          brush: 'muji-gel',
          colorToken: 'ink-sumi',
          sizePt: 1.42,
          samplesPackedB64: 'AAAA',
          sampleCount: 2,
        },
      ],
      { widthPt: norm.widthPt, heightPt: norm.heightPt },
    );
    expect(sticker.strokes).toHaveLength(1);

    const laser = new LaserPointerController();
    laser.start(0, 0, 0.5);
    laser.addPoint(10, 5, 0.5);
    laser.addPoint(20, 10, 0.5);
    expect(laser.isActive()).toBe(true);
    expect(laser.getOutline().length).toBeGreaterThan(2);
    laser.end();
    expect(laser.isActive()).toBe(false);

    const history = new DeltaHistoryStack(2);
    let state = new Map<string, Record<string, unknown>>([['el1', { x: 10, color: 'ink-sumi' }]]);
    const nextEl = { x: 50, color: 'ink-crimson' };
    expect(history.recordElementChange('el1', state.get('el1')!, nextEl, 'move')).toBe(true);
    state = new Map([['el1', nextEl]]);
    const undoDeltas = history.undo()!;
    state = applyHistoryDeltas(state, undoDeltas);
    expect(state.get('el1')).toEqual({ x: 10, color: 'ink-sumi' });
    const redoDeltas = history.redo()!;
    state = applyHistoryDeltas(state, redoDeltas);
    expect(state.get('el1')).toEqual({ x: 50, color: 'ink-crimson' });
  });
});

describe('inputFsm.ts', () => {
  it('handles IDLE -> HOVERING -> DOWN -> POST_LIFT_COOLDOWN (350ms) and MPP stylus buttons', () => {
    expect(resolveStylusToolOverride('pen', 5, 32)).toBe('eraser');
    expect(resolveStylusToolOverride('pen', 2, 2)).toBe('lasso');
    expect(resolveStylusToolOverride('pen', 0, 1)).toBe('pen');

    const fsm = new CanvasInputFsm();
    expect(fsm.state).toBe('IDLE');
    fsm.process({ kind: 'enter', pointerId: 1, pointerType: 'pen', x: 10, y: 10, tMs: 0 });
    expect(fsm.state).toBe('HOVERING');

    const downCmds = fsm.process({
      kind: 'down',
      pointerId: 1,
      pointerType: 'pen',
      x: 10,
      y: 10,
      tMs: 20,
      button: 5,
      buttons: 32,
    });
    expect(fsm.state).toBe('DOWN');
    expect(downCmds[0]).toMatchObject({ type: 'stroke-start', tool: 'eraser' });

    fsm.process({ kind: 'up', pointerId: 1, pointerType: 'pen', x: 10, y: 10, tMs: 100 });
    expect(fsm.state).toBe('POST_LIFT_COOLDOWN');
    const ignored = fsm.process({ kind: 'down', pointerId: 2, pointerType: 'touch', x: 50, y: 50, tMs: 100 + 200 });
    expect(ignored).toEqual([{ type: 'touch-ignored', reason: 'post-lift-cooldown' }]);

    fsm.tick(100 + POST_LIFT_COOLDOWN_MS);
    expect(fsm.state).toBe('IDLE');
  });

  it('rolls back 1-finger palm pan within <80ms on pen arrival and buffers pan for 90ms', () => {
    const fsm = new CanvasInputFsm();
    fsm.process({ kind: 'down', pointerId: 10, pointerType: 'touch', x: 100, y: 100, tMs: 0 });
    // Small drift inside 90ms centroid buffer stays buffered (no camera jump).
    expect(fsm.process({ kind: 'move', pointerId: 10, pointerType: 'touch', x: 104, y: 100, tMs: 30 })).toEqual([]);
    // Moving past 10px starts pan.
    const panCmds = fsm.process({ kind: 'move', pointerId: 10, pointerType: 'touch', x: 120, y: 100, tMs: 40 });
    expect(panCmds).toEqual([{ type: 'pan-start', pointerId: 10, dx: 20, dy: 0 }]);

    // Pen arrives at t=80 (40ms < 80ms after pan start) -> emits rollback!
    const penCmds = fsm.process({ kind: 'enter', pointerId: 1, pointerType: 'pen', x: 200, y: 200, tMs: 80 });
    expect(penCmds).toContainEqual({ type: 'pan-rollback', pointerId: 10, rollbackDx: -20, rollbackDy: 0 });
  });

  it('recognizes 2-finger tap Undo and 3-finger tap Redo (<220ms, <10px, !penDown)', () => {
    const fsm = new CanvasInputFsm();

    // 2-finger tap Undo
    fsm.process({ kind: 'down', pointerId: 1, pointerType: 'touch', x: 100, y: 100, tMs: 0 });
    fsm.process({ kind: 'down', pointerId: 2, pointerType: 'touch', x: 140, y: 100, tMs: 10 });
    fsm.process({ kind: 'up', pointerId: 1, pointerType: 'touch', x: 102, y: 101, tMs: 120 });
    const undo = fsm.process({ kind: 'up', pointerId: 2, pointerType: 'touch', x: 141, y: 100, tMs: 130 });
    expect(undo).toContainEqual({ type: 'undo', fingerCount: 2 });

    // 3-finger tap Redo
    fsm.process({ kind: 'down', pointerId: 3, pointerType: 'touch', x: 100, y: 100, tMs: 300 });
    fsm.process({ kind: 'down', pointerId: 4, pointerType: 'touch', x: 140, y: 100, tMs: 310 });
    fsm.process({ kind: 'down', pointerId: 5, pointerType: 'touch', x: 180, y: 100, tMs: 320 });
    fsm.process({ kind: 'up', pointerId: 3, pointerType: 'touch', x: 101, y: 100, tMs: 420 });
    fsm.process({ kind: 'up', pointerId: 4, pointerType: 'touch', x: 141, y: 100, tMs: 430 });
    const redo = fsm.process({ kind: 'up', pointerId: 5, pointerType: 'touch', x: 181, y: 100, tMs: 440 });
    expect(redo).toContainEqual({ type: 'redo', fingerCount: 3 });

    // Too slow (>= 220ms) does not fire Undo.
    fsm.process({ kind: 'down', pointerId: 6, pointerType: 'touch', x: 100, y: 100, tMs: 600 });
    fsm.process({ kind: 'down', pointerId: 7, pointerType: 'touch', x: 140, y: 100, tMs: 610 });
    fsm.process({ kind: 'up', pointerId: 6, pointerType: 'touch', x: 100, y: 100, tMs: 850 });
    const slow = fsm.process({ kind: 'up', pointerId: 7, pointerType: 'touch', x: 140, y: 100, tMs: 860 });
    expect(slow.some((c) => c.type === 'undo')).toBe(false);
  });

  it('safely feature-detects navigator.ink in requestDelegatedInkTrail', async () => {
    const handle = await requestDelegatedInkTrail({} as HTMLCanvasElement);
    expect(handle.isSupported).toBe(false);
    expect(() =>
      handle.updateTrailStartPoint({} as PointerEvent, { color: '#23211E', diameter: 2 }),
    ).not.toThrow();
  });
});
