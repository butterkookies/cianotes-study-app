import {
  PresignDownloadResponseSchema,
  PresignUploadResponseSchema,
  ReviewCardSchema,
  type AllowedUploadMime,
  type CanvasElement,
  type Folder,
  type NotebookSummary,
  type PageDescriptor,
  type ReviewCard,
} from '@cianotes/shared-types';
import { OpfsBlobVault, wipeUserLocalData } from '@cianotes/sync-client';
import {
  DEMO_USER_ID,
  createInitialFolders,
  createInitialNotebooks,
  createInitialPagesByNotebook,
  sortPagesByIndex,
} from '../dashboard/sampleData.js';
import { closeReviewDeckDb, getReviewDeckDb } from '../review-deck/reviewDeckStore.js';
import {
  createInitialWorkspaceElements,
  type WorkspaceElementsByPage,
} from '../workspace/workspaceTypes.js';

const PAGES_CURSOR_PREFIX = 'nb_pages:';
const ELEMENTS_CURSOR_PREFIX = 'page_elements:';
const REVIEW_SYNC_CURSOR_KEY = 'review_cards_sync_cursor';

const vaultCache = new Map<string, OpfsBlobVault>();

export function getBlobVault(userId: string): OpfsBlobVault {
  let vault = vaultCache.get(userId);
  if (!vault) {
    vault = new OpfsBlobVault(userId);
    vaultCache.set(userId, vault);
  }
  return vault;
}

export function closeUserPersistence(userId: string): void {
  closeReviewDeckDb(userId);
  const vault = vaultCache.get(userId);
  if (vault) {
    vault.close();
    vaultCache.delete(userId);
  }
}

export async function wipeAndCloseUserData(userId: string): Promise<void> {
  closeUserPersistence(userId);
  await wipeUserLocalData(userId);
}

export interface PersistedWorkspaceData {
  folders: Folder[];
  notebooks: NotebookSummary[];
  pagesByNotebook: Record<string, PageDescriptor[]>;
  elementsByNotebook: Record<string, WorkspaceElementsByPage>;
  hasPersistedData: boolean;
}

export interface ServerLibraryPayload {
  folders: Folder[];
  notebooks: NotebookSummary[];
  pagesByNotebook: Record<string, PageDescriptor[]>;
}

function safeParseJson<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function loadPersistedWorkspace(userId: string): Promise<PersistedWorkspaceData> {
  const db = getReviewDeckDb(userId);
  const [folders, notebooks, cursors] = await Promise.all([
    db.folders.toArray(),
    db.notebooks.toArray(),
    db.sync_cursors.toArray(),
  ]);

  if (folders.length === 0 && notebooks.length === 0) {
    if (userId === DEMO_USER_ID) {
      const seedFolders = createInitialFolders();
      const seedNotebooks = createInitialNotebooks();
      const seedPages = createInitialPagesByNotebook();
      const seedElements: Record<string, WorkspaceElementsByPage> = {};
      const now = Date.now();
      const cursorRows: Array<{ key: string; cursor: string; updatedAt: number }> = [];

      for (const nb of seedNotebooks) {
        const nbPages = sortPagesByIndex(seedPages[nb.id] ?? []);
        cursorRows.push({
          key: `${PAGES_CURSOR_PREFIX}${nb.id}`,
          cursor: JSON.stringify(nbPages),
          updatedAt: now,
        });
        const initialEls = createInitialWorkspaceElements(nb.id, nbPages);
        seedElements[nb.id] = initialEls;
        for (const [pageId, list] of Object.entries(initialEls)) {
          cursorRows.push({
            key: `${ELEMENTS_CURSOR_PREFIX}${pageId}`,
            cursor: JSON.stringify(list),
            updatedAt: now,
          });
        }
      }

      await db.transaction('rw', db.folders, db.notebooks, db.sync_cursors, async () => {
        await db.folders.bulkPut(seedFolders);
        await db.notebooks.bulkPut(seedNotebooks);
        if (cursorRows.length > 0) {
          await db.sync_cursors.bulkPut(cursorRows);
        }
      });

      return {
        folders: seedFolders,
        notebooks: seedNotebooks,
        pagesByNotebook: seedPages,
        elementsByNotebook: seedElements,
        hasPersistedData: false,
      };
    }

    return {
      folders: [],
      notebooks: [],
      pagesByNotebook: {},
      elementsByNotebook: {},
      hasPersistedData: false,
    };
  }

  const cursorMap = new Map<string, string>();
  for (const row of cursors) {
    cursorMap.set(row.key, row.cursor);
  }

  const pagesByNotebook: Record<string, PageDescriptor[]> = {};
  const elementsByNotebook: Record<string, WorkspaceElementsByPage> = {};

  for (const nb of notebooks) {
    const rawPages = cursorMap.get(`${PAGES_CURSOR_PREFIX}${nb.id}`);
    const parsedPages = rawPages ? safeParseJson<PageDescriptor[]>(rawPages) : null;
    const nbPages = Array.isArray(parsedPages) ? sortPagesByIndex(parsedPages) : [];
    pagesByNotebook[nb.id] = nbPages;

    const nbElements: WorkspaceElementsByPage = {};
    for (const page of nbPages) {
      const rawEls = cursorMap.get(`${ELEMENTS_CURSOR_PREFIX}${page.pageId}`);
      if (!rawEls) continue;
      const parsedEls = safeParseJson<CanvasElement[]>(rawEls);
      if (Array.isArray(parsedEls)) {
        nbElements[page.pageId] = parsedEls;
      }
    }
    if (Object.keys(nbElements).length > 0) {
      elementsByNotebook[nb.id] = nbElements;
    }
  }

  return {
    folders: folders.sort((a, b) => (a.sortIndex < b.sortIndex ? -1 : a.sortIndex > b.sortIndex ? 1 : 0)),
    notebooks: notebooks.sort((a, b) => (a.updatedAt > b.updatedAt ? -1 : a.updatedAt < b.updatedAt ? 1 : 0)),
    pagesByNotebook,
    elementsByNotebook,
    hasPersistedData: true,
  };
}

