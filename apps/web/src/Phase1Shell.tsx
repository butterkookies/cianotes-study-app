import React, { useMemo, useState } from 'react';
import { ThemeProvider } from '@cianotes/design-system';
import {
  PAPER_DIMENSIONS_PT,
  type CoverSpec,
  type NotebookSummary,
  type PageDescriptor,
} from '@cianotes/shared-types';
import { generateKeyBetween } from 'fractional-indexing';
import { CoverStudioModal } from './features/cover-studio/CoverStudioModal.js';
import type { CoverArtDrawable } from './features/cover-studio/coverCompositor.js';
import { DashboardView } from './features/dashboard/DashboardView.js';
import {
  DEMO_USER_ID,
  createInitialFolders,
  createInitialNotebooks,
  createInitialPagesByNotebook,
} from './features/dashboard/sampleData.js';
import { PageOverviewGrid } from './features/page-overview/PageOverviewGrid.js';

function createUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const hex = () => Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
  return `${hex()}-${hex().slice(0, 4)}-4${hex().slice(0, 3)}-8${hex().slice(0, 3)}-${hex()}${hex().slice(0, 4)}`;
}

const DEFAULT_NEW_COVER: CoverSpec = {
  sizePreset: 'A4',
  binding: 'muji-cloth-tape',
  stock: 'kraft',
  colorToken: '#DFD3BE',
  spineColorToken: '#2C2A27',
  label: {
    courseCode: 'COURSE',
    title: 'Untitled Study Notebook',
    term: 'Fall 2026',
    position: 'middle-band',
    style: 'paper-label',
  },
  customArtAssetSha256: null,
  renderedCoverSha256: null,
};

type CoverModalState =
  | { open: false }
  | { open: true; mode: 'create'; folderId: string | null; spec: CoverSpec }
  | { open: true; mode: 'edit'; notebookId: string; spec: CoverSpec };

