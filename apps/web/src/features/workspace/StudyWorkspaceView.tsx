import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Badge,
  Button,
  Divider,
  Rail,
  SyncStatusIndicator,
  renderStudyMarkdown,
  useTheme,
} from '@cianotes/design-system';
import type {
  CanonicalInkToken,
  CanvasElement,
  GeometricShapeElement,
  GifElement,
  InkStrokeElement,
  MarkdownTextBoxElement,
  NotebookSummary,
  PageDescriptor,
  PageViewMode,
  PinnedPenPreset,
  RectPt,
  SlideNightMode,
  StickyNoteElement,
  StickyNoteStock,
  TableElement,
  UserSticker,
} from '@cianotes/shared-types';
import {
  COLLAPSED_STICKY_TAB_SIZE_PT,
  CanvasInputFsm,
  DEFAULT_PINNED_PEN_PRESETS,
  DeltaHistoryStack,
  DwellHoldDetector,
  GifFrameScheduler,
  OneEuroFilter2D,
  SurfaceSpatialIndex,
  buildStrokeOutline,
  classifyScribbleErase,
  computeSurfacePlacements,
  createStrokeGroupSticker,
  cutStroke,
  filterVisibleElements,
  findWholeStrokesToErase,
  normalizeStrokeGroupBounds,
  outlineToQuadraticSvgPath,
  resolveInkColorForTheme,
  snapYToTemplateBaseline,
  tableCellKey,
  toggleStickyCollapsed,
  trySnapShape,
  type EraserStroke,
  type StrokeSample,
  type Vec2,
} from '@cianotes/canvas-engine';
import {
  SMART_NIGHT_COLORS,
  exportFlattenedPdf,
  getTextLayerPointerEvents,
  type ExportPageSpec,
  type TextLayerToolMode,
} from '@cianotes/pdf-engine';
import { encodeStrokePointsToB64 } from '@cianotes/sync-client';
import {
  ArrowLeft,
  Camera,
  Download,
  Eraser,
  Highlighter,
  Lasso,
  Minus,
  Moon,
  MousePointer2,
  PanelLeft,
  PanelRight,
  Pause,
  PenTool,
  Play,
  Plus,
  Pointer,
  Redo2,
  Shapes,
  StickyNote,
  Sun,
  Table2,
  Type,
  Undo2,
} from 'lucide-react';
import { StrokeGroupPreviewCanvas, StickerDrawer } from '../stickers/StickerDrawer.js';
import {
  createStrokeGroupUserSticker,
  createUuid,
  sha256Hex,
  validateStickerUploadBytes,
} from '../stickers/stickerStore.js';
import {
  createInkStrokeElement,
  createMarkdownBoxElement,
  createMujiTableElement,
  createStickyNoteElement,
  decodeStrokeToSamples,
  makeStrokeSamples,
  nextElementIndex,
  type DockSide,
  type EraserMode,
  type JumpHighlightTarget,
  type LassoContextPayload,
  type WorkspaceElementsByPage,
  type WorkspaceTool,
} from './workspaceTypes.js';

export interface StudyWorkspaceViewProps {
  userId: string;
  notebook: NotebookSummary;
  pages: readonly PageDescriptor[];
  activePageId: string | null;
  elementsByPage: WorkspaceElementsByPage;
  stickers: readonly UserSticker[];
  stickerPreviewUrls?: Readonly<Record<string, string>>;
  slideNightMode: SlideNightMode;
  jumpHighlight: JumpHighlightTarget | null;
  onJumpHighlightClear: () => void;
  onActivePageChange: (pageId: string) => void;
  onSlideNightModeChange: (mode: SlideNightMode) => void;
  onElementsByPageChange: (next: WorkspaceElementsByPage) => void;
  onAddSticker: (sticker: UserSticker, previewUrl?: string) => void;
  onDeleteSticker: (stickerId: string) => void;
  onBackToOverview: () => void;
  onOpenGeminiDrawer: (
    initialAction?: 'transcribe' | 'explain' | 'study-prep' | 'ask-notebook',
    lassoContext?: LassoContextPayload | null,
  ) => void;
  onOpenGoogleModal: () => void;
  onCreateReviewCardFromSelection?: (payload: {
    pageId: string;
    rectPt: RectPt;
    frontMarkdown: string;
    backMarkdown: string;
  }) => void;
}

const WORKSPACE_CSS = `
.cia-ws-shell {
  display: flex;
  flex-direction: column;
  height: 100vh;
  max-height: 100vh;
  overflow: hidden;
  background-color: var(--cia-bg-desk);
}
.cia-ws-body {
  flex: 1;
  display: flex;
  min-height: 0;
  overflow: hidden;
}
.cia-ws-tool-rail {
  width: 44px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 6px 4px;
  overflow-y: auto;
  background-color: var(--cia-bg-surface);
}
.cia-ws-phone-bar {
  display: none;
}
.cia-ws-stage-scroll {
  order: 1;
  flex: 1;
  min-width: 0;
  overflow: auto;
  position: relative;
  padding: 16px;
}
.cia-ink-dot {
  display: inline-block;
  border-radius: 50%; /* cia-allow-ink-dot */
  flex-shrink: 0;
}
@media (max-width: 639px) {
  .cia-ws-tool-rail {
    display: none;
  }
  .cia-ws-stage-scroll {
    padding: 8px;
  }
  .cia-ws-phone-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 6px 10px;
    background-color: var(--cia-bg-surface);
    border-top: 1px solid var(--cia-border-hairline);
    flex-shrink: 0;
  }
}
`;

const STICKY_STOCK_COLORS: Record<
  StickyNoteStock,
  { bg: string; border: string; tape: string; text: string }
> = {
  kraft: { bg: '#F2E7CB', border: '#CFC19E', tape: '#E4D6B2', text: '#23211E' },
  sage: { bg: '#E3ECDF', border: '#BBCABA', tape: '#CEDBC9', text: '#23211E' },
  blush: { bg: '#F4E4E2', border: '#D4BABA', tape: '#E8D2CE', text: '#23211E' },
  stone: { bg: '#EAE6DE', border: '#C8C2B6', tape: '#DAD5CA', text: '#23211E' },
};

const RECOLOR_SEQUENCE: readonly CanonicalInkToken[] = [
  'ink-sumi',
  'ink-crimson',
  'ink-blueblack',
  'ink-pine',
  'ink-ochre',
  'ink-plum',
];

function safeMarkdownHtml(markdown: string): string {
  try {
    return renderStudyMarkdown(markdown);
  } catch {
    return '';
  }
}

function getTemplateSpacingPt(page: PageDescriptor): number {
  if (page.kind === 'pdf') return 20;
  const w = page.kind === 'infinite' ? 595 : page.widthPt;
  if (w < 460) return 20;
  if (w < 540) return 21;
  return 24;
}

function PaperTemplateLayer({
  page,
  zoom,
  isNightPaper,
}: {
  page: PageDescriptor;
  zoom: number;
  isNightPaper: boolean;
}): React.JSX.Element | null {
  if (page.kind === 'pdf') return null;
  const w = page.kind === 'infinite' ? 595.28 : page.widthPt;
  const h = page.kind === 'infinite' ? 841.89 : page.heightPt;
  const spacing = getTemplateSpacingPt(page);
  const lineColor = isNightPaper ? '#302D28' : '#E2DDD3';
  const cueColor = isNightPaper ? '#3B3730' : '#D5CFC3';

  if (page.templateId === 'blank') return null;

  const lines: React.ReactNode[] = [];
  if (page.templateId === 'ruled') {
    for (let y = 48; y < h - 24; y += spacing) {
      lines.push(
        <line key={`r-${y}`} x1={28} y1={y} x2={w - 28} y2={y} stroke={lineColor} strokeWidth={0.6} />,
      );
    }
  } else if (page.templateId === 'grid') {
    for (let y = spacing; y < h; y += spacing) {
      lines.push(
        <line key={`gh-${y}`} x1={0} y1={y} x2={w} y2={y} stroke={lineColor} strokeWidth={0.5} />,
      );
    }
    for (let x = spacing; x < w; x += spacing) {
      lines.push(
        <line key={`gv-${x}`} x1={x} y1={0} x2={x} y2={h} stroke={lineColor} strokeWidth={0.5} />,
      );
    }
  } else if (page.templateId === 'dot') {
    const step = spacing;
    for (let y = step; y < h - step * 0.5; y += step) {
      for (let x = step; x < w - step * 0.5; x += step) {
        lines.push(<rect key={`d-${x}-${y}`} x={x - 0.7} y={y - 0.7} width={1.4} height={1.4} fill={cueColor} />);
      }
    }
  } else if (page.templateId === 'cornell') {
    const cueX = Math.round(w * 0.28);
    const headerY = 64;
    const summaryY = h - 96;
    lines.push(
      <line key="ch" x1={0} y1={headerY} x2={w} y2={headerY} stroke={cueColor} strokeWidth={0.9} />,
      <line key="cc" x1={cueX} y1={headerY} x2={cueX} y2={summaryY} stroke={cueColor} strokeWidth={0.9} />,
      <line key="cs" x1={0} y1={summaryY} x2={w} y2={summaryY} stroke={cueColor} strokeWidth={0.9} />,
    );
    for (let y = headerY + spacing; y < summaryY - 8; y += spacing) {
      lines.push(
        <line key={`cr-${y}`} x1={cueX + 12} y1={y} x2={w - 24} y2={y} stroke={lineColor} strokeWidth={0.6} />,
      );
    }
  } else if (page.templateId === 'planner') {
    lines.push(
      <rect key="p1" x={28} y={28} width={w - 56} height={54} fill="none" stroke={cueColor} strokeWidth={0.8} />,
      <rect key="p2" x={28} y={96} width={(w - 68) * 0.5} height={h - 210} fill="none" stroke={lineColor} strokeWidth={0.8} />,
      <rect
        key="p3"
        x={40 + (w - 68) * 0.5}
        y={96}
        width={(w - 68) * 0.5}
        height={h - 210}
        fill="none"
        stroke={lineColor}
        strokeWidth={0.8}
      />,
      <rect key="p4" x={28} y={h - 98} width={w - 56} height={70} fill="none" stroke={cueColor} strokeWidth={0.8} />,
    );
  }

  return (
    <svg
      width={w * zoom}
      height={h * zoom}
      viewBox={`0 0 ${w} ${h}`}
      aria-hidden="true"
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
    >
      {lines}
    </svg>
  );
}

