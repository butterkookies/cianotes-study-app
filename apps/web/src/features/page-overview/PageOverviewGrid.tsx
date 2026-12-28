import React, { useMemo, useRef, useState } from 'react';
import {
  Badge,
  Button,
  Input,
  TabStrip,
  type TabItem,
} from '@cianotes/design-system';
import type {
  NotebookSummary,
  PageDescriptor,
  PageRotation,
  PaperTemplate,
} from '@cianotes/shared-types';
import { generateKeyBetween } from 'fractional-indexing';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  CheckSquare,
  Copy,
  Download,
  Edit3,
  FileText,
  GripVertical,
  Plus,
  RotateCw,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { sortPagesByIndex } from '../dashboard/sampleData.js';

export type NotebookTab = 'overview' | 'study-canvas' | 'review-deck';
export type PageFilter = 'all' | 'bookmarked' | 'annotated' | 'pdf' | 'paper';

const TEMPLATE_OPTIONS: readonly { id: PaperTemplate; label: string }[] = [
  { id: 'blank', label: 'Blank' },
  { id: 'dot', label: 'Dot Grid' },
  { id: 'grid', label: 'Square Grid' },
  { id: 'ruled', label: 'Ruled' },
  { id: 'cornell', label: 'Cornell Notes' },
  { id: 'planner', label: 'Study Planner' },
];

export interface PageOverviewGridProps {
  notebook: NotebookSummary;
  folderName?: string;
  pages: readonly PageDescriptor[];
  onBackToDashboard: () => void;
  onRenameNotebook: (title: string) => void;
  onEditCover: () => void;
  onUpdatePages: (nextPages: PageDescriptor[], nextLastOpenedPageId?: string | null) => void;
  activeTab?: NotebookTab;
  onTabChange?: (tab: NotebookTab) => void;
  dueReviewCount?: number;
  onOpenPageInCanvas?: (pageId: string) => void;
  headerActions?: React.ReactNode;
  renderStudyCanvas?: () => React.ReactNode;
  renderReviewDeck?: () => React.ReactNode;
  onImportPdf?: (file: File) => Promise<void>;
}

function nextRotation(current: PageRotation): PageRotation {
  switch (current) {
    case 0:
      return 90;
    case 90:
      return 180;
    case 180:
      return 270;
    case 270:
      return 0;
  }
}

function generateUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const hex = () => Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
  return `${hex()}-${hex().slice(0, 4)}-4${hex().slice(0, 3)}-8${hex().slice(0, 3)}-${hex()}${hex().slice(0, 4)}`;
}

