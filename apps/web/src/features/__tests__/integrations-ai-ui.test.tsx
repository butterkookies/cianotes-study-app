import React from 'react';
import { type PageDescriptor } from '@cianotes/shared-types';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GeminiStudyDrawer } from '../gemini-drawer/GeminiStudyDrawer.js';
import type { GeminiDrawerTransport } from '../gemini-drawer/transport.js';
import { GoogleIntegrationsModal } from '../integrations/GoogleIntegrationsModal.js';

const NOTEBOOK_ID = '33333333-3333-4333-8333-333333333333';
const PAGE_1_ID = '44444444-4444-4444-8444-444444444441';
const PAGE_2_ID = '44444444-4444-4444-8444-444444444442';

const SAMPLE_PAGES: PageDescriptor[] = [
  {
    pageId: PAGE_1_ID,
    kind: 'paper',
    index: 'a0',
    templateId: 'cornell',
    paperStock: 'muji-ivory',
    grainIntensity: 'subtle',
    widthPt: 595.28,
    heightPt: 841.89,
    bookmarked: false,
    hasAnnotations: false,
    thumbRev: 0,
  },
  {
    pageId: PAGE_2_ID,
    kind: 'paper',
    index: 'a1',
    templateId: 'ruled',
    paperStock: 'muji-ivory',
    grainIntensity: 'subtle',
    widthPt: 595.28,
    heightPt: 841.89,
    bookmarked: false,
    hasAnnotations: true,
    thumbRev: 0,
  },
];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('GeminiStudyDrawer', () => {
  it('uses plain zero-sparkle labels and strips XSS payloads via renderStudyMarkdown', async () => {
    const onInsertMarkdownBox = vi.fn();
    const xssTransport: GeminiDrawerTransport = {
      mode: 'demo',
      async transcribe() {
        return {
          markdown:
            'Safe text <script>window.__xss=1</script><img src="x" onerror="alert(1)"><svg onload="alert(2)"></svg> $x^2$',
          containsMath: true,
        };
      },
      async *explainStream() {
        yield { type: 'done', inputTokens: 1, outputTokens: 1 };
      },
      async studyPrep() {
        return { summaryMarkdown: '', candidateCards: [] };
      },
      async *askNotebookStream() {
        yield { type: 'done', inputTokens: 1, outputTokens: 1 };
      },
    };

    render(
      <GeminiStudyDrawer
        open
        notebookId={NOTEBOOK_ID}
        notebookTitle="MATH 301 Linear Algebra"
        activePageId={PAGE_1_ID}
        activePageNumber={1}
        pages={SAMPLE_PAGES}
        onClose={vi.fn()}
        onInsertMarkdownBox={onInsertMarkdownBox}
        onSaveStickyNote={vi.fn()}
        onSaveReviewCards={vi.fn()}
        onJumpToPage={vi.fn()}
        transport={xssTransport}
      />,
    );

    const drawer = screen.getByTestId('gemini-study-drawer');
    expect(drawer.textContent).not.toMatch(/[\u2728\u2726\u2727\u{1FA84}]/u);
    expect(screen.getByRole('heading', { name: 'AI Study' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Transcribe' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Explain' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Study Prep' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Ask Notebook' })).toBeTruthy();

    fireEvent.click(within(drawer).getByRole('button', { name: 'Transcribe Selection' }));
    const output = await within(drawer).findByTestId('ai-transcribe-output');
    expect(output.querySelector('script')).toBeNull();
    expect(output.querySelector('svg')).toBeNull();
    expect(output.querySelector('[onerror]')).toBeNull();
    expect(output.textContent).toContain('Safe text');

    fireEvent.click(within(drawer).getByRole('button', { name: 'Insert as Text Box' }));
    expect(onInsertMarkdownBox).toHaveBeenCalledTimes(1);
    expect(onInsertMarkdownBox.mock.calls[0]?.[1]).toBe(PAGE_1_ID);
  });

  it('supports Explain Deep Derivation toggle and Save as Sticky Note', async () => {
    const onSaveStickyNote = vi.fn();
    const explainSpy = vi.fn(async function* (req: { deepDerivation: boolean }) {
      yield {
        type: 'delta' as const,
        text: req.deepDerivation ? 'Full derivation steps.' : 'Short summary.',
      };
      yield { type: 'done' as const, inputTokens: 10, outputTokens: 10 };
    });

    const transport: GeminiDrawerTransport = {
      mode: 'demo',
      async transcribe() {
        return { markdown: '', containsMath: false };
      },
      explainStream: explainSpy,
      async studyPrep() {
        return { summaryMarkdown: '', candidateCards: [] };
      },
      async *askNotebookStream() {
        yield { type: 'done', inputTokens: 1, outputTokens: 1 };
      },
    };

    render(
      <GeminiStudyDrawer
        open
        notebookId={NOTEBOOK_ID}
        notebookTitle="MATH 301"
        activePageId={PAGE_2_ID}
        activePageNumber={2}
        pages={SAMPLE_PAGES}
        initialAction="explain"
        onClose={vi.fn()}
        onInsertMarkdownBox={vi.fn()}
        onSaveStickyNote={onSaveStickyNote}
        onSaveReviewCards={vi.fn()}
        onJumpToPage={vi.fn()}
        transport={transport}
      />,
    );

    const toggle = screen.getByRole('checkbox', { name: 'Deep Derivation' });
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('button', { name: 'Explain Selection' }));

    const output = await screen.findByTestId('ai-explain-output');
    expect(output.textContent).toContain('Full derivation steps.');
    expect(explainSpy).toHaveBeenCalledWith(expect.objectContaining({ deepDerivation: true }));

    fireEvent.click(screen.getByRole('button', { name: 'Save as Sticky Note' }));
    expect(onSaveStickyNote).toHaveBeenCalledWith(
      'Derivation p. 2',
      'Full derivation steps.',
      PAGE_2_ID,
    );
  });

  it('saves only checked Study Prep cards to Review Deck and jumps on Ask Notebook [p. N] citation', async () => {
    const onSaveReviewCards = vi.fn();
    const onJumpToPage = vi.fn();

    render(
      <GeminiStudyDrawer
        open
        notebookId={NOTEBOOK_ID}
        notebookTitle="MATH 301"
        activePageId={PAGE_1_ID}
        activePageNumber={1}
        pages={SAMPLE_PAGES}
        initialAction="study-prep"
        onClose={vi.fn()}
        onInsertMarkdownBox={vi.fn()}
        onSaveStickyNote={vi.fn()}
        onSaveReviewCards={onSaveReviewCards}
        onJumpToPage={onJumpToPage}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Generate Study Prep' }));
    const card2Checkbox = await screen.findByRole('checkbox', { name: 'Select card 2' });
    // Uncheck card 2 so only cards 1 & 3 are saved.
    fireEvent.click(card2Checkbox);
    fireEvent.click(screen.getByRole('button', { name: 'Save Selected to Review Deck' }));

    expect(onSaveReviewCards).toHaveBeenCalledTimes(1);
    const savedCards = onSaveReviewCards.mock.calls[0]?.[0] as Array<{ origin: string }>;
    expect(savedCards).toHaveLength(2);
    expect(savedCards.every((c) => c.origin === 'gemini_study_prep')).toBe(true);

    // Switch to Ask Notebook and click [p. 2] citation
    fireEvent.click(screen.getByRole('tab', { name: 'Ask Notebook' }));
    fireEvent.change(screen.getByLabelText('Ask Notebook question'), {
      target: { value: 'How are eigenvalues derived?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Ask Notebook' }));

    const citeButton = await screen.findByRole('button', { name: '[p. 2]' });
    fireEvent.click(citeButton);
    expect(onJumpToPage).toHaveBeenCalledWith(PAGE_2_ID);
  });
});

