import React, { useEffect, useRef, useState } from 'react';
import {
  SMART_NIGHT_COLORS,
  buildSafeRenderParams,
  openSafePdfDocument,
} from '@cianotes/pdf-engine';
import type { PageDescriptor, SlideNightMode } from '@cianotes/shared-types';

type PdfPageDescriptor = Extract<PageDescriptor, { kind: 'pdf' }>;
type PdfDocProxy = Awaited<ReturnType<typeof openSafePdfDocument>['promise']>;

const docPromiseCache = new Map<string, Promise<PdfDocProxy | null>>();

function loadCachedPdfDocument(
  sourceAssetId: string,
  loadSourcePdfBytes: (sha256: string) => Promise<Uint8Array | null>,
): Promise<PdfDocProxy | null> {
  const existing = docPromiseCache.get(sourceAssetId);
  if (existing) {
    return existing;
  }

  const pending = (async (): Promise<PdfDocProxy | null> => {
    try {
      const bytes = await loadSourcePdfBytes(sourceAssetId);
      if (!bytes) {
        docPromiseCache.delete(sourceAssetId);
        return null;
      }
      const task = openSafePdfDocument(bytes.slice());
      return await task.promise;
    } catch {
      docPromiseCache.delete(sourceAssetId);
      return null;
    }
  })();

  docPromiseCache.set(sourceAssetId, pending);
  return pending;
}

export interface PdfCanvasUnderlayProps {
  page: PdfPageDescriptor;
  notebookTitle: string;
  zoom: number;
  slideNightMode: SlideNightMode;
  themeMode: 'light' | 'night';
  loadSourcePdfBytes?: (sha256: string) => Promise<Uint8Array | null>;
}

/**
 * Layer 1 hardened pdf.js canvas underlay with cached per-asset document proxies,
 * Smart Night Slide color remapping, and calm fallback card when binary bytes are absent.
 */
export function PdfCanvasUnderlay({
  page,
  notebookTitle,
  zoom,
  slideNightMode,
  themeMode,
  loadSourcePdfBytes,
}: PdfCanvasUnderlayProps): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [rendered, setRendered] = useState(false);

  const effectiveNightPaper = themeMode === 'night' && slideNightMode === 'smart-night';

  useEffect(() => {
    if (!loadSourcePdfBytes) {
      setRendered(false);
      return;
    }

    let cancelled = false;
    let activeRenderTask: { promise: Promise<void>; cancel: () => void } | null = null;

    const renderPage = async () => {
      const doc = await loadCachedPdfDocument(page.sourceAssetId, loadSourcePdfBytes);
      if (cancelled || !doc) {
        if (!cancelled) setRendered(false);
        return;
      }

      const canvas = canvasRef.current;
      if (!canvas) return;

      try {
        const pdfPage = await doc.getPage(page.sourcePageIndex + 1);
        if (cancelled) return;

        const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
        const rotation = ((pdfPage.rotate || 0) + page.pdfRotationDelta) % 360;
        const viewport = pdfPage.getViewport({ scale: zoom * dpr, rotation });

        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));

        const renderParams = buildSafeRenderParams({
          canvas,
          viewport,
          slideNightMode: effectiveNightPaper ? 'smart-night' : 'daylight-preview',
        });

        const task = pdfPage.render(renderParams);
        activeRenderTask = task;
        await task.promise;
        if (!cancelled) {
          setRendered(true);
        }
      } catch (err) {
        const name = err && typeof err === 'object' && 'name' in err ? String(err.name) : '';
        if (name === 'RenderingCancelledException' || cancelled) {
          return;
        }
        setRendered(false);
      }
    };

    void renderPage();

    return () => {
      cancelled = true;
      try {
        activeRenderTask?.cancel();
      } catch {
        // Ignore cancellation race.
      }
    };
  }, [
    page.sourceAssetId,
    page.sourcePageIndex,
    page.pdfRotationDelta,
    zoom,
    effectiveNightPaper,
    loadSourcePdfBytes,
  ]);

  return (
    <div
      data-testid={`pdf-underlay-${page.pageId}`}
      data-night-mode={slideNightMode}
      style={{
        position: 'absolute',
        inset: 0,
        backgroundColor: effectiveNightPaper ? SMART_NIGHT_COLORS.background : '#FAF9F6',
        color: effectiveNightPaper ? SMART_NIGHT_COLORS.foreground : '#23211E',
      }}
    >
      <canvas
        ref={canvasRef}
        style={{
          width: '100%',
          height: '100%',
          display: rendered ? 'block' : 'none',
        }}
      />

      {!rendered && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            padding: 28 * zoom,
            display: 'flex',
            flexDirection: 'column',
            gap: 10 * zoom,
            boxSizing: 'border-box',
          }}
        >
          <div
            style={{
              borderBottom: `1px solid ${effectiveNightPaper ? '#3B3730' : '#DFDBD2'}`,
              paddingBottom: 6 * zoom,
              fontSize: 10.5 * zoom,
              letterSpacing: '0.02em',
              opacity: 0.78,
              display: 'flex',
              justifyContent: 'space-between',
              gap: 8 * zoom,
            }}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {notebookTitle}
            </span>
            <span className="cia-tabular" style={{ flexShrink: 0, fontFamily: 'var(--cia-font-mono)' }}>
              Slide {page.sourcePageIndex + 1}
            </span>
          </div>
          <div
            style={{
              fontFamily: 'var(--cia-font-serif)',
              fontSize: 16 * zoom,
              fontWeight: 600,
              lineHeight: 1.35,
              letterSpacing: '-0.01em',
            }}
          >
            Lecture Slide {page.sourcePageIndex + 1}
          </div>
          <div
            style={{
              fontSize: 10 * zoom,
              lineHeight: 1.45,
              opacity: 0.6,
              maxWidth: 320 * zoom,
            }}
          >
            {loadSourcePdfBytes
              ? 'Source PDF bytes not stored locally on this device — annotations stay active on this sheet.'
              : 'Slide preview placeholder — import a local PDF to render original slide vectors.'}
          </div>
        </div>
      )}
    </div>
  );
}