function PageThumbnailArtwork({ page }: { page: PageDescriptor }): React.JSX.Element {
  const rotation = page.kind === 'pdf' ? page.pdfRotationDelta : 0;
  const swapped = rotation === 90 || rotation === 270;
  const rawW = page.kind === 'infinite' ? 595 : page.widthPt;
  const rawH = page.kind === 'infinite' ? 842 : page.heightPt;
  const effW = swapped ? rawH : rawW;
  const effH = swapped ? rawW : rawH;
  const aspectRatio = `${Math.round(effW)} / ${Math.round(effH)}`;

  const templateId = page.kind === 'pdf' ? null : page.templateId;

  return (
    <div
      style={{
        width: '100%',
        aspectRatio,
        maxHeight: 196,
        margin: '0 auto',
        position: 'relative',
        backgroundColor: 'var(--cia-paper-ivory)',
        border: '1px solid var(--cia-border-strong)',
        borderRadius: 'var(--cia-radius-xs)',
        overflow: 'hidden',
        boxShadow: 'var(--cia-shadow-sheet)',
      }}
    >
      {page.kind === 'pdf' ? (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            padding: 12,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            backgroundColor: '#FAF9F6',
            color: '#524E47',
          }}
        >
          <div style={{ width: '58%', height: 6, backgroundColor: '#524E47', opacity: 0.72 }} />
          <div style={{ width: '82%', height: 3, backgroundColor: '#C8C2B6' }} />
          <div style={{ width: '74%', height: 3, backgroundColor: '#C8C2B6' }} />
          <div
            style={{
              flex: 1,
              marginTop: 4,
              border: '1px solid #DFDBD2',
              backgroundColor: '#F4F1EA',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 10,
              color: '#767168',
            }}
          >
            Slide {page.sourcePageIndex + 1}
          </div>
          {rotation > 0 && (
            <span
              className="cia-tabular"
              style={{ fontSize: 9.5, color: '#9E3B33', alignSelf: 'flex-end' }}
            >
              {rotation}°
            </span>
          )}
        </div>
      ) : (
        <svg
          viewBox="0 0 100 130"
          preserveAspectRatio="none"
          aria-hidden="true"
          style={{ width: '100%', height: '100%', display: 'block', backgroundColor: '#FAF9F6' }}
        >
          {templateId === 'ruled' &&
            Array.from({ length: 11 }, (_, idx) => (
              <line
                key={idx}
                x1="8"
                y1={14 + idx * 10}
                x2="92"
                y2={14 + idx * 10}
                stroke="#DFDBD2"
                strokeWidth="0.8"
              />
            ))}
          {templateId === 'grid' && (
            <>
              {Array.from({ length: 10 }, (_, idx) => (
                <line
                  key={`h-${idx}`}
                  x1="0"
                  y1={idx * 13}
                  x2="100"
                  y2={idx * 13}
                  stroke="#E2DDD3"
                  strokeWidth="0.7"
                />
              ))}
              {Array.from({ length: 8 }, (_, idx) => (
                <line
                  key={`v-${idx}`}
                  x1={idx * 12.5}
                  y1="0"
                  x2={idx * 12.5}
                  y2="130"
                  stroke="#E2DDD3"
                  strokeWidth="0.7"
                />
              ))}
            </>
          )}
          {templateId === 'dot' &&
            Array.from({ length: 8 }, (_, r) =>
              Array.from({ length: 6 }, (_, c) => (
                <circle
                  key={`${r}-${c}`}
                  cx={10 + c * 16}
                  cy={14 + r * 15}
                  r="1"
                  fill="#C8C2B6"
                />
              )),
            )}
          {templateId === 'cornell' && (
            <>
              <line x1="0" y1="18" x2="100" y2="18" stroke="#C8C2B6" strokeWidth="1" />
              <line x1="28" y1="18" x2="28" y2="108" stroke="#C8C2B6" strokeWidth="1" />
              <line x1="0" y1="108" x2="100" y2="108" stroke="#C8C2B6" strokeWidth="1" />
              {Array.from({ length: 8 }, (_, idx) => (
                <line
                  key={idx}
                  x1="32"
                  y1={28 + idx * 10}
                  x2="94"
                  y2={28 + idx * 10}
                  stroke="#E2DDD3"
                  strokeWidth="0.7"
                />
              ))}
            </>
          )}
          {templateId === 'planner' && (
            <>
              <rect x="8" y="10" width="84" height="16" fill="none" stroke="#C8C2B6" strokeWidth="0.8" />
              <rect x="8" y="34" width="40" height="44" fill="none" stroke="#D5CFC3" strokeWidth="0.8" />
              <rect x="52" y="34" width="40" height="44" fill="none" stroke="#D5CFC3" strokeWidth="0.8" />
              <rect x="8" y="84" width="84" height="36" fill="none" stroke="#D5CFC3" strokeWidth="0.8" />
            </>
          )}
        </svg>
      )}

      {/* Crimson corner bookmark tab */}
      {page.bookmarked && (
        <div
          data-testid={`page-bookmark-flag-${page.pageId}`}
          aria-label="Bookmarked page"
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            width: 0,
            height: 0,
            borderTop: '16px solid var(--cia-accent-crimson)',
            borderLeft: '16px solid transparent',
          }}
        />
      )}
    </div>
  );
}

function pageKindLabel(page: PageDescriptor): string {
  if (page.kind === 'pdf') return `PDF Slide ${page.sourcePageIndex + 1}`;
  if (page.kind === 'infinite') return `Infinite (${page.templateId})`;
  return TEMPLATE_OPTIONS.find((t) => t.id === page.templateId)?.label ?? page.templateId;
}

