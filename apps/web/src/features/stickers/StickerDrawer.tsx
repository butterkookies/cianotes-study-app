import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Badge,
  Button,
  TabStrip,
  useTheme,
  type TabItem,
} from '@cianotes/design-system';
import {
  UserStickerSchema,
  type StickerCategory,
  type StrokeGroupSticker,
  type UserSticker,
} from '@cianotes/shared-types';
import {
  buildStrokeOutline,
  resolveInkColorForTheme,
} from '@cianotes/canvas-engine';
import { decodeStrokePointsFromB64 } from '@cianotes/sync-client';
import { Plus, Trash2, Upload, X } from 'lucide-react';
import {
  BUILTIN_GIF_SHAS,
  createUuid,
  isBuiltInStickerId,
  sha256Hex,
  validateStickerUploadBytes,
} from './stickerStore.js';

export interface StickerDrawerProps {
  open: boolean;
  userId: string;
  stickers: readonly UserSticker[];
  side?: 'left' | 'right';
  focusPauseGifs?: boolean;
  previewUrlsBySha?: Readonly<Record<string, string>>;
  onClose: () => void;
  onAddSticker: (sticker: UserSticker, previewUrl?: string) => void;
  onDeleteSticker: (stickerId: string) => void;
  onStampSticker: (sticker: UserSticker) => void;
}

const STICKER_TABS: readonly TabItem<StickerCategory>[] = [
  { id: 'diagrams', label: 'Diagrams' },
  { id: 'stamps', label: 'Stamps' },
  { id: 'labels', label: 'Labels' },
  { id: 'gifs', label: 'GIFs' },
];

const STICKER_DRAWER_CSS = `
.cia-sticker-drawer {
  width: 300px;
  max-width: 100vw;
  height: 100%;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background-color: var(--cia-bg-surface);
  border-radius: var(--cia-radius-none);
  box-sizing: border-box;
}
.cia-sticker-drawer--right {
  border-left: 1px solid var(--cia-border-hairline);
}
.cia-sticker-drawer--left {
  border-right: 1px solid var(--cia-border-hairline);
}
.cia-sticker-card {
  border: 1px solid var(--cia-border-hairline);
  border-radius: var(--cia-radius-xs);
  background-color: var(--cia-bg-surface-elevated);
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  transition: border-color 120ms ease;
}
.cia-sticker-card:hover {
  border-color: var(--cia-border-strong);
}
.cia-sticker-preview-btn {
  position: relative;
  border: 1px solid var(--cia-border-hairline);
  border-radius: var(--cia-radius-xs);
  height: 70px;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 4px;
  overflow: hidden;
  transition: border-color 120ms ease;
}
.cia-sticker-preview-btn:hover {
  border-color: var(--cia-accent-crimson);
}
.cia-sticker-preview-btn:focus-visible {
  outline: 2px solid var(--cia-accent-crimson);
  outline-offset: 1px;
}
@media (max-width: 767px) {
  .cia-sticker-drawer {
    position: absolute;
    top: 0;
    bottom: 0;
    width: min(320px, 100vw);
    z-index: 40;
    box-shadow: var(--cia-shadow-sheet);
  }
  .cia-sticker-drawer--right {
    right: 0;
  }
  .cia-sticker-drawer--left {
    left: 0;
  }
}
`;

