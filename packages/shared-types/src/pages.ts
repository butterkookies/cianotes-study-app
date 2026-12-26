import { z } from 'zod';
import { PaperSizePresetSchema } from './cover.js';
import { FractionalIndexSchema, Sha256Schema, UuidSchema } from './primitives.js';

export const PaperTemplateSchema = z.enum([
  'blank',
  'dot',
  'grid',
  'ruled',
  'cornell',
  'planner',
]);
export type PaperTemplate = z.infer<typeof PaperTemplateSchema>;

export const InfiniteTemplateSchema = z.enum(['blank', 'dot', 'grid']);
export type InfiniteTemplate = z.infer<typeof InfiniteTemplateSchema>;

export const PaperStockSchema = z.enum([
  'muji-ivory',
  'warm-stone',
  'night-slate',
  'night-espresso',
]);
export type PaperStock = z.infer<typeof PaperStockSchema>;

export const GrainIntensitySchema = z.enum(['none', 'subtle', 'tooth']);
export type GrainIntensity = z.infer<typeof GrainIntensitySchema>;

export const PageRotationSchema = z.union([
  z.literal(0),
  z.literal(90),
  z.literal(180),
  z.literal(270),
]);
export type PageRotation = z.infer<typeof PageRotationSchema>;

export const PageViewModeSchema = z.enum([
  'continuous-vertical',
  'single-page',
  'two-page-spread',
  'infinite',
]);
export type PageViewMode = z.infer<typeof PageViewModeSchema>;

export const SlideNightModeSchema = z.enum([
  'smart-night',
  'dimmed-daylight',
  'daylight-preview',
]);
export type SlideNightMode = z.infer<typeof SlideNightModeSchema>;

export const DefaultPageSpecSchema = z.object({
  sizePreset: PaperSizePresetSchema,
  widthPt: z.number().finite().positive(),
  heightPt: z.number().finite().positive(),
  templateId: PaperTemplateSchema,
  paperStock: PaperStockSchema,
  grainIntensity: GrainIntensitySchema,
});
export type DefaultPageSpec = z.infer<typeof DefaultPageSpecSchema>;

export const PdfPageDescriptorSchema = z.object({
  pageId: UuidSchema,
  kind: z.literal('pdf'),
  index: FractionalIndexSchema,
  sourceAssetId: Sha256Schema,
  sourcePageIndex: z.number().int().nonnegative(),
  pdfRotationDelta: PageRotationSchema,
  widthPt: z.number().finite().positive(),
  heightPt: z.number().finite().positive(),
  bookmarked: z.boolean(),
  hasAnnotations: z.boolean(),
  thumbRev: z.number().int().nonnegative(),
});

export const PaperPageDescriptorSchema = z.object({
  pageId: UuidSchema,
  kind: z.literal('paper'),
  index: FractionalIndexSchema,
  templateId: PaperTemplateSchema,
  paperStock: PaperStockSchema,
  grainIntensity: GrainIntensitySchema,
  widthPt: z.number().finite().positive(),
  heightPt: z.number().finite().positive(),
  bookmarked: z.boolean(),
  hasAnnotations: z.boolean(),
  thumbRev: z.number().int().nonnegative(),
});

/** Future-ready R-PAGE-02 / SEAM-01 unbounded canvas descriptor (bounds: null). */
export const InfinitePageDescriptorSchema = z.object({
  pageId: UuidSchema,
  kind: z.literal('infinite'),
  index: FractionalIndexSchema,
  bounds: z.null(),
  templateId: InfiniteTemplateSchema,
  paperStock: PaperStockSchema,
  grainIntensity: GrainIntensitySchema,
  bookmarked: z.boolean(),
  hasAnnotations: z.boolean(),
  thumbRev: z.number().int().nonnegative(),
});

export const PageDescriptorSchema = z.discriminatedUnion('kind', [
  PdfPageDescriptorSchema,
  PaperPageDescriptorSchema,
  InfinitePageDescriptorSchema,
]);
export type PageDescriptor = z.infer<typeof PageDescriptorSchema>;

export const SurfacePlacementSchema = z.object({
  pageId: UuidSchema,
  worldOriginXPt: z.number().finite(),
  worldOriginYPt: z.number().finite(),
  boundsPt: z
    .object({
      w: z.number().finite().positive(),
      h: z.number().finite().positive(),
    })
    .nullable(),
});
export type SurfacePlacement = z.infer<typeof SurfacePlacementSchema>;

export const PdfAssetRecordSchema = z.object({
  assetId: Sha256Schema,
  userId: UuidSchema,
  mimeType: z.literal('application/pdf'),
  byteSize: z.number().int().positive(),
  pageCount: z.number().int().positive(),
  originalFilename: z.string().min(1).max(255),
  createdAt: z.iso.datetime({ offset: true }),
});
export type PdfAssetRecord = z.infer<typeof PdfAssetRecordSchema>;

export const NotebookMetaDocSchema = z.object({
  notebookId: UuidSchema,
  userId: UuidSchema,
  title: z.string().min(1).max(200),
  viewMode: PageViewModeSchema.default('continuous-vertical'),
  slideNightMode: SlideNightModeSchema.default('smart-night'),
  pageOrder: z.array(UuidSchema),
  pagesById: z.record(z.string(), PageDescriptorSchema),
  pdfAssetsById: z.record(z.string(), PdfAssetRecordSchema),
  lastOpenedPageId: UuidSchema.nullable(),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type NotebookMetaDoc = z.infer<typeof NotebookMetaDocSchema>;

const UUID_PART = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export const YJS_DOC_KEY_RE = new RegExp(`^u:(${UUID_PART}):nb:(${UUID_PART}):(meta|p:(${UUID_PART}))$`);

export const YjsDocKeySchema = z
  .string()
  .regex(YJS_DOC_KEY_RE, 'Doc key must match u:{userId}:nb:{notebookId}:(meta|p:{pageId})');
export type YjsDocKey = z.infer<typeof YjsDocKeySchema>;

export function buildYjsMetaDocKey(userId: string, notebookId: string): YjsDocKey {
  const u = UuidSchema.parse(userId);
  const nb = UuidSchema.parse(notebookId);
  return YjsDocKeySchema.parse(`u:${u}:nb:${nb}:meta`);
}

export function buildYjsPageDocKey(userId: string, notebookId: string, pageId: string): YjsDocKey {
  const u = UuidSchema.parse(userId);
  const nb = UuidSchema.parse(notebookId);
  const p = UuidSchema.parse(pageId);
  return YjsDocKeySchema.parse(`u:${u}:nb:${nb}:p:${p}`);
}

export type ParsedYjsDocKey =
  | { kind: 'meta'; userId: string; notebookId: string }
  | { kind: 'page'; userId: string; notebookId: string; pageId: string };

export function parseYjsDocKey(docKey: string): ParsedYjsDocKey {
  const match = YJS_DOC_KEY_RE.exec(docKey);
  if (!match || !match[1] || !match[2] || !match[3]) {
    throw new Error(`Invalid Yjs doc key: ${docKey}`);
  }
  if (match[3] === 'meta') {
    return { kind: 'meta', userId: match[1], notebookId: match[2] };
  }
  if (!match[4]) {
    throw new Error(`Invalid Yjs page doc key: ${docKey}`);
  }
  return { kind: 'page', userId: match[1], notebookId: match[2], pageId: match[4] };
}
