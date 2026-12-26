/**
 * Pure deterministic HP Spectre / iPad / Phone input & palm-rejection state machine (`SEAM-09`).
 *
 * States: `IDLE -> HOVERING -> DOWN -> POST_LIFT_COOLDOWN (350ms)`
 * - `< 80ms` 1-finger palm-pan rollback on `pen` proximity/contact
 * - MPP tail eraser (`button === 5 || (buttons & 32) !== 0`) -> `'eraser'`
 * - MPP barrel button (`button === 2 || (buttons & 2) !== 0`) -> `'lasso'`
 * - `90ms` centroid buffer before starting touch pan (prevents camera micro-jumps)
 * - 2-finger tap Undo / 3-finger tap Redo (`< 220ms`, `< 10px` travel, `!penDown`)
 * - Safe feature-detected `requestDelegatedInkTrail(canvas)` wrapper for Windows 11 `navigator.ink`
 */

export const POST_LIFT_COOLDOWN_MS = 350;
export const PALM_ROLLBACK_WINDOW_MS = 80;
export const CENTROID_BUFFER_MS = 90;
export const TAP_MAX_DURATION_MS = 220;
export const TAP_MAX_TRAVEL_PX = 10;

export type PenLifecycleState = 'IDLE' | 'HOVERING' | 'DOWN' | 'POST_LIFT_COOLDOWN';
export type PointerToolOverride = 'pen' | 'eraser' | 'lasso';

export interface CanvasPointerEventInput {
  readonly kind: 'enter' | 'down' | 'move' | 'up' | 'cancel' | 'leave';
  readonly pointerId: number;
  readonly pointerType: 'pen' | 'touch' | 'mouse';
  readonly x: number;
  readonly y: number;
  readonly tMs: number;
  readonly button?: number;
  readonly buttons?: number;
  readonly pressure?: number;
  readonly tiltX?: number;
  readonly tiltY?: number;
}

export type InputFsmCommand =
  | {
      readonly type: 'stroke-start' | 'stroke-move' | 'stroke-end' | 'stroke-cancel';
      readonly pointerId: number;
      readonly tool: PointerToolOverride;
      readonly x: number;
      readonly y: number;
      readonly tMs: number;
      readonly pressure: number;
      readonly tiltX: number;
      readonly tiltY: number;
    }
  | {
      readonly type: 'pan-start' | 'pan-move' | 'pan-end';
      readonly pointerId: number;
      readonly dx: number;
      readonly dy: number;
    }
  | {
      readonly type: 'pan-rollback';
      readonly pointerId: number;
      readonly rollbackDx: number;
      readonly rollbackDy: number;
    }
  | {
      readonly type: 'pinch-start' | 'pinch-move' | 'pinch-end';
      readonly scale: number;
      readonly centerX: number;
      readonly centerY: number;
    }
  | { readonly type: 'undo'; readonly fingerCount: 2 }
  | { readonly type: 'redo'; readonly fingerCount: 3 }
  | {
      readonly type: 'touch-ignored';
      readonly reason: 'pen-active' | 'post-lift-cooldown' | 'palm-rejected';
    };

export interface InputFsmOptions {
  readonly allowFingerDraw?: boolean;
}

interface TouchPointState {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly startMs: number;
  lastX: number;
  lastY: number;
  maxTravelPx: number;
}

interface ActivePanState {
  readonly pointerId: number;
  readonly startMs: number;
  dx: number;
  dy: number;
}

interface ActivePinchState {
  readonly initialDistance: number;
  readonly lastCenterX: number;
  readonly lastCenterY: number;
}

export function resolveStylusToolOverride(
  pointerType: 'pen' | 'touch' | 'mouse',
  button = -1,
  buttons = 0,
): PointerToolOverride {
  if (pointerType === 'pen') {
    if (button === 5 || (buttons & 32) !== 0) return 'eraser';
    if (button === 2 || (buttons & 2) !== 0) return 'lasso';
  }
  return 'pen';
}

export class CanvasInputFsm {
  private penState: PenLifecycleState = 'IDLE';
  private activePenPointerId: number | null = null;
  private activePenTool: PointerToolOverride = 'pen';
  private lastPenLiftMs = -Infinity;
  private penModeObserved = false;
  private allowFingerDraw: boolean;

