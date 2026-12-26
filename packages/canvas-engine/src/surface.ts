import type { PageDescriptor, PageViewMode, SurfacePlacement } from '@cianotes/shared-types';
import type { Vec2 } from './geometry.js';

export const CONTINUOUS_VERTICAL_GAP_PT = 24;
export const TWO_PAGE_SPREAD_HALF_GAP_PT = 8;
export const DEFAULT_HORIZONTAL_OVERSCROLL_PT = 160;
export const DEFAULT_TILE_SIZE_PX = 512;

export interface CameraState {
  /** World X coordinate (72-DPI pt) at the top-left corner of the viewport. */
  readonly xPt: number;
  /** World Y coordinate (72-DPI pt) at the top-left corner of the viewport. */
  readonly yPt: number;
  /** Scale factor converting 72-DPI pt into CSS pixels (px = pt * zoom). */
  readonly zoom: number;
  readonly viewportWidthPx: number;
  readonly viewportHeightPx: number;
  readonly dpr?: number;
}

export interface WorldRectPt {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface SurfacePlacementOptions {
  readonly activePageIndex?: number;
  readonly verticalGapPt?: number;
  readonly spreadHalfGapPt?: number;
}

export interface CameraClampBounds {
  readonly clampCamera: boolean;
  readonly minXPt: number;
  readonly maxXPt: number;
  readonly minYPt: number;
  readonly maxYPt: number;
}

export interface SurfaceAdapter {
  readonly pageId: string;
  readonly kind: PageDescriptor['kind'];
  readonly placement: SurfacePlacement;
  readonly clampCamera: boolean;
  worldToLocal(wx: number, wy: number): Vec2;
  localToWorld(lx: number, ly: number): Vec2;
  containsWorldPoint(wx: number, wy: number): boolean;
  getVisibleLocalRect(camera: CameraState): WorldRectPt | null;
}

export function screenToWorld(sx: number, sy: number, camera: CameraState): Vec2 {
  const safeZoom = Math.max(camera.zoom, 1e-6);
  return [camera.xPt + sx / safeZoom, camera.yPt + sy / safeZoom];
}

export function worldToScreen(wx: number, wy: number, camera: CameraState): Vec2 {
  return [(wx - camera.xPt) * camera.zoom, (wy - camera.yPt) * camera.zoom];
}

export function worldToSurfaceLocal(wx: number, wy: number, placement: SurfacePlacement): Vec2 {
  return [wx - placement.worldOriginXPt, wy - placement.worldOriginYPt];
}

export function surfaceLocalToWorld(lx: number, ly: number, placement: SurfacePlacement): Vec2 {
  return [lx + placement.worldOriginXPt, ly + placement.worldOriginYPt];
}

export function getVisibleWorldRect(camera: CameraState): WorldRectPt {
  const safeZoom = Math.max(camera.zoom, 1e-6);
  return {
    x: camera.xPt,
    y: camera.yPt,
    w: camera.viewportWidthPx / safeZoom,
    h: camera.viewportHeightPx / safeZoom,
  };
}

function getPageDimensionsPt(page: PageDescriptor): { w: number; h: number } | null {
  if (page.kind === 'infinite') {
    return null;
  }
  return { w: page.widthPt, h: page.heightPt };
}

/**
 * Computes world-space placements for bounded pages and unbounded InfinitePage surfaces.
 *
 * - `continuous-vertical`: centered horizontally at `-w / 2`, separated vertically by `24pt`
 * - `single-page`: centered at `(-w / 2, 0)`
 * - `two-page-spread`: left page at `[-w_L - 8pt, 0]`, right page at `[+8pt, 0]`
 * - `infinite`: origin `(0, 0)`, `boundsPt: null` (pan clamp disabled)
 */
export function computeSurfacePlacements(
  pages: readonly PageDescriptor[],
  viewMode: PageViewMode,
  options: SurfacePlacementOptions = {},
): SurfacePlacement[] {
  if (pages.length === 0) return [];

  const verticalGapPt = options.verticalGapPt ?? CONTINUOUS_VERTICAL_GAP_PT;
  const spreadHalfGapPt = options.spreadHalfGapPt ?? TWO_PAGE_SPREAD_HALF_GAP_PT;
  const activeIdx = Math.max(0, Math.min(pages.length - 1, options.activePageIndex ?? 0));

  if (viewMode === 'infinite') {
    const page = pages[activeIdx]!;
    return [
      {
        pageId: page.pageId,
        worldOriginXPt: 0,
        worldOriginYPt: 0,
        boundsPt: null,
      },
    ];
  }

  if (viewMode === 'single-page') {
    const page = pages[activeIdx]!;
    const dims = getPageDimensionsPt(page);
    if (!dims) {
      return [
        {
          pageId: page.pageId,
          worldOriginXPt: 0,
          worldOriginYPt: 0,
          boundsPt: null,
        },
      ];
    }
    return [
      {
        pageId: page.pageId,
        worldOriginXPt: -dims.w * 0.5,
        worldOriginYPt: 0,
        boundsPt: dims,
      },
    ];
  }

  if (viewMode === 'two-page-spread') {
    const leftPage = pages[activeIdx]!;
    const rightPage = pages[activeIdx + 1];
    const placements: SurfacePlacement[] = [];
    const leftDims = getPageDimensionsPt(leftPage);
    if (!leftDims) {
      return [
        {
          pageId: leftPage.pageId,
          worldOriginXPt: 0,
          worldOriginYPt: 0,
          boundsPt: null,
        },
      ];
    }
    placements.push({
      pageId: leftPage.pageId,
      worldOriginXPt: -leftDims.w - spreadHalfGapPt,
      worldOriginYPt: 0,
      boundsPt: leftDims,
    });
    if (rightPage) {
      const rightDims = getPageDimensionsPt(rightPage);
      if (rightDims) {
        placements.push({
          pageId: rightPage.pageId,
          worldOriginXPt: spreadHalfGapPt,
          worldOriginYPt: 0,
          boundsPt: rightDims,
        });
      }
    }
    return placements;
  }

  // continuous-vertical
  const placements: SurfacePlacement[] = [];
  let cumulativeY = 0;
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i]!;
    const dims = getPageDimensionsPt(page);
    if (!dims) {
      placements.push({
        pageId: page.pageId,
        worldOriginXPt: 0,
        worldOriginYPt: 0,
        boundsPt: null,
      });
      continue;
    }
    placements.push({
      pageId: page.pageId,
      worldOriginXPt: -dims.w * 0.5,
      worldOriginYPt: cumulativeY,
      boundsPt: dims,
    });
    cumulativeY += dims.h + verticalGapPt;
  }
  return placements;
}

