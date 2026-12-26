import React, { useEffect, useRef } from 'react';
import { Badge, Button } from '@cianotes/design-system';
import type { NotebookSummary } from '@cianotes/shared-types';
import { Bookmark, Edit3, RotateCcw, Trash2 } from 'lucide-react';
import {
  COVER_DIMENSIONS_PX,
  composeCoverCanvas,
  type CoverArtDrawable,
} from '../cover-studio/coverCompositor.js';

export interface NotebookCoverCardProps {
  notebook: NotebookSummary;
  artImage?: CoverArtDrawable | null;
  folderName?: string;
  isTrash?: boolean;
  onOpen: (notebookId: string) => void;
  onEditCover: (notebookId: string) => void;
  onToggleBookmark: (notebookId: string) => void;
  onMoveToTrash: (notebookId: string) => void;
  onRestore: (notebookId: string) => void;
  onDeletePermanently: (notebookId: string) => void;
}

/**
 * Strictly straight-on static 2D orthographic front-view physical notebook cover.
 * Scaled to exact physical paper ratios with a 3px stepped paper-edge block rim
 * and optional Muji crimson bookmark ribbon tail.
 */
export function NotebookCoverCard({
  notebook,
  artImage = null,
  folderName,
  isTrash = false,
  onOpen,
  onEditCover,
  onToggleBookmark,
  onMoveToTrash,
  onRestore,
  onDeletePermanently,
}: NotebookCoverCardProps): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dims = COVER_DIMENSIONS_PX[notebook.coverSpec.sizePreset];

  useEffect(() => {
    if (!canvasRef.current) return;
    composeCoverCanvas(canvasRef.current, notebook.coverSpec, {
      customArtImage: artImage,
      pageCount: notebook.pageCount,
      scale: 2,
    });
  }, [notebook.coverSpec, notebook.pageCount, artImage]);

  return (
    <article
      data-testid={`notebook-card-${notebook.id}`}
      data-size-preset={notebook.coverSpec.sizePreset}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        gap: 10,
      }}
    >
      {/* Orthographic front elevation resting flat on desk (zero tilt/3D rotation) */}
      <div style={{ position: 'relative', display: 'inline-block' }}>
        <button
          type="button"
          onClick={() => {
            if (!isTrash) onOpen(notebook.id);
          }}
          disabled={isTrash}
          aria-label={`Open ${notebook.title}`}
          style={{
            display: 'block',
            padding: 0,
            border: 0,
            background: 'transparent',
            cursor: isTrash ? 'default' : 'pointer',
            borderRadius: '0 var(--cia-radius-md) var(--cia-radius-md) 0',
            boxShadow:
              '1px 0 0 var(--cia-rim-1), 2px 0 0 var(--cia-rim-2), 3px 0 0 var(--cia-rim-3), 0 1px 0 var(--cia-rim-1), 0 2px 0 var(--cia-rim-2), 0 3px 0 var(--cia-rim-3), var(--cia-shadow-cover)',
            opacity: isTrash ? 0.72 : 1,
          }}
        >
          <canvas
            ref={canvasRef}
            width={dims.width * 2}
            height={dims.height * 2}
            data-testid={`cover-canvas-${notebook.id}`}
            style={{
              display: 'block',
              width: dims.width,
              height: dims.height,
              borderRadius: '0 var(--cia-radius-md) var(--cia-radius-md) 0',
            }}
          />
        </button>

        {/* Rectilinear Muji crimson bookmark ribbon tail */}
        {notebook.isBookmarked && !isTrash && (
          <div
            data-testid={`bookmark-ribbon-${notebook.id}`}
            aria-label="Bookmarked"
            style={{
              position: 'absolute',
              bottom: -10,
              right: 22,
              width: 10,
              height: 14,
              backgroundColor: 'var(--cia-accent-crimson)',
              clipPath: 'polygon(0 0, 100% 0, 100% 100%, 50% 72%, 0 100%)',
              pointerEvents: 'none',
            }}
          />
        )}
      </div>

      {/* Metadata & Flat Actions */}
      <div style={{ width: dims.width, display: 'flex', flexDirection: 'column', gap: 5 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 6 }}>
          <button
            type="button"
            disabled={isTrash}
            onClick={() => onOpen(notebook.id)}
            style={{
              padding: 0,
              border: 0,
              background: 'transparent',
              textAlign: 'left',
              fontSize: 12.5,
              fontWeight: 600,
              color: 'var(--cia-text-primary)',
              cursor: isTrash ? 'default' : 'pointer',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            title={notebook.title}
          >
            {notebook.title}
          </button>
          <span
            className="cia-tabular"
            style={{ fontSize: 11, color: 'var(--cia-text-muted)', flexShrink: 0 }}
          >
            p. {String(notebook.pageCount).padStart(3, '0')}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 10.5, color: 'var(--cia-text-muted)' }}>
            {dims.label}
            {folderName ? ` · ${folderName}` : ''}
          </span>
          {notebook.dueReviewCount > 0 && !isTrash && (
            <Badge variant="crimson" tabular>
              {notebook.dueReviewCount} due
            </Badge>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', marginTop: 1 }}>
          {isTrash ? (
            <>
              <Button size="sm" variant="secondary" onClick={() => onRestore(notebook.id)}>
                <RotateCcw size={12} strokeWidth={1.75} />
                <span>Restore</span>
              </Button>
              <Button size="sm" variant="danger" onClick={() => onDeletePermanently(notebook.id)}>
                <Trash2 size={12} strokeWidth={1.75} />
                <span>Delete Permanently</span>
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" variant="secondary" onClick={() => onEditCover(notebook.id)}>
                <Edit3 size={11} strokeWidth={1.75} />
                <span>Edit Cover</span>
              </Button>
              <Button
                size="sm"
                variant="ghost"
                iconOnly
                active={notebook.isBookmarked}
                aria-label={
                  notebook.isBookmarked
                    ? `Remove bookmark from ${notebook.title}`
                    : `Bookmark ${notebook.title}`
                }
                title={notebook.isBookmarked ? 'Remove bookmark' : 'Bookmark notebook'}
                onClick={() => onToggleBookmark(notebook.id)}
              >
                <Bookmark size={12} strokeWidth={1.75} />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                iconOnly
                aria-label={`Move ${notebook.title} to Trash`}
                title="Move to Trash"
                onClick={() => onMoveToTrash(notebook.id)}
              >
                <Trash2 size={12} strokeWidth={1.75} />
              </Button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}
