import { Hono } from 'hono';
import {
  PresignDownloadResponseSchema,
  PresignUploadRequestSchema,
  PresignUploadResponseSchema,
  Sha256Schema,
  type AllowedUploadMime,
} from '@cianotes/shared-types';
import type { ApiEnv } from '../auth/middleware.js';
import type { R2Presigner } from './r2Presigner.js';

export interface StoredAssetRecord {
  userId: string;
  sha256: string;
  mimeType: AllowedUploadMime;
  byteSize: number;
}

export interface AssetRoutesDeps {
  presigner: R2Presigner;
  findUserAsset(userId: string, sha256: string): Promise<StoredAssetRecord | null>;
  recordPendingAsset?(asset: {
    userId: string;
    sha256: string;
    objectKey: string;
    mimeType: AllowedUploadMime;
    byteSize: number;
    widthPx?: number;
    heightPx?: number;
    pageCount?: number;
    frameCount?: number;
  }): Promise<void>;
}

/**
 * Asset presign routes. Must be mounted behind explicit `requireAuth` middleware.
 */
export function createAssetRoutes(deps: AssetRoutesDeps): Hono<ApiEnv> {
  const app = new Hono<ApiEnv>();

  app.post('/presign-upload', async (c) => {
    const session = c.get('session');
    if (!session) {
      return c.json({ error: 'unauthorized', message: 'Authentication required' }, 401);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: 'invalid_json', message: 'Request body must be valid JSON' }, 400);
    }

    if (
      rawBody !== null &&
      typeof rawBody === 'object' &&
      'mimeType' in rawBody &&
      typeof rawBody.mimeType === 'string' &&
      rawBody.mimeType.trim().toLowerCase().startsWith('image/svg')
    ) {
      return c.json(
        { error: 'forbidden_mime', message: 'Raw image/svg+xml uploads are strictly prohibited' },
        400,
      );
    }

    const parsed = PresignUploadRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: 'validation_error',
          message: 'Invalid upload presign request',
          issues: parsed.error.issues,
        },
        400,
      );
    }

    const presigned = await deps.presigner.presignUpload({
      userId: session.userId,
      sha256: parsed.data.sha256,
      mimeType: parsed.data.mimeType,
      byteSize: parsed.data.byteSize,
    });

    if (deps.recordPendingAsset) {
      await deps.recordPendingAsset({
        userId: session.userId,
        sha256: parsed.data.sha256,
        objectKey: presigned.objectKey,
        mimeType: parsed.data.mimeType,
        byteSize: parsed.data.byteSize,
        widthPx: parsed.data.widthPx,
        heightPx: parsed.data.heightPx,
        pageCount: parsed.data.pageCount,
        frameCount: parsed.data.frameCount,
      });
    }

    return c.json(PresignUploadResponseSchema.parse(presigned), 200);
  });

  app.get('/:sha256/presign-download', async (c) => {
    const session = c.get('session');
    if (!session) {
      return c.json({ error: 'unauthorized', message: 'Authentication required' }, 401);
    }

    const parsedSha = Sha256Schema.safeParse(c.req.param('sha256'));
    if (!parsedSha.success) {
      return c.json({ error: 'validation_error', message: 'Invalid SHA-256 asset digest' }, 400);
    }

    const asset = await deps.findUserAsset(session.userId, parsedSha.data);
    if (!asset || asset.userId !== session.userId) {
      return c.json({ error: 'not_found', message: 'Asset not found' }, 404);
    }

    const presigned = await deps.presigner.presignDownload({
      userId: session.userId,
      sha256: asset.sha256,
      mimeType: asset.mimeType,
    });

    return c.json(PresignDownloadResponseSchema.parse(presigned), 200);
  });

  return app;
}
