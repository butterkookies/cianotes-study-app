import crypto from 'node:crypto';
import { z } from 'zod';
import {
  UPLOAD_LIMITS,
  UuidSchema,
  type AllowedUploadMime,
} from '@cianotes/shared-types';
import { validateMagicBytes } from '../assets/magicBytes.js';

export const DRIVE_FILES_API_BASE = 'https://www.googleapis.com/drive/v3/files' as const;
export const DRIVE_UPLOAD_API_BASE = 'https://www.googleapis.com/upload/drive/v3/files' as const;
export const DRIVE_BACKUP_ROOT_FOLDER = 'CiaNotes' as const;

const DRIVE_FILE_ID_RE = /^[A-Za-z0-9_-]{1,255}$/;
const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';

export class GoogleDriveError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 502) {
    super(message);
    this.name = 'GoogleDriveError';
    this.code = code;
    this.status = status;
  }
}

export interface StoredDriveBlobInput {
  userId: string;
  sha256: string;
  objectKey: string;
  mimeType: AllowedUploadMime;
  byteSize: number;
  bytes: Uint8Array;
  filename: string;
}

export interface ImportedDriveFileResult {
  assetId: string;
  objectKey: string;
  mimeType: AllowedUploadMime;
  byteSize: number;
  filename: string;
}

export interface DriveBackupResult {
  driveFileId: string;
  mode: 'created' | 'updated';
  drivePath: string;
  name: string;
  modifiedTime: string | null;
}

const DriveMetadataSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(255).optional(),
  mimeType: z.string().min(1).optional(),
  size: z.string().optional(),
  modifiedTime: z.string().optional(),
});

const DriveFileListSchema = z.object({
  files: z.array(DriveMetadataSchema).default([]),
});

export function validateDriveFileId(fileId: string): string {
  const trimmed = fileId.trim();
  if (!DRIVE_FILE_ID_RE.test(trimmed)) {
    throw new GoogleDriveError('invalid_drive_file_id', 'Invalid Google Drive file ID', 400);
  }
  return trimmed;
}

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function sanitizeSegment(raw: string, fallback: string): string {
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[/\\]+/g, ' ')
    .replace(/\.\./g, '')
    .trim()
    .slice(0, 120);
  return cleaned.length > 0 ? cleaned : fallback;
}

function maxBytesForMime(mime: string): number {
  const lower = mime.toLowerCase();
  if (lower === 'application/pdf') return UPLOAD_LIMITS.pdfMaxBytes;
  if (lower === 'image/gif') return UPLOAD_LIMITS.gifMaxBytes;
  return UPLOAD_LIMITS.rasterMaxBytes;
}

async function readResponseBytesWithLimit(response: Response, limitBytes: number): Promise<Uint8Array> {
  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader) {
    const parsedLength = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(parsedLength) && parsedLength > limitBytes) {
      throw new GoogleDriveError(
        'file_too_large',
        `Drive file exceeds maximum allowed size (${limitBytes} bytes)`,
        413,
      );
    }
  }

  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > limitBytes) {
        await reader.cancel().catch(() => undefined);
        throw new GoogleDriveError(
          'file_too_large',
          `Drive file exceeds maximum allowed size (${limitBytes} bytes)`,
          413,
        );
      }
      chunks.push(value);
    }

    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return merged;
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > limitBytes) {
    throw new GoogleDriveError(
      'file_too_large',
      `Drive file exceeds maximum allowed size (${limitBytes} bytes)`,
      413,
    );
  }
  return bytes;
}

/**
 * Streams a Google Drive file (`alt=media`), enforces strict byte limits, validates leading
 * magic bytes via `validateMagicBytes` (rejecting raw SVG/HTML/XML), computes SHA-256, and
 * persists the blob strictly under `tenants/${userId}/blobs/${sha256}`.
 */
