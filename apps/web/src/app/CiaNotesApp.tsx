import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, ThemeProvider } from '@cianotes/design-system';
import {
  PAPER_DIMENSIONS_PT,
  type CoverSpec,
  type NotebookSummary,
  type PageDescriptor,
  type RectPt,
  type ReviewCard,
  type ReviewCardType,
  type ReviewRating,
  type SlideNightMode,
  type UserSticker,
} from '@cianotes/shared-types';
import { generateKeyBetween } from 'fractional-indexing';
import { CoverStudioModal } from '../features/cover-studio/CoverStudioModal.js';
import type { CoverArtDrawable } from '../features/cover-studio/coverCompositor.js';
import { DashboardView } from '../features/dashboard/DashboardView.js';
import {
  DEMO_USER_ID,
  createInitialFolders,
  createInitialNotebooks,
  createInitialPagesByNotebook,
  sortPagesByIndex,
} from '../features/dashboard/sampleData.js';
import { GeminiStudyDrawer } from '../features/gemini-drawer/GeminiStudyDrawer.js';
import { GoogleIntegrationsModal } from '../features/integrations/GoogleIntegrationsModal.js';
import {
  PageOverviewGrid,
  type NotebookTab,
} from '../features/page-overview/PageOverviewGrid.js';
import { ReviewDeckView } from '../features/review-deck/ReviewDeckView.js';
import {
  createManualReviewCard,
  deleteReviewCard,
  getDueCountsByNotebook,
  listNotebookCards,
  rateReviewCard,
  saveReviewCards,
  seedDemoReviewCards,
} from '../features/review-deck/reviewDeckStore.js';
import {
  createSampleStickers,
  createUuid,
  loadUserStickers,
  saveUserStickers,
} from '../features/stickers/stickerStore.js';
import { StudyWorkspaceView } from '../features/workspace/StudyWorkspaceView.js';
import {
  createInitialWorkspaceElements,
  createMarkdownBoxElement,
  createStickyNoteElement,
  nextElementIndex,
  type JumpHighlightTarget,
  type WorkspaceElementsByPage,
} from '../features/workspace/workspaceTypes.js';

export interface GeminiLassoContextLike {
  pageId: string;
  pageNumber: number;
  lassoPngBase64: string;
  rectPt: { x: number; y: number; w: number; h: number };
  slideText?: string;
}

