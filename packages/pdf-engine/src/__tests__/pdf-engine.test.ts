import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, degrees } from '@cantoo/pdf-lib';
import { UPLOAD_LIMITS } from '@cianotes/shared-types';
import { AnnotationMode, GlobalWorkerOptions } from 'pdfjs-dist';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BASE_PREVIEW_RADIUS,
  DESKTOP_LRU_BYTES,
  MOBILE_LRU_BYTES,
  PDFJS_ASSETS,
  PDF_TILE_SIZE_PX,
  PDF_ZOOM_BUCKETS,
  PdfTileLruCache,
  SMART_NIGHT_COLORS,
  ZOOM_SETTLE_DEBOUNCE_MS,
  ZoomSettleScheduler,
  buildSafeDocumentParams,
  buildSafeRenderParams,
  buildTileCacheKey,
  computeTileByteSize,
  computeVisibleTileCoords,
  configureSafePdfWorker,
  drawPaperTemplateVector,
  exportFlattenedPdf,
  extractPlainTextFromItems,
  getBasePreviewPageRange,
  getRecommendedTileLruBytes,
  getTextLayerPointerEvents,
  parseHexToRgb01,
  quantizeZoomBucket,
  runExportWithWatchdog,
  sanitizePdfExternalUrl,
  validatePdfUploadBytes,
  type ExportWorkerRequest,
  type ExportWorkerResponse,
  type TileCanvasLike,
  type WorkerLike,
} from '../index.js';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(testDir, '../../../..');

/** Minimal valid 1x1 transparent PNG. */
const ONE_PX_PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  ),
);

function createMockCanvas(width = 512, height = 512) {
  const clearRect = vi.fn();
  const canvas: TileCanvasLike = {
    width,
    height,
    getContext: (contextId: '2d') => (contextId === '2d' ? { clearRect } : null),
  };
  return { canvas, clearRect };
}

async function createSampleSourcePdfBytes(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const p1 = doc.addPage([600, 400]);
  p1.drawText('Lecture Slide 1: Vector Calculus');
  const p2 = doc.addPage([600, 400]);
  p2.setRotation(degrees(90));
  p2.drawText('Lecture Slide 2: Rotated Diagram');
  return doc.save();
}

describe('security: validatePdfUploadBytes & sanitizePdfExternalUrl', () => {
  it('accepts valid %PDF- bytes within size and page limits', () => {
    const bytes = new TextEncoder().encode('%PDF-1.7\n%sample');
    expect(validatePdfUploadBytes(bytes, 12)).toEqual({
      ok: true,
      byteSize: bytes.byteLength,
      pageCount: 12,
    });
    expect(validatePdfUploadBytes(bytes)).toEqual({
      ok: true,
      byteSize: bytes.byteLength,
    });
  });

  it('rejects empty, short, and non-%PDF- magic bytes', () => {
    expect(validatePdfUploadBytes(new Uint8Array(0))).toMatchObject({
      ok: false,
      code: 'EMPTY_FILE',
    });
    expect(validatePdfUploadBytes(new TextEncoder().encode('%PD'))).toMatchObject({
      ok: false,
      code: 'INVALID_MAGIC_BYTES',
    });
    expect(validatePdfUploadBytes(new TextEncoder().encode('<svg></svg>'))).toMatchObject({
      ok: false,
      code: 'INVALID_MAGIC_BYTES',
    });
  });

  it('rejects PDFs exceeding pdfMaxBytes (150 MB) and pdfMaxPages (1,000)', () => {
    const oversized = new Uint8Array(UPLOAD_LIMITS.pdfMaxBytes + 1);
    oversized.set([0x25, 0x50, 0x44, 0x46, 0x2d], 0);
    expect(validatePdfUploadBytes(oversized)).toMatchObject({
      ok: false,
      code: 'FILE_TOO_LARGE',
    });

    const validHeader = new TextEncoder().encode('%PDF-1.7\n');
    expect(validatePdfUploadBytes(validHeader, 0)).toMatchObject({
      ok: false,
      code: 'INVALID_PAGE_COUNT',
    });
    expect(validatePdfUploadBytes(validHeader, UPLOAD_LIMITS.pdfMaxPages + 1)).toMatchObject({
      ok: false,
      code: 'TOO_MANY_PAGES',
    });
  });

  it('allows only https: and mailto: URLs and blocks unsafe schemes', () => {
    expect(sanitizePdfExternalUrl('https://example.edu/paper?id=42#top')).toBe(
      'https://example.edu/paper?id=42#top',
    );
    expect(sanitizePdfExternalUrl('  mailto:prof@university.edu  ')).toBe(
      'mailto:prof@university.edu',
    );

    const blocked = [
      'javascript:alert(1)',
      'JAVASCRIPT:alert(1)',
      'java\tscript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'blob:https://example.edu/abc',
      'file:///etc/passwd',
      'vbscript:msgbox(1)',
      'http://insecure.example.edu',
      'not a url',
      '/relative/path',
      '',
    ];
    for (const candidate of blocked) {
      expect(sanitizePdfExternalUrl(candidate), candidate).toBeNull();
    }
  });
});

