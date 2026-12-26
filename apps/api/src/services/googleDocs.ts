import crypto from 'node:crypto';
import { z } from 'zod';
import {
  PAPER_DIMENSIONS_PT,
  PaperPageDescriptorSchema,
  type PaperTemplate,
} from '@cianotes/shared-types';

export const GOOGLE_DOCS_API_BASE = 'https://docs.googleapis.com/v1/documents' as const;
const DOC_ID_RE = /^[A-Za-z0-9_-]{1,255}$/;
const MAX_BLOCKS_PER_PAGE = 8;
const MAX_CHARS_PER_PAGE = 1400;

export class GoogleDocsError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 502) {
    super(message);
    this.name = 'GoogleDocsError';
    this.code = code;
    this.status = status;
  }
}

export type DocExportSection =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'bullet'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'divider'; label?: string }
  | { kind: 'image'; imageUrl: string; widthPt?: number; heightPt?: number; caption?: string };

export type DocsBatchUpdateRequest =
  | { insertText: { location: { index: number }; text: string } }
  | {
      updateParagraphStyle: {
        range: { startIndex: number; endIndex: number };
        paragraphStyle: { namedStyleType: 'TITLE' | 'HEADING_1' | 'HEADING_2' | 'HEADING_3' | 'NORMAL_TEXT' };
        fields: 'namedStyleType';
      };
    }
  | {
      createParagraphBullets: {
        range: { startIndex: number; endIndex: number };
        bulletPreset: 'BULLET_DISC_CIRCLE_SQUARE';
      };
    }
  | {
      updateTextStyle: {
        range: { startIndex: number; endIndex: number };
        textStyle: { weightedFontFamily: { fontFamily: string } };
        fields: 'weightedFontFamily';
      };
    }
  | {
      insertInlineImage: {
        location: { index: number };
        uri: string;
        objectSize?: {
          width?: { magnitude: number; unit: 'PT' };
          height?: { magnitude: number; unit: 'PT' };
        };
      };
    };

export type ImportedDocBlock =
  | { kind: 'markdown'; markdown: string }
  | { kind: 'table'; rows: string[][]; markdown: string };

export interface ImportedStudyPage {
  page: z.infer<typeof PaperPageDescriptorSchema>;
  markdown: string;
  blocks: ImportedDocBlock[];
}

export interface DocsExportResult {
  googleDocId: string;
  documentUrl: string;
  title: string;
  requestCount: number;
}

export interface DocsImportResult {
  googleDocId: string;
  title: string;
  pages: ImportedStudyPage[];
}

const DocsCreateResponseSchema = z.object({
  documentId: z.string().min(1),
  title: z.string().optional(),
});

const DocsTextRunSchema = z.object({
  content: z.string().optional(),
});

const DocsParagraphElementSchema = z.object({
  textRun: DocsTextRunSchema.optional(),
  inlineObjectElement: z.object({ inlineObjectId: z.string().optional() }).optional(),
});

const DocsParagraphSchema = z.object({
  elements: z.array(DocsParagraphElementSchema).optional(),
  paragraphStyle: z.object({ namedStyleType: z.string().optional() }).optional(),
  bullet: z.record(z.string(), z.unknown()).optional(),
});

interface DocsStructuralElement {
  paragraph?: z.infer<typeof DocsParagraphSchema>;
  table?: {
    tableRows?: Array<{
      tableCells?: Array<{
        content?: DocsStructuralElement[];
      }>;
    }>;
  };
}

const DocsStructuralElementSchema: z.ZodType<DocsStructuralElement> = z.lazy(() =>
  z.object({
    paragraph: DocsParagraphSchema.optional(),
    table: z
      .object({
        tableRows: z
          .array(
            z.object({
              tableCells: z
                .array(
                  z.object({
                    content: z.array(DocsStructuralElementSchema).optional(),
                  }),
                )
                .optional(),
            }),
          )
          .optional(),
      })
      .optional(),
  }),
);

const DocsDocumentSchema = z.object({
  documentId: z.string().optional(),
  title: z.string().default('Imported Google Doc'),
  body: z
    .object({
      content: z.array(DocsStructuralElementSchema).default([]),
    })
    .optional(),
});

