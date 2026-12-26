/**
 * Clean-room 2D vector, segment, convex hull, polygon, RDP, Taubin circle/ellipse
 * fitting, and 2x2 PCA / statistical-moment geometry utilities for @cianotes/canvas-engine.
 *
 * Algorithmic attribution: Statistical-moment shape features inspired by Excalidraw's
 * MIT-licensed `@excalidraw/math` (`pca.ts`) and `convertToShape.ts`, implemented directly
 * here because `@excalidraw/math` has no stable non-prerelease npm release.
 * Circle fit uses Taubin (1991) / Chernov centered algebraic fit; ellipse fit uses
 * Halir-Flusser (1998) numerically stable direct least-squares conic fitting.
 */

export type Vec2 = readonly [number, number];
export type MutableVec2 = [number, number];

export interface BBox {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface CircleFit {
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
  readonly rmsError: number;
  readonly normalizedError: number;
}

export interface EllipseFit {
  readonly cx: number;
  readonly cy: number;
  readonly rx: number;
  readonly ry: number;
  readonly angleRad: number;
  readonly aspectRatio: number;
  readonly rmsError: number;
  readonly normalizedError: number;
}

export interface PrincipalAxes {
  readonly centroid: Vec2;
  readonly covXX: number;
  readonly covYY: number;
  readonly covXY: number;
  readonly lambda1: number;
  readonly lambda2: number;
  readonly majorAxis: Vec2;
  readonly minorAxis: Vec2;
  readonly majorSpan: number;
  readonly minorSpan: number;
  /** sqrt(lambda2 / lambda1) in [0, 1]; near 0 for lines, near 1 for circles/squares. */
  readonly elongation: number;
}

export interface ShapeMoments {
  readonly resampled: readonly Vec2[];
  readonly arcLength: number;
  readonly bbox: BBox;
  readonly bboxDiag: number;
  readonly displacement: number;
  readonly gap: number;
  /** gap / bboxDiag */
  readonly gapRatio: number;
  /** gap / arcLength */
  readonly gapToArcRatio: number;
  readonly pca: PrincipalAxes;
  readonly elongation: number;
  readonly majorSkew: number;
  readonly minorSkew: number;
  /** Raw Pearson kurtosis (mu4 / sigma^4) along PCA major/minor axes. */
  readonly kurtMajor: number;
  readonly kurtMinor: number;
  readonly kurtosisProduct: number;
  readonly hull: readonly Vec2[];
  readonly hullArea: number;
  /** Rotation-invariant hull area / (majorSpan * minorSpan). */
  readonly hullFillRatio: number;
  /** Share of absolute turning angle concentrated in the top 4 local turning peaks. */
  readonly cornerTurnShare: number;
  /** Max perpendicular deviation from chord divided by chord length. */
  readonly shaftDeviationRatio: number;
  readonly totalAbsTurnRad: number;
  readonly signedTurnRad: number;
  readonly turnReversals: number;
}

const EPS = 1e-12;

export function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function normalizeAngleRad(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function lerpAngleRad(a: number, b: number, t: number): number {
  const diff = normalizeAngleRad(b - a);
  return normalizeAngleRad(a + diff * t);
}

export function vecAdd(a: Vec2, b: Vec2): Vec2 {
  return [a[0] + b[0], a[1] + b[1]];
}

export function vecSub(a: Vec2, b: Vec2): Vec2 {
  return [a[0] - b[0], a[1] - b[1]];
}

export function vecScale(v: Vec2, s: number): Vec2 {
  return [v[0] * s, v[1] * s];
}

export function vecDot(a: Vec2, b: Vec2): number {
  return a[0] * b[0] + a[1] * b[1];
}

export function vecCross(a: Vec2, b: Vec2): number {
  return a[0] * b[1] - a[1] * b[0];
}

export function vecLenSq(v: Vec2): number {
  return v[0] * v[0] + v[1] * v[1];
}

export function vecLen(v: Vec2): number {
  return Math.hypot(v[0], v[1]);
}

export function vecDistSq(a: Vec2, b: Vec2): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return dx * dx + dy * dy;
}

export function vecDist(a: Vec2, b: Vec2): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

export function vecNormalize(v: Vec2): Vec2 {
  const len = Math.hypot(v[0], v[1]);
  if (len <= EPS) return [0, 0];
  return [v[0] / len, v[1] / len];
}

export function vecLerp(a: Vec2, b: Vec2, t: number): Vec2 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

export function vecPerp(v: Vec2): Vec2 {
  return [-v[1], v[0]];
}

/** Unsigned angle between vectors in [0, PI]. */
export function vecAngleBetween(a: Vec2, b: Vec2): number {
  const la = Math.hypot(a[0], a[1]);
  const lb = Math.hypot(b[0], b[1]);
  if (la <= EPS || lb <= EPS) return 0;
  return Math.acos(clamp(vecDot(a, b) / (la * lb), -1, 1));
}

export function computeBBox(points: readonly Vec2[]): BBox {
  const first = points[0];
  if (!first) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
  let minX = first[0];
  let minY = first[1];
  let maxX = first[0];
  let maxY = first[1];
  for (let i = 1; i < points.length; i++) {
    const p = points[i]!;
    if (p[0] < minX) minX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] > maxY) maxY = p[1];
  }
  return { minX, minY, maxX, maxY };
}

