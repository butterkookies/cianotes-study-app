/**
 * Hold-to-Snap dwell detector (`380ms` within `4.5 CSS px`, min length `24px`) and hybrid
 * 64-pt statistical-moment + RDP + Taubin algebraic shape recognizer.
 *
 * Algorithmic attribution: Statistical-moment classification features inspired by
 * Excalidraw's MIT-licensed `convertToShape.ts`, combined with RDP polygon corner
 * detection and Taubin/Halir-Flusser circle & ellipse fitting.
 */

import type { ShapeKind } from '@cianotes/shared-types';
import {
  bboxDiag,
  clamp,
  computeBBox,
  computeShapeMoments,
  fitCircleTaubin,
  fitEllipseTaubin,
  pointToSegmentDistance,
  polylineArcLength,
  rdpSimplify,
  vecAdd,
  vecAngleBetween,
  vecCross,
  vecDist,
  vecDot,
  vecLen,
  vecNormalize,
  vecScale,
  vecSub,
  type Vec2,
} from './geometry.js';

export const HOLD_DWELL_MS = 380;
export const HOLD_RADIUS_CSS_PX = 4.5;
export const HOLD_MIN_LENGTH_PX = 24;

export interface HoldSnapOptions {
  readonly shiftHeld?: boolean;
  readonly snapToleranceDeg?: number;
}

export interface SnappedShape {
  readonly shape: ShapeKind;
  readonly pointsPt: readonly Vec2[];
  readonly centerPt?: Vec2;
  readonly radiusPt?: number;
  readonly rxPt?: number;
  readonly ryPt?: number;
  readonly angleRad?: number;
  readonly snappedCardinal?: boolean;
  readonly arrowHeadSizePt?: number;
  readonly confidence: number;
}

interface TimedCssSample {
  readonly x: number;
  readonly y: number;
  readonly tMs: number;
}

/**
 * Tracks active pointer samples in CSS pixels and fires when the stylus holds still
 * within `4.5 CSS px` for `380ms` after drawing at least `24 CSS px`.
 */
export class DwellHoldDetector {
  readonly dwellMs: number;
  readonly radiusPx: number;
  readonly minLengthPx: number;

  private samples: TimedCssSample[] = [];
  private totalLengthPx = 0;
  private triggered = false;

  constructor(options: { dwellMs?: number; radiusPx?: number; minLengthPx?: number } = {}) {
    this.dwellMs = options.dwellMs ?? HOLD_DWELL_MS;
    this.radiusPx = options.radiusPx ?? HOLD_RADIUS_CSS_PX;
    this.minLengthPx = options.minLengthPx ?? HOLD_MIN_LENGTH_PX;
  }

  push(xCss: number, yCss: number, tMs: number): boolean {
    const prev = this.samples[this.samples.length - 1];
    if (prev) {
      this.totalLengthPx += Math.hypot(xCss - prev.x, yCss - prev.y);
    }
    this.samples.push({ x: xCss, y: yCss, tMs });

    // Retain samples slightly beyond the dwell window for boundary checks.
    const cutoffMs = tMs - this.dwellMs - 200;
    while (this.samples.length > 2 && this.samples[1]!.tMs < cutoffMs) {
      this.samples.shift();
    }

    if (this.triggered || this.totalLengthPx < this.minLengthPx) {
      return false;
    }

    // Walk backward to verify every sample spanning at least `dwellMs` stayed within `radiusPx`.
    let oldestInRadius = tMs;
    for (let i = this.samples.length - 1; i >= 0; i--) {
      const s = this.samples[i]!;
      const dist = Math.hypot(s.x - xCss, s.y - yCss);
      if (dist > this.radiusPx) {
        break;
      }
      oldestInRadius = s.tMs;
      if (tMs - oldestInRadius >= this.dwellMs) {
        this.triggered = true;
        return true;
      }
    }
    return false;
  }

  get hasTriggered(): boolean {
    return this.triggered;
  }

  get pathLengthPx(): number {
    return this.totalLengthPx;
  }

  reset(): void {
    this.samples = [];
    this.totalLengthPx = 0;
    this.triggered = false;
  }
}

