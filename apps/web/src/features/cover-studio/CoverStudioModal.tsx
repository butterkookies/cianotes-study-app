import React, { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Button, Input, Select } from '@cianotes/design-system';
import type {
  CoverBinding,
  CoverLabelSpec,
  CoverSpec,
  CoverStock,
  PaperSizePreset,
} from '@cianotes/shared-types';
import { AlertCircle, Upload, X } from 'lucide-react';
import {
  COVER_BINDING_OPTIONS,
  COVER_COLOR_SWATCHES,
  COVER_DIMENSIONS_PX,
  COVER_STOCK_DEFAULTS,
  SPINE_COLOR_SWATCHES,
  composeCoverCanvas,
  decodeValidatedCoverArt,
  validateCoverImageBytes,
  type CoverArtDrawable,
} from './coverCompositor.js';

export interface CoverStudioFolderOption {
  id: string;
  name: string;
}

export interface CoverStudioModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  initialSpec: CoverSpec;
  initialArtImage?: CoverArtDrawable | null;
  pageCount?: number;
  folders?: readonly CoverStudioFolderOption[];
  defaultFolderId?: string | null;
  onFolderSelect?: (folderId: string | null) => void;
  onCancel: () => void;
  onSave: (spec: CoverSpec, artImage: CoverArtDrawable | null) => void;
}