export async function saveFolderLocal(userId: string, folder: Folder): Promise<void> {
  const db = getReviewDeckDb(userId);
  await db.folders.put(folder);
}

export async function saveNotebookLocal(userId: string, notebook: NotebookSummary): Promise<void> {
  const db = getReviewDeckDb(userId);
  await db.notebooks.put(notebook);
}

export async function deleteNotebookLocal(
  userId: string,
  notebookId: string,
  pageIds: readonly string[] = [],
): Promise<void> {
  const db = getReviewDeckDb(userId);
  await db.transaction('rw', db.notebooks, db.sync_cursors, async () => {
    await db.notebooks.delete(notebookId);
    const keysToDelete = [
      `${PAGES_CURSOR_PREFIX}${notebookId}`,
      ...pageIds.map((pid) => `${ELEMENTS_CURSOR_PREFIX}${pid}`),
    ];
    await db.sync_cursors.bulkDelete(keysToDelete);
  });
}

export async function saveNotebookPagesLocal(
  userId: string,
  notebookId: string,
  pages: readonly PageDescriptor[],
): Promise<void> {
  const db = getReviewDeckDb(userId);
  await db.sync_cursors.put({
    key: `${PAGES_CURSOR_PREFIX}${notebookId}`,
    cursor: JSON.stringify(pages),
    updatedAt: Date.now(),
  });
}

export async function savePageElementsLocal(
  userId: string,
  pageId: string,
  elements: readonly CanvasElement[],
): Promise<void> {
  const db = getReviewDeckDb(userId);
  await db.sync_cursors.put({
    key: `${ELEMENTS_CURSOR_PREFIX}${pageId}`,
    cursor: JSON.stringify(elements),
    updatedAt: Date.now(),
  });
}

export async function saveWorkspaceSnapshotLocal(
  userId: string,
  snapshot: {
    folders: readonly Folder[];
    notebooks: readonly NotebookSummary[];
    pagesByNotebook: Readonly<Record<string, PageDescriptor[]>>;
  },
): Promise<void> {
  const db = getReviewDeckDb(userId);
  const now = Date.now();
  const pageRows = Object.entries(snapshot.pagesByNotebook).map(([nbId, pages]) => ({
    key: `${PAGES_CURSOR_PREFIX}${nbId}`,
    cursor: JSON.stringify(pages),
    updatedAt: now,
  }));
  await db.transaction('rw', db.folders, db.notebooks, db.sync_cursors, async () => {
    if (snapshot.folders.length > 0) await db.folders.bulkPut([...snapshot.folders]);
    if (snapshot.notebooks.length > 0) await db.notebooks.bulkPut([...snapshot.notebooks]);
    if (pageRows.length > 0) await db.sync_cursors.bulkPut(pageRows);
  });
}

