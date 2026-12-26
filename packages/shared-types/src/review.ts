import { z } from 'zod';
import { RectPtSchema, Sha256Schema, UPLOAD_LIMITS, UuidSchema } from './primitives.js';

export const ReviewCardTypeSchema = z.enum(['qa', 'cloze', 'formula', 'diagram']);
export type ReviewCardType = z.infer<typeof ReviewCardTypeSchema>;

export const ReviewCardOriginSchema = z.enum(['manual', 'gemini_lasso', 'gemini_study_prep']);
export type ReviewCardOrigin = z.infer<typeof ReviewCardOriginSchema>;

export const SrsStateSchema = z.enum(['new', 'learning', 'review', 'relearning']);
export type SrsState = z.infer<typeof SrsStateSchema>;

export const ReviewRatingSchema = z.enum(['again', 'hard', 'good', 'easy']);
export type ReviewRating = z.infer<typeof ReviewRatingSchema>;

const CardMarkdownSchema = z
  .string()
  .min(1)
  .refine(
    (s) => new TextEncoder().encode(s).byteLength <= UPLOAD_LIMITS.markdownMaxBytes,
    `Card markdown exceeds ${UPLOAD_LIMITS.markdownMaxBytes} byte limit`,
  );

export const ReviewCardSchema = z.object({
  id: UuidSchema,
  userId: UuidSchema,
  notebookId: UuidSchema,
  sourcePageId: UuidSchema.nullable(),
  sourceRectPt: RectPtSchema.nullable(),
  snippetAssetSha256: Sha256Schema.nullable(),
  cardType: ReviewCardTypeSchema,
  frontMarkdown: CardMarkdownSchema,
  backMarkdown: CardMarkdownSchema,
  tags: z.array(z.string().min(1).max(40)).max(20),
  origin: ReviewCardOriginSchema,
  srsState: SrsStateSchema,
  easeFactor: z.number().finite().min(1.3).max(5),
  intervalDays: z.number().finite().nonnegative(),
  repetitions: z.number().int().nonnegative(),
  lapses: z.number().int().nonnegative(),
  lastRating: ReviewRatingSchema.nullable(),
  lastReviewedAt: z.iso.datetime({ offset: true }).nullable(),
  nextReviewAt: z.iso.datetime({ offset: true }),
  deletedAt: z.iso.datetime({ offset: true }).nullable(),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type ReviewCard = z.infer<typeof ReviewCardSchema>;

export const ReviewCardDeltaSyncRequestSchema = z.object({
  since: z.iso.datetime({ offset: true }).nullable(),
  notebookId: UuidSchema.optional(),
  changes: z.array(ReviewCardSchema).max(500),
});
export type ReviewCardDeltaSyncRequest = z.infer<typeof ReviewCardDeltaSyncRequestSchema>;

export const ReviewCardDeltaSyncResponseSchema = z.object({
  serverCursor: z.iso.datetime({ offset: true }),
  cards: z.array(ReviewCardSchema),
});
export type ReviewCardDeltaSyncResponse = z.infer<typeof ReviewCardDeltaSyncResponseSchema>;
