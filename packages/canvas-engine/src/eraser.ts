import { nanoid } from 'nanoid';
import {
  closestParameterOnSegmentToSegment,
  lerp,
  lerpAngleRad,
  pointToSegmentDistance,
  segmentToSegmentDistance,
  type Vec2,
} from './geometry.js';
import type { SurfaceSpatialIndex } from './spatial.js';

/** Exact 14-iteration binary search precision per Master Plan §3.3 / SEAM-06. */
export const CUT_STROKE_BINARY_SEARCH_ITERATIONS = 14;

export interface EraserStrokePoint {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
  readonly tiltMag: number;
  readonly tiltAzimuth: number;
  readonly tMs?: number;
}

export interface EraserStroke {
  readonly id: string;
  readonly pageId: string;
  readonly sizePt: number;
  readonly points: readonly EraserStrokePoint[];
  readonly locked?: boolean;
  readonly createdAtMs?: number;
  readonly capStart?: boolean;
  readonly capEnd?: boolean;
}

export interface CutStrokeResult {
  readonly changed: boolean;
  readonly pieces: EraserStroke[];
}

function interpolateStrokePoint(
  a: EraserStrokePoint,
  b: EraserStrokePoint,
  t: number,
): EraserStrokePoint {
  const base: EraserStrokePoint = {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    pressure: lerp(a.pressure, b.pressure, t),
    tiltMag: lerp(a.tiltMag, b.tiltMag, t),
    tiltAzimuth: lerpAngleRad(a.tiltAzimuth, b.tiltAzimuth, t),
  };
  if (a.tMs !== undefined && b.tMs !== undefined) {
    return { ...base, tMs: lerp(a.tMs, b.tMs, t) };
  }
  return base;
}

function distanceToCapsule(p: Vec2, segA: Vec2, segB: Vec2): number {
  return pointToSegmentDistance(p, segA, segB);
}

/**
 * 14-iteration binary search finding where segment [p0, p1] crosses distance `radius`
 * relative to capsule segment [segA, segB].
 */
function binarySearchBoundary(
  p0: EraserStrokePoint,
  p1: EraserStrokePoint,
  segA: Vec2,
  segB: Vec2,
  radius: number,
  tLowInit: number,
  tHighInit: number,
  lowIsInside: boolean,
): number {
  let lo = tLowInit;
  let hi = tHighInit;
  for (let iter = 0; iter < CUT_STROKE_BINARY_SEARCH_ITERATIONS; iter++) {
    const mid = (lo + hi) * 0.5;
    const mx = lerp(p0.x, p1.x, mid);
    const my = lerp(p0.y, p1.y, mid);
    const inside = distanceToCapsule([mx, my], segA, segB) <= radius;
    if (inside === lowIsInside) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) * 0.5;
}

/**
 * Queries the page RBush index for unlocked strokes intersecting the eraser capsule
 * segment and returns IDs to tombstone in whole-stroke erase mode.
 */
export function findWholeStrokesToErase(
  spatialIndex: SurfaceSpatialIndex,
  pageId: string,
  strokesById: ReadonlyMap<string, EraserStroke>,
  segA: Vec2,
  segB: Vec2,
  eraserRadiusPt: number,
  maxStrokeHalfWidthPt = 24,
): string[] {
  const hits = spatialIndex.searchSegment(pageId, segA, segB, {
    paddingPt: eraserRadiusPt + maxStrokeHalfWidthPt,
    unlockedOnly: true,
  });

  const toErase: string[] = [];
  for (const hit of hits) {
    const stroke = strokesById.get(hit.id);
    if (!stroke || stroke.locked || stroke.pageId !== pageId) continue;
    const threshold = eraserRadiusPt + stroke.sizePt * 0.5;
    const pts = stroke.points;
    if (pts.length === 0) continue;
    if (pts.length === 1) {
      const p0 = pts[0]!;
      if (distanceToCapsule([p0.x, p0.y], segA, segB) <= threshold) {
        toErase.push(stroke.id);
      }
      continue;
    }
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      if (segmentToSegmentDistance([a.x, a.y], [b.x, b.y], segA, segB) <= threshold) {
        toErase.push(stroke.id);
        break;
      }
    }
  }
  return toErase;
}

/**
 * Splits a stroke against an eraser capsule using a 14-iteration binary search along
 * centerline segments `(x, y, pressure, tiltMag, tiltAzimuth)`.
 *
 * Returns `changed: false` and `[stroke]` when untouched; otherwise returns 0, 1, or 2+
 * child strokes with `capStart: false` / `capEnd: false` on every sliced endpoint.
 */