function snapLineAngle(
  start: Vec2,
  end: Vec2,
  shiftHeld: boolean,
  toleranceDeg: number,
): { start: Vec2; end: Vec2; angleRad: number; snappedCardinal: boolean } {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const len = Math.hypot(dx, dy);
  const rawAngle = Math.atan2(dy, dx);
  const step = Math.PI / 4; // 45-degree increments
  const nearest = Math.round(rawAngle / step) * step;
  const diffDeg = Math.abs(((rawAngle - nearest) * 180) / Math.PI);

  if (shiftHeld || diffDeg <= toleranceDeg) {
    return {
      start,
      end: [start[0] + Math.cos(nearest) * len, start[1] + Math.sin(nearest) * len],
      angleRad: nearest,
      snappedCardinal: true,
    };
  }
  return { start, end, angleRad: rawAngle, snappedCardinal: false };
}

function tryDetectSingleStrokeArrow(
  points: readonly Vec2[],
  majorSkew: number,
  shiftHeld: boolean,
  toleranceDeg: number,
): SnappedShape | null {
  if (points.length < 6) return null;
  const arcLen = polylineArcLength(points);
  if (arcLen < 20) return null;

  const diag = bboxDiag(computeBBox(points));
  const simplified = rdpSimplify(points, Math.max(1.5, diag * 0.04));
  if (simplified.length < 3 || simplified.length > 5) return null;

  // Classic single-stroke arrow: straight shaft (seg 0) + 1 or 2 sharp barb segments at the tip.
  const shaftStart = simplified[0]!;
  const shaftTip = simplified[1]!;
  const shaftVec = vecSub(shaftTip, shaftStart);
  const shaftLen = vecLen(shaftVec);
  if (shaftLen < diag * 0.45) return null;

  // Verify points along shaft portion lie closely along shaftStart -> shaftTip.
  let tipIdx = 1;
  let bestTipDist = Infinity;
  for (let i = 1; i < points.length; i++) {
    const d = vecDist(points[i]!, shaftTip);
    if (d < bestTipDist) {
      bestTipDist = d;
      tipIdx = i;
    }
  }
  if (tipIdx < 2 || tipIdx >= points.length - 1) return null;

  let maxShaftDev = 0;
  for (let i = 0; i <= tipIdx; i++) {
    const d = pointToSegmentDistance(points[i]!, shaftStart, shaftTip);
    if (d > maxShaftDev) maxShaftDev = d;
  }
  if (maxShaftDev / shaftLen > 0.14) return null;

  // Check barb angle relative to shaft (must turn sharply backward: deflection >= 115°).
  const firstBarbEnd = simplified[2]!;
  const barbVec = vecSub(firstBarbEnd, shaftTip);
  const barbLen = vecLen(barbVec);
  if (barbLen < shaftLen * 0.08 || barbLen > shaftLen * 0.55) return null;

  const barbTurnDeg = (vecAngleBetween(shaftVec, barbVec) * 180) / Math.PI;
  if (barbTurnDeg < 115 || barbTurnDeg > 172) return null;

  // Reject shapes lacking arrowhead asymmetry when barb is unusually large.
  if (Math.abs(majorSkew) < 0.05 && barbLen > shaftLen * 0.42) return null;

  const snapped = snapLineAngle(shaftStart, shaftTip, shiftHeld, toleranceDeg);
  const dir = vecNormalize(vecSub(snapped.end, snapped.start));
  const perp: Vec2 = [-dir[1], dir[0]];
  const headSize = clamp(barbLen * 0.85, 6, shaftLen * 0.35);
  const wingBack = vecScale(dir, headSize * 0.86);
  const wingOut = vecScale(perp, headSize * 0.5);
  const leftWing = vecAdd(vecSub(snapped.end, wingBack), wingOut);
  const rightWing = vecSub(vecSub(snapped.end, wingBack), wingOut);

  return {
    shape: 'arrow',
    pointsPt: [snapped.start, snapped.end, leftWing, snapped.end, rightWing],
    angleRad: snapped.angleRad,
    snappedCardinal: snapped.snappedCardinal,
    arrowHeadSizePt: headSize,
    confidence: 0.9,
  };
}

function segmentMaxDeviation(points: readonly Vec2[], a: Vec2, b: Vec2): number {
  let maxDev = 0;
  for (const p of points) {
    const d = pointToSegmentDistance(p, a, b);
    if (d > maxDev) maxDev = d;
  }
  return maxDev;
}

