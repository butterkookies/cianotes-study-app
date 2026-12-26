/**
 * Adaptive 1-Euro low-pass digitizer filter (Casiez et al., 2012) and bounded
 * corner-preserving Gaussian arc-length lift refit (`refit`).
 *
 * Algorithmic attribution: Adaptive filter + bounded corner-preserving refit pattern
 * inspired by MIT-licensed `swimmingbrain/brainotes` and `personalizedrefrigerator/js-draw`.
 */

import { clamp, vecAngleBetween, vecDist } from './geometry.js';

export interface FilterPoint {
  readonly x: number;
  readonly y: number;
  readonly tMs: number;
  readonly pressure: number;
  readonly tiltX?: number;
  readonly tiltY?: number;
  readonly tiltMag?: number;
  readonly tiltAzimuth?: number;
}

export interface OneEuroOptions {
  readonly minCutoff?: number;
  readonly beta?: number;
  readonly dCutoff?: number;
}

export interface RefitOptions {
  readonly cornerAngleDeg?: number;
  readonly maxMovePt?: number;
  readonly sigmaPt?: number;
}

export const DEFAULT_ONE_EURO_MIN_CUTOFF_HZ = 1.4;
export const DEFAULT_ONE_EURO_BETA = 0.035;
export const DEFAULT_ONE_EURO_D_CUTOFF_HZ = 1.0;
export const DEFAULT_REFIT_CORNER_ANGLE_DEG = 70;
export const DEFAULT_REFIT_MAX_MOVE_PT = 0.6;
export const DEFAULT_REFIT_SIGMA_PT = 1.8;

function smoothingFactor(dtSec: number, cutoffHz: number): number {
  const r = 2 * Math.PI * cutoffHz * dtSec;
  return r / (r + 1);
}

class LowPassFilter {
  private hasValue = false;
  private y = 0;

  filter(value: number, alpha: number): number {
    if (!this.hasValue) {
      this.hasValue = true;
      this.y = value;
      return value;
    }
    this.y = alpha * value + (1 - alpha) * this.y;
    return this.y;
  }

  get lastValue(): number {
    return this.y;
  }

  get initialized(): boolean {
    return this.hasValue;
  }

  reset(): void {
    this.hasValue = false;
    this.y = 0;
  }
}

export class OneEuroFilter1D {
  readonly minCutoff: number;
  readonly beta: number;
  readonly dCutoff: number;

  private readonly xFilter = new LowPassFilter();
  private readonly dxFilter = new LowPassFilter();
  private lastTimeMs: number | null = null;

  constructor(options: OneEuroOptions = {}) {
    this.minCutoff = options.minCutoff ?? DEFAULT_ONE_EURO_MIN_CUTOFF_HZ;
    this.beta = options.beta ?? DEFAULT_ONE_EURO_BETA;
    this.dCutoff = options.dCutoff ?? DEFAULT_ONE_EURO_D_CUTOFF_HZ;
  }

  filter(value: number, tMs: number): number {
    if (this.lastTimeMs === null || !this.xFilter.initialized) {
      this.lastTimeMs = tMs;
      this.dxFilter.filter(0, 1);
      return this.xFilter.filter(value, 1);
    }

    const dtMs = tMs - this.lastTimeMs;
    if (dtMs <= 0) {
      return this.xFilter.lastValue;
    }
    const dtSec = clamp(dtMs / 1000, 1 / 2000, 1);
    this.lastTimeMs = tMs;

    const rawDx = (value - this.xFilter.lastValue) / dtSec;
    const edx = this.dxFilter.filter(rawDx, smoothingFactor(dtSec, this.dCutoff));
    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    return this.xFilter.filter(value, smoothingFactor(dtSec, cutoff));
  }

  reset(): void {
    this.xFilter.reset();
    this.dxFilter.reset();
    this.lastTimeMs = null;
  }
}

export class OneEuroFilter2D {
  private readonly fx: OneEuroFilter1D;
  private readonly fy: OneEuroFilter1D;

  constructor(options: OneEuroOptions = {}) {
    this.fx = new OneEuroFilter1D(options);
    this.fy = new OneEuroFilter1D(options);
  }

  filter<T extends { x: number; y: number; tMs: number }>(sample: T): T {
    return {
      ...sample,
      x: this.fx.filter(sample.x, sample.tMs),
      y: this.fy.filter(sample.y, sample.tMs),
    };
  }

  filterBatch<T extends { x: number; y: number; tMs: number }>(samples: readonly T[]): T[] {
    this.reset();
    return samples.map((s) => this.filter(s));
  }

