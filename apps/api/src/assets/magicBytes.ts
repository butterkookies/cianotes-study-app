import { AllowedUploadMimeSchema, type AllowedUploadMime } from '@cianotes/shared-types';

export type MagicByteErrorCode =
  | 'unsupported_mime'
  | 'forbidden_markup'
  | 'empty_file'
  | 'unrecognized_signature'
  | 'mime_mismatch';

export type MagicByteValidationResult =
  | { ok: true; mimeType: AllowedUploadMime }
  | { ok: false; code: MagicByteErrorCode; reason: string };

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d] as const; // %PDF-
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const JPEG_MAGIC = [0xff, 0xd8, 0xff] as const;
const RIFF_MAGIC = [0x52, 0x49, 0x46, 0x46] as const; // RIFF
const WEBP_MAGIC = [0x57, 0x45, 0x42, 0x50] as const; // WEBP
const GIF87A_MAGIC = [0x47, 0x49, 0x46, 0x38, 0x37, 0x61] as const; // GIF87a
const GIF89A_MAGIC = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61] as const; // GIF89a

function startsWithBytes(
  data: Uint8Array,
  signature: readonly number[],
  offset = 0,
): boolean {
  if (data.byteLength < offset + signature.length) return false;
  for (let i = 0; i < signature.length; i++) {
    if (data[offset + i] !== signature[i]) return false;
  }
  return true;
}

function decodeAsciiPrefix(bytes: Uint8Array, maxBytes = 512): string {
  let start = 0;
  // Strip optional UTF-8 BOM (EF BB BF)
  if (bytes.byteLength >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    start = 3;
  }
  const end = Math.min(bytes.byteLength, start + maxBytes);
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(start, end)).toLowerCase();
}

function detectForbiddenMarkup(bytes: Uint8Array): string | null {
  const prefix = decodeAsciiPrefix(bytes, 512).trimStart();
  if (prefix.startsWith('<svg') || (prefix.startsWith('<?xml') && prefix.includes('<svg'))) {
    return 'Raw SVG content is strictly prohibited';
  }
  if (prefix.startsWith('<?xml')) {
    return 'XML markup content is strictly prohibited';
  }
  if (
    prefix.startsWith('<!doctype html') ||
    prefix.startsWith('<html') ||
    prefix.startsWith('<script') ||
    prefix.startsWith('<iframe') ||
    prefix.startsWith('<head') ||
    prefix.startsWith('<body') ||
    prefix.startsWith('<!--')
  ) {
    return 'HTML markup content is strictly prohibited';
  }
  return null;
}

/**
 * Detects an allowed binary MIME type purely from leading magic bytes.
 * Returns null if bytes do not match PDF, PNG, JPEG, WebP, or GIF signatures.
 */
export function detectAllowedMimeFromMagicBytes(bytes: Uint8Array): AllowedUploadMime | null {
  if (startsWithBytes(bytes, PDF_MAGIC)) return 'application/pdf';
  if (startsWithBytes(bytes, PNG_MAGIC)) return 'image/png';
  if (startsWithBytes(bytes, JPEG_MAGIC)) return 'image/jpeg';
  if (startsWithBytes(bytes, RIFF_MAGIC, 0) && startsWithBytes(bytes, WEBP_MAGIC, 8)) {
    return 'image/webp';
  }
  if (startsWithBytes(bytes, GIF87A_MAGIC) || startsWithBytes(bytes, GIF89A_MAGIC)) {
    return 'image/gif';
  }
  return null;
}

/**
 * Strictly validates that an uploaded file's leading magic bytes match its declared MIME type
 * and explicitly rejects raw SVG, HTML, XML, and spoofed Content-Type headers.
 */
export function validateMagicBytes(
  bytes: Uint8Array,
  declaredMime: string,
): MagicByteValidationResult {
  const normalizedMime = declaredMime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (
    normalizedMime === 'image/svg+xml' ||
    normalizedMime === 'text/html' ||
    normalizedMime === 'application/xhtml+xml' ||
    normalizedMime === 'text/xml' ||
    normalizedMime === 'application/xml'
  ) {
    return {
      ok: false,
      code: 'forbidden_markup',
      reason: `MIME type "${normalizedMime}" is strictly prohibited`,
    };
  }

  const parsedMime = AllowedUploadMimeSchema.safeParse(normalizedMime);
  if (!parsedMime.success) {
    return {
      ok: false,
      code: 'unsupported_mime',
      reason: `Unsupported MIME type "${normalizedMime}"`,
    };
  }

  if (bytes.byteLength === 0) {
    return {
      ok: false,
      code: 'empty_file',
      reason: 'Uploaded file buffer is empty',
    };
  }

  const markupViolation = detectForbiddenMarkup(bytes);
  if (markupViolation !== null) {
    return {
      ok: false,
      code: 'forbidden_markup',
      reason: markupViolation,
    };
  }

  const detectedMime = detectAllowedMimeFromMagicBytes(bytes);
  if (!detectedMime) {
    return {
      ok: false,
      code: 'unrecognized_signature',
      reason: 'File header does not match any allowed binary signature (PDF, PNG, JPEG, WebP, GIF)',
    };
  }

  if (detectedMime !== parsedMime.data) {
    return {
      ok: false,
      code: 'mime_mismatch',
      reason: `Declared MIME type "${parsedMime.data}" does not match detected signature "${detectedMime}"`,
    };
  }

  return { ok: true, mimeType: detectedMime };
}
