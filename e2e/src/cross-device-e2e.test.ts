import {
  CanvasInputFsm,
  DwellHoldDetector,
  HOLD_DWELL_MS,
  OneEuroFilter2D,
  POST_LIFT_COOLDOWN_MS,
  SurfaceSpatialIndex,
  classifyScribbleErase,
  computeSurfacePlacements,
  getDirtyTileKeysForBounds,
  trySnapShape,
  type ScribbleCandidateTarget,
} from '@cianotes/canvas-engine';
import { exportFlattenedPdf } from '@cianotes/pdf-engine';
import {
  STROKE_BYTES_PER_SAMPLE,
  decodeStrokePoints,
  encodeStrokePoints,
  type StrokeSamplePoint,
} from '@cianotes/sync-client';
import { describe, expect, it } from 'vitest';

const PAGE_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function makeHorizontalZigzagScribble(opts?: {
  x0?: number;
  y0?: number;
  width?: number;
  rowStep?: number;
  legs?: number;
  samplesPerLeg?: number;
  tiltX?: number;
  tiltY?: number;
}) {
  const x0 = opts?.x0 ?? 100;
  const y0 = opts?.y0 ?? 100;
  const width = opts?.width ?? 80;
  const rowStep = opts?.rowStep ?? 5;
  const legs = opts?.legs ?? 6;
  const samplesPerLeg = opts?.samplesPerLeg ?? 10;
  const tiltX = opts?.tiltX ?? 0;
  const tiltY = opts?.tiltY ?? 0;
  const pts: Array<{
    x: number;
    y: number;
    pressure: number;
    tMs: number;
    tiltX: number;
    tiltY: number;
  }> = [];

  let tMs = 500;
  for (let leg = 0; leg < legs; leg++) {
    const startX = leg % 2 === 0 ? x0 : x0 + width;
    const endX = leg % 2 === 0 ? x0 + width : x0;
    const startY = y0 + leg * rowStep;
    const endY = startY + rowStep * 0.5;
    for (let s = 0; s < samplesPerLeg; s++) {
      const f = s / (samplesPerLeg - 1);
      pts.push({
        x: startX + (endX - startX) * f,
        y: startY + (endY - startY) * f,
        pressure: 0.65,
        tMs,
        tiltX,
        tiltY,
      });
      tMs += 10;
    }
  }
  return pts;
}

