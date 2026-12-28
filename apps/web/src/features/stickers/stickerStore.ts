import {
  UPLOAD_LIMITS,
  UserStickerSchema,
  type StrokeGroupSticker,
  type UserSticker,
} from '@cianotes/shared-types';
import { validateGifBytes } from '@cianotes/canvas-engine';

export type AllowedStickerMime =
  | 'image/png'
  | 'image/jpeg'
  | 'image/webp'
  | 'image/gif';

export type StickerValidationResult =
  | { ok: true; mimeType: AllowedStickerMime; byteSize: number; isGif: boolean }
  | { ok: false; reason: string };

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

export function createUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function startsWithBytes(bytes: Uint8Array, prefix: readonly number[]): boolean {
  if (bytes.byteLength < prefix.length) return false;
  for (let i = 0; i < prefix.length; i += 1) {
    if (bytes[i] !== prefix[i]) return false;
  }
  return true;
}

function asciiSlice(bytes: Uint8Array, start: number, end: number): string {
  const limit = Math.min(bytes.byteLength, end);
  let out = '';
  for (let i = start; i < limit; i += 1) {
    out += String.fromCharCode(bytes[i] ?? 0);
  }
  return out;
}

/**
 * Magic-byte validator for uploaded sticker binaries.
 * Accepts PNG, JPEG, WebP, and GIF (<= 15 MB, GIF bounds checked via `validateGifBytes`).
 * Explicitly rejects raw `image/svg+xml`, XML, HTML, scripts, and PDF payloads.
 */
export function validateStickerUploadBytes(
  bytes: Uint8Array,
  declaredMime?: string,
): StickerValidationResult {
  const normalizedMime = (declaredMime ?? '').toLowerCase();
  if (
    normalizedMime === 'image/svg+xml' ||
    normalizedMime === 'text/html' ||
    normalizedMime === 'text/xml' ||
    normalizedMime === 'application/xml'
  ) {
    return {
      ok: false,
      reason:
        'Raw SVG, XML, and HTML uploads are not allowed. Upload PNG, JPEG, WebP, or GIF stickers.',
    };
  }

  if (bytes.byteLength === 0) {
    return { ok: false, reason: 'Sticker file is empty.' };
  }

  if (bytes.byteLength > UPLOAD_LIMITS.rasterMaxBytes) {
    const maxMb = Math.round(UPLOAD_LIMITS.rasterMaxBytes / (1024 * 1024));
    return { ok: false, reason: `Sticker exceeds ${maxMb} MB limit.` };
  }

  const headText = asciiSlice(bytes, 0, 512)
    .replace(/^\uFEFF/, '')
    .trimStart()
    .toLowerCase();

  if (
    headText.startsWith('<svg') ||
    headText.includes('<svg') ||
    headText.startsWith('<?xml') ||
    headText.startsWith('<!doctype html') ||
    headText.startsWith('<html') ||
    headText.includes('<script')
  ) {
    return {
      ok: false,
      reason:
        'Raw SVG, XML, and HTML uploads are not allowed. Upload PNG, JPEG, WebP, or GIF stickers.',
    };
  }

  if (headText.startsWith('%pdf-')) {
    return {
      ok: false,
      reason: 'PDF files cannot be imported as stickers. Upload PNG, JPEG, WebP, or GIF.',
    };
  }

  if (startsWithBytes(bytes, PNG_MAGIC)) {
    return { ok: true, mimeType: 'image/png', byteSize: bytes.byteLength, isGif: false };
  }

  if (bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ok: true, mimeType: 'image/jpeg', byteSize: bytes.byteLength, isGif: false };
  }

  if (
    bytes.byteLength >= 12 &&
    asciiSlice(bytes, 0, 4) === 'RIFF' &&
    asciiSlice(bytes, 8, 12) === 'WEBP'
  ) {
    return { ok: true, mimeType: 'image/webp', byteSize: bytes.byteLength, isGif: false };
  }

  if (
    bytes.byteLength >= 6 &&
    (asciiSlice(bytes, 0, 6) === 'GIF87a' || asciiSlice(bytes, 0, 6) === 'GIF89a')
  ) {
    const gifCheck = validateGifBytes(bytes);
    if (!gifCheck.ok) {
      return { ok: false, reason: gifCheck.reason ?? 'Invalid GIF sticker.' };
    }
    return { ok: true, mimeType: 'image/gif', byteSize: bytes.byteLength, isGif: true };
  }

  return {
    ok: false,
    reason: 'Unsupported file format. Only validated PNG, JPEG, WebP, or GIF stickers are accepted.',
  };
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  if (typeof globalThis.crypto?.subtle?.digest === 'function') {
    const buffer = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;
    const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Deterministic non-cryptographic fallback only when SubtleCrypto is unavailable in test runners.
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < bytes.length; i += 1) {
    const v = bytes[i] ?? 0;
    h1 = Math.imul(h1 ^ v, 2654435761);
    h2 = Math.imul(h2 ^ v, 1597334677);
  }
  const part = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
  return `${part(h1)}${part(h2)}${part(h1 ^ h2)}${part(h1 + h2)}${part(h1)}${part(h2)}${part(h1 ^ h2)}${part(h1 + h2)}`;
}

export function createStrokeGroupUserSticker(params: {
  userId: string;
  title: string;
  category: UserSticker['category'];
  strokeGroup: StrokeGroupSticker;
}): UserSticker {
  const sticker: UserSticker = {
    id: createUuid(),
    userId: params.userId,
    category: params.category,
    title: params.title.trim().slice(0, 120) || 'Saved Doodle',
    kind: 'stroke_group',
    strokeGroup: params.strokeGroup,
    widthPt: params.strokeGroup.widthPt,
    heightPt: params.strokeGroup.heightPt,
    deletedAt: null,
    updatedAt: new Date().toISOString(),
  };
  return UserStickerSchema.parse(sticker);
}

export function getStickerStorageKey(userId: string): string {
  return `cianotes_stickers_${userId}`;
}

export function loadUserStickers(userId: string): UserSticker[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(getStickerStorageKey(userId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: UserSticker[] = [];
    for (const item of parsed) {
      const check = UserStickerSchema.safeParse(item);
      if (check.success && check.data.userId === userId && check.data.deletedAt === null) {
        valid.push(check.data);
      }
    }
    return valid;
  } catch {
    return [];
  }
}

export function saveUserStickers(userId: string, stickers: readonly UserSticker[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getStickerStorageKey(userId), JSON.stringify(stickers));
  } catch {
    // Ignore storage quota or restricted webview errors.
  }
}
