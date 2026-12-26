import { z } from 'zod';
import { CoverSpecSchema } from './cover.js';
import { DefaultPageSpecSchema } from './pages.js';
import {
  AllowedUploadMimeSchema,
  FractionalIndexSchema,
  Sha256Schema,
  UPLOAD_LIMITS,
  UuidSchema,
} from './primitives.js';
import { ReviewCardTypeSchema } from './review.js';

export const FolderSchema = z.object({
  id: UuidSchema,
  userId: UuidSchema,
  parentId: UuidSchema.nullable(),
  name: z.string().min(1).max(100),
  colorToken: z.string().min(1).max(32),
  sortIndex: FractionalIndexSchema,
  deletedAt: z.iso.datetime({ offset: true }).nullable(),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type Folder = z.infer<typeof FolderSchema>;

export const NotebookSummarySchema = z.object({
  id: UuidSchema,
  userId: UuidSchema,
  folderId: UuidSchema.nullable(),
  title: z.string().min(1).max(200),
  coverSpec: CoverSpecSchema,
  defaultPageSpec: DefaultPageSpecSchema,
  lastOpenedPageId: UuidSchema.nullable(),
  pageCount: z.number().int().nonnegative(),
  driveBackupFileId: z.string().min(1).max(255).nullable(),
  isBookmarked: z.boolean(),
  dueReviewCount: z.number().int().nonnegative().default(0),
  deletedAt: z.iso.datetime({ offset: true }).nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type NotebookSummary = z.infer<typeof NotebookSummarySchema>;

export const AssetMetadataSchema = z.object({
  userId: UuidSchema,
  sha256: Sha256Schema,
  mimeType: AllowedUploadMimeSchema,
  byteSize: z.number().int().positive(),
  widthPx: z.number().int().positive().nullable(),
  heightPx: z.number().int().positive().nullable(),
  pageCount: z.number().int().positive().nullable(),
  frameCount: z.number().int().positive().nullable(),
  verifiedAt: z.iso.datetime({ offset: true }).nullable(),
  createdAt: z.iso.datetime({ offset: true }),
});
export type AssetMetadata = z.infer<typeof AssetMetadataSchema>;

export const PresignUploadRequestSchema = z
  .object({
    sha256: Sha256Schema,
    mimeType: AllowedUploadMimeSchema,
    byteSize: z.number().int().positive(),
    widthPx: z.number().int().positive().optional(),
    heightPx: z.number().int().positive().optional(),
    pageCount: z.number().int().positive().optional(),
    frameCount: z.number().int().positive().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.mimeType === 'application/pdf') {
      if (val.byteSize > UPLOAD_LIMITS.pdfMaxBytes) {
        ctx.addIssue({
          code: 'custom',
          path: ['byteSize'],
          message: `PDF exceeds ${UPLOAD_LIMITS.pdfMaxBytes} byte limit`,
        });
      }
      if (val.pageCount !== undefined && val.pageCount > UPLOAD_LIMITS.pdfMaxPages) {
        ctx.addIssue({
          code: 'custom',
          path: ['pageCount'],
          message: `PDF exceeds ${UPLOAD_LIMITS.pdfMaxPages} page limit`,
        });
      }
    } else if (val.mimeType === 'image/gif') {
      if (val.byteSize > UPLOAD_LIMITS.gifMaxBytes) {
        ctx.addIssue({
          code: 'custom',
          path: ['byteSize'],
          message: `GIF exceeds ${UPLOAD_LIMITS.gifMaxBytes} byte limit`,
        });
      }
      if (val.widthPx !== undefined && val.widthPx > UPLOAD_LIMITS.gifMaxDimensionPx) {
        ctx.addIssue({
          code: 'custom',
          path: ['widthPx'],
          message: `GIF width exceeds ${UPLOAD_LIMITS.gifMaxDimensionPx}px limit`,
        });
      }
      if (val.heightPx !== undefined && val.heightPx > UPLOAD_LIMITS.gifMaxDimensionPx) {
        ctx.addIssue({
          code: 'custom',
          path: ['heightPx'],
          message: `GIF height exceeds ${UPLOAD_LIMITS.gifMaxDimensionPx}px limit`,
        });
      }
      if (val.frameCount !== undefined && val.frameCount > UPLOAD_LIMITS.gifMaxFrames) {
        ctx.addIssue({
          code: 'custom',
          path: ['frameCount'],
          message: `GIF exceeds ${UPLOAD_LIMITS.gifMaxFrames} frame limit`,
        });
      }
    } else {
      if (val.byteSize > UPLOAD_LIMITS.rasterMaxBytes) {
        ctx.addIssue({
          code: 'custom',
          path: ['byteSize'],
          message: `Image exceeds ${UPLOAD_LIMITS.rasterMaxBytes} byte limit`,
        });
      }
      if (val.widthPx !== undefined && val.widthPx > UPLOAD_LIMITS.rasterMaxDimensionPx) {
        ctx.addIssue({
          code: 'custom',
          path: ['widthPx'],
          message: `Image width exceeds ${UPLOAD_LIMITS.rasterMaxDimensionPx}px limit`,
        });
      }
      if (val.heightPx !== undefined && val.heightPx > UPLOAD_LIMITS.rasterMaxDimensionPx) {
        ctx.addIssue({
          code: 'custom',
          path: ['heightPx'],
          message: `Image height exceeds ${UPLOAD_LIMITS.rasterMaxDimensionPx}px limit`,
        });
      }
    }
  });
export type PresignUploadRequest = z.infer<typeof PresignUploadRequestSchema>;

export const PresignUploadResponseSchema = z.object({
  objectKey: z.string().regex(/^tenants\/[0-9a-f-]{36}\/blobs\/[0-9a-f]{64}$/),
  uploadUrl: z.url(),
  expiresAt: z.iso.datetime({ offset: true }),
  requiredHeaders: z.record(z.string(), z.string()),
});
export type PresignUploadResponse = z.infer<typeof PresignUploadResponseSchema>;

export const PresignDownloadResponseSchema = z.object({
  downloadUrl: z.url(),
  expiresAt: z.iso.datetime({ offset: true }),
  contentType: AllowedUploadMimeSchema,
});
export type PresignDownloadResponse = z.infer<typeof PresignDownloadResponseSchema>;

// Google Drive & Docs Contracts (incremental drive.file + Picker)
export const DriveImportRequestSchema = z.object({
  driveFileId: z.string().min(1).max(255),
  notebookId: UuidSchema,
  insertAfterPageId: UuidSchema.nullable().default(null),
});
export type DriveImportRequest = z.infer<typeof DriveImportRequestSchema>;

export const DriveBackupRequestSchema = z.object({
  notebookId: UuidSchema,
  subjectPath: z.string().min(1).max(200),
  title: z.string().min(1).max(200),
  flattenedPdfSha256: Sha256Schema,
});
export type DriveBackupRequest = z.infer<typeof DriveBackupRequestSchema>;

export const DocsExportRequestSchema = z.object({
  notebookId: UuidSchema,
  pageIds: z.array(UuidSchema).min(1).max(300),
  title: z.string().min(1).max(200),
  includeDiagramCrops: z.boolean().default(true),
});
export type DocsExportRequest = z.infer<typeof DocsExportRequestSchema>;

export const DocsImportRequestSchema = z.object({
  googleDocId: z.string().min(1).max(255),
  notebookId: UuidSchema,
  templateId: z.enum(['ruled', 'cornell', 'blank', 'dot', 'grid']).default('cornell'),
});
export type DocsImportRequest = z.infer<typeof DocsImportRequestSchema>;

// Server-Only Gemini Side Drawer Contracts (@google/genai proxy)
const base64ByteLength = (b64: string): number => {
  const cleaned = b64.replace(/^data:[^;]+;base64,/, '');
  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((cleaned.length * 3) / 4) - padding);
};

const LassoPngBase64Schema = z
  .string()
  .min(1)
  .refine(
    (b64) => base64ByteLength(b64) <= UPLOAD_LIMITS.geminiLassoPngMaxBytes,
    `lassoPngBase64 exceeds ${UPLOAD_LIMITS.geminiLassoPngMaxBytes} byte limit`,
  );

const PagesContextSchema = z
  .string()
  .refine(
    (s) => new TextEncoder().encode(s).byteLength <= UPLOAD_LIMITS.geminiContextMaxBytes,
    `pagesContext exceeds ${UPLOAD_LIMITS.geminiContextMaxBytes} byte limit`,
  );

export const AiTranscribeRequestSchema = z.object({
  notebookId: UuidSchema,
  pageId: UuidSchema,
  lassoPngBase64: LassoPngBase64Schema,
  slideVocabularyContext: PagesContextSchema.default(''),
});
export type AiTranscribeRequest = z.infer<typeof AiTranscribeRequestSchema>;

export const AiTranscribeResponseSchema = z.object({
  markdown: z.string(),
  containsMath: z.boolean(),
});
export type AiTranscribeResponse = z.infer<typeof AiTranscribeResponseSchema>;

export const AiExplainRequestSchema = z.object({
  notebookId: UuidSchema,
  pageId: UuidSchema,
  lassoPngBase64: LassoPngBase64Schema,
  pageContextPngBase64: LassoPngBase64Schema.optional(),
  pagesContext: PagesContextSchema.default(''),
  deepDerivation: z.boolean().default(false),
  userPrompt: z.string().max(2000).optional(),
});
export type AiExplainRequest = z.infer<typeof AiExplainRequestSchema>;

export const AiCitationSchema = z.object({
  pageId: UuidSchema,
  pageNumber: z.number().int().positive(),
  excerpt: z.string().max(400),
});
export type AiCitation = z.infer<typeof AiCitationSchema>;

export const AiStreamEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('delta'), text: z.string() }),
  z.object({ type: z.literal('citation'), citation: AiCitationSchema }),
  z.object({ type: z.literal('done'), inputTokens: z.number().int().nonnegative(), outputTokens: z.number().int().nonnegative() }),
  z.object({ type: z.literal('error'), code: z.string(), message: z.string() }),
]);
export type AiStreamEvent = z.infer<typeof AiStreamEventSchema>;

