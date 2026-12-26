import 'fake-indexeddb/auto';
import React from 'react';
import { ThemeProvider } from '@cianotes/design-system';
import type { ReviewCard } from '@cianotes/shared-types';
import { CiaNotesDexieDb } from '@cianotes/sync-client';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CiaNotesApp } from '../../app/CiaNotesApp.js';
import {
  DEMO_USER_ID,
  NOTEBOOK_IDS,
  createInitialNotebooks,
  createInitialPagesByNotebook,
} from '../dashboard/sampleData.js';
import { ReviewDeckView } from '../review-deck/ReviewDeckView.js';
import {
  createManualReviewCard,
  listDueCards,
  listNotebookCards,
  rateReviewCard,
  saveReviewCards,
  seedDemoReviewCards,
} from '../review-deck/reviewDeckStore.js';
import {
  MAX_EASE_FACTOR,
  MIN_EASE_FACTOR,
  scheduleReviewRating,
} from '../review-deck/srsScheduler.js';
import { StickerDrawer } from '../stickers/StickerDrawer.js';
import {
  createSampleStickers,
  validateStickerUploadBytes,
} from '../stickers/stickerStore.js';
import { StudyWorkspaceView } from '../workspace/StudyWorkspaceView.js';
import { createInitialWorkspaceElements } from '../workspace/workspaceTypes.js';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

function makeTestCard(overrides: Partial<ReviewCard> = {}): ReviewCard {
  const base = createManualReviewCard({
    userId: DEMO_USER_ID,
    notebookId: NOTEBOOK_IDS.bio204,
    sourcePageId: '41000000-0000-4000-8000-000000000001',
    sourceRectPt: { x: 40, y: 100, w: 280, h: 72 },
    cardType: 'formula',
    frontMarkdown: 'Write the Gibbs free-energy formula.',
    backMarkdown: '$$\\Delta G = \\Delta G^{\\circ\\prime} + RT \\ln Q$$',
    tags: ['bio'],
    nowIso: '2026-12-26T06:00:00.000Z',
  });
  return { ...base, ...overrides };
}

describe('srsScheduler', () => {
  const NOW = '2026-12-26T06:00:00.000Z';

  it('handles again, hard, good, and easy transitions deterministically', () => {
    const fresh = makeTestCard({ srsState: 'new', easeFactor: 2.5, repetitions: 0, lapses: 0 });

    const again = scheduleReviewRating(fresh, 'again', NOW);
    expect(again.srsState).toBe('learning');
    expect(again.repetitions).toBe(0);
    expect(again.lapses).toBe(1);
    expect(again.easeFactor).toBeCloseTo(2.3, 4);
    expect(Date.parse(again.nextReviewAt)).toBeGreaterThan(Date.parse(NOW));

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
    const afterAgain = scheduleReviewRating(floorCard, 'again', NOW);
    expect(afterAgain.easeFactor).toBe(MIN_EASE_FACTOR);

    const ceilCard = makeTestCard({ easeFactor: 4.95, srsState: 'review', repetitions: 3, intervalDays: 10 });
    const afterEasy = scheduleReviewRating(ceilCard, 'easy', NOW);
    expect(afterEasy.easeFactor).toBe(MAX_EASE_FACTOR);
  });
});

describe('reviewDeckStore (CiaNotesDexieDb)', () => {
  it('saves cards, queries due cards via compound index, and persists ratings', async () => {
    const userId = '55555555-5555-4555-8555-555555555555';
    const db = new CiaNotesDexieDb(userId);
    const nbId = NOTEBOOK_IDS.bio204;
    const nowIso = '2026-12-26T06:00:00.000Z';

    const dueCard = makeTestCard({
      userId,
      notebookId: nbId,
      nextReviewAt: '2026-12-26T05:00:00.000Z',
    });
    const futureCard = makeTestCard({
      userId,
      notebookId: nbId,
      nextReviewAt: '2026-12-30T06:00:00.000Z',
    });

    await saveReviewCards(userId, [dueCard, futureCard], db);
    const all = await listNotebookCards(userId, nbId, db);
    expect(all.length).toBe(2);

    const dueBefore = await listDueCards(userId, nbId, nowIso, db);
    expect(dueBefore.map((c) => c.id)).toEqual([dueCard.id]);

    const rated = await rateReviewCard(userId, dueCard.id, 'good', nowIso, db);
    expect(rated?.lastRating).toBe('good');
    expect(rated?.intervalDays).toBe(1);

    const dueAfter = await listDueCards(userId, nbId, nowIso, db);
    expect(dueAfter.length).toBe(0);

    // Demo seeding works cleanly when notebook has no cards
    const mathPages = createInitialPagesByNotebook()[NOTEBOOK_IDS.math301] ?? [];
    const seeded = await seedDemoReviewCards(userId, NOTEBOOK_IDS.math301, mathPages, nowIso, db);
    expect(seeded.length).toBeGreaterThanOrEqual(2);
    expect(seeded[0]?.sourcePageId).toBe(mathPages[0]?.pageId);

    db.close();
    await db.delete();
  });
});