export function mergeServerLibrary(
  local: Pick<PersistedWorkspaceData, 'folders' | 'notebooks' | 'pagesByNotebook'>,
  server: ServerLibraryPayload,
): {
  folders: Folder[];
  notebooks: NotebookSummary[];
  pagesByNotebook: Record<string, PageDescriptor[]>;
} {
  const folderMap = new Map<string, Folder>();
  for (const f of local.folders) folderMap.set(f.id, f);
  for (const f of server.folders) {
    const existing = folderMap.get(f.id);
    if (!existing || f.updatedAt >= existing.updatedAt) {
      folderMap.set(f.id, f);
    }
  }

  const notebookMap = new Map<string, NotebookSummary>();
  const serverWonNotebookIds = new Set<string>();
  for (const nb of local.notebooks) notebookMap.set(nb.id, nb);
  for (const nb of server.notebooks) {
    const existing = notebookMap.get(nb.id);
    if (!existing || nb.updatedAt >= existing.updatedAt) {
      notebookMap.set(nb.id, nb);
      serverWonNotebookIds.add(nb.id);
    }
  }

  const pagesByNotebook: Record<string, PageDescriptor[]> = { ...local.pagesByNotebook };
  for (const [nbId, serverPages] of Object.entries(server.pagesByNotebook)) {
    const localPages = pagesByNotebook[nbId];
    if (!localPages || localPages.length === 0 || serverWonNotebookIds.has(nbId)) {
      pagesByNotebook[nbId] = sortPagesByIndex(serverPages);
    }
  }

  return {
    folders: [...folderMap.values()].sort((a, b) =>
      a.sortIndex < b.sortIndex ? -1 : a.sortIndex > b.sortIndex ? 1 : 0,
    ),
    notebooks: [...notebookMap.values()].sort((a, b) =>
      a.updatedAt > b.updatedAt ? -1 : a.updatedAt < b.updatedAt ? 1 : 0,
    ),
    pagesByNotebook,
  };
}