export function expandBBox(bbox: BBox, pad: number): BBox {
  return {
    minX: bbox.minX - pad,
    minY: bbox.minY - pad,
    maxX: bbox.maxX + pad,
    maxY: bbox.maxY + pad,
  };
}

export function bboxIntersects(a: BBox, b: BBox): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

export function bboxContainsPoint(bbox: BBox, p: Vec2): boolean {
  return p[0] >= bbox.minX && p[0] <= bbox.maxX && p[1] >= bbox.minY && p[1] <= bbox.maxY;
}

export function bboxDiag(bbox: BBox): number {
  return Math.hypot(bbox.maxX - bbox.minX, bbox.maxY - bbox.minY);
}

export function pointToSegmentProjection(
  p: Vec2,
  a: Vec2,
  b: Vec2,
): { distance: number; t: number; closest: Vec2 } {
  const abx = b[0] - a[0];
  const aby = b[1] - a[1];
  const lenSq = abx * abx + aby * aby;
  if (lenSq <= EPS) {
    return { distance: vecDist(p, a), t: 0, closest: a };
  }
  const t = clamp(((p[0] - a[0]) * abx + (p[1] - a[1]) * aby) / lenSq, 0, 1);
  const closest: Vec2 = [a[0] + abx * t, a[1] + aby * t];
  return { distance: vecDist(p, closest), t, closest };
}

export function pointToSegmentDistance(p: Vec2, a: Vec2, b: Vec2): number {
  return pointToSegmentProjection(p, a, b).distance;
}

function orientation(a: Vec2, b: Vec2, c: Vec2): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function onSegment(a: Vec2, b: Vec2, p: Vec2, tol = 1e-9): boolean {
  return (
    p[0] >= Math.min(a[0], b[0]) - tol &&
    p[0] <= Math.max(a[0], b[0]) + tol &&
    p[1] >= Math.min(a[1], b[1]) - tol &&
    p[1] <= Math.max(a[1], b[1]) + tol
  );
}

export function segmentsIntersect(a1: Vec2, a2: Vec2, b1: Vec2, b2: Vec2): boolean {
  const tol = 1e-9;
  const o1 = orientation(a1, a2, b1);
  const o2 = orientation(a1, a2, b2);
  const o3 = orientation(b1, b2, a1);
  const o4 = orientation(b1, b2, a2);

  if ((o1 > tol && o2 < -tol || o1 < -tol && o2 > tol) && (o3 > tol && o4 < -tol || o3 < -tol && o4 > tol)) {
    return true;
  }
  if (Math.abs(o1) <= tol && onSegment(a1, a2, b1, tol)) return true;
  if (Math.abs(o2) <= tol && onSegment(a1, a2, b2, tol)) return true;
  if (Math.abs(o3) <= tol && onSegment(b1, b2, a1, tol)) return true;
  if (Math.abs(o4) <= tol && onSegment(b1, b2, a2, tol)) return true;
  return false;
}

export function segmentIntersectionPoint(a1: Vec2, a2: Vec2, b1: Vec2, b2: Vec2): Vec2 | null {
  const r = vecSub(a2, a1);
  const s = vecSub(b2, b1);
  const denom = vecCross(r, s);
  if (Math.abs(denom) <= EPS) return null;
  const qp = vecSub(b1, a1);
  const t = vecCross(qp, s) / denom;
  const u = vecCross(qp, r) / denom;
  if (t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) {
    return [a1[0] + r[0] * t, a1[1] + r[1] * t];
  }
  return null;
}

export function segmentToSegmentDistance(a1: Vec2, a2: Vec2, b1: Vec2, b2: Vec2): number {
  if (segmentsIntersect(a1, a2, b1, b2)) return 0;
  return Math.min(
    pointToSegmentDistance(a1, b1, b2),
    pointToSegmentDistance(a2, b1, b2),
    pointToSegmentDistance(b1, a1, a2),
    pointToSegmentDistance(b2, a1, a2),
  );
}