function slicePolylineByVertex(points: readonly Vec2[], a: Vec2, b: Vec2): Vec2[] {
  let iA = 0;
  let dA = Infinity;
  let iB = points.length - 1;
  let dB = Infinity;
  for (let i = 0; i < points.length; i++) {
    const da = vecDist(points[i]!, a);
    if (da < dA) {
      dA = da;
      iA = i;
    }
    const db = vecDist(points[i]!, b);
    if (db < dB) {
      dB = db;
      iB = i;
    }
  }
  if (iA <= iB) return points.slice(iA, iB + 1);
  return [...points.slice(iA), ...points.slice(0, iB + 1)];
}

function estimateSegmentLinearityR2(segPts: readonly Vec2[], a: Vec2, b: Vec2): number {
  if (segPts.length < 2) return 1;
  const ab = vecSub(b, a);
  const len = vecLen(ab);
  if (len <= 1e-6) return 1;
  const dir = vecScale(ab, 1 / len);

  let meanS = 0;
  const sVals: number[] = [];
  let ssRes = 0;
  for (const p of segPts) {
    const rel = vecSub(p, a);
    const s = vecDot(rel, dir);
    const perp = vecCross(rel, dir);
    sVals.push(s);
    meanS += s;
    ssRes += perp * perp;
  }
  meanS /= segPts.length;
  let ssTot = ssRes;
  for (const s of sVals) {
    const ds = s - meanS;
    ssTot += ds * ds;
  }
  if (ssTot <= 1e-9) return 1;
  return clamp(1 - ssRes / ssTot, 0, 1);
}