  private readonly activeTouches = new Map<number, TouchPointState>();
  private gestureStartMs = 0;
  private gestureMaxFingers = 0;
  private gestureMaxTravelPx = 0;
  private gestureCanceledByPen = false;

  private bufferedTouchId: number | null = null;
  private bufferedDeltaX = 0;
  private bufferedDeltaY = 0;
  private activePan: ActivePanState | null = null;
  private activePinch: ActivePinchState | null = null;

  constructor(options: InputFsmOptions = {}) {
    this.allowFingerDraw = options.allowFingerDraw ?? false;
  }

  get state(): PenLifecycleState {
    return this.penState;
  }

  get penDown(): boolean {
    return this.penState === 'DOWN';
  }

  get isPenMode(): boolean {
    return this.penModeObserved && !this.allowFingerDraw;
  }

  get activeToolOverride(): PointerToolOverride | null {
    return this.penState === 'DOWN' || this.penState === 'HOVERING' ? this.activePenTool : null;
  }

  setAllowFingerDraw(allow: boolean): void {
    this.allowFingerDraw = allow;
  }

  tick(tMs: number): InputFsmCommand[] {
    const commands: InputFsmCommand[] = [];
    if (this.penState === 'POST_LIFT_COOLDOWN' && tMs - this.lastPenLiftMs >= POST_LIFT_COOLDOWN_MS) {
      this.penState = 'IDLE';
    }

    // Flush 90ms centroid buffer into 1-finger pan if still a single non-tap touch.
    if (
      this.penState === 'IDLE' &&
      this.activeTouches.size === 1 &&
      this.bufferedTouchId !== null &&
      this.activePan === null &&
      !this.gestureCanceledByPen &&
      tMs - this.gestureStartMs >= CENTROID_BUFFER_MS
    ) {
      const touch = this.activeTouches.get(this.bufferedTouchId);
      if (touch) {
        const dx = this.bufferedDeltaX;
        const dy = this.bufferedDeltaY;
        this.activePan = { pointerId: touch.pointerId, startMs: tMs, dx, dy };
        this.bufferedTouchId = null;
        this.bufferedDeltaX = 0;
        this.bufferedDeltaY = 0;
        commands.push({ type: 'pan-start', pointerId: touch.pointerId, dx, dy });
      }
    }

    return commands;
  }

  process(event: CanvasPointerEventInput): InputFsmCommand[] {
    const commands = this.tick(event.tMs);

    if (event.pointerType === 'pen') {
      commands.push(...this.handlePenEvent(event));
    } else if (event.pointerType === 'touch') {
      commands.push(...this.handleTouchEvent(event));
    } else {
      commands.push(...this.handleMouseEvent(event));
    }

    return commands;
  }

  private rollbackPalmPanIfRecent(tMs: number): InputFsmCommand[] {
    const commands: InputFsmCommand[] = [];
    if (this.activePan && tMs - this.activePan.startMs < PALM_ROLLBACK_WINDOW_MS) {
      const rx = -this.activePan.dx;
      const ry = -this.activePan.dy;
      commands.push({
        type: 'pan-rollback',
        pointerId: this.activePan.pointerId,
        rollbackDx: rx === 0 ? 0 : rx,
        rollbackDy: ry === 0 ? 0 : ry,
      });
    }
    this.activePan = null;
    this.activePinch = null;
    this.bufferedTouchId = null;
    this.bufferedDeltaX = 0;
    this.bufferedDeltaY = 0;
    if (this.activeTouches.size > 0) {
      this.gestureCanceledByPen = true;
    }
    return commands;
  }

