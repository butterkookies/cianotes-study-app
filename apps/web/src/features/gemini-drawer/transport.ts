import {
  AiStreamEventSchema,
  AiStudyPrepResponseSchema,
  AiTranscribeResponseSchema,
  type AiAskNotebookRequest,
  type AiCitation,
  type AiExplainRequest,
  type AiStreamEvent,
  type AiStudyPrepRequest,
  type AiStudyPrepResponse,
  type AiTranscribeRequest,
  type AiTranscribeResponse,
  type PageDescriptor,
} from '@cianotes/shared-types';

export interface GeminiDrawerTransport {
  readonly mode: 'http' | 'demo';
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

/**
 * Local offline-safe demo transport returning grounded academic output with KaTeX math,
 * candidate review cards, and clickable `[p. N]` citations when no backend API is attached.
 */
export function createDemoGeminiTransport(
  contextHint?: { notebookTitle?: string },
): GeminiDrawerTransport {
  const title = contextHint?.notebookTitle?.trim() || '';
  const isMathContext = !title || /math|linear|algebra|calc|phys|stat|geom/i.test(title);
  const topicPrefix = title ? `For **${title}**, ` : '';

  return {
    mode: 'demo',

    async transcribe(request: AiTranscribeRequest): Promise<AiTranscribeResponse> {
      const hint = request.slideVocabularyContext.trim();
      const note = hint ? `\n\nContext terms noted: ${hint.slice(0, 120)}` : '';
      if (!isMathContext) {
        return {
          markdown: [
            '### Transcribed Selection',
            '',
            `${topicPrefix}key concepts captured from your handwritten selection:`,
            '',
            '$$\\Delta G = \\Delta G^{\\circ\\prime} + RT \\ln Q$$',
            '',
            `- Review primary definitions and mechanism steps.${note}`,
          ].join('\n'),
          containsMath: true,
        };
      }
      return {
        markdown: [
          '### Transcribed Selection',
          '',
          'Eigenvalue equation for a linear operator $A$:',
          '',
          '$$A v = \\lambda v \\implies \\det(A - \\lambda I) = 0$$',
          '',
          '- Check non-trivial kernel condition $v \\neq 0$.',
          `- Verify trace identity $\\operatorname{tr}(A) = \\sum_i \\lambda_i$.${note}`,
        ].join('\n'),
        containsMath: true,
      };
    },

    async *explainStream(request: AiExplainRequest): AsyncIterable<AiStreamEvent> {
      const chunks = !isMathContext
        ? request.deepDerivation
          ? [
              '### Deep Derivation\n\n',
              `${topicPrefix}break the concept into ordered steps:\n\n`,
              '1. Identify the starting state and boundary conditions.\n',
              '2. Track the governing relation $\\Delta G = \\Delta G^{\\circ\\prime} + RT \\ln Q$.\n',
              '3. Connect the result back to your annotated margin notes.',
            ]
          : [
              '### Concise Explanation\n\n',
              `${topicPrefix}the selected region summarizes the core relationship using $\\Delta G = \\Delta G^{\\circ\\prime} + RT \\ln Q$.\n\n`,
              'Compare the sign and units against your lecture notes.',
            ]
        : request.deepDerivation
          ? [
              '### Deep Derivation\n\n',
              '1. Start from $A v = \\lambda v$ with $v \\neq 0$.\n',
              '2. Move terms together: $(A - \\lambda I)v = 0$.\n',
              '3. A non-zero vector lies in $\\ker(A - \\lambda I)$ if and only if the matrix is singular:\n\n',
              '$$\\det(A - \\lambda I) = 0$$\n\n',
              '4. Expand the characteristic polynomial $p(\\lambda)$ to solve for eigenvalues, then back-substitute to compute each eigenspace.',
            ]
          : [
              '### Concise Explanation\n\n',
              'The lassoed relation states that vector $v$ keeps its direction under $A$, scaled by $\\lambda$.\n\n',
              'Solve $\\det(A - \\lambda I) = 0$ first, then find null-space vectors for each root.',
            ];

      for (const text of chunks) {
        yield { type: 'delta', text };
      }
      yield {
        type: 'done',
        inputTokens: request.deepDerivation ? 620 : 380,
        outputTokens: request.deepDerivation ? 240 : 110,
      };
    },

    async studyPrep(request: AiStudyPrepRequest): Promise<AiStudyPrepResponse> {
      const firstPageId = request.pageIds[0] ?? null;
      const secondPageId = request.pageIds[1] ?? firstPageId;
      const candidates = (!isMathContext
        ? [
            {
              sourcePageId: firstPageId,
              cardType: 'formula' as const,
              frontMarkdown: `In **${title}**, state the core quantitative relation introduced in your notes.`,
              backMarkdown: '$$\\Delta G = \\Delta G^{\\circ\\prime} + RT \\ln Q$$',
              tags: ['study-prep', 'core-relation'],
            },
            {
              sourcePageId: secondPageId,
              cardType: 'qa' as const,
              frontMarkdown: `Which mechanism or condition links page 1 and page 2 of **${title}**?`,
              backMarkdown: 'Compare the primary pathway inputs, constraints, and driving gradient highlighted in your margin notes.',
              tags: ['definition'],
            },
            {
              sourcePageId: firstPageId,
              cardType: 'cloze' as const,
              frontMarkdown: `Review the primary summary term for **${title}**: {{equilibrium}} shifts with concentration ratio $Q$.`,
              backMarkdown: 'Compare $Q$ against $K_{\\mathrm{eq}}$ to predict direction.',
              tags: ['summary'],
            },
          ]
        : [
            {
              sourcePageId: firstPageId,
              cardType: 'formula' as const,
              frontMarkdown: 'Write the characteristic equation used to find eigenvalues of matrix $A$.',
              backMarkdown: '$$\\det(A - \\lambda I) = 0$$',
              tags: ['linear-algebra', 'eigenvalues'],
            },
            {
              sourcePageId: secondPageId,
              cardType: 'qa' as const,
              frontMarkdown: 'Why must $v \\neq 0$ in the eigenvector definition $A v = \\lambda v$?',
              backMarkdown: 'The zero vector trivially satisfies $A 0 = \\lambda 0$ for every scalar $\\lambda$, carrying no directional information.',
              tags: ['definition'],
            },
            {
              sourcePageId: firstPageId,
              cardType: 'cloze' as const,
              frontMarkdown: 'The sum of all eigenvalues of $A$ (counted with multiplicity) equals the {{trace}} of $A$.',
              backMarkdown: '$$\\sum_{i=1}^{n} \\lambda_i = \\operatorname{tr}(A)$$',
              tags: ['invariant'],
            },
          ]
      ).slice(0, request.maxCards);

      return {
        summaryMarkdown: [
          '### Study Prep Summary',
          '',
          `- Reviewed **${request.pageIds.length}** selected page(s)${title ? ` in **${title}**` : ''}.`,
          isMathContext
            ? '- Focus on characteristic polynomials $\\det(A - \\lambda I) = 0$ and null-space bases.'
            : '- Focus on core mechanisms, definitions, and annotated diagrams.',
          '- Verify invariants using trace and determinant checks.',
        ].join('\n'),
        candidateCards: candidates,
      };
    },

    async *askNotebookStream(
      request: AiAskNotebookRequest,
      pagesContext: readonly PageDescriptor[] = [],
    ): AsyncIterable<AiStreamEvent> {
      const firstPage = pagesContext[0];
      const secondPage = pagesContext[1] ?? firstPage;
      const cite1Num = firstPage ? 1 : 1;
      const cite2Num = pagesContext.length >= 2 ? 2 : cite1Num;

      const citations: AiCitation[] = [];
      if (firstPage) {
        citations.push({
          pageId: firstPage.pageId,
          pageNumber: cite1Num,
          excerpt: 'Primary definition and worked example for the topic.',
        });
      }
      if (secondPage && secondPage.pageId !== firstPage?.pageId) {
        citations.push({
          pageId: secondPage.pageId,
          pageNumber: cite2Num,
          excerpt: 'Follow-up notes and practice derivation.',
        });
      }

      const keyNote = isMathContext
        ? 'Key invariant: $\\det(A) = \\prod_i \\lambda_i$.'
        : 'Key relation: $\\Delta G = \\Delta G^{\\circ\\prime} + RT \\ln Q$.';

      const answer = firstPage
        ? secondPage && secondPage.pageId !== firstPage.pageId
          ? `${topicPrefix}based on your notebook for "${request.question}", start with the core definition on [p. ${cite1Num}] and follow the derivation steps on [p. ${cite2Num}]. ${keyNote}`
          : `${topicPrefix}based on your notebook for "${request.question}", review the worked notes on [p. ${cite1Num}]. ${keyNote}`
        : `Demo preview response for "${request.question}". Open or add notebook pages to attach exact page citations.`;

      yield { type: 'delta', text: answer };
      for (const citation of citations) {
        yield { type: 'citation', citation };
      }
      yield { type: 'done', inputTokens: 420, outputTokens: 130 };
    },
  };
}
