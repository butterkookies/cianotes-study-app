import RBush, { type BBox as RBushBBox } from 'rbush';
import type { BBox, Vec2 } from './geometry.js';

export interface SpatialEntry extends RBushBBox {
  readonly id: string;
  readonly pageId: string;
  readonly locked: boolean;
  readonly createdAtMs: number;
  readonly kind: string;
}

export interface SpatialSegmentQueryOptions {
  readonly paddingPt?: number;
  readonly unlockedOnly?: boolean;
  readonly kind?: string;
}

/**
 * Per-surface R-tree spatial index backed by `rbush` for 120Hz eraser hit-testing,
 * Magic Scribble-to-Erase target lookup, Lasso selection, and tile culling.
 */
export class SurfaceSpatialIndex {
  private readonly trees = new Map<string, RBush<SpatialEntry>>();
  private readonly entriesById = new Map<string, SpatialEntry>();
  private readonly maxEntries: number;

  constructor(maxEntries = 9) {
    this.maxEntries = maxEntries;
  }

  private getOrCreateTree(pageId: string): RBush<SpatialEntry> {
    let tree = this.trees.get(pageId);
    if (!tree) {
      tree = new RBush<SpatialEntry>(this.maxEntries);
      this.trees.set(pageId, tree);
    }
    return tree;
  }

  upsert(entry: SpatialEntry): void {
    const existing = this.entriesById.get(entry.id);
    if (existing) {
      const oldTree = this.trees.get(existing.pageId);
      oldTree?.remove(existing);
    }
    const normalized: SpatialEntry = {
      ...entry,
      minX: Math.min(entry.minX, entry.maxX),
      minY: Math.min(entry.minY, entry.maxY),
      maxX: Math.max(entry.minX, entry.maxX),
      maxY: Math.max(entry.minY, entry.maxY),
    };
    this.entriesById.set(normalized.id, normalized);
    this.getOrCreateTree(normalized.pageId).insert(normalized);
  }

  upsertMany(entries: readonly SpatialEntry[]): void {
    const byPage = new Map<string, SpatialEntry[]>();
    for (const entry of entries) {
      const existing = this.entriesById.get(entry.id);
      if (existing) {
        this.trees.get(existing.pageId)?.remove(existing);
      }
      const normalized: SpatialEntry = {
        ...entry,
        minX: Math.min(entry.minX, entry.maxX),
        minY: Math.min(entry.minY, entry.maxY),
        maxX: Math.max(entry.minX, entry.maxX),
        maxY: Math.max(entry.minY, entry.maxY),
      };
      this.entriesById.set(normalized.id, normalized);
      let list = byPage.get(normalized.pageId);
      if (!list) {
        list = [];
        byPage.set(normalized.pageId, list);
      }
      list.push(normalized);
    }
    for (const [pageId, items] of byPage) {
      this.getOrCreateTree(pageId).load(items);
    }
  }

  remove(id: string): boolean {
    const existing = this.entriesById.get(id);
    if (!existing) return false;
    this.trees.get(existing.pageId)?.remove(existing);
    this.entriesById.delete(id);
    return true;
  }

  has(id: string): boolean {
    return this.entriesById.has(id);
  }

  get(id: string): SpatialEntry | undefined {
    return this.entriesById.get(id);
  }

  searchRect(pageId: string, rect: BBox): SpatialEntry[] {
    const tree = this.trees.get(pageId);
    if (!tree) return [];
    return tree.search({
      minX: Math.min(rect.minX, rect.maxX),
      minY: Math.min(rect.minY, rect.maxY),
      maxX: Math.max(rect.minX, rect.maxX),
      maxY: Math.max(rect.minY, rect.maxY),
    });
  }

  searchSegment(
    pageId: string,
    a: Vec2,
    b: Vec2,
    optionsOrPad: number | SpatialSegmentQueryOptions = 0,
  ): SpatialEntry[] {
    const options: SpatialSegmentQueryOptions =
      typeof optionsOrPad === 'number' ? { paddingPt: optionsOrPad } : optionsOrPad;
    const pad = Math.max(0, options.paddingPt ?? 0);
    const hits = this.searchRect(pageId, {
      minX: Math.min(a[0], b[0]) - pad,
      minY: Math.min(a[1], b[1]) - pad,
      maxX: Math.max(a[0], b[0]) + pad,
      maxY: Math.max(a[1], b[1]) + pad,
    });
    if (!options.unlockedOnly && !options.kind) return hits;
    return hits.filter((h) => {
      if (options.unlockedOnly && h.locked) return false;
      if (options.kind && h.kind !== options.kind) return false;
      return true;
    });
  }

  clear(pageId?: string): void {
    if (pageId === undefined) {
      this.trees.clear();
      this.entriesById.clear();
      return;
    }
    const tree = this.trees.get(pageId);
    if (!tree) return;
    for (const item of tree.all()) {
      this.entriesById.delete(item.id);
    }
    tree.clear();
    this.trees.delete(pageId);
  }

  size(pageId?: string): number {
    if (pageId === undefined) return this.entriesById.size;
    return this.trees.get(pageId)?.all().length ?? 0;
  }
}
