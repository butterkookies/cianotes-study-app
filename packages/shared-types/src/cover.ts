import { z } from 'zod';
import { HexColorSchema, Sha256Schema } from './primitives.js';

export const PaperSizePresetSchema = z.enum([
  'A4',
  'B5',
  'A5',
  'SLIDE_16_9',
  'SLIDE_4_3',
]);
export type PaperSizePreset = z.infer<typeof PaperSizePresetSchema>;

export interface PaperDimensionSpec {
  readonly w: number;
  readonly h: number;
  readonly ruledSpacingPt: number;
}

/** Canonical 72-DPI PDF point dimensions (1 Surface Unit = 1/72 inch). */
export const PAPER_DIMENSIONS_PT: Record<PaperSizePreset, PaperDimensionSpec> = {
  A4: { w: 595.28, h: 841.89, ruledSpacingPt: 24 },
  B5: { w: 515.91, h: 728.5, ruledSpacingPt: 21 },
  A5: { w: 419.53, h: 595.28, ruledSpacingPt: 20 },
  SLIDE_16_9: { w: 960, h: 540, ruledSpacingPt: 24 },
  SLIDE_4_3: { w: 720, h: 540, ruledSpacingPt: 24 },
};

export const CoverBindingSchema = z.enum([
  'muji-cloth-tape',
  'double-ring-spiral',
  'hardcover-linen',
  'translucent-frosted-pp',
]);
export type CoverBinding = z.infer<typeof CoverBindingSchema>;

export const CoverStockSchema = z.enum(['kraft', 'ivory', 'linen', 'slate']);
export type CoverStock = z.infer<typeof CoverStockSchema>;

export const CoverLabelSpecSchema = z.object({
  courseCode: z.string().max(32).optional(),
  title: z.string().min(1).max(120),
  term: z.string().max(40).optional(),
  position: z.enum(['top-center', 'middle-band', 'lower-left', 'none']).default('middle-band'),
  style: z.enum(['paper-label', 'stamped-foil', 'minimal-ink']).default('paper-label'),
});
export type CoverLabelSpec = z.infer<typeof CoverLabelSpecSchema>;

export const CoverSpecSchema = z.object({
  sizePreset: PaperSizePresetSchema,
  binding: CoverBindingSchema,
  stock: CoverStockSchema,
  colorToken: HexColorSchema,
  spineColorToken: HexColorSchema.optional(),
  label: CoverLabelSpecSchema,
  customArtAssetSha256: Sha256Schema.nullable().default(null),
  renderedCoverSha256: Sha256Schema.nullable().default(null),
});
export type CoverSpec = z.infer<typeof CoverSpecSchema>;
