import {
  AiStreamEventSchema,
  AiStudyPrepResponseSchema,
  AiTranscribeResponseSchema,
  type AiAskNotebookRequest,
  type AiExplainRequest,
  type AiStreamEvent,
  type AiStudyPrepRequest,
  type AiStudyPrepResponse,
  type AiTranscribeRequest,
  type AiTranscribeResponse,
  type PageDescriptor,
} from '@cianotes/shared-types';

export interface GeminiDrawerTransport {
  readonly mode: 'http';
  transcribe(request: AiTranscribeRequest): Promise<AiTranscribeResponse>;
  explainStream(request: AiExplainRequest): AsyncIterable<AiStreamEvent>;
  studyPrep(request: AiStudyPrepRequest): Promise<AiStudyPrepResponse>;
  askNotebookStream(
    request: AiAskNotebookRequest,
    pagesContext?: readonly PageDescriptor[],
  ): AsyncIterable<AiStreamEvent>;
}

export class TransportError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = 'TransportError';
    this.code = code;
    this.status = status;
  }
}

async function readErrorMessage(response: Response): Promise<TransportError> {
  try {
    const body = (await response.json()) as { error?: string; message?: string };
    return new TransportError(
      body.error ?? `http_${response.status}`,
      body.message ?? `Request failed with status ${response.status}`,
      response.status,
    );
  } catch {
    return new TransportError(
      `http_${response.status}`,
      `Request failed with status ${response.status}`,
      response.status,
    );
  }
}

/**
 * Parses an SSE byte stream into validated `AiStreamEvent` payloads.
 */
export async function* parseSseAiStream(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<AiStreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  const parseBlock = (block: string): AiStreamEvent | null => {
    const dataLines: string[] = [];
    for (const rawLine of block.split(/\r?\n/)) {
      if (rawLine.startsWith('data:')) {
        dataLines.push(rawLine.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) return null;
    const rawJson = dataLines.join('\n');
    try {
      const parsed = AiStreamEventSchema.safeParse(JSON.parse(rawJson));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let sepIdx = buffer.indexOf('\n\n');
      while (sepIdx !== -1) {
        const block = buffer.slice(0, sepIdx);
        buffer = buffer.slice(sepIdx + 2);
        const event = parseBlock(block);
        if (event) yield event;
        sepIdx = buffer.indexOf('\n\n');
      }
    }

    const tail = buffer + decoder.decode();
    if (tail.trim()) {
      const event = parseBlock(tail);
      if (event) yield event;
    }
  } finally {
    reader.releaseLock();
  }
}

export function createHttpGeminiTransport(
  baseUrl = '',
  fetchImpl: typeof fetch = fetch,
): GeminiDrawerTransport {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const endpoint = (path: string) => `${normalizedBase}${path}`;

  return {
    mode: 'http',

    async transcribe(request: AiTranscribeRequest): Promise<AiTranscribeResponse> {
      const response = await fetchImpl(endpoint('/api/ai/transcribe'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(request),
      });
      if (!response.ok) throw await readErrorMessage(response);
      return AiTranscribeResponseSchema.parse(await response.json());
    },

    async *explainStream(request: AiExplainRequest): AsyncIterable<AiStreamEvent> {
      const response = await fetchImpl(endpoint('/api/ai/explain'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        credentials: 'include',
        body: JSON.stringify(request),
      });
      if (!response.ok) throw await readErrorMessage(response);
      if (!response.body) {
        throw new TransportError('missing_stream', 'API returned an empty SSE response', 502);
      }
      yield* parseSseAiStream(response.body);
    },

    async studyPrep(request: AiStudyPrepRequest): Promise<AiStudyPrepResponse> {
      const response = await fetchImpl(endpoint('/api/ai/study-prep'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(request),
      });
      if (!response.ok) throw await readErrorMessage(response);
      return AiStudyPrepResponseSchema.parse(await response.json());
    },

    async *askNotebookStream(request: AiAskNotebookRequest): AsyncIterable<AiStreamEvent> {
      const response = await fetchImpl(endpoint('/api/ai/ask-notebook'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        credentials: 'include',
        body: JSON.stringify(request),
      });
      if (!response.ok) throw await readErrorMessage(response);
      if (!response.body) {
        throw new TransportError('missing_stream', 'API returned an empty SSE response', 502);
      }
      yield* parseSseAiStream(response.body);
    },
  };
}
