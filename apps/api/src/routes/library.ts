import { Hono } from 'hono';
import { z } from 'zod';
import {
  FolderSchema,
  NotebookSummarySchema,
  PageDescriptorSchema,
  UuidSchema,
  type Folder,
  type NotebookSummary,
  type PageDescriptor,
} from '@cianotes/shared-types';
import type { ApiEnv } from '../auth/middleware.js';

export const MAX_PAGES_PER_NOTEBOOK = 1000;

export interface LibraryPayload {
  folders: Folder[];
  notebooks: NotebookSummary[];
  pagesByNotebook: Record<string, PageDescriptor[]>;
}

export class LibraryAccessError extends Error {
  readonly code: 'forbidden' | 'not_found' | 'conflict' | 'payload_too_large';
  readonly status: 403 | 404 | 409 | 413;

  constructor(
    code: 'forbidden' | 'not_found' | 'conflict' | 'payload_too_large',
    message: string,
    status: 403 | 404 | 409 | 413,
  ) {
    super(message);
    this.name = 'LibraryAccessError';
    this.code = code;
    this.status = status;
  }
}

export interface LibraryRoutesDeps {
  getLibrary(userId: string): Promise<LibraryPayload>;
  upsertFolder(userId: string, folder: Folder): Promise<Folder>;
  upsertNotebook(userId: string, notebook: NotebookSummary): Promise<NotebookSummary>;
  saveNotebookPages(
    userId: string,
    notebookId: string,
    pages: PageDescriptor[],
  ): Promise<PageDescriptor[]>;
  deleteNotebook(userId: string, notebookId: string): Promise<boolean>;
  verifyNotebookOwnership(userId: string, notebookId: string): Promise<boolean>;
}

const SaveNotebookPagesBodySchema = z.object({
  pages: z.array(PageDescriptorSchema).max(MAX_PAGES_PER_NOTEBOOK),
});

function handleLibraryError(
  c: { json: (body: unknown, status: number) => Response },
  err: unknown,
): Response {
  if (err instanceof LibraryAccessError) {
    return c.json({ error: err.code, message: err.message }, err.status);
  }
  throw err;
}

/**
 * Library CRUD routes (`/api/library/*`).
 * Must be mounted behind explicit `requireAuth` middleware.
 */
export function createLibraryRoutes(deps: LibraryRoutesDeps): Hono<ApiEnv> {
  const app = new Hono<ApiEnv>();

  app.get('/', async (c) => {
    const session = c.get('session');
    if (!session) {
      return c.json({ error: 'unauthorized', message: 'Authentication required' }, 401);
    }

    const payload = await deps.getLibrary(session.userId);
    return c.json(payload, 200);
  });

  app.put('/folders/:id', async (c) => {
    const session = c.get('session');
    if (!session) {
      return c.json({ error: 'unauthorized', message: 'Authentication required' }, 401);
    }

    const parsedId = UuidSchema.safeParse(c.req.param('id'));
    if (!parsedId.success) {
      return c.json({ error: 'validation_error', message: 'Invalid folder ID' }, 400);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: 'invalid_json', message: 'Request body must be valid JSON' }, 400);
    }

    const parsed = FolderSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: 'validation_error',
          message: 'Invalid folder payload',
          issues: parsed.error.issues,
        },
        400,
      );
    }

    if (parsed.data.id !== parsedId.data) {
      return c.json(
        { error: 'validation_error', message: 'Folder ID in body does not match route parameter' },
        400,
      );
    }

    if (parsed.data.userId !== session.userId) {
      return c.json({ error: 'forbidden', message: 'Cross-tenant folder mutation denied' }, 403);
    }

    try {
      const folder = await deps.upsertFolder(session.userId, parsed.data);
      return c.json({ folder }, 200);
    } catch (err) {
      return handleLibraryError(c, err);
    }
  });

  app.put('/notebooks/:id', async (c) => {
    const session = c.get('session');
    if (!session) {
      return c.json({ error: 'unauthorized', message: 'Authentication required' }, 401);
    }

    const parsedId = UuidSchema.safeParse(c.req.param('id'));
    if (!parsedId.success) {
      return c.json({ error: 'validation_error', message: 'Invalid notebook ID' }, 400);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: 'invalid_json', message: 'Request body must be valid JSON' }, 400);
    }

    const parsed = NotebookSummarySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: 'validation_error',
          message: 'Invalid notebook payload',
          issues: parsed.error.issues,
        },
        400,
      );
    }

    if (parsed.data.id !== parsedId.data) {
      return c.json(
        { error: 'validation_error', message: 'Notebook ID in body does not match route parameter' },
        400,
      );
    }

    if (parsed.data.userId !== session.userId) {
      return c.json({ error: 'forbidden', message: 'Cross-tenant notebook mutation denied' }, 403);
    }

    try {
      const notebook = await deps.upsertNotebook(session.userId, parsed.data);
      return c.json({ notebook }, 200);
    } catch (err) {
      return handleLibraryError(c, err);
    }
  });

  app.put('/notebooks/:id/pages', async (c) => {
    const session = c.get('session');
    if (!session) {
      return c.json({ error: 'unauthorized', message: 'Authentication required' }, 401);
    }

    const parsedId = UuidSchema.safeParse(c.req.param('id'));
    if (!parsedId.success) {
      return c.json({ error: 'validation_error', message: 'Invalid notebook ID' }, 400);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: 'invalid_json', message: 'Request body must be valid JSON' }, 400);
    }

    const parsed = SaveNotebookPagesBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: 'validation_error',
          message: 'Invalid notebook pages payload',
          issues: parsed.error.issues,
        },
        400,
      );
    }

    const ownsNotebook = await deps.verifyNotebookOwnership(session.userId, parsedId.data);
    if (!ownsNotebook) {
      return c.json({ error: 'forbidden', message: 'Notebook ownership check failed' }, 403);
    }

    try {
      const pages = await deps.saveNotebookPages(session.userId, parsedId.data, parsed.data.pages);
      return c.json({ notebookId: parsedId.data, pages }, 200);
    } catch (err) {
      return handleLibraryError(c, err);
    }
  });

  app.delete('/notebooks/:id', async (c) => {
    const session = c.get('session');
    if (!session) {
      return c.json({ error: 'unauthorized', message: 'Authentication required' }, 401);
    }

    const parsedId = UuidSchema.safeParse(c.req.param('id'));
    if (!parsedId.success) {
      return c.json({ error: 'validation_error', message: 'Invalid notebook ID' }, 400);
    }

    const ownsNotebook = await deps.verifyNotebookOwnership(session.userId, parsedId.data);
    if (!ownsNotebook) {
      return c.json({ error: 'forbidden', message: 'Notebook ownership check failed' }, 403);
    }

    try {
      const deleted = await deps.deleteNotebook(session.userId, parsedId.data);
      return c.json({ deleted, notebookId: parsedId.data }, 200);
    } catch (err) {
      return handleLibraryError(c, err);
    }
  });

  return app;
}