export function cutStrokeWithMeta(
  stroke: EraserStroke,
  segA: Vec2,
  segB: Vec2,
  eraserRadiusPt: number,
  createId: () => string = () => nanoid(12),
): CutStrokeResult {
  if (stroke.locked) {
    return { changed: false, pieces: [stroke] };
  }
  const pts = stroke.points;
  const n = pts.length;
  if (n === 0) {
    return { changed: false, pieces: [] };
  }

  const radius = Math.max(0, eraserRadiusPt) + stroke.sizePt * 0.5;
  const origCapStart = stroke.capStart ?? true;
  const origCapEnd = stroke.capEnd ?? true;

  if (n === 1) {
    const p0 = pts[0]!;
    if (distanceToCapsule([p0.x, p0.y], segA, segB) <= radius) {
      return { changed: true, pieces: [] };
    }
    return { changed: false, pieces: [stroke] };
  }

  interface DraftPiece {
    points: EraserStrokePoint[];
    capStart: boolean;
    capEnd: boolean;
  }

  const drafts: DraftPiece[] = [];
  let current: DraftPiece | null = null;
  let didCut = false;

  const first = pts[0]!;
  const firstInside = distanceToCapsule([first.x, first.y], segA, segB) <= radius;
  if (!firstInside) {
    current = {
      points: [first],
      capStart: origCapStart,
      capEnd: origCapEnd,
    };
  } else {
    didCut = true;
  }

  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[i]!;
    const p1 = pts[i + 1]!;
    const v0: Vec2 = [p0.x, p0.y];
    const v1: Vec2 = [p1.x, p1.y];
    const d0 = distanceToCapsule(v0, segA, segB);
    const d1 = distanceToCapsule(v1, segA, segB);
    const in0 = d0 <= radius;
    const in1 = d1 <= radius;

    if (!in0 && !in1) {
      const tClosest = closestParameterOnSegmentToSegment(v0, v1, segA, segB);
      const closestPt: Vec2 = [lerp(p0.x, p1.x, tClosest), lerp(p0.y, p1.y, tClosest)];
      const dMin = distanceToCapsule(closestPt, segA, segB);
      if (dMin > radius) {
        // Segment entirely outside capsule.
        if (current) {
          current.points.push(p1);
        }
      } else {
        // Eraser punches straight through the middle of this single segment.
        didCut = true;
        const tEnter = binarySearchBoundary(p0, p1, segA, segB, radius, 0, tClosest, false);
        const tExit = binarySearchBoundary(p0, p1, segA, segB, radius, tClosest, 1, true);
        const entryPt = interpolateStrokePoint(p0, p1, tEnter);
        const exitPt = interpolateStrokePoint(p0, p1, tExit);

        if (current) {
          current.points.push(entryPt);
          current.capEnd = false;
          drafts.push(current);
          current = null;
        }
        current = {
          points: [exitPt, p1],
          capStart: false,
          capEnd: origCapEnd,
        };
      }
    } else if (in0 && in1) {
      // Entire segment lies inside capsule (convexity guarantees no exit/re-entry).
      didCut = true;
      if (current) {
        current.capEnd = false;
        drafts.push(current);
        current = null;
      }
    } else if (!in0 && in1) {
      // Entering capsule from outside -> close active piece with flat cut end.
      didCut = true;
      const tEnter = binarySearchBoundary(p0, p1, segA, segB, radius, 0, 1, false);
      const entryPt = interpolateStrokePoint(p0, p1, tEnter);
      if (current) {
        current.points.push(entryPt);
        current.capEnd = false;
        drafts.push(current);
        current = null;
      }
    } else {
      // Exiting capsule into outside -> open new piece with flat cut start.
      didCut = true;
      const tExit = binarySearchBoundary(p0, p1, segA, segB, radius, 0, 1, true);
      const exitPt = interpolateStrokePoint(p0, p1, tExit);
      current = {
        points: [exitPt, p1],
        capStart: false,
        capEnd: origCapEnd,
      };
    }
  }

  if (current) {
    drafts.push(current);
  }

  if (!didCut) {
    return { changed: false, pieces: [stroke] };
  }

  const pieces: EraserStroke[] = [];
  for (const draft of drafts) {
    if (draft.points.length < 2) continue;
    pieces.push({
      ...stroke,
      id: createId(),
      points: draft.points,
      capStart: draft.capStart,
      capEnd: draft.capEnd,
    });
  }

  return { changed: true, pieces };
}

/**
 * Convenience wrapper returning the `0, 1, or 2+` resulting strokes directly.
 */
export function cutStroke(
  stroke: EraserStroke,
  segA: Vec2,
  segB: Vec2,
  eraserRadiusPt: number,
  createId?: () => string,
): EraserStroke[] {
  return cutStrokeWithMeta(stroke, segA, segB, eraserRadiusPt, createId).pieces;
}
