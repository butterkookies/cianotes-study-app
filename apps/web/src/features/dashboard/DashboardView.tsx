import React, { useMemo, useRef, useState } from 'react';
import {
  Button,
  Divider,
  Input,
  Rail,
  SyncStatusIndicator,
  useTheme,
  type SyncStatus,
} from '@cianotes/design-system';
import type { Folder, NotebookSummary } from '@cianotes/shared-types';
import {
  Bookmark,
  ChevronDown,
  ChevronRight,
  Clock,
  Folder as FolderIcon,
  Menu,
  Moon,
  Plus,
  Search,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { CoverArtDrawable } from '../cover-studio/coverCompositor.js';
import { NotebookCoverCard } from './NotebookCoverCard.js';

export type ShelfFilter =
  | { kind: 'recent' }
  | { kind: 'bookmarks' }
  | { kind: 'trash' }
  | { kind: 'folder'; folderId: string };

export interface DashboardViewProps {
  folders: readonly Folder[];
  notebooks: readonly NotebookSummary[];
  customArtByNotebookId: Readonly<Record<string, CoverArtDrawable | undefined>>;
  onOpenNotebook: (notebookId: string) => void;
  onNewNotebook: (folderId: string | null) => void;
  onEditCover: (notebookId: string) => void;
  onToggleBookmark: (notebookId: string) => void;
  onMoveToTrash: (notebookId: string) => void;
  onRestoreNotebook: (notebookId: string) => void;
  onDeletePermanently: (notebookId: string) => void;
  syncStatus?: SyncStatus;
  accountFooter?: React.ReactNode;
  onImportPdfNotebook?: (file: File) => Promise<void>;
  onCreateFolder?: (name: string) => void;
}

export function DashboardView({
  folders,
  notebooks,
  customArtByNotebookId,
  onOpenNotebook,
  onNewNotebook,
  onEditCover,
  onToggleBookmark,
  onMoveToTrash,
  onRestoreNotebook,
  onDeletePermanently,
  syncStatus,
  accountFooter,
  onImportPdfNotebook,
  onCreateFolder,
}: DashboardViewProps): React.JSX.Element {
  const { theme, toggleTheme } = useTheme();
  const [filter, setFilter] = useState<ShelfFilter>({ kind: 'recent' });
  const [query, setQuery] = useState('');
  const [expandedParents, setExpandedParents] = useState<ReadonlySet<string>>(() => {
    return new Set(folders.filter((f) => f.parentId === null).map((f) => f.id));
  });
  const [addingSubject, setAddingSubject] = useState(false);
  const [newSubjectName, setNewSubjectName] = useState('');
  const [importingPdf, setImportingPdf] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [railOpen, setRailOpen] = useState(false);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);

  const activeNotebooks = useMemo(
    () => notebooks.filter((nb) => nb.deletedAt === null),
    [notebooks],
  );
  const trashedNotebooks = useMemo(
    () => notebooks.filter((nb) => nb.deletedAt !== null),
    [notebooks],
  );
  const bookmarkedCount = useMemo(
    () => activeNotebooks.filter((nb) => nb.isBookmarked).length,
    [activeNotebooks],
  );

  const folderMap = useMemo(() => {
    const map = new Map<string, Folder>();
    for (const f of folders) map.set(f.id, f);
    return map;
  }, [folders]);

  const topFolders = useMemo(
    () =>
      folders
        .filter((f) => f.parentId === null && f.deletedAt === null)
        .sort((a, b) => (a.sortIndex < b.sortIndex ? -1 : 1)),
    [folders],
  );

  const childrenByParent = useMemo(() => {
    const map = new Map<string, Folder[]>();
    for (const f of folders) {
      if (f.parentId && f.deletedAt === null) {
        const list = map.get(f.parentId) ?? [];
        list.push(f);
        map.set(f.parentId, list);
      }
    }
    for (const list of map.values()) {
      list.sort((a, b) => (a.sortIndex < b.sortIndex ? -1 : 1));
    }
    return map;
  }, [folders]);

  const visibleNotebooks = useMemo(() => {
    let base: NotebookSummary[];
    if (filter.kind === 'trash') {
      base = trashedNotebooks;
    } else if (filter.kind === 'bookmarks') {
      base = activeNotebooks.filter((nb) => nb.isBookmarked);
    } else if (filter.kind === 'folder') {
      const childIds = new Set(
        (childrenByParent.get(filter.folderId) ?? []).map((c) => c.id),
      );
      base = activeNotebooks.filter(
        (nb) => nb.folderId === filter.folderId || (nb.folderId !== null && childIds.has(nb.folderId)),
      );
    } else {
      base = activeNotebooks;
    }

    const needle = query.trim().toLowerCase();
    const filtered = needle
      ? base.filter(
          (nb) =>
            nb.title.toLowerCase().includes(needle) ||
            (nb.coverSpec.label.courseCode?.toLowerCase().includes(needle) ?? false),
        )
      : base;

    return [...filtered].sort((a, b) => (a.updatedAt > b.updatedAt ? -1 : 1));
  }, [filter, activeNotebooks, trashedNotebooks, childrenByParent, query]);

  const viewTitle = useMemo(() => {
    if (filter.kind === 'bookmarks') return 'Bookmarks';
    if (filter.kind === 'trash') return 'Trash';
    if (filter.kind === 'folder') return folderMap.get(filter.folderId)?.name ?? 'Folder';
    return 'Recent Notebooks';
  }, [filter, folderMap]);

  const toggleParent = (id: string) => {
    setExpandedParents((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectFilter = (next: ShelfFilter) => {
    setFilter(next);
    setRailOpen(false);
  };

  return (
    <div className="cia-dashboard-shell">
      <div
        className="cia-dashboard-rail-scrim"
        data-open={railOpen ? 'true' : undefined}
        aria-hidden="true"
        onClick={() => setRailOpen(false)}
      />

      {/* 220px Left Docked Stationery Rail (slide-over drawer on mobile) */}
      <Rail
        side="left"
        as="aside"
        aria-label="Library navigation"
        className="cia-dashboard-rail"
        data-open={railOpen ? 'true' : undefined}
      >
        <div
          style={{
            padding: '14px 14px 12px',
            borderBottom: '1px solid var(--cia-border-hairline)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                fontSize: 14,
                fontWeight: 700,
                letterSpacing: '-0.02em',
                color: 'var(--cia-text-primary)',
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  display: 'inline-block',
                  width: 8,
                  height: 8,
                  backgroundColor: 'var(--cia-accent-crimson)',
                  borderRadius: '1px',
                  flexShrink: 0,
                }}
              />
              <span>CiaNotes</span>
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--cia-text-muted)', marginTop: 2 }}>
              {theme === 'night-desk' ? 'Comfy Night Desk' : 'Muji Stationery Desk'}
            </div>
          </div>
          <Button
            size="sm"
            variant="ghost"
            iconOnly
            className="cia-dashboard-close-rail-btn"
            aria-label="Close library navigation"
            onClick={() => setRailOpen(false)}
          >
            <X size={14} strokeWidth={1.75} />
          </Button>
        </div>

        <nav style={{ flex: 1, overflow: 'auto', padding: '10px 8px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Quick Views */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <div
              style={{
                padding: '0 10px 4px',
                fontSize: 10,
                fontWeight: 600,
                color: 'var(--cia-text-muted)',
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
              }}
            >
              Quick Views
            </div>

            <button
              type="button"
              className="cia-nav-item"
              data-active={filter.kind === 'recent' ? 'true' : undefined}
              onClick={() => selectFilter({ kind: 'recent' })}
              aria-current={filter.kind === 'recent' ? 'page' : undefined}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                <Clock size={13} strokeWidth={1.75} />
                <span>Recent</span>
              </span>
              <span className="cia-tabular" style={{ fontSize: 11, color: 'var(--cia-text-muted)' }}>
                {activeNotebooks.length}
              </span>
            </button>

            <button
              type="button"
              className="cia-nav-item"
              data-active={filter.kind === 'bookmarks' ? 'true' : undefined}
              onClick={() => selectFilter({ kind: 'bookmarks' })}
              aria-current={filter.kind === 'bookmarks' ? 'page' : undefined}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                <Bookmark size={13} strokeWidth={1.75} />
                <span>Bookmarks</span>
              </span>
              <span className="cia-tabular" style={{ fontSize: 11, color: 'var(--cia-text-muted)' }}>
                {bookmarkedCount}
              </span>
            </button>

            <button
              type="button"
              className="cia-nav-item"
              data-active={filter.kind === 'trash' ? 'true' : undefined}
              onClick={() => selectFilter({ kind: 'trash' })}
              aria-current={filter.kind === 'trash' ? 'page' : undefined}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                <Trash2 size={13} strokeWidth={1.75} />
                <span>Trash</span>
              </span>
              <span className="cia-tabular" style={{ fontSize: 11, color: 'var(--cia-text-muted)' }}>
                {trashedNotebooks.length}
              </span>
            </button>
          </div>

          <Divider />

          {/* 2-Level Nested Subjects / Folders */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <div
              style={{
                padding: '0 10px 4px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 4,
              }}
            >
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 600,
                  color: 'var(--cia-text-muted)',
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                }}
              >
                Subjects
              </span>
              {onCreateFolder && (
                <button
                  type="button"
                  className="cia-subject-add-btn"
                  aria-label="Add subject folder"
                  onClick={() => setAddingSubject((v) => !v)}
                >
                  <Plus size={10} strokeWidth={2} />
                  <span>Subject</span>
                </button>
              )}
            </div>

            {addingSubject && onCreateFolder && (
              <div
                style={{
                  padding: '4px 6px 6px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <Input
                  aria-label="New subject name"
                  placeholder="Subject name"
                  value={newSubjectName}
                  autoFocus
                  onChange={(e) => setNewSubjectName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const trimmed = newSubjectName.trim();
                      if (trimmed) {
                        onCreateFolder(trimmed);
                        setNewSubjectName('');
                        setAddingSubject(false);
                      }
                    } else if (e.key === 'Escape') {
                      setNewSubjectName('');
                      setAddingSubject(false);
                    }
                  }}
                  style={{ height: 26, fontSize: 11.5 }}
                />
                <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setNewSubjectName('');
                      setAddingSubject(false);
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      const trimmed = newSubjectName.trim();
                      if (trimmed) {
                        onCreateFolder(trimmed);
                        setNewSubjectName('');
                        setAddingSubject(false);
                      }
                    }}
                  >
                    Add
                  </Button>
                </div>
              </div>
            )}

            {topFolders.map((parent) => {
              const children = childrenByParent.get(parent.id) ?? [];
              const isExpanded = expandedParents.has(parent.id);
              const parentActive = filter.kind === 'folder' && filter.folderId === parent.id;
              const childIds = new Set(children.map((c) => c.id));
              const parentCount = activeNotebooks.filter(
                (nb) => nb.folderId === parent.id || (nb.folderId !== null && childIds.has(nb.folderId)),
              ).length;

              return (
                <div key={parent.id} style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center' }}>
                    <button
                      type="button"
                      onClick={() => toggleParent(parent.id)}
                      aria-label={isExpanded ? `Collapse ${parent.name}` : `Expand ${parent.name}`}
                      style={{
                        width: 22,
                        height: 28,
                        border: 0,
                        background: 'transparent',
                        color: 'var(--cia-text-muted)',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: 0,
                        flexShrink: 0,
                      }}
                    >
                      {children.length > 0 ? (
                        isExpanded ? (
                          <ChevronDown size={12} strokeWidth={1.75} />
                        ) : (
                          <ChevronRight size={12} strokeWidth={1.75} />
                        )
                      ) : null}
                    </button>
                    <button
                      type="button"
                      className="cia-nav-item"
                      data-active={parentActive ? 'true' : undefined}
                      onClick={() => selectFilter({ kind: 'folder', folderId: parent.id })}
                      aria-current={parentActive ? 'page' : undefined}
                      style={{ paddingLeft: 4 }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                        <FolderIcon size={12} strokeWidth={1.75} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {parent.name}
                        </span>
                      </span>
                      <span className="cia-tabular" style={{ fontSize: 11, color: 'var(--cia-text-muted)' }}>
                        {parentCount}
                      </span>
                    </button>
                  </div>

                  {isExpanded &&
                    children.map((child) => {
                      const active = filter.kind === 'folder' && filter.folderId === child.id;
                      const count = activeNotebooks.filter((nb) => nb.folderId === child.id).length;
                      return (
                        <button
                          key={child.id}
                          type="button"
                          className="cia-nav-item"
                          data-active={active ? 'true' : undefined}
                          onClick={() => selectFilter({ kind: 'folder', folderId: child.id })}
                          aria-current={active ? 'page' : undefined}
                          style={{ paddingLeft: 28 }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                            <span
                              aria-hidden="true"
                              style={{
                                width: 8,
                                height: 8,
                                borderRadius: 'var(--cia-radius-xs)',
                                backgroundColor: child.colorToken,
                                border: '1px solid var(--cia-border-strong)',
                                flexShrink: 0,
                              }}
                            />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {child.name}
                            </span>
                          </span>
                          <span className="cia-tabular" style={{ fontSize: 11, color: 'var(--cia-text-muted)' }}>
                            {count}
                          </span>
                        </button>
                      );
                    })}
                </div>
              );
            })}
          </div>
        </nav>

        {/* Rail Footer: Sync, Account & Theme Toggle */}
        <div
          style={{
            padding: '10px 12px',
            borderTop: '1px solid var(--cia-border-hairline)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <SyncStatusIndicator status={syncStatus ?? 'offline'} />
          {accountFooter}
          <Button
            variant="secondary"
            size="sm"
            onClick={toggleTheme}
            aria-label={theme === 'muji-light' ? 'Switch to Night Desk' : 'Switch to Light Desk'}
            style={{ width: '100%', justifyContent: 'flex-start' }}
          >
            {theme === 'muji-light' ? (
              <>
                <Moon size={12} strokeWidth={1.75} />
                <span>Night Desk</span>
              </>
            ) : (
              <>
                <Sun size={12} strokeWidth={1.75} />
                <span>Muji Light</span>
              </>
            )}
          </Button>
        </div>
      </Rail>

      {/* Main Shelf Workspace */}
      <main className="cia-dashboard-main">
        <header className="cia-dashboard-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <Button
              size="sm"
              variant="secondary"
              iconOnly
              className="cia-dashboard-menu-btn"
              aria-label="Open library navigation"
              onClick={() => setRailOpen(true)}
            >
              <Menu size={14} strokeWidth={1.75} />
            </Button>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, minWidth: 0 }}>
              <h1
                style={{
                  margin: 0,
                  fontSize: 15,
                  fontWeight: 600,
                  fontFamily: 'var(--cia-font-serif)',
                  color: 'var(--cia-text-primary)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {viewTitle}
              </h1>
              <span className="cia-tabular" style={{ fontSize: 11.5, color: 'var(--cia-text-muted)', whiteSpace: 'nowrap' }}>
                {visibleNotebooks.length} {visibleNotebooks.length === 1 ? 'notebook' : 'notebooks'}
              </span>
            </div>
          </div>

          <div className="cia-dashboard-header-controls">
            <div className="cia-dashboard-search">
              <Search
                size={13}
                strokeWidth={1.75}
                style={{
                  position: 'absolute',
                  left: 8,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--cia-text-muted)',
                  pointerEvents: 'none',
                }}
              />
              <Input
                aria-label="Filter notebooks"
                placeholder="Filter by title or code"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                style={{ paddingLeft: 26, paddingRight: query ? 26 : 9 }}
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear filter"
                  onClick={() => setQuery('')}
                  style={{
                    position: 'absolute',
                    right: 4,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    width: 20,
                    height: 20,
                    padding: 0,
                    border: 0,
                    background: 'transparent',
                    color: 'var(--cia-text-muted)',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <X size={12} strokeWidth={1.75} />
                </button>
              )}
            </div>
            {onImportPdfNotebook && (
              <>
                <Button
                  variant="secondary"
                  disabled={importingPdf}
                  onClick={() => pdfInputRef.current?.click()}
                >
                  <Upload size={13} strokeWidth={1.75} />
                  <span>{importingPdf ? 'Importing...' : 'Import PDF'}</span>
                </Button>
                <input
                  ref={pdfInputRef}
                  type="file"
                  accept="application/pdf"
                  aria-label="Import PDF notebook"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    setImportingPdf(true);
                    setImportError(null);
                    void onImportPdfNotebook(file)
                      .catch((err) => {
                        setImportError(
                          err instanceof Error ? err.message : 'PDF import failed.',
                        );
                      })
                      .finally(() => setImportingPdf(false));
                  }}
                />
              </>
            )}
            <Button
              variant="primary"
              onClick={() => onNewNotebook(filter.kind === 'folder' ? filter.folderId : null)}
            >
              <Plus size={13} strokeWidth={1.75} />
              <span>New Notebook</span>
            </Button>
          </div>
        </header>

        <div className="cia-dashboard-content">
          {importError && (
            <div
              role="alert"
              style={{
                marginBottom: 16,
                padding: '9px 12px',
                border: '1px solid var(--cia-accent-crimson)',
                borderRadius: 'var(--cia-radius-xs)',
                backgroundColor: 'var(--cia-accent-crimson-tint)',
                color: 'var(--cia-accent-crimson)',
                fontSize: 12,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <span>{importError}</span>
              <Button size="sm" variant="ghost" onClick={() => setImportError(null)}>
                Dismiss
              </Button>
            </div>
          )}
          {filter.kind === 'trash' && (
            <div
              style={{
                marginBottom: 20,
                padding: '9px 12px',
                border: '1px solid var(--cia-border-hairline)',
                borderRadius: 'var(--cia-radius-sm)',
                backgroundColor: 'var(--cia-bg-surface)',
                fontSize: 12,
                color: 'var(--cia-text-secondary)',
              }}
            >
              Notebooks in Trash are retained for 30 days before permanent deletion. Restore to return them to their subject shelf.
            </div>
          )}

          {visibleNotebooks.length === 0 ? (
            <div
              style={{
                padding: '52px 24px',
                textAlign: 'center',
                border: '1px dashed var(--cia-border-strong)',
                borderRadius: 'var(--cia-radius-sm)',
                backgroundColor: 'var(--cia-bg-surface)',
                color: 'var(--cia-text-muted)',
                fontSize: 12.5,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 12,
              }}
            >
              <span>
                {filter.kind === 'trash'
                  ? 'Trash is empty.'
                  : filter.kind === 'bookmarks'
                    ? 'No bookmarked notebooks yet.'
                    : 'No notebooks match this view.'}
              </span>
              {query.trim() ? (
                <Button size="sm" variant="secondary" onClick={() => setQuery('')}>
                  Clear filter
                </Button>
              ) : filter.kind !== 'trash' && filter.kind !== 'bookmarks' ? (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => onNewNotebook(filter.kind === 'folder' ? filter.folderId : null)}
                >
                  <Plus size={12} strokeWidth={1.75} />
                  <span>New Notebook</span>
                </Button>
              ) : null}
            </div>
          ) : (
            <div
              data-testid="notebook-shelf"
              className="cia-shelf-grid"
            >
              {visibleNotebooks.map((nb) => (
                <NotebookCoverCard
                  key={nb.id}
                  notebook={nb}
                  artImage={customArtByNotebookId[nb.id] ?? null}
                  folderName={nb.folderId ? folderMap.get(nb.folderId)?.name : undefined}
                  isTrash={filter.kind === 'trash'}
                  onOpen={onOpenNotebook}
                  onEditCover={onEditCover}
                  onToggleBookmark={onToggleBookmark}
                  onMoveToTrash={onMoveToTrash}
                  onRestore={onRestoreNotebook}
                  onDeletePermanently={onDeletePermanently}
                />
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
