import {
  ReviewCardSchema,
  type ReviewCard,
  type ReviewRating,
} from '@cianotes/shared-types';
import { CiaNotesDexieDb } from '@cianotes/sync-client';
import { createUuid } from '../stickers/stickerStore.js';
import { scheduleReviewRating } from './srsScheduler.js';

const dbCache = new Map<string, CiaNotesDexieDb>();

export function getReviewDeckDb(userId: string): CiaNotesDexieDb {
  let db = dbCache.get(userId);
  if (!db) {
    db = new CiaNotesDexieDb(userId);
    dbCache.set(userId, db);
  }
  return db;
}

export function closeReviewDeckDb(userId: string): void {
  const db = dbCache.get(userId);
  if (db) {
    db.close();
    dbCache.delete(userId);
  }
}

export async function listNotebookCards(
  userId: string,
  notebookId: string,
  dbOverride?: CiaNotesDexieDb,
): Promise<ReviewCard[]> {
  const db = dbOverride ?? getReviewDeckDb(userId);
  const rows = await db.review_cards.where('notebookId').equals(notebookId).toArray();
  return rows
    .filter((card) => card.userId === userId && card.deletedAt === null)
    .sort((a, b) => (a.nextReviewAt < b.nextReviewAt ? -1 : a.nextReviewAt > b.nextReviewAt ? 1 : 0));
}

/**
 * Lists due cards for a notebook using the compound `[notebookId+nextReviewAt]` Dexie index.
 */
export async function listDueCards(
  userId: string,
  notebookId: string,
  nowIso: string = new Date().toISOString(),
  dbOverride?: CiaNotesDexieDb,
): Promise<ReviewCard[]> {
  const db = dbOverride ?? getReviewDeckDb(userId);
  const rows = await db.review_cards
    .where('[notebookId+nextReviewAt]')
    .between([notebookId, ''], [notebookId, nowIso], true, true)
    .toArray();
  return rows
    .filter((card) => card.userId === userId && card.deletedAt === null)
    .sort((a, b) => (a.nextReviewAt < b.nextReviewAt ? -1 : a.nextReviewAt > b.nextReviewAt ? 1 : 0));
}

export async function getDueCountsByNotebook(
  userId: string,
  notebookIds: readonly string[],
  nowIso: string = new Date().toISOString(),
  dbOverride?: CiaNotesDexieDb,
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const id of notebookIds) {
    const due = await listDueCards(userId, id, nowIso, dbOverride);
    counts[id] = due.length;
  }
  return counts;
}

export async function saveReviewCards(
  userId: string,
  cards: readonly ReviewCard[],
  dbOverride?: CiaNotesDexieDb,
): Promise<ReviewCard[]> {
  if (cards.length === 0) return [];
  const db = dbOverride ?? getReviewDeckDb(userId);
  const validated = cards.map((card) => {
    const parsed = ReviewCardSchema.parse(card);
    if (parsed.userId !== userId) {
      throw new Error('Cannot save review card belonging to a different user.');
    }
    return parsed;
  });
  await db.review_cards.bulkPut(validated);
  return validated;
}

export async function rateReviewCard(
  userId: string,
  cardId: string,
  rating: ReviewRating,
  nowIso: string = new Date().toISOString(),
  dbOverride?: CiaNotesDexieDb,
): Promise<ReviewCard | null> {
  const db = dbOverride ?? getReviewDeckDb(userId);
  const existing = await db.review_cards.get(cardId);
  if (!existing || existing.userId !== userId || existing.deletedAt !== null) {
    return null;
  }
  const updated = ReviewCardSchema.parse(scheduleReviewRating(existing, rating, nowIso));
  await db.review_cards.put(updated);
  return updated;
}

export async function deleteReviewCard(
  userId: string,
  cardId: string,
  nowIso: string = new Date().toISOString(),
  dbOverride?: CiaNotesDexieDb,
): Promise<boolean> {
  const db = dbOverride ?? getReviewDeckDb(userId);
  const existing = await db.review_cards.get(cardId);
  if (!existing || existing.userId !== userId || existing.deletedAt !== null) {
    return false;
  }
  const deleted = ReviewCardSchema.parse({
    ...existing,
    deletedAt: nowIso,
    updatedAt: nowIso,
  });
  await db.review_cards.put(deleted);
  return true;
}

export function createManualReviewCard(params: {
  userId: string;
  notebookId: string;
  sourcePageId: string | null;
  sourceRectPt?: { x: number; y: number; w: number; h: number } | null;
  cardType: ReviewCard['cardType'];
  frontMarkdown: string;
  backMarkdown: string;
  tags: string[];
  origin?: ReviewCard['origin'];
  nowIso?: string;
}): ReviewCard {
  const nowIso = params.nowIso ?? new Date().toISOString();
  return ReviewCardSchema.parse({
    id: createUuid(),
    userId: params.userId,
    notebookId: params.notebookId,
    sourcePageId: params.sourcePageId,
    sourceRectPt: params.sourceRectPt ?? (params.sourcePageId ? { x: 48, y: 120, w: 300, h: 80 } : null),
    snippetAssetSha256: null,
    cardType: params.cardType,
    frontMarkdown: params.frontMarkdown.trim(),
    backMarkdown: params.backMarkdown.trim(),
    tags: params.tags
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && t.length <= 40)
      .slice(0, 20),
    origin: params.origin ?? 'manual',
    srsState: 'new',
    easeFactor: 2.5,
    intervalDays: 0,
    repetitions: 0,
    lapses: 0,
    lastRating: null,
    lastReviewedAt: null,
    nextReviewAt: nowIso,
    deletedAt: null,
    updatedAt: nowIso,
  });
}