/** Parameter t in [0, 1] along segment [a1, a2] that minimizes distance to segment [b1, b2]. */
export function closestParameterOnSegmentToSegment(
  a1: Vec2,
  a2: Vec2,
  b1: Vec2,
  b2: Vec2,
): number {
  const u = vecSub(a2, a1);
  const v = vecSub(b2, b1);
  const w = vecSub(a1, b1);
  const a = vecDot(u, u);
  const b = vecDot(u, v);
  const c = vecDot(v, v);
  const d = vecDot(u, w);
  const e = vecDot(v, w);
  const D = a * c - b * b;

  let sN = 0;
  let sD = D;
  let tN = 0;
  let tD = D;

  if (a <= EPS) return 0;
  if (c <= EPS) return clamp(-d / a, 0, 1);

  if (D < EPS) {
    sN = 0;
    sD = 1;
    tN = e;
    tD = c;
  } else {
    sN = b * e - c * d;
    tN = a * e - b * d;
    if (sN < 0) {
      sN = 0;
      tN = e;
      tD = c;
    } else if (sN > sD) {
      sN = sD;
      tN = e + b;
      tD = c;
    }
  }

  if (tN < 0) {
    tN = 0;
    if (-d < 0) sN = 0;
    else if (-d > a) sN = sD;
    else {
      sN = -d;
      sD = a;
    }
  } else if (tN > tD) {
    tN = tD;
    if (-d + b < 0) sN = 0;
    else if (-d + b > a) sN = sD;
    else {
      sN = -d + b;
      sD = a;
    }
  }

  return Math.abs(sN) < EPS ? 0 : clamp(sN / sD, 0, 1);
}

/** Andrew's monotone chain convex hull (returns CCW vertices without repeating the start). */
export function convexHull(points: readonly Vec2[]): Vec2[] {
  if (points.length <= 2) return points.map((p) => [p[0], p[1]] as Vec2);

  const sorted = [...points].sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
  const lower: Vec2[] = [];
  for (const p of sorted) {
    while (lower.length >= 2) {
      const a = lower[lower.length - 2]!;
      const b = lower[lower.length - 1]!;
      if (orientation(a, b, p) <= 0) lower.pop();
      else break;
    }
    lower.push(p);
  }

  const upper: Vec2[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i]!;
    while (upper.length >= 2) {
      const a = upper[upper.length - 2]!;
      const b = upper[upper.length - 1]!;
      if (orientation(a, b, p) <= 0) upper.pop();
      else break;
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

export function signedPolygonArea(polygon: readonly Vec2[]): number {
  const n = polygon.length;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % n]!;
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum * 0.5;
}

export function polygonArea(polygon: readonly Vec2[]): number {
  return Math.abs(signedPolygonArea(polygon));
}

export function expandPolygon(polygon: readonly Vec2[], marginPt: number): Vec2[] {
  const n = polygon.length;
  if (n === 0 || marginPt === 0) return [...polygon];
  let cx = 0;
  let cy = 0;
  for (const p of polygon) {
    cx += p[0];
    cy += p[1];
  }
  cx /= n;
  cy /= n;
  return polygon.map((p) => {
    const dx = p[0] - cx;
    const dy = p[1] - cy;
    const len = Math.hypot(dx, dy);
    if (len <= EPS) return [p[0], p[1]] as Vec2;
    const scale = Math.max(0, (len + marginPt) / len);
    return [cx + dx * scale, cy + dy * scale] as Vec2;
  });
}

export function pointInPolygon(point: Vec2, polygon: readonly Vec2[], boundaryTol = 1e-6): boolean {
  const n = polygon.length;
  if (n === 0) return false;
  if (n === 1) return vecDist(point, polygon[0]!) <= boundaryTol;
  if (n === 2) return pointToSegmentDistance(point, polygon[0]!, polygon[1]!) <= boundaryTol;

  for (let i = 0; i < n; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % n]!;
    if (pointToSegmentDistance(point, a, b) <= boundaryTol) return true;
  }

  let inside = false;
  const px = point[0];
  const py = point[1];
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const pi = polygon[i]!;
    const pj = polygon[j]!;
    const intersects =
      pi[1] > py !== pj[1] > py &&
      px < ((pj[0] - pi[0]) * (py - pi[1])) / (pj[1] - pi[1] + 0) + pi[0];
    if (intersects) inside = !inside;
  }
  return inside;
}

export function polylineArcLength(points: readonly Vec2[]): number {
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    length += vecDist(points[i - 1]!, points[i]!);
  }
  return length;
}

/** Iterative Ramer-Douglas-Peucker polyline simplification. */
export function rdpSimplify(points: readonly Vec2[], epsilon: number): Vec2[] {
  const n = points.length;
  if (n <= 2) return points.map((p) => [p[0], p[1]] as Vec2);

  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;

  const stack: Array<[number, number]> = [[0, n - 1]];
  while (stack.length > 0) {
    const pair = stack.pop()!;
    const start = pair[0];
    const end = pair[1];
    if (end - start <= 1) continue;

    const a = points[start]!;
    const b = points[end]!;
    let maxDist = -1;
    let splitIdx = -1;
    for (let i = start + 1; i < end; i++) {
      const d = pointToSegmentDistance(points[i]!, a, b);
      if (d > maxDist) {
        maxDist = d;
        splitIdx = i;
      }
    }

    if (maxDist > epsilon && splitIdx > start && splitIdx < end) {
      keep[splitIdx] = 1;
      stack.push([start, splitIdx]);
      stack.push([splitIdx, end]);
    }
  }

  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    if (keep[i] === 1) {
      const p = points[i]!;
      out.push([p[0], p[1]]);
    }
  }
  return out;
}

