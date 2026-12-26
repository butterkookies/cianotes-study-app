import getStroke from 'perfect-freehand';
import {
  INK_PALETTE_LUT,
  type BrushKind,
  type CanonicalInkToken,
  type PinnedPenPreset,
} from '@cianotes/shared-types';
import { clamp, lerp, vecDist, vecNormalize, type Vec2 } from './geometry.js';

export const PF_SCALE = 4;

export const MUJI_GEL_SIZES_PT = {
  '0.38mm': 1.08,
  '0.5mm': 1.42,
  '0.7mm': 1.98,
} as const;

export const CHISEL_DEFAULT_ANGLE_RAD = Math.PI / 6; // 30 degrees
export const FOUNTAIN_DEFAULT_NIB_ANGLE_RAD = Math.PI / 4; // 45 degrees
export const FOUNTAIN_DEFAULT_VMAX_PT_PER_SEC = 1200;

export interface StrokeSample {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
  readonly tMs?: number;
  readonly tiltX?: number;
  readonly tiltY?: number;
  readonly tiltMag?: number;
  readonly tiltAzimuth?: number;
}

export type InkThemeMode = 'light' | 'night';

export interface ResolvedInkStyle {
  readonly hex: string;
  readonly alpha: number;
  readonly blendMode: 'source-over' | 'multiply' | 'screen';
  readonly isHighlighter: boolean;
}

export interface BrushOutlineOptions {
  readonly nibAngleRad?: number;
  readonly capStart?: boolean;
  readonly capEnd?: boolean;
  readonly simulatePressure?: boolean;
  readonly last?: boolean;
  readonly vMaxPtPerSec?: number;
}

export interface ChiselRibbonResult {
  readonly left: readonly Vec2[];
  readonly right: readonly Vec2[];
  readonly polygon: readonly Vec2[];
  readonly svgPath: string;
}

export interface GraphiteStripGeometry {
  readonly positions: Float32Array;
  readonly surfacePts: Float32Array;
  readonly uvs: Float32Array;
  readonly pressures: Float32Array;
  readonly tilts: Float32Array;
  readonly vertexCount: number;
}

/** Six default one-tap pinned pen presets per Master Plan §3.2. */
export const DEFAULT_PINNED_PEN_PRESETS: readonly PinnedPenPreset[] = [
  {
    id: 'preset-gel-038-sumi',
    label: '0.38 Black Gel',
    brush: 'muji-gel',
    colorToken: 'ink-sumi',
    sizePt: MUJI_GEL_SIZES_PT['0.38mm'],
  },
  {
    id: 'preset-gel-05-crimson',
    label: '0.5 Crimson Gel',
    brush: 'muji-gel',
    colorToken: 'ink-crimson',
    sizePt: MUJI_GEL_SIZES_PT['0.5mm'],
  },
  {
    id: 'preset-fountain-05-blueblack',
    label: '0.5 Blue-Black Fountain',
    brush: 'fountain',
    colorToken: 'ink-blueblack',
    sizePt: MUJI_GEL_SIZES_PT['0.5mm'],
    nibAngleRad: FOUNTAIN_DEFAULT_NIB_ANGLE_RAD,
  },
  {
    id: 'preset-graphite-2b',
    label: '2B Graphite',
    brush: 'graphite-pencil',
    colorToken: 'ink-graphite',
    sizePt: 1.6,
  },
  {
    id: 'preset-hl-ochre',
    label: 'Ochre Chisel',
    brush: 'chisel-highlighter',
    colorToken: 'hl-ochre',
    sizePt: 12,
    nibAngleRad: CHISEL_DEFAULT_ANGLE_RAD,
  },
  {
    id: 'preset-hl-sage',
    label: 'Sage Chisel',
    brush: 'chisel-highlighter',
    colorToken: 'hl-sage',
    sizePt: 12,
    nibAngleRad: CHISEL_DEFAULT_ANGLE_RAD,
  },
] as const;

