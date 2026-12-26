import { Hono } from 'hono';
import { z } from 'zod';
import {
  DocsExportRequestSchema,
  DocsImportRequestSchema,
  DriveBackupRequestSchema,
  DriveImportRequestSchema,
  type DocsExportRequest,
  type DriveBackupRequest,
} from '@cianotes/shared-types';
import type { ApiEnv } from '../auth/middleware.js';
import {
  GoogleDocsError,
  exportNotesToGoogleDoc,
  importGoogleDocToStudyPages,
  type DocExportSection,
} from '../services/googleDocs.js';
import {
  GoogleDriveError,
  backupFlattenedPdfToDrive,
  importDriveFile,
  type StoredDriveBlobInput,
} from '../services/googleDrive.js';
import {
  GOOGLE_DRIVE_FILE_SCOPE,
  GoogleOAuthError,
  RestrictedScopeError,
  assertAllowedGoogleScopes,
  buildIncrementalAuthUrl,
  createPickerSession,
  generateOAuthState,
  generatePkcePair,
  getValidAccessToken,
  revokeAndWipeGoogleAccount,
  type GoogleOAuthAccountStore,
} from '../services/googleOAuth.js';
import type { VaultKeyMap } from '../services/googleVault.js';

export interface GoogleRoutesDeps {
  clientId: string;
  clientSecret: string;
  defaultRedirectUri: string;
  kekVersion: number;
  keys: VaultKeyMap;
  store: GoogleOAuthAccountStore;
  storeBlob: (blob: StoredDriveBlobInput) => Promise<void>;
  getNotebookBackupFileId?: (userId: string, notebookId: string) => Promise<string | null>;
  saveNotebookBackupFileId?: (
    userId: string,
    notebookId: string,
    driveFileId: string,
  ) => Promise<void>;
  loadFlattenedPdfBytes?: (
    userId: string,
    request: DriveBackupRequest,
  ) => Promise<Uint8Array | null>;
  loadNotebookSections?: (
    userId: string,
    request: DocsExportRequest,
  ) => Promise<DocExportSection[]>;
  savePkceVerifier?: (params: {
    userId: string;
    state: string;
    codeVerifier: string;
    scopes: string[];
  }) => Promise<void> | void;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

const AuthUrlBodySchema = z.object({
  scopes: z.array(z.string().min(1)).optional(),
  redirectUri: z.string().url().optional(),
});

const DocExportSectionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('heading'),
    level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    text: z.string(),
  }),
  z.object({ kind: z.literal('paragraph'), text: z.string() }),
  z.object({ kind: z.literal('bullet'), text: z.string() }),
  z.object({ kind: z.literal('code'), text: z.string() }),
  z.object({ kind: z.literal('divider'), label: z.string().optional() }),
  z.object({
    kind: z.literal('image'),
    imageUrl: z.string().min(1),
    widthPt: z.number().finite().positive().optional(),
    heightPt: z.number().finite().positive().optional(),
    caption: z.string().optional(),
  }),
]);

const DocsExportRouteBodySchema = DocsExportRequestSchema.extend({
  sections: z.array(DocExportSectionSchema).max(500).optional(),
});

const DriveExportRouteBodySchema = DriveBackupRequestSchema.extend({
  pdfBase64: z.string().min(1).optional(),
});

function handleIntegrationError(c: { json: (body: unknown, status: number) => Response }, err: unknown): Response {
  if (err instanceof RestrictedScopeError) {
    return c.json({ error: 'restricted_scope', message: err.message }, 400);
  }
  if (
    err instanceof GoogleOAuthError ||
    err instanceof GoogleDriveError ||
    err instanceof GoogleDocsError
  ) {
    return c.json({ error: err.code, message: err.message }, err.status);
  }
  throw err;
}

/**
 * Google OAuth, Drive v3 & Docs v1 routes.
 * Must be mounted behind explicit `requireAuth` middleware.
 */
