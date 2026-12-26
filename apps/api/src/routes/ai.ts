import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import {
  AiAskNotebookRequestSchema,
  AiExplainRequestSchema,
  AiStudyPrepRequestSchema,
  AiTranscribeRequestSchema,
} from '@cianotes/shared-types';
import type { ApiEnv } from '../auth/middleware.js';
import {
  AiLimitError,
  AiServiceError,
  type GeminiStudyService,
} from '../services/geminiStudy.js';

export interface AiRoutesDeps {
  service: GeminiStudyService;
}

function handleAiError(
  c: {
    header: (name: string, value: string) => void;
    json: (body: unknown, status: number) => Response;
  },
  err: unknown,
): Response {
  if (err instanceof AiLimitError) {
    c.header('Retry-After', String(err.retryAfterSec));
    return c.json(
      { error: err.code, message: err.message, retryAfterSec: err.retryAfterSec },
      429,
    );
  }
  if (err instanceof AiServiceError) {
    return c.json({ error: err.code, message: err.message }, err.status);
  }
  throw err;
}

/**
 * Server-only Gemini study proxy routes (`/api/ai/*`).
 * Must be mounted behind explicit `requireAuth` middleware.
 */
export function createAiRoutes(deps: AiRoutesDeps): Hono<ApiEnv> {
  const app = new Hono<ApiEnv>();

  app.post('/transcribe', async (c) => {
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

    const parsed = AiTranscribeRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: 'validation_error', message: 'Invalid transcribe payload', issues: parsed.error.issues },
        400,
      );
    }

    try {
      const result = await deps.service.transcribeLasso(session.userId, parsed.data);
      return c.json(result, 200);
    } catch (err) {
      return handleAiError(c, err);
    }
  });

  app.post('/explain', async (c) => {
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

    const parsed = AiExplainRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: 'validation_error', message: 'Invalid explain payload', issues: parsed.error.issues },
        400,
      );
    }

    const generator = deps.service.explainLassoStream(session.userId, parsed.data);
    let firstResult: IteratorResult<Awaited<ReturnType<typeof generator.next>>['value']>;
    try {
      // Pull first event before opening SSE so rate/quota rejections return HTTP 429 cleanly.
      firstResult = await generator.next();
    } catch (err) {
      return handleAiError(c, err);
    }

    return streamSSE(c, async (stream) => {
      if (!firstResult.done) {
        await stream.writeSSE({
          event: firstResult.value.type,
          data: JSON.stringify(firstResult.value),
        });
      }
      for await (const event of generator) {
        await stream.writeSSE({
          event: event.type,
          data: JSON.stringify(event),
        });
      }
    });
  });

  app.post('/study-prep', async (c) => {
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

    const parsed = AiStudyPrepRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: 'validation_error', message: 'Invalid study-prep payload', issues: parsed.error.issues },
        400,
      );
    }

    try {
      const result = await deps.service.generateStudyPrep(session.userId, parsed.data);
      return c.json(result, 200);
    } catch (err) {
      return handleAiError(c, err);
    }
  });

  app.post('/ask-notebook', async (c) => {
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

    const parsed = AiAskNotebookRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: 'validation_error', message: 'Invalid ask-notebook payload', issues: parsed.error.issues },
        400,
      );
    }

    const generator = deps.service.askNotebookStream(session.userId, parsed.data);
    let firstResult: IteratorResult<Awaited<ReturnType<typeof generator.next>>['value']>;
    try {
      firstResult = await generator.next();
    } catch (err) {
      return handleAiError(c, err);
    }

    return streamSSE(c, async (stream) => {
      if (!firstResult.done) {
        await stream.writeSSE({
          event: firstResult.value.type,
          data: JSON.stringify(firstResult.value),
        });
      }
      for await (const event of generator) {
        await stream.writeSSE({
          event: event.type,
          data: JSON.stringify(event),
        });
      }
    });
  });

  return app;
}
