import { UPLOAD_LIMITS } from '@cianotes/shared-types';

/** ASCII header bytes for `%PDF-`. */
export const PDF_MAGIC_BYTES = [0x25, 0x50, 0x44, 0x46, 0x2d] as const;

export type PdfValidationErrorCode =
  | 'EMPTY_FILE'
  | 'INVALID_MAGIC_BYTES'
  | 'FILE_TOO_LARGE'
  | 'INVALID_PAGE_COUNT'
  | 'TOO_MANY_PAGES';

export type PdfValidationResult =
  | { readonly ok: true; readonly byteSize: number; readonly pageCount?: number }
  | { readonly ok: false; readonly code: PdfValidationErrorCode; readonly reason: string };

/**
 * Validates raw PDF upload bytes against CiaNotes security caps:
 * - `%PDF-` magic header (`25 50 44 46 2D`)
 * - Byte size <= `UPLOAD_LIMITS.pdfMaxBytes` (150 MB)
 * - Optional pageCount is a positive integer <= `UPLOAD_LIMITS.pdfMaxPages` (1,000)
 */
export function validatePdfUploadBytes(
  bytes: Uint8Array,
  pageCount?: number,
): PdfValidationResult {
  if (bytes.byteLength === 0) {
    return {
      ok: false,
      code: 'EMPTY_FILE',
      reason: 'PDF file is empty',
    };
  }

  if (bytes.byteLength > UPLOAD_LIMITS.pdfMaxBytes) {
    return {
      ok: false,
      code: 'FILE_TOO_LARGE',
      reason: `PDF size ${bytes.byteLength} exceeds maximum ${UPLOAD_LIMITS.pdfMaxBytes} bytes`,
    };
  }

  if (bytes.byteLength < PDF_MAGIC_BYTES.length) {
    return {
      ok: false,
      code: 'INVALID_MAGIC_BYTES',
      reason: 'File is too short to contain the %PDF- header signature',
    };
  }

  for (let i = 0; i < PDF_MAGIC_BYTES.length; i++) {
    if (bytes[i] !== PDF_MAGIC_BYTES[i]) {
      return {
        ok: false,
        code: 'INVALID_MAGIC_BYTES',
        reason: 'File does not start with valid %PDF- magic bytes',
      };
    }
  }

  if (pageCount !== undefined) {
    if (!Number.isInteger(pageCount) || pageCount < 1) {
      return {
        ok: false,
        code: 'INVALID_PAGE_COUNT',
        reason: `PDF page count must be a positive integer (received ${String(pageCount)})`,
      };
    }
    if (pageCount > UPLOAD_LIMITS.pdfMaxPages) {
      return {
        ok: false,
        code: 'TOO_MANY_PAGES',
        reason: `PDF page count ${pageCount} exceeds maximum ${UPLOAD_LIMITS.pdfMaxPages} pages`,
      };
    }
    return { ok: true, byteSize: bytes.byteLength, pageCount };
  }

  return { ok: true, byteSize: bytes.byteLength };
}

const ALLOWED_PDF_LINK_SCHEMES = new Set(['https:', 'mailto:']);
const ASCII_CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;

/**
 * Sanitizes an external hyperlink extracted from a PDF annotation.
 * Permits strictly `https:` and `mailto:` URLs; blocks `javascript:`, `data:`,
 * `blob:`, `file:`, `vbscript:`, `http:`, relative paths, control characters,
 * and malformed URLs.
 */
export function sanitizePdfExternalUrl(rawUrl: string): string | null {
  if (typeof rawUrl !== 'string') {
    return null;
  }

  const trimmed = rawUrl.trim();
  if (trimmed.length === 0 || ASCII_CONTROL_CHARS_RE.test(trimmed)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (!ALLOWED_PDF_LINK_SCHEMES.has(parsed.protocol)) {
    return null;
  }

  if (parsed.protocol === 'https:' && parsed.hostname.length === 0) {
    return null;
  }

  if (parsed.protocol === 'mailto:' && parsed.pathname.trim().length === 0) {
    return null;
  }

  return parsed.toString();
}
