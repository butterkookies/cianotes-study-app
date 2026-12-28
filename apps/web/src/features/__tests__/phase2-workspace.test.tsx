import 'fake-indexeddb/auto';
import React from 'react';
import { ThemeProvider } from '@cianotes/design-system';
import {
  PAPER_DIMENSIONS_PT,
  type NotebookSummary,
  type PageDescriptor,
  type ReviewCard,
  type UserSticker,
} from '@cianotes/shared-types';
import { createStrokeGroupSticker } from '@cianotes/canvas-engine';
import { CiaNotesDexieDb, encodeStrokePointsToB64 } from '@cianotes/sync-client';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CiaNotesApp } from '../../app/CiaNotesApp.js';
import { ReviewDeckView } from '../review-deck/ReviewDeckView.js';
import {
  createManualReviewCard,
  listDueCards,
  listNotebookCards,
  rateReviewCard,
  saveReviewCards,
} from '../review-deck/reviewDeckStore.js';
import {
  MAX_EASE_FACTOR,
  MIN_EASE_FACTOR,
  scheduleReviewRating,
} from '../review-deck/srsScheduler.js';
import { StickerDrawer } from '../stickers/StickerDrawer.js';
import { validateStickerUploadBytes } from '../stickers/stickerStore.js';
import { StudyWorkspaceView } from '../workspace/StudyWorkspaceView.js';
import {
  createInkStrokeElement,
  createMarkdownBoxElement,
  createStickyNoteElement,
  makeStrokeSamples,
  type WorkspaceElementsByPage,
} from '../workspace/workspaceTypes.js';

const TEST_USER_ID = '11111111-1111-4111-8111-111111111111';
const TEST_NB_ID = '30000000-0000-4000-8000-000000000001';
const P1_ID = '41000000-0000-4000-8000-000000000001';
const P2_ID = '41000000-0000-4000-8000-000000000002';
const P3_ID = '41000000-0000-4000-8000-000000000003';
const NOW = '2026-12-26T06:00:00.000Z';

function makePages(): PageDescriptor[] {
  return [P1_ID, P2_ID, P3_ID].map((pageId, idx) => ({
    pageId,
    kind: 'paper' as const,
    index: `a${idx}`,
    templateId: idx === 2 ? 'cornell' : 'dot',
    paperStock: 'muji-ivory' as const,
    grainIntensity: 'subtle' as const,
    widthPt: PAPER_DIMENSIONS_PT.A4.w,
    heightPt: PAPER_DIMENSIONS_PT.A4.h,
    bookmarked: false,
    hasAnnotations: false,
    thumbRev: 1,
  }));
}