function StrokeCanvasLayer({
  widthPt,
  heightPt,
  zoom,
  strokes,
  shapes = [],
  themeMode,
  testId,
  style,
}: {
  widthPt: number;
  heightPt: number;
  zoom: number;
  strokes: readonly InkStrokeElement[];
  shapes?: readonly GeometricShapeElement[];
  themeMode: 'light' | 'night';
  testId: string;
  style?: React.CSSProperties;
}): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    canvas.width = Math.max(1, Math.round(widthPt * zoom * dpr));
    canvas.height = Math.max(1, Math.round(heightPt * zoom * dpr));
    ctx.setTransform(zoom * dpr, 0, 0, zoom * dpr, 0, 0);
    ctx.clearRect(0, 0, widthPt, heightPt);

    for (const s of strokes) {
      let samples: StrokeSample[];
      try {
        samples = decodeStrokeToSamples(s);
      } catch {
        continue;
      }
      const outline = buildStrokeOutline(s.brush, samples, s.sizePt, {
        nibAngleRad: s.nibAngleRad,
        capStart: s.capStart,
        capEnd: s.capEnd,
      });
      if (outline.length === 0) continue;
      const ink = resolveInkColorForTheme(s.colorToken, themeMode);
      ctx.save();
      ctx.fillStyle = ink.hex;
      // Highlighter canvas isolates strokes at alpha=1.0; CSS applies multiply/screen opacity.
      ctx.globalAlpha = s.brush === 'chisel-highlighter' ? 1 : ink.alpha;
      ctx.beginPath();
      const first = outline[0];
      if (first) {
        ctx.moveTo(first[0], first[1]);
        for (let i = 1; i < outline.length; i += 1) {
          const p = outline[i];
          if (p) ctx.lineTo(p[0], p[1]);
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    for (const sh of shapes) {
      const ink = resolveInkColorForTheme(sh.strokeToken, themeMode);
      ctx.save();
      ctx.strokeStyle = ink.hex;
      ctx.lineWidth = sh.strokeWidthPt;
      ctx.lineJoin = 'miter';
      ctx.lineCap = 'butt';
      if (sh.shape === 'circle' || sh.shape === 'ellipse') {
        ctx.beginPath();
        ctx.ellipse(
          sh.xPt + sh.widthPt * 0.5,
          sh.yPt + sh.heightPt * 0.5,
          Math.max(1, sh.widthPt * 0.5),
          Math.max(1, sh.heightPt * 0.5),
          sh.angleRad,
          0,
          Math.PI * 2,
        );
        ctx.stroke();
      } else if (sh.pointsPt && sh.pointsPt.length >= 2) {
        ctx.beginPath();
        const p0 = sh.pointsPt[0];
        if (p0) {
          ctx.moveTo(p0[0], p0[1]);
          for (let i = 1; i < sh.pointsPt.length; i += 1) {
            const p = sh.pointsPt[i];
            if (p) ctx.lineTo(p[0], p[1]);
          }
          ctx.stroke();
        }
      } else {
        ctx.strokeRect(sh.xPt, sh.yPt, sh.widthPt, sh.heightPt);
      }
      ctx.restore();
    }
  }, [widthPt, heightPt, zoom, strokes, shapes, themeMode]);

  return (
    <canvas
      ref={canvasRef}
      data-testid={testId}
      style={{
        position: 'absolute',
        inset: 0,
        width: widthPt * zoom,
        height: heightPt * zoom,
        pointerEvents: 'none',
        ...style,
      }}
    />
  );
}

function GifCardOverlay({
  element,
  zoom,
  frameIndex,
  effectivelyPaused,
  themeMode,
  previewUrl,
  onTogglePaused,
}: {
  element: GifElement;
  zoom: number;
  frameIndex: number;
  effectivelyPaused: boolean;
  themeMode: 'light' | 'night';
  previewUrl?: string;
  onTogglePaused: () => void;
}): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = Math.max(1, Math.round(element.widthPt));
    const h = Math.max(1, Math.round(element.heightPt));
    canvas.width = w;
    canvas.height = h;

    ctx.fillStyle = themeMode === 'night' ? '#262420' : '#F4F1EA';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = themeMode === 'night' ? '#46423B' : '#DFDBD2';
    ctx.strokeRect(0.5, 0.5, w - 1, h - 1);

    const phase = (frameIndex / Math.max(1, element.frameCount)) * Math.PI * 2;
    ctx.strokeStyle = themeMode === 'night' ? '#7EB095' : '#2F5241';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let x = 10; x <= w - 10; x += 4) {
      const y = h * 0.52 + Math.sin(x / 16 + phase) * 14;
      if (x === 10) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.fillStyle = themeMode === 'night' ? '#D9776F' : '#9E3B33';
    for (let i = 0; i < 3; i += 1) {
      const dotX = 16 + (((frameIndex * 9) + i * 38) % Math.max(16, w - 32));
      const dotY = 18 + Math.cos(phase + i * 1.4) * 6;
      ctx.fillRect(dotX, dotY, 5, 5);
    }
  }, [element.widthPt, element.heightPt, element.frameCount, frameIndex, themeMode]);

  return (
    <div
      data-testid={`gif-card-${element.id}`}
      data-paused={effectivelyPaused ? 'true' : 'false'}
      data-frame={frameIndex}
      style={{
        position: 'absolute',
        left: element.xPt * zoom,
        top: element.yPt * zoom,
        width: element.widthPt * zoom,
        height: element.heightPt * zoom,
        border: '1px solid var(--cia-border-strong)',
        borderRadius: 'var(--cia-radius-xs)',
        backgroundColor: 'var(--cia-bg-surface)',
        overflow: 'hidden',
        boxShadow: 'var(--cia-shadow-sheet)',
      }}
    >
      {previewUrl ? (
        <img
          src={previewUrl}
          alt="Study animation"
          style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
        />
      ) : (
        <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
      )}
      <div
        style={{
          position: 'absolute',
          top: 4,
          right: 4,
          display: 'flex',
          alignItems: 'center',
          gap: 4,
        }}
      >
        <Badge variant={effectivelyPaused ? 'warn' : 'neutral'}>
          {effectivelyPaused ? 'Paused' : 'GIF'}
        </Badge>
        <Button
          size="sm"
          variant="secondary"
          onClick={onTogglePaused}
          aria-label={element.paused ? 'Play GIF' : 'Pause GIF'}
          style={{ height: 22, padding: '0 6px', fontSize: 10 }}
        >
          {element.paused ? (
            <>
              <Play size={10} strokeWidth={1.75} />
              <span>Play</span>
            </>
          ) : (
            <>
              <Pause size={10} strokeWidth={1.75} />
              <span>Pause</span>
            </>
          )}
        </Button>
      </div>
    </div>
  );
}