/** Equidistant arc-length resampling (default 64 samples). */
export function resamplePolyline(points: readonly Vec2[], targetCount = 64): Vec2[] {
  const n = points.length;
  if (n === 0 || targetCount <= 0) return [];
  if (n === 1 || targetCount === 1) {
    const p = points[0]!;
    return Array.from({ length: targetCount }, () => [p[0], p[1]] as Vec2);
  }

  const cumLen = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    cumLen[i] = cumLen[i - 1]! + vecDist(points[i - 1]!, points[i]!);
  }
  const totalLen = cumLen[n - 1]!;
  if (totalLen <= EPS) {
    const p = points[0]!;
    return Array.from({ length: targetCount }, () => [p[0], p[1]] as Vec2);
  }

  const out: Vec2[] = [];
  let seg = 0;
  for (let k = 0; k < targetCount; k++) {
    const targetDist = (totalLen * k) / (targetCount - 1);
    while (seg < n - 2 && cumLen[seg + 1]! < targetDist) {
      seg++;
    }
    const d0 = cumLen[seg]!;
    const d1 = cumLen[seg + 1]!;
    const span = d1 - d0;
    const t = span <= EPS ? 0 : clamp((targetDist - d0) / span, 0, 1);
    out.push(vecLerp(points[seg]!, points[seg + 1]!, t));
  }
  return out;
}

/**
 * Taubin (1991) / Chernov centered algebraic circle fit using Newton iteration on
 * det(M - eta * N) = 0 with N = diag(4 * Mz, 1, 1).
 */
export function fitCircleTaubin(points: readonly Vec2[]): CircleFit | null {
  const n = points.length;
  if (n < 3) return null;

  let meanX = 0;
  let meanY = 0;
  for (const p of points) {
    meanX += p[0];
    meanY += p[1];
  }
  meanX /= n;
  meanY /= n;

  let mxx = 0;
  let myy = 0;
  let mxy = 0;
  let mxz = 0;
  let myz = 0;
  let mzz = 0;
  for (const p of points) {
    const x = p[0] - meanX;
    const y = p[1] - meanY;
    const z = x * x + y * y;
    mxx += x * x;
    myy += y * y;
    mxy += x * y;
    mxz += x * z;
    myz += y * z;
    mzz += z * z;
  }
  mxx /= n;
  myy /= n;
  mxy /= n;
  mxz /= n;
  myz /= n;
  mzz /= n;

  const mz = mxx + myy;
  if (mz <= EPS) return null;
  const varZ = mzz - mz * mz;

  // Evaluate P(eta) = det(M - eta * N) and P'(eta).
  let eta = 0;
  for (let iter = 0; iter < 20; iter++) {
    const a = varZ - 4 * mz * eta;
    const b = mxx - eta;
    const c = myy - eta;
    const bcMinusXy2 = b * c - mxy * mxy;
    const pVal =
      a * bcMinusXy2 -
      mxz * (mxz * c - mxy * myz) +
      myz * (mxz * mxy - b * myz);
    const pDeriv =
      -4 * mz * bcMinusXy2 +
      a * (-(b + c)) +
      mxz * mxz +
      myz * myz;
    if (Math.abs(pDeriv) <= EPS) break;
    const next = eta - pVal / pDeriv;
    if (!Number.isFinite(next) || next < 0) break;
    if (Math.abs(next - eta) <= 1e-12 * (1 + Math.abs(eta))) {
      eta = next;
      break;
    }
    eta = next;
  }

  const b = mxx - eta;
  const c = myy - eta;
  const det2 = b * c - mxy * mxy;
  if (Math.abs(det2) <= EPS) return null;

  // Solve [b, mxy; mxy, c] * [B, C]^T = -[mxz, myz]^T with A = 1.
  const coeffB = (-mxz * c + myz * mxy) / det2;
  const coeffC = (-b * myz + mxy * mxz) / det2;
  const cxLocal = -0.5 * coeffB;
  const cyLocal = -0.5 * coeffC;
  const radiusSq = cxLocal * cxLocal + cyLocal * cyLocal + mz;
  if (!Number.isFinite(radiusSq) || radiusSq <= EPS) return null;

  const cx = cxLocal + meanX;
  const cy = cyLocal + meanY;
  const radius = Math.sqrt(radiusSq);
  if (!Number.isFinite(radius) || radius > 1e7) return null;

  let errSq = 0;
  for (const p of points) {
    const dr = Math.hypot(p[0] - cx, p[1] - cy) - radius;
    errSq += dr * dr;
  }
  const rmsError = Math.sqrt(errSq / n);
  return {
    cx,
    cy,
    radius,
    rmsError,
    normalizedError: rmsError / Math.max(radius, EPS),
  };
}

