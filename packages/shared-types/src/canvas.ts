import { z } from 'zod';
import {
  CanonicalInkTokenSchema,
  FractionalIndexSchema,
  Sha256Schema,
  UPLOAD_LIMITS,
  UuidSchema,
} from './primitives.js';

export const CanvasLayerSchema = z.enum([
  'underlay-media',
  'highlighter',
  'ink-and-shapes',
  'dom-overlay',
]);
export type CanvasLayer = z.infer<typeof CanvasLayerSchema>;

export const BrushKindSchema = z.enum([
  'muji-gel',
  'fountain',
  'graphite-pencil',
  'chisel-highlighter',
]);
export type BrushKind = z.infer<typeof BrushKindSchema>;

export const PinnedPenPresetSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(40),
  brush: BrushKindSchema,
  colorToken: CanonicalInkTokenSchema,
  sizePt: z.number().finite().positive().max(48),
  nibAngleRad: z.number().finite().optional(),
});
export type PinnedPenPreset = z.infer<typeof PinnedPenPresetSchema>;

export const BaseCanvasElementSchema = z.object({
  id: z.string().min(1).max(64),
  pageId: UuidSchema,
  index: FractionalIndexSchema,
  layer: CanvasLayerSchema,
  xPt: z.number().finite(),
  yPt: z.number().finite(),
  widthPt: z.number().finite().nonnegative(),
  heightPt: z.number().finite().nonnegative(),
  angleRad: z.number().finite().default(0),
  version: z.number().int().nonnegative(),
  versionNonce: z.number().int().nonnegative(),
  isDeleted: z.boolean().default(false),
  locked: z.boolean().default(false),
  parentId: z.string().min(1).max(64).nullable().default(null),
});
export type BaseCanvasElement = z.infer<typeof BaseCanvasElementSchema>;

export const InkStrokeElementSchema = BaseCanvasElementSchema.extend({
  type: z.literal('stroke'),
  brush: BrushKindSchema,
  colorToken: CanonicalInkTokenSchema,
  sizePt: z.number().finite().positive().max(48),
  nibAngleRad: z.number().finite().optional(),
  /** Base64-encoded lib0 7B/sample packed Uint8Array trajectory (or compact runtime reference). */
  samplesPackedB64: z.string().min(1),
  sampleCount: z.number().int().positive(),
  capStart: z.boolean().default(true),
  capEnd: z.boolean().default(true),
});
export type InkStrokeElement = z.infer<typeof InkStrokeElementSchema>;

export const ShapeKindSchema = z.enum([
  'line',
  'arrow',
  'polyline',
  'arc',
  'circle',
  'ellipse',
  'triangle',
  'rectangle',
  'diamond',
  'pentagon',
  'hexagon',
]);
export type ShapeKind = z.infer<typeof ShapeKindSchema>;

export const GeometricShapeElementSchema = BaseCanvasElementSchema.extend({
  type: z.literal('shape'),
  shape: ShapeKindSchema,
  strokeToken: CanonicalInkTokenSchema,
  fillToken: CanonicalInkTokenSchema.nullable().default(null),
  strokeWidthPt: z.number().finite().positive().max(24),
  pointsPt: z.array(z.tuple([z.number().finite(), z.number().finite()])).optional(),
});
export type GeometricShapeElement = z.infer<typeof GeometricShapeElementSchema>;

const MarkdownBodySchema = z
  .string()
  .refine(
    (s) => new TextEncoder().encode(s).byteLength <= UPLOAD_LIMITS.markdownMaxBytes,
    `Markdown exceeds ${UPLOAD_LIMITS.markdownMaxBytes} byte limit`,
  );

export const MarkdownTextBoxElementSchema = BaseCanvasElementSchema.extend({
  type: z.literal('markdown'),
  markdown: MarkdownBodySchema,
  fontFamily: z.enum(['sans', 'serif', 'mono']).default('sans'),
  fontSizePt: z.number().finite().min(8).max(72).default(12),
  colorToken: CanonicalInkTokenSchema.default('ink-sumi'),
  snapToTemplateLines: z.boolean().default(true),
});
export type MarkdownTextBoxElement = z.infer<typeof MarkdownTextBoxElementSchema>;

export const TableCellSchema = z.object({
  row: z.number().int().nonnegative(),
  col: z.number().int().nonnegative(),
  markdown: MarkdownBodySchema,
  align: z.enum(['left', 'center', 'right']).default('left'),
});
export type TableCell = z.infer<typeof TableCellSchema>;

export const TableElementSchema = BaseCanvasElementSchema.extend({
  type: z.literal('table'),
  rowsPt: z.array(z.number().finite().positive()).min(1).max(64),
  colsPt: z.array(z.number().finite().positive()).min(1).max(24),
  cells: z.record(z.string(), TableCellSchema),
});
export type TableElement = z.infer<typeof TableElementSchema>;

export const StickyNoteStockSchema = z.enum(['kraft', 'sage', 'blush', 'stone']);
export type StickyNoteStock = z.infer<typeof StickyNoteStockSchema>;

