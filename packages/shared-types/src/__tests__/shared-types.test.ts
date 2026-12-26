import { describe, expect, it } from 'vitest';
import {
  AiExplainRequestSchema,
  AiStudyPrepRequestSchema,
  buildYjsMetaDocKey,
  buildYjsPageDocKey,
  CanvasElementSchema,
  CoverSpecSchema,
  INK_PALETTE_LUT,
  NotebookMetaDocSchema,
  PageDescriptorSchema,
  PAPER_DIMENSIONS_PT,
  parseYjsDocKey,
  PresignUploadRequestSchema,
  ReviewCardSchema,
  UPLOAD_LIMITS,
  UserStickerSchema,
} from '../index.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const NB_ID = '22222222-2222-4222-8222-222222222222';
const PAGE_ID = '33333333-3333-4333-8333-333333333333';
const STICKER_ID = '44444444-4444-4444-8444-444444444444';
const CARD_ID = '55555555-5555-4555-8555-555555555555';
const SHA = 'a'.repeat(64);
const NOW = '2026-12-26T05:00:00Z';

describe('@cianotes/shared-types', () => {
  it('validates canonical ink palette LUT and paper dimensions', () => {
    expect(INK_PALETTE_LUT['ink-sumi'].lightHex).toBe('#23211E');
    expect(INK_PALETTE_LUT['ink-sumi'].nightHex).toBe('#EAE5DC');
    expect(INK_PALETTE_LUT['hl-ochre'].lightBlendMode).toBe('multiply');
    expect(INK_PALETTE_LUT['hl-ochre'].nightBlendMode).toBe('screen');
    expect(PAPER_DIMENSIONS_PT.A4).toEqual({ w: 595.28, h: 841.89, ruledSpacingPt: 24 });
    expect(PAPER_DIMENSIONS_PT.B5.ruledSpacingPt).toBe(21);
  });

  it('validates CoverSpec and NotebookMetaDoc including InfinitePage seam', () => {
    const cover = CoverSpecSchema.parse({
      sizePreset: 'B5',
      binding: 'muji-cloth-tape',
      stock: 'kraft',
      colorToken: '#DFD3BE',
      spineColorToken: '#2C2A27',
      label: { courseCode: 'BIO 204', title: 'Cell Biology', term: 'Fall 2026' },
    });
    expect(cover.customArtAssetSha256).toBeNull();
    expect(cover.label.style).toBe('paper-label');

    const infinitePage = PageDescriptorSchema.parse({
      pageId: PAGE_ID,
      kind: 'infinite',
      index: 'a0',
      bounds: null,
      templateId: 'dot',
      paperStock: 'muji-ivory',
      grainIntensity: 'subtle',
      bookmarked: false,
      hasAnnotations: false,
      thumbRev: 0,
    });
    expect(infinitePage.kind).toBe('infinite');

    const meta = NotebookMetaDocSchema.parse({
      notebookId: NB_ID,
      userId: USER_ID,
      title: 'Lecture 07',
      pageOrder: [PAGE_ID],
      pagesById: { [PAGE_ID]: infinitePage },
      pdfAssetsById: {},
      lastOpenedPageId: PAGE_ID,
      updatedAt: NOW,
    });
    expect(meta.viewMode).toBe('continuous-vertical');
    expect(meta.slideNightMode).toBe('smart-night');
  });

  it('builds and parses tenant-scoped Yjs room keys strictly', () => {
    const metaKey = buildYjsMetaDocKey(USER_ID, NB_ID);
    expect(metaKey).toBe(`u:${USER_ID}:nb:${NB_ID}:meta`);
    expect(parseYjsDocKey(metaKey)).toEqual({
      kind: 'meta',
      userId: USER_ID,
      notebookId: NB_ID,
    });

    const pageKey = buildYjsPageDocKey(USER_ID, NB_ID, PAGE_ID);
    expect(parseYjsDocKey(pageKey)).toEqual({
      kind: 'page',
      userId: USER_ID,
      notebookId: NB_ID,
      pageId: PAGE_ID,
    });

    expect(() => parseYjsDocKey(`u:not-a-uuid:nb:${NB_ID}:meta`)).toThrow();
    expect(() => parseYjsDocKey(`nb:${NB_ID}:meta`)).toThrow();
    expect(() => buildYjsMetaDocKey('bad', NB_ID)).toThrow();
  });

  it('validates canvas elements, sticky notes, vector stickers, and review cards', () => {
    const stroke = CanvasElementSchema.parse({
      id: 'el_1',
      type: 'stroke',
      pageId: PAGE_ID,
      index: 'a0',
      layer: 'ink-and-shapes',
      xPt: 10,
      yPt: 20,
      widthPt: 100,
      heightPt: 40,
      version: 1,
      versionNonce: 123,
      brush: 'muji-gel',
      colorToken: 'ink-sumi',
      sizePt: 1.42,
      samplesPackedB64: 'AQIDBA==',
      sampleCount: 4,
    });
    expect(stroke.type).toBe('stroke');

    const sticky = CanvasElementSchema.parse({
      id: 'el_2',
      type: 'sticky',
      pageId: PAGE_ID,
      index: 'a1',
      layer: 'dom-overlay',
      xPt: 20,
      yPt: 30,
      widthPt: 180,
      heightPt: 150,
      version: 1,
      versionNonce: 456,
      collapsed: true,
      stock: 'sage',
      title: 'ATP yield',
      markdown: '- Glycolysis: 2 ATP',
    });
    expect(sticky.type).toBe('sticky');

    const sticker = UserStickerSchema.parse({
      id: STICKER_ID,
      userId: USER_ID,
      category: 'diagrams',
      title: 'Benzene ring',
      kind: 'stroke_group',
      strokeGroup: {
        widthPt: 60,
        heightPt: 60,
        strokes: [
          {
            brush: 'muji-gel',
            colorToken: 'ink-sumi',
            sizePt: 1.08,
            samplesPackedB64: 'AQID',
            sampleCount: 3,
          },
        ],
      },
      widthPt: 60,
      heightPt: 60,
      deletedAt: null,
      updatedAt: NOW,
    });
    expect(sticker.kind).toBe('stroke_group');

    const card = ReviewCardSchema.parse({
      id: CARD_ID,
      userId: USER_ID,
      notebookId: NB_ID,
      sourcePageId: PAGE_ID,
      sourceRectPt: { x: 10, y: 10, w: 120, h: 60 },
      snippetAssetSha256: SHA,
      cardType: 'formula',
      frontMarkdown: 'State Euler identity.',
      backMarkdown: '$e^{i\\pi} + 1 = 0$',
      tags: ['math'],
      origin: 'gemini_lasso',
      srsState: 'new',
      easeFactor: 2.5,
      intervalDays: 0,
      repetitions: 0,
      lapses: 0,
      lastRating: null,
      lastReviewedAt: null,
      nextReviewAt: NOW,
      deletedAt: null,
      updatedAt: NOW,
    });
    expect(card.origin).toBe('gemini_lasso');
  });

  it('rejects raw SVG uploads and oversized PDF/GIF/Markdown/Gemini payloads', () => {
    // Raw SVG banned
    expect(
      PresignUploadRequestSchema.safeParse({
        sha256: SHA,
        mimeType: 'image/svg+xml',
        byteSize: 1024,
      }).success,
    ).toBe(false);

    // Valid PDF
    expect(
      PresignUploadRequestSchema.safeParse({
        sha256: SHA,
        mimeType: 'application/pdf',
        byteSize: 1024 * 1024,
        pageCount: 120,
      }).success,
    ).toBe(true);

    // Oversized PDF bytes & pages
    expect(
      PresignUploadRequestSchema.safeParse({
        sha256: SHA,
        mimeType: 'application/pdf',
        byteSize: UPLOAD_LIMITS.pdfMaxBytes + 1,
      }).success,
    ).toBe(false);
    expect(
      PresignUploadRequestSchema.safeParse({
        sha256: SHA,
        mimeType: 'application/pdf',
        byteSize: 1024,
        pageCount: UPLOAD_LIMITS.pdfMaxPages + 1,
      }).success,
    ).toBe(false);

    // Oversized GIF frames & dimensions
    expect(
      PresignUploadRequestSchema.safeParse({
        sha256: SHA,
        mimeType: 'image/gif',
        byteSize: 1024,
        widthPx: 2049,
        heightPx: 500,
      }).success,
    ).toBe(false);
    expect(
      PresignUploadRequestSchema.safeParse({
        sha256: SHA,
        mimeType: 'image/gif',
        byteSize: 1024,
        widthPx: 500,
        heightPx: 500,
        frameCount: 401,
      }).success,
    ).toBe(false);

    // Oversized Markdown box
    expect(
      CanvasElementSchema.safeParse({
        id: 'el_big',
        type: 'markdown',
        pageId: PAGE_ID,
        index: 'a0',
        layer: 'dom-overlay',
        xPt: 0,
        yPt: 0,
        widthPt: 200,
        heightPt: 100,
        version: 1,
        versionNonce: 1,
        markdown: 'x'.repeat(UPLOAD_LIMITS.markdownMaxBytes + 1),
      }).success,
    ).toBe(false);

    // Oversized Gemini lasso PNG (> 4 MB decoded)
    const oversizedB64 = 'A'.repeat(Math.ceil(((UPLOAD_LIMITS.geminiLassoPngMaxBytes + 64) * 4) / 3));
    expect(
      AiExplainRequestSchema.safeParse({
        notebookId: NB_ID,
        pageId: PAGE_ID,
        lassoPngBase64: oversizedB64,
      }).success,
    ).toBe(false);

    // Oversized Gemini context (> 120 KB)
    expect(
      AiStudyPrepRequestSchema.safeParse({
        notebookId: NB_ID,
        pageIds: [PAGE_ID],
        pagesContext: 'c'.repeat(UPLOAD_LIMITS.geminiContextMaxBytes + 1),
      }).success,
    ).toBe(false);
  });
});