export function resolveInkColorForTheme(
  token: CanonicalInkToken,
  theme: InkThemeMode,
): ResolvedInkStyle {
  const entry = INK_PALETTE_LUT[token];
  if (theme === 'night') {
    return {
      hex: entry.nightHex,
      alpha: entry.nightAlpha,
      blendMode: entry.nightBlendMode,
      isHighlighter: entry.isHighlighter,
    };
  }
  return {
    hex: entry.lightHex,
    alpha: entry.lightAlpha,
    blendMode: entry.lightBlendMode,
    isHighlighter: entry.isHighlighter,
  };
}

export function hexToRgbaVec4(hex: string, alpha = 1): [number, number, number, number] {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  if (clean.length !== 6) return [0.14, 0.13, 0.12, alpha];
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return [r, g, b, clamp(alpha, 0, 1)];
}

/**
 * Computes normalized stylus tilt magnitude `tau = clamp(hypot(tiltX, tiltY) / 65, 0, 1)`
 * and azimuth `phi = atan2(tiltY, tiltX)`.
 */
export function computeStylusTilt(
  tiltX = 0,
  tiltY = 0,
): { tiltMag: number; tiltAzimuth: number } {
  const tiltMag = clamp(Math.hypot(tiltX, tiltY) / 65, 0, 1);
  const tiltAzimuth = Math.atan2(tiltY, tiltX);
  return { tiltMag, tiltAzimuth };
}

/**
 * Computes Graphite Pencil width expansion and peak alpha from normalized tilt magnitude.
 */
export function computeGraphiteParams(
  baseSizePt: number,
  tiltMag: number,
): { widthPt: number; maxAlpha: number } {
  const tau = clamp(tiltMag, 0, 1);
  return {
    widthPt: baseSizePt * (1 + 3.2 * tau),
    maxAlpha: lerp(0.88, 0.42, tau),
  };
}

/**
 * Fountain pen effective pressure combining hardware pressure, velocity falloff,
 * and directional nib-angle modulation.
 */
export function computeFountainEffectivePressure(
  hwPressure: number,
  velocityPtPerSec: number,
  strokeDirRad: number,
  nibAngleRad = FOUNTAIN_DEFAULT_NIB_ANGLE_RAD,
  vMax = FOUNTAIN_DEFAULT_VMAX_PT_PER_SEC,
): number {
  const pHw = clamp(hwPressure, 0, 1);
  const vNorm = clamp(velocityPtPerSec / Math.max(vMax, 1), 0, 1);
  const nibFactor = 0.55 + 0.45 * Math.abs(Math.sin(strokeDirRad - nibAngleRad));
  return clamp(0.65 * pHw + 0.35 * (1 - vNorm) * nibFactor, 0, 1);
}

export function outlineToPoints(
  outline: readonly (readonly [number, number])[],
  scale = 1 / PF_SCALE,
): Vec2[] {
  return outline.map((pt) => [pt[0] * scale, pt[1] * scale] as Vec2);
}

