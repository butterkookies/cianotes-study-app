import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, ThemeProvider, type SyncStatus } from '@cianotes/design-system';
import {
  PAPER_DIMENSIONS_PT,
  type AllowedUploadMime,
  type CoverSpec,
  type Folder,
  type NotebookSummary,
  type PageDescriptor,
  type RectPt,
  type ReviewCard,
  type ReviewCardType,
  type ReviewRating,
  type SlideNightMode,
  type UserSticker,
} from '@cianotes/shared-types';
import { MultiplexedSyncClient } from '@cianotes/sync-client';
import { generateKeyBetween } from 'fractional-indexing';
import { User } from 'lucide-react';
import { AuthModal } from '../features/auth/AuthModal.js';
import {
  fetchApiHealth,
  getSession,
  signOut,
  type ApiHealthResult,
  type AuthSessionPayload,
} from '../features/auth/authClient.js';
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
import {
  createDemoGeminiTransport,
  createHttpGeminiTransport,
} from '../features/gemini-drawer/transport.js';
import {
  GoogleIntegrationsModal,
  type DocExportSection,
} from '../features/integrations/GoogleIntegrationsModal.js';
import {
  PageOverviewGrid,
  type NotebookTab,
} from '../features/page-overview/PageOverviewGrid.js';
import { exportNotebookToPdfBytes } from '../features/pdf/pdfExporter.js';
import { importLocalPdfFile } from '../features/pdf/pdfImporter.js';
import {
  closeUserPersistence,
  deleteNotebookFromServer,
  deleteNotebookLocal,
  fetchServerLibrary,
  loadLocalBlob,
  loadPersistedWorkspace,
  mergeServerLibrary,
  pushFolderToServer,
  pushNotebookPagesToServer,
  pushNotebookToServer,
  saveFolderLocal,
  saveNotebookLocal,
  saveNotebookPagesLocal,
  savePageElementsLocal,
  saveWorkspaceSnapshotLocal,
  storeLocalBlob,
  syncReviewCardsWithServer,
  wipeAndCloseUserData,
} from '../features/persistence/workspacePersistence.js';
import { ReviewDeckView } from '../features/review-deck/ReviewDeckView.js';
import {
  createManualReviewCard,
  deleteReviewCard,
  getDueCountsByNotebook,
  getReviewDeckDb,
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
import { applyPendingPwaUpdate } from '../pwa.js';

export interface GeminiLassoContextLike {
  pageId: string;
  pageNumber: number;
  lassoPngBase64: string;
  rectPt: { x: number; y: number; w: number; h: number };
  slideText?: string;
}

export interface CiaNotesAppProps {
  userId?: string;
  pendingPwaRegistration?: ServiceWorkerRegistration | null;
  onDismissPwaUpdate?: () => void;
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
  | { open: true; mode: 'edit'; notebookId: string; folderId: string | null; spec: CoverSpec };

const FOLDER_COLOR_TOKENS = ['#524E47', '#4A6B53', '#273445', '#9A5236', '#767168'] as const;

export function CiaNotesApp({
  userId = DEMO_USER_ID,
  pendingPwaRegistration = null,
  onDismissPwaUpdate,
  renderGeminiDrawer,
  renderGoogleModal,
}: CiaNotesAppProps): React.JSX.Element {
  const [activeUserId, setActiveUserId] = useState<string>(userId);
  const [apiHealth, setApiHealth] = useState<ApiHealthResult>({ available: false });
  const [authSession, setAuthSession] = useState<AuthSessionPayload | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('offline');

  const [folders, setFolders] = useState<Folder[]>(() =>
    userId === DEMO_USER_ID ? createInitialFolders() : [],
  );
  const [notebooks, setNotebooks] = useState<NotebookSummary[]>(() =>
    userId === DEMO_USER_ID ? createInitialNotebooks() : [],
  );
  const [pagesByNotebook, setPagesByNotebook] = useState<Record<string, PageDescriptor[]>>(() =>
    userId === DEMO_USER_ID ? createInitialPagesByNotebook() : {},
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
  const handleJumpHighlightClear = useCallback(() => {
    setJumpHighlight(null);
  }, []);

  // Stickers & binary asset preview URLs (OPFS-backed)
  const [stickers, setStickers] = useState<UserSticker[]>(() => [
    ...createSampleStickers(userId),
    ...loadUserStickers(userId),
  ]);
  const [stickerPreviewUrls, setStickerPreviewUrls] = useState<Record<string, string>>({});
  const [assetPreviewUrls, setAssetPreviewUrls] = useState<Record<string, string>>({});
  const createdObjectUrlsRef = useRef<Set<string>>(new Set());
  const stickersRef = useRef<UserSticker[]>(stickers);
  stickersRef.current = stickers;

  // Offline Review Deck state backed by CiaNotesDexieDb
  const [cardsByNotebook, setCardsByNotebook] = useState<Record<string, ReviewCard[]>>({});
  const [dueCountsByNotebook, setDueCountsByNotebook] = useState<Record<string, number>>({});

  // Optional Gemini side drawer + Google Drive/Docs modal
  const [geminiState, setGeminiState] = useState<{
    open: boolean;
    initialAction?: 'transcribe' | 'explain' | 'study-prep' | 'ask-notebook';
    lassoContext?: GeminiLassoContextLike | null;
  }>({ open: false });
  const [googleOpen, setGoogleOpen] = useState(false);

  // Refs keeping latest state readable outside React state updaters (StrictMode-safe).
  const notebooksRef = useRef(notebooks);
  const pagesByNotebookRef = useRef(pagesByNotebook);
  const elementsByNotebookRef = useRef(elementsByNotebook);
  const mutationVersionRef = useRef(0);
  const syncClientRef = useRef<MultiplexedSyncClient | null>(null);

  notebooksRef.current = notebooks;
  pagesByNotebookRef.current = pagesByNotebook;
  elementsByNotebookRef.current = elementsByNotebook;

  const isApiSynced = Boolean(authSession && apiHealth.available);

  // Sync external `userId` prop changes while signed out.
  useEffect(() => {
    if (!authSession && userId !== activeUserId) {
      setActiveUserId(userId);
    }
  }, [userId, authSession, activeUserId]);

  // Cleanup created object URLs on unmount.
  useEffect(() => {
    const urls = createdObjectUrlsRef.current;
    return () => {
      if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        for (const u of urls) {
          URL.revokeObjectURL(u);
        }
      }
      urls.clear();
    };
  }, []);

  const registerBlobPreviewUrl = useCallback(
    (sha256: string, bytes: Uint8Array, mimeType: string): string | undefined => {
      if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
        return undefined;
      }
      const blob = new Blob([new Uint8Array(bytes)], { type: mimeType });
      const url = URL.createObjectURL(blob);
      createdObjectUrlsRef.current.add(url);
      setAssetPreviewUrls((prev) => {
        if (prev[sha256]) {
          URL.revokeObjectURL(url);
          createdObjectUrlsRef.current.delete(url);
          return prev;
        }
        return { ...prev, [sha256]: url };
      });
      return url;
    },
    [],
  );

  // Probe API health & existing session silently on mount; fallback cleanly to offline demo desk.
  useEffect(() => {
    let cancelled = false;
    const probe = async () => {
      const [health, session] = await Promise.all([fetchApiHealth(), getSession()]);
      if (cancelled) return;
      setApiHealth(health);
      if (session) {
        setAuthSession(session);
        setActiveUserId(session.user.id);
        setSyncStatus(health.available ? 'saved' : 'offline');
      } else {
        setSyncStatus('offline');
      }
    };
    void probe();
    return () => {
      cancelled = true;
    };
  }, []);

  // Hydrate workspace from Dexie (and merge `/api/library` when signed in).
  useEffect(() => {
    let cancelled = false;
    const startMutationVersion = mutationVersionRef.current;
    const targetUserId = activeUserId;

    const hydrate = async () => {
      try {
        const persisted = await loadPersistedWorkspace(targetUserId);
        if (cancelled) return;

        let nextFolders = persisted.folders;
        let nextNotebooks = persisted.notebooks;
        let nextPages = persisted.pagesByNotebook;
        let nextElements = persisted.elementsByNotebook;
        let shouldApply = persisted.hasPersistedData || targetUserId !== DEMO_USER_ID;

        if (authSession && authSession.user.id === targetUserId && apiHealth.available) {
          const serverLibrary = await fetchServerLibrary();
          if (cancelled) return;
          if (serverLibrary) {
            const merged = mergeServerLibrary(
              { folders: nextFolders, notebooks: nextNotebooks, pagesByNotebook: nextPages },
              serverLibrary,
            );
            nextFolders = merged.folders;
            nextNotebooks = merged.notebooks;
            nextPages = merged.pagesByNotebook;
            await saveWorkspaceSnapshotLocal(targetUserId, merged);
            shouldApply = true;
            if (!apiHealth.capabilities?.wsUrl) {
              setSyncStatus('saved');
            }
          }
        }

        if (cancelled) return;
        if (shouldApply && mutationVersionRef.current === startMutationVersion) {
          setFolders(nextFolders);
          setNotebooks(nextNotebooks);
          setPagesByNotebook(nextPages);
          if (Object.keys(nextElements).length > 0) {
            setElementsByNotebook(nextElements);
          }
        }
      } catch {
        // Keep synchronous stationery desk usable if IndexedDB is restricted.
      }
    };

    setStickers([
      ...createSampleStickers(targetUserId),
      ...loadUserStickers(targetUserId),
    ]);
    void hydrate();

    return () => {
      cancelled = true;
    };
  }, [activeUserId, authSession, apiHealth.available, apiHealth.capabilities?.wsUrl]);

  // Attach MultiplexedSyncClient when authenticated and WebSocket URL is advertised.
  useEffect(() => {
    const wsUrl = apiHealth.capabilities?.wsUrl;
    if (!authSession || !apiHealth.available || !wsUrl) {
      if (syncClientRef.current) {
        syncClientRef.current.destroy();
        syncClientRef.current = null;
      }
      setSyncStatus(authSession && apiHealth.available ? 'saved' : 'offline');
      return;
    }

    let client: MultiplexedSyncClient | null = null;
    try {
      client = new MultiplexedSyncClient({
        userId: authSession.user.id,
        url: wsUrl,
      });
      syncClientRef.current = client;
      const unsubscribe = client.onStatusChange((status) => {
        setSyncStatus(status);
      });
      setSyncStatus(client.getStatus());
      return () => {
        unsubscribe();
        client?.destroy();
        if (syncClientRef.current === client) {
          syncClientRef.current = null;
        }
      };
    } catch {
      setSyncStatus('saved');
      return undefined;
    }
  }, [authSession, apiHealth.available, apiHealth.capabilities?.wsUrl]);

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

  const loadSourcePdfBytes = useCallback(
    (sha256: string) =>
      loadLocalBlob(activeUserId, sha256, {
        downloadFromApi: isApiSynced,
      }),
    [activeUserId, isApiSynced],
  );

  const handleStoreImageBlob = useCallback(
    async (sha256: string, bytes: Uint8Array, mimeType: string): Promise<string | undefined> => {
      try {
        await storeLocalBlob(activeUserId, sha256, bytes, mimeType as AllowedUploadMime, {
          uploadToApi: isApiSynced,
        });
      } catch {
        // Still allow preview URL even if OPFS/API write fails.
      }
      return registerBlobPreviewUrl(sha256, bytes, mimeType);
    },
    [activeUserId, isApiSynced, registerBlobPreviewUrl],
  );

  // Hydrate preview URLs for image elements in the active notebook from OPFS/API.
  useEffect(() => {
    if (!activeNotebookId) return;
    const nbElements = elementsByNotebook[activeNotebookId];
    if (!nbElements) return;

    const missing: Array<{ sha: string; mime: string }> = [];
    const seen = new Set<string>();
    for (const list of Object.values(nbElements)) {
      for (const el of list) {
        if (
          el.type === 'image' &&
          !el.isDeleted &&
          !assetPreviewUrls[el.assetSha256] &&
          !stickerPreviewUrls[el.assetSha256] &&
          !seen.has(el.assetSha256)
        ) {
          seen.add(el.assetSha256);
          missing.push({ sha: el.assetSha256, mime: el.mimeType });
        }
      }
    }
    if (missing.length === 0) return;

    let cancelled = false;
    void (async () => {
      for (const item of missing) {
        try {
          const bytes = await loadLocalBlob(activeUserId, item.sha, {
            downloadFromApi: isApiSynced,
          });
          if (!cancelled && bytes) {
            registerBlobPreviewUrl(item.sha, bytes, item.mime);
          }
        } catch {
          // Missing local blob renders calm placeholder cleanly.
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    activeNotebookId,
    elementsByNotebook,
    activeUserId,
    isApiSynced,
    assetPreviewUrls,
    stickerPreviewUrls,
    registerBlobPreviewUrl,
  ]);

  // Seed & load due review counts for all notebooks from CiaNotesDexieDb
  useEffect(() => {
    let cancelled = false;
    const syncAll = async () => {
      try {
        for (const nb of notebooks) {
          const nbPages = sortPagesByIndex(pagesByNotebook[nb.id] ?? []);
          if (activeUserId === DEMO_USER_ID) {
            await seedDemoReviewCards(activeUserId, nb.id, nbPages);
          }
        }
        const counts = await getDueCountsByNotebook(
          activeUserId,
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
  }, [activeUserId, notebooks.length]);

  // Load active notebook cards & initialize demo canvas elements when absent
  useEffect(() => {
    if (!activeNotebook) return;
    const nbId = activeNotebook.id;
    const nbPages = sortPagesByIndex(pagesByNotebookRef.current[nbId] ?? []);

    setElementsByNotebook((prev) =>
      prev[nbId] ? prev : { ...prev, [nbId]: createInitialWorkspaceElements(nbId, nbPages) },
    );

    let cancelled = false;
    const loadCards = async () => {
      try {
        if (activeUserId === DEMO_USER_ID) {
          await seedDemoReviewCards(activeUserId, nbId, nbPages);
        }
        const list = await listNotebookCards(activeUserId, nbId);
        const counts = await getDueCountsByNotebook(activeUserId, [nbId]);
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
  }, [activeNotebook?.id, activeUserId]);

  const refreshNotebookCards = useCallback(
    async (nbId: string) => {
      const list = await listNotebookCards(activeUserId, nbId);
      const counts = await getDueCountsByNotebook(activeUserId, [nbId]);
      setCardsByNotebook((prev) => ({ ...prev, [nbId]: list }));
      setDueCountsByNotebook((prev) => ({ ...prev, ...counts }));
    },
    [activeUserId],
  );

  const syncReviewCardsAfterChange = useCallback(
    async (nbId: string, changedCards: readonly ReviewCard[]) => {
      if (!isApiSynced || changedCards.length === 0) return;
      const result = await syncReviewCardsWithServer(activeUserId, changedCards);
      if (result.synced) {
        await refreshNotebookCards(nbId);
      }
    },
    [activeUserId, isApiSynced, refreshNotebookCards],
  );

  const persistNotebook = useCallback(
    (notebook: NotebookSummary) => {
      void saveNotebookLocal(activeUserId, notebook).catch(() => {});
      if (isApiSynced) {
        void pushNotebookToServer(notebook);
      }
    },
    [activeUserId, isApiSynced],
  );

  const persistNotebookPages = useCallback(
    (notebookId: string, pages: readonly PageDescriptor[]) => {
      void saveNotebookPagesLocal(activeUserId, notebookId, pages).catch(() => {});
      if (isApiSynced) {
        void pushNotebookPagesToServer(notebookId, pages);
      }
    },
    [activeUserId, isApiSynced],
  );

  const handleOpenNotebook = (notebookId: string) => {
    setActiveNotebookId(notebookId);
    setNotebookTab('overview');
    setJumpHighlight(null);
  };

  const handleCreateFolder = (name: string) => {
    mutationVersionRef.current += 1;
    let maxSort: string | null = null;
    for (const f of folders) {
      if (maxSort === null || f.sortIndex > maxSort) maxSort = f.sortIndex;
    }
    const created: Folder = {
      id: createUuid(),
      userId: activeUserId,
      parentId: null,
      name,
      colorToken: FOLDER_COLOR_TOKENS[folders.length % FOLDER_COLOR_TOKENS.length] ?? '#524E47',
      sortIndex: generateKeyBetween(maxSort, null),
      deletedAt: null,
      updatedAt: new Date().toISOString(),
    };
    setFolders((prev) => [...prev, created]);
    void saveFolderLocal(activeUserId, created).catch(() => {});
    if (isApiSynced) {
      void pushFolderToServer(created);
    }
  };

  const handleAddSticker = (sticker: UserSticker, previewUrl?: string) => {
    setStickers((prev) => {
      const next = [...prev, sticker];
      saveUserStickers(
        activeUserId,
        next
          .filter((s) => s.kind === 'stroke_group' || s.kind === 'raster' || s.kind === 'gif')
          .slice(-50),
      );
      return next;
    });
    if (previewUrl && (sticker.kind === 'raster' || sticker.kind === 'gif')) {
      createdObjectUrlsRef.current.add(previewUrl);
      setStickerPreviewUrls((prev) => ({ ...prev, [sticker.assetSha256]: previewUrl }));
    }
  };

  const handleDeleteSticker = (stickerId: string) => {
    const removed = stickersRef.current.find((s) => s.id === stickerId);
    setStickers((prev) => {
      const next = prev.filter((s) => s.id !== stickerId);
      saveUserStickers(activeUserId, next);
      return next;
    });
    if (
      removed &&
      (removed.kind === 'raster' || removed.kind === 'gif') &&
      !stickersRef.current.some(
        (s) =>
          s.id !== stickerId &&
          (s.kind === 'raster' || s.kind === 'gif') &&
          s.assetSha256 === removed.assetSha256,
      )
    ) {
      setStickerPreviewUrls((prev) => {
        const url = prev[removed.assetSha256];
        if (!url) return prev;
        if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(url);
        }
        createdObjectUrlsRef.current.delete(url);
        const next = { ...prev };
        delete next[removed.assetSha256];
        return next;
      });
    }
  };

  const handleOpenCoverEdit = (notebookId: string) => {
    const target = notebooks.find((n) => n.id === notebookId);
    if (!target) return;
    setCoverModal({
      open: true,
      mode: 'edit',
      notebookId,
      folderId: target.folderId,
      spec: target.coverSpec,
    });
  };

  const handleSaveCover = (spec: CoverSpec, artImage: CoverArtDrawable | null) => {
    if (!coverModal.open) return;
    mutationVersionRef.current += 1;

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
        userId: activeUserId,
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
      persistNotebook(created);
      persistNotebookPages(nbId, [initialPage]);
      if (artImage) {
        setCustomArtByNotebookId((prev) => ({ ...prev, [nbId]: artImage }));
      }
      setActiveNotebookId(nbId);
      setNotebookTab('overview');
    } else {
      const targetId = coverModal.notebookId;
      const existing = notebooksRef.current.find((nb) => nb.id === targetId);
      if (existing) {
        const updated: NotebookSummary = {
          ...existing,
          folderId: coverModal.folderId,
          coverSpec: spec,
          updatedAt: nowIso,
        };
        setNotebooks((prev) => prev.map((nb) => (nb.id === targetId ? updated : nb)));
        persistNotebook(updated);
      }
      setCustomArtByNotebookId((prev) => ({
        ...prev,
        [targetId]: artImage ?? undefined,
      }));
    }

    setCoverModal({ open: false });
  };

  const handleToggleBookmark = (notebookId: string) => {
    mutationVersionRef.current += 1;
    const existing = notebooksRef.current.find((nb) => nb.id === notebookId);
    if (!existing) return;
    const updated: NotebookSummary = {
      ...existing,
      isBookmarked: !existing.isBookmarked,
      updatedAt: new Date().toISOString(),
    };
    setNotebooks((prev) => prev.map((nb) => (nb.id === notebookId ? updated : nb)));
    persistNotebook(updated);
  };

  const handleMoveToTrash = (notebookId: string) => {
    mutationVersionRef.current += 1;
    const existing = notebooksRef.current.find((nb) => nb.id === notebookId);
    if (!existing) return;
    const nowIso = new Date().toISOString();
    const updated: NotebookSummary = { ...existing, deletedAt: nowIso, updatedAt: nowIso };
    setNotebooks((prev) => prev.map((nb) => (nb.id === notebookId ? updated : nb)));
    persistNotebook(updated);
    if (activeNotebookId === notebookId) setActiveNotebookId(null);
  };

  const handleRestoreNotebook = (notebookId: string) => {
    mutationVersionRef.current += 1;
    const existing = notebooksRef.current.find((nb) => nb.id === notebookId);
    if (!existing) return;
    const updated: NotebookSummary = {
      ...existing,
      deletedAt: null,
      updatedAt: new Date().toISOString(),
    };
    setNotebooks((prev) => prev.map((nb) => (nb.id === notebookId ? updated : nb)));
    persistNotebook(updated);
  };

  const handleDeletePermanently = (notebookId: string) => {
    mutationVersionRef.current += 1;
    const pageIds = (pagesByNotebookRef.current[notebookId] ?? []).map((p) => p.pageId);
    setNotebooks((prev) => prev.filter((nb) => nb.id !== notebookId));
    setPagesByNotebook((prev) => {
      const next = { ...prev };
      delete next[notebookId];
      return next;
    });
    setElementsByNotebook((prev) => {
      const next = { ...prev };
      delete next[notebookId];
      return next;
    });
    void deleteNotebookLocal(activeUserId, notebookId, pageIds).catch(() => {});
    if (isApiSynced) {
      void deleteNotebookFromServer(notebookId);
    }
  };

  const handleUpdatePages = (
    notebookId: string,
    nextPages: PageDescriptor[],
    nextLastOpenedPageId?: string | null,
  ) => {
    mutationVersionRef.current += 1;
    setPagesByNotebook((prev) => ({ ...prev, [notebookId]: nextPages }));
    persistNotebookPages(notebookId, nextPages);
    const existing = notebooksRef.current.find((nb) => nb.id === notebookId);
    if (existing) {
      const updated: NotebookSummary = {
        ...existing,
        pageCount: nextPages.length,
        lastOpenedPageId:
          nextLastOpenedPageId !== undefined ? nextLastOpenedPageId : existing.lastOpenedPageId,
        updatedAt: new Date().toISOString(),
      };
      setNotebooks((prev) => prev.map((nb) => (nb.id === notebookId ? updated : nb)));
      persistNotebook(updated);
    }
  };

  const handleRenameNotebook = (notebookId: string, title: string) => {
    mutationVersionRef.current += 1;
    const existing = notebooksRef.current.find((nb) => nb.id === notebookId);
    if (!existing) return;
    const updated: NotebookSummary = {
      ...existing,
      title,
      coverSpec: {
        ...existing.coverSpec,
        label: { ...existing.coverSpec.label, title },
      },
      updatedAt: new Date().toISOString(),
    };
    setNotebooks((prev) => prev.map((nb) => (nb.id === notebookId ? updated : nb)));
    persistNotebook(updated);
  };

  const handleElementsChangeForNotebook = (
    notebookId: string,
    next: WorkspaceElementsByPage,
  ) => {
    mutationVersionRef.current += 1;
    const prevNbEls = elementsByNotebookRef.current[notebookId] ?? {};
    setElementsByNotebook((prev) => ({ ...prev, [notebookId]: next }));
    for (const [pageId, list] of Object.entries(next)) {
      if (prevNbEls[pageId] !== list) {
        void savePageElementsLocal(activeUserId, pageId, list).catch(() => {});
      }
    }
  };

  const handleImportPdfNotebook = async (file: File): Promise<void> => {
    mutationVersionRef.current += 1;
    const imported = await importLocalPdfFile(file, {
      userId: activeUserId,
      uploadToApi: isApiSynced,
    });
    const firstPage = imported.pages[0];
    const nowIso = new Date().toISOString();
    const nbId = createUuid();
    const widthPt = firstPage?.widthPt ?? PAPER_DIMENSIONS_PT.A4.w;
    const heightPt = firstPage?.heightPt ?? PAPER_DIMENSIONS_PT.A4.h;

    const created: NotebookSummary = {
      id: nbId,
      userId: activeUserId,
      folderId: null,
      title: imported.title,
      coverSpec: {
        ...DEFAULT_NEW_COVER,
        colorToken: '#EAE6DC',
        spineColorToken: '#273445',
        label: {
          courseCode: 'PDF',
          title: imported.title,
          term: 'Imported',
          position: 'middle-band',
          style: 'paper-label',
        },
      },
      defaultPageSpec: {
        sizePreset: 'A4',
        widthPt,
        heightPt,
        templateId: 'blank',
        paperStock: 'muji-ivory',
        grainIntensity: 'subtle',
      },
      lastOpenedPageId: firstPage?.pageId ?? null,
      pageCount: imported.pageCount,
      driveBackupFileId: null,
      isBookmarked: false,
      dueReviewCount: 0,
      deletedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    setNotebooks((prev) => [created, ...prev]);
    setPagesByNotebook((prev) => ({ ...prev, [nbId]: imported.pages }));
    setElementsByNotebook((prev) => ({ ...prev, [nbId]: {} }));
    persistNotebook(created);
    persistNotebookPages(nbId, imported.pages);
    setActiveNotebookId(nbId);
    setNotebookTab('study-canvas');
  };

  const handleImportPdfIntoNotebook = async (notebookId: string, file: File): Promise<void> => {
    const existing = sortPagesByIndex(pagesByNotebookRef.current[notebookId] ?? []);
    const lastIndex = existing[existing.length - 1]?.index ?? null;
    const imported = await importLocalPdfFile(file, {
      userId: activeUserId,
      startingSortIndex: lastIndex,
      uploadToApi: isApiSynced,
    });
    handleUpdatePages(
      notebookId,
      sortPagesByIndex([...existing, ...imported.pages]),
      imported.pages[0]?.pageId ?? undefined,
    );
  };

  const handleJumpToSource = (pageId: string, rectPt: RectPt | null) => {
    if (!activeNotebook) return;
    const nbId = activeNotebook.id;
    setNotebooks((prev) =>
      prev.map((nb) => (nb.id === nbId ? { ...nb, lastOpenedPageId: pageId } : nb)),
    );
    setJumpHighlight({
      pageId,
      rectPt: rectPt ?? { x: 48, y: 96, w: 320, h: 90 },
    });
    setNotebookTab('study-canvas');
  };

  const handleSignedIn = async (nextSession: AuthSessionPayload) => {
    if (syncClientRef.current) {
      syncClientRef.current.destroy();
      syncClientRef.current = null;
    }
    if (activeUserId !== nextSession.user.id) {
      closeUserPersistence(activeUserId);
    }
    mutationVersionRef.current = 0;
    const refreshedHealth = await fetchApiHealth();
    setApiHealth(refreshedHealth.available ? refreshedHealth : apiHealth);
    setAuthSession(nextSession);
    setActiveUserId(nextSession.user.id);
    setActiveNotebookId(null);
    setNotebookTab('overview');
    setElementsByNotebook({});
    setCardsByNotebook({});
    setDueCountsByNotebook({});
    setSyncStatus(refreshedHealth.available || apiHealth.available ? 'saved' : 'offline');
  };

  const handleSignOutAndWipe = async () => {
    if (syncClientRef.current) {
      syncClientRef.current.destroy();
      syncClientRef.current = null;
    }
    const signingOutUserId = authSession?.user.id ?? null;
    await signOut();
    if (signingOutUserId && signingOutUserId !== DEMO_USER_ID) {
      try {
        await wipeAndCloseUserData(signingOutUserId);
      } catch {
        // Ignore wipe errors if account ID wasn't UUID-backed locally.
      }
    }
    mutationVersionRef.current = 0;
    setAuthSession(null);
    setActiveUserId(userId);
    setActiveNotebookId(null);
    setNotebookTab('overview');
    setFolders(userId === DEMO_USER_ID ? createInitialFolders() : []);
    setNotebooks(userId === DEMO_USER_ID ? createInitialNotebooks() : []);
    setPagesByNotebook(userId === DEMO_USER_ID ? createInitialPagesByNotebook() : {});
    setElementsByNotebook({});
    setCardsByNotebook({});
    setDueCountsByNotebook({});
    setSyncStatus('offline');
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

  const geminiTransport = useMemo(() => {
    if (authSession && apiHealth.available && apiHealth.capabilities?.gemini) {
      return createHttpGeminiTransport();
    }
    return createDemoGeminiTransport(
      activeNotebook ? { notebookTitle: activeNotebook.title } : undefined,
    );
  }, [authSession, apiHealth.available, apiHealth.capabilities?.gemini, activeNotebook?.title]);

  const buildDocSections = useCallback((): DocExportSection[] => {
    if (!activeNotebook) return [];
    const nbEls = elementsByNotebookRef.current[activeNotebook.id] ?? {};
    return activePages.map((page, idx) => {
      const pageEls = (nbEls[page.pageId] ?? []).filter((el) => !el.isDeleted);
      const chunks: string[] = [];
      for (const el of pageEls) {
        if (el.type === 'markdown') chunks.push(el.markdown);
        else if (el.type === 'sticky') chunks.push(`**${el.title}**: ${el.markdown}`);
      }
      return {
        heading: `Page ${idx + 1}`,
        markdown: chunks.join('\n\n') || 'No text annotations on this page.',
      };
    });
  }, [activeNotebook, activePages]);

  const buildFlattenedPdfBytes = useCallback(async (): Promise<Uint8Array> => {
    if (!activeNotebook) {
      return new Uint8Array();
    }
    return exportNotebookToPdfBytes({
      title: activeNotebook.title,
      pages: activePages,
      elementsByPage: elementsByNotebookRef.current[activeNotebook.id] ?? {},
      loadSourcePdfBytes,
    });
  }, [activeNotebook, activePages, loadSourcePdfBytes]);

  const accountFooterButton = (
    <Button
      variant="secondary"
      size="sm"
      onClick={() => setAuthModalOpen(true)}
      style={{ width: '100%', justifyContent: 'flex-start' }}
    >
      <User size={12} strokeWidth={1.75} />
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {authSession ? authSession.user.name || authSession.user.email : 'Sign In / Sync Account'}
      </span>
    </Button>
  );

  return (
    <ThemeProvider>
      <style>{APP_SHELL_CSS}</style>
      {pendingPwaRegistration && (
        <div
          role="status"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '6px 16px',
            borderBottom: '1px solid var(--cia-border-hairline)',
            backgroundColor: 'var(--cia-bg-surface-elevated)',
            fontSize: 12,
            color: 'var(--cia-text-primary)',
          }}
        >
          <span>New version available</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Button
              size="sm"
              variant="primary"
              onClick={() => applyPendingPwaUpdate(pendingPwaRegistration)}
            >
              Reload
            </Button>
            {onDismissPwaUpdate && (
              <Button size="sm" variant="ghost" onClick={onDismissPwaUpdate}>
                Later
              </Button>
            )}
          </div>
        </div>
      )}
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
              userId={activeUserId}
              notebook={activeNotebook}
              pages={activePages}
              activePageId={activeNotebook.lastOpenedPageId}
              elementsByPage={elementsByNotebook[activeNotebook.id] ?? {}}
              stickers={stickers}
              stickerPreviewUrls={stickerPreviewUrls}
              assetPreviewUrls={assetPreviewUrls}
              syncStatus={syncStatus}
              slideNightMode={slideNightModeByNotebook[activeNotebook.id] ?? 'smart-night'}
              jumpHighlight={jumpHighlight}
              onJumpHighlightClear={handleJumpHighlightClear}
              onActivePageChange={(pageId) => {
                const existing = notebooksRef.current.find((nb) => nb.id === activeNotebook.id);
                if (!existing) return;
                const updated: NotebookSummary = { ...existing, lastOpenedPageId: pageId };
                setNotebooks((prev) =>
                  prev.map((nb) => (nb.id === activeNotebook.id ? updated : nb)),
                );
                persistNotebook(updated);
              }}
              onSlideNightModeChange={(mode) =>
                setSlideNightModeByNotebook((prev) => ({ ...prev, [activeNotebook.id]: mode }))
              }
              onElementsByPageChange={(next) =>
                handleElementsChangeForNotebook(activeNotebook.id, next)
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
              onImportPdfFile={(file) => handleImportPdfIntoNotebook(activeNotebook.id, file)}
              onStoreImageBlob={handleStoreImageBlob}
              loadSourcePdfBytes={loadSourcePdfBytes}
              onCreateReviewCardFromSelection={({ pageId, rectPt, frontMarkdown, backMarkdown }) => {
                const card = createManualReviewCard({
                  userId: activeUserId,
                  notebookId: activeNotebook.id,
                  sourcePageId: pageId,
                  sourceRectPt: rectPt,
                  cardType: 'qa',
                  frontMarkdown,
                  backMarkdown,
                  tags: ['selection'],
                });
                void saveReviewCards(activeUserId, [card]).then(async (saved) => {
                  await refreshNotebookCards(activeNotebook.id);
                  await syncReviewCardsAfterChange(activeNotebook.id, saved);
                });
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
              onImportPdf={(file) => handleImportPdfIntoNotebook(activeNotebook.id, file)}
              onOpenPageInCanvas={(pageId) => {
                const existing = notebooksRef.current.find((nb) => nb.id === activeNotebook.id);
                if (existing) {
                  const updated: NotebookSummary = { ...existing, lastOpenedPageId: pageId };
                  setNotebooks((prev) =>
                    prev.map((nb) => (nb.id === activeNotebook.id ? updated : nb)),
                  );
                  persistNotebook(updated);
                }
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
                  userId={activeUserId}
                  notebookId={activeNotebook.id}
                  notebookTitle={activeNotebook.title}
                  pages={activePages}
                  cards={cardsByNotebook[activeNotebook.id] ?? []}
                  onCreateCard={async (card) => {
                    const saved = await saveReviewCards(activeUserId, [card]);
                    await refreshNotebookCards(activeNotebook.id);
                    await syncReviewCardsAfterChange(activeNotebook.id, saved);
                  }}
                  onRateCard={async (cardId, rating: ReviewRating) => {
                    const updated = await rateReviewCard(activeUserId, cardId, rating);
                    await refreshNotebookCards(activeNotebook.id);
                    if (updated) {
                      await syncReviewCardsAfterChange(activeNotebook.id, [updated]);
                    }
                  }}
                  onDeleteCard={async (cardId) => {
                    const removed = await deleteReviewCard(activeUserId, cardId);
                    await refreshNotebookCards(activeNotebook.id);
                    if (removed && isApiSynced) {
                      const tombstone = await getReviewDeckDb(activeUserId).review_cards.get(cardId);
                      if (tombstone) {
                        await syncReviewCardsAfterChange(activeNotebook.id, [tombstone]);
                      }
                    }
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
            syncStatus={syncStatus}
            accountFooter={accountFooterButton}
            onCreateFolder={handleCreateFolder}
            onImportPdfNotebook={handleImportPdfNotebook}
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
          folders={folders.filter((f) => !f.deletedAt).map((f) => ({ id: f.id, name: f.name }))}
          defaultFolderId={coverModal.folderId}
          onFolderSelect={(nextFolderId) =>
            setCoverModal((prev) => (prev.open ? { ...prev, folderId: nextFolderId } : prev))
          }
          onCancel={() => setCoverModal({ open: false })}
          onSave={handleSaveCover}
        />
      )}

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        apiAvailable={apiHealth.available}
        authMode={apiHealth.capabilities?.authMode}
        session={authSession}
        onSignedIn={handleSignedIn}
        onSignOutAndWipe={handleSignOutAndWipe}
      />

      {activeNotebook &&
        (() => {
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
              mutationVersionRef.current += 1;
              const nbEls = elementsByNotebookRef.current[activeNotebook.id] ?? {};
              const pageEls = nbEls[pageId] ?? [];
              const box = createMarkdownBoxElement({
                pageId,
                index: nextElementIndex(pageEls),
                xPt: 60,
                yPt: 160 + ((pageEls.length * 16) % 140),
                markdown,
              });
              const updatedPageEls = [...pageEls, box];
              setElementsByNotebook((prev) => ({
                ...prev,
                [activeNotebook.id]: {
                  ...(prev[activeNotebook.id] ?? {}),
                  [pageId]: updatedPageEls,
                },
              }));
              void savePageElementsLocal(activeUserId, pageId, updatedPageEls).catch(() => {});
              setNotebookTab('study-canvas');
            },
            onSaveStickyNote: (title: string, markdown: string, pageId: string) => {
              mutationVersionRef.current += 1;
              const nbEls = elementsByNotebookRef.current[activeNotebook.id] ?? {};
              const pageEls = nbEls[pageId] ?? [];
              const sticky = createStickyNoteElement({
                pageId,
                index: nextElementIndex(pageEls),
                xPt: 360,
                yPt: 110 + ((pageEls.length * 16) % 140),
                title,
                markdown,
              });
              const updatedPageEls = [...pageEls, sticky];
              setElementsByNotebook((prev) => ({
                ...prev,
                [activeNotebook.id]: {
                  ...(prev[activeNotebook.id] ?? {}),
                  [pageId]: updatedPageEls,
                },
              }));
              void savePageElementsLocal(activeUserId, pageId, updatedPageEls).catch(() => {});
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
                  userId: activeUserId,
                  notebookId: activeNotebook.id,
                  sourcePageId: c.sourcePageId,
                  cardType: c.cardType,
                  frontMarkdown: c.frontMarkdown,
                  backMarkdown: c.backMarkdown,
                  tags: c.tags,
                  origin: c.origin,
                }),
              );
              void saveReviewCards(activeUserId, created).then(async (saved) => {
                await refreshNotebookCards(activeNotebook.id);
                await syncReviewCardsAfterChange(activeNotebook.id, saved);
              });
            },
            onJumpToPage: (pageId: string) => handleJumpToSource(pageId, null),
          };
          return renderGeminiDrawer ? (
            renderGeminiDrawer(geminiProps)
          ) : (
            <GeminiStudyDrawer {...geminiProps} transport={geminiTransport} />
          );
        })()}

      {activeNotebook &&
        (() => {
          const googleProps = {
            open: googleOpen,
            notebookId: activeNotebook.id,
            notebookTitle: activeNotebook.title,
            subjectPath: activeFolderName ?? '',
            pages: activePages,
            onClose: () => setGoogleOpen(false),
            onImportPages: (importedPages: PageDescriptor[]) => {
              const existing = sortPagesByIndex(pagesByNotebookRef.current[activeNotebook.id] ?? []);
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
              mutationVersionRef.current += 1;
              const existing = notebooksRef.current.find((nb) => nb.id === activeNotebook.id);
              if (!existing) return;
              const updated: NotebookSummary = {
                ...existing,
                driveBackupFileId: driveFileId,
                updatedAt: new Date().toISOString(),
              };
              setNotebooks((prev) =>
                prev.map((nb) => (nb.id === activeNotebook.id ? updated : nb)),
              );
              persistNotebook(updated);
            },
          };
          return renderGoogleModal ? (
            renderGoogleModal(googleProps)
          ) : (
            <GoogleIntegrationsModal
              {...googleProps}
              isAuthenticated={Boolean(authSession)}
              buildFlattenedPdfBytes={buildFlattenedPdfBytes}
              buildDocSections={buildDocSections}
            />
          );
        })()}
    </ThemeProvider>
  );
}
