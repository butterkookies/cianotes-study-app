import React, { useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Divider,
  TabStrip,
  renderStudyMarkdown,
  type TabItem,
} from '@cianotes/design-system';
import type {
  AiCandidateCard,
  AiCitation,
  PageDescriptor,
  ReviewCardType,
} from '@cianotes/shared-types';
import { X } from 'lucide-react';
import { createDemoGeminiTransport, type GeminiDrawerTransport } from './transport.js';

export type GeminiDrawerAction = 'transcribe' | 'explain' | 'study-prep' | 'ask-notebook';

export interface GeminiLassoContext {
  pageId: string;
  pageNumber: number;
  lassoPngBase64: string;
  rectPt: { x: number; y: number; w: number; h: number };
  slideText?: string;
}

export interface GeminiStudyDrawerProps {
  open: boolean;
  notebookId: string;
  notebookTitle: string;
  activePageId: string | null;
  activePageNumber: number;
  pages: readonly PageDescriptor[];
  initialAction?: 'transcribe' | 'explain' | 'study-prep' | 'ask-notebook';
  lassoContext?: GeminiLassoContext | null;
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
  transport?: GeminiDrawerTransport;
}

const DRAWER_TABS: readonly TabItem<GeminiDrawerAction>[] = [
  { id: 'transcribe', label: 'Transcribe' },
  { id: 'explain', label: 'Explain' },
  { id: 'study-prep', label: 'Study Prep' },
  { id: 'ask-notebook', label: 'Ask Notebook' },
];

const PLACEHOLDER_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function safeRenderMarkdown(markdown: string): string {
  try {
    return renderStudyMarkdown(markdown);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to render markdown';
    return `<p>${message.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`;
  }
}

function buildPageNumberMap(pages: readonly PageDescriptor[]): Map<number, string> {
  const map = new Map<number, string>();
  pages.forEach((p, index) => {
    map.set(index + 1, p.pageId);
  });
  return map;
}

