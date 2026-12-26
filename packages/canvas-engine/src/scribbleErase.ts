/**
 * 6-Gate Deterministic Magic Scribble-to-Erase Classifier (`SEAM-06`, Master Plan §3.3).
 *
 * Gate 1: Graphite Pencil tilt-shading hardware exemption (`meanTilt > 0.48` -> abort)
 * Gate 2: Duration `[120ms, 2200ms]` and arc length `L >= max(36pt, 48pt / zoom)`
 * Gate 3: Tortuosity `L / bboxDiag >= 2.6` and `L / max(displacement, 1) >= 3.2`
 * Gate 4: PCA major-axis smoothed 1D velocity sign reversals `>= 3`, amplitude `>= 0.22 * majorSpan`,
 *         and hairpin turn angle `> 135°`
 * Gate 5: Swept ribbon area / convex hull area `>= 0.32`
 * Gate 6: RBush target lookup (unlocked, created > 150ms earlier), overlap coverage `>= 0.45`
 *         (or `>= 2` crossings and coverage `>= 0.28`), plus Empty-Paper Rule.
 */

import type { BrushKind } from '@cianotes/shared-types';
import { computeStylusTilt, type StrokeSample } from './brushes.js';
import {
  bboxDiag,
  computeBBox,
  convexHull,
  expandBBox,
  expandPolygon,
  pointInPolygon,
  polygonArea,
  polylineArcLength,
  principalAxes,
  resamplePolyline,
  segmentsIntersect,
  vecAngleBetween,
  vecDist,
  vecDot,
  vecSub,
  type Vec2,
} from './geometry.js';
import type { SurfaceSpatialIndex } from './spatial.js';

export type ScribbleGateName =
  | 'gate-1-pencil-tilt'
  | 'gate-2-duration-length'
  | 'gate-3-tortuosity'
  | 'gate-4-pca-reversals'
  | 'gate-5-hull-density'
  | 'gate-6-target-coverage';

export interface ScribbleInput {
  readonly tool: BrushKind;
  readonly points: readonly StrokeSample[];
  readonly startTimeMs: number;
  readonly endTimeMs: number;
  readonly zoom: number;
  readonly pageId: string;
  readonly strokeSizePt?: number;
}

export interface ScribbleCandidateTarget {
  readonly id: string;
  readonly pageId: string;
  readonly points: readonly Vec2[];
  readonly locked: boolean;
  readonly createdAtMs: number;
  readonly isDeleted?: boolean;
}

export interface ScribbleMetrics {
  readonly meanTilt: number;
  readonly durationMs: number;
  readonly arcLength: number;
  readonly tortuosityBBox: number;
  readonly tortuosityDisp: number;
  readonly reversals: number;
  readonly hullDensity: number;
  readonly hullArea: number;
}

export interface ScribbleEraseResult {
  readonly isScribbleErase: boolean;
  readonly targetIds: string[];
  readonly failedGate: ScribbleGateName | null;
  readonly metrics: ScribbleMetrics;
}

export const SCRIBBLE_THRESHOLDS = {
  pencilMaxMeanTilt: 0.48,
  minDurationMs: 120,
  maxDurationMs: 2200,
  minArcLengthFloorPt: 36,
  minArcLengthZoomBasePt: 48,
  minTortuosityBBox: 2.6,
  minTortuosityDisp: 3.2,
  minReversals: 3,
  minAmplitudeRatio: 0.22,
  minHairpinTurnDeg: 135,
  minHullDensity: 0.32,
  targetAgeGraceMs: 150,
  hullExpandPt: 4,
  minCoverageRatio: 0.45,
  minCrossingsForReducedCoverage: 2,
  minReducedCoverageRatio: 0.28,
} as const;

function computeMeanTilt(points: readonly StrokeSample[]): number {
  if (points.length === 0) return 0;
  let sum = 0;
  for (const p of points) {
    if (p.tiltMag !== undefined) {
      sum += p.tiltMag;
    } else if (p.tiltX !== undefined || p.tiltY !== undefined) {
      sum += computeStylusTilt(p.tiltX, p.tiltY).tiltMag;
    }
  }
  return sum / points.length;
}

