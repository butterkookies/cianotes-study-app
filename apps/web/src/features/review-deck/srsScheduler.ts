import type { ReviewCard, ReviewRating, SrsState } from '@cianotes/shared-types';

export const MIN_EASE_FACTOR = 1.3;
export const MAX_EASE_FACTOR = 5.0;
const DAY_MS = 24 * 60 * 60 * 1000;
const TEN_MINUTES_DAYS = 10 / (24 * 60);

function clampEase(value: number): number {
  if (!Number.isFinite(value)) return 2.5;
  return Math.max(MIN_EASE_FACTOR, Math.min(MAX_EASE_FACTOR, Number(value.toFixed(4))));
}

function roundDays(days: number): number {
  return Math.max(0, Number(days.toFixed(6)));
}

/**
 * Deterministic FSRS-lite / SM-2 active-recall scheduler.
 * Maps `'again' | 'hard' | 'good' | 'easy'` to updated SRS fields and clamps `easeFactor` to `[1.3, 5.0]`.
 */
export function scheduleReviewRating(
  card: ReviewCard,
  rating: ReviewRating,
  nowIso: string = new Date().toISOString(),
): ReviewCard {
  const nowMs = Date.parse(nowIso);
  const baseMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const timestampIso = new Date(baseMs).toISOString();

  let srsState: SrsState = card.srsState;
  let easeFactor = card.easeFactor;
  let intervalDays = card.intervalDays;
  let repetitions = card.repetitions;
  let lapses = card.lapses;

  switch (rating) {
    case 'again': {
      srsState = card.srsState === 'new' || card.srsState === 'learning' ? 'learning' : 'relearning';
      easeFactor = clampEase(card.easeFactor - 0.2);
      intervalDays = roundDays(TEN_MINUTES_DAYS);
      repetitions = 0;
      lapses = card.lapses + 1;
      break;
    }
    case 'hard': {
      srsState = card.srsState === 'new' ? 'learning' : 'review';
      easeFactor = clampEase(card.easeFactor - 0.15);
      if (card.repetitions === 0 || card.intervalDays < 0.5) {
        intervalDays = 0.5;
      } else {
        intervalDays = Math.max(1, Math.round(card.intervalDays * 1.2 * 10) / 10);
      }
      repetitions = card.repetitions + 1;
      break;
    }
    case 'good': {
      srsState = 'review';
      easeFactor = clampEase(card.easeFactor);
      if (card.repetitions === 0 || card.intervalDays < 1) {
        intervalDays = 1;
      } else if (card.repetitions === 1) {
        intervalDays = 6;
      } else {
        intervalDays = Math.max(2, Math.round(card.intervalDays * easeFactor));
      }
      repetitions = card.repetitions + 1;
      break;
    }
    case 'easy': {
      srsState = 'review';
      easeFactor = clampEase(card.easeFactor + 0.15);
      if (card.repetitions === 0) {
        intervalDays = 4;
      } else if (card.repetitions === 1) {
        intervalDays = Math.max(6, Math.round(6 * 1.3));
      } else {
        intervalDays = Math.max(4, Math.round(card.intervalDays * easeFactor * 1.3));
      }
      repetitions = card.repetitions + 1;
      break;
    }
  }

  const nextReviewAt = new Date(baseMs + Math.round(intervalDays * DAY_MS)).toISOString();

  return {
    ...card,
    srsState,
    easeFactor,
    intervalDays: roundDays(intervalDays),
    repetitions,
    lapses,
    lastRating: rating,
    lastReviewedAt: timestampIso,
    nextReviewAt,
    updatedAt: timestampIso,
  };
}

/** Human-friendly interval preview shown beneath confidence rating buttons. */
export function formatIntervalLabel(intervalDays: number): string {
  if (intervalDays < 1 / 24) {
    const mins = Math.max(1, Math.round(intervalDays * 24 * 60));
    return `${mins}m`;
  }
  if (intervalDays < 1) {
    const hours = Math.max(1, Math.round(intervalDays * 24));
    return `${hours}h`;
  }
  if (intervalDays < 30) {
    const days = Math.round(intervalDays);
    return `${days}d`;
  }
  const months = Math.round((intervalDays / 30) * 10) / 10;
  return `${months}mo`;
}

export function previewRatingInterval(card: ReviewCard, rating: ReviewRating): string {
  const scheduled = scheduleReviewRating(card, rating, '2026-12-26T06:00:00Z');
  return formatIntervalLabel(scheduled.intervalDays);
}