export function GeminiStudyDrawer({
  open,
  notebookId,
  notebookTitle,
  activePageId,
  activePageNumber,
  pages,
  initialAction = 'transcribe',
  lassoContext = null,
  onClose,
  onInsertMarkdownBox,
  onSaveStickyNote,
  onSaveReviewCards,
  onJumpToPage,
  transport,
}: GeminiStudyDrawerProps): React.JSX.Element | null {
  const effectiveTransport = useMemo(
    () => transport ?? createDemoGeminiTransport({ notebookTitle }),
    [transport, notebookTitle],
  );

  const [activeTab, setActiveTab] = useState<GeminiDrawerAction>(initialAction);
  const [deepDerivation, setDeepDerivation] = useState(false);
  const [explainPrompt, setExplainPrompt] = useState('');
  const [question, setQuestion] = useState('');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [transcribeMd, setTranscribeMd] = useState('');
  const [explainMd, setExplainMd] = useState('');
  const [studySummaryMd, setStudySummaryMd] = useState('');
  const [candidateCards, setCandidateCards] = useState<AiCandidateCard[]>([]);
  const [selectedCardIndices, setSelectedCardIndices] = useState<number[]>([]);
  const [askAnswerMd, setAskAnswerMd] = useState('');
  const [citations, setCitations] = useState<AiCitation[]>([]);

  useEffect(() => {
    if (open) {
      setActiveTab(initialAction);
      setErrorMsg(null);
      setStatusMsg(null);
    }
  }, [open, initialAction]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const pageIdByNumber = useMemo(() => buildPageNumberMap(pages), [pages]);

  const inlineCitations = useMemo(() => {
    const seen = new Set<string>(citations.map((c) => `${c.pageNumber}:${c.pageId}`));
    const merged: AiCitation[] = [...citations];
    const re = /\[\s*(?:p\.?|page)\s*(\d+)\s*\]/gi;
    let match: RegExpExecArray | null;
    while ((match = re.exec(askAnswerMd)) !== null) {
      const rawNum = match[1];
      if (!rawNum) continue;
      const pageNumber = Number.parseInt(rawNum, 10);
      const pageId = pageIdByNumber.get(pageNumber);
      if (!pageId) continue;
      const key = `${pageNumber}:${pageId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push({ pageId, pageNumber, excerpt: `Reference on page ${pageNumber}` });
    }
    return merged.sort((a, b) => a.pageNumber - b.pageNumber);
  }, [askAnswerMd, citations, pageIdByNumber]);

  const transcribeHtml = useMemo(
    () => (transcribeMd ? safeRenderMarkdown(transcribeMd) : ''),
    [transcribeMd],
  );
  const explainHtml = useMemo(
    () => (explainMd ? safeRenderMarkdown(explainMd) : ''),
    [explainMd],
  );
  const studySummaryHtml = useMemo(
    () => (studySummaryMd ? safeRenderMarkdown(studySummaryMd) : ''),
    [studySummaryMd],
  );
  const askAnswerHtml = useMemo(
    () => (askAnswerMd ? safeRenderMarkdown(askAnswerMd) : ''),
    [askAnswerMd],
  );

  if (!open) return null;

  const targetPageId = lassoContext?.pageId ?? activePageId ?? pages[0]?.pageId ?? null;
  const targetPageNum = lassoContext?.pageNumber ?? activePageNumber;

  const runTranscribe = async () => {
    if (!targetPageId) {
      setErrorMsg('Open a notebook page before transcribing.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const result = await effectiveTransport.transcribe({
        notebookId,
        pageId: targetPageId,
        lassoPngBase64: lassoContext?.lassoPngBase64 ?? PLACEHOLDER_PNG_BASE64,
        slideVocabularyContext: lassoContext?.slideText ?? '',
      });
      setTranscribeMd(result.markdown);
      setStatusMsg(result.containsMath ? 'Transcribed with math formatting.' : 'Transcribed.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Transcription failed.');
    } finally {
      setLoading(false);
    }
  };

  const runExplain = async () => {
    if (!targetPageId) {
      setErrorMsg('Open a notebook page before running Explain.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setExplainMd('');
    try {
      let acc = '';
      for await (const event of effectiveTransport.explainStream({
        notebookId,
        pageId: targetPageId,
        lassoPngBase64: lassoContext?.lassoPngBase64 ?? PLACEHOLDER_PNG_BASE64,
        pagesContext: lassoContext?.slideText ?? '',
        deepDerivation,
        userPrompt: explainPrompt.trim() || undefined,
      })) {
        if (event.type === 'delta') {
          acc += event.text;
          setExplainMd(acc);
        } else if (event.type === 'error') {
          setErrorMsg(event.message);
        }
      }
      setStatusMsg(deepDerivation ? 'Deep derivation ready.' : 'Explanation ready.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Explanation failed.');
    } finally {
      setLoading(false);
    }
  };

  const runStudyPrep = async () => {
    const pageIds = pages.map((p) => p.pageId);
    if (pageIds.length === 0) {
      setErrorMsg('Add at least one page before generating Study Prep cards.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const result = await effectiveTransport.studyPrep({
        notebookId,
        pageIds,
        pagesContext: pages
          .map((p, i) => `Page ${i + 1} (${p.kind})`)
          .join('\n'),
        maxCards: 10,
      });
      setStudySummaryMd(result.summaryMarkdown);
      setCandidateCards(result.candidateCards);
      setSelectedCardIndices(result.candidateCards.map((_, idx) => idx));
      setStatusMsg(`Prepared ${result.candidateCards.length} candidate card(s).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Study Prep generation failed.');
    } finally {
      setLoading(false);
    }
  };

  const runAskNotebook = async () => {
    const trimmed = question.trim();
    if (!trimmed) {
      setErrorMsg('Enter a question about this notebook.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setAskAnswerMd('');
    setCitations([]);
    try {
      let acc = '';
      const collected: AiCitation[] = [];
      for await (const event of effectiveTransport.askNotebookStream(
        {
          notebookId,
          activePageId: targetPageId,
          question: trimmed,
        },
        pages,
      )) {
        if (event.type === 'delta') {
          acc += event.text;
          setAskAnswerMd(acc);
        } else if (event.type === 'citation') {
          if (!collected.some((c) => c.pageId === event.citation.pageId)) {
            collected.push(event.citation);
            setCitations([...collected]);
          }
        } else if (event.type === 'error') {
          setErrorMsg(event.message);
        }
      }
      setStatusMsg('Answer grounded in notebook pages.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Notebook query failed.');
    } finally {
      setLoading(false);
    }
  };

  const toggleCandidate = (idx: number) => {
    setSelectedCardIndices((prev) =>
      prev.includes(idx) ? prev.filter((item) => item !== idx) : [...prev, idx],
    );
  };

  const saveSelectedCards = () => {
    const picked = candidateCards
      .filter((_, idx) => selectedCardIndices.includes(idx))
      .map((card) => ({
        sourcePageId: card.sourcePageId ?? targetPageId,
        cardType: card.cardType,
        frontMarkdown: card.frontMarkdown,
        backMarkdown: card.backMarkdown,
        tags: card.tags,
        origin: 'gemini_study_prep' as const,
      }));
    if (picked.length === 0) return;
    onSaveReviewCards(picked);
    setStatusMsg(`Saved ${picked.length} card(s) to Review Deck.`);
  };

  const saveSingleExplanationCard = () => {
    if (!explainMd.trim()) return;
    onSaveReviewCards([
      {
        sourcePageId: targetPageId,
        cardType: 'qa',
        frontMarkdown: explainPrompt.trim() || `Explain selection on page ${targetPageNum}`,
        backMarkdown: explainMd,
        tags: ['explain', deepDerivation ? 'derivation' : 'summary'],
        origin: 'gemini_lasso',
      },
    ]);
    setStatusMsg('Saved explanation as Review Card.');
  };

  return (
    <aside
      aria-label="AI Study drawer"
      data-testid="gemini-study-drawer"
      style={{
        position: 'fixed',
        top: 0,
        right: 0,
        bottom: 0,
        zIndex: 40,
        width: 'min(360px, 100vw)',
        minWidth: 0,
        maxWidth: '100vw',
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: 'var(--cia-bg-surface)',
        color: 'var(--cia-text-primary)',
        borderLeft: '1px solid var(--cia-border-hairline)',
        borderRadius: '0px',
        boxShadow: 'var(--cia-shadow-cover)',
        overflow: 'hidden',
        flexShrink: 0,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 14px',
          borderBottom: '1px solid var(--cia-border-hairline)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          <h2
            style={{
              margin: 0,
              fontSize: '13px',
              fontWeight: 600,
              color: 'var(--cia-text-primary)',
              whiteSpace: 'nowrap',
            }}
          >
            AI Study
          </h2>
          {effectiveTransport.mode === 'demo' && <Badge>Demo</Badge>}
        </div>
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          onClick={onClose}
          aria-label="Close AI Study drawer"
        >
          <X size={14} strokeWidth={1.75} />
        </Button>
      </div>

      <div
        style={{
          padding: '6px 14px',
          fontSize: '11px',
          color: 'var(--cia-text-muted)',
          borderBottom: '1px solid var(--cia-border-hairline)',
          display: 'flex',
          justifyContent: 'space-between',
          gap: '8px',
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {notebookTitle}
        </span>
        <span className="cia-tabular">p. {targetPageNum}</span>
      </div>

      <div style={{ padding: '0 8px' }}>
        <TabStrip
          tabs={DRAWER_TABS}
          activeId={activeTab}
          onChange={(next) => {
            setActiveTab(next);
            setErrorMsg(null);
            setStatusMsg(null);
          }}
          size="sm"
          ariaLabel="AI Study tools"
        />
      </div>

      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '14px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        {errorMsg && (
          <div
            role="alert"
            style={{
              padding: '8px 10px',
              border: '1px solid var(--cia-accent-crimson)',
              borderRadius: '2px',
              backgroundColor: 'var(--cia-accent-crimson-tint)',
              color: 'var(--cia-accent-crimson)',
              fontSize: '12px',
            }}
          >
            {errorMsg}
          </div>
        )}

        {statusMsg && !errorMsg && (
          <div
            role="status"
            style={{
              padding: '6px 10px',
              border: '1px solid var(--cia-border-hairline)',
              borderRadius: '2px',
              backgroundColor: 'var(--cia-bg-surface-subtle)',
              color: 'var(--cia-text-secondary)',
              fontSize: '11px',
            }}
          >
            {statusMsg}
          </div>
        )}

        {activeTab === 'transcribe' && (
          <section aria-label="Transcribe tool" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <p style={{ margin: 0, fontSize: '12px', color: 'var(--cia-text-secondary)' }}>
              Convert lassoed handwriting and equations on p. {targetPageNum} into clean Markdown and KaTeX.
            </p>
            {lassoContext?.slideText && (
              <div
                style={{
                  padding: '8px',
                  border: '1px solid var(--cia-border-hairline)',
                  borderRadius: '2px',
                  backgroundColor: 'var(--cia-bg-surface-subtle)',
                  fontSize: '11px',
                  color: 'var(--cia-text-muted)',
                }}
              >
                Slide context attached ({lassoContext.slideText.length} chars)
              </div>
            )}
            <Button variant="primary" size="sm" onClick={runTranscribe} disabled={loading}>
              {loading ? 'Transcribing...' : 'Transcribe Selection'}
            </Button>

            {transcribeHtml && (
              <>
                <Divider />
                <div
                  data-testid="ai-transcribe-output"
                  style={{
                    padding: '10px',
                    border: '1px solid var(--cia-border-hairline)',
                    borderRadius: '2px',
                    backgroundColor: 'var(--cia-bg-surface-elevated)',
                    fontSize: '12px',
                    lineHeight: 1.5,
                  }}
                  dangerouslySetInnerHTML={{ __html: transcribeHtml }}
                />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => targetPageId && onInsertMarkdownBox(transcribeMd, targetPageId)}
                  >
                    Insert as Text Box
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      targetPageId && onSaveStickyNote(`Transcript p. ${targetPageNum}`, transcribeMd, targetPageId)
                    }
                  >
                    Save as Sticky Note
                  </Button>
                </div>
              </>
            )}
          </section>
        )}

        {activeTab === 'explain' && (
          <section aria-label="Explain tool" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <p style={{ margin: 0, fontSize: '12px', color: 'var(--cia-text-secondary)' }}>
              Step-by-step reasoning for the lassoed formula or diagram on p. {targetPageNum}.
            </p>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '12px',
                color: 'var(--cia-text-primary)',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={deepDerivation}
                onChange={(e) => setDeepDerivation(e.target.checked)}
                aria-label="Deep Derivation"
              />
              <span>Deep Derivation</span>
            </label>
            <textarea
              value={explainPrompt}
              onChange={(e) => setExplainPrompt(e.target.value)}
              placeholder="Optional focus question..."
              rows={2}
              style={{
                width: '100%',
                padding: '8px',
                borderRadius: '3px',
                border: '1px solid var(--cia-border-hairline)',
                backgroundColor: 'var(--cia-bg-surface)',
                color: 'var(--cia-text-primary)',
                fontFamily: 'var(--cia-font-sans)',
                fontSize: '12px',
                resize: 'vertical',
              }}
            />
            <Button variant="primary" size="sm" onClick={runExplain} disabled={loading}>
              {loading ? 'Explaining...' : 'Explain Selection'}
            </Button>

            {explainHtml && (
              <>
                <Divider />
                <div
                  data-testid="ai-explain-output"
                  style={{
                    padding: '10px',
                    border: '1px solid var(--cia-border-hairline)',
                    borderRadius: '2px',
                    backgroundColor: 'var(--cia-bg-surface-elevated)',
                    fontSize: '12px',
                    lineHeight: 1.5,
                  }}
                  dangerouslySetInnerHTML={{ __html: explainHtml }}
                />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      targetPageId &&
                      onSaveStickyNote(
                        deepDerivation ? `Derivation p. ${targetPageNum}` : `Explanation p. ${targetPageNum}`,
                        explainMd,
                        targetPageId,
                      )
                    }
                  >
                    Save as Sticky Note
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => targetPageId && onInsertMarkdownBox(explainMd, targetPageId)}
                  >
                    Insert as Text Box
                  </Button>
                  <Button variant="secondary" size="sm" onClick={saveSingleExplanationCard}>
                    Create Review Card
                  </Button>
                </div>
              </>
            )}
          </section>
        )}

        {activeTab === 'study-prep' && (
          <section aria-label="Study Prep tool" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <p style={{ margin: 0, fontSize: '12px', color: 'var(--cia-text-secondary)' }}>
              Generate a grounded summary and candidate flashcards across {pages.length} page(s).
            </p>
            <Button variant="primary" size="sm" onClick={runStudyPrep} disabled={loading}>
              {loading ? 'Generating...' : 'Generate Study Prep'}
            </Button>

            {studySummaryHtml && (
              <>
                <Divider />
                <div
                  data-testid="ai-study-prep-summary"
                  style={{
                    padding: '10px',
                    border: '1px solid var(--cia-border-hairline)',
                    borderRadius: '2px',
                    backgroundColor: 'var(--cia-bg-surface-elevated)',
                    fontSize: '12px',
                    lineHeight: 1.5,
                  }}
                  dangerouslySetInnerHTML={{ __html: studySummaryHtml }}
                />
              </>
            )}

            {candidateCards.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontSize: '11px',
                    color: 'var(--cia-text-muted)',
                  }}
                >
                  <span>Candidate Review Cards</span>
                  <span className="cia-tabular">
                    {selectedCardIndices.length} / {candidateCards.length} selected
                  </span>
                </div>

                {candidateCards.map((card, idx) => {
                  const checked = selectedCardIndices.includes(idx);
                  return (
                    <label
                      key={`${card.cardType}-${idx}`}
                      style={{
                        display: 'flex',
                        gap: '8px',
                        padding: '8px',
                        border: checked
                          ? '1px solid var(--cia-border-strong)'
                          : '1px solid var(--cia-border-hairline)',
                        borderRadius: '2px',
                        backgroundColor: 'var(--cia-bg-surface-elevated)',
                        cursor: 'pointer',
                        alignItems: 'flex-start',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCandidate(idx)}
                        aria-label={`Select card ${idx + 1}`}
                        style={{ marginTop: '2px' }}
                      />
                      <div style={{ flex: 1, minWidth: 0, fontSize: '12px' }}>
                        <div style={{ marginBottom: '4px' }}>
                          <Badge>{card.cardType}</Badge>
                        </div>
                        <div
                          dangerouslySetInnerHTML={{ __html: safeRenderMarkdown(card.frontMarkdown) }}
                        />
                        <div
                          style={{
                            marginTop: '4px',
                            paddingTop: '4px',
                            borderTop: '1px solid var(--cia-border-hairline)',
                            color: 'var(--cia-text-secondary)',
                          }}
                          dangerouslySetInnerHTML={{ __html: safeRenderMarkdown(card.backMarkdown) }}
                        />
                      </div>
                    </label>
                  );
                })}

                <Button
                  variant="primary"
                  size="sm"
                  disabled={selectedCardIndices.length === 0}
                  onClick={saveSelectedCards}
                >
                  Save Selected to Review Deck
                </Button>
              </div>
            )}
          </section>
        )}

        {activeTab === 'ask-notebook' && (
          <section aria-label="Ask Notebook tool" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <p style={{ margin: 0, fontSize: '12px', color: 'var(--cia-text-secondary)' }}>
              Ask a question across this notebook and jump straight to cited pages.
            </p>
            <textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about definitions, proofs, or examples..."
              aria-label="Ask Notebook question"
              rows={2}
              style={{
                width: '100%',
                padding: '8px',
                borderRadius: '3px',
                border: '1px solid var(--cia-border-hairline)',
                backgroundColor: 'var(--cia-bg-surface)',
                color: 'var(--cia-text-primary)',
                fontFamily: 'var(--cia-font-sans)',
                fontSize: '12px',
                resize: 'vertical',
              }}
            />
            <Button variant="primary" size="sm" onClick={runAskNotebook} disabled={loading}>
              {loading ? 'Searching...' : 'Ask Notebook'}
            </Button>

            {askAnswerHtml && (
              <>
                <Divider />
                <div
                  data-testid="ai-ask-output"
                  style={{
                    padding: '10px',
                    border: '1px solid var(--cia-border-hairline)',
                    borderRadius: '2px',
                    backgroundColor: 'var(--cia-bg-surface-elevated)',
                    fontSize: '12px',
                    lineHeight: 1.5,
                  }}
                  dangerouslySetInnerHTML={{ __html: askAnswerHtml }}
                />

                {inlineCitations.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <span style={{ fontSize: '11px', color: 'var(--cia-text-muted)' }}>
                      Cited pages
                    </span>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                      {inlineCitations.map((citation) => (
                        <button
                          key={`${citation.pageId}-${citation.pageNumber}`}
                          type="button"
                          onClick={() => onJumpToPage(citation.pageId)}
                          title={citation.excerpt}
                          style={{
                            height: '24px',
                            padding: '0 8px',
                            borderRadius: '2px',
                            border: '1px solid var(--cia-accent-crimson)',
                            backgroundColor: 'var(--cia-accent-crimson-tint)',
                            color: 'var(--cia-accent-crimson)',
                            fontFamily: 'var(--cia-font-sans)',
                            fontSize: '11px',
                            fontWeight: 500,
                            fontVariantNumeric: 'tabular-nums',
                            cursor: 'pointer',
                          }}
                        >
                          [p. {citation.pageNumber}]
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => targetPageId && onInsertMarkdownBox(askAnswerMd, targetPageId)}
                  >
                    Insert as Text Box
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      targetPageId && onSaveStickyNote('Notebook Answer', askAnswerMd, targetPageId)
                    }
                  >
                    Save as Sticky Note
                  </Button>
                </div>
              </>
            )}
          </section>
        )}
      </div>
    </aside>
  );
}