  private handlePenEvent(e: CanvasPointerEventInput): InputFsmCommand[] {
    const commands: InputFsmCommand[] = [];
    this.penModeObserved = true;
    const tool = resolveStylusToolOverride('pen', e.button, e.buttons);
    const pressure = e.pressure ?? 0.5;
    const tiltX = e.tiltX ?? 0;
    const tiltY = e.tiltY ?? 0;

    if (e.kind === 'enter') {
      commands.push(...this.rollbackPalmPanIfRecent(e.tMs));
      this.activePenTool = tool;
      if (this.penState !== 'DOWN') {
        this.penState = 'HOVERING';
      }
      return commands;
    }

    if (e.kind === 'down') {
      commands.push(...this.rollbackPalmPanIfRecent(e.tMs));
      this.penState = 'DOWN';
      this.activePenPointerId = e.pointerId;
      this.activePenTool = tool;
      commands.push({
        type: 'stroke-start',
        pointerId: e.pointerId,
        tool,
        x: e.x,
        y: e.y,
        tMs: e.tMs,
        pressure,
        tiltX,
        tiltY,
      });
      return commands;
    }

    if (e.kind === 'move') {
      this.activePenTool = tool;
      if (this.penState === 'DOWN' && this.activePenPointerId === e.pointerId) {
        commands.push({
          type: 'stroke-move',
          pointerId: e.pointerId,
          tool,
          x: e.x,
          y: e.y,
          tMs: e.tMs,
          pressure,
          tiltX,
          tiltY,
        });
      } else if (this.penState !== 'DOWN') {
        this.penState = 'HOVERING';
      }
      return commands;
    }

    if (e.kind === 'up' || e.kind === 'cancel') {
      if (this.penState === 'DOWN' && this.activePenPointerId === e.pointerId) {
        commands.push({
          type: e.kind === 'up' ? 'stroke-end' : 'stroke-cancel',
          pointerId: e.pointerId,
          tool: this.activePenTool,
          x: e.x,
          y: e.y,
          tMs: e.tMs,
          pressure,
          tiltX,
          tiltY,
        });
      }
      this.activePenPointerId = null;
      this.lastPenLiftMs = e.tMs;
      this.penState = 'POST_LIFT_COOLDOWN';
      return commands;
    }

    if (e.kind === 'leave') {
      if (this.penState === 'HOVERING') {
        this.lastPenLiftMs = e.tMs;
        this.penState = 'POST_LIFT_COOLDOWN';
      }
    }

    return commands;
  }

  private handleMouseEvent(e: CanvasPointerEventInput): InputFsmCommand[] {
    const pressure = e.pressure ?? 0.5;
    const tiltX = e.tiltX ?? 0;
    const tiltY = e.tiltY ?? 0;
    if (e.kind === 'down') {
      return [
        {
          type: 'stroke-start',
          pointerId: e.pointerId,
          tool: 'pen',
          x: e.x,
          y: e.y,
          tMs: e.tMs,
          pressure,
          tiltX,
          tiltY,
        },
      ];
    }
    if (e.kind === 'move' && (e.buttons ?? 1) !== 0) {
      return [
        {
          type: 'stroke-move',
          pointerId: e.pointerId,
          tool: 'pen',
          x: e.x,
          y: e.y,
          tMs: e.tMs,
          pressure,
          tiltX,
          tiltY,
        },
      ];
    }
    if (e.kind === 'up' || e.kind === 'cancel') {
      return [
        {
          type: e.kind === 'up' ? 'stroke-end' : 'stroke-cancel',
          pointerId: e.pointerId,
          tool: 'pen',
          x: e.x,
          y: e.y,
          tMs: e.tMs,
          pressure,
          tiltX,
          tiltY,
        },
      ];
    }
    return [];
  }