export function PageOverviewGrid({
  notebook,
  folderName,
  pages,
  onBackToDashboard,
  onRenameNotebook,
  onEditCover,
  onUpdatePages,
  activeTab: controlledActiveTab,
  onTabChange,
  dueReviewCount,
  onOpenPageInCanvas,
  headerActions,
  renderStudyCanvas,
  renderReviewDeck,
  onImportPdf,
}: PageOverviewGridProps): React.JSX.Element {
  const [internalActiveTab, setInternalActiveTab] = useState<NotebookTab>('overview');
  const activeTab = controlledActiveTab ?? internalActiveTab;
  const setActiveTab = (next: NotebookTab) => {
    if (controlledActiveTab === undefined) setInternalActiveTab(next);
    onTabChange?.(next);
  };
  const [filter, setFilter] = useState<PageFilter>('all');
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(notebook.title);
  const [insertSlotIndex, setInsertSlotIndex] = useState<number | null>(null);
  const [draggedPageId, setDraggedPageId] = useState<string | null>(null);
  const [dragOverPageId, setDragOverPageId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [importingPdf, setImportingPdf] = useState(false);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);

  const orderedPages = useMemo(() => sortPagesByIndex(pages), [pages]);

  const counts = useMemo(() => {
    let bookmarked = 0;
    let annotated = 0;
    let pdf = 0;
    let paper = 0;
    for (const p of orderedPages) {
      if (p.bookmarked) bookmarked += 1;
      if (p.hasAnnotations) annotated += 1;
      if (p.kind === 'pdf') pdf += 1;
      else paper += 1;
    }
    return { all: orderedPages.length, bookmarked, annotated, pdf, paper };
  }, [orderedPages]);

  const visiblePages = useMemo(() => {
    switch (filter) {
      case 'bookmarked':
        return orderedPages.filter((p) => p.bookmarked);
      case 'annotated':
        return orderedPages.filter((p) => p.hasAnnotations);
      case 'pdf':
        return orderedPages.filter((p) => p.kind === 'pdf');
      case 'paper':
        return orderedPages.filter((p) => p.kind !== 'pdf');
      default:
        return orderedPages;
    }
  }, [orderedPages, filter]);

  const resumePageNumber = useMemo(() => {
    if (!notebook.lastOpenedPageId) return orderedPages.length > 0 ? 1 : 0;
    const idx = orderedPages.findIndex((p) => p.pageId === notebook.lastOpenedPageId);
    return idx === -1 ? (orderedPages.length > 0 ? 1 : 0) : idx + 1;
  }, [orderedPages, notebook.lastOpenedPageId]);

  const resumePage = useMemo(() => {
    if (resumePageNumber <= 0) return null;
    return orderedPages[resumePageNumber - 1] ?? null;
  }, [orderedPages, resumePageNumber]);

  const mainTabs: TabItem<NotebookTab>[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'study-canvas', label: 'Study Canvas' },
    { id: 'review-deck', label: 'Review Deck', count: dueReviewCount ?? notebook.dueReviewCount },
  ];

  const filterTabs: TabItem<PageFilter>[] = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'bookmarked', label: 'Bookmarked', count: counts.bookmarked },
    { id: 'annotated', label: 'Annotated', count: counts.annotated },
    { id: 'pdf', label: 'PDF Slides', count: counts.pdf },
    { id: 'paper', label: 'Added Notes', count: counts.paper },
  ];

  const commitTitle = () => {
    const trimmed = titleDraft.trim();
    if (trimmed && trimmed !== notebook.title) {
      onRenameNotebook(trimmed);
    }
    setEditingTitle(false);
  };

  const toggleSelect = (pageId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(pageId)) next.delete(pageId);
      else next.add(pageId);
      return next;
    });
  };

  const handleInsertPageAt = (slotAfterIndex: number, templateId: PaperTemplate) => {
    const prevPage = orderedPages[slotAfterIndex];
    const nextPage = orderedPages[slotAfterIndex + 1];
    const newIndex = generateKeyBetween(prevPage?.index ?? null, nextPage?.index ?? null);

    const refPage = prevPage ?? nextPage;
    const widthPt =
      refPage && refPage.kind !== 'infinite' ? refPage.widthPt : notebook.defaultPageSpec.widthPt;
    const heightPt =
      refPage && refPage.kind !== 'infinite' ? refPage.heightPt : notebook.defaultPageSpec.heightPt;

    const inserted: PageDescriptor = {
      pageId: generateUuid(),
      kind: 'paper',
      index: newIndex,
      templateId,
      paperStock: 'muji-ivory',
      grainIntensity: 'subtle',
      widthPt,
      heightPt,
      bookmarked: false,
      hasAnnotations: false,
      thumbRev: 1,
    };

    const next = sortPagesByIndex([...orderedPages, inserted]);
    onUpdatePages(next, inserted.pageId);
    setInsertSlotIndex(null);
    setStatusNotice(
      `Inserted ${TEMPLATE_OPTIONS.find((t) => t.id === templateId)?.label ?? templateId} page.`,
    );
  };

  const handleToggleBookmark = (pageId: string) => {
    onUpdatePages(
      orderedPages.map((p) => (p.pageId === pageId ? { ...p, bookmarked: !p.bookmarked } : p)),
    );
  };

  const handleRotatePage = (pageId: string) => {
    onUpdatePages(
      orderedPages.map((p) => {
        if (p.pageId !== pageId) return p;
        if (p.kind === 'pdf') {
          return { ...p, pdfRotationDelta: nextRotation(p.pdfRotationDelta), thumbRev: p.thumbRev + 1 };
        }
        if (p.kind === 'paper') {
          return { ...p, widthPt: p.heightPt, heightPt: p.widthPt, thumbRev: p.thumbRev + 1 };
        }
        return p;
      }),
    );
  };

  const handleDuplicatePage = (pageId: string) => {
    const idx = orderedPages.findIndex((p) => p.pageId === pageId);
    const source = orderedPages[idx];
    if (!source) return;
    const nextNeighbor = orderedPages[idx + 1];
    const clone: PageDescriptor = {
      ...source,
      pageId: generateUuid(),
      index: generateKeyBetween(source.index, nextNeighbor?.index ?? null),
      thumbRev: 1,
    };
    onUpdatePages(sortPagesByIndex([...orderedPages, clone]));
    setStatusNotice(`Duplicated page ${idx + 1}.`);
  };

  const handleDeletePage = (pageId: string) => {
    const remaining = orderedPages.filter((p) => p.pageId !== pageId);
    const nextLast =
      notebook.lastOpenedPageId === pageId ? (remaining[0]?.pageId ?? null) : undefined;
    onUpdatePages(remaining, nextLast);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(pageId);
      return next;
    });
  };

  const movePageToIndex = (sourceId: string, targetOrderedIndex: number) => {
    const fromIdx = orderedPages.findIndex((p) => p.pageId === sourceId);
    if (fromIdx === -1 || fromIdx === targetOrderedIndex) return;
    const source = orderedPages[fromIdx];
    if (!source) return;

    const without = orderedPages.filter((p) => p.pageId !== sourceId);
    const boundedTarget = Math.max(0, Math.min(without.length, targetOrderedIndex));
    const prev = without[boundedTarget - 1];
    const next = without[boundedTarget];
    const updatedIndex = generateKeyBetween(prev?.index ?? null, next?.index ?? null);
    const updated = sortPagesByIndex([...without, { ...source, index: updatedIndex }]);
    onUpdatePages(updated);
  };

  const handleBulkDelete = () => {
    if (selectedIds.size === 0) return;
    const remaining = orderedPages.filter((p) => !selectedIds.has(p.pageId));
    const nextLast =
      notebook.lastOpenedPageId && selectedIds.has(notebook.lastOpenedPageId)
        ? (remaining[0]?.pageId ?? null)
        : undefined;
    onUpdatePages(remaining, nextLast);
    setStatusNotice(`Deleted ${selectedIds.size} selected page(s).`);
    setSelectedIds(new Set());
  };

  const handleBulkExport = () => {
    setStatusNotice(
      `Queued ${selectedIds.size} page(s) for client-side PDF export (wires in Phase 2 pdf-export.worker.ts).`,
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', backgroundColor: 'var(--cia-bg-desk)' }}>
      {/* Header Bar */}
      <header
        style={{
          backgroundColor: 'var(--cia-bg-surface)',
          borderBottom: '1px solid var(--cia-border-hairline)',
          padding: '12px 24px 0',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
            {/* Breadcrumb */}
            <nav aria-label="Breadcrumb" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--cia-text-muted)' }}>
              <button
                type="button"
                onClick={onBackToDashboard}
                style={{
                  padding: 0,
                  border: 0,
                  background: 'transparent',
                  color: 'var(--cia-text-secondary)',
                  cursor: 'pointer',
                  fontSize: 11,
                }}
              >
                Subjects
              </button>
              {folderName && (
                <>
                  <span>/</span>
                  <span>{folderName}</span>
                </>
              )}
              <span>/</span>
              <span style={{ color: 'var(--cia-text-primary)' }}>{notebook.title}</span>
            </nav>

            {/* Title + Inline Edit */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {editingTitle ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Input
                    aria-label="Edit notebook title"
                    value={titleDraft}
                    autoFocus
                    onChange={(e) => setTitleDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitTitle();
                      if (e.key === 'Escape') {
                        setTitleDraft(notebook.title);
                        setEditingTitle(false);
                      }
                    }}
                    style={{ width: 260, height: 28 }}
                  />
                  <Button size="sm" variant="primary" onClick={commitTitle}>
                    <Check size={12} strokeWidth={1.75} />
                    <span>Save</span>
                  </Button>
                </div>
              ) : (
                <>
                  <h1 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: 'var(--cia-text-primary)' }}>
                    {notebook.title}
                  </h1>
                  <Button
                    size="sm"
                    variant="ghost"
                    iconOnly
                    aria-label="Rename notebook"
                    onClick={() => {
                      setTitleDraft(notebook.title);
                      setEditingTitle(true);
                    }}
                  >
                    <Edit3 size={12} strokeWidth={1.75} />
                  </Button>
                </>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {headerActions}
            {onImportPdf && (
              <>
                <Button
                  variant="secondary"
                  disabled={importingPdf}
                  onClick={() => pdfInputRef.current?.click()}
                >
                  <Upload size={12} strokeWidth={1.75} />
                  <span>{importingPdf ? 'Importing...' : 'Import PDF'}</span>
                </Button>
                <input
                  ref={pdfInputRef}
                  type="file"
                  accept="application/pdf"
                  aria-label="Import PDF pages"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    setImportingPdf(true);
                    setStatusNotice(null);
                    void onImportPdf(file)
                      .then(() => {
                        setStatusNotice(`Imported "${file.name}".`);
                      })
                      .catch((err) => {
                        setStatusNotice(
                          err instanceof Error ? `PDF import failed: ${err.message}` : 'PDF import failed.',
                        );
                      })
                      .finally(() => setImportingPdf(false));
                  }}
                />
              </>
            )}
            <Button variant="secondary" onClick={onEditCover}>
              Edit Cover
            </Button>
            <Button
              variant="primary"
              disabled={resumePageNumber === 0}
              onClick={() => {
                if (resumePage) onOpenPageInCanvas?.(resumePage.pageId);
                setActiveTab('study-canvas');
              }}
            >
              <span className="cia-tabular">Resume Page {resumePageNumber}</span>
              <ArrowRight size={13} strokeWidth={1.75} />
            </Button>
          </div>
        </div>

        {/* Notebook Tab Strip */}
        <TabStrip
          ariaLabel="Notebook views"
          tabs={mainTabs}
          activeId={activeTab}
          onChange={setActiveTab}
        />
      </header>

      {/* Main Content */}
      {activeTab === 'study-canvas' &&
        (renderStudyCanvas ? (
          renderStudyCanvas()
        ) : (
          <main style={{ flex: 1, padding: 32 }}>
            <div
              style={{
                maxWidth: 680,
                margin: '40px auto',
                padding: 24,
                border: '1px solid var(--cia-border-hairline)',
                borderRadius: 'var(--cia-radius-sm)',
                backgroundColor: 'var(--cia-bg-surface)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <FileText size={16} strokeWidth={1.75} style={{ color: 'var(--cia-accent-crimson)' }} />
                <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Study Canvas — Phase 2 Wave B</h2>
              </div>
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--cia-text-secondary)', lineHeight: 1.55 }}>
                The textured ink engine, two-tier PDF slide tiling, and Markdown baseline boxes connect here in Phase 2 Wave B.
                {resumePage
                  ? ` Active target: Page ${resumePageNumber} (${pageKindLabel(resumePage)}).`
                  : ' No pages in this notebook yet.'}
              </p>
              <div>
                <Button variant="secondary" onClick={() => setActiveTab('overview')}>
                  <ArrowLeft size={12} strokeWidth={1.75} />
                  <span>Back to Overview</span>
                </Button>
              </div>
            </div>
          </main>
        ))}

      {activeTab === 'review-deck' &&
        (renderReviewDeck ? (
          renderReviewDeck()
        ) : (
          <main style={{ flex: 1, padding: 32 }}>
            <div
              style={{
                maxWidth: 680,
                margin: '40px auto',
                padding: 24,
                border: '1px solid var(--cia-border-hairline)',
                borderRadius: 'var(--cia-radius-sm)',
                backgroundColor: 'var(--cia-bg-surface)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>Review Deck — Phase 2 Wave B</h2>
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--cia-text-secondary)', lineHeight: 1.55 }}>
                The offline FSRS active-recall Review Deck wires here in Phase 2 Wave B. Currently queued for{' '}
                <strong>{notebook.title}</strong>:{' '}
                <span className="cia-tabular">{dueReviewCount ?? notebook.dueReviewCount}</span> due card(s).
              </p>
              <div>
                <Button variant="secondary" onClick={() => setActiveTab('overview')}>
                  <ArrowLeft size={12} strokeWidth={1.75} />
                  <span>Back to Overview</span>
                </Button>
              </div>
            </div>
          </main>
        ))}

      {activeTab === 'overview' && (
        <main style={{ flex: 1, padding: '16px 24px 36px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Filter Strip + Multi-Select Bar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-end',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <TabStrip
              ariaLabel="Page filters"
              size="sm"
              tabs={filterTabs}
              activeId={filter}
              onChange={(next) => {
                setFilter(next);
                setInsertSlotIndex(null);
              }}
            />

            {selectedIds.size > 0 && (
              <div
                role="region"
                aria-label="Selected page actions"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '4px 8px',
                  border: '1px solid var(--cia-border-strong)',
                  borderRadius: 'var(--cia-radius-sm)',
                  backgroundColor: 'var(--cia-bg-surface)',
                }}
              >
                <span className="cia-tabular" style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--cia-text-primary)' }}>
                  {selectedIds.size} selected
                </span>
                <Button size="sm" variant="secondary" onClick={handleBulkExport}>
                  <Download size={11} strokeWidth={1.75} />
                  <span>Export Selected PDF</span>
                </Button>
                <Button size="sm" variant="danger" onClick={handleBulkDelete}>
                  <Trash2 size={11} strokeWidth={1.75} />
                  <span>Delete</span>
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSelectedIds(new Set())}>
                  Clear
                </Button>
              </div>
            )}
          </div>

          {statusNotice && (
            <div
              role="status"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '7px 10px',
                border: '1px solid var(--cia-border-hairline)',
                borderRadius: 'var(--cia-radius-xs)',
                backgroundColor: 'var(--cia-bg-surface)',
                fontSize: 11.5,
                color: 'var(--cia-text-secondary)',
              }}
            >
              <span>{statusNotice}</span>
              <Button size="sm" variant="ghost" onClick={() => setStatusNotice(null)}>
                Dismiss
              </Button>
            </div>
          )}

          {/* Interleave Study Page Picker Drawer/Panel when a '+' button is active */}
          {insertSlotIndex !== null && (
            <div
              role="region"
              aria-label="Insert study page"
              style={{
                padding: '10px 12px',
                border: '1px solid var(--cia-accent-crimson)',
                borderRadius: 'var(--cia-radius-sm)',
                backgroundColor: 'var(--cia-bg-surface-elevated)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--cia-text-primary)' }}>
                Insert study page {insertSlotIndex < 0 ? 'at start' : `after page ${insertSlotIndex + 1}`}:
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {TEMPLATE_OPTIONS.map((tpl) => (
                  <Button
                    key={tpl.id}
                    size="sm"
                    variant="secondary"
                    onClick={() => handleInsertPageAt(insertSlotIndex, tpl.id)}
                  >
                    {tpl.label}
                  </Button>
                ))}
                <Button size="sm" variant="ghost" onClick={() => setInsertSlotIndex(null)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}

          {/* Page Grid with Interleave '+' slot between every pair */}
          {visiblePages.length === 0 ? (
            <div
              style={{
                padding: '44px 20px',
                textAlign: 'center',
                border: '1px dashed var(--cia-border-strong)',
                borderRadius: 'var(--cia-radius-sm)',
                backgroundColor: 'var(--cia-bg-surface)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 10,
              }}
            >
              <span style={{ fontSize: 12.5, color: 'var(--cia-text-muted)' }}>
                No pages match this filter.
              </span>
              <Button variant="secondary" size="sm" onClick={() => setInsertSlotIndex(orderedPages.length - 1)}>
                <Plus size={12} strokeWidth={1.75} />
                <span>Add Study Page</span>
              </Button>
            </div>
          ) : (
            <div
              data-testid="page-overview-grid"
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'stretch',
                gap: '20px 6px',
              }}
            >
              {visiblePages.map((page) => {
                const orderedIdx = orderedPages.findIndex((p) => p.pageId === page.pageId);
                const selected = selectedIds.has(page.pageId);
                const isDragOver = dragOverPageId === page.pageId && draggedPageId !== page.pageId;
                const isLastOpen = page.pageId === notebook.lastOpenedPageId;

                return (
                  <React.Fragment key={page.pageId}>
                    <article
                      data-testid={`page-card-${page.pageId}`}
                      draggable={filter === 'all'}
                      onDragStart={(e) => {
                        setDraggedPageId(page.pageId);
                        e.dataTransfer.setData('text/plain', page.pageId);
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragOver={(e) => {
                        if (filter !== 'all') return;
                        e.preventDefault();
                        setDragOverPageId(page.pageId);
                      }}
                      onDragLeave={() => setDragOverPageId(null)}
                      onDrop={(e) => {
                        if (filter !== 'all') return;
                        e.preventDefault();
                        const sourceId = e.dataTransfer.getData('text/plain') || draggedPageId;
                        setDraggedPageId(null);
                        setDragOverPageId(null);
                        if (sourceId && sourceId !== page.pageId) {
                          movePageToIndex(sourceId, orderedIdx);
                        }
                      }}
                      onDragEnd={() => {
                        setDraggedPageId(null);
                        setDragOverPageId(null);
                      }}
                      style={{
                        width: 176,
                        padding: 10,
                        borderRadius: 'var(--cia-radius-sm)',
                        border: `1px solid ${
                          isDragOver || selected
                            ? 'var(--cia-accent-crimson)'
                            : 'var(--cia-border-hairline)'
                        }`,
                        backgroundColor: selected
                          ? 'var(--cia-accent-crimson-tint)'
                          : 'var(--cia-bg-surface)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                        opacity: draggedPageId === page.pageId ? 0.5 : 1,
                      }}
                    >
                      {/* Top row: select checkbox + drag grip + page number */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <Button
                            size="sm"
                            variant="ghost"
                            iconOnly
                            aria-label={`Select page ${orderedIdx + 1}`}
                            aria-pressed={selected}
                            onClick={() => toggleSelect(page.pageId)}
                          >
                            {selected ? (
                              <CheckSquare size={12} strokeWidth={1.75} style={{ color: 'var(--cia-accent-crimson)' }} />
                            ) : (
                              <Square size={12} strokeWidth={1.75} />
                            )}
                          </Button>
                          <span
                            className="cia-tabular"
                            style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--cia-text-primary)' }}
                          >
                            p. {orderedIdx + 1}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                          {isLastOpen && <Badge variant="crimson">Last</Badge>}
                          {filter === 'all' && (
                            <GripVertical
                              size={12}
                              strokeWidth={1.75}
                              aria-hidden="true"
                              style={{ color: 'var(--cia-text-muted)', cursor: 'grab' }}
                            />
                          )}
                        </div>
                      </div>

                      {/* Thumbnail Preview */}
                      <button
                        type="button"
                        aria-label={`Open page ${orderedIdx + 1} in Study Canvas`}
                        onClick={() => {
                          onOpenPageInCanvas?.(page.pageId);
                          setActiveTab('study-canvas');
                        }}
                        style={{
                          display: 'block',
                          width: '100%',
                          padding: 0,
                          border: 0,
                          background: 'transparent',
                          cursor: 'pointer',
                        }}
                      >
                        <PageThumbnailArtwork page={page} />
                      </button>

                      {/* Label */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                        <span
                          style={{
                            fontSize: 11,
                            color: 'var(--cia-text-secondary)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {pageKindLabel(page)}
                        </span>
                        {page.hasAnnotations && (
                          <span style={{ fontSize: 10, color: 'var(--cia-status-ok)', fontWeight: 500 }}>
                            Annotated
                          </span>
                        )}
                      </div>

                      {/* Per-page controls */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, marginTop: 'auto' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                          <Button
                            size="sm"
                            variant="ghost"
                            iconOnly
                            active={page.bookmarked}
                            aria-label={`Bookmark page ${orderedIdx + 1}`}
                            onClick={() => handleToggleBookmark(page.pageId)}
                          >
                            <Bookmark size={11} strokeWidth={1.75} />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            iconOnly
                            aria-label={`Rotate page ${orderedIdx + 1}`}
                            onClick={() => handleRotatePage(page.pageId)}
                          >
                            <RotateCw size={11} strokeWidth={1.75} />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            iconOnly
                            aria-label={`Duplicate page ${orderedIdx + 1}`}
                            onClick={() => handleDuplicatePage(page.pageId)}
                          >
                            <Copy size={11} strokeWidth={1.75} />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            iconOnly
                            aria-label={`Delete page ${orderedIdx + 1}`}
                            onClick={() => handleDeletePage(page.pageId)}
                          >
                            <Trash2 size={11} strokeWidth={1.75} />
                          </Button>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                          <Button
                            size="sm"
                            variant="ghost"
                            iconOnly
                            disabled={orderedIdx === 0}
                            aria-label={`Move page ${orderedIdx + 1} left`}
                            onClick={() => movePageToIndex(page.pageId, orderedIdx - 1)}
                          >
                            <ArrowLeft size={11} strokeWidth={1.75} />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            iconOnly
                            disabled={orderedIdx === orderedPages.length - 1}
                            aria-label={`Move page ${orderedIdx + 1} right`}
                            onClick={() => movePageToIndex(page.pageId, orderedIdx + 1)}
                          >
                            <ArrowRight size={11} strokeWidth={1.75} />
                          </Button>
                        </div>
                      </div>
                    </article>

                    {/* Interleave '+' insertion button after every thumbnail */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 24,
                      }}
                    >
                      <Button
                        size="sm"
                        variant={insertSlotIndex === orderedIdx ? 'primary' : 'ghost'}
                        iconOnly
                        aria-label={`Insert study page after page ${orderedIdx + 1}`}
                        title={`Insert study page after page ${orderedIdx + 1}`}
                        onClick={() =>
                          setInsertSlotIndex((prev) => (prev === orderedIdx ? null : orderedIdx))
                        }
                        style={{
                          width: 24,
                          height: 24,
                          border: `1px solid ${
                            insertSlotIndex === orderedIdx
                              ? 'var(--cia-accent-crimson)'
                              : 'var(--cia-border-hairline)'
                          }`,
                        }}
                      >
                        <Plus size={12} strokeWidth={1.75} />
                      </Button>
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
          )}
        </main>
      )}
    </div>
  );
}
