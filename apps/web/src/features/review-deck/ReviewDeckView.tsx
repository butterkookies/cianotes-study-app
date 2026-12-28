import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Input,
  Select,
  TabStrip,
  renderStudyMarkdown,
  type TabItem,
} from '@cianotes/design-system';
import type {
  PageDescriptor,
  RectPt,
  ReviewCard,
  ReviewCardType,
  ReviewRating,
} from '@cianotes/shared-types';
import { ArrowUpRight, Check, Plus, Trash2 } from 'lucide-react';
import { createManualReviewCard } from './reviewDeckStore.js';
import { formatIntervalLabel, previewRatingInterval } from './srsScheduler.js';

export interface ReviewDeckViewProps {
  userId: string;
  notebookId: string;
  notebookTitle: string;
  pages: readonly PageDescriptor[];
  cards: readonly ReviewCard[];
  onCreateCard: (card: ReviewCard) => Promise<void> | void;
  onRateCard: (cardId: string, rating: ReviewRating) => Promise<void> | void;
  onDeleteCard: (cardId: string) => Promise<void> | void;
  onJumpToSource: (pageId: string, rectPt: RectPt | null) => void;
}

type DeckMode = 'due' | 'all';

const CARD_TYPE_LABELS: Record<ReviewCardType, string> = {
  qa: 'Q&A',
  cloze: 'Cloze',
  formula: 'Formula',
  diagram: 'Diagram',
};

const SRS_STATE_LABELS: Record<ReviewCard['srsState'], string> = {
  new: 'New',
  learning: 'Learning',
  review: 'Review',
  relearning: 'Relearning',
};

const ORIGIN_LABELS: Record<ReviewCard['origin'], string> = {
  manual: 'Manual',
  gemini_lasso: 'AI Study (Lasso)',
  gemini_study_prep: 'AI Study Prep',
};

const RATING_BUTTONS: readonly {
  rating: ReviewRating;
  label: string;
  keyHint: string;
  variant: 'danger' | 'secondary' | 'primary';
}[] = [
  { rating: 'again', label: 'Again', keyHint: '1', variant: 'danger' },
  { rating: 'hard', label: 'Hard', keyHint: '2', variant: 'secondary' },
  { rating: 'good', label: 'Good', keyHint: '3', variant: 'primary' },
  { rating: 'easy', label: 'Easy', keyHint: '4', variant: 'secondary' },
];

const REVIEW_DECK_CSS = `
.cia-review-shell {
  flex: 1;
  padding: 24px 28px 40px;
  max-width: 880px;
  width: 100%;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
  box-sizing: border-box;
  min-width: 0;
}
.cia-review-card-stage {
  border: 1px solid var(--cia-border-strong);
  border-top: 2px solid var(--cia-accent-crimson);
  border-radius: var(--cia-radius-sm);
  background-color: var(--cia-bg-surface);
  box-shadow: var(--cia-shadow-sheet), 0 3px 0 -1px var(--cia-bg-surface-subtle), 0 4px 0 -1px var(--cia-border-hairline);
  padding: 24px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}
.cia-review-eyebrow {
  font-family: var(--cia-font-mono);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--cia-text-muted);
}
.cia-review-ratings {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}
.cia-review-rating-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  min-height: 50px;
  height: auto;
  padding: 8px 10px;
}
.cia-review-rating-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-weight: 600;
  font-size: 12.5px;
}
.cia-review-kbd {
  font-family: var(--cia-font-mono);
  font-size: 10px;
  font-weight: 500;
  line-height: 1.2;
  padding: 1px 4px;
  border: 1px solid currentColor;
  border-radius: var(--cia-radius-xs);
  opacity: 0.72;
}
.cia-review-index-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 12px;
  min-width: 0;
}
.cia-review-index-btn {
  flex: 1;
  min-width: 0;
  text-align: left;
  border: 0;
  background: transparent;
  padding: 0;
  cursor: pointer;
  color: var(--cia-text-primary);
  font-family: var(--cia-font-serif);
  font-size: 13px;
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cia-review-index-btn:focus-visible {
  outline: 2px solid var(--cia-accent-crimson);
  outline-offset: 2px;
}
@media (max-width: 639px) {
  .cia-review-shell {
    padding: 16px 14px 28px;
  }
  .cia-review-card-stage {
    padding: 16px;
  }
  .cia-review-ratings {
    position: sticky;
    bottom: 8px;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    background-color: var(--cia-bg-desk);
    padding: 6px 0;
    z-index: 10;
  }
}
`;