  private handleTouchEvent(e: CanvasPointerEventInput): InputFsmCommand[] {
    const commands: InputFsmCommand[] = [];

    // Explicit finger-draw mode (phones without active stylus).
    if (this.allowFingerDraw && !this.penDown) {
      const pressure = e.pressure ?? 0.5;
      if (e.kind === 'down') {
        return [
          {
            type: 'stroke-start',
            pointerId: e.pointerId,
            tool: 'pen',
            x: e.x,
            y: e.y,
            tMs: e.tMs,
            pressure,
            tiltX: 0,
            tiltY: 0,
          },
        ];
      }
      if (e.kind === 'move') {
        return [
          {
            type: 'stroke-move',
            pointerId: e.pointerId,
            tool: 'pen',
            x: e.x,
            y: e.y,
            tMs: e.tMs,
            pressure,
            tiltX: 0,
            tiltY: 0,
          },
        ];
      }
      if (e.kind === 'up' || e.kind === 'cancel') {
        return [
          {
            type: e.kind === 'up' ? 'stroke-end' : 'stroke-cancel',
            pointerId: e.pointerId,
            tool: 'pen',
            x: e.x,
            y: e.y,
            tMs: e.tMs,
            pressure,
            tiltX: 0,
            tiltY: 0,
          },
        ];
      }
      return [];
    }

    if (e.kind === 'down') {
      if (this.penState === 'DOWN' || this.penState === 'HOVERING') {
        this.gestureCanceledByPen = true;
        return [{ type: 'touch-ignored', reason: 'pen-active' }];
      }
      if (this.penState === 'POST_LIFT_COOLDOWN') {
        return [{ type: 'touch-ignored', reason: 'post-lift-cooldown' }];
      }

      if (this.activeTouches.size === 0) {
        this.gestureStartMs = e.tMs;
        this.gestureMaxFingers = 0;
        this.gestureMaxTravelPx = 0;
        this.gestureCanceledByPen = false;
        this.bufferedTouchId = e.pointerId;
        this.bufferedDeltaX = 0;
        this.bufferedDeltaY = 0;
      } else {
        // Multi-finger touch cancels buffered 1-finger pan cleanly with zero jump.
        this.bufferedTouchId = null;
        this.bufferedDeltaX = 0;
        this.bufferedDeltaY = 0;
        if (this.activePan) {
          const rx = -this.activePan.dx;
          const ry = -this.activePan.dy;
          commands.push({
            type: 'pan-rollback',
            pointerId: this.activePan.pointerId,
            rollbackDx: rx === 0 ? 0 : rx,
            rollbackDy: ry === 0 ? 0 : ry,
          });
          this.activePan = null;
        }
      }

      this.activeTouches.set(e.pointerId, {
        pointerId: e.pointerId,
        startX: e.x,
        startY: e.y,
        startMs: e.tMs,
        lastX: e.x,
        lastY: e.y,
        maxTravelPx: 0,
      });

      if (this.activeTouches.size > this.gestureMaxFingers) {
        this.gestureMaxFingers = this.activeTouches.size;
      }

      if (this.activeTouches.size === 2) {
        const pair = [...this.activeTouches.values()];
        const a = pair[0]!;
        const b = pair[1]!;
        const dist = Math.max(1, Math.hypot(b.lastX - a.lastX, b.lastY - a.lastY));
        this.activePinch = {
          initialDistance: dist,
          lastCenterX: (a.lastX + b.lastX) * 0.5,
          lastCenterY: (a.lastY + b.lastY) * 0.5,
        };
      }
      return commands;
    }

    if (e.kind === 'move') {
      const touch = this.activeTouches.get(e.pointerId);
      if (!touch) return commands;
      if (this.gestureCanceledByPen || this.penState === 'DOWN' || this.penState === 'HOVERING') {
        return [{ type: 'touch-ignored', reason: 'palm-rejected' }];
      }

      const dx = e.x - touch.lastX;
      const dy = e.y - touch.lastY;
      touch.lastX = e.x;
      touch.lastY = e.y;
      const travel = Math.hypot(e.x - touch.startX, e.y - touch.startY);
      if (travel > touch.maxTravelPx) touch.maxTravelPx = travel;
      if (travel > this.gestureMaxTravelPx) this.gestureMaxTravelPx = travel;

      if (this.activeTouches.size === 1) {
        if (this.activePan && this.activePan.pointerId === e.pointerId) {
          this.activePan.dx += dx;
          this.activePan.dy += dy;
          commands.push({ type: 'pan-move', pointerId: e.pointerId, dx, dy });
        } else if (this.bufferedTouchId === e.pointerId) {
          this.bufferedDeltaX += dx;
          this.bufferedDeltaY += dy;
          // Leaving tap radius (>= 10px) or exceeding 90ms centroid buffer begins pan immediately.
          if (
            this.gestureMaxTravelPx >= TAP_MAX_TRAVEL_PX ||
            e.tMs - this.gestureStartMs >= CENTROID_BUFFER_MS
          ) {
            const totalDx = this.bufferedDeltaX;
            const totalDy = this.bufferedDeltaY;
            this.activePan = {
              pointerId: e.pointerId,
              startMs: e.tMs,
              dx: totalDx,
              dy: totalDy,
            };
            this.bufferedTouchId = null;
            this.bufferedDeltaX = 0;
            this.bufferedDeltaY = 0;
            commands.push({ type: 'pan-start', pointerId: e.pointerId, dx: totalDx, dy: totalDy });
          }
        }
      } else if (this.activeTouches.size === 2 && this.activePinch && this.gestureMaxTravelPx >= TAP_MAX_TRAVEL_PX) {
        const pair = [...this.activeTouches.values()];
        const a = pair[0]!;
        const b = pair[1]!;
        const dist = Math.max(1, Math.hypot(b.lastX - a.lastX, b.lastY - a.lastY));
        commands.push({
          type: 'pinch-move',
          scale: dist / this.activePinch.initialDistance,
          centerX: (a.lastX + b.lastX) * 0.5,
          centerY: (a.lastY + b.lastY) * 0.5,
        });
      }
      return commands;
    }

    if (e.kind === 'up' || e.kind === 'cancel') {
      const touch = this.activeTouches.get(e.pointerId);
      if (touch) {
        const travel = Math.hypot(e.x - touch.startX, e.y - touch.startY);
        if (travel > this.gestureMaxTravelPx) this.gestureMaxTravelPx = travel;
        this.activeTouches.delete(e.pointerId);
      }

      if (this.activeTouches.size === 0) {
        const durationMs = e.tMs - this.gestureStartMs;
        if (this.activePan) {
          commands.push({ type: 'pan-end', pointerId: this.activePan.pointerId, dx: 0, dy: 0 });
          this.activePan = null;
        }
        if (this.activePinch) {
          commands.push({
            type: 'pinch-end',
            scale: 1,
            centerX: this.activePinch.lastCenterX,
            centerY: this.activePinch.lastCenterY,
          });
          this.activePinch = null;
        }

        // 2-finger tap Undo / 3-finger tap Redo (< 220ms, < 10px travel, !penDown).
        if (
          e.kind === 'up' &&
          !this.gestureCanceledByPen &&
          !this.penDown &&
          durationMs < TAP_MAX_DURATION_MS &&
          this.gestureMaxTravelPx < TAP_MAX_TRAVEL_PX
        ) {
          if (this.gestureMaxFingers === 2) {
            commands.push({ type: 'undo', fingerCount: 2 });
          } else if (this.gestureMaxFingers === 3) {
            commands.push({ type: 'redo', fingerCount: 3 });
          }
        }

        this.bufferedTouchId = null;
        this.bufferedDeltaX = 0;
        this.bufferedDeltaY = 0;
        this.gestureMaxFingers = 0;
        this.gestureMaxTravelPx = 0;
        this.gestureCanceledByPen = false;
      }
    }

    return commands;
  }