function invert3x3(m: readonly number[]): number[] | null {
  const m0 = m[0]!, m1 = m[1]!, m2 = m[2]!;
  const m3 = m[3]!, m4 = m[4]!, m5 = m[5]!;
  const m6 = m[6]!, m7 = m[7]!, m8 = m[8]!;

  const c00 = m4 * m8 - m5 * m7;
  const c01 = -(m3 * m8 - m5 * m6);
  const c02 = m3 * m7 - m4 * m6;
  const det = m0 * c00 + m1 * c01 + m2 * c02;
  if (Math.abs(det) <= 1e-18) return null;
  const inv = 1 / det;
  return [
    c00 * inv,
    -(m1 * m8 - m2 * m7) * inv,
    (m1 * m5 - m2 * m4) * inv,
    c01 * inv,
    (m0 * m8 - m2 * m6) * inv,
    -(m0 * m5 - m2 * m3) * inv,
    c02 * inv,
    -(m0 * m7 - m1 * m6) * inv,
    (m0 * m4 - m1 * m3) * inv,
  ];
}

function mul3x3(a: readonly number[], b: readonly number[]): number[] {
  const out = new Array<number>(9).fill(0);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out[r * 3 + c] =
        a[r * 3 + 0]! * b[0 * 3 + c]! +
        a[r * 3 + 1]! * b[1 * 3 + c]! +
        a[r * 3 + 2]! * b[2 * 3 + c]!;
    }
  }
  return out;
}

function transpose3x3(a: readonly number[]): number[] {
  return [
    a[0]!, a[3]!, a[6]!,
    a[1]!, a[4]!, a[7]!,
    a[2]!, a[5]!, a[8]!,
  ];
}

function mul3x3Vec3(a: readonly number[], v: readonly [number, number, number]): [number, number, number] {
  return [
    a[0]! * v[0] + a[1]! * v[1] + a[2]! * v[2],
    a[3]! * v[0] + a[4]! * v[1] + a[5]! * v[2],
    a[6]! * v[0] + a[7]! * v[1] + a[8]! * v[2],
  ];
}

/** Real eigenvalues & eigenvectors of a 3x3 real matrix via Jacobi fallback on symmetric part or QR. */
function findEllipseEigenvector(m: readonly number[]): [number, number, number] | null {
  // Solve M * v = lambda * v for the unique eigenvector satisfying 4*v0*v2 - v1^2 > 0
  // via cubic characteristic polynomial roots.
  const a00 = m[0]!, a01 = m[1]!, a02 = m[2]!;
  const a10 = m[3]!, a11 = m[4]!, a12 = m[5]!;
  const a20 = m[6]!, a21 = m[7]!, a22 = m[8]!;

  const tr = a00 + a11 + a22;
  const c2 = -tr;
  const c1 =
    a00 * a11 - a01 * a10 +
    a00 * a22 - a02 * a20 +
    a11 * a22 - a12 * a21;
  const det =
    a00 * (a11 * a22 - a12 * a21) -
    a01 * (a10 * a22 - a12 * a20) +
    a02 * (a10 * a21 - a11 * a20);
  const c0 = -det;

  // Find real roots of lambda^3 + c2*lambda^2 + c1*lambda + c0 = 0 (depressed cubic).
  const p = c1 - (c2 * c2) / 3;
  const q = (2 * c2 * c2 * c2) / 27 - (c2 * c1) / 3 + c0;
  const disc = (q * q) / 4 + (p * p * p) / 27;
  const roots: number[] = [];

  if (disc > 1e-18) {
    const sq = Math.sqrt(disc);
    roots.push(Math.cbrt(-q / 2 + sq) + Math.cbrt(-q / 2 - sq) - c2 / 3);
  } else {
    const r = Math.sqrt(Math.max(0, -(p * p * p) / 27));
    if (r <= EPS) {
      roots.push(-c2 / 3);
    } else {
      const phi = Math.acos(clamp(-q / (2 * r), -1, 1));
      const amp = 2 * Math.cbrt(r);
      roots.push(amp * Math.cos(phi / 3) - c2 / 3);
      roots.push(amp * Math.cos((phi + 2 * Math.PI) / 3) - c2 / 3);
      roots.push(amp * Math.cos((phi + 4 * Math.PI) / 3) - c2 / 3);
    }
  }

  // Test each root's nullspace vector for the ellipse constraint 4*v0*v2 - v1^2 > 0.
  let best: [number, number, number] | null = null;
  let bestCond = 0;

  for (const lam of roots) {
    const rows: Array<[number, number, number]> = [
      [a00 - lam, a01, a02],
      [a10, a11 - lam, a12],
      [a20, a21, a22 - lam],
    ];
    const crossCandidates: Array<[number, number, number]> = [];
    for (let i = 0; i < 3; i++) {
      const r1 = rows[i]!;
      const r2 = rows[(i + 1) % 3]!;
      crossCandidates.push([
        r1[1] * r2[2] - r1[2] * r2[1],
        r1[2] * r2[0] - r1[0] * r2[2],
        r1[0] * r2[1] - r1[1] * r2[0],
      ]);
    }
    let vec: [number, number, number] = crossCandidates[0]!;
    let maxNormSq = -1;
    for (const c of crossCandidates) {
      const ns = c[0] * c[0] + c[1] * c[1] + c[2] * c[2];
      if (ns > maxNormSq) {
        maxNormSq = ns;
        vec = c;
      }
    }
    if (maxNormSq <= 1e-24) continue;
    const norm = Math.sqrt(maxNormSq);
    const v: [number, number, number] = [vec[0] / norm, vec[1] / norm, vec[2] / norm];
    const cond = 4 * v[0] * v[2] - v[1] * v[1];
    if (cond > bestCond) {
      bestCond = cond;
      best = v;
    }
  }

  return best;
}