export const AiStudyPrepRequestSchema = z.object({
  notebookId: UuidSchema,
  pageIds: z.array(UuidSchema).min(1).max(100),
  pagesContext: PagesContextSchema,
  maxCards: z.number().int().min(1).max(30).default(10),
});
export type AiStudyPrepRequest = z.infer<typeof AiStudyPrepRequestSchema>;

export const AiCandidateCardSchema = z.object({
  sourcePageId: UuidSchema.nullable(),
  cardType: ReviewCardTypeSchema,
  frontMarkdown: z.string().min(1),
  backMarkdown: z.string().min(1),
  tags: z.array(z.string().max(40)).max(10).default([]),
});
export type AiCandidateCard = z.infer<typeof AiCandidateCardSchema>;

export const AiStudyPrepResponseSchema = z.object({
  summaryMarkdown: z.string(),
  candidateCards: z.array(AiCandidateCardSchema),
});
export type AiStudyPrepResponse = z.infer<typeof AiStudyPrepResponseSchema>;

export const AiAskNotebookRequestSchema = z.object({
  notebookId: UuidSchema,
  activePageId: UuidSchema.nullable(),
  question: z.string().min(1).max(2000),
  activePageSnapshotPngBase64: LassoPngBase64Schema.optional(),
});
export type AiAskNotebookRequest = z.infer<typeof AiAskNotebookRequestSchema>;
