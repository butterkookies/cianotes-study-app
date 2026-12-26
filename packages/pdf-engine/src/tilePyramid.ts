export const PDF_TILE_SIZE_PX = 512;
export const PDF_ZOOM_BUCKETS = [1.5, 2, 3, 4, 6] as const;
export const TILE_ZOOM_ACTIVATION_THRESHOLD = 1.35;
export const MOBILE_LRU_BYTES = 96 * 1024 * 1024;
export const DESKTOP_LRU_BYTES = 192 * 1024 * 1024;
export const BASE_PREVIEW_RADIUS = 2;
export const ZOOM_SETTLE_DEBOUNCE_MS = 90;

export type PdfZoomBucket = (typeof PDF_ZOOM_BUCKETS)[number];

export interface TileCoord {
  readonly col: number;
  readonly row: number;
}

export interface PageRange {
  readonly start: number;
  readonly end: number;
}

/**
 * Quantizes camera zoom to power-of-sqrt(2) tile buckets so slight zoom jitter
 * hits the LRU tile cache. Returns `null` below the activation threshold
 * (`<= 1.35`), where the Tier 1 base preview covers rendering.
 */
export function quantizeZoomBucket(zoom: number): PdfZoomBucket | null {
  if (!Number.isFinite(zoom) || zoom <= TILE_ZOOM_ACTIVATION_THRESHOLD) {
    return null;
  }
  for (const bucket of PDF_ZOOM_BUCKETS) {
    if (zoom <= bucket) {
      return bucket;
    }
  }
  return PDF_ZOOM_BUCKETS[PDF_ZOOM_BUCKETS.length - 1] ?? 6;
}

/**
 * Computes physical-pixel tile coordinates `(col, row)` intersecting the
 * visible viewport rectangle.
 */
export function computeVisibleTileCoords(
  viewportWidth: number,
  viewportHeight: number,
  scrollX: number,
  scrollY: number,
  tileSizePx: number = PDF_TILE_SIZE_PX,
): TileCoord[] {
  if (
    !Number.isFinite(viewportWidth) ||
    !Number.isFinite(viewportHeight) ||
    !Number.isFinite(scrollX) ||
    !Number.isFinite(scrollY) ||
    !Number.isFinite(tileSizePx) ||
    viewportWidth <= 0 ||
    viewportHeight <= 0 ||
    tileSizePx <= 0
  ) {
    return [];
  }

  const startCol = Math.max(0, Math.floor(scrollX / tileSizePx));
  const endCol = Math.ceil((scrollX + viewportWidth) / tileSizePx) - 1;
  const startRow = Math.max(0, Math.floor(scrollY / tileSizePx));
  const endRow = Math.ceil((scrollY + viewportHeight) / tileSizePx) - 1;

  if (endCol < startCol || endRow < startRow) {
    return [];
  }

  const coords: TileCoord[] = [];
  for (let row = startRow; row <= endRow; row++) {
    for (let col = startCol; col <= endCol; col++) {
      coords.push({ col, row });
    }
  }
  return coords;
}

/**
 * Returns the clamped inclusive page index range `[visibleStart - radius .. visibleEnd + radius]`
 * maintained for Tier 1 base previews. Returns `null` if `totalPages <= 0`.
 */
export function getBasePreviewPageRange(
  visibleStart: number,
  visibleEnd: number,
  totalPages: number,
  radius: number = BASE_PREVIEW_RADIUS,
): PageRange | null {
  if (!Number.isFinite(totalPages) || totalPages <= 0) {
    return null;
  }

  const safeTotal = Math.floor(totalPages);
  const safeRadius = Math.max(0, Math.floor(Number.isFinite(radius) ? radius : BASE_PREVIEW_RADIUS));
  const rawLo = Math.floor(Math.min(visibleStart, visibleEnd));
  const rawHi = Math.floor(Math.max(visibleStart, visibleEnd));

  const clampedLo = Math.max(0, Math.min(safeTotal - 1, rawLo));
  const clampedHi = Math.max(0, Math.min(safeTotal - 1, rawHi));

  return {
    start: Math.max(0, clampedLo - safeRadius),
    end: Math.min(safeTotal - 1, clampedHi + safeRadius),
  };
}

export function buildTileCacheKey(
  pageId: string,
  zoomBucket: number,
  col: number,
  row: number,
): string {
  return `${pageId}@${zoomBucket}:${col},${row}`;
}

export function computeTileByteSize(widthPx: number, heightPx: number): number {
  return Math.max(0, Math.ceil(widthPx)) * Math.max(0, Math.ceil(heightPx)) * 4;
}

export function getRecommendedTileLruBytes(isMobile: boolean): number {
  return isMobile ? MOBILE_LRU_BYTES : DESKTOP_LRU_BYTES;
}

export interface TileCanvas2DContextLike {
  clearRect(x: number, y: number, w: number, h: number): void;
}

export interface TileCanvasLike {
  width: number;
  height: number;
  getContext(contextId: '2d'): TileCanvas2DContextLike | null;
}