describe('loader: hardened pdfjs-dist worker & render params', () => {
  it('configures local workerSrc and returns hardened document init parameters', () => {
    configureSafePdfWorker();
    expect(GlobalWorkerOptions.workerSrc).toBe(PDFJS_ASSETS.workerSrc);

    const sample = new TextEncoder().encode('%PDF-1.7\n');
    const params = buildSafeDocumentParams(sample);
    expect(params.data).toBe(sample);
    expect(params.isEvalSupported).toBe(false);
    expect(params.enableXfa).toBe(false);
    expect(params.cMapUrl).toBe('/assets/pdfjs/cmaps/');
    expect(params.cMapPacked).toBe(true);
    expect(params.standardFontDataUrl).toBe('/assets/pdfjs/standard_fonts/');
    expect(params.isOffscreenCanvasSupported).toBe(true);
  });

  it('hardcodes AnnotationMode.DISABLE and applies Smart Night pageColors', () => {
    const fakeViewport = { width: 595, height: 842, scale: 1 } as Parameters<
      typeof buildSafeRenderParams
    >[0]['viewport'];
    const transform = [1, 0, 0, 1, -512, 0];

    const nightParams = buildSafeRenderParams({
      canvas: null,
      viewport: fakeViewport,
      transform,
      slideNightMode: 'smart-night',
    });
    expect(nightParams.annotationMode).toBe(AnnotationMode.DISABLE);
    expect(nightParams.transform).toEqual(transform);
    expect(nightParams.background).toBe(SMART_NIGHT_COLORS.background);
    expect(nightParams.pageColors).toEqual({
      background: '#1F1E1C',
      foreground: '#E8E3D9',
    });

    const daylightParams = buildSafeRenderParams({
      canvas: null,
      viewport: fakeViewport,
      slideNightMode: 'daylight-preview',
    });
    expect(daylightParams.annotationMode).toBe(AnnotationMode.DISABLE);
    expect(daylightParams.background).toBe('rgba(0,0,0,0)');
    expect(daylightParams.pageColors).toBeUndefined();
  });
});

