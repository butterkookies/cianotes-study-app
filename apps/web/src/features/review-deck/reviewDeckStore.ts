import {
  ReviewCardSchema,
  type PageDescriptor,
  type ReviewCard,
  type ReviewRating,
} from '@cianotes/shared-types';
import { CiaNotesDexieDb } from '@cianotes/sync-client';
import { createUuid } from '../stickers/stickerStore.js';
import { NOTEBOOK_IDS } from '../dashboard/sampleData.js';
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

interface SeedCardSpec {
  idSuffix: string;
  pageIndex: number;
  rectPt: { x: number; y: number; w: number; h: number };
  cardType: ReviewCard['cardType'];
  frontMarkdown: string;
  backMarkdown: string;
  tags: string[];
  origin: ReviewCard['origin'];
  reviewedDaysFromNow?: number;
}

function buildDemoSpecs(notebookId: string): SeedCardSpec[] {
  if (notebookId === NOTEBOOK_IDS.bio204) {
    return [
      {
        idSuffix: '01',
        pageIndex: 0,
        rectPt: { x: 54, y: 120, w: 340, h: 86 },
        cardType: 'formula',
        frontMarkdown: 'Write the Gibbs free-energy relation for ATP hydrolysis inside the cell.',
        backMarkdown:
          '$$\\Delta G = \\Delta G^{\\circ\\prime} + RT \\ln \\frac{[\\mathrm{ADP}][\\mathrm{P}_i]}{[\\mathrm{ATP}]}$$\n\nAt physiological ratios this is strongly exergonic ($\\approx -50\\text{ kJ/mol}$).',
        tags: ['bioenergetics', 'atp'],
        origin: 'manual',
      },
      {
        idSuffix: '02',
        pageIndex: 1,
        rectPt: { x: 64, y: 240, w: 300, h: 78 },
        cardType: 'qa',
        frontMarkdown: 'What drives rotation of the $F_0$–$F_1$ ATP synthase rotor?',
        backMarkdown:
          'The electrochemical **proton motive force** ($\\Delta p$) across the inner mitochondrial membrane drives $H^+$ flow down the gradient.',
        tags: ['mitochondria', 'chemiosmosis'],
        origin: 'gemini_lasso',
      },
      {
        idSuffix: '03',
        pageIndex: 2,
        rectPt: { x: 184, y: 150, w: 290, h: 90 },
        cardType: 'cloze',
        frontMarkdown: 'Glycolysis takes place in the **[...]** and yields a net of **2 ATP** and **2 NADH** per glucose.',
        backMarkdown: '**Cytosol** (cytoplasm). It requires no oxygen and feeds pyruvate into the mitochondrial matrix.',
        tags: ['glycolysis'],
        origin: 'gemini_study_prep',
      },
      {
        idSuffix: '04',
        pageIndex: 4,
        rectPt: { x: 48, y: 180, w: 310, h: 84 },
        cardType: 'qa',
        frontMarkdown: 'Name the two main electron carriers reduced during the citric acid cycle.',
        backMarkdown: '**$\\mathrm{NADH}$** (3 per turn) and **$\\mathrm{FADH}_2$** (1 per turn), donating electrons to Complexes I and II.',
        tags: ['tca-cycle', 'redox'],
        origin: 'manual',
        reviewedDaysFromNow: 3,
      },
    ];
  }

  if (notebookId === NOTEBOOK_IDS.math301) {
    return [
      {
        idSuffix: '01',
        pageIndex: 0,
        rectPt: { x: 48, y: 112, w: 320, h: 80 },
        cardType: 'formula',
        frontMarkdown: 'State the eigenvalue equation for a square matrix $A \\in \\mathbb{R}^{n \\times n}$.',
        backMarkdown: '$$A\\mathbf{v} = \\lambda \\mathbf{v}, \\quad \\mathbf{v} \\neq \\mathbf{0}$$\n\nFound via the characteristic polynomial $\\det(A - \\lambda I) = 0$.',
        tags: ['eigenvalues'],
        origin: 'manual',
      },
      {
        idSuffix: '02',
        pageIndex: 1,
        rectPt: { x: 52, y: 210, w: 280, h: 72 },
        cardType: 'qa',
        frontMarkdown: 'State the Rank–Nullity Theorem for a linear map $T: V \\to W$.',
        backMarkdown: '$$\\operatorname{rank}(T) + \\operatorname{nullity}(T) = \\dim(V)$$',
        tags: ['rank-nullity'],
        origin: 'gemini_study_prep',
      },
      {
        idSuffix: '03',
        pageIndex: 3,
        rectPt: { x: 64, y: 148, w: 300, h: 86 },
        cardType: 'qa',
        frontMarkdown: 'When is a real symmetric matrix $S$ guaranteed to be orthogonally diagonalizable?',
        backMarkdown: '**Always** (Spectral Theorem): $S = Q \\Lambda Q^\\top$ with real eigenvalues and orthonormal eigenvectors.',
        tags: ['spectral-theorem'],
        origin: 'manual',
        reviewedDaysFromNow: 2,
      },
    ];
  }

  if (notebookId === NOTEBOOK_IDS.chem210) {
    return [
      {
        idSuffix: '01',
        pageIndex: 0,
        rectPt: { x: 80, y: 120, w: 360, h: 88 },
        cardType: 'qa',
        frontMarkdown: 'Compare the rate law and stereochemistry of $S_N1$ vs. $S_N2$ substitutions.',
        backMarkdown: '- **$S_N2$:** $\\text{rate} = k[\\text{substrate}][\\text{Nu}^-]$, concerted backside attack (**inversion**).\n- **$S_N1$:** $\\text{rate} = k[\\text{substrate}]$, carbocation intermediate (**racemization**).',
        tags: ['substitution', 'mechanisms'],
        origin: 'gemini_lasso',
      },
      {
        idSuffix: '02',
        pageIndex: 2,
        rectPt: { x: 90, y: 150, w: 310, h: 76 },
        cardType: 'formula',
        frontMarkdown: 'What is Hückel’s rule for aromaticity of a planar, fully conjugated ring?',
        backMarkdown: 'The ring must contain **$4n + 2$ $\\pi$-electrons** for some integer $n \\ge 0$ (e.g., benzene has $6$ $\\pi$-electrons, $n = 1$).',
        tags: ['aromaticity'],
        origin: 'manual',
      },
    ];
  }

  return [
    {
      idSuffix: '01',
      pageIndex: 0,
      rectPt: { x: 48, y: 120, w: 280, h: 72 },
      cardType: 'qa',
      frontMarkdown: 'Summarize the central thesis on page 1 in two sentences.',
      backMarkdown: 'Review your underlined margin notes and add key evidence points here.',
      tags: ['summary'],
      origin: 'manual',
    },
  ];
}