describe('ReviewDeckView', () => {
  it('reveals answer via Space/click, rates Good, and triggers Jump to Source Page X', () => {
    const pages = createInitialPagesByNotebook()[NOTEBOOK_IDS.bio204] ?? [];
    const card = makeTestCard({
      sourcePageId: pages[2]?.pageId ?? null,
      sourceRectPt: { x: 180, y: 140, w: 240, h: 80 },
      nextReviewAt: '2026-12-26T00:00:00.000Z',
    });
    const onRateCard = vi.fn();
    const onJumpToSource = vi.fn();

    render(
      <ThemeProvider>
        <ReviewDeckView
          userId={DEMO_USER_ID}
          notebookId={NOTEBOOK_IDS.bio204}
          notebookTitle="BIO 204 Cell Biology"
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

    // Jump to Source Page 3 button
    fireEvent.click(screen.getByRole('button', { name: /Jump to Source Page 3/i }));
    expect(onJumpToSource).toHaveBeenCalledWith(pages[2]?.pageId, card.sourceRectPt);

    // Reveal via Space shortcut
    fireEvent.keyDown(window, { code: 'Space', key: ' ' });
    expect(screen.getByTestId('flashcard-back')).toBeTruthy();

    // Rate Good
    fireEvent.click(screen.getByRole('button', { name: /Good \[3\]/i }));
    expect(onRateCard).toHaveBeenCalledWith(card.id, 'good');
  });
});

describe('StickerDrawer', () => {
  it('rejects raw SVG uploads, switches categories, and stamps a vector sticker', async () => {
    const enc = new TextEncoder();
    expect(
      validateStickerUploadBytes(enc.encode('<svg><script>alert(1)</script></svg>'), 'image/svg+xml')
        .ok,
    ).toBe(false);

    const stickers = createSampleStickers(DEMO_USER_ID);
    const onStampSticker = vi.fn();

    render(
      <ThemeProvider>
        <StickerDrawer
          open
          userId={DEMO_USER_ID}
          stickers={stickers}
          onClose={vi.fn()}
          onAddSticker={vi.fn()}
          onDeleteSticker={vi.fn()}
          onStampSticker={onStampSticker}
        />
      </ThemeProvider>,
    );

    // Default tab: Diagrams
    expect(screen.getByText('Benzene Ring')).toBeTruthy();

    // Switch through Stamps | Labels | GIFs
    fireEvent.click(screen.getByRole('tab', { name: 'Stamps' }));
    expect(screen.getByText('Verified Check')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Labels' }));
    expect(screen.getByText('Margin Brace')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'GIFs' }));
    expect(screen.getByText('Harmonic Wave Loop')).toBeTruthy();

    // Back to Diagrams and stamp vector sticker
    fireEvent.click(screen.getByRole('tab', { name: 'Diagrams' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stamp Benzene Ring' }));
    expect(onStampSticker).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Benzene Ring', kind: 'stroke_group' }),
    );

    // Reject raw image/svg+xml upload inline
    const fileInput = screen.getByLabelText('Upload sticker');
    const svgFile = new File(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], 'bad.svg', {
      type: 'image/svg+xml',
    });
    // Ensure arrayBuffer works in jsdom even when File polyfill varies
    Object.defineProperty(svgFile, 'arrayBuffer', {
      value: async () => enc.encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>').buffer,
    });
    fireEvent.change(fileInput, { target: { files: [svgFile] } });

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/SVG/i);
  });
});