export const StickyNoteElementSchema = BaseCanvasElementSchema.extend({
  type: z.literal('sticky'),
  collapsed: z.boolean().default(false),
  stock: StickyNoteStockSchema.default('kraft'),
  title: z.string().max(120).default(''),
  markdown: MarkdownBodySchema.default(''),
});
export type StickyNoteElement = z.infer<typeof StickyNoteElementSchema>;

export const ImageElementSchema = BaseCanvasElementSchema.extend({
  type: z.literal('image'),
  assetSha256: Sha256Schema,
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
  naturalWidthPx: z.number().int().positive().max(UPLOAD_LIMITS.rasterMaxDimensionPx),
  naturalHeightPx: z.number().int().positive().max(UPLOAD_LIMITS.rasterMaxDimensionPx),
  alt: z.string().max(240).optional(),
});
export type ImageElement = z.infer<typeof ImageElementSchema>;

export const GifElementSchema = BaseCanvasElementSchema.extend({
  type: z.literal('gif'),
  assetSha256: Sha256Schema,
  naturalWidthPx: z.number().int().positive().max(UPLOAD_LIMITS.gifMaxDimensionPx),
  naturalHeightPx: z.number().int().positive().max(UPLOAD_LIMITS.gifMaxDimensionPx),
  frameCount: z.number().int().positive().max(UPLOAD_LIMITS.gifMaxFrames),
  paused: z.boolean().default(false),
  pausedFrame: z.number().int().nonnegative().default(0),
});
export type GifElement = z.infer<typeof GifElementSchema>;

/** Vector sticker doodle stored strictly as validated CiaNotes strokes (never raw SVG). */
export const StrokeGroupStickerSchema = z.object({
  widthPt: z.number().finite().positive(),
  heightPt: z.number().finite().positive(),
  strokes: z
    .array(
      z.object({
        brush: BrushKindSchema,
        colorToken: CanonicalInkTokenSchema,
        sizePt: z.number().finite().positive().max(48),
        samplesPackedB64: z.string().min(1),
        sampleCount: z.number().int().positive(),
      }),
    )
    .min(1)
    .max(500),
});
export type StrokeGroupSticker = z.infer<typeof StrokeGroupStickerSchema>;

export const StrokeGroupStickerElementSchema = BaseCanvasElementSchema.extend({
  type: z.literal('stroke_group_sticker'),
  stickerId: UuidSchema,
  sticker: StrokeGroupStickerSchema,
});
export type StrokeGroupStickerElement = z.infer<typeof StrokeGroupStickerElementSchema>;

export const CanvasElementSchema = z.discriminatedUnion('type', [
  InkStrokeElementSchema,
  GeometricShapeElementSchema,
  MarkdownTextBoxElementSchema,
  TableElementSchema,
  StickyNoteElementSchema,
  ImageElementSchema,
  GifElementSchema,
  StrokeGroupStickerElementSchema,
]);
export type CanvasElement = z.infer<typeof CanvasElementSchema>;

export const StickerCategorySchema = z.enum(['diagrams', 'stamps', 'labels', 'gifs']);
export type StickerCategory = z.infer<typeof StickerCategorySchema>;

export const UserStickerSchema = z.discriminatedUnion('kind', [
  z.object({
    id: UuidSchema,
    userId: UuidSchema,
    category: StickerCategorySchema,
    title: z.string().min(1).max(120),
    kind: z.literal('raster'),
    assetSha256: Sha256Schema,
    widthPt: z.number().finite().positive(),
    heightPt: z.number().finite().positive(),
    deletedAt: z.iso.datetime({ offset: true }).nullable(),
    updatedAt: z.iso.datetime({ offset: true }),
  }),
  z.object({
    id: UuidSchema,
    userId: UuidSchema,
    category: z.literal('gifs'),
    title: z.string().min(1).max(120),
    kind: z.literal('gif'),
    assetSha256: Sha256Schema,
    widthPt: z.number().finite().positive(),
    heightPt: z.number().finite().positive(),
    deletedAt: z.iso.datetime({ offset: true }).nullable(),
    updatedAt: z.iso.datetime({ offset: true }),
  }),
  z.object({
    id: UuidSchema,
    userId: UuidSchema,
    category: StickerCategorySchema,
    title: z.string().min(1).max(120),
    kind: z.literal('stroke_group'),
    strokeGroup: StrokeGroupStickerSchema,
    widthPt: z.number().finite().positive(),
    heightPt: z.number().finite().positive(),
    deletedAt: z.iso.datetime({ offset: true }).nullable(),
    updatedAt: z.iso.datetime({ offset: true }),
  }),
]);
export type UserSticker = z.infer<typeof UserStickerSchema>;

export const PageCanvasDocSchema = z.object({
  pageId: UuidSchema,
  notebookId: UuidSchema,
  userId: UuidSchema,
  elementsById: z.record(z.string(), CanvasElementSchema),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type PageCanvasDoc = z.infer<typeof PageCanvasDocSchema>;