function deterministicCardUuid(notebookId: string, suffix: string): string {
  // Derive a deterministic v4-style UUID per notebook + card slot so seeding is idempotent.
  const nbTail = notebookId.replace(/-/g, '').slice(-12);
  const slot = suffix.padStart(4, '0').slice(-4);
  return `8000${slot}-0000-4000-8000-${nbTail}`;
}

/**
 * Seeds realistic demo flashcards linked to real notebook `sourcePageId` and `sourceRectPt`
 * if the notebook currently has zero non-deleted review cards in local Dexie storage.
 */
export async function seedDemoReviewCards(
  userId: string,
  notebookId: string,
  pages: readonly PageDescriptor[],
  nowIso: string = new Date().toISOString(),
  dbOverride?: CiaNotesDexieDb,
): Promise<ReviewCard[]> {
  const db = dbOverride ?? getReviewDeckDb(userId);
  const existing = await listNotebookCards(userId, notebookId, db);
  if (existing.length > 0) {
    return existing;
  }

  const baseMs = Date.parse(nowIso);
  const validNowMs = Number.isFinite(baseMs) ? baseMs : Date.now();
  const specs = buildDemoSpecs(notebookId);
  const seeded: ReviewCard[] = specs.map((spec, idx) => {
    const targetPage = pages[spec.pageIndex] ?? pages[0] ?? null;
    const isFuture = spec.reviewedDaysFromNow !== undefined;
    const nextReviewAt = isFuture
      ? new Date(validNowMs + (spec.reviewedDaysFromNow ?? 1) * 86_400_000).toISOString()
      : new Date(validNowMs - (specs.length - idx) * 60_000).toISOString();

    return ReviewCardSchema.parse({
      id: deterministicCardUuid(notebookId, spec.idSuffix),
      userId,
      notebookId,
      sourcePageId: targetPage ? targetPage.pageId : null,
      sourceRectPt: targetPage ? spec.rectPt : null,
      snippetAssetSha256: null,
      cardType: spec.cardType,
      frontMarkdown: spec.frontMarkdown,
      backMarkdown: spec.backMarkdown,
      tags: spec.tags,
      origin: spec.origin,
      srsState: isFuture ? 'review' : 'new',
      easeFactor: 2.5,
      intervalDays: isFuture ? (spec.reviewedDaysFromNow ?? 2) : 0,
      repetitions: isFuture ? 2 : 0,
      lapses: 0,
      lastRating: isFuture ? 'good' : null,
      lastReviewedAt: isFuture ? new Date(validNowMs - 86_400_000).toISOString() : null,
      nextReviewAt,
      deletedAt: null,
      updatedAt: new Date(validNowMs).toISOString(),
    });
  });

  await db.review_cards.bulkPut(seeded);
  return seeded;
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