  reset(): void {
    this.fx.reset();
    this.fy.reset();
  }
}

/**
 * Bounded corner-preserving Gaussian arc-length lift smoothing.
 * Pins endpoints and interior vertices whose deflection angle >= cornerAngleDeg (default 70°),
 * and clamps every displaced vertex to at most maxMovePt (default 0.6pt).
 */
export function refit<T extends { readonly x: number; readonly y: number }>(
  points: readonly T[],
  optionsOrCornerAngleDeg: number | RefitOptions = DEFAULT_REFIT_CORNER_ANGLE_DEG,
  maxMovePtArg?: number,
): T[] {
  const options: RefitOptions =
    typeof optionsOrCornerAngleDeg === 'number'
      ? {
          cornerAngleDeg: optionsOrCornerAngleDeg,
          maxMovePt: maxMovePtArg ?? DEFAULT_REFIT_MAX_MOVE_PT,
        }
      : optionsOrCornerAngleDeg;

  const cornerAngleDeg = options.cornerAngleDeg ?? DEFAULT_REFIT_CORNER_ANGLE_DEG;
  const maxMovePt = Math.max(0, options.maxMovePt ?? DEFAULT_REFIT_MAX_MOVE_PT);
  const sigmaPt = Math.max(0.25, options.sigmaPt ?? DEFAULT_REFIT_SIGMA_PT);

  const n = points.length;
  if (n <= 2 || maxMovePt === 0) {
    return points.map((p) => ({ ...p }));
  }

  const cumLen = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    cumLen[i] = cumLen[i - 1]! + vecDist([prev.x, prev.y], [curr.x, curr.y]);
  }

  const cornerThresholdRad = (cornerAngleDeg * Math.PI) / 180;
  const pinned = new Uint8Array(n);
  pinned[0] = 1;
  pinned[n - 1] = 1;

  for (let i = 1; i < n - 1; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const c = points[i + 1]!;
    const v1: readonly [number, number] = [b.x - a.x, b.y - a.y];
    const v2: readonly [number, number] = [c.x - b.x, c.y - b.y];
    if (Math.hypot(v1[0], v1[1]) < 1e-6 || Math.hypot(v2[0], v2[1]) < 1e-6) continue;
    const turnAngleRad = vecAngleBetween(v1, v2);
    if (turnAngleRad >= cornerThresholdRad) {
      pinned[i] = 1;
    }
  }

  const radius = sigmaPt * 2.5;
  const invTwoSigmaSq = 1 / (2 * sigmaPt * sigmaPt);
  const out: T[] = new Array<T>(n);

  for (let i = 0; i < n; i++) {
    const orig = points[i]!;
    if (pinned[i] === 1) {
      out[i] = { ...orig };
      continue;
    }

    const si = cumLen[i]!;
    let sumW = 1;
    let sumX = orig.x;
    let sumY = orig.y;

    // Walk backward until arc distance exceeds radius or a pinned corner is hit.
    for (let j = i - 1; j >= 0; j--) {
      const ds = si - cumLen[j]!;
      if (ds > radius) break;
      const pj = points[j]!;
      const w = Math.exp(-ds * ds * invTwoSigmaSq);
      sumW += w;
      sumX += w * pj.x;
      sumY += w * pj.y;
      if (pinned[j] === 1) break;
    }

    // Walk forward until arc distance exceeds radius or a pinned corner is hit.
    for (let j = i + 1; j < n; j++) {
      const ds = cumLen[j]! - si;
      if (ds > radius) break;
      const pj = points[j]!;
      const w = Math.exp(-ds * ds * invTwoSigmaSq);
      sumW += w;
      sumX += w * pj.x;
      sumY += w * pj.y;
      if (pinned[j] === 1) break;
    }

    let dx = sumX / sumW - orig.x;
    let dy = sumY / sumW - orig.y;
    const move = Math.hypot(dx, dy);
    if (move > maxMovePt) {
      const s = maxMovePt / move;
      dx *= s;
      dy *= s;
    }

    out[i] = {
      ...orig,
      x: orig.x + dx,
      y: orig.y + dy,
    };
  }

  return out;
}

/**
 * Detects generic/unreliable active styli that emit a constant pressure value
 * (commonly 0.5 on every event), allowing fallback to velocity-simulated pressure.
 */
export function isHardwarePressureSupported(samples: readonly { pressure: number }[]): boolean {
  const first = samples[0];
  if (!first || samples.length < 3) return false;
  for (let i = 1; i < samples.length; i++) {
    if (Math.abs(samples[i]!.pressure - first.pressure) > 1e-4) {
      return true;
    }
  }
  return false;
}