describe('tilePyramid: quantization, culling, LRU GPU release & debounce', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('exposes expected constants and quantizes zoom buckets cleanly', () => {
    expect(PDF_TILE_SIZE_PX).toBe(512);
    expect(PDF_ZOOM_BUCKETS).toEqual([1.5, 2, 3, 4, 6]);
    expect(MOBILE_LRU_BYTES).toBe(96 * 1024 * 1024);
    expect(DESKTOP_LRU_BYTES).toBe(192 * 1024 * 1024);
    expect(BASE_PREVIEW_RADIUS).toBe(2);
    expect(ZOOM_SETTLE_DEBOUNCE_MS).toBe(90);
    expect(getRecommendedTileLruBytes(true)).toBe(MOBILE_LRU_BYTES);
    expect(getRecommendedTileLruBytes(false)).toBe(DESKTOP_LRU_BYTES);

    expect(quantizeZoomBucket(1.0)).toBeNull();
    expect(quantizeZoomBucket(1.35)).toBeNull();
    expect(quantizeZoomBucket(1.36)).toBe(1.5);
    expect(quantizeZoomBucket(1.5)).toBe(1.5);
    expect(quantizeZoomBucket(1.75)).toBe(2);
    expect(quantizeZoomBucket(2.5)).toBe(3);
    expect(quantizeZoomBucket(3.8)).toBe(4);
    expect(quantizeZoomBucket(4.5)).toBe(6);
    expect(quantizeZoomBucket(12)).toBe(6);
  });

  it('computes visible tile coords and clamped base preview ranges', () => {
    expect(computeVisibleTileCoords(512, 512, 0, 0, 512)).toEqual([{ col: 0, row: 0 }]);
    expect(computeVisibleTileCoords(513, 512, 0, 0, 512)).toEqual([
      { col: 0, row: 0 },
      { col: 1, row: 0 },
    ]);
    expect(computeVisibleTileCoords(600, 600, 512, 256, 512)).toEqual([
      { col: 1, row: 0 },
      { col: 2, row: 0 },
      { col: 1, row: 1 },
      { col: 2, row: 1 },
    ]);
    expect(computeVisibleTileCoords(0, 512, 0, 0)).toEqual([]);

    expect(getBasePreviewPageRange(5, 6, 20)).toEqual({ start: 3, end: 8 });
    expect(getBasePreviewPageRange(0, 1, 3)).toEqual({ start: 0, end: 2 });
    expect(getBasePreviewPageRange(0, 0, 0)).toBeNull();
  });

  it('evicts least-recently-used tiles and runs WebKit GPU backing-store release', () => {
    const oneTileBytes = computeTileByteSize(512, 512);
    expect(oneTileBytes).toBe(1024 * 1024);

    const cache = new PdfTileLruCache(oneTileBytes * 2);
    const tileA = {
      key: buildTileCacheKey('p1', 2, 0, 0),
      byteSize: oneTileBytes,
      bitmap: { close: vi.fn() },
      ...createMockCanvas(512, 512),
    };
    const tileB = {
      key: buildTileCacheKey('p1', 2, 1, 0),
      byteSize: oneTileBytes,
      bitmap: { close: vi.fn() },
      ...createMockCanvas(512, 512),
    };
    const tileC = {
      key: buildTileCacheKey('p1', 2, 2, 0),
      byteSize: oneTileBytes,
      bitmap: { close: vi.fn() },
      ...createMockCanvas(512, 512),
    };

    cache.set(tileA);
    cache.set(tileB);
    expect(cache.size).toBe(2);
    expect(cache.byteSize).toBe(oneTileBytes * 2);

    // Promote tileA to MRU so tileB becomes the eviction victim.
    expect(cache.get(tileA.key)).toBe(tileA);

    cache.set(tileC);
    expect(cache.has(tileB.key)).toBe(false);
    expect(cache.has(tileA.key)).toBe(true);
    expect(cache.has(tileC.key)).toBe(true);
    expect(cache.byteSize).toBe(oneTileBytes * 2);

    expect(tileB.bitmap.close).toHaveBeenCalledTimes(1);
    expect(tileB.canvas.width).toBe(1);
    expect(tileB.canvas.height).toBe(1);
    expect(tileB.clearRect).toHaveBeenCalledWith(0, 0, 1, 1);

    cache.clear();
    expect(cache.size).toBe(0);
    expect(cache.byteSize).toBe(0);
    expect(tileA.bitmap.close).toHaveBeenCalledTimes(1);
    expect(tileA.canvas.width).toBe(1);
    expect(tileA.canvas.height).toBe(1);
    expect(tileC.bitmap.close).toHaveBeenCalledTimes(1);
  });

  it('debounces zoom-settle requests by 90ms and cancels stale requests', () => {
    vi.useFakeTimers();
    const scheduler = new ZoomSettleScheduler(ZOOM_SETTLE_DEBOUNCE_MS);
    const fired: number[] = [];
    const signals: AbortSignal[] = [];

    const id1 = scheduler.schedule((req) => {
      fired.push(req.requestId);
    });
    vi.advanceTimersByTime(60);

    const id2 = scheduler.schedule((req) => {
      fired.push(req.requestId);
      signals.push(req.signal);
    });
    expect(scheduler.isCurrent(id1)).toBe(false);
    expect(scheduler.isCurrent(id2)).toBe(true);

    vi.advanceTimersByTime(89);
    expect(fired).toEqual([]);

    vi.advanceTimersByTime(1);
    expect(fired).toEqual([id2]);
    expect(signals[0]?.aborted).toBe(false);

    // Subsequent cancel marks active request aborted.
    scheduler.cancel();
    expect(signals[0]?.aborted).toBe(true);
    scheduler.dispose();
  });
});