function StickyNoteOverlay({
  sticky,
  childStrokes,
  zoom,
  themeMode,
  isSelected,
  onToggleCollapse,
  onUpdateMarkdown,
  onSelect,
}: {
  sticky: StickyNoteElement;
  childStrokes: readonly InkStrokeElement[];
  zoom: number;
  themeMode: 'light' | 'night';
  isSelected: boolean;
  onToggleCollapse: () => void;
  onUpdateMarkdown: (markdown: string) => void;
  onSelect: () => void;
}): React.JSX.Element {
  const [editing, setEditing] = useState(false);
  const stockPalette = STICKY_STOCK_COLORS[sticky.stock];

  if (sticky.collapsed) {
    return (
      <button
        type="button"
        data-testid={`sticky-note-${sticky.id}`}
        data-collapsed="true"
        aria-label={`Expand sticky note ${sticky.title || 'note'}`}
        onClick={(e) => {
          e.stopPropagation();
          onToggleCollapse();
        }}
        style={{
          position: 'absolute',
          left: sticky.xPt * zoom,
          top: sticky.yPt * zoom,
          width: COLLAPSED_STICKY_TAB_SIZE_PT * zoom,
          height: COLLAPSED_STICKY_TAB_SIZE_PT * zoom,
          padding: 0,
          border: `1px solid ${isSelected ? 'var(--cia-accent-crimson)' : stockPalette.border}`,
          borderTop: `3px solid ${stockPalette.tape}`,
          borderRadius: 'var(--cia-radius-xs)',
          backgroundColor: stockPalette.bg,
          color: stockPalette.text,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          boxShadow: 'var(--cia-shadow-sheet)',
          fontSize: 9,
          fontWeight: 600,
        }}
        title={sticky.title || 'Sticky Note'}
      >
        <StickyNote size={Math.max(10, Math.round(12 * zoom))} strokeWidth={1.75} />
      </button>
    );
  }

  return (
    <div
      data-testid={`sticky-note-${sticky.id}`}
      data-collapsed="false"
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      style={{
        position: 'absolute',
        left: sticky.xPt * zoom,
        top: sticky.yPt * zoom,
        width: sticky.widthPt * zoom,
        height: sticky.heightPt * zoom,
        border: `1px solid ${isSelected ? 'var(--cia-accent-crimson)' : stockPalette.border}`,
        borderRadius: 'var(--cia-radius-xs)',
        backgroundColor: stockPalette.bg,
        color: stockPalette.text,
        boxShadow: '0 2px 6px rgba(35, 33, 30, 0.08)',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* 3px washi tape strip */}
      <div style={{ height: 3, width: '100%', backgroundColor: stockPalette.tape, flexShrink: 0 }} />

      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 4,
          padding: '4px 6px',
          borderBottom: `1px solid ${stockPalette.border}`,
          fontSize: 10.5,
          fontWeight: 600,
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {sticky.title || 'Sticky Note'}
        </span>
        <button
          type="button"
          aria-label={`Collapse sticky note ${sticky.title || 'note'}`}
          onClick={(e) => {
            e.stopPropagation();
            onToggleCollapse();
          }}
          style={{
            width: 18,
            height: 18,
            padding: 0,
            border: `1px solid ${stockPalette.border}`,
            borderRadius: 'var(--cia-radius-xs)',
            backgroundColor: 'rgba(255,255,255,0.4)',
            color: stockPalette.text,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <Minus size={10} strokeWidth={2} />
        </button>
      </div>

      {/* Body Markdown */}
      <div
        style={{
          position: 'relative',
          flex: 1,
          padding: '6px 8px',
          fontSize: Math.max(9.5, 11 * zoom),
          lineHeight: 1.4,
          overflow: 'hidden',
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          setEditing(true);
        }}
      >
        {editing ? (
          <textarea
            value={sticky.markdown}
            autoFocus
            onChange={(e) => onUpdateMarkdown(e.target.value)}
            onBlur={() => setEditing(false)}
            style={{
              width: '100%',
              height: '100%',
              border: 0,
              background: 'transparent',
              color: stockPalette.text,
              fontFamily: 'var(--cia-font-sans)',
              fontSize: 11,
              resize: 'none',
              outline: 'none',
            }}
          />
        ) : (
          <div dangerouslySetInnerHTML={{ __html: safeMarkdownHtml(sticky.markdown) }} />
        )}
      </div>

      {/* Child sticky-local ink annotations (hidden cleanly when collapsed via filterVisibleElements) */}
      {childStrokes.map((child) => (
        <div
          key={child.id}
          data-testid={`sticky-child-ink-${child.id}`}
          data-parent-id={child.parentId ?? ''}
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
          }}
        >
          <StrokeCanvasLayer
            widthPt={sticky.widthPt}
            heightPt={sticky.heightPt}
            zoom={zoom}
            strokes={[child]}
            themeMode={themeMode === 'night' ? 'light' : 'light'}
            testId={`sticky-child-canvas-${child.id}`}
          />
        </div>
      ))}
    </div>
  );
}

function MujiTableOverlay({
  table,
  zoom,
  isSelected,
  onSelect,
  onUpdateCell,
}: {
  table: TableElement;
  zoom: number;
  isSelected: boolean;
  onSelect: () => void;
  onUpdateCell: (row: number, col: number, markdown: string) => void;
}): React.JSX.Element {
  const [editingCell, setEditingCell] = useState<{ row: number; col: number } | null>(null);

  return (
    <div
      data-testid={`table-element-${table.id}`}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      style={{
        position: 'absolute',
        left: table.xPt * zoom,
        top: table.yPt * zoom,
        width: table.widthPt * zoom,
        border: `1px solid ${isSelected ? 'var(--cia-accent-crimson)' : 'var(--cia-border-strong)'}`,
        backgroundColor: 'var(--cia-bg-surface)',
        boxShadow: 'var(--cia-shadow-sheet)',
      }}
    >
      <table
        style={{
          borderCollapse: 'collapse',
          width: '100%',
          tableLayout: 'fixed',
          fontSize: Math.max(9.5, 10.5 * zoom),
        }}
      >
        <tbody>
          {table.rowsPt.map((rowH, r) => (
            <tr key={r} style={{ height: rowH * zoom }}>
              {table.colsPt.map((colW, c) => {
                const key = tableCellKey(r, c);
                const cell = table.cells[key];
                const isEditing = editingCell?.row === r && editingCell?.col === c;
                return (
                  <td
                    key={c}
                    style={{
                      width: colW * zoom,
                      border: '1px solid var(--cia-border-hairline)',
                      padding: '2px 6px',
                      textAlign: cell?.align ?? 'left',
                      verticalAlign: 'middle',
                      backgroundColor: r === 0 ? 'var(--cia-bg-surface-subtle)' : undefined,
                      color: 'var(--cia-text-primary)',
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setEditingCell({ row: r, col: c });
                    }}
                  >
                    {isEditing ? (
                      <input
                        autoFocus
                        defaultValue={cell?.markdown ?? ''}
                        onBlur={(e) => {
                          onUpdateCell(r, c, e.target.value);
                          setEditingCell(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === 'Tab') {
                            e.preventDefault();
                            onUpdateCell(r, c, e.currentTarget.value);
                            const nextCol = e.key === 'Tab' ? c + 1 : c;
                            const nextRow = e.key === 'Enter' ? r + 1 : r;
                            if (nextCol < table.colsPt.length && nextRow < table.rowsPt.length) {
                              setEditingCell({ row: nextRow, col: nextCol });
                            } else {
                              setEditingCell(null);
                            }
                          } else if (e.key === 'Escape') {
                            setEditingCell(null);
                          }
                        }}
                        style={{
                          width: '100%',
                          border: 0,
                          padding: 0,
                          background: 'transparent',
                          color: 'inherit',
                          fontSize: 'inherit',
                          outline: 'none',
                        }}
                      />
                    ) : (
                      <div dangerouslySetInnerHTML={{ __html: safeMarkdownHtml(cell?.markdown ?? '') }} />
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function buildLassoPngBase64Stub(): string {
  // Valid 1x1 transparent PNG base64 fallback when canvas.toDataURL is unavailable (e.g. jsdom).
  return 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
}

export function StudyWorkspaceView({
  userId,
  notebook,
  pages,
  activePageId,
  elementsByPage,
  stickers,
  stickerPreviewUrls = {},
  slideNightMode,
  jumpHighlight,
  onJumpHighlightClear,
  onActivePageChange,
  onSlideNightModeChange,
  onElementsByPageChange,
  onAddSticker,
  onDeleteSticker,
  onBackToOverview,
  onOpenGeminiDrawer,
  onOpenGoogleModal,
  onCreateReviewCardFromSelection,
}: StudyWorkspaceViewProps): React.JSX.Element {
  const { theme, toggleTheme } = useTheme();
  const themeMode: 'light' | 'night' = theme === 'night-desk' ? 'night' : 'light';

  const [dockSide, setDockSide] = useState<DockSide>('left');
  const [viewMode, setViewMode] = useState<PageViewMode>('continuous-vertical');
  const [zoom, setZoom] = useState(1);
  const [tool, setTool] = useState<WorkspaceTool>('pen');
  const [eraserMode, setEraserMode] = useState<EraserMode>('split');
  const [activePreset, setActivePreset] = useState<PinnedPenPreset>(
    DEFAULT_PINNED_PEN_PRESETS[0] ?? {
      id: 'preset-gel-038-sumi',
      label: '0.38 Black Gel',
      brush: 'muji-gel',
      colorToken: 'ink-sumi',
      sizePt: 1.08,
    },
  );
  const [focusPauseGifs, setFocusPauseGifs] = useState(false);
  const [stickerDrawerOpen, setStickerDrawerOpen] = useState(false);
  const [allowFingerDraw, setAllowFingerDraw] = useState(false);
  const [altHeld, setAltHeld] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingMarkdownId, setEditingMarkdownId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [gifTickSnapshot, setGifTickSnapshot] = useState<Record<string, number>>({});

  // Undo/Redo snapshots paired with DeltaHistoryStack
  const historyRef = useRef(new DeltaHistoryStack(100));
  const [historyCounts, setHistoryCounts] = useState({ undo: 0, redo: 0 });
  const undoSnapshotsRef = useRef<WorkspaceElementsByPage[]>([]);
  const redoSnapshotsRef = useRef<WorkspaceElementsByPage[]>([]);

  // Active wet-ink state
  const fsmRef = useRef(new CanvasInputFsm({ allowFingerDraw: false }));
  const filterRef = useRef(new OneEuroFilter2D());
  const dwellRef = useRef(new DwellHoldDetector());
  const spatialRef = useRef(new SurfaceSpatialIndex());
  const gifSchedulerRef = useRef(new GifFrameScheduler());
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const [activeWetStroke, setActiveWetStroke] = useState<{
    pageId: string;
    samples: StrokeSample[];
    startMs: number;
  } | null>(null);

  const [lassoDrag, setLassoDrag] = useState<{
    pageId: string;
    startX: number;
    startY: number;
    currX: number;
    currY: number;
  } | null>(null);

  const activePageIndex = useMemo(() => {
    if (!activePageId) return 0;
    const idx = pages.findIndex((p) => p.pageId === activePageId);
    return idx === -1 ? 0 : idx;
  }, [pages, activePageId]);

  const activePage = pages[activePageIndex] ?? pages[0] ?? null;

  // Layout driven by computeSurfacePlacements() from @cianotes/canvas-engine
  const placements = useMemo(
    () =>
      computeSurfacePlacements(pages, viewMode, {
        activePageIndex,
      }),
    [pages, viewMode, activePageIndex],
  );

  const pageById = useMemo(() => {
    const map = new Map<string, PageDescriptor>();
    for (const p of pages) map.set(p.pageId, p);
    return map;
  }, [pages]);

  // Sync finger-draw toggle into CanvasInputFsm
  useEffect(() => {
    fsmRef.current.setAllowFingerDraw(allowFingerDraw);
  }, [allowFingerDraw]);

  // Track Alt-hold to gate PDF TextLayer selection dynamically
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') setAltHeld(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') setAltHeld(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Auto-clear Jump-to-Source crimson frame after 1800ms
  useEffect(() => {
    if (!jumpHighlight) return;
    if (jumpHighlight.pageId !== activePageId) {
      onActivePageChange(jumpHighlight.pageId);
    }
    const timer = window.setTimeout(() => {
      onJumpHighlightClear();
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [jumpHighlight, activePageId, onActivePageChange, onJumpHighlightClear]);

  // Register GIF elements and run GifFrameScheduler loop only when unpaused GIFs exist
  useEffect(() => {
    const scheduler = gifSchedulerRef.current;
    scheduler.setFocusPauseGifs(focusPauseGifs);

    let hasActiveGif = false;
    for (const p of pages) {
      const els = filterVisibleElements(elementsByPage[p.pageId] ?? []);
      for (const el of els) {
        if (el.type === 'gif') {
          scheduler.registerGif(
            el.id,
            Array.from({ length: Math.max(1, el.frameCount) }, () => 120),
            { initialFrame: el.pausedFrame, paused: el.paused },
          );
          if (!el.paused && !focusPauseGifs) hasActiveGif = true;
        }
      }
    }

    if (!hasActiveGif) {
      setGifTickSnapshot(scheduler.advance(0));
      return;
    }

    let rafId = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(250, now - last);
      last = now;
      setGifTickSnapshot(scheduler.advance(dt));
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [elementsByPage, pages, focusPauseGifs]);

  // Sync RBush spatial index with committed unlocked strokes
  useEffect(() => {
    const idx = spatialRef.current;
    idx.clear();
    for (const p of pages) {
      const els = filterVisibleElements(elementsByPage[p.pageId] ?? []);
      for (const el of els) {
        idx.upsert({
          id: el.id,
          pageId: el.pageId,
          kind: el.type === 'stroke' ? 'stroke' : 'element',
          locked: el.locked,
          createdAtMs: 0,
          minX: el.xPt,
          minY: el.yPt,
          maxX: el.xPt + el.widthPt,
          maxY: el.yPt + el.heightPt,
        });
      }
    }
  }, [elementsByPage, pages]);

  const commitElements = useCallback(
    (next: WorkspaceElementsByPage, label: string) => {
      undoSnapshotsRef.current.push(elementsByPage);
      redoSnapshotsRef.current = [];
      historyRef.current.record(
        [{ targetId: label, before: { count: 0 }, after: { count: 1 } }],
        label,
      );
      setHistoryCounts({
        undo: undoSnapshotsRef.current.length,
        redo: redoSnapshotsRef.current.length,
      });
      onElementsByPageChange(next);
    },
    [elementsByPage, onElementsByPageChange],
  );

  const handleUndo = useCallback(() => {
    const prev = undoSnapshotsRef.current.pop();
    if (!prev) return;
    historyRef.current.undo();
    redoSnapshotsRef.current.push(elementsByPage);
    setHistoryCounts({
      undo: undoSnapshotsRef.current.length,
      redo: redoSnapshotsRef.current.length,
    });
    onElementsByPageChange(prev);
  }, [elementsByPage, onElementsByPageChange]);

  const handleRedo = useCallback(() => {
    const next = redoSnapshotsRef.current.pop();
    if (!next) return;
    historyRef.current.redo();
    undoSnapshotsRef.current.push(elementsByPage);
    setHistoryCounts({
      undo: undoSnapshotsRef.current.length,
      redo: redoSnapshotsRef.current.length,
    });
    onElementsByPageChange(next);
  }, [elementsByPage, onElementsByPageChange]);

  const updatePageElements = useCallback(
    (pageId: string, updater: (prev: CanvasElement[]) => CanvasElement[], label: string) => {
      const prev = elementsByPage[pageId] ?? [];
      const next = updater(prev);
      commitElements({ ...elementsByPage, [pageId]: next }, label);
    },
    [elementsByPage, commitElements],
  );

  const handleQuickAddSticky = useCallback(() => {
    if (!activePage) return;
    const pageId = activePage.pageId;
    const existing = elementsByPage[pageId] ?? [];
    const sticky = createStickyNoteElement({
      pageId,
      index: nextElementIndex(existing),
      xPt: 220 + ((existing.length * 14) % 120),
      yPt: 96 + ((existing.length * 18) % 140),
      stock: 'kraft',
      title: 'Quick Note',
      markdown: 'Tap twice to edit **Markdown** or `$math$`.',
    });
    updatePageElements(pageId, (list) => [...list, sticky], 'add-sticky');
    setStatusNotice('Added collapsible sticky note.');
  }, [activePage, elementsByPage, updatePageElements]);

  const handleStampSticker = useCallback(
    (sticker: UserSticker) => {
      if (!activePage) return;
      const pageId = activePage.pageId;
      const existing = elementsByPage[pageId] ?? [];
      const xPt = 160 + ((existing.length * 16) % 140);
      const yPt = 180 + ((existing.length * 16) % 120);
      let el: CanvasElement;
      if (sticker.kind === 'stroke_group') {
        el = {
          id: createUuid(),
          type: 'stroke_group_sticker',
          pageId,
          index: nextElementIndex(existing),
          layer: 'dom-overlay',
          xPt,
          yPt,
          widthPt: sticker.widthPt,
          heightPt: sticker.heightPt,
          angleRad: 0,
          version: 1,
          versionNonce: 1,
          isDeleted: false,
          locked: false,
          parentId: null,
          stickerId: sticker.id,
          sticker: sticker.strokeGroup,
        };
      } else if (sticker.kind === 'gif') {
        el = {
          id: createUuid(),
          type: 'gif',
          pageId,
          index: nextElementIndex(existing),
          layer: 'dom-overlay',
          xPt,
          yPt,
          widthPt: sticker.widthPt,
          heightPt: sticker.heightPt,
          angleRad: 0,
          version: 1,
          versionNonce: 1,
          isDeleted: false,
          locked: false,
          parentId: null,
          assetSha256: sticker.assetSha256,
          naturalWidthPx: Math.round(sticker.widthPt * 2),
          naturalHeightPx: Math.round(sticker.heightPt * 2),
          frameCount: 16,
          paused: focusPauseGifs,
          pausedFrame: 0,
        };
      } else {
        el = {
          id: createUuid(),
          type: 'image',
          pageId,
          index: nextElementIndex(existing),
          layer: 'underlay-media',
          xPt,
          yPt,
          widthPt: sticker.widthPt,
          heightPt: sticker.heightPt,
          angleRad: 0,
          version: 1,
          versionNonce: 1,
          isDeleted: false,
          locked: false,
          parentId: null,
          assetSha256: sticker.assetSha256,
          mimeType: 'image/png',
          naturalWidthPx: Math.round(sticker.widthPt * 2),
          naturalHeightPx: Math.round(sticker.heightPt * 2),
          alt: sticker.title,
        };
      }
      updatePageElements(pageId, (list) => [...list, el], 'stamp-sticker');
      setStatusNotice(`Stamped "${sticker.title}" onto active page.`);
    },
    [activePage, elementsByPage, focusPauseGifs, updatePageElements],
  );

  const handleCameraCapture = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !activePage) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const check = validateStickerUploadBytes(bytes, file.type);
      if (!check.ok || check.isGif) {
        setStatusNotice(check.ok ? 'Camera capture expects PNG, JPEG, or WebP.' : check.reason);
        return;
      }
      const sha = await sha256Hex(bytes);
      const existing = elementsByPage[activePage.pageId] ?? [];
      const imgEl: CanvasElement = {
        id: createUuid(),
        type: 'image',
        pageId: activePage.pageId,
        index: nextElementIndex(existing),
        layer: 'underlay-media',
        xPt: 64,
        yPt: 180,
        widthPt: 260,
        heightPt: 170,
        angleRad: 0,
        version: 1,
        versionNonce: 1,
        isDeleted: false,
        locked: false,
        parentId: null,
        assetSha256: sha,
        mimeType: check.mimeType === 'image/gif' ? 'image/png' : check.mimeType,
        naturalWidthPx: 520,
        naturalHeightPx: 340,
        alt: file.name || 'Whiteboard photo',
      };
      updatePageElements(activePage.pageId, (list) => [...list, imgEl], 'camera-capture');
      setStatusNotice('Captured photo placed on active page.');
    } catch {
      setStatusNotice('Could not read captured image.');
    }
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    setStatusNotice(null);
    try {
      const exportPages: ExportPageSpec[] = pages.map((p, idx) => {
        const visible = filterVisibleElements(elementsByPage[p.pageId] ?? []);
        const highlighters = visible
          .filter((el): el is InkStrokeElement => el.type === 'stroke' && el.brush === 'chisel-highlighter' && el.parentId === null)
          .map((s) => ({
            svgPathPt: outlineToQuadraticSvgPath(buildStrokeOutline(s.brush, decodeStrokeToSamples(s), s.sizePt, { nibAngleRad: s.nibAngleRad })),
            colorToken: s.colorToken,
          }))
          .filter((s) => s.svgPathPt.length > 0);
        const penPaths = visible
          .filter((el): el is InkStrokeElement => el.type === 'stroke' && el.brush !== 'chisel-highlighter' && el.parentId === null)
          .map((s) => ({
            svgPathPt: outlineToQuadraticSvgPath(buildStrokeOutline(s.brush, decodeStrokeToSamples(s), s.sizePt)),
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

      const pdfBytes = await exportFlattenedPdf({
        pages: exportPages,
        stickyNoteMode: 'inline-expanded',
      });
      setStatusNotice(`Exported flattened PDF (${Math.round(pdfBytes.byteLength / 1024)} KB, ${pages.length} page(s)).`);
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof document !== 'undefined') {
        const blob = new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${notebook.title.replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (err) {
      setStatusNotice(err instanceof Error ? `PDF export failed: ${err.message}` : 'PDF export failed.');
    } finally {
      setExportingPdf(false);
    }
  };

  // Selection helpers
  const selectedElements = useMemo(() => {
    if (selectedIds.length === 0) return [];
    const out: CanvasElement[] = [];
    for (const list of Object.values(elementsByPage)) {
      for (const el of list) {
        if (!el.isDeleted && selectedIds.includes(el.id)) out.push(el);
      }
    }
    return out;
  }, [elementsByPage, selectedIds]);

  const selectionPageId = selectedElements[0]?.pageId ?? activePage?.pageId ?? null;
  const selectionRectPt = useMemo<RectPt | null>(() => {
    if (selectedElements.length === 0) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const el of selectedElements) {
      if (el.xPt < minX) minX = el.xPt;
      if (el.yPt < minY) minY = el.yPt;
      if (el.xPt + el.widthPt > maxX) maxX = el.xPt + el.widthPt;
      if (el.yPt + el.heightPt > maxY) maxY = el.yPt + el.heightPt;
    }
    return {
      x: minX - 6,
      y: minY - 6,
      w: Math.max(24, maxX - minX + 12),
      h: Math.max(24, maxY - minY + 12),
    };
  }, [selectedElements]);

  const buildLassoPayload = (): LassoContextPayload | null => {
    if (!selectionPageId || !selectionRectPt) return null;
    const pIdx = pages.findIndex((p) => p.pageId === selectionPageId);
    const mdText = selectedElements
      .filter((el): el is MarkdownTextBoxElement => el.type === 'markdown')
      .map((m) => m.markdown)
      .join('\n');
    return {
      pageId: selectionPageId,
      pageNumber: pIdx === -1 ? 1 : pIdx + 1,
      lassoPngBase64: buildLassoPngBase64Stub(),
      rectPt: selectionRectPt,
      slideText: mdText || `Selected content from ${notebook.title}, Page ${pIdx === -1 ? 1 : pIdx + 1}.`,
    };
  };

  const handleLassoRecolor = () => {
    if (selectedElements.length === 0 || !selectionPageId) return;
    const currentStroke = selectedElements.find((e): e is InkStrokeElement => e.type === 'stroke');
    const currIdx = currentStroke ? RECOLOR_SEQUENCE.indexOf(currentStroke.colorToken) : -1;
    const nextToken = RECOLOR_SEQUENCE[(currIdx + 1) % RECOLOR_SEQUENCE.length] ?? 'ink-crimson';
    updatePageElements(
      selectionPageId,
      (list) =>
        list.map((el) => {
          if (!selectedIds.includes(el.id)) return el;
          if (el.type === 'stroke') return { ...el, colorToken: nextToken, version: el.version + 1 };
          if (el.type === 'shape') return { ...el, strokeToken: nextToken, version: el.version + 1 };
          return el;
        }),
      'recolor',
    );
    setStatusNotice(`Recolored selection to ${nextToken}.`);
  };

  const handleLassoCopy = () => {
    const text = selectedElements
      .map((el) => {
        if (el.type === 'markdown') return el.markdown;
        if (el.type === 'sticky') return `${el.title}: ${el.markdown}`;
        return el.type;
      })
      .join('\n');
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {});
    }
    setStatusNotice(`Copied ${selectedElements.length} element(s).`);
  };

  const handleLassoSaveSticker = () => {
    const strokes = selectedElements.filter((el): el is InkStrokeElement => el.type === 'stroke');
    if (strokes.length === 0) {
      setStatusNotice('Select at least one ink stroke to save as a vector sticker.');
      return;
    }
    const rawPts = strokes.map((s) => decodeStrokeToSamples(s).map((p) => [p.x, p.y] as Vec2));
    const norm = normalizeStrokeGroupBounds(rawPts, 4);
    const items = strokes.map((s, idx) => {
      const orig = decodeStrokeToSamples(s);
      const normCoords = norm.normalizedStrokes[idx] ?? [];
      const shifted = orig.map((p, pIdx) => ({
        x: normCoords[pIdx]?.[0] ?? p.x,
        y: normCoords[pIdx]?.[1] ?? p.y,
        pressure: p.pressure,
        tiltX: p.tiltX ?? 0,
        tiltY: p.tiltY ?? 0,
        dt: 10,
      }));
      return {
        brush: s.brush,
        colorToken: s.colorToken,
        sizePt: s.sizePt,
        samplesPackedB64: encodeStrokePointsToB64(shifted),
        sampleCount: shifted.length,
      };
    });
    const group = createStrokeGroupSticker(items, {
      widthPt: norm.widthPt,
      heightPt: norm.heightPt,
    });
    const created = createStrokeGroupUserSticker({
      userId,
      title: `Doodle ${stickers.length + 1}`,
      category: 'stamps',
      strokeGroup: group,
    });
    onAddSticker(created);
    setStickerDrawerOpen(true);
    setStatusNotice('Saved vector doodle to Sticker Drawer.');
  };

  const handleLassoDelete = () => {
    if (!selectionPageId || selectedIds.length === 0) return;
    updatePageElements(
      selectionPageId,
      (list) =>
        list.map((el) =>
          selectedIds.includes(el.id) ? { ...el, isDeleted: true, version: el.version + 1 } : el,
        ),
      'delete-selection',
    );
    setSelectedIds([]);
  };

  const handlePointerDownOnPage = (page: PageDescriptor, e: React.PointerEvent<HTMLElement>) => {
    onActivePageChange(page.pageId);
    const rect = e.currentTarget.getBoundingClientRect();
    const xPt = (e.clientX - rect.left) / zoom;
    const yPt = (e.clientY - rect.top) / zoom;

    const commands = fsmRef.current.process({
      kind: 'down',
      pointerId: e.pointerId,
      pointerType: (e.pointerType === 'pen' || e.pointerType === 'touch' ? e.pointerType : 'mouse'),
      x: xPt,
      y: yPt,
      tMs: e.timeStamp || Date.now(),
      button: e.button,
      buttons: e.buttons,
      pressure: e.pressure || 0.5,
      tiltX: e.tiltX || 0,
      tiltY: e.tiltY || 0,
    });
    const startCmd = commands.find(
      (c): c is Extract<typeof c, { type: 'stroke-start' | 'stroke-move' | 'stroke-end' | 'stroke-cancel' }> =>
        c.type === 'stroke-start',
    );
    if (!startCmd) return;

    const effectiveTool = startCmd.tool === 'eraser' ? 'eraser' : startCmd.tool === 'lasso' ? 'lasso' : tool;

    if (effectiveTool === 'text') {
      const spacing = getTemplateSpacingPt(page);
      const snappedY =
        page.kind !== 'pdf' && page.templateId !== 'blank'
          ? snapYToTemplateBaseline(yPt, 48, spacing)
          : yPt;
      const box = createMarkdownBoxElement({
        pageId: page.pageId,
        index: nextElementIndex(elementsByPage[page.pageId] ?? []),
        xPt,
        yPt: snappedY,
        widthPt: 260,
        heightPt: 64,
        markdown: 'New note — double-click to edit **Markdown** or `$x^2$`.',
      });
      updatePageElements(page.pageId, (list) => [...list, box], 'add-markdown');
      setEditingMarkdownId(box.id);
      return;
    }

    if (effectiveTool === 'sticky') {
      const sticky = createStickyNoteElement({
        pageId: page.pageId,
        index: nextElementIndex(elementsByPage[page.pageId] ?? []),
        xPt,
        yPt,
        stock: 'kraft',
        title: 'Sticky Note',
        markdown: 'Double-click to edit.',
      });
      updatePageElements(page.pageId, (list) => [...list, sticky], 'add-sticky');
      return;
    }

    if (effectiveTool === 'table') {
      const table = createMujiTableElement({
        pageId: page.pageId,
        index: nextElementIndex(elementsByPage[page.pageId] ?? []),
        xPt,
        yPt,
        rowsPt: [24, 24],
        colsPt: [96, 96],
        cells: {
          [tableCellKey(0, 0)]: { row: 0, col: 0, markdown: '**Column A**', align: 'left' },
          [tableCellKey(0, 1)]: { row: 0, col: 1, markdown: '**Column B**', align: 'left' },
          [tableCellKey(1, 0)]: { row: 1, col: 0, markdown: 'Value 1', align: 'left' },
          [tableCellKey(1, 1)]: { row: 1, col: 1, markdown: 'Value 2', align: 'left' },
        },
      });
      updatePageElements(page.pageId, (list) => [...list, table], 'add-table');
      return;
    }

    if (effectiveTool === 'lasso') {
      setSelectedIds([]);
      setLassoDrag({ pageId: page.pageId, startX: xPt, startY: yPt, currX: xPt, currY: yPt });
      return;
    }

    if (effectiveTool === 'pen' || effectiveTool === 'eraser' || effectiveTool === 'laser') {
      filterRef.current.reset();
      dwellRef.current.reset();
      const filtered = filterRef.current.filter({ x: xPt, y: yPt, tMs: startCmd.tMs });
      setActiveWetStroke({
        pageId: page.pageId,
        samples: [{ x: filtered.x, y: filtered.y, pressure: startCmd.pressure, tiltX: startCmd.tiltX, tiltY: startCmd.tiltY }],
        startMs: startCmd.tMs,
      });
    }
  };

  const handlePointerMoveOnPage = (page: PageDescriptor, e: React.PointerEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const xPt = (e.clientX - rect.left) / zoom;
    const yPt = (e.clientY - rect.top) / zoom;

    if (lassoDrag && lassoDrag.pageId === page.pageId) {
      setLassoDrag({ ...lassoDrag, currX: xPt, currY: yPt });
      return;
    }

    if (!activeWetStroke || activeWetStroke.pageId !== page.pageId) return;
    const tMs = e.timeStamp || Date.now();
    const filtered = filterRef.current.filter({ x: xPt, y: yPt, tMs });
    dwellRef.current.push(xPt * zoom, yPt * zoom, tMs);

    setActiveWetStroke((prev) =>
      prev && prev.pageId === page.pageId
        ? {
            ...prev,
            samples: [
              ...prev.samples,
              {
                x: filtered.x,
                y: filtered.y,
                pressure: e.pressure || 0.5,
                tiltX: e.tiltX || 0,
                tiltY: e.tiltY || 0,
              },
            ],
          }
        : prev,
    );
  };

  const handlePointerUpOnPage = (page: PageDescriptor, e: React.PointerEvent<HTMLElement>) => {
    const endMs = e.timeStamp || Date.now();
    fsmRef.current.process({
      kind: 'up',
      pointerId: e.pointerId,
      pointerType: (e.pointerType === 'pen' || e.pointerType === 'touch' ? e.pointerType : 'mouse'),
      x: 0,
      y: 0,
      tMs: endMs,
    });

    if (lassoDrag && lassoDrag.pageId === page.pageId) {
      const minX = Math.min(lassoDrag.startX, lassoDrag.currX);
      const maxX = Math.max(lassoDrag.startX, lassoDrag.currX);
      const minY = Math.min(lassoDrag.startY, lassoDrag.currY);
      const maxY = Math.max(lassoDrag.startY, lassoDrag.currY);
      const visible = filterVisibleElements(elementsByPage[page.pageId] ?? []);
      const hits = visible.filter(
        (el) =>
          el.parentId === null &&
          el.xPt + el.widthPt >= minX &&
          el.xPt <= maxX &&
          el.yPt + el.heightPt >= minY &&
          el.yPt <= maxY,
      );
      setSelectedIds(hits.map((h) => h.id));
      setLassoDrag(null);
      return;
    }

    if (!activeWetStroke || activeWetStroke.pageId !== page.pageId) return;
    const samples = activeWetStroke.samples;
    setActiveWetStroke(null);

    if (samples.length === 0 || tool === 'laser') return;

    const currentElements = elementsByPage[page.pageId] ?? [];

    if (tool === 'eraser') {
      const firstPt = samples[0]!;
      const lastPt = samples[samples.length - 1] ?? firstPt;
      const strokeMap = new Map<string, EraserStroke>();
      for (const el of currentElements) {
        if (el.type === 'stroke' && !el.isDeleted && el.parentId === null) {
          strokeMap.set(el.id, {
            id: el.id,
            pageId: el.pageId,
            sizePt: el.sizePt,
            locked: el.locked,
            capStart: el.capStart,
            capEnd: el.capEnd,
            points: decodeStrokeToSamples(el).map((p) => ({
              x: p.x,
              y: p.y,
              pressure: p.pressure,
              tiltMag: 0,
              tiltAzimuth: 0,
            })),
          });
        }
      }
      if (eraserMode === 'whole') {
        const ids = findWholeStrokesToErase(
          spatialRef.current,
          page.pageId,
          strokeMap,
          [firstPt.x, firstPt.y],
          [lastPt.x, lastPt.y],
          10,
        );
        if (ids.length > 0) {
          updatePageElements(
            page.pageId,
            (list) => list.map((el) => (ids.includes(el.id) ? { ...el, isDeleted: true } : el)),
            'erase-whole',
          );
        }
      } else {
        const nextList: CanvasElement[] = [];
        let changed = false;
        for (const el of currentElements) {
          const eraserStroke = el.type === 'stroke' ? strokeMap.get(el.id) : undefined;
          if (!eraserStroke) {
            nextList.push(el);
            continue;
          }
          const pieces = cutStroke(
            eraserStroke,
            [firstPt.x, firstPt.y],
            [lastPt.x, lastPt.y],
            8,
          );
          if (pieces.length === 1 && pieces[0]?.points.length === eraserStroke.points.length) {
            nextList.push(el);
          } else {
            changed = true;
            nextList.push({ ...el, isDeleted: true });
            for (const piece of pieces) {
              if (el.type === 'stroke') {
                nextList.push(
                  createInkStrokeElement({
                    id: piece.id,
                    pageId: el.pageId,
                    index: nextElementIndex(nextList),
                    brush: el.brush,
                    colorToken: el.colorToken,
                    sizePt: el.sizePt,
                    nibAngleRad: el.nibAngleRad,
                    capStart: piece.capStart,
                    capEnd: piece.capEnd,
                    samples: piece.points.map((pt, idx) => ({
                      x: pt.x,
                      y: pt.y,
                      pressure: pt.pressure,
                      tiltX: 0,
                      tiltY: 0,
                      dt: idx === 0 ? 0 : 12,
                    })),
                  }),
                );
              }
            }
          }
        }
        if (changed) {
          commitElements({ ...elementsByPage, [page.pageId]: nextList }, 'erase-split');
        }
      }
      return;
    }

    // Check 6-Gate Magic Scribble-to-Erase before committing ink
    const targets = new Map<
      string,
      { id: string; pageId: string; points: Vec2[]; locked: boolean; createdAtMs: number; isDeleted?: boolean }
    >();
    for (const el of currentElements) {
      if (el.type === 'stroke' && !el.isDeleted && el.parentId === null) {
        targets.set(el.id, {
          id: el.id,
          pageId: el.pageId,
          locked: el.locked,
          createdAtMs: 0,
          points: decodeStrokeToSamples(el).map((p) => [p.x, p.y] as Vec2),
        });
      }
    }
    const scribble = classifyScribbleErase(
      {
        tool: activePreset.brush,
        points: samples,
        startTimeMs: activeWetStroke.startMs,
        endTimeMs: endMs,
        zoom,
        pageId: page.pageId,
        strokeSizePt: activePreset.sizePt,
      },
      spatialRef.current,
      targets,
    );
    if (scribble.isScribbleErase && scribble.targetIds.length > 0) {
      updatePageElements(
        page.pageId,
        (list) =>
          list.map((el) =>
            scribble.targetIds.includes(el.id) ? { ...el, isDeleted: true } : el,
          ),
        'scribble-erase',
      );
      setStatusNotice(`Scribble-to-Erase removed ${scribble.targetIds.length} stroke(s).`);
      return;
    }

    // Check Hold-to-Snap dwell shape recognition
    if (dwellRef.current.hasTriggered) {
      const snapped = trySnapShape(samples.map((p) => [p.x, p.y] as Vec2));
      if (snapped) {
        const xs = snapped.pointsPt.map((p) => p[0]);
        const ys = snapped.pointsPt.map((p) => p[1]);
        const minX = Math.min(...xs);
        const minY = Math.min(...ys);
        const maxX = Math.max(...xs);
        const maxY = Math.max(...ys);
        const shapeEl: GeometricShapeElement = {
          id: createUuid(),
          type: 'shape',
          pageId: page.pageId,
          index: nextElementIndex(currentElements),
          layer: 'ink-and-shapes',
          xPt: minX,
          yPt: minY,
          widthPt: Math.max(4, maxX - minX),
          heightPt: Math.max(4, maxY - minY),
          angleRad: snapped.angleRad ?? 0,
          version: 1,
          versionNonce: 1,
          isDeleted: false,
          locked: false,
          parentId: null,
          shape: snapped.shape,
          strokeToken: activePreset.colorToken,
          fillToken: null,
          strokeWidthPt: activePreset.sizePt,
          pointsPt: snapped.pointsPt.map((p) => [p[0], p[1]]),
        };
        updatePageElements(page.pageId, (list) => [...list, shapeEl], 'hold-to-snap');
        setStatusNotice(`Snapped shape: ${snapped.shape}.`);
        return;
      }
    }

    // Commit normal stroke
    const committed = createInkStrokeElement({
      pageId: page.pageId,
      index: nextElementIndex(currentElements),
      brush: activePreset.brush,
      colorToken: activePreset.colorToken,
      sizePt: activePreset.sizePt,
      nibAngleRad: activePreset.nibAngleRad,
      samples: makeStrokeSamples(
        samples.map((p) => [p.x, p.y] as const),
        samples[0]?.pressure ?? 0.55,
      ),
    });
    updatePageElements(page.pageId, (list) => [...list, committed], 'add-stroke');
  };

  const textLayerMode: TextLayerToolMode = altHeld
    ? 'alt-hold'
    : tool === 'select'
      ? 'text-select'
      : 'draw';
  const textLayerPointerEvents = getTextLayerPointerEvents(textLayerMode);

  const effectiveNightPaper = themeMode === 'night' && slideNightMode === 'smart-night';
  const dimmedDaylightSlide = themeMode === 'night' && slideNightMode === 'dimmed-daylight';

  const toolButtons: readonly {
    id: WorkspaceTool;
    label: string;
    icon: React.ReactNode;
  }[] = [
    { id: 'select', label: 'Select', icon: <MousePointer2 size={14} strokeWidth={1.75} /> },
    { id: 'pen', label: 'Pen', icon: <PenTool size={14} strokeWidth={1.75} /> },
    { id: 'eraser', label: 'Eraser', icon: <Eraser size={14} strokeWidth={1.75} /> },
    { id: 'lasso', label: 'Lasso', icon: <Lasso size={14} strokeWidth={1.75} /> },
    { id: 'text', label: 'Text', icon: <Type size={14} strokeWidth={1.75} /> },
    { id: 'sticky', label: 'Sticky', icon: <StickyNote size={14} strokeWidth={1.75} /> },
    { id: 'table', label: 'Table', icon: <Table2 size={14} strokeWidth={1.75} /> },
    { id: 'laser', label: 'Laser', icon: <Pointer size={14} strokeWidth={1.75} /> },
  ];

  const renderToolRail = () => (
    <aside
      data-testid="workspace-tool-rail"
      data-dock-side={dockSide}
      aria-label="Study tools rail"
      className="cia-ws-tool-rail"
      style={{
        order: dockSide === 'left' ? 0 : 2,
        borderRight: dockSide === 'left' ? '1px solid var(--cia-border-hairline)' : undefined,
        borderLeft: dockSide === 'right' ? '1px solid var(--cia-border-hairline)' : undefined,
      }}
    >
      <Button
        size="sm"
        variant="ghost"
        iconOnly
        aria-label={dockSide === 'left' ? 'Dock Right' : 'Dock Left'}
        title={dockSide === 'left' ? 'Dock Right' : 'Dock Left'}
        onClick={() => setDockSide((prev) => (prev === 'left' ? 'right' : 'left'))}
      >
        {dockSide === 'left' ? (
          <PanelRight size={14} strokeWidth={1.75} />
        ) : (
          <PanelLeft size={14} strokeWidth={1.75} />
        )}
      </Button>

      <Divider />

      {toolButtons.map((btn) => (
        <Button
          key={btn.id}
          size="sm"
          variant="ghost"
          iconOnly
          active={tool === btn.id}
          aria-label={btn.label}
          title={btn.label}
          onClick={() => setTool(btn.id)}
        >
          {btn.icon}
        </Button>
      ))}

      {tool === 'eraser' && (
        <Button
          size="sm"
          variant="secondary"
          aria-label={`Eraser mode: ${eraserMode}`}
          title={`Toggle eraser mode (${eraserMode})`}
          onClick={() => setEraserMode((m) => (m === 'split' ? 'whole' : 'split'))}
          style={{ fontSize: 9, padding: '0 3px', height: 20, width: '100%' }}
        >
          {eraserMode === 'split' ? 'Split' : 'Full'}
        </Button>
      )}

      <Divider />

      {/* Pinned Pen Tray (6 one-tap presets from DEFAULT_PINNED_PEN_PRESETS) */}
      <div aria-label="Pinned Pen Tray" style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'center' }}>
        {DEFAULT_PINNED_PEN_PRESETS.map((preset) => {
          const ink = resolveInkColorForTheme(preset.colorToken, themeMode);
          const isActive = activePreset.id === preset.id && tool === 'pen';
          const dotPx = Math.min(8, Math.max(4, Math.round(preset.sizePt > 4 ? 7 : preset.sizePt * 3)));
          return (
            <button
              key={preset.id}
              type="button"
              aria-label={preset.label}
              title={preset.label}
              aria-pressed={isActive}
              onClick={() => {
                setActivePreset(preset);
                setTool('pen');
              }}
              style={{
                width: 28,
                height: 28,
                padding: 0,
                border: `1px solid ${isActive ? 'var(--cia-accent-crimson)' : 'var(--cia-border-hairline)'}`,
                borderRadius: 'var(--cia-radius-xs)',
                backgroundColor: isActive ? 'var(--cia-accent-crimson-tint)' : 'var(--cia-bg-surface-elevated)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              {preset.brush === 'chisel-highlighter' ? (
                <Highlighter size={12} strokeWidth={1.75} style={{ color: ink.hex }} />
              ) : (
                <span
                  className="cia-ink-dot cia-allow-ink-dot"
                  style={{
                    width: dotPx,
                    height: dotPx,
                    backgroundColor: ink.hex,
                    borderRadius: '50%', /* cia-allow-ink-dot */
                  }}
                />
              )}
            </button>
          );
        })}
      </div>
    </aside>
  );

  // Canvas world size computed directly from placements
  const stageBounds = useMemo(() => {
    if (placements.length === 0) {
      return { minX: 0, minY: 0, width: 595.28 + 48, height: 841.89 + 48 };
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pl of placements) {
      const w = pl.boundsPt?.w ?? 595.28;
      const h = pl.boundsPt?.h ?? 841.89;
      if (pl.worldOriginXPt < minX) minX = pl.worldOriginXPt;
      if (pl.worldOriginXPt + w > maxX) maxX = pl.worldOriginXPt + w;
      if (pl.worldOriginYPt < minY) minY = pl.worldOriginYPt;
      if (pl.worldOriginYPt + h > maxY) maxY = pl.worldOriginYPt + h;
    }
    return {
      minX,
      minY,
      width: maxX - minX + 48,
      height: maxY - minY + 48,
    };
  }, [placements]);

  return (
    <div className="cia-ws-shell" data-testid="study-workspace-view">
      <style>{WORKSPACE_CSS}</style>

      {/* Top Rectilinear Workspace Toolbar */}
      <Rail
        side="top"
        as="header"
        style={{
          minHeight: 42,
          padding: '4px 12px',
          gap: 6,
          flexWrap: 'wrap',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <Button size="sm" variant="ghost" onClick={onBackToOverview}>
            <ArrowLeft size={12} strokeWidth={1.75} />
            <span>Back to Overview</span>
          </Button>
          <Divider orientation="vertical" style={{ height: 18 }} />
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--cia-text-primary)' }}>
            {notebook.title}
          </span>
          <Badge tabular>
            p. {String(activePageIndex + 1).padStart(3, '0')} / {String(pages.length).padStart(3, '0')}
          </Badge>
          <div role="group" aria-label="Page layout mode" style={{ display: 'flex', gap: 2 }}>
            {(['continuous-vertical', 'single-page', 'two-page-spread'] as const).map((m) => (
              <Button
                key={m}
                size="sm"
                variant="ghost"
                active={viewMode === m}
                onClick={() => setViewMode(m)}
              >
                {m === 'continuous-vertical' ? 'Scroll' : m === 'single-page' ? 'Single' : 'Spread'}
              </Button>
            ))}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <Button
              size="sm"
              variant="ghost"
              aria-label="Zoom out"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
            >
              -
            </Button>
            <span className="cia-tabular" style={{ fontSize: 11, minWidth: 34, textAlign: 'center' }}>
              {Math.round(zoom * 100)}%
            </span>
            <Button
              size="sm"
              variant="ghost"
              aria-label="Zoom in"
              onClick={() => setZoom((z) => Math.min(2.0, Number((z + 0.15).toFixed(2))))}
            >
              +
            </Button>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {/* Night Desk 3-Mode Slide Selector */}
          <div
            role="group"
            aria-label="Night Desk slide mode"
            style={{
              display: 'flex',
              border: '1px solid var(--cia-border-hairline)',
              borderRadius: 'var(--cia-radius-xs)',
              overflow: 'hidden',
            }}
          >
            {(
              [
                { id: 'smart-night', label: 'Smart Night' },
                { id: 'dimmed-daylight', label: 'Dimmed Daylight' },
                { id: 'daylight-preview', label: 'Daylight Preview' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={slideNightMode === opt.id}
                onClick={() => onSlideNightModeChange(opt.id)}
                style={{
                  border: 0,
                  borderLeft: opt.id === 'smart-night' ? undefined : '1px solid var(--cia-border-hairline)',
                  padding: '0 7px',
                  height: 24,
                  fontSize: 10.5,
                  cursor: 'pointer',
                  backgroundColor:
                    slideNightMode === opt.id
                      ? 'var(--cia-accent-crimson-tint)'
                      : 'var(--cia-bg-surface)',
                  color:
                    slideNightMode === opt.id
                      ? 'var(--cia-accent-crimson)'
                      : 'var(--cia-text-secondary)',
                  fontWeight: slideNightMode === opt.id ? 600 : 400,
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <Button
            size="sm"
            variant="secondary"
            active={focusPauseGifs}
            aria-pressed={focusPauseGifs}
            onClick={() => setFocusPauseGifs((p) => !p)}
          >
            <Pause size={11} strokeWidth={1.75} />
            <span>Focus: Pause GIFs</span>
          </Button>

          <Button
            size="sm"
            variant="ghost"
            iconOnly
            aria-label="Undo"
            disabled={historyCounts.undo === 0}
            onClick={handleUndo}
          >
            <Undo2 size={13} strokeWidth={1.75} />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            iconOnly
            aria-label="Redo"
            disabled={historyCounts.redo === 0}
            onClick={handleRedo}
          >
            <Redo2 size={13} strokeWidth={1.75} />
          </Button>

          <Button
            size="sm"
            variant="secondary"
            active={stickerDrawerOpen}
            onClick={() => setStickerDrawerOpen((o) => !o)}
          >
            <Shapes size={12} strokeWidth={1.75} />
            <span>Stickers</span>
          </Button>

          <Button size="sm" variant="secondary" onClick={onOpenGoogleModal}>
            Drive / Docs
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onOpenGeminiDrawer('ask-notebook', null)}
          >
            AI Study
          </Button>

          <Button
            size="sm"
            variant="secondary"
            disabled={exportingPdf}
            onClick={() => void handleExportPdf()}
          >
            <Download size={12} strokeWidth={1.75} />
            <span>Export PDF</span>
          </Button>

          <Button
            size="sm"
            variant="ghost"
            iconOnly
            aria-label={theme === 'night-desk' ? 'Switch to Light Desk' : 'Switch to Night Desk'}
            onClick={toggleTheme}
          >
            {theme === 'night-desk' ? (
              <Sun size={13} strokeWidth={1.75} />
            ) : (
              <Moon size={13} strokeWidth={1.75} />
            )}
          </Button>

          <SyncStatusIndicator status="offline" />
        </div>
      </Rail>

      {statusNotice && (
        <div
          role="status"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '4px 12px',
            borderBottom: '1px solid var(--cia-border-hairline)',
            backgroundColor: 'var(--cia-bg-surface-elevated)',
            fontSize: 11,
            color: 'var(--cia-text-secondary)',
          }}
        >
          <span>{statusNotice}</span>
          <Button size="sm" variant="ghost" onClick={() => setStatusNotice(null)}>
            Dismiss
          </Button>
        </div>
      )}

      {/* Workspace Middle: Left/Right Docked Rail + 7-Layer Scrollable Stage + Sticker Drawer */}
      <div className="cia-ws-body">
        {renderToolRail()}

        <div className="cia-ws-stage-scroll">
          <div
            data-testid="workspace-surface-stage"
            data-view-mode={viewMode}
            data-slide-night-mode={slideNightMode}
            style={{
              position: 'relative',
              width: stageBounds.width * zoom,
              height: stageBounds.height * zoom,
              margin: '0 auto',
              flexShrink: 0,
            }}
          >
            {placements.map((placement) => {
              const page = pageById.get(placement.pageId);
              if (!page) return null;
              const pageIdx = pages.findIndex((p) => p.pageId === page.pageId);
              const w = placement.boundsPt?.w ?? 595.28;
              const h = placement.boundsPt?.h ?? 841.89;
              const leftPx = (placement.worldOriginXPt - stageBounds.minX + 24) * zoom;
              const topPx = (placement.worldOriginYPt - stageBounds.minY + 24) * zoom;

              const rawElements = elementsByPage[page.pageId] ?? [];
              const visibleElements = filterVisibleElements(rawElements);

              const highlighterStrokes = visibleElements.filter(
                (el): el is InkStrokeElement =>
                  el.type === 'stroke' &&
                  el.brush === 'chisel-highlighter' &&
                  el.parentId === null,
              );
              const inkStrokes = visibleElements.filter(
                (el): el is InkStrokeElement =>
                  el.type === 'stroke' &&
                  el.brush !== 'chisel-highlighter' &&
                  el.parentId === null,
              );
              const shapes = visibleElements.filter(
                (el): el is GeometricShapeElement => el.type === 'shape',
              );
              const markdownBoxes = visibleElements.filter(
                (el): el is MarkdownTextBoxElement => el.type === 'markdown',
              );
              const tables = visibleElements.filter(
                (el): el is TableElement => el.type === 'table',
              );
              const stickies = visibleElements.filter(
                (el): el is StickyNoteElement => el.type === 'sticky',
              );
              const gifs = visibleElements.filter(
                (el): el is GifElement => el.type === 'gif',
              );
              const vectorStickers = visibleElements.filter(
                (el) => el.type === 'stroke_group_sticker',
              );
              const images = visibleElements.filter(
                (el) => el.type === 'image',
              );

              const sheetBg = effectiveNightPaper
                ? 'var(--cia-paper-night-slate)'
                : 'var(--cia-paper-ivory)';

              const isJumpTarget = jumpHighlight?.pageId === page.pageId;
              const hasSelectionHere =
                selectionPageId === page.pageId && selectionRectPt !== null;

              return (
                <section
                  key={page.pageId}
                  data-testid={`workspace-page-${page.pageId}`}
                  data-page-number={pageIdx + 1}
                  data-slide-night-mode={slideNightMode}
                  aria-label={`Page ${pageIdx + 1}`}
                  onPointerDown={(e) => handlePointerDownOnPage(page, e)}
                  onPointerMove={(e) => handlePointerMoveOnPage(page, e)}
                  onPointerUp={(e) => handlePointerUpOnPage(page, e)}
                  style={{
                    position: 'absolute',
                    left: leftPx,
                    top: topPx,
                    width: w * zoom,
                    height: h * zoom,
                    backgroundColor: sheetBg,
                    border: `1px solid ${activePage?.pageId === page.pageId ? 'var(--cia-border-strong)' : 'var(--cia-border-hairline)'}`,
                    borderRadius: 'var(--cia-radius-xs)',
                    boxShadow: 'var(--cia-shadow-sheet)',
                    overflow: 'hidden',
                    isolation: 'isolate',
                    touchAction: tool === 'select' && !allowFingerDraw ? 'auto' : 'none',
                  }}
                >
                  {/* Layer 0: Paper stock & pixel-snapped vector template */}
                  <div
                    data-layer="0"
                    style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
                  >
                    <PaperTemplateLayer
                      page={page}
                      zoom={zoom}
                      isNightPaper={effectiveNightPaper}
                    />
                  </div>

                  {/* Layer 1: PDF slide underlay / preview (honors slideNightMode) */}
                  <div
                    data-layer="1"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      pointerEvents: 'none',
                      filter: dimmedDaylightSlide ? 'brightness(0.88)' : undefined,
                      mixBlendMode:
                        themeMode === 'light' && page.kind === 'pdf' ? 'multiply' : 'normal',
                    }}
                  >
                    {page.kind === 'pdf' && (
                      <div
                        data-testid={`pdf-underlay-${page.pageId}`}
                        data-night-mode={slideNightMode}
                        style={{
                          position: 'absolute',
                          inset: 0,
                          padding: 28 * zoom,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 10 * zoom,
                          backgroundColor: effectiveNightPaper
                            ? SMART_NIGHT_COLORS.background
                            : '#FAF9F6',
                          color: effectiveNightPaper
                            ? SMART_NIGHT_COLORS.foreground
                            : '#23211E',
                        }}
                      >
                        <div
                          style={{
                            borderBottom: `1px solid ${effectiveNightPaper ? '#3B3730' : '#DFDBD2'}`,
                            paddingBottom: 6 * zoom,
                            fontSize: 11 * zoom,
                            opacity: 0.72,
                            display: 'flex',
                            justifyContent: 'space-between',
                          }}
                        >
                          <span>{notebook.title}</span>
                          <span className="cia-tabular">Slide {page.sourcePageIndex + 1}</span>
                        </div>
                        <div style={{ fontSize: 16 * zoom, fontWeight: 600 }}>
                          {page.sourcePageIndex === 0
                            ? 'Lecture Overview & Key Energetics'
                            : `Lecture Slide ${page.sourcePageIndex + 1}`}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Layer 2: Isolated Chisel Highlighter canvas */}
                  <div
                    data-layer="2"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      pointerEvents: 'none',
                      mixBlendMode: effectiveNightPaper ? 'screen' : 'multiply',
                      opacity: effectiveNightPaper ? 0.28 : 0.38,
                    }}
                  >
                    <StrokeCanvasLayer
                      widthPt={w}
                      heightPt={h}
                      zoom={zoom}
                      strokes={highlighterStrokes}
                      themeMode={effectiveNightPaper ? 'night' : 'light'}
                      testId={`layer-2-highlighter-${page.pageId}`}
                    />
                  </div>

                  {/* Layer 3: Committed static ink & Hold-to-Snap shapes */}
                  <div
                    data-layer="3"
                    style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
                  >
                    <StrokeCanvasLayer
                      widthPt={w}
                      heightPt={h}
                      zoom={zoom}
                      strokes={inkStrokes}
                      shapes={shapes}
                      themeMode={effectiveNightPaper ? 'night' : 'light'}
                      testId={`layer-3-ink-${page.pageId}`}
                    />
                  </div>

                  {/* Layer 4: Wet-ink active pointer stroke overlay */}
                  <div
                    data-layer="4"
                    style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
                  >
                    {activeWetStroke?.pageId === page.pageId && tool !== 'eraser' && (
                      <StrokeCanvasLayer
                        widthPt={w}
                        heightPt={h}
                        zoom={zoom}
                        strokes={[
                          createInkStrokeElement({
                            id: 'wet-preview',
                            pageId: page.pageId,
                            index: 'z0',
                            brush: activePreset.brush,
                            colorToken:
                              tool === 'laser' ? 'ink-crimson' : activePreset.colorToken,
                            sizePt: tool === 'laser' ? 2.5 : activePreset.sizePt,
                            nibAngleRad: activePreset.nibAngleRad,
                            samples: makeStrokeSamples(
                              activeWetStroke.samples.map((p) => [p.x, p.y] as const),
                              0.6,
                            ),
                          }),
                        ]}
                        themeMode={effectiveNightPaper ? 'night' : 'light'}
                        testId={`layer-4-wet-${page.pageId}`}
                      />
                    )}
                  </div>

                  {/* Layer 5: Selectable PDF text layer gated by getTextLayerPointerEvents */}
                  <div
                    data-layer="5"
                    data-testid={`layer-5-text-${page.pageId}`}
                    style={{
                      position: 'absolute',
                      inset: 0,
                      pointerEvents: textLayerPointerEvents,
                    }}
                  />

                  {/* Layer 6: Synchronized DOM World Overlay */}
                  <div
                    data-layer="6"
                    style={{ position: 'absolute', inset: 0, pointerEvents: 'auto' }}
                  >
                    {/* Raster / Camera Capture Images */}
                    {images.map((img) => (
                      <div
                        key={img.id}
                        style={{
                          position: 'absolute',
                          left: img.xPt * zoom,
                          top: img.yPt * zoom,
                          width: img.widthPt * zoom,
                          height: img.heightPt * zoom,
                          border: '1px solid var(--cia-border-hairline)',
                          borderRadius: 'var(--cia-radius-xs)',
                          backgroundColor: 'var(--cia-bg-surface-subtle)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: 10.5,
                          color: 'var(--cia-text-muted)',
                        }}
                      >
                        {img.alt ?? 'Image'}
                      </div>
                    ))}

                    {/* Markdown + KaTeX Boxes (Y snapped to template baseline) */}
                    {markdownBoxes.map((box) => {
                      const snappedY =
                        box.snapToTemplateLines && page.kind !== 'pdf' && page.templateId !== 'blank'
                          ? snapYToTemplateBaseline(box.yPt, 48, getTemplateSpacingPt(page))
                          : box.yPt;
                      const isEditing = editingMarkdownId === box.id;
                      const isSelected = selectedIds.includes(box.id);
                      return (
                        <div
                          key={box.id}
                          data-testid={`markdown-box-${box.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedIds([box.id]);
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            setEditingMarkdownId(box.id);
                          }}
                          style={{
                            position: 'absolute',
                            left: box.xPt * zoom,
                            top: snappedY * zoom,
                            width: box.widthPt * zoom,
                            minHeight: box.heightPt * zoom,
                            padding: '6px 8px',
                            border: `1px solid ${isSelected ? 'var(--cia-accent-crimson)' : 'transparent'}`,
                            borderRadius: 'var(--cia-radius-xs)',
                            color: effectiveNightPaper ? '#EAE5DC' : '#23211E',
                            fontFamily:
                              box.fontFamily === 'serif'
                                ? 'var(--cia-font-serif)'
                                : box.fontFamily === 'mono'
                                  ? 'var(--cia-font-mono)'
                                  : 'var(--cia-font-sans)',
                            fontSize: box.fontSizePt * zoom,
                            lineHeight: 1.45,
                          }}
                        >
                          {isEditing ? (
                            <textarea
                              autoFocus
                              value={box.markdown}
                              onChange={(e) =>
                                updatePageElements(
                                  page.pageId,
                                  (list) =>
                                    list.map((item) =>
                                      item.id === box.id
                                        ? { ...item, markdown: e.target.value, version: item.version + 1 }
                                        : item,
                                    ),
                                  'edit-markdown',
                                )
                              }
                              onBlur={() => setEditingMarkdownId(null)}
                              rows={4}
                              style={{
                                width: '100%',
                                border: '1px solid var(--cia-border-strong)',
                                borderRadius: 'var(--cia-radius-xs)',
                                backgroundColor: 'var(--cia-bg-surface)',
                                color: 'var(--cia-text-primary)',
                                fontFamily: 'var(--cia-font-mono)',
                                fontSize: 11,
                                padding: 6,
                              }}
                            />
                          ) : (
                            <div dangerouslySetInnerHTML={{ __html: safeMarkdownHtml(box.markdown) }} />
                          )}
                        </div>
                      );
                    })}

                    {/* Muji Tables */}
                    {tables.map((tbl) => (
                      <MujiTableOverlay
                        key={tbl.id}
                        table={tbl}
                        zoom={zoom}
                        isSelected={selectedIds.includes(tbl.id)}
                        onSelect={() => setSelectedIds([tbl.id])}
                        onUpdateCell={(row, col, markdown) => {
                          const cellKey = tableCellKey(row, col);
                          updatePageElements(
                            page.pageId,
                            (list) =>
                              list.map((el) =>
                                el.id === tbl.id && el.type === 'table'
                                  ? {
                                      ...el,
                                      cells: {
                                        ...el.cells,
                                        [cellKey]: {
                                          row,
                                          col,
                                          markdown,
                                          align: el.cells[cellKey]?.align ?? 'left',
                                        },
                                      },
                                      version: el.version + 1,
                                    }
                                  : el,
                              ),
                            'edit-table-cell',
                          );
                        }}
                      />
                    ))}

                    {/* Collapsible Matte Sticky Notes (with child parentId ink via filterVisibleElements) */}
                    {stickies.map((st) => {
                      const childStrokes = visibleElements.filter(
                        (el): el is InkStrokeElement =>
                          el.type === 'stroke' && el.parentId === st.id,
                      );
                      return (
                        <StickyNoteOverlay
                          key={st.id}
                          sticky={st}
                          childStrokes={childStrokes}
                          zoom={zoom}
                          themeMode={effectiveNightPaper ? 'night' : 'light'}
                          isSelected={selectedIds.includes(st.id)}
                          onSelect={() => setSelectedIds([st.id])}
                          onToggleCollapse={() =>
                            updatePageElements(
                              page.pageId,
                              (list) =>
                                list.map((el) =>
                                  el.id === st.id && el.type === 'sticky'
                                    ? toggleStickyCollapsed(el)
                                    : el,
                                ),
                              'toggle-sticky',
                            )
                          }
                          onUpdateMarkdown={(markdown) =>
                            updatePageElements(
                              page.pageId,
                              (list) =>
                                list.map((el) =>
                                  el.id === st.id && el.type === 'sticky'
                                    ? { ...el, markdown, version: el.version + 1 }
                                    : el,
                                ),
                              'edit-sticky',
                            )
                          }
                        />
                      );
                    })}

                    {/* Pauseable GIF Cards */}
                    {gifs.map((gif) => (
                      <GifCardOverlay
                        key={gif.id}
                        element={gif}
                        zoom={zoom}
                        frameIndex={gifTickSnapshot[gif.id] ?? gif.pausedFrame}
                        effectivelyPaused={focusPauseGifs || gif.paused}
                        themeMode={effectiveNightPaper ? 'night' : 'light'}
                        previewUrl={stickerPreviewUrls[gif.assetSha256]}
                        onTogglePaused={() => {
                          gifSchedulerRef.current.toggleGifPaused(gif.id);
                          updatePageElements(
                            page.pageId,
                            (list) =>
                              list.map((el) =>
                                el.id === gif.id && el.type === 'gif'
                                  ? { ...el, paused: !el.paused, version: el.version + 1 }
                                  : el,
                              ),
                            'toggle-gif',
                          );
                        }}
                      />
                    ))}

                    {/* Vector StrokeGroup Stickers (native <canvas>, zero raw DOM <svg>) */}
                    {vectorStickers.map((vs) =>
                      vs.type === 'stroke_group_sticker' ? (
                        <div
                          key={vs.id}
                          data-testid={`vector-sticker-${vs.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedIds([vs.id]);
                          }}
                          style={{
                            position: 'absolute',
                            left: vs.xPt * zoom,
                            top: vs.yPt * zoom,
                            border: selectedIds.includes(vs.id)
                              ? '1px dashed var(--cia-accent-crimson)'
                              : undefined,
                            cursor: 'pointer',
                          }}
                        >
                          <StrokeGroupPreviewCanvas
                            sticker={vs.sticker}
                            widthPx={Math.round(vs.widthPt * zoom)}
                            heightPx={Math.round(vs.heightPt * zoom)}
                            themeMode={effectiveNightPaper ? 'night' : 'light'}
                          />
                        </div>
                      ) : null,
                    )}

                    {/* Active Lasso Drag Marquee */}
                    {lassoDrag?.pageId === page.pageId && (
                      <div
                        style={{
                          position: 'absolute',
                          left: Math.min(lassoDrag.startX, lassoDrag.currX) * zoom,
                          top: Math.min(lassoDrag.startY, lassoDrag.currY) * zoom,
                          width: Math.abs(lassoDrag.currX - lassoDrag.startX) * zoom,
                          height: Math.abs(lassoDrag.currY - lassoDrag.startY) * zoom,
                          border: '1px dashed var(--cia-accent-crimson)',
                          backgroundColor: 'rgba(158, 59, 51, 0.06)',
                          pointerEvents: 'none',
                        }}
                      />
                    )}

                    {/* Selected Marquee + Plain-Typography Lasso Action Strip */}
                    {hasSelectionHere && selectionRectPt && (
                      <>
                        <div
                          aria-hidden="true"
                          style={{
                            position: 'absolute',
                            left: selectionRectPt.x * zoom,
                            top: selectionRectPt.y * zoom,
                            width: selectionRectPt.w * zoom,
                            height: selectionRectPt.h * zoom,
                            border: '1px dashed var(--cia-accent-crimson)',
                            pointerEvents: 'none',
                          }}
                        >
                          {[
                            { top: -2, left: -2 },
                            { top: -2, right: -2 },
                            { bottom: -2, left: -2 },
                            { bottom: -2, right: -2 },
                          ].map((pos, i) => (
                            <span
                              key={i}
                              style={{
                                position: 'absolute',
                                width: 4,
                                height: 4,
                                backgroundColor: 'var(--cia-bg-surface)',
                                border: '1px solid var(--cia-accent-crimson)',
                                ...pos,
                              }}
                            />
                          ))}
                        </div>

                        <div
                          role="toolbar"
                          aria-label="Selection actions"
                          onPointerDown={(e) => e.stopPropagation()}
                          style={{
                            position: 'absolute',
                            left: Math.max(8, selectionRectPt.x * zoom),
                            top: Math.max(8, (selectionRectPt.y - 34) * zoom),
                            display: 'flex',
                            alignItems: 'center',
                            gap: 2,
                            padding: '2px 4px',
                            border: '1px solid var(--cia-border-strong)',
                            borderRadius: 'var(--cia-radius-sm)',
                            backgroundColor: 'var(--cia-bg-surface)',
                            boxShadow: 'var(--cia-shadow-sheet)',
                            zIndex: 20,
                            flexWrap: 'nowrap',
                          }}
                        >
                          <Button size="sm" variant="ghost" onClick={handleLassoRecolor}>
                            Recolor
                          </Button>
                          <Button size="sm" variant="ghost" onClick={handleLassoCopy}>
                            Copy
                          </Button>
                          <Button size="sm" variant="ghost" onClick={handleLassoSaveSticker}>
                            Save Sticker
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => onOpenGeminiDrawer('transcribe', buildLassoPayload())}
                          >
                            Transcribe
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => onOpenGeminiDrawer('explain', buildLassoPayload())}
                          >
                            Explain
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              const payload = buildLassoPayload();
                              if (!payload) return;
                              onCreateReviewCardFromSelection?.({
                                pageId: payload.pageId,
                                rectPt: payload.rectPt,
                                frontMarkdown: `Explain the highlighted region on Page ${payload.pageNumber}.`,
                                backMarkdown: payload.slideText ?? 'Review source annotation.',
                              });
                              setStatusNotice(`Created review card linked to Page ${payload.pageNumber}.`);
                            }}
                          >
                            Create Card
                          </Button>
                          <Button size="sm" variant="danger" onClick={handleLassoDelete}>
                            Delete
                          </Button>
                        </div>
                      </>
                    )}

                    {/* Jump-to-Source Crimson Rectilinear Frame (1800ms) */}
                    {isJumpTarget && jumpHighlight && (
                      <div
                        data-testid="jump-highlight-frame"
                        aria-label="Source highlight frame"
                        style={{
                          position: 'absolute',
                          left: jumpHighlight.rectPt.x * zoom,
                          top: jumpHighlight.rectPt.y * zoom,
                          width: jumpHighlight.rectPt.w * zoom,
                          height: jumpHighlight.rectPt.h * zoom,
                          border: '1.5px solid var(--cia-accent-crimson)',
                          borderRadius: 'var(--cia-radius-xs)',
                          backgroundColor: 'rgba(158, 59, 51, 0.08)',
                          pointerEvents: 'none',
                          zIndex: 30,
                        }}
                      />
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </div>

        <div
          style={{
            order: dockSide === 'left' ? 2 : 0,
            display: stickerDrawerOpen ? 'flex' : 'none',
            flexShrink: 0,
          }}
        >
          <StickerDrawer
            open={stickerDrawerOpen}
            userId={userId}
            stickers={stickers}
            side={dockSide === 'left' ? 'right' : 'left'}
            focusPauseGifs={focusPauseGifs}
            previewUrlsBySha={stickerPreviewUrls}
            onClose={() => setStickerDrawerOpen(false)}
            onAddSticker={onAddSticker}
            onDeleteSticker={onDeleteSticker}
            onStampSticker={handleStampSticker}
          />
        </div>
      </div>

      {/* Phone (< 640px) Responsive Bottom Ink Bar */}
      <div className="cia-ws-phone-bar" aria-label="Mobile ink bar">
        <Button
          size="sm"
          variant={allowFingerDraw ? 'primary' : 'secondary'}
          aria-pressed={allowFingerDraw}
          onClick={() => setAllowFingerDraw((prev) => !prev)}
        >
          {allowFingerDraw ? 'Finger Draw' : 'Scroll'}
        </Button>

        <Button size="sm" variant="secondary" onClick={handleQuickAddSticky}>
          <Plus size={12} strokeWidth={1.75} />
          <span>Sticky</span>
        </Button>

        <div style={{ display: 'flex', gap: 4 }}>
          <Button
            size="sm"
            variant="ghost"
            iconOnly
            aria-label="Undo"
            disabled={historyCounts.undo === 0}
            onClick={handleUndo}
          >
            <Undo2 size={14} strokeWidth={1.75} />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            iconOnly
            aria-label="Redo"
            disabled={historyCounts.redo === 0}
            onClick={handleRedo}
          >
            <Redo2 size={14} strokeWidth={1.75} />
          </Button>
        </div>

        <Button
          size="sm"
          variant="secondary"
          onClick={() => cameraInputRef.current?.click()}
        >
          <Camera size={12} strokeWidth={1.75} />
          <span>Camera</span>
        </Button>
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          aria-label="Capture whiteboard photo"
          onChange={(e) => {
            void handleCameraCapture(e);
          }}
          style={{ display: 'none' }}
        />
      </div>
    </div>
  );
}