  reset(): void {
    this.penState = 'IDLE';
    this.activePenPointerId = null;
    this.activePenTool = 'pen';
    this.lastPenLiftMs = -Infinity;
    this.activeTouches.clear();
    this.activePan = null;
    this.activePinch = null;
    this.bufferedTouchId = null;
    this.bufferedDeltaX = 0;
    this.bufferedDeltaY = 0;
    this.gestureMaxFingers = 0;
    this.gestureMaxTravelPx = 0;
    this.gestureCanceledByPen = false;
  }
}

// ---------------------------------------------------------------------------
// Optional Windows 11 DirectComposition Delegated Ink Trail (`navigator.ink`)
// ---------------------------------------------------------------------------

export interface DelegatedInkTrailHandle {
  readonly isSupported: boolean;
  updateTrailStartPoint(event: PointerEvent, style: { color: string; diameter: number }): void;
}

interface NavigatorWithInk {
  ink?: {
    requestPresenter(param?: { presentationArea?: HTMLElement | HTMLCanvasElement }): Promise<{
      updateInkTrailStartPoint(event: PointerEvent, style: { color: string; diameter: number }): void;
    }>;
  };
}

/**
 * Safely feature-detects and requests a Windows 11 DirectComposition delegated ink trail
 * (`navigator.ink.requestPresenter`). Gracefully degrades to a no-op handle on Safari/Firefox/Node.
 */
export async function requestDelegatedInkTrail(
  canvas: HTMLCanvasElement,
): Promise<DelegatedInkTrailHandle> {
  if (typeof navigator === 'undefined') {
    return {
      isSupported: false,
      updateTrailStartPoint() {},
    };
  }
  const nav = navigator as unknown as NavigatorWithInk;
  if (!nav.ink || typeof nav.ink.requestPresenter !== 'function') {
    return {
      isSupported: false,
      updateTrailStartPoint() {},
    };
  }
  try {
    const presenter = await nav.ink.requestPresenter({ presentationArea: canvas });
    return {
      isSupported: true,
      updateTrailStartPoint(event, style) {
        presenter.updateInkTrailStartPoint(event, style);
      },
    };
  } catch {
    return {
      isSupported: false,
      updateTrailStartPoint() {},
    };
  }
}
