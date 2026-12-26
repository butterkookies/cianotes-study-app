import {
  TextLayer,
  type PDFPageProxy,
  type PageViewport,
} from 'pdfjs-dist';
import type { TextContent } from 'pdfjs-dist/types/src/display/api.js';

export type TextLayerToolMode = 'draw' | 'text-select' | 'alt-hold';

/**
 * Gates `TextLayer` pointer interception so stylus/pen drawing never triggers
 * accidental browser text selection bars.
 */
export function getTextLayerPointerEvents(
  toolMode: TextLayerToolMode,
): 'none' | 'auto' {
  return toolMode === 'draw' ? 'none' : 'auto';
}

export interface PdfTextItemLike {
  readonly str?: string;
  readonly hasEOL?: boolean;
}

/**
 * Extracts normalized plain text from `pdf.js` `TextContent.items` for local
 * full-text search indexing and `Ask Notebook` context extraction.
 */
export function extractPlainTextFromItems(
  items: readonly PdfTextItemLike[],
): string {
  let output = '';

  for (const item of items) {
    if (typeof item.str !== 'string') {
      continue;
    }

    if (item.str.length > 0) {
      if (output.length > 0 && !/\s$/.test(output) && !/^\s/.test(item.str)) {
        output += ' ';
      }
      output += item.str;
    }

    if (item.hasEOL && output.length > 0 && !output.endsWith('\n')) {
      output += '\n';
    }
  }

  return output.trim();
}

export interface RenderSafeTextLayerParams {
  readonly page: PDFPageProxy;
  readonly container: HTMLElement;
  readonly viewport: PageViewport;
  readonly toolMode?: TextLayerToolMode;
  readonly textContentSource?: ReadableStream | TextContent;
}

/**
 * Renders a `pdf.js` selectable `TextLayer` over a page container with
 * tool-gated `pointer-events` (`'none'` while drawing).
 */
export async function renderSafeTextLayer(
  params: RenderSafeTextLayerParams,
): Promise<TextLayer> {
  const mode = params.toolMode ?? 'draw';
  params.container.style.pointerEvents = getTextLayerPointerEvents(mode);

  const textContentSource =
    params.textContentSource ??
    params.page.streamTextContent({ includeMarkedContent: false });

  const textLayer = new TextLayer({
    textContentSource,
    container: params.container,
    viewport: params.viewport,
  });

  await textLayer.render();
  return textLayer;
}
