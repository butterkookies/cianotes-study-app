import 'fake-indexeddb/auto';
import React from 'react';
import { ThemeProvider } from '@cianotes/design-system';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockOpenSafePdfDocument = vi.fn();

vi.mock('@cianotes/pdf-engine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@cianotes/pdf-engine')>();
  return {
    ...actual,
    openSafePdfDocument: (data: Uint8Array | ArrayBuffer) => mockOpenSafePdfDocument(data),
  };
});

import { CiaNotesApp } from '../../app/CiaNotesApp.js';
import { applyPendingPwaUpdate } from '../../pwa.js';
import { AuthModal } from '../auth/AuthModal.js';
import type { AuthSessionPayload } from '../auth/authClient.js';
import { DEMO_USER_ID, NOTEBOOK_IDS } from '../dashboard/sampleData.js';
import { importLocalPdfFile } from '../pdf/pdfImporter.js';
import { loadLocalBlob, wipeAndCloseUserData } from '../persistence/workspacePersistence.js';
import { getReviewDeckDb } from '../review-deck/reviewDeckStore.js';

function attachArrayBuffer(file: File, bytes: Uint8Array): File {
  Object.defineProperty(file, 'arrayBuffer', {
    value: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  });
  return file;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('offline', { status: 404 })),
  );
});

afterEach(async () => {
  cleanup();
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  await wipeAndCloseUserData(DEMO_USER_ID);
  vi.unstubAllGlobals();
});