function validateGoogleDocId(docId: string): string {
  const trimmed = docId.trim();
  if (!DOC_ID_RE.test(trimmed)) {
    throw new GoogleDocsError('invalid_doc_id', 'Invalid Google Doc ID', 400);
  }
  return trimmed;
}

/** Rejects any non-HTTPS URL (http, javascript, data, file, etc.) for inline Doc image requests. */
export function assertHttpsImageUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new GoogleDocsError('invalid_image_url', `Invalid inline image URL: "${rawUrl}"`, 400);
  }
  if (parsed.protocol !== 'https:') {
    throw new GoogleDocsError(
      'insecure_image_url',
      `Inline Google Docs images must use https:// URLs (received "${parsed.protocol}")`,
      400,
    );
  }
  if (parsed.username || parsed.password) {
    throw new GoogleDocsError(
      'invalid_image_url',
      'Inline Google Docs image URLs must not contain embedded credentials',
      400,
    );
  }
  return parsed.toString();
}

/**
 * Generates structured Google Docs `:batchUpdate` requests (`insertText`, `updateParagraphStyle`,
 * `createParagraphBullets`, monospace code formatting, and https-only `insertInlineImage`).
 */
export function buildDocsBatchUpdateRequests(params: {
  title: string;
  sections: readonly DocExportSection[];
}): DocsBatchUpdateRequest[] {
  const requests: DocsBatchUpdateRequest[] = [];
  let cursor = 1;

  const insertParagraph = (text: string): { startIndex: number; endIndex: number } => {
    const line = `${text}\n`;
    const startIndex = cursor;
    requests.push({
      insertText: {
        location: { index: startIndex },
        text: line,
      },
    });
    cursor += line.length;
    return { startIndex, endIndex: cursor };
  };

  const titleRange = insertParagraph(params.title.trim() || 'CiaNotes Export');
  requests.push({
    updateParagraphStyle: {
      range: titleRange,
      paragraphStyle: { namedStyleType: 'TITLE' },
      fields: 'namedStyleType',
    },
  });

  for (const section of params.sections) {
    switch (section.kind) {
      case 'heading': {
        const range = insertParagraph(section.text);
        const styleName =
          section.level === 1 ? 'HEADING_1' : section.level === 2 ? 'HEADING_2' : 'HEADING_3';
        requests.push({
          updateParagraphStyle: {
            range,
            paragraphStyle: { namedStyleType: styleName },
            fields: 'namedStyleType',
          },
        });
        break;
      }
      case 'paragraph': {
        const range = insertParagraph(section.text);
        requests.push({
          updateParagraphStyle: {
            range,
            paragraphStyle: { namedStyleType: 'NORMAL_TEXT' },
            fields: 'namedStyleType',
          },
        });
        break;
      }
      case 'bullet': {
        const range = insertParagraph(section.text);
        requests.push({
          createParagraphBullets: {
            range,
            bulletPreset: 'BULLET_DISC_CIRCLE_SQUARE',
          },
        });
        break;
      }
      case 'code': {
        const range = insertParagraph(section.text);
        requests.push({
          updateTextStyle: {
            range: { startIndex: range.startIndex, endIndex: Math.max(range.startIndex + 1, range.endIndex - 1) },
            textStyle: { weightedFontFamily: { fontFamily: 'Courier New' } },
            fields: 'weightedFontFamily',
          },
        });
        break;
      }
      case 'divider': {
        const label = section.label?.trim();
        insertParagraph(label ? `--- ${label} ---` : '---');
        break;
      }
      case 'image': {
        const safeUri = assertHttpsImageUrl(section.imageUrl);
        const objectSize =
          section.widthPt || section.heightPt
            ? {
                ...(section.widthPt ? { width: { magnitude: section.widthPt, unit: 'PT' as const } } : {}),
                ...(section.heightPt
                  ? { height: { magnitude: section.heightPt, unit: 'PT' as const } }
                  : {}),
              }
            : undefined;
        requests.push({
          insertInlineImage: {
            location: { index: cursor },
            uri: safeUri,
            ...(objectSize ? { objectSize } : {}),
          },
        });
        cursor += 1;
        insertParagraph(section.caption ? section.caption : '');
        break;
      }
    }
  }

  return requests;
}