export function Phase1Shell(): React.JSX.Element {
  const [folders] = useState(() => createInitialFolders());
  const [notebooks, setNotebooks] = useState<NotebookSummary[]>(() => createInitialNotebooks());
  const [pagesByNotebook, setPagesByNotebook] = useState<Record<string, PageDescriptor[]>>(() =>
    createInitialPagesByNotebook(),
  );
  const [customArtByNotebookId, setCustomArtByNotebookId] = useState<
    Record<string, CoverArtDrawable | undefined>
  >({});
  const [activeNotebookId, setActiveNotebookId] = useState<string | null>(null);
  const [coverModal, setCoverModal] = useState<CoverModalState>({ open: false });

  const folderNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of folders) map.set(f.id, f.name);
    return map;
  }, [folders]);

  const activeNotebook = useMemo(
    () => (activeNotebookId ? notebooks.find((n) => n.id === activeNotebookId) ?? null : null),
    [notebooks, activeNotebookId],
  );

  const handleOpenCoverEdit = (notebookId: string) => {
    const target = notebooks.find((n) => n.id === notebookId);
    if (!target) return;
    setCoverModal({
      open: true,
      mode: 'edit',
      notebookId,
      spec: target.coverSpec,
    });
  };

  const handleSaveCover = (spec: CoverSpec, artImage: CoverArtDrawable | null) => {
    if (!coverModal.open) return;

    const nowIso = new Date().toISOString();
    if (coverModal.mode === 'create') {
      const nbId = createUuid();
      const firstPageId = createUuid();
      const dims = PAPER_DIMENSIONS_PT[spec.sizePreset];
      const fullTitle = spec.label.courseCode
        ? `${spec.label.courseCode} ${spec.label.title}`.trim()
        : spec.label.title;

      const created: NotebookSummary = {
        id: nbId,
        userId: DEMO_USER_ID,
        folderId: coverModal.folderId,
        title: fullTitle,
        coverSpec: spec,
        defaultPageSpec: {
          sizePreset: spec.sizePreset,
          widthPt: dims.w,
          heightPt: dims.h,
          templateId: 'dot',
          paperStock: 'muji-ivory',
          grainIntensity: 'subtle',
        },
        lastOpenedPageId: firstPageId,
        pageCount: 1,
        driveBackupFileId: null,
        isBookmarked: false,
        dueReviewCount: 0,
        deletedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const initialPage: PageDescriptor = {
        pageId: firstPageId,
        kind: 'paper',
        index: generateKeyBetween(null, null),
        templateId: 'dot',
        paperStock: 'muji-ivory',
        grainIntensity: 'subtle',
        widthPt: dims.w,
        heightPt: dims.h,
        bookmarked: false,
        hasAnnotations: false,
        thumbRev: 1,
      };

      setNotebooks((prev) => [created, ...prev]);
      setPagesByNotebook((prev) => ({ ...prev, [nbId]: [initialPage] }));
      if (artImage) {
        setCustomArtByNotebookId((prev) => ({ ...prev, [nbId]: artImage }));
      }
      setActiveNotebookId(nbId);
    } else {
      const targetId = coverModal.notebookId;
      setNotebooks((prev) =>
        prev.map((nb) =>
          nb.id === targetId
            ? {
                ...nb,
                coverSpec: spec,
                updatedAt: nowIso,
              }
            : nb,
        ),
      );
      setCustomArtByNotebookId((prev) => ({
        ...prev,
        [targetId]: artImage ?? undefined,
      }));
    }

    setCoverModal({ open: false });
  };

  const handleToggleBookmark = (notebookId: string) => {
    setNotebooks((prev) =>
      prev.map((nb) =>
        nb.id === notebookId
          ? { ...nb, isBookmarked: !nb.isBookmarked, updatedAt: new Date().toISOString() }
          : nb,
      ),
    );
  };

  const handleMoveToTrash = (notebookId: string) => {
    setNotebooks((prev) =>
      prev.map((nb) =>
        nb.id === notebookId
          ? { ...nb, deletedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
          : nb,
      ),
    );
    if (activeNotebookId === notebookId) setActiveNotebookId(null);
  };

  const handleRestoreNotebook = (notebookId: string) => {
    setNotebooks((prev) =>
      prev.map((nb) =>
        nb.id === notebookId
          ? { ...nb, deletedAt: null, updatedAt: new Date().toISOString() }
          : nb,
      ),
    );
  };

  const handleDeletePermanently = (notebookId: string) => {
    setNotebooks((prev) => prev.filter((nb) => nb.id !== notebookId));
    setPagesByNotebook((prev) => {
      const next = { ...prev };
      delete next[notebookId];
      return next;
    });
  };

  const handleUpdatePages = (
    notebookId: string,
    nextPages: PageDescriptor[],
    nextLastOpenedPageId?: string | null,
  ) => {
    setPagesByNotebook((prev) => ({ ...prev, [notebookId]: nextPages }));
    setNotebooks((prev) =>
      prev.map((nb) =>
        nb.id === notebookId
          ? {
              ...nb,
              pageCount: nextPages.length,
              lastOpenedPageId:
                nextLastOpenedPageId !== undefined ? nextLastOpenedPageId : nb.lastOpenedPageId,
              updatedAt: new Date().toISOString(),
            }
          : nb,
      ),
    );
  };

  const handleRenameNotebook = (notebookId: string, title: string) => {
    setNotebooks((prev) =>
      prev.map((nb) =>
        nb.id === notebookId
          ? {
              ...nb,
              title,
              coverSpec: {
                ...nb.coverSpec,
                label: { ...nb.coverSpec.label, title },
              },
              updatedAt: new Date().toISOString(),
            }
          : nb,
      ),
    );
  };

  return (
    <ThemeProvider>
      {activeNotebook ? (
        <PageOverviewGrid
          notebook={activeNotebook}
          folderName={
            activeNotebook.folderId ? folderNameById.get(activeNotebook.folderId) : undefined
          }
          pages={pagesByNotebook[activeNotebook.id] ?? []}
          onBackToDashboard={() => setActiveNotebookId(null)}
          onRenameNotebook={(title) => handleRenameNotebook(activeNotebook.id, title)}
          onEditCover={() => handleOpenCoverEdit(activeNotebook.id)}
          onUpdatePages={(nextPages, nextLast) =>
            handleUpdatePages(activeNotebook.id, nextPages, nextLast)
          }
        />
      ) : (
        <DashboardView
          folders={folders}
          notebooks={notebooks}
          customArtByNotebookId={customArtByNotebookId}
          onOpenNotebook={setActiveNotebookId}
          onNewNotebook={(folderId) =>
            setCoverModal({
              open: true,
              mode: 'create',
              folderId,
              spec: DEFAULT_NEW_COVER,
            })
          }
          onEditCover={handleOpenCoverEdit}
          onToggleBookmark={handleToggleBookmark}
          onMoveToTrash={handleMoveToTrash}
          onRestoreNotebook={handleRestoreNotebook}
          onDeletePermanently={handleDeletePermanently}
        />
      )}

      {coverModal.open && (
        <CoverStudioModal
          open
          mode={coverModal.mode}
          initialSpec={coverModal.spec}
          initialArtImage={
            coverModal.mode === 'edit' ? (customArtByNotebookId[coverModal.notebookId] ?? null) : null
          }
          pageCount={
            coverModal.mode === 'edit' ? (pagesByNotebook[coverModal.notebookId]?.length ?? 0) : 1
          }
          onCancel={() => setCoverModal({ open: false })}
          onSave={handleSaveCover}
        />
      )}
    </ThemeProvider>
  );
}