function safeRenderMarkdown(markdown: string): string {
  try {
    return renderStudyMarkdown(markdown);
  } catch {
    return '';
  }
}

function stripMarkdownPreview(markdown: string): string {
  return markdown
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/\$\$([\s\S]*?)\$\$/g, '$1')
    .replace(/\$([^$\n]+)\$/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/_([^_\n]+)_/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function ReviewDeckView({
  userId,
  notebookId,
  notebookTitle,
  pages,
  cards,
  onCreateCard,
  onRateCard,
  onDeleteCard,
  onJumpToSource,
}: ReviewDeckViewProps): React.JSX.Element {
  const [mode, setMode] = useState<DeckMode>('due');
  const [revealed, setRevealed] = useState(false);
  const [reviewedThisSession, setReviewedThisSession] = useState(0);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // New card form state
  const [cardType, setCardType] = useState<ReviewCardType>('qa');
  const [frontDraft, setFrontDraft] = useState('');
  const [backDraft, setBackDraft] = useState('');
  const [tagsDraft, setTagsDraft] = useState('');
  const [sourcePageDraft, setSourcePageDraft] = useState<string>(pages[0]?.pageId ?? '');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (pages.length === 0) return;
    if (!sourcePageDraft || !pages.some((p) => p.pageId === sourcePageDraft)) {
      setSourcePageDraft(pages[0]?.pageId ?? '');
    }
  }, [pages, sourcePageDraft]);

  const pageNumberById = useMemo(() => {
    const map = new Map<string, number>();
    pages.forEach((p, idx) => map.set(p.pageId, idx + 1));
    return map;
  }, [pages]);

  const nowIso = useMemo(() => new Date().toISOString(), [cards, reviewedThisSession, mode]);

  const dueCards = useMemo(
    () =>
      cards
        .filter((c) => c.deletedAt === null && c.nextReviewAt <= nowIso)
        .sort((a, b) => (a.nextReviewAt < b.nextReviewAt ? -1 : 1)),
    [cards, nowIso],
  );

  const allActiveCards = useMemo(
    () =>
      cards
        .filter((c) => c.deletedAt === null)
        .sort((a, b) => (a.nextReviewAt < b.nextReviewAt ? -1 : 1)),
    [cards],
  );

  const reviewedCount = useMemo(
    () =>
      Math.max(
        reviewedThisSession,
        allActiveCards.filter((c) => c.lastReviewedAt !== null).length,
      ),
    [allActiveCards, reviewedThisSession],
  );

  const queue = mode === 'due' ? dueCards : allActiveCards;

  const activeCard = useMemo(() => {
    if (queue.length === 0) return null;
    if (selectedCardId) {
      const match = queue.find((c) => c.id === selectedCardId);
      if (match) return match;
    }
    return queue[0] ?? null;
  }, [queue, selectedCardId]);

  const modeTabs: TabItem<DeckMode>[] = [
    { id: 'due', label: 'Due Queue', count: dueCards.length },
    { id: 'all', label: 'All Cards', count: allActiveCards.length },
  ];

  const handleRate = useCallback(
    (rating: ReviewRating) => {
      if (!activeCard || !revealed) return;
      const currentIdx = queue.findIndex((c) => c.id === activeCard.id);
      const nextCard = queue[currentIdx + 1] ?? queue[0] ?? null;
      setRevealed(false);
      setReviewedThisSession((n) => n + 1);
      setSelectedCardId(nextCard && nextCard.id !== activeCard.id ? nextCard.id : null);
      void onRateCard(activeCard.id, rating);
    },
    [activeCard, revealed, queue, onRateCard],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase() ?? '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (event.key === 'Escape' && creating) {
        event.preventDefault();
        setCreating(false);
        return;
      }

      if (!activeCard) return;

      if (event.code === 'Space' || event.key === ' ') {
        event.preventDefault();
        setRevealed((prev) => !prev);
        return;
      }

      if (revealed) {
        if (event.key === '1') {
          event.preventDefault();
          handleRate('again');
        } else if (event.key === '2') {
          event.preventDefault();
          handleRate('hard');
        } else if (event.key === '3') {
          event.preventDefault();
          handleRate('good');
        } else if (event.key === '4') {
          event.preventDefault();
          handleRate('easy');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeCard, revealed, handleRate]);

  const handleSubmitNewCard = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const front = frontDraft.trim();
    const back = backDraft.trim();
    if (!front || !back) {
      setFormError('Both Front and Back Markdown fields are required.');
      return;
    }

    const tags = tagsDraft
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const card = createManualReviewCard({
      userId,
      notebookId,
      sourcePageId: sourcePageDraft || null,
      cardType,
      frontMarkdown: front,
      backMarkdown: back,
      tags,
    });

    await onCreateCard(card);
    setFrontDraft('');
    setBackDraft('');
    setTagsDraft('');
    setCreating(false);
    setSelectedCardId(card.id);
    setRevealed(false);
  };

  const frontHtml = activeCard ? safeRenderMarkdown(activeCard.frontMarkdown) : '';
  const backHtml = activeCard ? safeRenderMarkdown(activeCard.backMarkdown) : '';
  const activeSourcePageNumber =
    activeCard?.sourcePageId ? pageNumberById.get(activeCard.sourcePageId) ?? null : null;

  return (
    <main
      data-testid="review-deck-view"
      className="cia-review-shell"
    >
      <style>{REVIEW_DECK_CSS}</style>

      {/* Top Summary Counters + New Card */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
          paddingBottom: 12,
          borderBottom: '1px solid var(--cia-border-hairline)',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600, color: 'var(--cia-text-primary)' }}>
            Review Deck — {notebookTitle}
          </h2>
          <div
            aria-label="Deck summary"
            className="cia-tabular"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              fontSize: 11.5,
              color: 'var(--cia-text-secondary)',
            }}
          >
            <span>
              Due: <strong style={{ color: 'var(--cia-accent-crimson)' }}>{dueCards.length}</strong>
            </span>
            <span>|</span>
            <span>
              Total: <strong>{allActiveCards.length}</strong>
            </span>
            <span>|</span>
            <span>
              Reviewed: <strong>{reviewedCount}</strong>
            </span>
          </div>
        </div>

        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            setCreating((prev) => !prev);
            setFormError(null);
          }}
        >
          <Plus size={12} strokeWidth={1.75} />
          <span>New Card</span>
        </Button>
      </div>

      {/* Inline Card Creator */}
      {creating && (
        <form
          onSubmit={(e) => {
            void handleSubmitNewCard(e);
          }}
          aria-label="Create review card"
          style={{
            border: '1px solid var(--cia-border-strong)',
            borderRadius: 'var(--cia-radius-sm)',
            backgroundColor: 'var(--cia-bg-surface)',
            padding: 16,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--cia-text-secondary)' }}>
              Card Type
              <Select value={cardType} onChange={(e) => setCardType(e.target.value as ReviewCardType)}>
                <option value="qa">Q&amp;A</option>
                <option value="cloze">Cloze</option>
                <option value="formula">Formula</option>
                <option value="diagram">Diagram</option>
              </Select>
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--cia-text-secondary)' }}>
              Source Page
              <Select value={sourcePageDraft} onChange={(e) => setSourcePageDraft(e.target.value)}>
                <option value="">Unlinked</option>
                {pages.map((p, idx) => (
                  <option key={p.pageId} value={p.pageId}>
                    Page {idx + 1} ({p.kind === 'pdf' ? `Slide ${p.sourcePageIndex + 1}` : p.templateId})
                  </option>
                ))}
              </Select>
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--cia-text-secondary)' }}>
              Tags (comma-separated)
              <Input
                value={tagsDraft}
                onChange={(e) => setTagsDraft(e.target.value)}
                placeholder="exam, formula"
              />
            </label>
          </div>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--cia-text-secondary)' }}>
            Front (Markdown + $LaTeX$)
            <textarea
              value={frontDraft}
              onChange={(e) => setFrontDraft(e.target.value)}
              rows={2}
              placeholder="Write the active-recall prompt..."
              style={{
                width: '100%',
                padding: 8,
                border: '1px solid var(--cia-border-hairline)',
                borderRadius: 'var(--cia-radius-sm)',
                backgroundColor: 'var(--cia-bg-surface-elevated)',
                color: 'var(--cia-text-primary)',
                fontFamily: 'var(--cia-font-mono)',
                fontSize: 12,
                resize: 'vertical',
              }}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--cia-text-secondary)' }}>
            Back (Markdown + $LaTeX$)
            <textarea
              value={backDraft}
              onChange={(e) => setBackDraft(e.target.value)}
              rows={3}
              placeholder="Write the concise solution or derivation..."
              style={{
                width: '100%',
                padding: 8,
                border: '1px solid var(--cia-border-hairline)',
                borderRadius: 'var(--cia-radius-sm)',
                backgroundColor: 'var(--cia-bg-surface-elevated)',
                color: 'var(--cia-text-primary)',
                fontFamily: 'var(--cia-font-mono)',
                fontSize: 12,
                resize: 'vertical',
              }}
            />
          </label>

          {formError && (
            <div role="alert" style={{ fontSize: 11.5, color: 'var(--cia-accent-crimson)' }}>
              {formError}
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
            <Button size="sm" variant="ghost" onClick={() => setCreating(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" type="submit">
              <Check size={12} strokeWidth={1.75} />
              <span>Save Card</span>
            </Button>
          </div>
        </form>
      )}

      {/* Mode Tabs */}
      <TabStrip
        ariaLabel="Review queue filter"
        size="sm"
        tabs={modeTabs}
        activeId={mode}
        onChange={(next) => {
          setMode(next);
          setRevealed(false);
          setSelectedCardId(null);
        }}
      />

      {/* Active Flashcard Stage */}
      {activeCard ? (
        <section
          aria-label="Active flashcard"
          className="cia-review-card-stage"
        >
          {/* Meta row + Jump to Source */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Badge variant="crimson">{CARD_TYPE_LABELS[activeCard.cardType]}</Badge>
              <Badge>{ORIGIN_LABELS[activeCard.origin]}</Badge>
              <Badge>{SRS_STATE_LABELS[activeCard.srsState]}</Badge>
              {activeCard.tags.map((tag) => (
                <Badge key={tag}>#{tag}</Badge>
              ))}
            </div>

            {activeCard.sourcePageId && activeSourcePageNumber !== null && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => onJumpToSource(activeCard.sourcePageId!, activeCard.sourceRectPt)}
                title={`Jump to Page ${activeSourcePageNumber} and highlight source region`}
              >
                <span className="cia-tabular">Jump to Source Page {activeSourcePageNumber}</span>
                <ArrowUpRight size={12} strokeWidth={1.75} />
              </Button>
            )}
          </div>

          {/* Front Markdown + KaTeX */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="cia-review-eyebrow">Prompt</span>
            <div
              data-testid="flashcard-front"
              className="cia-serif"
              style={{
                fontSize: 18,
                lineHeight: 1.6,
                color: 'var(--cia-text-primary)',
                minHeight: 72,
              }}
              dangerouslySetInnerHTML={{ __html: frontHtml }}
            />
          </div>

          {/* Answer Reveal Divider & Back */}
          {revealed ? (
            <>
              <div style={{ height: 1, backgroundColor: 'var(--cia-border-hairline)' }} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span className="cia-review-eyebrow">Answer</span>
                <div
                  data-testid="flashcard-back"
                  className="cia-serif"
                  style={{
                    fontSize: 15.5,
                    lineHeight: 1.6,
                    color: 'var(--cia-text-primary)',
                    padding: '12px 14px',
                    border: '1px solid var(--cia-border-hairline)',
                    borderLeft: '2px solid var(--cia-border-strong)',
                    borderRadius: 'var(--cia-radius-xs)',
                    backgroundColor: 'var(--cia-bg-surface-elevated)',
                  }}
                  dangerouslySetInnerHTML={{ __html: backHtml }}
                />
              </div>

              <div className="cia-review-ratings" role="group" aria-label="Rate recall confidence">
                {RATING_BUTTONS.map((btn) => (
                  <Button
                    key={btn.rating}
                    variant={btn.variant}
                    className="cia-review-rating-btn"
                    title={`Rate ${btn.label} (shortcut: ${btn.keyHint})`}
                    onClick={() => handleRate(btn.rating)}
                  >
                    <span className="cia-review-rating-label">
                      <span>{btn.label}</span>{' '}
                      <kbd className="cia-review-kbd">[{btn.keyHint}]</kbd>
                    </span>
                    <span
                      className="cia-tabular"
                      style={{ fontSize: 10.5, fontFamily: 'var(--cia-font-mono)', opacity: 0.85 }}
                    >
                      {previewRatingInterval(activeCard, btn.rating)}
                    </span>
                  </Button>
                ))}
              </div>
            </>
          ) : (
            <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 10, borderTop: '1px solid var(--cia-border-hairline)' }}>
              <Button variant="primary" onClick={() => setRevealed(true)} style={{ minWidth: 210, height: 38 }}>
                <span>Reveal Answer</span>{' '}
                <kbd className="cia-review-kbd">(Space)</kbd>
              </Button>
            </div>
          )}
        </section>
      ) : (
        <section
          style={{
            border: '1px dashed var(--cia-border-strong)',
            borderRadius: 'var(--cia-radius-sm)',
            backgroundColor: 'var(--cia-bg-surface)',
            padding: '32px 20px',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <p style={{ margin: 0, fontSize: 13.5, fontWeight: 500, color: 'var(--cia-text-primary)' }}>
            {mode === 'due' ? 'All due cards reviewed.' : 'No cards in this notebook yet.'}
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            {mode === 'due' && allActiveCards.length > 0 && (
              <Button size="sm" variant="secondary" onClick={() => setMode('all')}>
                Browse All Cards ({allActiveCards.length})
              </Button>
            )}
            <Button size="sm" variant="primary" onClick={() => setCreating(true)}>
              + New Card
            </Button>
          </div>
        </section>
      )}

      {/* Compact Card Index */}
      {allActiveCards.length > 0 && (
        <section aria-label="Deck cards list" style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
          <h3 style={{ margin: '8px 0 2px', fontSize: 11.5, fontWeight: 600, letterSpacing: '0.02em', color: 'var(--cia-text-secondary)' }}>
            Cards in Deck
          </h3>
          <div
            style={{
              border: '1px solid var(--cia-border-hairline)',
              borderRadius: 'var(--cia-radius-xs)',
              backgroundColor: 'var(--cia-bg-surface)',
              overflow: 'hidden',
            }}
          >
            {allActiveCards.map((card, idx) => {
              const pNum = card.sourcePageId ? pageNumberById.get(card.sourcePageId) ?? null : null;
              const isSelected = activeCard?.id === card.id;
              const isDue = card.nextReviewAt <= nowIso;
              return (
                <div
                  key={card.id}
                  className="cia-review-index-row"
                  style={{
                    borderTop: idx === 0 ? undefined : '1px solid var(--cia-border-hairline)',
                    borderLeft: isSelected ? '2px solid var(--cia-accent-crimson)' : '2px solid transparent',
                    backgroundColor: isSelected ? 'var(--cia-accent-crimson-tint)' : undefined,
                  }}
                >
                  <button
                    type="button"
                    className="cia-review-index-btn"
                    onClick={() => {
                      setSelectedCardId(card.id);
                      setRevealed(false);
                      if (mode === 'due' && card.nextReviewAt > nowIso) {
                        setMode('all');
                      }
                    }}
                  >
                    {stripMarkdownPreview(card.frontMarkdown)}
                  </button>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <Badge variant={isDue ? 'crimson' : 'neutral'} tabular>
                      {card.intervalDays > 0 ? formatIntervalLabel(card.intervalDays) : isDue ? 'due' : 'new'}
                    </Badge>
                    {card.sourcePageId && pNum !== null && (
                      <Button
                        size="sm"
                        variant="ghost"
                        title={`Jump to Page ${pNum}`}
                        onClick={() => onJumpToSource(card.sourcePageId!, card.sourceRectPt)}
                      >
                        <span className="cia-tabular">p. {pNum}</span>
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      iconOnly
                      aria-label={`Delete card ${idx + 1}`}
                      onClick={() => void onDeleteCard(card.id)}
                    >
                      <Trash2 size={11} strokeWidth={1.75} />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </main>
  );
}