export interface TileBitmapLike {
  close(): void;
}

export interface PdfTileCacheEntry {
  readonly key: string;
  readonly byteSize: number;
  readonly bitmap?: TileBitmapLike | null;
  readonly canvas: TileCanvasLike;
}

/**
 * Forces immediate WebKit / GPU backing-store reclamation on evicted tiles by
 * closing the `ImageBitmap`, shrinking the backing canvas to `1x1`, and clearing it.
 */
export function releaseTileEntry(entry: PdfTileCacheEntry): void {
  entry.bitmap?.close();
  entry.canvas.width = 1;
  entry.canvas.height = 1;
  entry.canvas.getContext('2d')?.clearRect(0, 0, 1, 1);
}

/**
 * Byte-accounted LRU cache for Tier 2 `512x512` PDF tiles with mandatory
 * WebKit Jetsam GPU backing-store release on eviction, deletion, and clear.
 */
export class PdfTileLruCache {
  private readonly entries = new Map<string, PdfTileCacheEntry>();
  private readonly maxBytes: number;
  private totalBytes = 0;

  constructor(maxBytes: number = DESKTOP_LRU_BYTES) {
    if (!Number.isFinite(maxBytes) || maxBytes < 0) {
      throw new RangeError(`maxBytes must be a non-negative finite number (received ${String(maxBytes)})`);
    }
    this.maxBytes = maxBytes;
  }

  get capacityBytes(): number {
    return this.maxBytes;
  }

  get byteSize(): number {
    return this.totalBytes;
  }

  get size(): number {
    return this.entries.size;
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  get(key: string): PdfTileCacheEntry | undefined {
    const entry = this.entries.get(key);
    if (!entry) {
      return undefined;
    }
    // Refresh insertion order to mark as most-recently-used.
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry;
  }

  set(entry: PdfTileCacheEntry): void {
    const safeBytes = Math.max(0, entry.byteSize);
    const existing = this.entries.get(entry.key);
    if (existing) {
      this.entries.delete(entry.key);
      this.totalBytes -= Math.max(0, existing.byteSize);
      if (existing !== entry) {
        releaseTileEntry(existing);
      }
    }

    this.entries.set(entry.key, entry);
    this.totalBytes += safeBytes;
    this.evictToCapacity();
  }

  delete(key: string): boolean {
    const existing = this.entries.get(key);
    if (!existing) {
      return false;
    }
    this.entries.delete(key);
    this.totalBytes -= Math.max(0, existing.byteSize);
    releaseTileEntry(existing);
    return true;
  }

  evictPage(pageId: string): number {
    const prefix = `${pageId}@`;
    let removed = 0;
    for (const [key, entry] of this.entries.entries()) {
      if (key.startsWith(prefix)) {
        this.entries.delete(key);
        this.totalBytes -= Math.max(0, entry.byteSize);
        releaseTileEntry(entry);
        removed++;
      }
    }
    return removed;
  }

  clear(): void {
    for (const entry of this.entries.values()) {
      releaseTileEntry(entry);
    }
    this.entries.clear();
    this.totalBytes = 0;
  }

  private evictToCapacity(): void {
    while (this.totalBytes > this.maxBytes && this.entries.size > 0) {
      const oldest = this.entries.entries().next();
      if (oldest.done) {
        break;
      }
      const [oldestKey, oldestEntry] = oldest.value;
      this.entries.delete(oldestKey);
      this.totalBytes -= Math.max(0, oldestEntry.byteSize);
      releaseTileEntry(oldestEntry);
    }
  }
}

export interface ScheduledTileRequest {
  readonly requestId: number;
  readonly signal: AbortSignal;
}

/**
 * Debounces high-DPI tile rasterization requests after pinch/wheel zoom or
 * scroll settles, canceling superseded timers and aborting stale signals.
 */
export class ZoomSettleScheduler {
  private readonly debounceMs: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private activeController: AbortController | null = null;
  private latestRequestId = 0;

  constructor(debounceMs: number = ZOOM_SETTLE_DEBOUNCE_MS) {
    if (!Number.isFinite(debounceMs) || debounceMs < 0) {
      throw new RangeError(`debounceMs must be non-negative (received ${String(debounceMs)})`);
    }
    this.debounceMs = debounceMs;
  }

  schedule(callback: (request: ScheduledTileRequest) => void): number {
    this.cancel();
    const requestId = this.latestRequestId;
    const controller = new AbortController();
    this.activeController = controller;

    this.timer = setTimeout(() => {
      this.timer = null;
      if (controller.signal.aborted || requestId !== this.latestRequestId) {
        return;
      }
      callback({ requestId, signal: controller.signal });
    }, this.debounceMs);

    return requestId;
  }

  cancel(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.activeController !== null) {
      this.activeController.abort();
      this.activeController = null;
    }
    this.latestRequestId += 1;
  }

  isCurrent(requestId: number): boolean {
    return requestId === this.latestRequestId;
  }

  dispose(): void {
    this.cancel();
  }
}