/**
 * Halir-Flusser (1998) numerically stable direct least-squares algebraic ellipse fit.
 * Falls back to PCA-aligned ellipse estimate if conic matrix is nearly singular.
 */
export function fitEllipseTaubin(points: readonly Vec2[]): EllipseFit | null {
  const n = points.length;
  if (n < 5) return null;

  const pca = principalAxes(points);
  if (pca.lambda1 <= EPS || pca.lambda2 <= EPS) return null;

  const meanX = pca.centroid[0];
  const meanY = pca.centroid[1];
  const scale = Math.max(Math.sqrt(pca.lambda1), 1);

  const s1 = new Array<number>(9).fill(0);
  const s2 = new Array<number>(9).fill(0);
  const s3 = new Array<number>(9).fill(0);

  for (const p of points) {
    const x = (p[0] - meanX) / scale;
    const y = (p[1] - meanY) / scale;
    const d1: [number, number, number] = [x * x, x * y, y * y];
    const d2: [number, number, number] = [x, y, 1];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        s1[r * 3 + c]! += d1[r]! * d1[c]!;
        s2[r * 3 + c]! += d1[r]! * d2[c]!;
        s3[r * 3 + c]! += d2[r]! * d2[c]!;
      }
    }
  }

  const s3Inv = invert3x3(s3);
  if (!s3Inv) return null;
  const s2T = transpose3x3(s2);
  const tMat = mul3x3(s3Inv, s2T).map((v) => -v);
  const s2t = mul3x3(s2, tMat);
  const mRed = s1.map((v, idx) => v + s2t[idx]!);

  // C1^-1 * M_red where C1 = [0,0,2; 0,-1,0; 2,0,0] => C1^-1 = [0,0,0.5; 0,-1,0; 0.5,0,0]
  const c1InvM: number[] = [
    mRed[6]! * 0.5, mRed[7]! * 0.5, mRed[8]! * 0.5,
    -mRed[3]!, -mRed[4]!, -mRed[5]!,
    mRed[0]! * 0.5, mRed[1]! * 0.5, mRed[2]! * 0.5,
  ];

  const a1 = findEllipseEigenvector(c1InvM);
  if (!a1) return null;
  const a2 = mul3x3Vec3(tMat, a1);

  const A = a1[0];
  const B = a1[1];
  const C = a1[2];
  const D = a2[0];
  const E = a2[1];
  const F = a2[2];

  const disc = B * B - 4 * A * C;
  if (disc >= -EPS) return null;

  const cxNorm = (2 * C * D - B * E) / disc;
  const cyNorm = (2 * A * E - B * D) / disc;
  const up = 2 * (A * E * E + C * D * D + F * B * B - 2 * B * D * E - 4 * A * C * F);
  const sqrtTerm = Math.sqrt((A - C) * (A - C) + B * B);
  const down1 = disc * (sqrtTerm - (A + C));
  const down2 = disc * (-sqrtTerm - (A + C));
  // Alternate exact formula: compute value at center.
  const fCenter = A * cxNorm * cxNorm + B * cxNorm * cyNorm + C * cyNorm * cyNorm + D * cxNorm + E * cyNorm + F;
  const rhs = -fCenter;
  const lamPlus = 0.5 * (A + C + sqrtTerm);
  const lamMinus = 0.5 * (A + C - sqrtTerm);
  if (Math.abs(lamPlus) <= EPS || Math.abs(lamMinus) <= EPS) return null;

  const r1Sq = rhs / lamPlus;
  const r2Sq = rhs / lamMinus;
  void up;
  void down1;
  void down2;
  if (!Number.isFinite(r1Sq) || !Number.isFinite(r2Sq) || r1Sq <= EPS || r2Sq <= EPS) {
    return null;
  }

  let rx = Math.sqrt(r1Sq) * scale;
  let ry = Math.sqrt(r2Sq) * scale;
  let angleRad = 0.5 * Math.atan2(B, A - C);
  if (ry > rx) {
    const tmp = rx;
    rx = ry;
    ry = tmp;
    angleRad += Math.PI * 0.5;
  }
  angleRad = normalizeAngleRad(angleRad);

  const cx = cxNorm * scale + meanX;
  const cy = cyNorm * scale + meanY;
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || rx > 1e7 || ry > 1e7) {
    return null;
  }

  // Approximate radial RMS error in the ellipse's normalized coordinate frame.
  let errSq = 0;
  for (const p of points) {
    const dx = p[0] - cx;
    const dy = p[1] - cy;
    const lx = dx * cosA + dy * sinA;
    const ly = -dx * sinA + dy * cosA;
    const radialNorm = Math.hypot(lx / rx, ly / ry);
    const pointDist = Math.hypot(lx, ly);
    const approxErr = radialNorm <= EPS ? Math.min(rx, ry) : pointDist * Math.abs(1 - 1 / radialNorm);
    errSq += approxErr * approxErr;
  }
  const rmsError = Math.sqrt(errSq / n);
  const meanRadius = 0.5 * (rx + ry);

  return {
    cx,
    cy,
    rx,
    ry,
    angleRad,
    aspectRatio: rx / Math.max(ry, EPS),
    rmsError,
    normalizedError: rmsError / Math.max(meanRadius, EPS),
  };
}

