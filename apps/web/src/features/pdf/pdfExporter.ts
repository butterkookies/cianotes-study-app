import {
  buildStrokeOutline,
  filterVisibleElements,
  outlineToQuadraticSvgPath,
} from '@cianotes/canvas-engine';
import { exportFlattenedPdf, type ExportPageSpec } from '@cianotes/pdf-engine';
import type {
  InkStrokeElement,
  MarkdownTextBoxElement,
  PageDescriptor,
  StickyNoteElement,
} from '@cianotes/shared-types';
import {
  decodeStrokeToSamples,
  type WorkspaceElementsByPage,
} from '../workspace/workspaceTypes.js';

export interface ExportNotebookPdfParams {
  title: string;
  pages: readonly PageDescriptor[];
  elementsByPage: WorkspaceElementsByPage;
  loadSourcePdfBytes?: (sha256: string) => Promise<Uint8Array | null>;
}

/**
 * Flattens notebook pages and annotations into PDF bytes via client-side `@cantoo/pdf-lib`.
 * Loads real source PDFs when available and falls back to paper placeholders for demo slides.
 */
export async function exportNotebookToPdfBytes({
  title,
  pages,
  elementsByPage,
  loadSourcePdfBytes,
}: ExportNotebookPdfParams): Promise<Uint8Array> {
  const sourcePdfs: Record<string, Uint8Array> = {};

  if (loadSourcePdfBytes) {
    const uniqueShas = new Set<string>();
    for (const p of pages) {
      if (p.kind === 'pdf') uniqueShas.add(p.sourceAssetId);
    }
    await Promise.all(
      [...uniqueShas].map(async (sha) => {
        try {
          const bytes = await loadSourcePdfBytes(sha);
          if (bytes) {
            sourcePdfs[sha] = bytes;
          }
        } catch {
          // Leave missing source PDFs to fallback paper rendering.
        }
      }),
    );
  }

  const exportPages: ExportPageSpec[] = pages.map((p, idx) => {
    const visible = filterVisibleElements(elementsByPage[p.pageId] ?? []);
    const highlighters = visible
      .filter(
        (el): el is InkStrokeElement =>
          el.type === 'stroke' && el.brush === 'chisel-highlighter' && el.parentId === null,
      )
      .map((s) => ({
        svgPathPt: outlineToQuadraticSvgPath(
          buildStrokeOutline(s.brush, decodeStrokeToSamples(s), s.sizePt, {
            nibAngleRad: s.nibAngleRad,
          }),
        ),
        colorToken: s.colorToken,
      }))
      .filter((s) => s.svgPathPt.length > 0);
    const penPaths = visible
      .filter(
        (el): el is InkStrokeElement =>
          el.type === 'stroke' && el.brush !== 'chisel-highlighter' && el.parentId === null,
      )
      .map((s) => ({
        svgPathPt: outlineToQuadraticSvgPath(
          buildStrokeOutline(s.brush, decodeStrokeToSamples(s), s.sizePt),
        ),
        colorToken: s.colorToken,
      }))
      .filter((s) => s.svgPathPt.length > 0);
    const textBoxes = visible
      .filter((el): el is MarkdownTextBoxElement => el.type === 'markdown')
      .map((m) => ({
        text: m.markdown.replace(/[#*`]/g, ''),
        bbox: { x: m.xPt, y: m.yPt, w: m.widthPt, h: m.heightPt },
        fontSizePt: m.fontSizePt,
      }));
    const stickyNotes = visible
      .filter((el): el is StickyNoteElement => el.type === 'sticky')
      .map((st) => ({
        id: st.id,
        title: st.title,
        body: st.markdown,
        bbox: { x: st.xPt, y: st.yPt, w: st.widthPt, h: st.heightPt },
      }));

    if (p.kind === 'pdf' && sourcePdfs[p.sourceAssetId]) {
      return {
        kind: 'pdf',
        pageId: p.pageId,
        sourceAssetId: p.sourceAssetId,
        sourcePageIndex: p.sourcePageIndex,
        pdfRotationDelta: p.pdfRotationDelta,
        annotations: {
          highlighters,
          penPaths,
          textBoxes,
          stickyNotes,
        },
      };
    }

    return {
      kind: 'paper',
      pageId: p.pageId,
      widthPt: p.kind === 'infinite' ? 595.28 : p.widthPt,
      heightPt: p.kind === 'infinite' ? 841.89 : p.heightPt,
      templateId: p.kind === 'pdf' ? 'blank' : p.templateId,
      annotations: {
        highlighters,
        penPaths,
        textBoxes:
          p.kind === 'pdf'
            ? [
                {
                  text: `PDF Slide ${p.sourcePageIndex + 1} (Page ${idx + 1})`,
                  bbox: { x: 40, y: 40, w: 320, h: 28 },
                  fontSizePt: 12,
                },
                ...textBoxes,
              ]
            : textBoxes,
        stickyNotes,
      },
    };
  });

  return exportFlattenedPdf({
    pages: exportPages,
    sourcePdfs,
    stickyNoteMode: 'inline-expanded',
    title,
  });
}
