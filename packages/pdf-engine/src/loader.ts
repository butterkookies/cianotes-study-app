import type { SlideNightMode } from '@cianotes/shared-types';
import {
  AnnotationMode,
  GlobalWorkerOptions,
  getDocument,
  type PDFDocumentLoadingTask,
  type PageViewport,
} from 'pdfjs-dist';
import type {
  DocumentInitParameters,
  RenderParameters,
} from 'pdfjs-dist/types/src/display/api.js';
import { validatePdfUploadBytes } from './security.js';

/** Local bundled pdf.js asset paths precached by PWA SW & Tauri (zero CDN fetches). */
export const PDFJS_ASSETS = {
  workerSrc: '/assets/pdfjs/pdf.worker.min.mjs',
  cMapUrl: '/assets/pdfjs/cmaps/',
  standardFontDataUrl: '/assets/pdfjs/standard_fonts/',
} as const;

export const SMART_NIGHT_COLORS = {
  background: '#1F1E1C',
  foreground: '#E8E3D9',
} as const;

/**
 * Hardened `getDocument` init parameters.
 * `isEvalSupported` is kept as an explicit false literal at runtime as a
 * belt-and-suspenders guard alongside pdfjs-dist v6's removal of eval font paths.
 */
export interface HardenedDocumentInitParameters extends DocumentInitParameters {
  readonly isEvalSupported: false;
  readonly enableXfa: false;
  readonly cMapUrl: string;
  readonly cMapPacked: true;
  readonly standardFontDataUrl: string;
  readonly isOffscreenCanvasSupported: true;
}

/** Points `pdfjs-dist` to the local bundled worker (never a remote CDN). */
export function configureSafePdfWorker(): void {
  GlobalWorkerOptions.workerSrc = PDFJS_ASSETS.workerSrc;
}

/** Builds security-hardened `pdfjs-dist` `getDocument()` parameters. */
export function buildSafeDocumentParams(
  data: Uint8Array | ArrayBuffer,
): HardenedDocumentInitParameters {
  return {
    data,
    isEvalSupported: false,
    enableXfa: false,
    cMapUrl: PDFJS_ASSETS.cMapUrl,
    cMapPacked: true,
    standardFontDataUrl: PDFJS_ASSETS.standardFontDataUrl,
    isOffscreenCanvasSupported: true,
  };
}

/**
 * Configures the local worker, validates raw `Uint8Array` uploads against
 * magic-byte and size caps, and opens a hardened `pdfjs-dist` document task.
 */
export function openSafePdfDocument(
  data: Uint8Array | ArrayBuffer,
): PDFDocumentLoadingTask {
  if (data instanceof Uint8Array) {
    const validation = validatePdfUploadBytes(data);
    if (!validation.ok) {
      throw new Error(validation.reason);
    }
  }
  configureSafePdfWorker();
  return getDocument(buildSafeDocumentParams(data));
}

export interface SafeRenderParamsInput {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas | null;
  readonly viewport: PageViewport;
  readonly transform?: number[];
  readonly slideNightMode?: SlideNightMode;
}

export interface HardenedRenderParameters extends RenderParameters {
  readonly annotationMode: typeof AnnotationMode.DISABLE;
  readonly pageColors?: {
    readonly background: string;
    readonly foreground: string;
  };
}

/**
 * Builds hardened `PDFPageProxy.render()` parameters with embedded PDF
 * annotations/scripts unconditionally disabled and optional Smart Night Slide
 * color remapping for Comfy Night Desk.
 */
export function buildSafeRenderParams(
  input: SafeRenderParamsInput,
): HardenedRenderParameters {
  const isSmartNight = input.slideNightMode === 'smart-night';

  const params: HardenedRenderParameters = {
    canvas: input.canvas as HTMLCanvasElement | null,
    viewport: input.viewport,
    annotationMode: AnnotationMode.DISABLE,
    background: isSmartNight ? SMART_NIGHT_COLORS.background : 'rgba(0,0,0,0)',
    ...(input.transform !== undefined ? { transform: input.transform } : {}),
    ...(isSmartNight
      ? {
          pageColors: {
            background: SMART_NIGHT_COLORS.background,
            foreground: SMART_NIGHT_COLORS.foreground,
          },
        }
      : {}),
  };

  return params;
}