/** Creates a Google Doc and populates it via structured `:batchUpdate`. */
export async function exportNotesToGoogleDoc(params: {
  accessToken: string;
  title: string;
  sections: readonly DocExportSection[];
  fetchImpl?: typeof fetch;
}): Promise<DocsExportResult> {
  // Validate all section constraints (including https-only images) before creating a remote doc.
  const requests = buildDocsBatchUpdateRequests({
    title: params.title,
    sections: params.sections,
  });

  const fetchFn = params.fetchImpl ?? fetch;
  const authHeaders = {
    Authorization: `Bearer ${params.accessToken}`,
    'Content-Type': 'application/json',
  };

  const createRes = await fetchFn(GOOGLE_DOCS_API_BASE, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ title: params.title.trim() || 'CiaNotes Export' }),
  });

  if (!createRes.ok) {
    throw new GoogleDocsError(
      'docs_create_failed',
      `Failed to create Google Doc (${createRes.status})`,
      502,
    );
  }

  const created = DocsCreateResponseSchema.safeParse(await createRes.json());
  if (!created.success) {
    throw new GoogleDocsError('docs_invalid_response', 'Invalid Google Docs create response', 502);
  }

  const documentId = created.data.documentId;
  if (requests.length > 0) {
    const updateRes = await fetchFn(
      `${GOOGLE_DOCS_API_BASE}/${encodeURIComponent(documentId)}:batchUpdate`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ requests }),
      },
    );

    if (!updateRes.ok) {
      throw new GoogleDocsError(
        'docs_batch_update_failed',
        `Google Docs batchUpdate failed (${updateRes.status})`,
        502,
      );
    }
  }

  return {
    googleDocId: documentId,
    documentUrl: `https://docs.google.com/document/d/${encodeURIComponent(documentId)}/edit`,
    title: created.data.title ?? params.title,
    requestCount: requests.length,
  };
}

function extractParagraphText(paragraph: z.infer<typeof DocsParagraphSchema>): string {
  const parts: string[] = [];
  for (const el of paragraph.elements ?? []) {
    if (el.textRun?.content) {
      parts.push(el.textRun.content);
    } else if (el.inlineObjectElement) {
      parts.push('[Embedded figure]');
    }
  }
  return parts.join('').replace(/\r?\n$/, '').trim();
}

function formatTableAsMarkdown(rows: string[][]): string {
  if (rows.length === 0) return '';
  const colCount = rows.reduce((max, row) => Math.max(max, row.length), 0);
  if (colCount === 0) return '';

  const normalizeRow = (row: string[]) =>
    Array.from({ length: colCount }, (_, i) => (row[i] ?? '').replace(/\|/g, '\\|').trim());

  const header = normalizeRow(rows[0] ?? []);
  const separator = Array.from({ length: colCount }, () => '---');
  const body = rows.slice(1).map((r) => `| ${normalizeRow(r).join(' | ')} |`);
  return [`| ${header.join(' | ')} |`, `| ${separator.join(' | ')} |`, ...body].join('\n');
}

function buildAlphanumericIndex(position: number): string {
  return `g${position.toString(36).padStart(4, '0')}`;
}