/** Connects outline vertices via quadratic midpoint Bezier curves (`M ... Q ... Z`). */
export function outlineToQuadraticSvgPath(outline: readonly Vec2[]): string {
  const n = outline.length;
  if (n === 0) return '';
  if (n === 1) {
    const p = outline[0]!;
    return `M ${p[0].toFixed(3)} ${p[1].toFixed(3)} Z`;
  }
  if (n === 2) {
    const a = outline[0]!;
    const b = outline[1]!;
    return `M ${a[0].toFixed(3)} ${a[1].toFixed(3)} L ${b[0].toFixed(3)} ${b[1].toFixed(3)} Z`;
  }

  const first = outline[0]!;
  const second = outline[1]!;
  const parts: string[] = [
    `M ${first[0].toFixed(3)} ${first[1].toFixed(3)}`,
    `Q ${first[0].toFixed(3)} ${first[1].toFixed(3)} ${((first[0] + second[0]) * 0.5).toFixed(3)} ${((first[1] + second[1]) * 0.5).toFixed(3)}`,
  ];

  for (let i = 1; i < n; i++) {
    const curr = outline[i]!;
    const next = outline[(i + 1) % n]!;
    const mx = (curr[0] + next[0]) * 0.5;
    const my = (curr[1] + next[1]) * 0.5;
    parts.push(`Q ${curr[0].toFixed(3)} ${curr[1].toFixed(3)} ${mx.toFixed(3)} ${my.toFixed(3)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

export function generateMujiGelOutline(
  samples: readonly StrokeSample[],
  sizePt: number = MUJI_GEL_SIZES_PT['0.5mm'],
  options: BrushOutlineOptions = {},
): Vec2[] {
  if (samples.length === 0) return [];
  const capStart = options.capStart ?? true;
  const capEnd = options.capEnd ?? true;
  const scaledSize = sizePt * PF_SCALE;
  const input = samples.map((s) => [s.x * PF_SCALE, s.y * PF_SCALE, clamp(s.pressure, 0.05, 1)] as [number, number, number]);

  const raw = getStroke(input, {
    size: scaledSize,
    thinning: 0.12,
    smoothing: 0.25,
    streamline: 0.32,
    simulatePressure: options.simulatePressure ?? false,
    last: options.last ?? true,
    start: {
      cap: capStart,
      taper: capStart ? 0 : false,
    },
    end: {
      cap: capEnd,
      taper: capEnd ? 0.15 * scaledSize : false,
    },
  });

  return outlineToPoints(raw, 1 / PF_SCALE);
}

export function generateFountainOutline(
  samples: readonly StrokeSample[],
  sizePt: number = MUJI_GEL_SIZES_PT['0.5mm'],
  options: BrushOutlineOptions = {},
): Vec2[] {
  if (samples.length === 0) return [];
  const capStart = options.capStart ?? true;
  const capEnd = options.capEnd ?? true;
  const nibAngleRad = options.nibAngleRad ?? FOUNTAIN_DEFAULT_NIB_ANGLE_RAD;
  const vMax = options.vMaxPtPerSec ?? FOUNTAIN_DEFAULT_VMAX_PT_PER_SEC;
  const scaledSize = sizePt * PF_SCALE;

  const input: Array<[number, number, number]> = [];
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]!;
    const prev = i > 0 ? samples[i - 1]! : s;
    const next = i < samples.length - 1 ? samples[i + 1]! : s;
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const dir = Math.hypot(dx, dy) > 1e-5 ? Math.atan2(dy, dx) : nibAngleRad;

    let velocity = 0;
    if (i > 0 && s.tMs !== undefined && prev.tMs !== undefined && s.tMs > prev.tMs) {
      const dist = vecDist([prev.x, prev.y], [s.x, s.y]);
      velocity = dist / ((s.tMs - prev.tMs) / 1000);
    }

    const pEff = computeFountainEffectivePressure(s.pressure, velocity, dir, nibAngleRad, vMax);
    input.push([s.x * PF_SCALE, s.y * PF_SCALE, pEff]);
  }

  const raw = getStroke(input, {
    size: scaledSize,
    thinning: 0.62,
    smoothing: 0.45,
    streamline: 0.38,
    simulatePressure: false,
    last: options.last ?? true,
    start: {
      cap: capStart,
      taper: capStart ? 1.4 * scaledSize : false,
    },
    end: {
      cap: capEnd,
      taper: capEnd ? 3.2 * scaledSize : false,
    },
  });

  return outlineToPoints(raw, 1 / PF_SCALE);
}

/**
 * Generates a flat 30° angled chisel highlighter ribbon by sweeping a fixed-angle
 * nib segment `[-dx, -dy] .. [+dx, +dy]` along the stroke centerline.
 */
export function generateChiselHighlighterRibbon(
  samples: readonly StrokeSample[],
  widthPt = 12,
  nibAngleRad = CHISEL_DEFAULT_ANGLE_RAD,
): ChiselRibbonResult {
  const n = samples.length;
  if (n === 0) {
    return { left: [], right: [], polygon: [], svgPath: '' };
  }

  const halfW = Math.max(0.5, widthPt * 0.5);
  const dx = halfW * Math.cos(nibAngleRad);
  const dy = halfW * Math.sin(nibAngleRad);

  if (n === 1) {
    const p = samples[0]!;
    const thickness = Math.min(2.5, widthPt * 0.25) * 0.5;
    const nx = -Math.sin(nibAngleRad) * thickness;
    const ny = Math.cos(nibAngleRad) * thickness;
    const polygon: Vec2[] = [
      [p.x - dx - nx, p.y - dy - ny],
      [p.x + dx - nx, p.y + dy - ny],
      [p.x + dx + nx, p.y + dy + ny],
      [p.x - dx + nx, p.y - dy + ny],
    ];
    return {
      left: [polygon[0]!, polygon[3]!],
      right: [polygon[1]!, polygon[2]!],
      polygon,
      svgPath: polygonToSvgPath(polygon),
    };
  }

  const left: Vec2[] = [];
  const right: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const s = samples[i]!;
    left.push([s.x - dx, s.y - dy]);
    right.push([s.x + dx, s.y + dy]);
  }

  const polygon: Vec2[] = [...left];
  for (let i = right.length - 1; i >= 0; i--) {
    polygon.push(right[i]!);
  }

  return {
    left,
    right,
    polygon,
    svgPath: polygonToSvgPath(polygon),
  };
}

function polygonToSvgPath(poly: readonly Vec2[]): string {
  if (poly.length === 0) return '';
  const first = poly[0]!;
  const parts = [`M ${first[0].toFixed(3)} ${first[1].toFixed(3)}`];
  for (let i = 1; i < poly.length; i++) {
    const p = poly[i]!;
    parts.push(`L ${p[0].toFixed(3)} ${p[1].toFixed(3)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

/**
 * Generates triangle-strip vertex attributes for the WebGL2 Graphite Pencil shader.
 * Stores `SurfaceLocal` pt coordinates directly in `surfacePts` so paper-tooth fiber
 * sampling stays locked to the paper regardless of camera pan/zoom.
 */
export function generateGraphiteStripVertices(
  samples: readonly StrokeSample[],
  baseSizePt = 1.6,
): GraphiteStripGeometry {
  const n = samples.length;
  if (n === 0) {
    return {
      positions: new Float32Array(0),
      surfacePts: new Float32Array(0),
      uvs: new Float32Array(0),
      pressures: new Float32Array(0),
      tilts: new Float32Array(0),
      vertexCount: 0,
    };
  }

  const vertexCount = n === 1 ? 4 : n * 2;
  const positions = new Float32Array(vertexCount * 2);
  const surfacePts = new Float32Array(vertexCount * 2);
  const uvs = new Float32Array(vertexCount * 2);
  const pressures = new Float32Array(vertexCount);
  const tilts = new Float32Array(vertexCount);

  if (n === 1) {
    const s = samples[0]!;
    const tilt =
      s.tiltMag !== undefined
        ? { tiltMag: clamp(s.tiltMag, 0, 1), tiltAzimuth: s.tiltAzimuth ?? 0 }
        : computeStylusTilt(s.tiltX, s.tiltY);
    const { widthPt } = computeGraphiteParams(baseSizePt, tilt.tiltMag);
    const r = widthPt * 0.5;
    const corners: Vec2[] = [
      [s.x - r, s.y - r],
      [s.x - r, s.y + r],
      [s.x + r, s.y - r],
      [s.x + r, s.y + r],
    ];
    const uvCorners: Vec2[] = [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ];
    for (let i = 0; i < 4; i++) {
      const c = corners[i]!;
      const uv = uvCorners[i]!;
      positions[i * 2] = c[0];
      positions[i * 2 + 1] = c[1];
      surfacePts[i * 2] = c[0];
      surfacePts[i * 2 + 1] = c[1];
      uvs[i * 2] = uv[0];
      uvs[i * 2 + 1] = uv[1];
      pressures[i] = clamp(s.pressure, 0.05, 1);
      tilts[i] = tilt.tiltMag;
    }
    return { positions, surfacePts, uvs, pressures, tilts, vertexCount };
  }

  let runningLen = 0;
  for (let i = 0; i < n; i++) {
    const s = samples[i]!;
    const prev = i > 0 ? samples[i - 1]! : s;
    const next = i < n - 1 ? samples[i + 1]! : s;
    if (i > 0) {
      runningLen += vecDist([prev.x, prev.y], [s.x, s.y]);
    }

    const tangent = vecNormalize([next.x - prev.x, next.y - prev.y]);
    const normal: Vec2 = tangent[0] === 0 && tangent[1] === 0 ? [0, 1] : [-tangent[1], tangent[0]];

    const tilt =
      s.tiltMag !== undefined
        ? { tiltMag: clamp(s.tiltMag, 0, 1), tiltAzimuth: s.tiltAzimuth ?? 0 }
        : computeStylusTilt(s.tiltX, s.tiltY);
    const { widthPt } = computeGraphiteParams(baseSizePt, tilt.tiltMag);

    // Elliptical broad-side widening perpendicular to stylus tilt azimuth.
    const perpAzimuth: Vec2 = [-Math.sin(tilt.tiltAzimuth), Math.cos(tilt.tiltAzimuth)];
    const align = Math.abs(normal[0] * perpAzimuth[0] + normal[1] * perpAzimuth[1]);
    const halfWidth = widthPt * 0.5 * lerp(0.8, 1.0, tilt.tiltMag > 0.05 ? align : 1);

    const lx = s.x - normal[0] * halfWidth;
    const ly = s.y - normal[1] * halfWidth;
    const rx = s.x + normal[0] * halfWidth;
    const ry = s.y + normal[1] * halfWidth;

    const vi = i * 2;
    positions[vi * 2] = lx;
    positions[vi * 2 + 1] = ly;
    positions[(vi + 1) * 2] = rx;
    positions[(vi + 1) * 2 + 1] = ry;

    surfacePts[vi * 2] = lx;
    surfacePts[vi * 2 + 1] = ly;
    surfacePts[(vi + 1) * 2] = rx;
    surfacePts[(vi + 1) * 2 + 1] = ry;

    const u = runningLen / 64;
    uvs[vi * 2] = u;
    uvs[vi * 2 + 1] = 0;
    uvs[(vi + 1) * 2] = u;
    uvs[(vi + 1) * 2 + 1] = 1;

    const p = clamp(s.pressure, 0.05, 1);
    pressures[vi] = p;
    pressures[vi + 1] = p;
    tilts[vi] = tilt.tiltMag;
    tilts[vi + 1] = tilt.tiltMag;
  }

  return { positions, surfacePts, uvs, pressures, tilts, vertexCount };
}

export function buildStrokeOutline(
  brush: BrushKind,
  samples: readonly StrokeSample[],
  sizePt: number,
  options: BrushOutlineOptions = {},
): Vec2[] {
  switch (brush) {
    case 'muji-gel':
      return generateMujiGelOutline(samples, sizePt, options);
    case 'fountain':
      return generateFountainOutline(samples, sizePt, options);
    case 'chisel-highlighter':
      return [...generateChiselHighlighterRibbon(samples, sizePt, options.nibAngleRad).polygon];
    case 'graphite-pencil': {
      // Envelope outline for hit-testing/PDF fallback; WebGL2 uses generateGraphiteStripVertices.
      const capStart = options.capStart ?? true;
      const capEnd = options.capEnd ?? true;
      const input = samples.map((s) => {
        const tilt =
          s.tiltMag !== undefined
            ? s.tiltMag
            : computeStylusTilt(s.tiltX, s.tiltY).tiltMag;
        const { widthPt } = computeGraphiteParams(sizePt, tilt);
        const effP = clamp(s.pressure * (widthPt / Math.max(sizePt, 0.1)) * 0.45, 0.1, 1);
        return [s.x * PF_SCALE, s.y * PF_SCALE, effP] as [number, number, number];
      });
      const raw = getStroke(input, {
        size: sizePt * PF_SCALE * 1.4,
        thinning: 0.35,
        smoothing: 0.35,
        streamline: 0.25,
        simulatePressure: false,
        last: options.last ?? true,
        start: { cap: capStart, taper: false },
        end: { cap: capEnd, taper: false },
      });
      return outlineToPoints(raw, 1 / PF_SCALE);
    }
  }
}