export function StrokeGroupPreviewCanvas({
  sticker,
  widthPx = 96,
  heightPx = 64,
  themeMode = 'light',
}: {
  sticker: StrokeGroupSticker;
  widthPx?: number;
  heightPx?: number;
  themeMode?: 'light' | 'night';
}): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    canvas.width = Math.max(1, Math.round(widthPx * dpr));
    canvas.height = Math.max(1, Math.round(heightPx * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, widthPx, heightPx);

    const pad = 6;
    const scale = Math.min(
      (widthPx - pad * 2) / Math.max(1, sticker.widthPt),
      (heightPx - pad * 2) / Math.max(1, sticker.heightPt),
    );
    const offsetX = (widthPx - sticker.widthPt * scale) * 0.5;
    const offsetY = (heightPx - sticker.heightPt * scale) * 0.5;

    ctx.save();
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);

    for (const s of sticker.strokes) {
      let rawPts;
      try {
        rawPts = decodeStrokePointsFromB64(s.samplesPackedB64);
      } catch {
        continue;
      }
      const samples = rawPts.map((pt) => ({
        x: pt.x,
        y: pt.y,
        pressure: pt.pressure,
        tiltX: pt.tiltX,
        tiltY: pt.tiltY,
      }));
      const outline = buildStrokeOutline(s.brush, samples, s.sizePt);
      if (outline.length === 0) continue;
      const ink = resolveInkColorForTheme(s.colorToken, themeMode);
      ctx.save();
      ctx.globalAlpha = ink.alpha;
      ctx.fillStyle = ink.hex;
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

    ctx.restore();
  }, [sticker, widthPx, heightPx, themeMode]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="stroke-group-preview-canvas"
      style={{ width: widthPx, height: heightPx, display: 'block' }}
      aria-hidden="true"
    />
  );
}

function GifSamplePreviewCanvas({
  assetSha256,
  paused,
  themeMode,
}: {
  assetSha256: string;
  paused: boolean;
  themeMode: 'light' | 'night';
}): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = 112;
    const h = 58;
    canvas.width = w;
    canvas.height = h;

    const drawFrame = (phase: number) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = themeMode === 'night' ? '#262420' : '#F4F1EA';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = themeMode === 'night' ? '#46423B' : '#DFDBD2';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(8, h * 0.5);
      ctx.lineTo(w - 8, h * 0.5);
      ctx.stroke();

      if (assetSha256 === BUILTIN_GIF_SHAS.membrane) {
        ctx.fillStyle = themeMode === 'night' ? '#D9776F' : '#9E3B33';
        for (let i = 0; i < 4; i += 1) {
          const x = 16 + ((phase * 18 + i * 24) % (w - 28));
          const y = 18 + Math.sin(phase * 2 + i) * 10;
          ctx.fillRect(x, y, 6, 6);
        }
        ctx.strokeStyle = themeMode === 'night' ? '#8FAEC9' : '#24364A';
        ctx.strokeRect(10, 26, w - 20, 6);
      } else {
        ctx.strokeStyle = themeMode === 'night' ? '#7EB095' : '#2F5241';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let x = 8; x <= w - 8; x += 4) {
          const y = h * 0.5 + Math.sin((x / 14) + phase) * 14;
          if (x === 8) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    };

    drawFrame(frameRef.current);
    if (paused) return;

    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      frameRef.current += dt * 2.2;
      drawFrame(frameRef.current);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [assetSha256, paused, themeMode]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: 112, height: 58, display: 'block', border: '1px solid var(--cia-border-hairline)' }}
      aria-hidden="true"
    />
  );
}