describe('Phase 3 E2E — Cross-device workflows (HP Spectre Win11, iPad, Phone)', () => {
  it('supports HP Spectre Win11 stylus pipeline: 1-Euro, MPP buttons, palm rollback, cooldown, Hold-to-Snap & 6-gate scribble erase', () => {
    // 1. OneEuroFilter2D dampens jitter without collapsing movement.
    const filter = new OneEuroFilter2D();
    const raw = Array.from({ length: 12 }, (_, i) => ({
      x: 10 + i * 4,
      y: 20 + (i % 2 === 0 ? 1.5 : -1.5),
      tMs: i * 8,
    }));
    const smoothed = filter.filterBatch(raw);
    expect(smoothed).toHaveLength(raw.length);
    const rawSpread = Math.max(...raw.map((p) => p.y)) - Math.min(...raw.map((p) => p.y));
    const smoothSpread =
      Math.max(...smoothed.map((p) => p.y)) - Math.min(...smoothed.map((p) => p.y));
    expect(smoothSpread).toBeLessThan(rawSpread);

    // 2. CanvasInputFsm: MPP tail eraser, barrel lasso, <80ms palm-pan rollback & 350ms cooldown.
    const fsm = new CanvasInputFsm();
    const tailDown = fsm.process({
      kind: 'down',
      pointerId: 1,
      pointerType: 'pen',
      x: 50,
      y: 50,
      tMs: 0,
      button: 5,
      buttons: 32,
    });
    expect(tailDown.some((c) => c.type === 'stroke-start' && c.tool === 'eraser')).toBe(true);
    fsm.process({ kind: 'up', pointerId: 1, pointerType: 'pen', x: 55, y: 55, tMs: 20 });

    // During 350ms cooldown, touch must be ignored.
    const cooldownTouch = fsm.process({
      kind: 'down',
      pointerId: 2,
      pointerType: 'touch',
      x: 60,
      y: 60,
      tMs: 100,
    });
    expect(cooldownTouch.some((c) => c.type === 'touch-ignored')).toBe(true);
    fsm.process({ kind: 'up', pointerId: 2, pointerType: 'touch', x: 60, y: 60, tMs: 120 });

    // Advance past cooldown -> barrel button triggers lasso.
    const barrelDown = fsm.process({
      kind: 'down',
      pointerId: 3,
      pointerType: 'pen',
      x: 80,
      y: 80,
      tMs: 20 + POST_LIFT_COOLDOWN_MS + 50,
      button: 2,
      buttons: 2,
    });
    expect(barrelDown.some((c) => c.type === 'stroke-start' && c.tool === 'lasso')).toBe(true);
    fsm.process({ kind: 'up', pointerId: 3, pointerType: 'pen', x: 90, y: 90, tMs: 460 });

    // Palm-pan rollback within <80ms after pan starts (after 90ms centroid buffer).
    const tPalmStart = 460 + POST_LIFT_COOLDOWN_MS + 50;
    fsm.process({ kind: 'down', pointerId: 10, pointerType: 'touch', x: 200, y: 200, tMs: tPalmStart });
    fsm.process({
      kind: 'move',
      pointerId: 10,
      pointerType: 'touch',
      x: 215,
      y: 205,
      tMs: tPalmStart + 100,
    });
    const rollbackCmds = fsm.process({
      kind: 'enter',
      pointerId: 11,
      pointerType: 'pen',
      x: 100,
      y: 100,
      tMs: tPalmStart + 140,
    });
    expect(rollbackCmds.some((c) => c.type === 'pan-rollback')).toBe(true);

    // 3. DwellHoldDetector (380ms) + Hold-to-Snap (line, rectangle, circle).
    const dwell = new DwellHoldDetector();
    expect(dwell.push(0, 0, 0)).toBe(false);
    expect(dwell.push(60, 0, 50)).toBe(false);
    expect(dwell.push(60.5, 0.5, 50 + HOLD_DWELL_MS - 10)).toBe(false);
    expect(dwell.push(61, 0.5, 50 + HOLD_DWELL_MS + 10)).toBe(true);

    const linePts: Array<[number, number]> = Array.from({ length: 16 }, (_, i) => [i * 8, 0]);
    expect(trySnapShape(linePts)?.shape).toBe('line');

    const rectPts: Array<[number, number]> = [
      ...Array.from({ length: 8 }, (_, i): [number, number] => [i * 15, 0]),
      ...Array.from({ length: 8 }, (_, i): [number, number] => [120, i * 10]),
      ...Array.from({ length: 8 }, (_, i): [number, number] => [120 - i * 15, 80]),
      ...Array.from({ length: 8 }, (_, i): [number, number] => [0, 80 - i * 10]),
      [0, 0],
    ];
    expect(trySnapShape(rectPts)?.shape).toBe('rectangle');

    const circlePts: Array<[number, number]> = Array.from({ length: 48 }, (_, i) => {
      const a = (i / 47) * Math.PI * 2;
      return [100 + Math.cos(a) * 50, 100 + Math.sin(a) * 50];
    });
    expect(trySnapShape(circlePts)?.shape).toBe('circle');

    // 4. 6-Gate Magic Scribble-to-Erase: erases target, respects Empty-Paper Rule.
    const spatial = new SurfaceSpatialIndex();
    const targetId = 'stroke-target-1';
    const target: ScribbleCandidateTarget = {
      id: targetId,
      pageId: PAGE_ID,
      points: [
        [105, 112],
        [140, 114],
        [175, 116],
      ],
      locked: false,
      createdAtMs: 0,
    };
    spatial.upsert({
      id: targetId,
      pageId: PAGE_ID,
      minX: 105,
      minY: 112,
      maxX: 175,
      maxY: 116,
      locked: false,
      createdAtMs: 0,
      kind: 'stroke',
    });
    const targetsById = new Map<string, ScribbleCandidateTarget>([[targetId, target]]);
    const scribblePts = makeHorizontalZigzagScribble();

    const eraseResult = classifyScribbleErase(
      {
        tool: 'muji-gel',
        points: scribblePts,
        startTimeMs: scribblePts[0]!.tMs,
        endTimeMs: scribblePts[scribblePts.length - 1]!.tMs,
        zoom: 1,
        pageId: PAGE_ID,
      },
      spatial,
      targetsById,
    );
    expect(eraseResult.isScribbleErase).toBe(true);
    expect(eraseResult.targetIds).toContain(targetId);

    // Empty-Paper Rule: same scribble over blank region must keep ink (not erase).
    const emptyResult = classifyScribbleErase(
      {
        tool: 'muji-gel',
        points: makeHorizontalZigzagScribble({ x0: 600, y0: 600 }),
        startTimeMs: 500,
        endTimeMs: 1100,
        zoom: 1,
        pageId: PAGE_ID,
      },
      spatial,
      targetsById,
    );
    expect(emptyResult.isScribbleErase).toBe(false);
    expect(emptyResult.failedGate).toBe('gate-6-target-coverage');
  });

  it('supports iPad workflow: Graphite Pencil tilt exemption, 2/3-finger tap Undo/Redo & InfinitePage tile hashing', () => {
    const spatial = new SurfaceSpatialIndex();
    const targetId = 'stroke-pencil-target';
    const target: ScribbleCandidateTarget = {
      id: targetId,
      pageId: PAGE_ID,
      points: [
        [105, 112],
        [175, 116],
      ],
      locked: false,
      createdAtMs: 0,
    };
    spatial.upsert({
      id: targetId,
      pageId: PAGE_ID,
      minX: 105,
      minY: 112,
      maxX: 175,
      maxY: 116,
      locked: false,
      createdAtMs: 0,
      kind: 'stroke',
    });

    const tiltedScribble = makeHorizontalZigzagScribble({ tiltX: 55, tiltY: 15 });
    const tiltResult = classifyScribbleErase(
      {
        tool: 'graphite-pencil',
        points: tiltedScribble,
        startTimeMs: tiltedScribble[0]!.tMs,
        endTimeMs: tiltedScribble[tiltedScribble.length - 1]!.tMs,
        zoom: 1,
        pageId: PAGE_ID,
      },
      spatial,
      new Map([[targetId, target]]),
    );
    expect(tiltResult.isScribbleErase).toBe(false);
    expect(tiltResult.failedGate).toBe('gate-1-pencil-tilt');
    expect(tiltResult.metrics.meanTilt).toBeGreaterThan(0.48);

    // 2-finger tap Undo / 3-finger tap Redo (<220ms, <10px travel, !penDown).
    const fsm = new CanvasInputFsm();
    fsm.process({ kind: 'down', pointerId: 1, pointerType: 'touch', x: 100, y: 100, tMs: 0 });
    fsm.process({ kind: 'down', pointerId: 2, pointerType: 'touch', x: 140, y: 100, tMs: 10 });
    fsm.process({ kind: 'up', pointerId: 1, pointerType: 'touch', x: 102, y: 101, tMs: 90 });
    const undoCmds = fsm.process({
      kind: 'up',
      pointerId: 2,
      pointerType: 'touch',
      x: 141,
      y: 102,
      tMs: 100,
    });
    expect(undoCmds.some((c) => c.type === 'undo' && c.fingerCount === 2)).toBe(true);

    fsm.process({ kind: 'down', pointerId: 3, pointerType: 'touch', x: 100, y: 100, tMs: 300 });
    fsm.process({ kind: 'down', pointerId: 4, pointerType: 'touch', x: 140, y: 100, tMs: 310 });
    fsm.process({ kind: 'down', pointerId: 5, pointerType: 'touch', x: 180, y: 100, tMs: 320 });
    fsm.process({ kind: 'up', pointerId: 3, pointerType: 'touch', x: 101, y: 101, tMs: 390 });
    fsm.process({ kind: 'up', pointerId: 4, pointerType: 'touch', x: 141, y: 101, tMs: 395 });
    const redoCmds = fsm.process({
      kind: 'up',
      pointerId: 5,
      pointerType: 'touch',
      x: 181,
      y: 101,
      tMs: 400,
    });
    expect(redoCmds.some((c) => c.type === 'redo' && c.fingerCount === 3)).toBe(true);

    // InfinitePage (`boundsPt: null`) & negative-coordinate 512px tile hashing parity.
    const placements = computeSurfacePlacements(
      [
        {
          pageId: PAGE_ID,
          kind: 'infinite',
          templateId: 'dot',
          index: 'a0',
          bounds: null,
          paperStock: 'muji-ivory',
          grainIntensity: 'subtle',
          bookmarked: false,
          hasAnnotations: false,
          thumbRev: 0,
        },
      ],
      'infinite',
    );
    expect(placements).toHaveLength(1);
    expect(placements[0]!.boundsPt).toBeNull();
    expect(placements[0]!.worldOriginXPt).toBe(0);
    expect(placements[0]!.worldOriginYPt).toBe(0);

    const tileKeys = getDirtyTileKeysForBounds({ x: -100, y: -600, w: 250, h: 150 }, 512, 1);
    expect(tileKeys).toContain('-1:-2');
    expect(tileKeys).toContain('0:-1');
  });

  it('supports Phone workflow: allowFingerDraw gate, stroke binary round-trip & flattened PDF export', async () => {
    const fsm = new CanvasInputFsm({ allowFingerDraw: true });
    const drawStart = fsm.process({
      kind: 'down',
      pointerId: 1,
      pointerType: 'touch',
      x: 24,
      y: 48,
      tMs: 0,
      pressure: 0.5,
    });
    expect(drawStart.some((c) => c.type === 'stroke-start')).toBe(true);

    // Quantized binary stroke codec round-trip (8 bytes/sample).
    const samples: StrokeSamplePoint[] = [
      { x: 10, y: 20, pressure: 0.4, tiltX: -10, tiltY: 12, dt: 0 },
      { x: 18.25, y: 24.5, pressure: 0.7, tiltX: -8, tiltY: 10, dt: 8 },
      { x: 26.75, y: 29.1, pressure: 0.9, tiltX: -5, tiltY: 8, dt: 8 },
    ];
    const encoded = encodeStrokePoints(samples);
    expect(encoded.byteLength).toBe(4 + 4 + 1 + samples.length * STROKE_BYTES_PER_SAMPLE);
    const decoded = decodeStrokePoints(encoded);
    expect(decoded).toHaveLength(samples.length);
    for (let i = 0; i < samples.length; i++) {
      expect(decoded[i]!.x).toBeCloseTo(samples[i]!.x, 1);
      expect(decoded[i]!.y).toBeCloseTo(samples[i]!.y, 1);
      expect(decoded[i]!.pressure).toBeCloseTo(samples[i]!.pressure, 1);
      expect(decoded[i]!.tiltX).toBe(samples[i]!.tiltX);
      expect(decoded[i]!.tiltY).toBe(samples[i]!.tiltY);
      expect(decoded[i]!.dt).toBe(samples[i]!.dt);
    }

    // Flattened PDF export with Cornell paper, Multiply highlighter, and appendix sticky note.
    const pdfBytes = await exportFlattenedPdf({
      title: 'CiaNotes Cross-Device QA',
      stickyNoteMode: 'appendix',
      pages: [
        {
          kind: 'paper',
          pageId: PAGE_ID,
          widthPt: 595.28,
          heightPt: 841.89,
          templateId: 'cornell',
          annotations: {
            highlighters: [
              {
                svgPathPt: 'M 40 120 L 220 120 L 220 134 L 40 134 Z',
                colorToken: 'hl-sage',
              },
            ],
            penPaths: [
              {
                svgPathPt: 'M 44 128 L 190 128',
                colorToken: 'ink-sumi',
              },
            ],
            stickyNotes: [
              {
                id: 'sticky-1',
                title: 'Review Reminder',
                body: 'Verify eigenvalue proof before Friday quiz.',
                bbox: { x: 40, y: 180, w: 180, h: 96 },
              },
            ],
          },
        },
      ],
    });

    const header = new TextDecoder().decode(pdfBytes.subarray(0, 5));
    expect(header).toBe('%PDF-');
    expect(pdfBytes.byteLength).toBeGreaterThan(500);
  });
});
