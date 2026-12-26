export {
  PDF_MAGIC_BYTES,
  sanitizePdfExternalUrl,
  validatePdfUploadBytes,
  type PdfValidationErrorCode,
  type PdfValidationResult,
} from './security.js';

export {
  PDFJS_ASSETS,
  SMART_NIGHT_COLORS,
  buildSafeDocumentParams,
  buildSafeRenderParams,
  configureSafePdfWorker,
  openSafePdfDocument,
  type HardenedDocumentInitParameters,
  type HardenedRenderParameters,
  type SafeRenderParamsInput,
} from './loader.js';

export {
  BASE_PREVIEW_RADIUS,
  DESKTOP_LRU_BYTES,
  MOBILE_LRU_BYTES,
  PDF_TILE_SIZE_PX,
  PDF_ZOOM_BUCKETS,
  TILE_ZOOM_ACTIVATION_THRESHOLD,
  ZOOM_SETTLE_DEBOUNCE_MS,
  PdfTileLruCache,
  ZoomSettleScheduler,
  buildTileCacheKey,
  computeTileByteSize,
  computeVisibleTileCoords,
  getBasePreviewPageRange,
  getRecommendedTileLruBytes,
  quantizeZoomBucket,
  releaseTileEntry,
  type PageRange,
  type PdfTileCacheEntry,
  type PdfZoomBucket,
  type ScheduledTileRequest,
  type TileBitmapLike,
  type TileCanvas2DContextLike,
  type TileCanvasLike,
  type TileCoord,
} from './tilePyramid.js';

export {
  extractPlainTextFromItems,
  getTextLayerPointerEvents,
  renderSafeTextLayer,
  type PdfTextItemLike,
  type RenderSafeTextLayerParams,
  type TextLayerToolMode,
} from './textLayer.js';

export {
  HIGHLIGHTER_EXPORT_OPACITY,
  PAPER_BG_IVORY_HEX,
  PAPER_CUE_DEFAULT_HEX,
  PAPER_RULE_DEFAULT_HEX,
  STICKY_BORDER_DEFAULT_HEX,
  STICKY_FILL_DEFAULT_HEX,
  STICKY_TAPE_HEX,
  STICKY_TEXT_HEX,
  drawPaperTemplateVector,
  exportFlattenedPdf,
  parseHexToRgb01,
  type ExportImageOverlay,
  type ExportPageAnnotations,
  type ExportPageSpec,
  type ExportStickyNote,
  type ExportStrokePath,
  type ExportTextBox,
  type FlattenedPdfExportInput,
  type PaperTemplateVectorOptions,
  type Rgb01,
  type StickyNoteExportMode,
} from './exportPipeline.js';

export {
  DEFAULT_EXPORT_WATCHDOG_TIMEOUT_MS,
  runExportWithWatchdog,
  type ExportWorkerRequest,
  type ExportWorkerResponse,
  type WorkerLike,
} from './exportWatchdog.js';