function countPcaHairpinReversals(
  pts: readonly Vec2[],
  centroid: Vec2,
  majorAxis: Vec2,
  majorSpan: number,
): number {
  const n = pts.length;
  if (n < 5 || majorSpan <= 1e-6) return 0;

  const u = pts.map((p) => vecDot(vecSub(p, centroid), majorAxis));

  // Raw 1D velocity along major axis smoothed by a 3-sample moving window.
  const rawVel = new Array<number>(n - 1);
  for (let i = 0; i < n - 1; i++) {
    rawVel[i] = u[i + 1]! - u[i]!;
  }
  const smoothVel = new Array<number>(rawVel.length);
  for (let i = 0; i < rawVel.length; i++) {
    let sum = 0;
    let count = 0;
    for (let k = -1; k <= 1; k++) {
      const idx = i + k;
      if (idx >= 0 && idx < rawVel.length) {
        sum += rawVel[idx]!;
        count++;
      }
    }
    smoothVel[i] = count > 0 ? sum / count : 0;
  }

  const minAmplitude = SCRIBBLE_THRESHOLDS.minAmplitudeRatio * majorSpan;
  const minHairpinRad = (SCRIBBLE_THRESHOLDS.minHairpinTurnDeg * Math.PI) / 180;
  const velDeadzone = majorSpan * 0.005;

  // Track candidate reversal indices where smoothed 1D velocity changes sign.
  const extrema: number[] = [0];
  let prevSign = 0;
  for (let i = 0; i < smoothVel.length; i++) {
    const v = smoothVel[i]!;
    if (Math.abs(v) <= velDeadzone) continue;
    const sign = v > 0 ? 1 : -1;
    if (prevSign !== 0 && sign !== prevSign) {
      // Find the local peak/trough vertex near index i.
      const winStart = Math.max(0, i - 2);
      const winEnd = Math.min(n - 1, i + 2);
      let bestIdx = i;
      let bestU = u[i]!;
      for (let j = winStart; j <= winEnd; j++) {
        const val = u[j]!;
        if ((prevSign > 0 && val > bestU) || (prevSign < 0 && val < bestU)) {
          bestU = val;
          bestIdx = j;
        }
      }
      if (bestIdx > extrema[extrema.length - 1]!) {
        extrema.push(bestIdx);
      }
    }
    prevSign = sign;
  }
  if (extrema[extrema.length - 1]! !== n - 1) {
    extrema.push(n - 1);
  }

  // Filter extrema by minimum amplitude separation along the major axis.
  const significant: number[] = [extrema[0]!];
  for (let i = 1; i < extrema.length; i++) {
    const idx = extrema[i]!;
    const lastIdx = significant[significant.length - 1]!;
    if (Math.abs(u[idx]! - u[lastIdx]!) >= minAmplitude) {
      significant.push(idx);
    } else if (significant.length >= 2) {
      // Replace prior extremum only if this one extends further in the same direction.
      const prevIdx = significant[significant.length - 2]!;
      const goingUp = u[lastIdx]! >= u[prevIdx]!;
      if ((goingUp && u[idx]! > u[lastIdx]!) || (!goingUp && u[idx]! < u[lastIdx]!)) {
        significant[significant.length - 1] = idx;
      }
    }
  }

  // Count significant reversals whose local 2D hairpin turn angle exceeds 135°.
  let reversals = 0;
  for (let i = 1; i < significant.length - 1; i++) {
    const prevIdx = significant[i - 1]!;
    const turnIdx = significant[i]!;
    const nextIdx = significant[i + 1]!;

    // Measure local incoming/outgoing tangents around the turnaround vertex so smooth
    // multi-loop circular coils (~25°-50°) are rejected while sharp zigzag hairpins (>135°) pass.
    const kBack = Math.max(1, Math.min(2, Math.floor((turnIdx - prevIdx) * 0.25)));
    const kFwd = Math.max(1, Math.min(2, Math.floor((nextIdx - turnIdx) * 0.25)));
    const inVec = vecSub(pts[turnIdx]!, pts[turnIdx - kBack]!);
    const outVec = vecSub(pts[turnIdx + kFwd]!, pts[turnIdx]!);
    const turnAngle = vecAngleBetween(inVec, outVec);
    if (turnAngle > minHairpinRad) {
      reversals++;
    }
  }

  return reversals;
}

function countSegmentCrossings(targetPts: readonly Vec2[], scribblePts: readonly Vec2[]): number {
  let crossings = 0;
  for (let i = 1; i < targetPts.length; i++) {
    const a1 = targetPts[i - 1]!;
    const a2 = targetPts[i]!;
    for (let j = 1; j < scribblePts.length; j++) {
      const b1 = scribblePts[j - 1]!;
      const b2 = scribblePts[j]!;
      if (segmentsIntersect(a1, a2, b1, b2)) {
        crossings++;
      }
    }
  }
  return crossings;
}