export interface CiaNotesAppProps {
  userId?: string;
  renderGeminiDrawer?: (props: {
    open: boolean;
    notebookId: string;
    notebookTitle: string;
    activePageId: string | null;
    activePageNumber: number;
    pages: readonly PageDescriptor[];
    initialAction?: 'transcribe' | 'explain' | 'study-prep' | 'ask-notebook';
    lassoContext?: GeminiLassoContextLike | null;
    onClose: () => void;
    onInsertMarkdownBox: (markdown: string, pageId: string) => void;
    onSaveStickyNote: (title: string, markdown: string, pageId: string) => void;
    onSaveReviewCards: (
      cards: Array<{
        sourcePageId: string | null;
        cardType: ReviewCardType;
        frontMarkdown: string;
        backMarkdown: string;
        tags: string[];
        origin: 'gemini_lasso' | 'gemini_study_prep';
      }>,
    ) => void;
    onJumpToPage: (pageId: string) => void;
  }) => React.ReactNode;
  renderGoogleModal?: (props: {
    open: boolean;
    notebookId: string;
    notebookTitle: string;
    subjectPath: string;
    pages: readonly PageDescriptor[];
    onClose: () => void;
    onImportPages: (pages: PageDescriptor[], sourceLabel: string) => void;
    onBackupComplete?: (driveFileId: string) => void;
  }) => React.ReactNode;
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

const APP_SHELL_CSS = `
.cia-app-main {
  width: 100%;
  min-width: 0;
  min-height: 100vh;
}
@media (min-width: 1024px) {
  .cia-app-main--drawer-open {
    padding-right: 360px;
  }
}
`;

type CoverModalState =
  | { open: false }
  | { open: true; mode: 'create'; folderId: string | null; spec: CoverSpec }
  | { open: true; mode: 'edit'; notebookId: string; spec: CoverSpec };

export function CiaNotesApp({
  userId = DEMO_USER_ID,
  renderGeminiDrawer,
  renderGoogleModal,
}: CiaNotesAppProps): React.JSX.Element {
  const [folders] = useState(() => createInitialFolders());
  const [notebooks, setNotebooks] = useState<NotebookSummary[]>(() => createInitialNotebooks());
  const [pagesByNotebook, setPagesByNotebook] = useState<Record<string, PageDescriptor[]>>(() =>
    createInitialPagesByNotebook(),
  );
  const [customArtByNotebookId, setCustomArtByNotebookId] = useState<
    Record<string, CoverArtDrawable | undefined>
  >({});

  const [activeNotebookId, setActiveNotebookId] = useState<string | null>(null);
  const [notebookTab, setNotebookTab] = useState<NotebookTab>('overview');
  const [coverModal, setCoverModal] = useState<CoverModalState>({ open: false });

  // Study Workspace state per notebook
  const [elementsByNotebook, setElementsByNotebook] = useState<
    Record<string, WorkspaceElementsByPage>
  >({});
  const [slideNightModeByNotebook, setSlideNightModeByNotebook] = useState<
    Record<string, SlideNightMode>
  >({});
  const [jumpHighlight, setJumpHighlight] = useState<JumpHighlightTarget | null>(null);

  // Stickers state (built-in calm academic samples + persisted user stickers)
  const [stickers, setStickers] = useState<UserSticker[]>(() => [
    ...createSampleStickers(userId),
    ...loadUserStickers(userId),
  ]);
  const [stickerPreviewUrls, setStickerPreviewUrls] = useState<Record<string, string>>({});

  // Offline Review Deck state backed by CiaNotesDexieDb
  const [cardsByNotebook, setCardsByNotebook] = useState<Record<string, ReviewCard[]>>({});
  const [dueCountsByNotebook, setDueCountsByNotebook] = useState<Record<string, number>>({});

  // Optional Lane 2 slots (Gemini side drawer + Google Drive/Docs modal)
  const [geminiState, setGeminiState] = useState<{
    open: boolean;
    initialAction?: 'transcribe' | 'explain' | 'study-prep' | 'ask-notebook';
    lassoContext?: GeminiLassoContextLike | null;
  }>({ open: false });
  const [googleOpen, setGoogleOpen] = useState(false);

  const folderNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of folders) map.set(f.id, f.name);
    return map;
  }, [folders]);

  const activeNotebook = useMemo(
    () => (activeNotebookId ? notebooks.find((n) => n.id === activeNotebookId) ?? null : null),
    [notebooks, activeNotebookId],
  );

  const activePages = useMemo(
    () => (activeNotebook ? sortPagesByIndex(pagesByNotebook[activeNotebook.id] ?? []) : []),
    [activeNotebook, pagesByNotebook],
  );

  // Seed & load due review counts for all notebooks from CiaNotesDexieDb
  useEffect(() => {
    let cancelled = false;
    const syncAll = async () => {
      try {
        for (const nb of notebooks) {
          const nbPages = sortPagesByIndex(pagesByNotebook[nb.id] ?? []);
          await seedDemoReviewCards(userId, nb.id, nbPages);
        }
        const counts = await getDueCountsByNotebook(
          userId,
          notebooks.map((n) => n.id),
        );
        if (!cancelled) {
          setDueCountsByNotebook(counts);
        }
      } catch {
        // Ignore IndexedDB unavailability in restricted environments.
      }
    };
    void syncAll();
    return () => {
      cancelled = true;
    };
  }, [userId, notebooks.length]);

  // Load active notebook cards & initialize demo canvas elements when opened
  useEffect(() => {
    if (!activeNotebook) return;
    const nbId = activeNotebook.id;
    const nbPages = sortPagesByIndex(pagesByNotebook[nbId] ?? []);

    setElementsByNotebook((prev) =>
      prev[nbId] ? prev : { ...prev, [nbId]: createInitialWorkspaceElements(nbId, nbPages) },
    );

    let cancelled = false;
    const loadCards = async () => {
      try {
        await seedDemoReviewCards(userId, nbId, nbPages);
        const list = await listNotebookCards(userId, nbId);
        const counts = await getDueCountsByNotebook(userId, [nbId]);
        if (!cancelled) {
          setCardsByNotebook((prev) => ({ ...prev, [nbId]: list }));
          setDueCountsByNotebook((prev) => ({ ...prev, ...counts }));
        }
      } catch {
        // Ignore IndexedDB errors cleanly.
      }
    };
    void loadCards();
    return () => {
      cancelled = true;
    };
  }, [activeNotebook?.id, userId]);

  const refreshNotebookCards = useCallback(
    async (nbId: string) => {
      const list = await listNotebookCards(userId, nbId);
      const counts = await getDueCountsByNotebook(userId, [nbId]);
      setCardsByNotebook((prev) => ({ ...prev, [nbId]: list }));
      setDueCountsByNotebook((prev) => ({ ...prev, ...counts }));
    },
    [userId],
  );

  const handleOpenNotebook = (notebookId: string) => {
    setActiveNotebookId(notebookId);
    setNotebookTab('overview');
    setJumpHighlight(null);
  };

  const handleAddSticker = (sticker: UserSticker, previewUrl?: string) => {
    setStickers((prev) => {
      const next = [...prev, sticker];
      saveUserStickers(
        userId,
        next.filter((s) => s.kind === 'stroke_group' || s.kind === 'raster' || s.kind === 'gif').slice(-50),
      );
      return next;
    });
    if (previewUrl && (sticker.kind === 'raster' || sticker.kind === 'gif')) {
      setStickerPreviewUrls((prev) => ({ ...prev, [sticker.assetSha256]: previewUrl }));
    }
  };

  const handleDeleteSticker = (stickerId: string) => {
    setStickers((prev) => {
      const next = prev.filter((s) => s.id !== stickerId);
      saveUserStickers(userId, next);
      return next;
    });
  };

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
        userId,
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
      setNotebookTab('overview');
    } else {
      const targetId = coverModal.notebookId;
      setNotebooks((prev) =>
        prev.map((nb) =>
          nb.id === targetId
            ? { ...nb, coverSpec: spec, updatedAt: nowIso }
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

  const handleJumpToSource = (pageId: string, rectPt: RectPt | null) => {
    if (!activeNotebook) return;
    setNotebooks((prev) =>
      prev.map((nb) =>
        nb.id === activeNotebook.id ? { ...nb, lastOpenedPageId: pageId } : nb,
      ),
    );
    setJumpHighlight({
      pageId,
      rectPt: rectPt ?? { x: 48, y: 96, w: 320, h: 90 },
    });
    setNotebookTab('study-canvas');
  };

  const enrichedNotebooks = useMemo(
    () =>
      notebooks.map((nb) => ({
        ...nb,
        dueReviewCount: dueCountsByNotebook[nb.id] ?? nb.dueReviewCount,
      })),
    [notebooks, dueCountsByNotebook],
  );

  const activePageNumber = useMemo(() => {
    if (!activeNotebook || activePages.length === 0) return 1;
    const idx = activePages.findIndex((p) => p.pageId === activeNotebook.lastOpenedPageId);
    return idx === -1 ? 1 : idx + 1;
  }, [activeNotebook, activePages]);

  const activeFolderName =
    activeNotebook?.folderId ? folderNameById.get(activeNotebook.folderId) : undefined;

  const activeDueCount = activeNotebook
    ? (dueCountsByNotebook[activeNotebook.id] ?? activeNotebook.dueReviewCount)
    : 0;

  return (
    <ThemeProvider>
      <style>{APP_SHELL_CSS}</style>
      <div
        className={
          activeNotebook && geminiState.open
            ? 'cia-app-main cia-app-main--drawer-open'
            : 'cia-app-main'
        }
      >
      {activeNotebook ? (
        notebookTab === 'study-canvas' ? (
          <StudyWorkspaceView
            userId={userId}
            notebook={activeNotebook}
            pages={activePages}
            activePageId={activeNotebook.lastOpenedPageId}
            elementsByPage={elementsByNotebook[activeNotebook.id] ?? {}}
            stickers={stickers}
            stickerPreviewUrls={stickerPreviewUrls}
            slideNightMode={slideNightModeByNotebook[activeNotebook.id] ?? 'smart-night'}
            jumpHighlight={jumpHighlight}
            onJumpHighlightClear={() => setJumpHighlight(null)}
            onActivePageChange={(pageId) =>
              setNotebooks((prev) =>
                prev.map((nb) =>
                  nb.id === activeNotebook.id ? { ...nb, lastOpenedPageId: pageId } : nb,
                ),
              )
            }
            onSlideNightModeChange={(mode) =>
              setSlideNightModeByNotebook((prev) => ({ ...prev, [activeNotebook.id]: mode }))
            }
            onElementsByPageChange={(next) =>
              setElementsByNotebook((prev) => ({ ...prev, [activeNotebook.id]: next }))
            }
            onAddSticker={handleAddSticker}
            onDeleteSticker={handleDeleteSticker}
            onBackToOverview={() => setNotebookTab('overview')}
            onOpenGeminiDrawer={(initialAction, lassoContext) =>
              setGeminiState({
                open: true,
                initialAction,
                lassoContext: lassoContext ?? null,
              })
            }
            onOpenGoogleModal={() => setGoogleOpen(true)}
            onCreateReviewCardFromSelection={({ pageId, rectPt, frontMarkdown, backMarkdown }) => {
              const card = createManualReviewCard({
                userId,
                notebookId: activeNotebook.id,
                sourcePageId: pageId,
                sourceRectPt: rectPt,
                cardType: 'qa',
                frontMarkdown,
                backMarkdown,
                tags: ['selection'],
              });
              void saveReviewCards(userId, [card]).then(() =>
                refreshNotebookCards(activeNotebook.id),
              );
            }}
          />
        ) : (
          <PageOverviewGrid
            notebook={activeNotebook}
            folderName={activeFolderName}
            pages={activePages}
            activeTab={notebookTab}
            onTabChange={setNotebookTab}
            dueReviewCount={activeDueCount}
            onBackToDashboard={() => {
              setActiveNotebookId(null);
              setNotebookTab('overview');
            }}
            onRenameNotebook={(title) => handleRenameNotebook(activeNotebook.id, title)}
            onEditCover={() => handleOpenCoverEdit(activeNotebook.id)}
            onOpenPageInCanvas={(pageId) => {
              setNotebooks((prev) =>
                prev.map((nb) =>
                  nb.id === activeNotebook.id ? { ...nb, lastOpenedPageId: pageId } : nb,
                ),
              );
              setNotebookTab('study-canvas');
            }}
            onUpdatePages={(nextPages, nextLast) =>
              handleUpdatePages(activeNotebook.id, nextPages, nextLast)
            }
            headerActions={
              <>
                <Button variant="secondary" onClick={() => setGoogleOpen(true)}>
                  Drive / Docs
                </Button>
                <Button
                  variant="secondary"
                  onClick={() =>
                    setGeminiState({
                      open: true,
                      initialAction: 'study-prep',
                      lassoContext: null,
                    })
                  }
                >
                  AI Study
                </Button>
              </>
            }
            renderReviewDeck={() => (
              <ReviewDeckView
                userId={userId}
                notebookId={activeNotebook.id}
                notebookTitle={activeNotebook.title}
                pages={activePages}
                cards={cardsByNotebook[activeNotebook.id] ?? []}
                onCreateCard={async (card) => {
                  await saveReviewCards(userId, [card]);
                  await refreshNotebookCards(activeNotebook.id);
                }}
                onRateCard={async (cardId, rating: ReviewRating) => {
                  await rateReviewCard(userId, cardId, rating);
                  await refreshNotebookCards(activeNotebook.id);
                }}
                onDeleteCard={async (cardId) => {
                  await deleteReviewCard(userId, cardId);
                  await refreshNotebookCards(activeNotebook.id);
                }}
                onJumpToSource={handleJumpToSource}
              />
            )}
          />
        )
      ) : (
        <DashboardView
          folders={folders}
          notebooks={enrichedNotebooks}
          customArtByNotebookId={customArtByNotebookId}
          onOpenNotebook={handleOpenNotebook}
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
      </div>

      {coverModal.open && (
        <CoverStudioModal
          open
          mode={coverModal.mode}
          initialSpec={coverModal.spec}
          initialArtImage={
            coverModal.mode === 'edit'
              ? (customArtByNotebookId[coverModal.notebookId] ?? null)
              : null
          }
          pageCount={
            coverModal.mode === 'edit'
              ? (pagesByNotebook[coverModal.notebookId]?.length ?? 0)
              : 1
          }
          onCancel={() => setCoverModal({ open: false })}
          onSave={handleSaveCover}
        />
      )}

      {activeNotebook && (() => {
        const geminiProps = {
          open: geminiState.open,
          notebookId: activeNotebook.id,
          notebookTitle: activeNotebook.title,
          activePageId: activeNotebook.lastOpenedPageId,
          activePageNumber,
          pages: activePages,
          initialAction: geminiState.initialAction,
          lassoContext: geminiState.lassoContext,
          onClose: () => setGeminiState({ open: false }),
          onInsertMarkdownBox: (markdown: string, pageId: string) => {
            setElementsByNotebook((prev) => {
              const nbEls = prev[activeNotebook.id] ?? {};
              const pageEls = nbEls[pageId] ?? [];
              const box = createMarkdownBoxElement({
                pageId,
                index: nextElementIndex(pageEls),
                xPt: 60,
                yPt: 160 + ((pageEls.length * 16) % 140),
                markdown,
              });
              return {
                ...prev,
                [activeNotebook.id]: {
                  ...nbEls,
                  [pageId]: [...pageEls, box],
                },
              };
            });
            setNotebookTab('study-canvas');
          },
          onSaveStickyNote: (title: string, markdown: string, pageId: string) => {
            setElementsByNotebook((prev) => {
              const nbEls = prev[activeNotebook.id] ?? {};
              const pageEls = nbEls[pageId] ?? [];
              const sticky = createStickyNoteElement({
                pageId,
                index: nextElementIndex(pageEls),
                xPt: 360,
                yPt: 110 + ((pageEls.length * 16) % 140),
                title,
                markdown,
              });
              return {
                ...prev,
                [activeNotebook.id]: {
                  ...nbEls,
                  [pageId]: [...pageEls, sticky],
                },
              };
            });
            setNotebookTab('study-canvas');
          },
          onSaveReviewCards: (
            incoming: Array<{
              sourcePageId: string | null;
              cardType: ReviewCardType;
              frontMarkdown: string;
              backMarkdown: string;
              tags: string[];
              origin: 'gemini_lasso' | 'gemini_study_prep';
            }>,
          ) => {
            const created = incoming.map((c) =>
              createManualReviewCard({
                userId,
                notebookId: activeNotebook.id,
                sourcePageId: c.sourcePageId,
                cardType: c.cardType,
                frontMarkdown: c.frontMarkdown,
                backMarkdown: c.backMarkdown,
                tags: c.tags,
                origin: c.origin,
              }),
            );
            void saveReviewCards(userId, created).then(() =>
              refreshNotebookCards(activeNotebook.id),
            );
          },
          onJumpToPage: (pageId: string) => handleJumpToSource(pageId, null),
        };
        return renderGeminiDrawer ? (
          renderGeminiDrawer(geminiProps)
        ) : (
          <GeminiStudyDrawer {...geminiProps} />
        );
      })()}

      {activeNotebook && (() => {
        const googleProps = {
          open: googleOpen,
          notebookId: activeNotebook.id,
          notebookTitle: activeNotebook.title,
          subjectPath: activeFolderName ?? '',
          pages: activePages,
          onClose: () => setGoogleOpen(false),
          onImportPages: (importedPages: PageDescriptor[]) => {
            const existing = sortPagesByIndex(pagesByNotebook[activeNotebook.id] ?? []);
            let prevIndex = existing[existing.length - 1]?.index ?? null;
            const appended = importedPages.map((p) => {
              const idx = generateKeyBetween(prevIndex, null);
              prevIndex = idx;
              return { ...p, index: idx };
            });
            handleUpdatePages(
              activeNotebook.id,
              sortPagesByIndex([...existing, ...appended]),
              appended[0]?.pageId ?? undefined,
            );
            setGoogleOpen(false);
          },
          onBackupComplete: (driveFileId: string) => {
            setNotebooks((prev) =>
              prev.map((nb) =>
                nb.id === activeNotebook.id
                  ? { ...nb, driveBackupFileId: driveFileId, updatedAt: new Date().toISOString() }
                  : nb,
              ),
            );
          },
        };
        return renderGoogleModal ? (
          renderGoogleModal(googleProps)
        ) : (
          <GoogleIntegrationsModal {...googleProps} />
        );
      })()}
    </ThemeProvider>
  );
}