describe('StudyWorkspaceView', () => {
  function WorkspaceHarness({
    initialJump = null,
  }: {
    initialJump?: { pageId: string; rectPt: { x: number; y: number; w: number; h: number } } | null;
  }) {
    const nb = createInitialNotebooks()[0]!;
    const pages = createInitialPagesByNotebook()[nb.id] ?? [];
    const [elements, setElements] = React.useState(() =>
      createInitialWorkspaceElements(nb.id, pages),
    );
    const [nightMode, setNightMode] = React.useState<'smart-night' | 'dimmed-daylight' | 'daylight-preview'>('smart-night');
    const [jump, setJump] = React.useState(initialJump);

    return (
      <ThemeProvider defaultTheme="night-desk">
        <StudyWorkspaceView
          userId={DEMO_USER_ID}
          notebook={nb}
          pages={pages}
          activePageId={pages[0]?.pageId ?? null}
          elementsByPage={elements}
          stickers={createSampleStickers(DEMO_USER_ID)}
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

  it('toggles dock rail left/right, 3-mode Night Slide, Focus: Pause GIFs, sticky collapse hiding child ink, and jump highlight frame', () => {
    const pages = createInitialPagesByNotebook()[NOTEBOOK_IDS.bio204] ?? [];
    const firstPageId = pages[0]!.pageId;

    render(
      <WorkspaceHarness
        initialJump={{ pageId: firstPageId, rectPt: { x: 50, y: 120, w: 300, h: 80 } }}
      />,
    );

    // Jump-to-source crimson frame renders
    expect(screen.getByTestId('jump-highlight-frame')).toBeTruthy();

    // Dock rail left/right toggle
    const rail = screen.getByTestId('workspace-tool-rail');
    expect(rail.getAttribute('data-dock-side')).toBe('left');
    fireEvent.click(screen.getByRole('button', { name: 'Dock Right' }));
    expect(rail.getAttribute('data-dock-side')).toBe('right');
    fireEvent.click(screen.getByRole('button', { name: 'Dock Left' }));
    expect(rail.getAttribute('data-dock-side')).toBe('left');

    // 3-mode Night Slide selector
    const stage = screen.getByTestId('workspace-surface-stage');
    expect(stage.getAttribute('data-slide-night-mode')).toBe('smart-night');
    fireEvent.click(screen.getByRole('button', { name: 'Dimmed Daylight' }));
    expect(stage.getAttribute('data-slide-night-mode')).toBe('dimmed-daylight');
    fireEvent.click(screen.getByRole('button', { name: 'Daylight Preview' }));
    expect(stage.getAttribute('data-slide-night-mode')).toBe('daylight-preview');

    // Focus: Pause GIFs toggle
    const gifCard = screen.getByTestId(`gif-card-gif-${firstPageId.slice(0, 8)}`);
    expect(gifCard.getAttribute('data-paused')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: /Focus: Pause GIFs/i }));
    expect(gifCard.getAttribute('data-paused')).toBe('true');

    // Collapsing sticky note to 26x26pt tab hides child parentId ink
    expect(screen.getByTestId('sticky-child-ink-ink-bio-sticky-child')).toBeTruthy();
    const sticky = screen.getByTestId('sticky-note-sticky-bio-atp');
    expect(sticky.getAttribute('data-collapsed')).toBe('false');

    fireEvent.click(within(sticky).getByRole('button', { name: /Collapse sticky note ATP Synthase Check/i }));
    const collapsedSticky = screen.getByTestId('sticky-note-sticky-bio-atp');
    expect(collapsedSticky.getAttribute('data-collapsed')).toBe('true');
    expect(collapsedSticky.style.width).toBe('26px');
    expect(collapsedSticky.style.height).toBe('26px');
    expect(screen.queryByTestId('sticky-child-ink-ink-bio-sticky-child')).toBeNull();
  });
});

describe('CiaNotesApp end-to-end flow', () => {
  it('navigates Dashboard -> Notebook -> Resume Page 3 -> Study Workspace -> Review Deck', async () => {
    const onGeminiSlot = vi.fn(() => null);
    const onGoogleSlot = vi.fn(() => null);

    render(
      <CiaNotesApp
        userId={DEMO_USER_ID}
        renderGeminiDrawer={onGeminiSlot}
        renderGoogleModal={onGoogleSlot}
      />,
    );

    // Dashboard -> Open BIO 204
    fireEvent.click(screen.getByRole('button', { name: 'Open BIO 204 Cell Biology' }));
    expect(screen.getByRole('button', { name: /Resume Page 3/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Drive / Docs' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'AI Study' })).toBeTruthy();

    // Resume Page 3 -> Study Workspace
    fireEvent.click(screen.getByRole('button', { name: /Resume Page 3/i }));
    expect(screen.getByTestId('study-workspace-view')).toBeTruthy();

    // Back to Overview -> Review Deck
    fireEvent.click(screen.getByRole('button', { name: /Back to Overview/i }));
    fireEvent.click(screen.getByRole('tab', { name: /Review Deck/i }));

    await waitFor(() => {
      expect(screen.getByTestId('review-deck-view')).toBeTruthy();
      expect(screen.getByTestId('flashcard-front')).toBeTruthy();
    });
  });
});