export function classifyScribbleErase(
  input: ScribbleInput,
  spatialIndex: SurfaceSpatialIndex,
  targetsById: ReadonlyMap<string, ScribbleCandidateTarget>,
): ScribbleEraseResult {
  const meanTilt = computeMeanTilt(input.points);
  const durationMs = input.endTimeMs - input.startTimeMs;
  const pts: Vec2[] = input.points.map((p) => [p.x, p.y]);
  const arcLength = polylineArcLength(pts);
  const bbox = computeBBox(pts);
  const diag = bboxDiag(bbox);
  const first = pts[0] ?? [0, 0];
  const last = pts[pts.length - 1] ?? first;
  const displacement = vecDist(first, last);
  const tortuosityBBox = diag <= 1e-6 ? 0 : arcLength / diag;
  const tortuosityDisp = arcLength / Math.max(displacement, 1);

  const emptyMetrics: ScribbleMetrics = {
    meanTilt,
    durationMs,
    arcLength,
    tortuosityBBox,
    tortuosityDisp,
    reversals: 0,
    hullDensity: 0,
    hullArea: 0,
  };

  // Gate 1: Graphite Pencil tilt-shading exemption.
  if (input.tool === 'graphite-pencil' && meanTilt > SCRIBBLE_THRESHOLDS.pencilMaxMeanTilt) {
    return {
      isScribbleErase: false,
      targetIds: [],
      failedGate: 'gate-1-pencil-tilt',
      metrics: emptyMetrics,
    };
  }

  // Gate 2: Duration window [120ms, 2200ms] and minimum zoom-adjusted arc length.
  const minLength = Math.max(
    SCRIBBLE_THRESHOLDS.minArcLengthFloorPt,
    SCRIBBLE_THRESHOLDS.minArcLengthZoomBasePt / Math.max(input.zoom, 0.1),
  );
  if (
    pts.length < 4 ||
    durationMs < SCRIBBLE_THRESHOLDS.minDurationMs ||
    durationMs > SCRIBBLE_THRESHOLDS.maxDurationMs ||
    arcLength < minLength
  ) {
    return {
      isScribbleErase: false,
      targetIds: [],
      failedGate: 'gate-2-duration-length',
      metrics: emptyMetrics,
    };
  }

  // Gate 3: Tortuosity ratios (rejects cursive words / monotonic strokes).
  if (
    tortuosityBBox < SCRIBBLE_THRESHOLDS.minTortuosityBBox ||
    tortuosityDisp < SCRIBBLE_THRESHOLDS.minTortuosityDisp
  ) {
    return {
      isScribbleErase: false,
      targetIds: [],
      failedGate: 'gate-3-tortuosity',
      metrics: emptyMetrics,
    };
  }

  // Gate 4: PCA major-axis smoothed 1D velocity sign reversals >= 3 & hairpin > 135°.
  const pca = principalAxes(pts);
  const reversals = countPcaHairpinReversals(pts, pca.centroid, pca.majorAxis, pca.majorSpan);
  if (reversals < SCRIBBLE_THRESHOLDS.minReversals) {
    return {
      isScribbleErase: false,
      targetIds: [],
      failedGate: 'gate-4-pca-reversals',
      metrics: { ...emptyMetrics, reversals },
    };
  }

  // Gate 5: Swept ribbon area / convex hull area >= 0.32.
  const hull = convexHull(pts);
  const hullArea = polygonArea(hull);
  const virtualRibbonWidthPt = Math.max(4.5, (input.strokeSizePt ?? 1.42) * 2);
  const sweptArea = arcLength * virtualRibbonWidthPt;
  const hullDensity = hullArea <= 1e-6 ? 1 : sweptArea / hullArea;
  const fullMetrics: ScribbleMetrics = {
    meanTilt,
    durationMs,
    arcLength,
    tortuosityBBox,
    tortuosityDisp,
    reversals,
    hullDensity,
    hullArea,
  };
  if (hullDensity < SCRIBBLE_THRESHOLDS.minHullDensity) {
    return {
      isScribbleErase: false,
      targetIds: [],
      failedGate: 'gate-5-hull-density',
      metrics: fullMetrics,
    };
  }

  // Gate 6: RBush underlying target lookup + Empty-Paper Rule.
  const expandedHull = expandPolygon(hull, SCRIBBLE_THRESHOLDS.hullExpandPt);
  const hits = spatialIndex.searchRect(
    input.pageId,
    expandBBox(bbox, SCRIBBLE_THRESHOLDS.hullExpandPt),
  );

  const targetIds: string[] = [];
  for (const hit of hits) {
    const candidate = targetsById.get(hit.id);
    if (!candidate) continue;
    if (candidate.pageId !== input.pageId) continue;
    if (candidate.locked || candidate.isDeleted) continue;
    if (input.startTimeMs - candidate.createdAtMs <= SCRIBBLE_THRESHOLDS.targetAgeGraceMs) {
      continue;
    }
    if (candidate.points.length === 0) continue;

    // Resample centerline uniformly so coverage measures true spatial overlap fraction.
    const samplePts =
      candidate.points.length === 1
        ? candidate.points
        : resamplePolyline(candidate.points, Math.max(16, Math.min(48, candidate.points.length * 2)));
    let insideCount = 0;
    for (const sp of samplePts) {
      if (pointInPolygon(sp, expandedHull)) {
        insideCount++;
      }
    }
    const coverage = insideCount / samplePts.length;
    if (coverage >= SCRIBBLE_THRESHOLDS.minCoverageRatio) {
      targetIds.push(candidate.id);
      continue;
    }
    if (coverage >= SCRIBBLE_THRESHOLDS.minReducedCoverageRatio) {
      const crossings = countSegmentCrossings(candidate.points, pts);
      if (crossings >= SCRIBBLE_THRESHOLDS.minCrossingsForReducedCoverage) {
        targetIds.push(candidate.id);
      }
    }
  }

  // Empty-Paper Rule: keep scribble as ink if zero targets match.
  if (targetIds.length === 0) {
    return {
      isScribbleErase: false,
      targetIds: [],
      failedGate: 'gate-6-target-coverage',
      metrics: fullMetrics,
    };
  }

  return {
    isScribbleErase: true,
    targetIds,
    failedGate: null,
    metrics: fullMetrics,
  };
}