export function getCameraClampBounds(
  placements: readonly SurfacePlacement[],
  overscrollPt = DEFAULT_HORIZONTAL_OVERSCROLL_PT,
): CameraClampBounds | null {
  if (placements.length === 0) return null;
  if (placements.some((p) => p.boundsPt === null)) {
    return {
      clampCamera: false,
      minXPt: -Infinity,
      maxXPt: Infinity,
      minYPt: -Infinity,
      maxYPt: Infinity,
    };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of placements) {
    const b = p.boundsPt!;
    if (p.worldOriginXPt < minX) minX = p.worldOriginXPt;
    if (p.worldOriginXPt + b.w > maxX) maxX = p.worldOriginXPt + b.w;
    if (p.worldOriginYPt < minY) minY = p.worldOriginYPt;
    if (p.worldOriginYPt + b.h > maxY) maxY = p.worldOriginYPt + b.h;
  }

  return {
    clampCamera: true,
    minXPt: minX - overscrollPt,
    maxXPt: maxX + overscrollPt,
    minYPt: minY - overscrollPt,
    maxYPt: maxY + overscrollPt,
  };
}

export function createSurfaceAdapter(
  page: PageDescriptor,
  placement: SurfacePlacement,
): SurfaceAdapter {
  const clampCamera = placement.boundsPt !== null;

  return {
    pageId: page.pageId,
    kind: page.kind,
    placement,
    clampCamera,
    worldToLocal(wx: number, wy: number): Vec2 {
      return worldToSurfaceLocal(wx, wy, placement);
    },
    localToWorld(lx: number, ly: number): Vec2 {
      return surfaceLocalToWorld(lx, ly, placement);
    },
    containsWorldPoint(wx: number, wy: number): boolean {
      const b = placement.boundsPt;
      if (b === null) return true;
      const lx = wx - placement.worldOriginXPt;
      const ly = wy - placement.worldOriginYPt;
      return lx >= 0 && lx <= b.w && ly >= 0 && ly <= b.h;
    },
    getVisibleLocalRect(camera: CameraState): WorldRectPt | null {
      const view = getVisibleWorldRect(camera);
      const lx = view.x - placement.worldOriginXPt;
      const ly = view.y - placement.worldOriginYPt;
      const b = placement.boundsPt;
      if (b === null) {
        return { x: lx, y: ly, w: view.w, h: view.h };
      }
      const x0 = Math.max(0, lx);
      const y0 = Math.max(0, ly);
      const x1 = Math.min(b.w, lx + view.w);
      const y1 = Math.min(b.h, ly + view.h);
      if (x1 <= x0 || y1 <= y0) return null;
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    },
  };
}

/**
 * Hashes a rectangle in SurfaceLocal pt into unbounded integer tile keys (`tx:ty`),
 * supporting negative coordinates for InfinitePage surfaces.
 */
export function getDirtyTileKeysForBounds(
  rect: WorldRectPt,
  tilePx = DEFAULT_TILE_SIZE_PX,
  scale = 1,
): string[] {
  const safeTilePx = Math.max(1, tilePx);
  const safeScale = Math.max(scale, 1e-6);

  const minPxX = rect.x * safeScale;
  const minPxY = rect.y * safeScale;
  const maxPxX = rect.w > 0 ? (rect.x + rect.w) * safeScale - 1e-9 : minPxX;
  const maxPxY = rect.h > 0 ? (rect.y + rect.h) * safeScale - 1e-9 : minPxY;

  const minTx = Math.floor(minPxX / safeTilePx);
  const maxTx = Math.floor(maxPxX / safeTilePx);
  const minTy = Math.floor(minPxY / safeTilePx);
  const maxTy = Math.floor(maxPxY / safeTilePx);

  const keys: string[] = [];
  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      keys.push(`${tx}:${ty}`);
    }
  }
  return keys;
}

export function parseTileKey(key: string): { tx: number; ty: number } {
  const sep = key.indexOf(':');
  if (sep === -1) throw new Error(`Invalid tile key: ${key}`);
  const tx = Number(key.slice(0, sep));
  const ty = Number(key.slice(sep + 1));
  if (!Number.isInteger(tx) || !Number.isInteger(ty)) {
    throw new Error(`Invalid integer coordinates in tile key: ${key}`);
  }
  return { tx, ty };
}