function parseDocBlocks(content: readonly DocsStructuralElement[]): ImportedDocBlock[] {
  const blocks: ImportedDocBlock[] = [];

  for (const item of content) {
    if (item.paragraph) {
      const text = extractParagraphText(item.paragraph);
      if (!text) continue;
      const style = item.paragraph.paragraphStyle?.namedStyleType ?? 'NORMAL_TEXT';

      if (style === 'TITLE' || style === 'HEADING_1') {
        blocks.push({ kind: 'markdown', markdown: `# ${text}` });
      } else if (style === 'HEADING_2') {
        blocks.push({ kind: 'markdown', markdown: `## ${text}` });
      } else if (style === 'HEADING_3' || style === 'HEADING_4') {
        blocks.push({ kind: 'markdown', markdown: `### ${text}` });
      } else if (item.paragraph.bullet) {
        blocks.push({ kind: 'markdown', markdown: `- ${text}` });
      } else {
        blocks.push({ kind: 'markdown', markdown: text });
      }
      continue;
    }

    if (item.table) {
      const rows: string[][] = [];
      for (const row of item.table.tableRows ?? []) {
        const parsedRow: string[] = [];
        for (const cell of row.tableCells ?? []) {
          const cellTexts: string[] = [];
          for (const cellEl of cell.content ?? []) {
            if (cellEl.paragraph) {
              const t = extractParagraphText(cellEl.paragraph);
              if (t) cellTexts.push(t);
            }
          }
          parsedRow.push(cellTexts.join(' '));
        }
        if (parsedRow.length > 0) rows.push(parsedRow);
      }
      if (rows.length > 0) {
        blocks.push({
          kind: 'table',
          rows,
          markdown: formatTableAsMarkdown(rows),
        });
      }
    }
  }

  return blocks;
}

/**
 * Fetches a Google Doc (`GET /v1/documents/{docId}`) and paginates headings, paragraphs,
 * bullets, and tables into CiaNotes `paper` pages ready for annotation.
 */
export async function importGoogleDocToStudyPages(params: {
  accessToken: string;
  googleDocId: string;
  templateId: PaperTemplate;
  fetchImpl?: typeof fetch;
}): Promise<DocsImportResult> {
  const docId = validateGoogleDocId(params.googleDocId);
  const fetchFn = params.fetchImpl ?? fetch;

  const response = await fetchFn(`${GOOGLE_DOCS_API_BASE}/${encodeURIComponent(docId)}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${params.accessToken}` },
  });

  if (!response.ok) {
    throw new GoogleDocsError(
      'docs_fetch_failed',
      `Failed to fetch Google Doc (${response.status})`,
      response.status === 404 ? 404 : 502,
    );
  }

  const parsedDoc = DocsDocumentSchema.safeParse(await response.json());
  if (!parsedDoc.success) {
    throw new GoogleDocsError('docs_invalid_response', 'Invalid Google Doc payload', 502);
  }

  const blocks = parseDocBlocks(parsedDoc.data.body?.content ?? []);
  const groups: ImportedDocBlock[][] = [];
  let current: ImportedDocBlock[] = [];
  let currentChars = 0;

  for (const block of blocks) {
    const blockLen = block.markdown.length;
    const isMajorHeading = block.kind === 'markdown' && block.markdown.startsWith('# ');
    const exceedsPage =
      current.length > 0 &&
      (current.length >= MAX_BLOCKS_PER_PAGE ||
        currentChars + blockLen > MAX_CHARS_PER_PAGE ||
        (isMajorHeading && current.length >= 2));

    if (exceedsPage) {
      groups.push(current);
      current = [];
      currentChars = 0;
    }

    current.push(block);
    currentChars += blockLen;
  }

  if (current.length > 0) {
    groups.push(current);
  }

  if (groups.length === 0) {
    groups.push([{ kind: 'markdown', markdown: `# ${parsedDoc.data.title}` }]);
  }

  const dims = PAPER_DIMENSIONS_PT.A4;
  const pages: ImportedStudyPage[] = groups.map((group, idx) => {
    const page: z.infer<typeof PaperPageDescriptorSchema> = PaperPageDescriptorSchema.parse({
      pageId: crypto.randomUUID(),
      kind: 'paper',
      index: buildAlphanumericIndex(idx),
      templateId: params.templateId,
      paperStock: 'muji-ivory',
      grainIntensity: 'subtle',
      widthPt: dims.w,
      heightPt: dims.h,
      bookmarked: false,
      hasAnnotations: false,
      thumbRev: 0,
    });
    return {
      page,
      markdown: group.map((b) => b.markdown).join('\n\n'),
      blocks: group,
    };
  });

  return {
    googleDocId: docId,
    title: parsedDoc.data.title,
    pages,
  };
}