export async function importDriveFile(params: {
  accessToken: string;
  userId: string;
  driveFileId: string;
  fetchImpl?: typeof fetch;
  storeBlob: (blob: StoredDriveBlobInput) => Promise<void>;
}): Promise<ImportedDriveFileResult> {
  const userId = UuidSchema.parse(params.userId);
  const fileId = validateDriveFileId(params.driveFileId);
  const fetchFn = params.fetchImpl ?? fetch;
  const authHeader = { Authorization: `Bearer ${params.accessToken}` };

  // Fetch metadata first to discover original filename and declared MIME type.
  const metaResponse = await fetchFn(
    `${DRIVE_FILES_API_BASE}/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size`,
    { method: 'GET', headers: authHeader },
  );
  if (!metaResponse.ok) {
    throw new GoogleDriveError(
      'drive_metadata_failed',
      `Drive metadata lookup failed with status ${metaResponse.status}`,
      metaResponse.status === 404 ? 404 : 502,
    );
  }

  const parsedMeta = DriveMetadataSchema.safeParse(await metaResponse.json());
  if (!parsedMeta.success) {
    throw new GoogleDriveError('drive_invalid_metadata', 'Invalid Google Drive file metadata', 502);
  }

  const declaredMetaMime = parsedMeta.data.mimeType?.split(';')[0]?.trim().toLowerCase() ?? '';
  if (
    declaredMetaMime === 'image/svg+xml' ||
    declaredMetaMime === 'text/html' ||
    declaredMetaMime === 'application/xhtml+xml' ||
    declaredMetaMime === 'text/xml' ||
    declaredMetaMime === 'application/xml'
  ) {
    throw new GoogleDriveError(
      'forbidden_markup',
      `Drive file MIME type "${declaredMetaMime}" is strictly prohibited`,
      400,
    );
  }

  const sizeHint = parsedMeta.data.size ? Number.parseInt(parsedMeta.data.size, 10) : null;
  const initialLimit = maxBytesForMime(declaredMetaMime || 'application/pdf');
  if (sizeHint !== null && Number.isFinite(sizeHint) && sizeHint > initialLimit) {
    throw new GoogleDriveError(
      'file_too_large',
      `Drive file exceeds maximum allowed size (${initialLimit} bytes)`,
      413,
    );
  }

  const mediaResponse = await fetchFn(
    `${DRIVE_FILES_API_BASE}/${encodeURIComponent(fileId)}?alt=media`,
    { method: 'GET', headers: authHeader },
  );
  if (!mediaResponse.ok) {
    throw new GoogleDriveError(
      'drive_download_failed',
      `Drive file download failed with status ${mediaResponse.status}`,
      mediaResponse.status === 404 ? 404 : 502,
    );
  }

  const responseMime =
    mediaResponse.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
  const effectiveDeclaredMime =
    responseMime && responseMime !== 'application/octet-stream'
      ? responseMime
      : declaredMetaMime || 'application/octet-stream';

  const bytes = await readResponseBytesWithLimit(
    mediaResponse,
    maxBytesForMime(effectiveDeclaredMime),
  );

  const validation = validateMagicBytes(bytes, effectiveDeclaredMime);
  if (!validation.ok) {
    throw new GoogleDriveError(validation.code, validation.reason, 400);
  }

  const exactLimit = maxBytesForMime(validation.mimeType);
  if (bytes.byteLength > exactLimit) {
    throw new GoogleDriveError(
      'file_too_large',
      `Drive file exceeds maximum allowed size (${exactLimit} bytes)`,
      413,
    );
  }

  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  const objectKey = `tenants/${userId}/blobs/${sha256}`;
  const filename = sanitizeSegment(parsedMeta.data.name ?? `${fileId}`, fileId);

  await params.storeBlob({
    userId,
    sha256,
    objectKey,
    mimeType: validation.mimeType,
    byteSize: bytes.byteLength,
    bytes,
    filename,
  });

  return {
    assetId: sha256,
    objectKey,
    mimeType: validation.mimeType,
    byteSize: bytes.byteLength,
    filename,
  };
}