describe('GoogleIntegrationsModal', () => {
  it('shows drive.file scope, connects/disconnects, imports from Drive/Docs, and completes backups', async () => {
    // Force graceful demo mode fallback regardless of jsdom fetch environment.
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not found', { status: 404 })));

    const onImportPages = vi.fn();
    const onBackupComplete = vi.fn();

    render(
      <GoogleIntegrationsModal
        open
        notebookId={NOTEBOOK_ID}
        notebookTitle="Linear Algebra"
        subjectPath="Fall/MATH 301"
        pages={SAMPLE_PAGES}
        onClose={vi.fn()}
        onImportPages={onImportPages}
        onBackupComplete={onBackupComplete}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: 'Google Integrations' });
    expect(dialog.textContent).toContain('drive.file');

    await waitFor(() => {
      expect(within(dialog).getByRole('status').textContent).toMatch(/demo mode/i);
    });

    // Actions stay disabled until connected.
    expect(within(dialog).getByRole('button', { name: 'Import from Drive' }).hasAttribute('disabled')).toBe(true);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Connect Google Drive' }));
    expect(within(dialog).getByRole('button', { name: 'Disconnect & Revoke' })).toBeTruthy();

    // Drive import
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import from Drive' }));
    await waitFor(() => expect(onImportPages).toHaveBeenCalledTimes(1));

    // Initial backup + subsequent revision update
    fireEvent.click(within(dialog).getByRole('button', { name: 'Backup PDF to Drive' }));
    await waitFor(() => expect(onBackupComplete).toHaveBeenCalledTimes(1));
    expect(within(dialog).getByRole('button', { name: 'Update Drive Backup Revision' })).toBeTruthy();

    // Google Docs export & import
    fireEvent.click(within(dialog).getByRole('button', { name: 'Export to Google Docs' }));
    expect(await within(dialog).findByRole('link', { name: 'Open exported doc' })).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Import Google Doc' }));
    await waitFor(() => expect(onImportPages).toHaveBeenCalledTimes(2));

    // Disconnect & revoke
    fireEvent.click(within(dialog).getByRole('button', { name: 'Disconnect & Revoke' }));
    expect(within(dialog).getByRole('button', { name: 'Connect Google Drive' })).toBeTruthy();
  });
});
