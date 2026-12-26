import {
  extractPlainTextFromItems,
  openSafePdfDocument,
  validatePdfUploadBytes,
} from '@cianotes/pdf-engine';
import type { PageDescriptor } from '@cianotes/shared-types';
import { generateNKeysBetween } from 'fractional-indexing';
import { storeLocalBlob } from '../persistence/workspacePersistence.js';
import { createUuid, sha256Hex } from '../stickers/stickerStore.js';

export type PdfPageDescriptor = Extract<PageDescriptor, { kind: 'pdf' }>;

export interface ImportLocalPdfOptions {
  userId: string;
  startingSortIndex?: string | null;
  uploadToApi?: boolean;
}

export interface ImportedPdfResult {
  sha256: string;
  title: string;
  pageCount: number;
  pages: PdfPageDescriptor[];
  pageTexts: Record<string, string>;
  bytes: Uint8Array;
}

function derivePdfTitle(filename: string): string {
  const cleaned = filename.trim().replace(/\.pdf$/i, '').trim();
  return cleaned.length > 0 ? cleaned.slice(0, 200) : 'Imported PDF';
}

/**
 * Validates, hashes, parses metadata/text via hardened pdf.js, and stores a local PDF
 * inside the per-user OPFS blob vault (optionally pushing to `/api/assets/presign-upload`).
 */
export async function importLocalPdfFile(
  file: File,
  options: ImportLocalPdfOptions,
): Promise<ImportedPdfResult> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const headerValidation = validatePdfUploadBytes(bytes);
  if (!headerValidation.ok) {
    throw new Error(headerValidation.reason);
  }

  const sha256 = await sha256Hex(bytes);
  // Slice before handing to pdf.js so worker transfer cannot detach `bytes`.
  const loadingTask = openSafePdfDocument(bytes.slice());
  let pdfDoc: Awaited<typeof loadingTask.promise> | null = null;

  try {
    pdfDoc = await loadingTask.promise;
    const pageCountValidation = validatePdfUploadBytes(bytes, pdfDoc.numPages);
    if (!pageCountValidation.ok) {
      throw new Error(pageCountValidation.reason);
    }

    const keys = generateNKeysBetween(options.startingSortIndex ?? null, null, pdfDoc.numPages);
    const pages: PdfPageDescriptor[] = [];
    const pageTexts: Record<string, string> = {};

    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum += 1) {
      const page = await pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1 });
      const pageId = createUuid();

      let extractedText = '';
      try {
        const textContent = await page.getTextContent();
        extractedText = extractPlainTextFromItems(
          textContent.items as ReadonlyArray<{ str?: string; hasEOL?: boolean }>,
        );
      } catch {
        extractedText = '';
      }
      pageTexts[pageId] = extractedText;

      pages.push({
        pageId,
        kind: 'pdf',
        index: keys[pageNum - 1] ?? `p${pageNum.toString(36).padStart(4, '0')}`,
        sourceAssetId: sha256,
        sourcePageIndex: pageNum - 1,
        pdfRotationDelta: 0,
        widthPt: Math.max(1, viewport.width),
        heightPt: Math.max(1, viewport.height),
        bookmarked: false,
        hasAnnotations: false,
        thumbRev: 1,
      });
    }

    await storeLocalBlob(options.userId, sha256, bytes, 'application/pdf', {
      uploadToApi: options.uploadToApi,
      pageCount: pdfDoc.numPages,
    });

    return {
      sha256,
      title: derivePdfTitle(file.name),
      pageCount: pdfDoc.numPages,
      pages,
      pageTexts,
      bytes,
    };
  } finally {
    try {
      await loadingTask.destroy();
    } catch {
      // Ignore cleanup failures after import error.
    }
  }
}
