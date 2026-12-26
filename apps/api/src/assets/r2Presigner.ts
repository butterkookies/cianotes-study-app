import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  AllowedUploadMimeSchema,
  Sha256Schema,
  UPLOAD_LIMITS,
  UuidSchema,
  type AllowedUploadMime,
  type PresignDownloadResponse,
  type PresignUploadResponse,
} from '@cianotes/shared-types';

export const MAX_PRESIGN_TTL_SECONDS = 300;
export const DEFAULT_PRESIGN_TTL_SECONDS = 300;

export interface R2PresignerConfig {
  bucket: string;
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  region?: string;
}

export type SignUrlFn = (
  client: S3Client,
  command: PutObjectCommand | GetObjectCommand,
  options: { expiresIn: number },
) => Promise<string>;

export interface PresignUploadParams {
  userId: string;
  sha256: string;
  mimeType: AllowedUploadMime;
  byteSize: number;
  ttlSeconds?: number;
}

export interface PresignDownloadParams {
  userId: string;
  sha256: string;
  mimeType: AllowedUploadMime;
  ttlSeconds?: number;
}

export interface R2Presigner {
  presignUpload(params: PresignUploadParams): Promise<PresignUploadResponse>;
  presignDownload(params: PresignDownloadParams): Promise<PresignDownloadResponse>;
}

export function buildTenantObjectKey(userId: string, sha256: string): string {
  const validUserId = UuidSchema.parse(userId);
  const validSha = Sha256Schema.parse(sha256);
  return `tenants/${validUserId}/blobs/${validSha}`;
}

export function assertPresignTtl(ttlSeconds: number): number {
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
    throw new Error(`Presign TTL must be a positive integer (received ${ttlSeconds})`);
  }
  if (ttlSeconds > MAX_PRESIGN_TTL_SECONDS) {
    throw new Error(
      `Presign TTL ${ttlSeconds}s exceeds maximum allowed ${MAX_PRESIGN_TTL_SECONDS}s`,
    );
  }
  return ttlSeconds;
}

function assertUploadByteLimit(mimeType: AllowedUploadMime, byteSize: number): void {
  if (!Number.isInteger(byteSize) || byteSize <= 0) {
    throw new Error(`Asset byteSize must be a positive integer (received ${byteSize})`);
  }
  const maxBytes =
    mimeType === 'application/pdf'
      ? UPLOAD_LIMITS.pdfMaxBytes
      : mimeType === 'image/gif'
        ? UPLOAD_LIMITS.gifMaxBytes
        : UPLOAD_LIMITS.rasterMaxBytes;
  if (byteSize > maxBytes) {
    throw new Error(`Asset byteSize ${byteSize} exceeds ${maxBytes} limit for ${mimeType}`);
  }
}

export function createR2Presigner(
  config: R2PresignerConfig,
  deps: { s3Client?: S3Client; signUrlFn?: SignUrlFn; now?: () => number } = {},
): R2Presigner {
  const s3Client =
    deps.s3Client ??
    new S3Client({
      region: config.region ?? 'auto',
      endpoint: config.endpoint,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
      forcePathStyle: true,
    });

  const signUrl: SignUrlFn =
    deps.signUrlFn ??
    ((client, command, options) => getSignedUrl(client, command, options));
  const now = deps.now ?? (() => Date.now());

  return {
    async presignUpload(params: PresignUploadParams): Promise<PresignUploadResponse> {
      const mimeType = AllowedUploadMimeSchema.parse(params.mimeType);
      assertUploadByteLimit(mimeType, params.byteSize);
      const ttl = assertPresignTtl(params.ttlSeconds ?? DEFAULT_PRESIGN_TTL_SECONDS);
      const objectKey = buildTenantObjectKey(params.userId, params.sha256);

      const command = new PutObjectCommand({
        Bucket: config.bucket,
        Key: objectKey,
        ContentType: mimeType,
        ContentLength: params.byteSize,
        Metadata: {
          'x-content-type-options': 'nosniff',
        },
      });

      const uploadUrl = await signUrl(s3Client, command, { expiresIn: ttl });
      const expiresAt = new Date(now() + ttl * 1000).toISOString();

      return {
        objectKey,
        uploadUrl,
        expiresAt,
        requiredHeaders: {
          'Content-Type': mimeType,
          'Content-Length': String(params.byteSize),
        },
      };
    },

    async presignDownload(params: PresignDownloadParams): Promise<PresignDownloadResponse> {
      const mimeType = AllowedUploadMimeSchema.parse(params.mimeType);
      const ttl = assertPresignTtl(params.ttlSeconds ?? DEFAULT_PRESIGN_TTL_SECONDS);
      const objectKey = buildTenantObjectKey(params.userId, params.sha256);

      const command = new GetObjectCommand({
        Bucket: config.bucket,
        Key: objectKey,
        ResponseContentDisposition: 'attachment',
        ResponseContentType: mimeType,
        ResponseCacheControl: 'private, max-age=300',
      });

      const downloadUrl = await signUrl(s3Client, command, { expiresIn: ttl });
      const expiresAt = new Date(now() + ttl * 1000).toISOString();

      return {
        downloadUrl,
        expiresAt,
        contentType: mimeType,
      };
    },
  };
}