async function ensureDriveFolder(
  accessToken: string,
  name: string,
  parentId: string | null,
  fetchFn: typeof fetch,
): Promise<string> {
  const escapedName = escapeDriveQueryValue(name);
  const parentClause = parentId
    ? ` and '${escapeDriveQueryValue(parentId)}' in parents`
    : " and 'root' in parents";
  const query = `name = '${escapedName}' and mimeType = '${DRIVE_FOLDER_MIME}' and trashed = false${parentClause}`;

  const searchUrl = new URL(DRIVE_FILES_API_BASE);
  searchUrl.searchParams.set('q', query);
  searchUrl.searchParams.set('fields', 'files(id,name)');
  searchUrl.searchParams.set('pageSize', '1');

  const searchRes = await fetchFn(searchUrl.toString(), {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (searchRes.ok) {
    const parsedList = DriveFileListSchema.safeParse(await searchRes.json());
    const found = parsedList.success ? parsedList.data.files[0] : undefined;
    if (found) {
      return found.id;
    }
  }

  const createRes = await fetchFn(`${DRIVE_FILES_API_BASE}?fields=id,name`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name,
      mimeType: DRIVE_FOLDER_MIME,
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });

  if (!createRes.ok) {
    throw new GoogleDriveError(
      'drive_folder_create_failed',
      `Failed to create Google Drive folder "${name}" (${createRes.status})`,
      502,
    );
  }

  const created = DriveMetadataSchema.safeParse(await createRes.json());
  if (!created.success) {
    throw new GoogleDriveError('drive_invalid_metadata', 'Invalid Drive folder creation response', 502);
  }
  return created.data.id;
}

function buildMultipartUploadBody(
  metadata: { name: string; mimeType: string; parents?: string[] },
  pdfBytes: Uint8Array,
  boundary: string,
): Uint8Array {
  const encoder = new TextEncoder();
  const preamble = encoder.encode(
    `--${boundary}\r\n` +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      'Content-Type: application/pdf\r\n\r\n',
  );
  const closing = encoder.encode(`\r\n--${boundary}--`);

  const out = new Uint8Array(preamble.byteLength + pdfBytes.byteLength + closing.byteLength);
  out.set(preamble, 0);
  out.set(pdfBytes, preamble.byteLength);
  out.set(closing, preamble.byteLength + pdfBytes.byteLength);
  return out;
}

/**
 * Backs up a flattened PDF to `/CiaNotes/{subjectPath}/{title}.pdf`.
 * Creates a new file via `POST` on initial backup (returning its `driveFileId`), or updates
 * the existing Drive file revision cleanly via `PATCH ?uploadType=media` when `existingDriveFileId` is given.
 */
export async function backupFlattenedPdfToDrive(params: {
  accessToken: string;
  subjectPath: string;
  title: string;
  pdfBytes: Uint8Array;
  existingDriveFileId?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<DriveBackupResult> {
  const validation = validateMagicBytes(params.pdfBytes, 'application/pdf');
  if (!validation.ok) {
    throw new GoogleDriveError(validation.code, validation.reason, 400);
  }
  if (params.pdfBytes.byteLength > UPLOAD_LIMITS.pdfMaxBytes) {
    throw new GoogleDriveError(
      'file_too_large',
      `Backup PDF exceeds ${UPLOAD_LIMITS.pdfMaxBytes} byte limit`,
      413,
    );
  }

  const fetchFn = params.fetchImpl ?? fetch;
  const pathSegments = params.subjectPath
    .split('/')
    .map((seg) => seg.trim())
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..')
    .map((seg) => sanitizeSegment(seg, 'General'));

  const cleanTitle = sanitizeSegment(params.title.replace(/\.pdf$/i, ''), 'Notebook');
  const filename = `${cleanTitle}.pdf`;
  const drivePath =
    pathSegments.length > 0
      ? `/${DRIVE_BACKUP_ROOT_FOLDER}/${pathSegments.join('/')}/${filename}`
      : `/${DRIVE_BACKUP_ROOT_FOLDER}/${filename}`;

  if (params.existingDriveFileId) {
    const fileId = validateDriveFileId(params.existingDriveFileId);
    const pdfBody = new Uint8Array(params.pdfBytes.byteLength);
    pdfBody.set(params.pdfBytes);
    const patchRes = await fetchFn(
      `${DRIVE_UPLOAD_API_BASE}/${encodeURIComponent(fileId)}?uploadType=media&fields=id,name,modifiedTime`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${params.accessToken}`,
          'Content-Type': 'application/pdf',
        },
        body: pdfBody,
      },
    );

    if (!patchRes.ok) {
      throw new GoogleDriveError(
        'drive_backup_update_failed',
        `Drive PDF revision update failed with status ${patchRes.status}`,
        patchRes.status === 404 ? 404 : 502,
      );
    }

    const updated = DriveMetadataSchema.safeParse(await patchRes.json());
    if (!updated.success) {
      throw new GoogleDriveError('drive_invalid_metadata', 'Invalid Drive backup response', 502);
    }

    return {
      driveFileId: updated.data.id,
      mode: 'updated',
      drivePath,
      name: updated.data.name ?? filename,
      modifiedTime: updated.data.modifiedTime ?? null,
    };
  }

  // Initial backup: ensure `/CiaNotes/{subjectPath}` folder chain exists, then POST multipart PDF.
  let parentId = await ensureDriveFolder(params.accessToken, DRIVE_BACKUP_ROOT_FOLDER, null, fetchFn);
  for (const segment of pathSegments) {
    parentId = await ensureDriveFolder(params.accessToken, segment, parentId, fetchFn);
  }

  const boundary = `cianotes_${crypto.randomBytes(12).toString('hex')}`;
  const multipart = buildMultipartUploadBody(
    { name: filename, mimeType: 'application/pdf', parents: [parentId] },
    params.pdfBytes,
    boundary,
  );
  const multipartBody = new Uint8Array(multipart.byteLength);
  multipartBody.set(multipart);

  const createRes = await fetchFn(
    `${DRIVE_UPLOAD_API_BASE}?uploadType=multipart&fields=id,name,modifiedTime`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    },
  );

  if (!createRes.ok) {
    throw new GoogleDriveError(
      'drive_backup_create_failed',
      `Drive PDF backup upload failed with status ${createRes.status}`,
      502,
    );
  }

  const created = DriveMetadataSchema.safeParse(await createRes.json());
  if (!created.success) {
    throw new GoogleDriveError('drive_invalid_metadata', 'Invalid Drive backup response', 502);
  }

  return {
    driveFileId: created.data.id,
    mode: 'created',
    drivePath,
    name: created.data.name ?? filename,
    modifiedTime: created.data.modifiedTime ?? null,
  };
}