function simplifyClosedPolygon(points: readonly Vec2[], diag: number): Vec2[] {
  const closed = [...points];
  if (closed.length > 2 && vecDist(closed[0]!, closed[closed.length - 1]!) < diag * 0.04) {
    closed.pop();
  }
  const n = closed.length;
  if (n < 3) return closed;

  // Start at the vertex farthest from the centroid so the loop seam lands on a real corner.
  let cx = 0;
  let cy = 0;
  for (const p of closed) {
    cx += p[0];
    cy += p[1];
  }
  cx /= n;
  cy /= n;
  let farIdx = 0;
  let farDist = -1;
  for (let i = 0; i < n; i++) {
    const d = vecDist(closed[i]!, [cx, cy]);
    if (d > farDist) {
      farDist = d;
      farIdx = i;
    }
  }

  const rotated: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    rotated.push(closed[(farIdx + i) % n]!);
  }
  rotated.push(rotated[0]!);

  const rawSimplified = rdpSimplify(rotated, diag * 0.042);
  if (rawSimplified.length > 1) {
    rawSimplified.pop();
  }

  // Merge duplicate adjacent corners and nearly collinear seam vertices.
  const verts = [...rawSimplified];
  let changed = true;
  while (changed && verts.length > 3) {
    changed = false;
    for (let i = 0; i < verts.length; i++) {
      const prev = verts[(i - 1 + verts.length) % verts.length]!;
      const curr = verts[i]!;
      const next = verts[(i + 1) % verts.length]!;
      if (vecDist(curr, prev) < diag * 0.06 || vecDist(curr, next) < diag * 0.06) {
        verts.splice(i, 1);
        changed = true;
        break;
      }
      const turnDeg = (vecAngleBetween(vecSub(curr, prev), vecSub(next, curr)) * 180) / Math.PI;
      if (turnDeg < 22) {
        verts.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return verts;
}

function regularizeClosedTriangle(verts: readonly Vec2[]): Vec2[] {
  if (verts.length !== 3) return [...verts];
  const a = verts[0]!;
  const b = verts[1]!;
  const c = verts[2]!;
  const out: Vec2[] = [a, b, c];

  // Snap nearly right-angle corners within 6 degrees.
  for (let i = 0; i < 3; i++) {
    const prev = out[(i + 2) % 3]!;
    const curr = out[i]!;
    const next = out[(i + 1) % 3]!;
    const v1 = vecSub(prev, curr);
    const v2 = vecSub(next, curr);
    const deg = (vecAngleBetween(v1, v2) * 180) / Math.PI;
    if (Math.abs(deg - 90) <= 6) {
      const u1 = vecNormalize(v1);
      const len2 = vecLen(v2);
      const perpCandidates: Vec2[] = [
        [-u1[1], u1[0]],
        [u1[1], -u1[0]],
      ];
      const bestPerp =
        vecDot(perpCandidates[0]!, v2) >= vecDot(perpCandidates[1]!, v2)
          ? perpCandidates[0]!
          : perpCandidates[1]!;
      out[(i + 1) % 3] = vecAdd(curr, vecScale(bestPerp, len2));
      break;
    }
  }
  return out;
}

function polygonEdgeNormalizedError(points: readonly Vec2[], verts: readonly Vec2[], diag: number): number {
  if (verts.length < 3 || diag <= 1e-6) return Infinity;
  let errSq = 0;
  for (const p of points) {
    let best = Infinity;
    for (let i = 0; i < verts.length; i++) {
      const d = pointToSegmentDistance(p, verts[i]!, verts[(i + 1) % verts.length]!);
      if (d < best) best = d;
    }
    errSq += best * best;
  }
  return Math.sqrt(errSq / points.length) / diag;
}

function isDiamondQuad(verts: readonly Vec2[]): boolean {
  if (verts.length !== 4) return false;
  const bbox = computeBBox(verts);
  const w = bbox.maxX - bbox.minX;
  const h = bbox.maxY - bbox.minY;
  const cx = (bbox.minX + bbox.maxX) * 0.5;
  const cy = (bbox.minY + bbox.maxY) * 0.5;
  const midpoints: Vec2[] = [
    [cx, bbox.minY],
    [bbox.maxX, cy],
    [cx, bbox.maxY],
    [bbox.minX, cy],
  ];
  const tol = Math.max(w, h) * 0.18;
  let matched = 0;
  for (const mid of midpoints) {
    if (verts.some((v) => vecDist(v, mid) <= tol)) {
      matched++;
    }
  }
  return matched === 4;
}

/**
 * Classifies and snaps a freehand stroke into a clean geometric vector shape using
 * 64-pt statistical moments, RDP corner detection, and Taubin/Halir-Flusser circle/ellipse fitting.
 */
export function trySnapShape(
  points: readonly Vec2[],
  options: HoldSnapOptions = {},
): SnappedShape | null {
  if (points.length < 4) return null;
  const arcLen = polylineArcLength(points);
  if (arcLen < 8) return null;

  const shiftHeld = options.shiftHeld ?? false;
  const snapToleranceDeg = options.snapToleranceDeg ?? 4;
  const moments = computeShapeMoments(points, 64);
  const { bbox, bboxDiag: diag, gapRatio, elongation, majorSkew, shaftDeviationRatio } = moments;
  if (diag < 4) return null;

  // --- OPEN STROKES ---
  if (gapRatio > 0.18) {
    // 1. Check single-stroke arrow before straight line so barbs aren't flattened.
    const arrow = tryDetectSingleStrokeArrow(points, majorSkew, shiftHeld, snapToleranceDeg);
    if (arrow) return arrow;

    // 2. Straight line.
    if (shaftDeviationRatio <= 0.12 && elongation <= 0.22) {
      const snapped = snapLineAngle(
        points[0]!,
        points[points.length - 1]!,
        shiftHeld,
        snapToleranceDeg,
      );
      return {
        shape: 'line',
        pointsPt: [snapped.start, snapped.end],
        angleRad: snapped.angleRad,
        snappedCardinal: snapped.snappedCardinal,
        confidence: clamp(1 - shaftDeviationRatio * 4, 0.5, 1),
      };
    }

    // 3. Polyline (2–5 clean straight segments, e.g., L-chart axes).
    const rdp = rdpSimplify(points, diag * 0.035);
    const segCount = rdp.length - 1;
    if (segCount >= 2 && segCount <= 5) {
      let minR2 = 1;
      let hasSharpCorner = false;
      for (let i = 0; i < segCount; i++) {
        const segPts = slicePolylineByVertex(points, rdp[i]!, rdp[i + 1]!);
        const r2 = estimateSegmentLinearityR2(segPts, rdp[i]!, rdp[i + 1]!);
        if (r2 < minR2) minR2 = r2;
      }
      for (let i = 1; i < rdp.length - 1; i++) {
        const deg =
          (vecAngleBetween(vecSub(rdp[i]!, rdp[i - 1]!), vecSub(rdp[i + 1]!, rdp[i]!)) * 180) /
          Math.PI;
        if (deg >= 25) hasSharpCorner = true;
      }
      if (minR2 > 0.97 && hasSharpCorner) {
        return {
          shape: 'polyline',
          pointsPt: rdp,
          confidence: minR2,
        };
      }
    }

    // 4. Quadratic smooth arc (monotonic curvature 45°..210°, zero reversals).
    const totalTurnDeg = (moments.totalAbsTurnRad * 180) / Math.PI;
    const netTurnDeg = (Math.abs(moments.signedTurnRad) * 180) / Math.PI;
    if (
      moments.turnReversals === 0 &&
      totalTurnDeg >= 45 &&
      totalTurnDeg <= 210 &&
      netTurnDeg >= totalTurnDeg * 0.8
    ) {
      const start = points[0]!;
      const end = points[points.length - 1]!;
      const midIdx = Math.floor(moments.resampled.length / 2);
      const mid = moments.resampled[midIdx]!;
      // Solve quadratic Bezier B(0.5) = 0.25*P0 + 0.5*C + 0.25*P1 = mid => C = 2*mid - 0.5*(P0 + P1)
      const control: Vec2 = [
        2 * mid[0] - 0.5 * (start[0] + end[0]),
        2 * mid[1] - 0.5 * (start[1] + end[1]),
      ];
      return {
        shape: 'arc',
        pointsPt: [start, control, end],
        confidence: clamp(netTurnDeg / Math.max(totalTurnDeg, 1), 0.5, 0.95),
      };
    }

    return null;
  }

  // --- CLOSED STROKES ---
  const polyVerts = simplifyClosedPolygon(points, diag);
  const polyErr = polygonEdgeNormalizedError(points, polyVerts, diag);
  const circleFit = fitCircleTaubin(moments.resampled);
  const ellipseFit = fitEllipseTaubin(moments.resampled);

  // Measure smoothness vs corner concentration.
  const circleErr = circleFit ? circleFit.normalizedError : Infinity;
  const ellipseErr = ellipseFit ? ellipseFit.normalizedError : Infinity;
  const bestCurveErr = Math.min(circleErr, ellipseErr);

  // Explicit crisp polygon priority when vertices are 3..6 and polygon fits markedly cleaner
  // than a circle/ellipse (prevents hexagons/pentagons from collapsing into circles).
  const isCleanPolygon =
    polyVerts.length >= 3 &&
    polyVerts.length <= 6 &&
    polyErr < 0.045 &&
    (polyVerts.length <= 4
      ? moments.cornerTurnShare >= 0.58 || polyErr < bestCurveErr * 0.85
      : polyErr < bestCurveErr * 0.65);

  if (isCleanPolygon) {
    if (polyVerts.length === 3) {
      return {
        shape: 'triangle',
        pointsPt: regularizeClosedTriangle(polyVerts),
        confidence: clamp(1 - polyErr * 10, 0.6, 1),
      };
    }

    if (polyVerts.length === 4) {
      if (isDiamondQuad(polyVerts)) {
        const cx = (bbox.minX + bbox.maxX) * 0.5;
        const cy = (bbox.minY + bbox.maxY) * 0.5;
        const diamondPts: Vec2[] = [
          [cx, bbox.minY],
          [bbox.maxX, cy],
          [cx, bbox.maxY],
          [bbox.minX, cy],
        ];
        return {
          shape: 'diamond',
          pointsPt: diamondPts,
          centerPt: [cx, cy],
          confidence: clamp(1 - polyErr * 10, 0.6, 1),
        };
      }

      // Snap orthogonal rectangle (axis-aligned if close to horizontal/vertical, else PCA-aligned).
      const { centroid, majorAxis, minorAxis, majorSpan, minorSpan } = moments.pca;
      const majorAngleDeg = Math.abs((Math.atan2(majorAxis[1], majorAxis[0]) * 180) / Math.PI) % 90;
      const isAxisAligned = majorAngleDeg <= 12 || majorAngleDeg >= 78;
      if (isAxisAligned) {
        const rx = bbox.minX;
        const ry = bbox.minY;
        const rw = bbox.maxX - bbox.minX;
        const rh = bbox.maxY - bbox.minY;
        return {
          shape: 'rectangle',
          pointsPt: [
            [rx, ry],
            [rx + rw, ry],
            [rx + rw, ry + rh],
            [rx, ry + rh],
          ],
          centerPt: [rx + rw * 0.5, ry + rh * 0.5],
          angleRad: 0,
          snappedCardinal: true,
          confidence: clamp(1 - polyErr * 10, 0.65, 1),
        };
      }

      const hw = majorSpan * 0.5;
      const hh = minorSpan * 0.5;
      const u = vecScale(majorAxis, hw);
      const v = vecScale(minorAxis, hh);
      return {
        shape: 'rectangle',
        pointsPt: [
          vecSub(vecSub(centroid, u), v),
          vecSub(vecAdd(centroid, u), v),
          vecAdd(vecAdd(centroid, u), v),
          vecAdd(vecSub(centroid, u), v),
        ],
        centerPt: centroid,
        angleRad: Math.atan2(majorAxis[1], majorAxis[0]),
        confidence: clamp(1 - polyErr * 10, 0.6, 1),
      };
    }

    if (polyVerts.length === 5) {
      return {
        shape: 'pentagon',
        pointsPt: polyVerts,
        centerPt: moments.pca.centroid,
        confidence: clamp(1 - polyErr * 10, 0.6, 1),
      };
    }

    if (polyVerts.length === 6) {
      return {
        shape: 'hexagon',
        pointsPt: polyVerts,
        centerPt: moments.pca.centroid,
        confidence: clamp(1 - polyErr * 10, 0.6, 1),
      };
    }
  }

  // Smooth closed curve -> Circle or Ellipse via Taubin / Halir-Flusser fit.
  if (ellipseFit && ellipseFit.normalizedError < 0.08 && moments.cornerTurnShare < 0.72) {
    if (ellipseFit.aspectRatio >= 0.88 && ellipseFit.aspectRatio <= 1.13 && circleFit) {
      return {
        shape: 'circle',
        pointsPt: sampleCirclePoints(circleFit.cx, circleFit.cy, circleFit.radius, 48),
        centerPt: [circleFit.cx, circleFit.cy],
        radiusPt: circleFit.radius,
        rxPt: circleFit.radius,
        ryPt: circleFit.radius,
        angleRad: 0,
        confidence: clamp(1 - circleFit.normalizedError * 8, 0.6, 1),
      };
    }
    return {
      shape: 'ellipse',
      pointsPt: sampleEllipsePoints(
        ellipseFit.cx,
        ellipseFit.cy,
        ellipseFit.rx,
        ellipseFit.ry,
        ellipseFit.angleRad,
        48,
      ),
      centerPt: [ellipseFit.cx, ellipseFit.cy],
      rxPt: ellipseFit.rx,
      ryPt: ellipseFit.ry,
      angleRad: ellipseFit.angleRad,
      confidence: clamp(1 - ellipseFit.normalizedError * 8, 0.55, 1),
    };
  }

  if (circleFit && circleFit.normalizedError < 0.08) {
    return {
      shape: 'circle',
      pointsPt: sampleCirclePoints(circleFit.cx, circleFit.cy, circleFit.radius, 48),
      centerPt: [circleFit.cx, circleFit.cy],
      radiusPt: circleFit.radius,
      rxPt: circleFit.radius,
      ryPt: circleFit.radius,
      angleRad: 0,
      confidence: clamp(1 - circleFit.normalizedError * 8, 0.55, 1),
    };
  }

  // Fallback check if RDP produced a clean 3..6-vertex polygon even with slightly looser tolerance.
  if (polyVerts.length >= 3 && polyVerts.length <= 6 && polyErr < 0.07) {
    const map: Record<number, ShapeKind> = {
      3: 'triangle',
      4: isDiamondQuad(polyVerts) ? 'diamond' : 'rectangle',
      5: 'pentagon',
      6: 'hexagon',
    };
    const kind = map[polyVerts.length]!;
    return {
      shape: kind,
      pointsPt: kind === 'triangle' ? regularizeClosedTriangle(polyVerts) : polyVerts,
      centerPt: moments.pca.centroid,
      confidence: clamp(1 - polyErr * 8, 0.5, 0.9),
    };
  }

  void segmentMaxDeviation;
  return null;
}

function sampleCirclePoints(cx: number, cy: number, r: number, count: number): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return out;
}

function sampleEllipsePoints(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  angleRad: number,
  count: number,
): Vec2[] {
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);
  const out: Vec2[] = [];
  for (let i = 0; i < count; i++) {
    const t = (i / count) * Math.PI * 2;
    const lx = Math.cos(t) * rx;
    const ly = Math.sin(t) * ry;
    out.push([cx + lx * cosA - ly * sinA, cy + lx * sinA + ly * cosA]);
  }
  return out;
}