export function StickerDrawer({
  open,
  userId,
  stickers,
  side = 'right',
  focusPauseGifs = false,
  previewUrlsBySha = {},
  onClose,
  onAddSticker,
  onDeleteSticker,
  onStampSticker,
}: StickerDrawerProps): React.JSX.Element | null {
  const { theme } = useTheme();
  const themeMode: 'light' | 'night' = theme === 'night-desk' ? 'night' : 'light';
  const [category, setCategory] = useState<StickerCategory>('diagrams');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const visibleStickers = useMemo(
    () => stickers.filter((s) => s.deletedAt === null && s.category === category),
    [stickers, category],
  );
  const activeCount = useMemo(
    () => stickers.filter((s) => s.deletedAt === null).length,
    [stickers],
  );

  if (!open) return null;

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setErrorMessage(null);
    setStatusMessage(null);
    setUploading(true);

    try {
      const arrayBuffer = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      const validation = validateStickerUploadBytes(bytes, file.type);
      if (!validation.ok) {
        setErrorMessage(validation.reason);
        return;
      }

      const sha = await sha256Hex(bytes);
      const titleBase = file.name.replace(/\.[^.]+$/, '').trim() || 'Uploaded Sticker';
      const nowIso = new Date().toISOString();

      let previewUrl: string | undefined;
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        const safeBlob = new Blob([bytes], { type: validation.mimeType });
        previewUrl = URL.createObjectURL(safeBlob);
      }

      const created: UserSticker = validation.isGif
        ? UserStickerSchema.parse({
            id: createUuid(),
            userId,
            category: 'gifs',
            title: titleBase.slice(0, 120),
            kind: 'gif',
            assetSha256: sha,
            widthPt: 128,
            heightPt: 96,
            deletedAt: null,
            updatedAt: nowIso,
          })
        : UserStickerSchema.parse({
            id: createUuid(),
            userId,
            category: category === 'gifs' ? 'stamps' : category,
            title: titleBase.slice(0, 120),
            kind: 'raster',
            assetSha256: sha,
            widthPt: 96,
            heightPt: 96,
            deletedAt: null,
            updatedAt: nowIso,
          });

      onAddSticker(created, previewUrl);
      if (validation.isGif) setCategory('gifs');
      setStatusMessage(`Added "${created.title}" (${validation.mimeType}).`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to validate sticker file.',
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <aside
      data-testid="sticker-drawer"
      aria-label="Personal Sticker Drawer"
      className={`cia-sticker-drawer cia-sticker-drawer--${side}`}
    >
      <style>{STICKER_DRAWER_CSS}</style>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 12px',
          borderBottom: '1px solid var(--cia-border-hairline)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <h2 style={{ margin: 0, fontSize: 13, fontWeight: 600, color: 'var(--cia-text-primary)' }}>
            Stickers
          </h2>
          <Badge tabular>{visibleStickers.length} / {activeCount}</Badge>
        </div>
        <Button size="sm" variant="ghost" iconOnly aria-label="Close stickers" title="Close stickers (Esc)" onClick={onClose}>
          <X size={14} strokeWidth={1.75} />
        </Button>
      </div>

      {/* Category Tabs */}
      <div style={{ padding: '0 8px' }}>
        <TabStrip
          ariaLabel="Sticker categories"
          size="sm"
          tabs={STICKER_TABS}
          activeId={category}
          onChange={(next) => {
            setCategory(next);
            setErrorMessage(null);
            setStatusMessage(null);
          }}
        />
      </div>

      {/* Magic-Byte Checked Upload Bar */}
      <div
        style={{
          padding: '10px 12px',
          borderBottom: '1px solid var(--cia-border-hairline)',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          backgroundColor: 'var(--cia-bg-surface-elevated)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span style={{ fontSize: 11, color: 'var(--cia-text-secondary)' }}>
            PNG, JPEG, WebP, or GIF
          </span>
          <Button
            size="sm"
            variant="secondary"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={11} strokeWidth={1.75} />
            <span>Upload Sticker</span>
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            aria-label="Upload sticker"
            accept="image/png,image/jpeg,image/webp,image/gif"
            onChange={(e) => {
              void handleFileChange(e);
            }}
            style={{ display: 'none' }}
          />
        </div>
        <span style={{ fontSize: 10.5, color: 'var(--cia-text-muted)' }}>
          Raw SVG uploads are blocked. Save Lasso doodles as vector stickers.
        </span>

        {errorMessage && (
          <div
            role="alert"
            style={{
              padding: '6px 8px',
              border: '1px solid var(--cia-accent-crimson)',
              borderRadius: 'var(--cia-radius-xs)',
              backgroundColor: 'var(--cia-accent-crimson-tint)',
              color: 'var(--cia-accent-crimson)',
              fontSize: 11,
              lineHeight: 1.4,
            }}
          >
            {errorMessage}
          </div>
        )}

        {statusMessage && (
          <div
            role="status"
            style={{
              padding: '5px 8px',
              border: '1px solid var(--cia-border-hairline)',
              borderRadius: 'var(--cia-radius-xs)',
              backgroundColor: 'var(--cia-bg-surface)',
              color: 'var(--cia-text-secondary)',
              fontSize: 11,
            }}
          >
            {statusMessage}
          </div>
        )}
      </div>

      {/* Sticker Grid */}
      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: 12,
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
          gap: 8,
          alignContent: 'start',
        }}
      >
        {visibleStickers.length === 0 ? (
          <div
            style={{
              gridColumn: '1 / -1',
              padding: '24px 12px',
              textAlign: 'center',
              border: '1px dashed var(--cia-border-strong)',
              borderRadius: 'var(--cia-radius-xs)',
              color: 'var(--cia-text-muted)',
              fontSize: 11.5,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <span>No stickers in this category yet.</span>
            <Button
              size="sm"
              variant="secondary"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={11} strokeWidth={1.75} />
              <span>Upload Sticker</span>
            </Button>
          </div>
        ) : (
          visibleStickers.map((sticker) => {
            const builtIn = isBuiltInStickerId(sticker.id);
            const previewUrl =
              sticker.kind === 'raster' || sticker.kind === 'gif'
                ? previewUrlsBySha[sticker.assetSha256]
                : undefined;

            return (
              <div
                key={sticker.id}
                data-testid={`sticker-item-${sticker.id}`}
                className="cia-sticker-card"
              >
                <button
                  type="button"
                  onClick={() => onStampSticker(sticker)}
                  aria-label={`Stamp ${sticker.title}`}
                  title={`Stamp ${sticker.title} onto active page`}
                  className="cia-sticker-preview-btn"
                  style={{
                    backgroundColor:
                      themeMode === 'night' ? 'var(--cia-paper-night-slate)' : 'var(--cia-paper-ivory)',
                  }}
                >
                  {sticker.kind === 'stroke_group' ? (
                    <StrokeGroupPreviewCanvas
                      sticker={sticker.strokeGroup}
                      widthPx={104}
                      heightPx={58}
                      themeMode={themeMode}
                    />
                  ) : previewUrl ? (
                    <img
                      src={previewUrl}
                      alt={sticker.title}
                      style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                    />
                  ) : sticker.kind === 'gif' ? (
                    <>
                      <GifSamplePreviewCanvas
                        assetSha256={sticker.assetSha256}
                        paused={focusPauseGifs}
                        themeMode={themeMode}
                      />
                      {focusPauseGifs && (
                        <span
                          style={{
                            position: 'absolute',
                            top: 4,
                            right: 4,
                            padding: '1px 4px',
                            fontSize: 9,
                            fontFamily: 'var(--cia-font-mono)',
                            letterSpacing: '0.04em',
                            textTransform: 'uppercase',
                            border: '1px solid var(--cia-border-strong)',
                            borderRadius: 'var(--cia-radius-xs)',
                            backgroundColor: 'var(--cia-bg-surface)',
                            color: 'var(--cia-text-secondary)',
                          }}
                        >
                          Paused
                        </span>
                      )}
                    </>
                  ) : (
                    <span style={{ fontSize: 10.5, color: 'var(--cia-text-muted)' }}>Raster</span>
                  )}
                </button>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 500,
                      color: 'var(--cia-text-primary)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    title={sticker.title}
                  >
                    {sticker.title}
                  </span>
                  {!builtIn && (
                    <Button
                      size="sm"
                      variant="ghost"
                      iconOnly
                      aria-label={`Delete ${sticker.title}`}
                      onClick={() => onDeleteSticker(sticker.id)}
                    >
                      <Trash2 size={11} strokeWidth={1.75} />
                    </Button>
                  )}
                </div>

                <Button size="sm" variant="secondary" onClick={() => onStampSticker(sticker)}>
                  <Plus size={11} strokeWidth={1.75} />
                  <span>Stamp</span>
                </Button>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