describe('Phase 4 reload persistence (Dexie)', () => {
  it('restores renamed notebook and newly added sticky note across unmount/remount', async () => {
    const first = render(<CiaNotesApp userId={DEMO_USER_ID} />);

    // Wait for initial Dexie seed on first boot.
    await waitFor(async () => {
      const seeded = await getReviewDeckDb(DEMO_USER_ID).notebooks.get(NOTEBOOK_IDS.bio204);
      expect(seeded).toBeTruthy();
    });

    // Open BIO 204 and rename it.
    fireEvent.click(screen.getByRole('button', { name: 'Open BIO 204 Cell Biology' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rename notebook' }));
    const titleInput = screen.getByLabelText('Edit notebook title');
    fireEvent.change(titleInput, { target: { value: 'BIO 204 Persisted Notes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(async () => {
      const row = await getReviewDeckDb(DEMO_USER_ID).notebooks.get(NOTEBOOK_IDS.bio204);
      expect(row?.title).toBe('BIO 204 Persisted Notes');
    });

    // Enter Study Canvas, select the Sticky tool, and click Page 3 to place a sticky note.
    fireEvent.click(screen.getByRole('button', { name: /Resume Page 3/i }));
    expect(screen.getByTestId('study-workspace-view')).toBeTruthy();
    const initialStickyCount = screen.getAllByTestId(/^sticky-note-/).length;
    fireEvent.click(screen.getByRole('button', { name: /^Sticky$/i }));
    const page3 = screen.getByTestId('workspace-page-41000000-0000-4000-8000-000000000003');
    fireEvent.pointerDown(page3, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      buttons: 1,
      clientX: 120,
      clientY: 160,
    });

    await waitFor(() => {
      expect(screen.getAllByTestId(/^sticky-note-/).length).toBeGreaterThan(initialStickyCount);
    });
    const afterStickyCount = screen.getAllByTestId(/^sticky-note-/).length;

    // Wait until the persisted elements cursor row contains the new sticky note.
    await waitFor(async () => {
      const cursor = await getReviewDeckDb(DEMO_USER_ID).sync_cursors.get(
        'page_elements:41000000-0000-4000-8000-000000000003',
      );
      expect(cursor?.cursor).toContain('"title":"Sticky Note"');
    });

    first.unmount();

    // Remount fresh app instance and verify persisted title and sticky note restore from Dexie.
    render(<CiaNotesApp userId={DEMO_USER_ID} />);
    expect(
      await screen.findByRole('button', { name: 'Open BIO 204 Persisted Notes' }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Open BIO 204 Persisted Notes' }));
    fireEvent.click(screen.getByRole('button', { name: /Resume Page 3/i }));

    await waitFor(() => {
      expect(screen.getAllByTestId(/^sticky-note-/).length).toBe(afterStickyCount);
    });
    expect(screen.getAllByText('Sticky Note').length).toBeGreaterThanOrEqual(1);
  });
});

describe('AuthModal', () => {
  it('switches to Create Account, submits sign-up, and triggers Sign Out & Wipe callback', async () => {
    const fakeSession: AuthSessionPayload = {
      user: {
        id: '99999999-9999-4999-8999-999999999999',
        email: 'ada@university.edu',
        name: 'Ada Lovelace',
        emailVerified: true,
      },
      session: {
        id: 'sess-123',
        userId: '99999999-9999-4999-8999-999999999999',
        expiresAt: '2027-01-01T00:00:00Z',
      },
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/auth/sign-up/email')) {
        return new Response(JSON.stringify(fakeSession), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const onSignedIn = vi.fn();
    const onClose = vi.fn();
    const onSignOutAndWipe = vi.fn();

    const { rerender } = render(
      <ThemeProvider>
        <AuthModal
          open
          onClose={onClose}
          apiAvailable
          authMode="better-auth"
          session={null}
          onSignedIn={onSignedIn}
          onSignOutAndWipe={onSignOutAndWipe}
        />
      </ThemeProvider>,
    );

    const dialog = screen.getByRole('dialog', { name: 'Account and Sync' });
    fireEvent.click(within(dialog).getByRole('tab', { name: 'Create Account' }));
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Ada Lovelace' } });
    fireEvent.change(within(dialog).getByLabelText('Email'), {
      target: { value: 'ada@university.edu' },
    });
    fireEvent.change(within(dialog).getByLabelText('Password'), {
      target: { value: 'securepass123' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create Account' }));

    await waitFor(() => {
      expect(onSignedIn).toHaveBeenCalledWith(fakeSession);
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    // Re-render in signed-in state and verify Sign Out & Wipe Local Data triggers callback.
    rerender(
      <ThemeProvider>
        <AuthModal
          open
          onClose={onClose}
          apiAvailable
          authMode="better-auth"
          session={fakeSession}
          onSignedIn={onSignedIn}
          onSignOutAndWipe={onSignOutAndWipe}
        />
      </ThemeProvider>,
    );

    expect(screen.getByText('Ada Lovelace')).toBeTruthy();
    expect(screen.getByText('ada@university.edu')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sign Out & Wipe Local Data' }));
    await waitFor(() => {
      expect(onSignOutAndWipe).toHaveBeenCalledTimes(1);
    });
  });
});

describe('importLocalPdfFile', () => {
  it('rejects raw SVG and non-PDF bytes', async () => {
    const enc = new TextEncoder();
    const svgFile = attachArrayBuffer(
      new File(['<svg><script>alert(1)</script></svg>'], 'bad.svg', { type: 'image/svg+xml' }),
      enc.encode('<svg><script>alert(1)</script></svg>'),
    );
    await expect(importLocalPdfFile(svgFile, { userId: DEMO_USER_ID })).rejects.toThrow(/%PDF-/i);

    const textFile = attachArrayBuffer(
      new File(['plain text'], 'notes.txt', { type: 'text/plain' }),
      enc.encode('plain text'),
    );
    await expect(importLocalPdfFile(textFile, { userId: DEMO_USER_ID })).rejects.toThrow(/%PDF-/i);
    expect(mockOpenSafePdfDocument).not.toHaveBeenCalled();
  });

  it('parses valid %PDF- bytes, extracts text, and persists binary in OPFS/IDB vault', async () => {
    const pdfBytes = new TextEncoder().encode('%PDF-1.7\n%mock lecture deck\n%%EOF\n');
    const destroyTask = vi.fn(async () => undefined);

    mockOpenSafePdfDocument.mockReturnValue({
      promise: Promise.resolve({
        numPages: 2,
        getPage: vi.fn(async (pageNum: number) => ({
          getViewport: () => ({ width: 720, height: 405 }),
          getTextContent: async () => ({
            items: [{ str: `Slide ${pageNum}`, hasEOL: true }, { str: 'Key Concept' }],
          }),
        })),
      }),
      destroy: destroyTask,
    });

    const pdfFile = attachArrayBuffer(
      new File([pdfBytes], 'Cell Biology Deck.pdf', { type: 'application/pdf' }),
      pdfBytes,
    );

    const result = await importLocalPdfFile(pdfFile, { userId: DEMO_USER_ID });
    expect(result.title).toBe('Cell Biology Deck');
    expect(result.pageCount).toBe(2);
    expect(result.pages).toHaveLength(2);
    expect(result.pages[0]?.widthPt).toBe(720);
    expect(result.pages[0]?.heightPt).toBe(405);
    expect(result.pages[0]?.sourceAssetId).toBe(result.sha256);
    expect(result.pages[1]?.sourcePageIndex).toBe(1);
    expect(result.pageTexts[result.pages[0]!.pageId]).toContain('Slide 1');
    expect(result.pageTexts[result.pages[0]!.pageId]).toContain('Key Concept');

    const stored = await loadLocalBlob(DEMO_USER_ID, result.sha256);
    expect(stored).toBeTruthy();
    expect(stored?.byteLength).toBe(pdfBytes.byteLength);
    expect(destroyTask).toHaveBeenCalledTimes(1);
  });
});

describe('applyPendingPwaUpdate', () => {
  it('posts SKIP_WAITING to the waiting service worker', () => {
    const postMessage = vi.fn();
    const registration = {
      waiting: { postMessage },
    } as unknown as ServiceWorkerRegistration;

    applyPendingPwaUpdate(registration);
    expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
  });
});