export function CoverStudioModal({
  open,
  mode,
  initialSpec,
  initialArtImage = null,
  pageCount = 0,
  folders,
  defaultFolderId = null,
  onFolderSelect,
  onCancel,
  onSave,
}: CoverStudioModalProps): React.JSX.Element | null {
  const [draft, setDraft] = useState<CoverSpec>(initialSpec);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(defaultFolderId);
  const [artImage, setArtImage] = useState<CoverArtDrawable | null>(initialArtImage);
  const [artError, setArtError] = useState<string | null>(null);
  const [artFilename, setArtFilename] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setDraft(initialSpec);
      setSelectedFolderId(defaultFolderId);
      setArtImage(initialArtImage);
      setArtError(null);
      setArtFilename(null);
    }
    wasOpenRef.current = open;
    // Reset draft strictly on closed -> open transition so parent re-renders
    // (e.g. changing Subject or inline initialSpec objects) never wipe user edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onCancel]);

  useEffect(() => {
    if (!open || !canvasRef.current) return;
    composeCoverCanvas(canvasRef.current, draft, {
      customArtImage: artImage,
      pageCount,
      scale: 2,
    });
  }, [open, draft, artImage, pageCount]);

  if (!open) return null;

  const dims = COVER_DIMENSIONS_PX[draft.sizePreset];
  const previewScale = dims.width > 210 ? 1.05 : 1.18;

  const updateLabel = (patch: Partial<CoverLabelSpec>) => {
    setDraft((prev) => ({
      ...prev,
      label: { ...prev.label, ...patch },
    }));
  };

  const handleStockChange = (stock: CoverStock) => {
    setDraft((prev) => ({
      ...prev,
      stock,
      colorToken: COVER_STOCK_DEFAULTS[stock].hex,
    }));
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setArtError(null);

    if (file.type === 'image/svg+xml' || /\.svgz?$/i.test(file.name)) {
      setArtError('Raw SVG uploads are banned for security. Upload PNG, JPEG, or WebP raster artwork.');
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const validation = validateCoverImageBytes(bytes);
      if (!validation.ok) {
        setArtError(validation.reason);
        return;
      }

      const decoded = await decodeValidatedCoverArt(bytes);
      setArtImage(decoded.image);
      setArtFilename(file.name);
      setDraft((prev) => ({
        ...prev,
        customArtAssetSha256: decoded.sha256,
      }));
    } catch (err) {
      setArtError(err instanceof Error ? err.message : 'Unable to decode uploaded image.');
    }
  };

  const handleClearArt = () => {
    setArtImage(null);
    setArtFilename(null);
    setArtError(null);
    setDraft((prev) => ({
      ...prev,
      customArtAssetSha256: null,
    }));
  };

  const handleSave = () => {
    const safeTitle = draft.label.title.trim() || 'Untitled Notebook';
    onSave(
      {
        ...draft,
        label: {
          ...draft.label,
          title: safeTitle,
          courseCode: draft.label.courseCode?.trim() || undefined,
          term: draft.label.term?.trim() || undefined,
        },
      },
      artImage,
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Cover Studio"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 80,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'var(--cia-scrim)',
        padding: 20,
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onCancel();
        }
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 820,
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: 'var(--cia-bg-surface-elevated)',
          border: '1px solid var(--cia-border-strong)',
          borderRadius: 'var(--cia-radius-md)',
          boxShadow: 'var(--cia-shadow-cover)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            borderBottom: '1px solid var(--cia-border-hairline)',
            backgroundColor: 'var(--cia-bg-surface)',
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600, color: 'var(--cia-text-primary)' }}>
              {mode === 'create' ? 'New Notebook — Cover Studio' : 'Cover Studio'}
            </h2>
            <p style={{ margin: '2px 0 0', fontSize: 11, color: 'var(--cia-text-muted)' }}>
              Orthographic front elevation composited under physical stationery grain.
            </p>
          </div>
          <Button variant="ghost" size="sm" iconOnly onClick={onCancel} aria-label="Close Cover Studio">
            <X size={14} strokeWidth={1.75} />
          </Button>
        </div>

        <div className="cia-cover-studio-body">
          {/* Left: Static Straight-On Cover Preview Stage */}
          <div className="cia-cover-studio-stage">
            <div style={{ position: 'relative', display: 'inline-block', maxWidth: '100%' }}>
              <canvas
                ref={canvasRef}
                data-testid="cover-studio-preview"
                data-binding={draft.binding}
                data-size={draft.sizePreset}
                aria-label={`Live cover preview for ${draft.label.title}`}
                style={{
                  display: 'block',
                  width: Math.round(dims.width * previewScale),
                  maxWidth: '100%',
                  height: 'auto',
                  aspectRatio: `${dims.width} / ${dims.height}`,
                  borderRadius: '0 var(--cia-radius-md) var(--cia-radius-md) 0',
                  boxShadow:
                    '1px 0 0 var(--cia-rim-1), 2px 0 0 var(--cia-rim-2), 3px 0 0 var(--cia-rim-3), 0 1px 0 var(--cia-rim-1), 0 2px 0 var(--cia-rim-2), 0 3px 0 var(--cia-rim-3), var(--cia-shadow-cover)',
                }}
              />
            </div>
            <div style={{ textAlign: 'center', fontSize: 11, color: 'var(--cia-text-muted)' }}>
              <div className="cia-tabular" style={{ fontWeight: 500, color: 'var(--cia-text-secondary)' }}>
                {dims.label} · {dims.physicalLabel}
              </div>
              <div style={{ marginTop: 2 }}>
                {COVER_BINDING_OPTIONS.find((b) => b.id === draft.binding)?.label} ·{' '}
                {COVER_STOCK_DEFAULTS[draft.stock].label}
              </div>
            </div>
          </div>

          {/* Right: Stationery Controls */}
          <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14, overflow: 'auto' }}>
            {/* Size & Stock */}
            <div className="cia-cover-studio-two-col">
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--cia-text-secondary)' }}>
                  Paper Format
                </span>
                <Select
                  aria-label="Paper Format"
                  value={draft.sizePreset}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      sizePreset: e.target.value as PaperSizePreset,
                    }))
                  }
                >
                  {(Object.keys(COVER_DIMENSIONS_PX) as PaperSizePreset[]).map((preset) => (
                    <option key={preset} value={preset}>
                      {COVER_DIMENSIONS_PX[preset].label} ({COVER_DIMENSIONS_PX[preset].physicalLabel})
                    </option>
                  ))}
                </Select>
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--cia-text-secondary)' }}>
                  Cover Stock
                </span>
                <Select
                  aria-label="Cover Stock"
                  value={draft.stock}
                  onChange={(e) => handleStockChange(e.target.value as CoverStock)}
                >
                  {(Object.keys(COVER_STOCK_DEFAULTS) as CoverStock[]).map((stock) => (
                    <option key={stock} value={stock}>
                      {COVER_STOCK_DEFAULTS[stock].label}
                    </option>
                  ))}
                </Select>
              </label>
            </div>

            {folders && folders.length > 0 && (
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--cia-text-secondary)' }}>
                  Subject
                </span>
                <Select
                  aria-label="Subject"
                  value={selectedFolderId ?? ''}
                  onChange={(e) => {
                    const next = e.target.value || null;
                    setSelectedFolderId(next);
                    onFolderSelect?.(next);
                  }}
                >
                  <option value="">Unfiled</option>
                  {folders.map((folder) => (
                    <option key={folder.id} value={folder.id}>
                      {folder.name}
                    </option>
                  ))}
                </Select>
              </label>
            )}

            {/* Binding Selection */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--cia-text-secondary)' }}>
                Left-Edge Binding
              </span>
              <div className="cia-cover-studio-two-col" style={{ gap: 6 }}>
                {COVER_BINDING_OPTIONS.map((opt) => {
                  const selected = draft.binding === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className="cia-cover-studio-binding-btn"
                      aria-pressed={selected}
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          binding: opt.id as CoverBinding,
                        }))
                      }
                    >
                      <div
                        style={{
                          fontSize: 12,
                          fontWeight: 600,
                          color: selected ? 'var(--cia-accent-crimson)' : 'var(--cia-text-primary)',
                        }}
                      >
                        {opt.label}
                      </div>
                      <div style={{ fontSize: 10.5, color: 'var(--cia-text-muted)', marginTop: 2, lineHeight: 1.35 }}>
                        {opt.description}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Cover & Spine Color Swatches */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'flex-start', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--cia-text-secondary)' }}>
                  Board Pigment
                </span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {COVER_COLOR_SWATCHES.map((swatch) => {
                    const active = draft.colorToken.toLowerCase() === swatch.hex.toLowerCase();
                    return (
                      <button
                        key={swatch.hex}
                        type="button"
                        className="cia-swatch-btn"
                        data-active={active ? 'true' : undefined}
                        aria-label={`Board color ${swatch.name}`}
                        title={swatch.name}
                        onClick={() => setDraft((prev) => ({ ...prev, colorToken: swatch.hex }))}
                        style={{ backgroundColor: swatch.hex }}
                      />
                    );
                  })}
                </div>
              </div>

              {draft.binding === 'muji-cloth-tape' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--cia-text-secondary)' }}>
                    Spine Tape
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {SPINE_COLOR_SWATCHES.map((swatch) => {
                      const active =
                        (draft.spineColorToken ?? '#2C2A27').toLowerCase() === swatch.hex.toLowerCase();
                      return (
                        <button
                          key={swatch.hex}
                          type="button"
                          className="cia-swatch-btn"
                          data-active={active ? 'true' : undefined}
                          aria-label={`Spine tape ${swatch.name}`}
                          title={swatch.name}
                          onClick={() =>
                            setDraft((prev) => ({ ...prev, spineColorToken: swatch.hex }))
                          }
                          style={{ backgroundColor: swatch.hex }}
                        />
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Label Fields */}
            <div className="cia-cover-studio-label-row">
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--cia-text-secondary)' }}>
                  Course Code
                </span>
                <Input
                  aria-label="Course Code"
                  maxLength={32}
                  value={draft.label.courseCode ?? ''}
                  onChange={(e) => updateLabel({ courseCode: e.target.value })}
                  placeholder="Course code"
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--cia-text-secondary)' }}>
                  Notebook Title
                </span>
                <Input
                  aria-label="Notebook Title"
                  maxLength={120}
                  value={draft.label.title}
                  onChange={(e) => updateLabel({ title: e.target.value })}
                  placeholder="Notebook title"
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--cia-text-secondary)' }}>
                  Term
                </span>
                <Input
                  aria-label="Term"
                  maxLength={40}
                  value={draft.label.term ?? ''}
                  onChange={(e) => updateLabel({ term: e.target.value })}
                  placeholder="Academic term"
                />
              </label>
            </div>

            <div className="cia-cover-studio-two-col">
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--cia-text-secondary)' }}>
                  Label Position
                </span>
                <Select
                  aria-label="Label Position"
                  value={draft.label.position}
                  onChange={(e) =>
                    updateLabel({ position: e.target.value as CoverLabelSpec['position'] })
                  }
                >
                  <option value="top-center">Top Center</option>
                  <option value="middle-band">Middle Band</option>
                  <option value="lower-left">Lower Left</option>
                  <option value="none">No Label</option>
                </Select>
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--cia-text-secondary)' }}>
                  Label Style
                </span>
                <Select
                  aria-label="Label Style"
                  value={draft.label.style}
                  onChange={(e) =>
                    updateLabel({ style: e.target.value as CoverLabelSpec['style'] })
                  }
                >
                  <option value="paper-label">Muji Paper Label</option>
                  <option value="stamped-foil">Stamped Foil</option>
                  <option value="minimal-ink">Minimal Ink</option>
                </Select>
              </label>
            </div>

            {/* Custom Artwork Upload (Magic-byte validated, raw SVG banned) */}
            <div
              style={{
                padding: 10,
                border: '1px solid var(--cia-border-hairline)',
                borderRadius: 'var(--cia-radius-sm)',
                backgroundColor: 'var(--cia-bg-surface)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div>
                  <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--cia-text-primary)' }}>
                    Custom Cover Artwork (Under Grain)
                  </div>
                  <div style={{ fontSize: 10.5, color: 'var(--cia-text-muted)' }}>
                    PNG, JPEG, or WebP only (≤ 15 MB). Raw SVG files are rejected.
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    aria-label="Upload cover artwork"
                    onChange={handleFileChange}
                    style={{ display: 'none' }}
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload size={12} strokeWidth={1.75} />
                    <span>Upload Art</span>
                  </Button>
                  {(artImage || draft.customArtAssetSha256) && (
                    <Button variant="ghost" size="sm" onClick={handleClearArt}>
                      Remove
                    </Button>
                  )}
                </div>
              </div>
              {artFilename && !artError && (
                <div style={{ marginTop: 6, fontSize: 11, color: 'var(--cia-status-ok)' }}>
                  Compositing "{artFilename}" under {COVER_STOCK_DEFAULTS[draft.stock].label} grain.
                </div>
              )}
              {artError && (
                <div
                  role="alert"
                  style={{
                    marginTop: 8,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11,
                    color: 'var(--cia-accent-crimson)',
                    backgroundColor: 'var(--cia-accent-crimson-tint)',
                    border: '1px solid var(--cia-accent-crimson)',
                    borderRadius: 'var(--cia-radius-xs)',
                    padding: '6px 8px',
                  }}
                >
                  <AlertCircle size={13} strokeWidth={1.75} />
                  <span>{artError}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: 8,
            padding: '10px 16px',
            borderTop: '1px solid var(--cia-border-hairline)',
            backgroundColor: 'var(--cia-bg-surface)',
          }}
        >
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSave}>
            {mode === 'create' ? 'Create Notebook' : 'Save Cover'}
          </Button>
        </div>
      </div>
    </div>
  );
}