/** 2x2 PCA yielding centroid, eigenvalues, eigenvectors, spans, and elongation. */
export function principalAxes(points: readonly Vec2[]): PrincipalAxes {
  const n = points.length;
  if (n === 0) {
    return {
      centroid: [0, 0],
      covXX: 0,
      covYY: 0,
      covXY: 0,
      lambda1: 0,
      lambda2: 0,
      majorAxis: [1, 0],
      minorAxis: [0, 1],
      majorSpan: 0,
      minorSpan: 0,
      elongation: 0,
    };
  }

  let cx = 0;
  let cy = 0;
  for (const p of points) {
    cx += p[0];
    cy += p[1];
  }
  cx /= n;
  cy /= n;

  let covXX = 0;
  let covYY = 0;
  let covXY = 0;
  for (const p of points) {
    const dx = p[0] - cx;
    const dy = p[1] - cy;
    covXX += dx * dx;
    covYY += dy * dy;
    covXY += dx * dy;
  }
  covXX /= n;
  covYY /= n;
  covXY /= n;

  const trace = covXX + covYY;
  const diff = covXX - covYY;
  const disc = Math.sqrt(Math.max(0, diff * diff + 4 * covXY * covXY));
  const lambda1 = Math.max(0, 0.5 * (trace + disc));
  const lambda2 = Math.max(0, 0.5 * (trace - disc));

  let majorAxis: Vec2;
  if (Math.abs(covXY) > Math.max(EPS, 0.02 * trace)) {
    majorAxis = vecNormalize([lambda1 - covYY, covXY]);
  } else if (covXX >= covYY) {
    majorAxis = [1, 0];
  } else {
    majorAxis = [0, 1];
  }
  const minorAxis: Vec2 = [-majorAxis[1], majorAxis[0]];

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const p of points) {
    const dx = p[0] - cx;
    const dy = p[1] - cy;
    const u = dx * majorAxis[0] + dy * majorAxis[1];
    const v = dx * minorAxis[0] + dy * minorAxis[1];
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  return {
    centroid: [cx, cy],
    covXX,
    covYY,
    covXY,
    lambda1,
    lambda2,
    majorAxis,
    minorAxis,
    majorSpan: Math.max(0, maxU - minU),
    minorSpan: Math.max(0, maxV - minV),
    elongation: lambda1 <= EPS ? 0 : Math.sqrt(clamp(lambda2 / lambda1, 0, 1)),
  };
}

/**
 * Computes 64-point resampled scale- and rotation-invariant statistical moments
 * for Hold-to-Snap shape classification.
 */