describe('textLayer: pointer gating and plain text extraction', () => {
  it('disables pointer events while drawing and enables them for select / alt-hold', () => {
    expect(getTextLayerPointerEvents('draw')).toBe('none');
    expect(getTextLayerPointerEvents('text-select')).toBe('auto');
    expect(getTextLayerPointerEvents('alt-hold')).toBe('auto');
  });

  it('joins pdf.js text items cleanly while skipping marked content markers', () => {
    const text = extractPlainTextFromItems([
      {},
      { str: 'Theorem', hasEOL: false },
      { str: '1.1', hasEOL: true },
      { str: 'Let' },
      { str: 'x > 0.' },
      { str: '', hasEOL: true },
      { str: 'QED' },
    ]);
    expect(text).toBe('Theorem 1.1\nLet x > 0.\nQED');
  });
});

describe('exportPipeline: @cantoo/pdf-lib end-to-end flattened PDF export', () => {
  it('parses valid 6-digit hex colors and rejects malformed values', () => {
    const black = parseHexToRgb01('#000000');
    expect(black).toEqual({ r: 0, g: 0, b: 0 });
    const white = parseHexToRgb01('FFFFFF');
    expect(white).toEqual({ r: 1, g: 1, b: 1 });
    expect(() => parseHexToRgb01('#123')).toThrow();
  });

  it('exports copied/rotated source page + cornell paper + Multiply highlighter + Gel path + inline sticky', async () => {
    const srcBytes = await createSampleSourcePdfBytes();
    const progressEvents: number[] = [];

    const outBytes = await exportFlattenedPdf({
      title: 'CiaNotes Export Test',
      sourcePdfs: { lecture: srcBytes },
      includePaperBackground: true,
      paperGrainPngBytes: ONE_PX_PNG,
      stickyNoteMode: 'inline-expanded',
      onProgress: (percent) => progressEvents.push(percent),
      pages: [
        {
          kind: 'pdf',
          pageId: 'p-slide-1',
          sourceAssetId: 'lecture',
          sourcePageIndex: 0,
          pdfRotationDelta: 90,
          annotations: {
            highlighters: [
              {
                svgPathPt: 'M 20 20 L 180 20 L 180 36 L 20 36 Z',
                colorToken: 'hl-ochre',
              },
            ],
            penPaths: [
              {
                svgPathPt: 'M 25 25 Q 60 10 95 25 L 95 27 Q 60 12 25 27 Z',
                colorToken: 'ink-sumi',
              },
            ],
            graphiteOverlays: [
              {
                bytes: ONE_PX_PNG,
                mimeType: 'image/png',
                bbox: { x: 40, y: 60, w: 80, h: 30 },
              },
            ],
            imageOverlays: [
              {
                bytes: ONE_PX_PNG,
                mimeType: 'image/png',
                bbox: { x: 140, y: 60, w: 40, h: 40 },
              },
            ],
            textBoxes: [
              {
                text: 'Key equation: E = mc^2 with warm note',
                bbox: { x: 40, y: 120, w: 220, h: 40 },
              },
            ],
            stickyNotes: [
              {
                id: 'st-1',
                title: 'Exam Reminder',
                body: 'Verify Stokes theorem boundary orientation before Friday.',
                bbox: { x: 260, y: 40, w: 180, h: 110 },
                localPaths: [
                  {
                    svgPathPt: 'M 10 60 L 120 60 L 120 63 L 10 63 Z',
                    colorToken: 'ink-crimson',
                  },
                ],
              },
            ],
          },
        },
        {
          kind: 'paper',
          pageId: 'p-cornell-1',
          widthPt: 595.28,
          heightPt: 841.89,
          templateId: 'cornell',
        },
      ],
    });

    expect(new TextDecoder().decode(outBytes.slice(0, 5))).toBe('%PDF-');
    expect(progressEvents[0]).toBe(0);
    expect(progressEvents[progressEvents.length - 1]).toBe(100);

    const reloaded = await PDFDocument.load(outBytes);
    expect(reloaded.getPageCount()).toBe(2);
    expect(reloaded.getPage(0).getRotation().angle).toBe(90);
    expect(reloaded.getTitle()).toBe('CiaNotes Export Test');
  });

  it('appends a sticky notes appendix page in appendix mode and draws all paper templates', async () => {
    const srcBytes = await createSampleSourcePdfBytes();

    const outBytes = await exportFlattenedPdf({
      sourcePdfs: { lecture: srcBytes },
      stickyNoteMode: 'appendix',
      pages: [
        {
          kind: 'pdf',
          pageId: 'p-slide-2',
          sourceAssetId: 'lecture',
          sourcePageIndex: 1,
          pdfRotationDelta: 90,
          annotations: {
            stickyNotes: [
              {
                id: 'st-appendix-1',
                title: 'Formula Proof',
                body: 'Derive via integration by parts twice.',
                bbox: { x: 20, y: 20, w: 160, h: 90 },
              },
            ],
          },
        },
        {
          kind: 'paper',
          pageId: 'p-notes-1',
          widthPt: 515.91,
          heightPt: 728.5,
          templateId: 'ruled',
        },
      ],
    });

    expect(new TextDecoder().decode(outBytes.slice(0, 5))).toBe('%PDF-');
    const reloaded = await PDFDocument.load(outBytes);
    // 1 copied PDF + 1 ruled paper + 1 appendix page = 3 pages
    expect(reloaded.getPageCount()).toBe(3);
    expect(reloaded.getPage(0).getRotation().angle).toBe(180);

    // Sanity check all remaining paper template renderers
    const templateDoc = await PDFDocument.create();
    for (const tpl of ['blank', 'dot', 'grid', 'ruled', 'cornell', 'planner'] as const) {
      const p = templateDoc.addPage([419.53, 595.28]);
      drawPaperTemplateVector(p, tpl);
    }
    const tplBytes = await templateDoc.save();
    expect(new TextDecoder().decode(tplBytes.slice(0, 5))).toBe('%PDF-');
  });

  it('subsets trusted bundled TTF fonts via fontkit when supplied', async () => {
    const fontPath = path.join(
      repoRoot,
      'apps/web/public/assets/pdfjs/standard_fonts/LiberationSans-Regular.ttf',
    );
    const fontBytes = new Uint8Array(fs.readFileSync(fontPath));

    const outBytes = await exportFlattenedPdf({
      trustedFontBytes: fontBytes,
      pages: [
        {
          kind: 'paper',
          pageId: 'p-font-1',
          widthPt: 595.28,
          heightPt: 841.89,
          templateId: 'blank',
          annotations: {
            textBoxes: [
              {
                text: 'Unicode test: alpha — beta → gamma',
                bbox: { x: 40, y: 40, w: 300, h: 40 },
              },
            ],
          },
        },
      ],
    });

    expect(new TextDecoder().decode(outBytes.slice(0, 5))).toBe('%PDF-');
    const reloaded = await PDFDocument.load(outBytes);
    expect(reloaded.getPageCount()).toBe(1);
  });
});