function makeNotebook(pages: PageDescriptor[]): NotebookSummary {
  return {
    id: TEST_NB_ID,
    userId: TEST_USER_ID,
    folderId: null,
    title: 'Study Notebook',
    coverSpec: {
      sizePreset: 'A4',
      binding: 'muji-cloth-tape',
      stock: 'kraft',
      colorToken: '#DFD3BE',
      spineColorToken: '#2C2A27',
      label: { title: 'Study Notebook', position: 'middle-band', style: 'paper-label' },
      customArtAssetSha256: null,
      renderedCoverSha256: null,
    },
    defaultPageSpec: {
      sizePreset: 'A4',
      widthPt: PAPER_DIMENSIONS_PT.A4.w,
      heightPt: PAPER_DIMENSIONS_PT.A4.h,
      templateId: 'dot',
      paperStock: 'muji-ivory',
      grainIntensity: 'subtle',
    },
    lastOpenedPageId: pages[0]?.pageId ?? null,
    pageCount: pages.length,
    driveBackupFileId: null,
    isBookmarked: false,
    dueReviewCount: 0,
    deletedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function makeTestSticker(): UserSticker {
  const strokeGroup = createStrokeGroupSticker(
    [
      {
        brush: 'muji-gel',
        colorToken: 'ink-sumi',
        sizePt: 1.5,
        samplesPackedB64: encodeStrokePointsToB64(
          makeStrokeSamples([
            [10, 10],
            [40, 10],
            [40, 40],
          ]),
        ),
        sampleCount: 3,
      },
    ],
    { widthPt: 50, heightPt: 50 },
  );
  return {
    id: '71000000-0000-4000-8000-000000000001',
    userId: TEST_USER_ID,
    category: 'diagrams',
    title: 'Test Square',
    kind: 'stroke_group',
    strokeGroup,
    widthPt: 50,
    heightPt: 50,
    deletedAt: null,
    updatedAt: NOW,
  };
}

function makeTestCard(overrides: Partial<ReviewCard> = {}): ReviewCard {
  const base = createManualReviewCard({
    userId: TEST_USER_ID,
    notebookId: TEST_NB_ID,
    sourcePageId: P1_ID,
    sourceRectPt: { x: 40, y: 100, w: 280, h: 72 },
    cardType: 'formula',
    frontMarkdown: 'Write the Gibbs free-energy formula.',
    backMarkdown: '$$\\Delta G = \\Delta G^{\\circ\\prime} + RT \\ln Q$$',
    tags: ['study'],
    nowIso: NOW,
  });
  return { ...base, ...overrides };
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

describe('srsScheduler', () => {
  it('handles again, hard, good, and easy transitions deterministically', () => {
    const fresh = makeTestCard({ srsState: 'new', easeFactor: 2.5, repetitions: 0, lapses: 0 });

    const again = scheduleReviewRating(fresh, 'again', NOW);
    expect(again.srsState).toBe('learning');
    expect(again.repetitions).toBe(0);
    expect(again.lapses).toBe(1);
    expect(again.easeFactor).toBeCloseTo(2.3, 4);

    const hard = scheduleReviewRating(fresh, 'hard', NOW);
    expect(hard.srsState).toBe('learning');
    expect(hard.repetitions).toBe(1);
    expect(hard.easeFactor).toBeCloseTo(2.35, 4);
    expect(hard.intervalDays).toBe(0.5);

    const good1 = scheduleReviewRating(fresh, 'good', NOW);
    expect(good1.srsState).toBe('review');
    expect(good1.repetitions).toBe(1);
    expect(good1.intervalDays).toBe(1);

    const good2 = scheduleReviewRating(good1, 'good', NOW);
    expect(good2.repetitions).toBe(2);
    expect(good2.intervalDays).toBe(6);

    const easy = scheduleReviewRating(fresh, 'easy', NOW);
    expect(easy.srsState).toBe('review');
    expect(easy.easeFactor).toBeCloseTo(2.65, 4);
    expect(easy.intervalDays).toBe(4);
  });

  it('clamps easeFactor strictly to [1.3, 5.0]', () => {
    const floorCard = makeTestCard({ easeFactor: 1.35, srsState: 'review' });
    expect(scheduleReviewRating(floorCard, 'again', NOW).easeFactor).toBe(MIN_EASE_FACTOR);

    const ceilCard = makeTestCard({ easeFactor: 4.95, srsState: 'review', repetitions: 3, intervalDays: 10 });
    expect(scheduleReviewRating(ceilCard, 'easy', NOW).easeFactor).toBe(MAX_EASE_FACTOR);
  });
});

describe('reviewDeckStore (CiaNotesDexieDb)', () => {
  it('saves cards, queries due cards via compound index, and persists ratings', async () => {
    const userId = '55555555-5555-4555-8555-555555555555';
    const db = new CiaNotesDexieDb(userId);
    const dueCard = makeTestCard({ userId, nextReviewAt: '2026-12-26T05:00:00.000Z' });
    const futureCard = makeTestCard({ userId, nextReviewAt: '2026-12-30T06:00:00.000Z' });

    await saveReviewCards(userId, [dueCard, futureCard], db);
    expect((await listNotebookCards(userId, TEST_NB_ID, db)).length).toBe(2);

    const dueBefore = await listDueCards(userId, TEST_NB_ID, NOW, db);
    expect(dueBefore.map((c) => c.id)).toEqual([dueCard.id]);

    const rated = await rateReviewCard(userId, dueCard.id, 'good', NOW, db);
    expect(rated?.lastRating).toBe('good');
    expect(rated?.intervalDays).toBe(1);
    expect((await listDueCards(userId, TEST_NB_ID, NOW, db)).length).toBe(0);

    db.close();
    await db.delete();
  });
});

describe('ReviewDeckView', () => {
  it('reveals answer via Space/click, rates Good, and triggers Jump to Source Page X', () => {
    const pages = makePages();
    const card = makeTestCard({
      sourcePageId: P3_ID,
      sourceRectPt: { x: 180, y: 140, w: 240, h: 80 },
      nextReviewAt: '2026-12-26T00:00:00.000Z',
    });
    const onRateCard = vi.fn();
    const onJumpToSource = vi.fn();

    render(
      <ThemeProvider>
        <ReviewDeckView
          userId={TEST_USER_ID}
          notebookId={TEST_NB_ID}
          notebookTitle="Study Notebook"
          pages={pages}
          cards={[card]}
          onCreateCard={vi.fn()}
          onRateCard={onRateCard}
          onDeleteCard={vi.fn()}
          onJumpToSource={onJumpToSource}
        />
      </ThemeProvider>,
    );

    expect(screen.getByTestId('flashcard-front')).toBeTruthy();
    expect(screen.queryByTestId('flashcard-back')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Jump to Source Page 3/i }));
    expect(onJumpToSource).toHaveBeenCalledWith(P3_ID, card.sourceRectPt);

    fireEvent.keyDown(window, { code: 'Space', key: ' ' });
    expect(screen.getByTestId('flashcard-back')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Good \[3\]/i }));
    expect(onRateCard).toHaveBeenCalledWith(card.id, 'good');
  });
});

