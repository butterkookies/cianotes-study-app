import { z } from 'zod';

export const UuidSchema = z.uuid();
export type Uuid = z.infer<typeof UuidSchema>;

export const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/, 'Must be lowercase 64-char SHA-256 hex');
export type Sha256 = z.infer<typeof Sha256Schema>;

export const IsoDateTimeSchema = z.iso.datetime({ offset: true });
export type IsoDateTime = z.infer<typeof IsoDateTimeSchema>;

export const FractionalIndexSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[0-9A-Za-z]+$/, 'Fractional index must be alphanumeric');
export type FractionalIndex = z.infer<typeof FractionalIndexSchema>;

export const HexColorSchema = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Must be 6-digit hex color');
export type HexColor = z.infer<typeof HexColorSchema>;

export const RectPtSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  w: z.number().finite().positive(),
  h: z.number().finite().positive(),
});
export type RectPt = z.infer<typeof RectPtSchema>;

export const CanonicalInkTokenSchema = z.enum([
  'ink-sumi',
  'ink-blueblack',
  'ink-crimson',
  'ink-pine',
  'ink-ochre',
  'ink-terracotta',
  'ink-plum',
  'ink-graphite',
  'hl-ochre',
  'hl-sage',
  'hl-blush',
  'hl-sky',
  'hl-stone',
]);
export type CanonicalInkToken = z.infer<typeof CanonicalInkTokenSchema>;

export interface InkPaletteEntry {
  readonly label: string;
  readonly isHighlighter: boolean;
  readonly lightHex: string;
  readonly nightHex: string;
  readonly lightBlendMode: 'source-over' | 'multiply';
  readonly nightBlendMode: 'source-over' | 'screen';
  readonly lightAlpha: number;
  readonly nightAlpha: number;
}

export const INK_PALETTE_LUT: Record<CanonicalInkToken, InkPaletteEntry> = {
  'ink-sumi': {
    label: 'Muji Sumi Charcoal',
    isHighlighter: false,
    lightHex: '#23211E',
    nightHex: '#EAE5DC',
    lightBlendMode: 'source-over',
    nightBlendMode: 'source-over',
    lightAlpha: 1,
    nightAlpha: 1,
  },
  'ink-blueblack': {
    label: 'Blue-Black Fountain',
    isHighlighter: false,
    lightHex: '#24364A',
    nightHex: '#8FAEC9',
    lightBlendMode: 'source-over',
    nightBlendMode: 'source-over',
    lightAlpha: 1,
    nightAlpha: 1,
  },
  'ink-crimson': {
    label: 'Muji Annotate Crimson',
    isHighlighter: false,
    lightHex: '#9E3B33',
    nightHex: '#D9776F',
    lightBlendMode: 'source-over',
    nightBlendMode: 'source-over',
    lightAlpha: 1,
    nightAlpha: 1,
  },
  'ink-pine': {
    label: 'Forest Pine',
    isHighlighter: false,
    lightHex: '#2F5241',
    nightHex: '#7EB095',
    lightBlendMode: 'source-over',
    nightBlendMode: 'source-over',
    lightAlpha: 1,
    nightAlpha: 1,
  },
  'ink-ochre': {
    label: 'Raw Ochre',
    isHighlighter: false,
    lightHex: '#8F6528',
    nightHex: '#D4A762',
    lightBlendMode: 'source-over',
    nightBlendMode: 'source-over',
    lightAlpha: 1,
    nightAlpha: 1,
  },
  'ink-terracotta': {
    label: 'Burnt Terracotta',
    isHighlighter: false,
    lightHex: '#9A5236',
    nightHex: '#D88C6F',
    lightBlendMode: 'source-over',
    nightBlendMode: 'source-over',
    lightAlpha: 1,
    nightAlpha: 1,
  },
  'ink-plum': {
    label: 'Muted Plum',
    isHighlighter: false,
    lightHex: '#5B3E5C',
    nightHex: '#B592B6',
    lightBlendMode: 'source-over',
    nightBlendMode: 'source-over',
    lightAlpha: 1,
    nightAlpha: 1,
  },
  'ink-graphite': {
    label: '2B Graphite Lead',
    isHighlighter: false,
    lightHex: '#34322E',
    nightHex: '#CFC9BE',
    lightBlendMode: 'source-over',
    nightBlendMode: 'source-over',
    lightAlpha: 1,
    nightAlpha: 1,
  },
  'hl-ochre': {
    label: 'Soft Ochre Highlighter',
    isHighlighter: true,
    lightHex: '#E9D282',
    nightHex: '#6B5B28',
    lightBlendMode: 'multiply',
    nightBlendMode: 'screen',
    lightAlpha: 0.38,
    nightAlpha: 0.28,
  },
  'hl-sage': {
    label: 'Matcha Sage Highlighter',
    isHighlighter: true,
    lightHex: '#BBD4B8',
    nightHex: '#2E4F37',
    lightBlendMode: 'multiply',
    nightBlendMode: 'screen',
    lightAlpha: 0.38,
    nightAlpha: 0.28,
  },
  'hl-blush': {
    label: 'Dusty Sakura Highlighter',
    isHighlighter: true,
    lightHex: '#E6C2BE',
    nightHex: '#5E3432',
    lightBlendMode: 'multiply',
    nightBlendMode: 'screen',
    lightAlpha: 0.38,
    nightAlpha: 0.28,
  },
  'hl-sky': {
    label: 'Pale Slate-Sky Highlighter',
    isHighlighter: true,
    lightHex: '#BDD2DE',
    nightHex: '#2D4859',
    lightBlendMode: 'multiply',
    nightBlendMode: 'screen',
    lightAlpha: 0.38,
    nightAlpha: 0.28,
  },
  'hl-stone': {
    label: 'Warm Fog Gray Highlighter',
    isHighlighter: true,
    lightHex: '#D6D2C9',
    nightHex: '#45423C',
    lightBlendMode: 'multiply',
    nightBlendMode: 'screen',
    lightAlpha: 0.38,
    nightAlpha: 0.28,
  },
};

/** Strictly excludes image/svg+xml and HTML/XML uploads. */
export const AllowedUploadMimeSchema = z.enum([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);
export type AllowedUploadMime = z.infer<typeof AllowedUploadMimeSchema>;

export const UPLOAD_LIMITS = {
  pdfMaxBytes: 150 * 1024 * 1024, // 150 MB
  pdfMaxPages: 1000,
  rasterMaxBytes: 15 * 1024 * 1024, // 15 MB
  rasterMaxDimensionPx: 8192,
  gifMaxBytes: 15 * 1024 * 1024, // 15 MB
  gifMaxDimensionPx: 2048,
  gifMaxFrames: 400,
  markdownMaxBytes: 64 * 1024, // 64 KB
  yjsUpdateMaxBytes: 2 * 1024 * 1024, // 2 MB
  yjsSnapshotMaxBytes: 16 * 1024 * 1024, // 16 MB
  geminiLassoPngMaxBytes: 4 * 1024 * 1024, // 4 MB
  geminiContextMaxBytes: 120 * 1024, // 120 KB
} as const;