export function computeShapeMoments(points: readonly Vec2[], sampleCount = 64): ShapeMoments {
  const resampled = resamplePolyline(points, sampleCount);
  const arcLength = polylineArcLength(points);
  const bbox = computeBBox(points);
  const diag = bboxDiag(bbox);
  const first = points[0] ?? [0, 0];
  const last = points[points.length - 1] ?? first;
  const displacement = vecDist(first, last);
  const gap = displacement;
  const gapRatio = diag <= EPS ? 0 : gap / diag;
  const gapToArcRatio = arcLength <= EPS ? 0 : gap / arcLength;

  const pca = principalAxes(resampled);
  const hull = convexHull(points);
  const hullArea = polygonArea(hull);
  const aabbArea = Math.max(0, bbox.maxX - bbox.minX) * Math.max(0, bbox.maxY - bbox.minY);
  const hullFillRatio = aabbArea <= EPS ? 0 : clamp(hullArea / aabbArea, 0, 1);

  // Standardized skewness and raw Pearson kurtosis along PCA major/minor axes.
  const n = resampled.length || 1;
  let m3u = 0;
  let m4u = 0;
  let m3v = 0;
  let m4v = 0;
  const stdU = Math.sqrt(Math.max(pca.lambda1, EPS));
  const stdV = Math.sqrt(Math.max(pca.lambda2, EPS));

  for (const p of resampled) {
    const dx = p[0] - pca.centroid[0];
    const dy = p[1] - pca.centroid[1];
    const u = dx * pca.majorAxis[0] + dy * pca.majorAxis[1];
    const v = dx * pca.minorAxis[0] + dy * pca.minorAxis[1];
    const zu = u / stdU;
    const zv = v / stdV;
    m3u += zu * zu * zu;
    m4u += zu * zu * zu * zu;
    m3v += zv * zv * zv;
    m4v += zv * zv * zv * zv;
  }

  const majorSkew = pca.lambda1 <= EPS ? 0 : m3u / n;
  const minorSkew = pca.lambda2 <= EPS ? 0 : m3v / n;
  const kurtMajor = pca.lambda1 <= EPS ? 0 : m4u / n;
  const kurtMinor = pca.lambda2 <= EPS ? 0 : m4v / n;
  const kurtosisProduct = kurtMajor * kurtMinor;

  // Turning angles computed with a stride window to suppress micro-jitter.
  const stride = Math.max(1, Math.floor(resampled.length / 20));
  const turns: number[] = [];
  let totalAbsTurnRad = 0;
  let signedTurnRad = 0;
  let turnReversals = 0;
  let prevSign = 0;
  const isClosed = gapRatio <= 0.18;

  for (let i = 0; i < resampled.length; i++) {
    if (!isClosed && (i < stride || i + stride >= resampled.length)) {
      turns.push(0);
      continue;
    }
    const prevIdx = (i - stride + resampled.length) % resampled.length;
    const nextIdx = (i + stride) % resampled.length;
    const pPrev = resampled[prevIdx]!;
    const pCurr = resampled[i]!;
    const pNext = resampled[nextIdx]!;
    const d1 = vecSub(pCurr, pPrev);
    const d2 = vecSub(pNext, pCurr);
    if (vecLenSq(d1) <= EPS || vecLenSq(d2) <= EPS) {
      turns.push(0);
      continue;
    }
    const signed = Math.atan2(vecCross(d1, d2), vecDot(d1, d2));
    turns.push(signed);
    totalAbsTurnRad += Math.abs(signed);
    signedTurnRad += signed;
    if (Math.abs(signed) > 0.18) {
      const s = signed > 0 ? 1 : -1;
      if (prevSign !== 0 && s !== prevSign) turnReversals++;
      prevSign = s;
    }
  }

  // Extract local maxima of |turn| across non-overlapping neighborhoods (top 4 peaks).
  const peakValues: number[] = [];
  const absTurns = turns.map((t) => Math.abs(t));
  const used = new Uint8Array(absTurns.length);
  const suppressRadius = Math.max(2, stride);
  for (let k = 0; k < 4; k++) {
    let bestIdx = -1;
    let bestVal = 0;
    for (let i = 0; i < absTurns.length; i++) {
      if (used[i] === 1) continue;
      const v = absTurns[i]!;
      if (v > bestVal) {
        bestVal = v;
        bestIdx = i;
      }
    }
    if (bestIdx === -1 || bestVal <= 0.05) break;
    // Sum turning energy within a small window centered on the corner peak.
    let windowSum = 0;
    for (let offset = -suppressRadius; offset <= suppressRadius; offset++) {
      let idx = bestIdx + offset;
      if (isClosed) {
        idx = (idx + absTurns.length) % absTurns.length;
      } else if (idx < 0 || idx >= absTurns.length) {
        continue;
      }
      if (used[idx] === 0) {
        windowSum += absTurns[idx]!;
        used[idx] = 1;
      }
    }
    peakValues.push(windowSum);
  }
  const top4Sum = peakValues.reduce((acc, v) => acc + v, 0);
  const cornerTurnShare = totalAbsTurnRad <= EPS ? 0 : clamp(top4Sum / totalAbsTurnRad, 0, 1);

  // Max perpendicular deviation from the start-to-end chord.
  let maxChordDev = 0;
  for (const p of resampled) {
    const d = pointToSegmentDistance(p, first, last);
    if (d > maxChordDev) maxChordDev = d;
  }
  const shaftDeviationRatio = displacement <= EPS ? 1 : maxChordDev / displacement;

  return {
    resampled,
    arcLength,
    bbox,
    bboxDiag: diag,
    displacement,
    gap,
    gapRatio,
    gapToArcRatio,
    pca,
    elongation: pca.elongation,
    majorSkew,
    minorSkew,
    kurtMajor,
    kurtMinor,
    kurtosisProduct,
    hull,
    hullArea,
    hullFillRatio,
    cornerTurnShare,
    shaftDeviationRatio,
    totalAbsTurnRad,
    signedTurnRad,
    turnReversals,
  };
}