describe('StickerDrawer', () => {
  it('rejects raw SVG uploads, switches categories, and stamps a user sticker', async () => {
    const enc = new TextEncoder();
    expect(
      validateStickerUploadBytes(enc.encode('<svg><script>alert(1)</script></svg>'), 'image/svg+xml').ok,
    ).toBe(false);

    const onStampSticker = vi.fn();
    render(
      <ThemeProvider>
        <StickerDrawer
          open
          userId={TEST_USER_ID}
          stickers={[makeTestSticker()]}
          onClose={vi.fn()}
          onAddSticker={vi.fn()}
          onDeleteSticker={vi.fn()}
          onStampSticker={onStampSticker}
        />
      </ThemeProvider>,
    );

    expect(screen.getByText('Test Square')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stamp Test Square' }));
    expect(onStampSticker).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Test Square', kind: 'stroke_group' }),
    );

    const fileInput = screen.getByLabelText('Upload sticker');
    const svgFile = new File(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], 'bad.svg', {
      type: 'image/svg+xml',
    });
    Object.defineProperty(svgFile, 'arrayBuffer', {
      value: async () => enc.encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>').buffer,
    });
    fireEvent.change(fileInput, { target: { files: [svgFile] } });

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/SVG/i);
  });
});

describe('StudyWorkspaceView', () => {
  function makeInitialEls(pages: PageDescriptor[]): WorkspaceElementsByPage {
    const sticky = createStickyNoteElement({
      id: 'sticky-test',
      pageId: pages[0]!.pageId,
      index: 'a0',
      xPt: 340,
      yPt: 80,
      title: 'Note',
      markdown: 'Details',
      collapsed: false,
    });
    const child = createInkStrokeElement({
      id: 'ink-child-test',
      pageId: pages[0]!.pageId,
      index: 'a1',
      brush: 'muji-gel',
      colorToken: 'ink-sumi',
      sizePt: 1.4,
      parentId: sticky.id,
      samples: makeStrokeSamples([
        [10, 40],
        [40, 40],
      ]),
    });
    const md = createMarkdownBoxElement({
      id: 'md-test',
      pageId: pages[0]!.pageId,
      index: 'a2',
      xPt: 40,
      yPt: 80,
      markdown: 'Existing text box',
    });
    return { [pages[0]!.pageId]: [sticky, child, md] };
  }

  function WorkspaceHarness({
    initialJump = null,
    seedElements,
  }: {
    initialJump?: { pageId: string; rectPt: { x: number; y: number; w: number; h: number } } | null;
    seedElements?: WorkspaceElementsByPage;
  }) {
    const pages = React.useMemo(() => makePages(), []);
    const nb = React.useMemo(() => makeNotebook(pages), [pages]);
    const [elements, setElements] = React.useState<WorkspaceElementsByPage>(
      () => seedElements ?? makeInitialEls(pages),
    );
    const [nightMode, setNightMode] = React.useState<'smart-night' | 'dimmed-daylight' | 'daylight-preview'>('smart-night');
    const [jump, setJump] = React.useState(initialJump);

    return (
      <ThemeProvider defaultTheme="night-desk">
        <StudyWorkspaceView
          userId={TEST_USER_ID}
          notebook={nb}
          pages={pages}
          activePageId={pages[0]!.pageId}
          elementsByPage={elements}
          stickers={[]}
          slideNightMode={nightMode}
          jumpHighlight={jump}
          onJumpHighlightClear={() => setJump(null)}
          onActivePageChange={vi.fn()}
          onSlideNightModeChange={setNightMode}
          onElementsByPageChange={setElements}
          onAddSticker={vi.fn()}
          onDeleteSticker={vi.fn()}
          onBackToOverview={vi.fn()}
          onOpenGeminiDrawer={vi.fn()}
          onOpenGoogleModal={vi.fn()}
        />
      </ThemeProvider>
    );
  }

  it('toggles dock rail, Night Slide mode, sticky collapse hiding child ink, and jump highlight', () => {
    render(
      <WorkspaceHarness
        initialJump={{ pageId: P1_ID, rectPt: { x: 50, y: 120, w: 300, h: 80 } }}
      />,
    );

    expect(screen.getByTestId('jump-highlight-frame')).toBeTruthy();

    const rail = screen.getByTestId('workspace-tool-rail');
    expect(rail.getAttribute('data-dock-side')).toBe('left');
    fireEvent.click(screen.getByRole('button', { name: 'Dock Right' }));
    expect(rail.getAttribute('data-dock-side')).toBe('right');
    fireEvent.click(screen.getByRole('button', { name: 'Dock Left' }));
    expect(rail.getAttribute('data-dock-side')).toBe('left');

    const stage = screen.getByTestId('workspace-surface-stage');
    fireEvent.click(screen.getByRole('button', { name: 'Dimmed Daylight' }));
    expect(stage.getAttribute('data-slide-night-mode')).toBe('dimmed-daylight');
    fireEvent.click(screen.getByRole('button', { name: 'Daylight Preview' }));
    expect(stage.getAttribute('data-slide-night-mode')).toBe('daylight-preview');

    expect(screen.getByTestId('sticky-child-ink-ink-child-test')).toBeTruthy();
    const sticky = screen.getByTestId('sticky-note-sticky-test');
    fireEvent.click(within(sticky).getByRole('button', { name: /Collapse sticky note/i }));
    const collapsed = screen.getByTestId('sticky-note-sticky-test');
    expect(collapsed.getAttribute('data-collapsed')).toBe('true');
    expect(collapsed.style.width).toBe('26px');
    expect(screen.queryByTestId('sticky-child-ink-ink-child-test')).toBeNull();
  });

  it('commits 3 consecutive pen strokes even when starting over existing overlays', () => {
    const pages = makePages();
    const nb = makeNotebook(pages);
    let latest: WorkspaceElementsByPage = makeInitialEls(pages);

    function DrawingHarness() {
      const [els, setEls] = React.useState<WorkspaceElementsByPage>(latest);
      return (
        <ThemeProvider>
          <StudyWorkspaceView
            userId={TEST_USER_ID}
            notebook={nb}
            pages={pages}
            activePageId={P1_ID}
            elementsByPage={els}
            stickers={[]}
            slideNightMode="smart-night"
            jumpHighlight={null}
            onJumpHighlightClear={vi.fn()}
            onActivePageChange={vi.fn()}
            onSlideNightModeChange={vi.fn()}
            onElementsByPageChange={(next) => {
              latest = next;
              setEls(next);
            }}
            onAddSticker={vi.fn()}
            onDeleteSticker={vi.fn()}
            onBackToOverview={vi.fn()}
            onOpenGeminiDrawer={vi.fn()}
            onOpenGoogleModal={vi.fn()}
          />
        </ThemeProvider>
      );
    }

    render(<DrawingHarness />);
    const page1 = screen.getByTestId(`workspace-page-${P1_ID}`);
    const overlay = page1.querySelector('[data-layer="6"]') as HTMLElement;
    expect(overlay.style.pointerEvents).toBe('none');

    const beforeStrokes = (latest[P1_ID] ?? []).filter((el) => el.type === 'stroke' && el.parentId === null).length;

    for (let i = 0; i < 3; i += 1) {
      const y = 90 + i * 30;
      fireEvent.pointerDown(page1, {
        pointerId: 10 + i,
        pointerType: 'mouse',
        button: 0,
        buttons: 1,
        clientX: 40,
        clientY: y,
        timeStamp: 1000 + i * 500,
      });
      fireEvent.pointerMove(page1, {
        pointerId: 10 + i,
        pointerType: 'mouse',
        buttons: 1,
        clientX: 160,
        clientY: y + 4,
        timeStamp: 1050 + i * 500,
      });
      fireEvent.pointerUp(page1, {
        pointerId: 10 + i,
        pointerType: 'mouse',
        button: 0,
        clientX: 160,
        clientY: y + 4,
        timeStamp: 1120 + i * 500,
      });
    }

    const afterStrokes = (latest[P1_ID] ?? []).filter((el) => el.type === 'stroke' && el.parentId === null).length;
    expect(afterStrokes).toBe(beforeStrokes + 3);
  });

  it('keeps focus inside a markdown box when typing multiple lines and clicking inside the textarea', () => {
    render(<WorkspaceHarness seedElements={{ [P1_ID]: [] }} />);

    fireEvent.click(screen.getByRole('button', { name: /^Text$/i }));
    const page1 = screen.getByTestId(`workspace-page-${P1_ID}`);
    fireEvent.pointerDown(page1, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      buttons: 1,
      clientX: 80,
      clientY: 120,
    });

    const textarea = screen.getByLabelText('Edit markdown note') as HTMLTextAreaElement;
    expect(textarea.value).toBe('');
    fireEvent.pointerDown(textarea, { pointerId: 2, pointerType: 'mouse', button: 0, buttons: 1 });
    fireEvent.change(textarea, { target: { value: 'Line 1\nLine 2\nLine 3' } });

    expect(screen.getAllByTestId(/^markdown-box-/).length).toBe(1);
    expect(textarea.value).toBe('Line 1\nLine 2\nLine 3');
  });
});

describe('CiaNotesApp empty boot & user flow', () => {
  it('starts cleanly empty with zero seeded mock notebooks, folders, or cards', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('offline', { status: 404 })));

    render(
      <CiaNotesApp
        userId={TEST_USER_ID}
        renderGeminiDrawer={() => null}
        renderGoogleModal={() => null}
      />,
    );

    expect(screen.queryByText(/BIO 204/i)).toBeNull();
    expect(screen.queryByText(/MATH 301/i)).toBeNull();
    expect(screen.queryByText(/CHEM 210/i)).toBeNull();
    expect(screen.queryByText(/HIST 112/i)).toBeNull();
    expect(screen.getByText(/No notebooks/i)).toBeTruthy();

    vi.unstubAllGlobals();
  });
});