describe('exportWatchdog: worker timeout termination & protocol', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('terminates stalled worker and rejects when watchdog timeout elapses', async () => {
    vi.useFakeTimers();
    const terminate = vi.fn();
    const postMessage = vi.fn();

    const fakeWorker: WorkerLike = {
      onmessage: null,
      onerror: null,
      postMessage,
      terminate,
    };

    const promise = runExportWithWatchdog(
      () => fakeWorker,
      { pages: [] },
      250,
    );

    const expectation = expect(promise).rejects.toThrow(/timed out after 250ms/i);
    await vi.advanceTimersByTimeAsync(250);
    await expectation;
    expect(terminate).toHaveBeenCalledTimes(1);
  });

  it('forwards progress events, strips onProgress before postMessage, resolves bytes, and terminates', async () => {
    const terminate = vi.fn();
    const progressSeen: Array<{ percent: number; stage: string }> = [];
    const expectedBytes = new TextEncoder().encode('%PDF-1.7\n');

    let postedReq: ExportWorkerRequest | undefined;
    const fakeWorker: WorkerLike = {
      onmessage: null,
      onerror: null,
      terminate,
      postMessage: (msg) => {
        postedReq = msg;
        const send = (data: ExportWorkerResponse) => {
          fakeWorker.onmessage?.({ data });
        };
        queueMicrotask(() => {
          send({ id: msg.id, type: 'progress', percent: 50, stage: 'page-1' });
          send({ id: msg.id, type: 'done', bytes: expectedBytes });
        });
      },
    };

    const bytes = await runExportWithWatchdog(() => fakeWorker, {
      pages: [],
      onProgress: (percent, stage) => progressSeen.push({ percent, stage }),
    });

    expect(postedReq).toBeDefined();
    expect('onProgress' in (postedReq?.payload ?? {})).toBe(false);
    expect(progressSeen).toEqual([{ percent: 50, stage: 'page-1' }]);
    expect(bytes).toBe(expectedBytes);
    expect(terminate).toHaveBeenCalledTimes(1);
  });

  it('rejects and terminates on worker error responses', async () => {
    const terminate = vi.fn();
    const fakeWorker: WorkerLike = {
      onmessage: null,
      onerror: null,
      terminate,
      postMessage: (msg) => {
        queueMicrotask(() => {
          fakeWorker.onmessage?.({
            data: { id: msg.id, type: 'error', message: 'Boom: corrupt PDF' },
          });
        });
      },
    };

    await expect(runExportWithWatchdog(() => fakeWorker, { pages: [] })).rejects.toThrow(
      'Boom: corrupt PDF',
    );
    expect(terminate).toHaveBeenCalledTimes(1);
  });
});

describe('pdfjs local asset bundle verification', () => {
  it('verifies copy-pdfjs-assets.mjs populated worker, cmaps, and standard_fonts', () => {
    const baseDir = path.join(repoRoot, 'apps/web/public/assets/pdfjs');
    const workerPath = path.join(baseDir, 'pdf.worker.min.mjs');
    const cmapsDir = path.join(baseDir, 'cmaps');
    const standardFontsDir = path.join(baseDir, 'standard_fonts');

    expect(fs.existsSync(workerPath)).toBe(true);
    expect(fs.statSync(workerPath).size).toBeGreaterThan(100_000);
    expect(fs.readdirSync(cmapsDir).length).toBeGreaterThan(100);
    expect(fs.readdirSync(standardFontsDir).length).toBeGreaterThan(10);
  });
});