export function createGoogleRoutes(deps: GoogleRoutesDeps): Hono<ApiEnv> {
  const app = new Hono<ApiEnv>();

  app.get('/status', async (c) => {
    const session = c.get('session');
    if (!session) {
      return c.json({ error: 'unauthorized', message: 'Authentication required' }, 401);
    }

    const row = await deps.store.getByUserId(session.userId);
    if (!row) {
      return c.json({ connected: false, grantedScopes: [], updatedAt: null }, 200);
    }
    return c.json(
      {
        connected: true,
        grantedScopes: [...row.grantedScopes],
        updatedAt: row.updatedAt,
      },
      200,
    );
  });

  app.post('/auth-url', async (c) => {
    const session = c.get('session');
    if (!session) {
      return c.json({ error: 'unauthorized', message: 'Authentication required' }, 401);
    }

    let rawBody: unknown = {};
    const contentType = c.req.header('content-type') ?? '';
    if (contentType.includes('application/json')) {
      try {
        rawBody = await c.req.json();
      } catch {
        return c.json({ error: 'invalid_json', message: 'Request body must be valid JSON' }, 400);
      }
    }

    const parsed = AuthUrlBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: 'validation_error', message: 'Invalid auth-url payload', issues: parsed.error.issues },
        400,
      );
    }

    try {
      const requestedScopes = parsed.data.scopes ?? [GOOGLE_DRIVE_FILE_SCOPE];
      const allowedScopes = assertAllowedGoogleScopes(requestedScopes);
      const pkce = generatePkcePair();
      const state = generateOAuthState();
      const redirectUri = parsed.data.redirectUri ?? deps.defaultRedirectUri;

      const authUrl = buildIncrementalAuthUrl({
        clientId: deps.clientId,
        redirectUri,
        scopes: allowedScopes,
        codeChallenge: pkce.codeChallenge,
        state,
        prompt: 'consent',
      });

      if (deps.savePkceVerifier) {
        await deps.savePkceVerifier({
          userId: session.userId,
          state,
          codeVerifier: pkce.codeVerifier,
          scopes: allowedScopes,
        });
      }

      return c.json(
        {
          authUrl,
          state,
          codeChallenge: pkce.codeChallenge,
          codeChallengeMethod: pkce.codeChallengeMethod,
          scopes: allowedScopes,
        },
        200,
      );
    } catch (err) {
      if (err instanceof RestrictedScopeError) {
        return c.json({ error: 'restricted_scope', message: err.message }, 400);
      }
      if (err instanceof Error) {
        return c.json({ error: 'validation_error', message: err.message }, 400);
      }
      throw err;
    }
  });

  app.post('/disconnect', async (c) => {
    const session = c.get('session');
    if (!session) {
      return c.json({ error: 'unauthorized', message: 'Authentication required' }, 401);
    }

    const result = await revokeAndWipeGoogleAccount({
      userId: session.userId,
      keys: deps.keys,
      store: deps.store,
      fetchImpl: deps.fetchImpl,
    });

    return c.json({ connected: false, revoked: result.revoked, wiped: result.wiped }, 200);
  });

  app.get('/picker-session', async (c) => {
    const session = c.get('session');
    if (!session) {
      return c.json({ error: 'unauthorized', message: 'Authentication required' }, 401);
    }

    try {
      const pickerSession = await createPickerSession({
        userId: session.userId,
        clientId: deps.clientId,
        clientSecret: deps.clientSecret,
        kekVersion: deps.kekVersion,
        keys: deps.keys,
        store: deps.store,
        fetchImpl: deps.fetchImpl,
        now: deps.now,
      });
      return c.json(pickerSession, 200);
    } catch (err) {
      return handleIntegrationError(c, err);
    }
  });

  app.post('/drive/import', async (c) => {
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

    const parsed = DriveImportRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: 'validation_error', message: 'Invalid Drive import request', issues: parsed.error.issues },
        400,
      );
    }

    try {
      const { accessToken } = await getValidAccessToken({
        userId: session.userId,
        clientId: deps.clientId,
        clientSecret: deps.clientSecret,
        kekVersion: deps.kekVersion,
        keys: deps.keys,
        store: deps.store,
        fetchImpl: deps.fetchImpl,
        now: deps.now,
      });

      const imported = await importDriveFile({
        accessToken,
        userId: session.userId,
        driveFileId: parsed.data.driveFileId,
        fetchImpl: deps.fetchImpl,
        storeBlob: deps.storeBlob,
      });

      return c.json(
        {
          ...imported,
          notebookId: parsed.data.notebookId,
          insertAfterPageId: parsed.data.insertAfterPageId,
        },
        200,
      );
    } catch (err) {
      return handleIntegrationError(c, err);
    }
  });

  app.post('/drive/export-pdf', async (c) => {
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

    const parsed = DriveExportRouteBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: 'validation_error',
          message: 'Invalid Drive PDF backup request',
          issues: parsed.error.issues,
        },
        400,
      );
    }

    let pdfBytes: Uint8Array | null = null;
    if (parsed.data.pdfBase64) {
      const cleaned = parsed.data.pdfBase64.replace(/^data:application\/pdf;base64,/, '');
      pdfBytes = new Uint8Array(Buffer.from(cleaned, 'base64'));
    } else if (deps.loadFlattenedPdfBytes) {
      pdfBytes = await deps.loadFlattenedPdfBytes(session.userId, parsed.data);
    }

    if (!pdfBytes || pdfBytes.byteLength === 0) {
      return c.json(
        { error: 'missing_pdf', message: 'Flattened PDF payload is required for backup' },
        400,
      );
    }

    try {
      const { accessToken } = await getValidAccessToken({
        userId: session.userId,
        clientId: deps.clientId,
        clientSecret: deps.clientSecret,
        kekVersion: deps.kekVersion,
        keys: deps.keys,
        store: deps.store,
        fetchImpl: deps.fetchImpl,
        now: deps.now,
      });

      const existingDriveFileId = deps.getNotebookBackupFileId
        ? await deps.getNotebookBackupFileId(session.userId, parsed.data.notebookId)
        : null;

      const result = await backupFlattenedPdfToDrive({
        accessToken,
        subjectPath: parsed.data.subjectPath,
        title: parsed.data.title,
        pdfBytes,
        existingDriveFileId,
        fetchImpl: deps.fetchImpl,
      });

      if (deps.saveNotebookBackupFileId) {
        await deps.saveNotebookBackupFileId(
          session.userId,
          parsed.data.notebookId,
          result.driveFileId,
        );
      }

      return c.json(result, 200);
    } catch (err) {
      return handleIntegrationError(c, err);
    }
  });

  app.post('/docs/export', async (c) => {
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

    const parsed = DocsExportRouteBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: 'validation_error', message: 'Invalid Google Docs export request', issues: parsed.error.issues },
        400,
      );
    }

    try {
      const sections: DocExportSection[] =
        parsed.data.sections ??
        (deps.loadNotebookSections
          ? await deps.loadNotebookSections(session.userId, parsed.data)
          : [{ kind: 'heading', level: 1, text: parsed.data.title }]);

      const { accessToken } = await getValidAccessToken({
        userId: session.userId,
        clientId: deps.clientId,
        clientSecret: deps.clientSecret,
        kekVersion: deps.kekVersion,
        keys: deps.keys,
        store: deps.store,
        fetchImpl: deps.fetchImpl,
        now: deps.now,
      });

      const exported = await exportNotesToGoogleDoc({
        accessToken,
        title: parsed.data.title,
        sections,
        fetchImpl: deps.fetchImpl,
      });

      return c.json(exported, 200);
    } catch (err) {
      return handleIntegrationError(c, err);
    }
  });

  app.post('/docs/import', async (c) => {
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

    const parsed = DocsImportRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: 'validation_error', message: 'Invalid Google Docs import request', issues: parsed.error.issues },
        400,
      );
    }

    try {
      const { accessToken } = await getValidAccessToken({
        userId: session.userId,
        clientId: deps.clientId,
        clientSecret: deps.clientSecret,
        kekVersion: deps.kekVersion,
        keys: deps.keys,
        store: deps.store,
        fetchImpl: deps.fetchImpl,
        now: deps.now,
      });

      const imported = await importGoogleDocToStudyPages({
        accessToken,
        googleDocId: parsed.data.googleDocId,
        templateId: parsed.data.templateId,
        fetchImpl: deps.fetchImpl,
      });

      return c.json(
        {
          ...imported,
          notebookId: parsed.data.notebookId,
          templateId: parsed.data.templateId,
        },
        200,
      );
    } catch (err) {
      return handleIntegrationError(c, err);
    }
  });

  return app;
}