export async function fetchServerLibrary(
  fetchImpl: typeof fetch = fetch,
): Promise<ServerLibraryPayload | null> {
  try {
    const response = await fetchImpl('/api/library', {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    const ct = response.headers.get('content-type') ?? '';
    if (!ct.toLowerCase().includes('application/json')) return null;
    const data = (await response.json()) as Partial<ServerLibraryPayload>;
    if (!Array.isArray(data.folders) || !Array.isArray(data.notebooks)) {
      return null;
    }
    return {
      folders: data.folders,
      notebooks: data.notebooks,
      pagesByNotebook:
        data.pagesByNotebook && typeof data.pagesByNotebook === 'object'
          ? data.pagesByNotebook
          : {},
    };
  } catch {
    return null;
  }
}

export async function pushFolderToServer(
  folder: Folder,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const response = await fetchImpl(`/api/library/folders/${encodeURIComponent(folder.id)}`, {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(folder),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function pushNotebookToServer(
  notebook: NotebookSummary,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const response = await fetchImpl(`/api/library/notebooks/${encodeURIComponent(notebook.id)}`, {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(notebook),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function pushNotebookPagesToServer(
  notebookId: string,
  pages: readonly PageDescriptor[],
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const response = await fetchImpl(
      `/api/library/notebooks/${encodeURIComponent(notebookId)}/pages`,
      {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pages }),
      },
    );
    return response.ok;
  } catch {
    return false;
  }
}

export async function deleteNotebookFromServer(
  notebookId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const response = await fetchImpl(`/api/library/notebooks/${encodeURIComponent(notebookId)}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function syncReviewCardsWithServer(
  userId: string,
  changes: readonly ReviewCard[],
  fetchImpl: typeof fetch = fetch,
): Promise<{ synced: boolean; serverCursor: string | null; cards: ReviewCard[] }> {
  try {
    const db = getReviewDeckDb(userId);
    const cursorRow = await db.sync_cursors.get(REVIEW_SYNC_CURSOR_KEY);
    const since = cursorRow?.cursor ?? null;

    const response = await fetchImpl('/api/sync/review-cards', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ since, changes }),
    });
    if (!response.ok) {
      return { synced: false, serverCursor: since, cards: [] };
    }
    const ct = response.headers.get('content-type') ?? '';
    if (!ct.toLowerCase().includes('application/json')) {
      return { synced: false, serverCursor: since, cards: [] };
    }
    const data = (await response.json()) as { serverCursor?: unknown; cards?: unknown };
    const serverCursor = typeof data.serverCursor === 'string' ? data.serverCursor : since;
    const rawCards = Array.isArray(data.cards) ? data.cards : [];
    const validCards: ReviewCard[] = [];
    for (const item of rawCards) {
      const parsed = ReviewCardSchema.safeParse(item);
      if (parsed.success && parsed.data.userId === userId) {
        validCards.push(parsed.data);
      }
    }

    await db.transaction('rw', db.review_cards, db.sync_cursors, async () => {
      if (validCards.length > 0) {
        await db.review_cards.bulkPut(validCards);
      }
      if (serverCursor) {
        await db.sync_cursors.put({
          key: REVIEW_SYNC_CURSOR_KEY,
          cursor: serverCursor,
          updatedAt: Date.now(),
        });
      }
    });

    return { synced: true, serverCursor, cards: validCards };
  } catch {
    return { synced: false, serverCursor: null, cards: [] };
  }
}

function isSameOriginUrl(rawUrl: string): boolean {
  if (rawUrl.startsWith('/')) return true;
  if (typeof window === 'undefined') return false;
  try {
    return new URL(rawUrl, window.location.origin).origin === window.location.origin;
  } catch {
    return false;
  }
}

export interface StoreBlobOptions {
  uploadToApi?: boolean;
  widthPx?: number;
  heightPx?: number;
  pageCount?: number;
  frameCount?: number;
  fetchImpl?: typeof fetch;
}

export async function storeLocalBlob(
  userId: string,
  sha256: string,
  bytes: Uint8Array,
  mimeType: AllowedUploadMime,
  opts: StoreBlobOptions = {},
): Promise<{ uploaded: boolean }> {
  const vault = getBlobVault(userId);
  await vault.put(sha256, bytes);

  if (!opts.uploadToApi) {
    return { uploaded: false };
  }

  const fetchImpl = opts.fetchImpl ?? fetch;
  try {
    const presignRes = await fetchImpl('/api/assets/presign-upload', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        sha256,
        mimeType,
        byteSize: bytes.byteLength,
        ...(opts.widthPx !== undefined ? { widthPx: opts.widthPx } : {}),
        ...(opts.heightPx !== undefined ? { heightPx: opts.heightPx } : {}),
        ...(opts.pageCount !== undefined ? { pageCount: opts.pageCount } : {}),
        ...(opts.frameCount !== undefined ? { frameCount: opts.frameCount } : {}),
      }),
    });
    if (!presignRes.ok) {
      return { uploaded: false };
    }
    const ct = presignRes.headers.get('content-type') ?? '';
    if (!ct.toLowerCase().includes('application/json')) {
      return { uploaded: false };
    }
    const parsed = PresignUploadResponseSchema.safeParse(await presignRes.json());
    if (!parsed.success) {
      return { uploaded: false };
    }

    const uploadRes = await fetchImpl(parsed.data.uploadUrl, {
      method: 'PUT',
      credentials: isSameOriginUrl(parsed.data.uploadUrl) ? 'include' : 'omit',
      headers: {
        'Content-Type': mimeType,
        ...parsed.data.requiredHeaders,
      },
      body: bytes.slice(),
    });
    return { uploaded: uploadRes.ok };
  } catch {
    return { uploaded: false };
  }
}

export interface LoadBlobOptions {
  downloadFromApi?: boolean;
  fetchImpl?: typeof fetch;
}

export async function loadLocalBlob(
  userId: string,
  sha256: string,
  opts: LoadBlobOptions = {},
): Promise<Uint8Array | null> {
  const vault = getBlobVault(userId);
  const local = await vault.get(sha256);
  if (local) {
    return local;
  }

  if (!opts.downloadFromApi) {
    return null;
  }

  const fetchImpl = opts.fetchImpl ?? fetch;
  try {
    const presignRes = await fetchImpl(
      `/api/assets/${encodeURIComponent(sha256)}/presign-download`,
      {
        method: 'GET',
        credentials: 'include',
        headers: { Accept: 'application/json' },
      },
    );
    if (!presignRes.ok) {
      return null;
    }
    const ct = presignRes.headers.get('content-type') ?? '';
    if (!ct.toLowerCase().includes('application/json')) {
      return null;
    }
    const parsed = PresignDownloadResponseSchema.safeParse(await presignRes.json());
    if (!parsed.success) {
      return null;
    }

    const downloadRes = await fetchImpl(parsed.data.downloadUrl, {
      method: 'GET',
      credentials: isSameOriginUrl(parsed.data.downloadUrl) ? 'include' : 'omit',
    });
    if (!downloadRes.ok) {
      return null;
    }
    const bytes = new Uint8Array(await downloadRes.arrayBuffer());
    await vault.put(sha256, bytes);
    return bytes;
  } catch {
    return null;
  }
}
