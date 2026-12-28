import React from 'react';
import { ThemeProvider } from '@cianotes/design-system';
import {
  PAPER_DIMENSIONS_PT,
  UPLOAD_LIMITS,
  type Folder,
  type NotebookSummary,
  type PageDescriptor,
} from '@cianotes/shared-types';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CoverStudioModal } from '../cover-studio/CoverStudioModal.js';
import { validateCoverImageBytes } from '../cover-studio/coverCompositor.js';
import { DashboardView } from '../dashboard/DashboardView.js';
import { PageOverviewGrid } from '../page-overview/PageOverviewGrid.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const FOLDER_ID = '20000000-0000-4000-8000-000000000001';
const NB_1 = '30000000-0000-4000-8000-000000000001';
const NB_2 = '30000000-0000-4000-8000-000000000002';
const NB_TRASH = '30000000-0000-4000-8000-000000000003';
const NOW = '2026-12-26T06:00:00Z';

function makeFolder(): Folder {
  return {
    id: FOLDER_ID,
    userId: USER_ID,
    parentId: null,
    name: 'Biology',
    colorToken: '#4A6B53',
    sortIndex: 'a0',
    deletedAt: null,
    updatedAt: NOW,
  };
}

function makeNotebook(id: string, title: string, overrides: Partial<NotebookSummary> = {}): NotebookSummary {
  return {
    id,
    userId: USER_ID,
    folderId: FOLDER_ID,
    title,
    coverSpec: {
      sizePreset: 'A4',
      binding: 'muji-cloth-tape',
      stock: 'kraft',
      colorToken: '#DFD3BE',
      spineColorToken: '#2C2A27',
      label: { title, position: 'middle-band', style: 'paper-label' },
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
    lastOpenedPageId: '41000000-0000-4000-8000-000000000003',
    pageCount: 3,
    driveBackupFileId: null,
    isBookmarked: false,
    dueReviewCount: 0,
    deletedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makePages(): PageDescriptor[] {
  return [
    {
      pageId: '41000000-0000-4000-8000-000000000001',
      kind: 'pdf',
      index: 'a0',
      sourceAssetId: 'a'.repeat(64),
      sourcePageIndex: 0,
      pdfRotationDelta: 0,
      widthPt: PAPER_DIMENSIONS_PT.SLIDE_16_9.w,
      heightPt: PAPER_DIMENSIONS_PT.SLIDE_16_9.h,
      bookmarked: false,
      hasAnnotations: true,
      thumbRev: 1,
    },
    {
      pageId: '41000000-0000-4000-8000-000000000002',
      kind: 'paper',
      index: 'a1',
      templateId: 'ruled',
      paperStock: 'muji-ivory',
      grainIntensity: 'subtle',
      widthPt: PAPER_DIMENSIONS_PT.A4.w,
      heightPt: PAPER_DIMENSIONS_PT.A4.h,
      bookmarked: true,
      hasAnnotations: false,
      thumbRev: 1,
    },
    {
      pageId: '41000000-0000-4000-8000-000000000003',
      kind: 'paper',
      index: 'a2',
      templateId: 'cornell',
      paperStock: 'muji-ivory',
      grainIntensity: 'subtle',
      widthPt: PAPER_DIMENSIONS_PT.A4.w,
      heightPt: PAPER_DIMENSIONS_PT.A4.h,
      bookmarked: true,
      hasAnnotations: true,
      thumbRev: 1,
    },
  ];
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

describe('validateCoverImageBytes', () => {
  it('accepts valid PNG, JPEG, and WebP magic bytes', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);

    expect(validateCoverImageBytes(png)).toEqual({ ok: true, mimeType: 'image/png', byteSize: png.byteLength });
    expect(validateCoverImageBytes(jpg)).toEqual({ ok: true, mimeType: 'image/jpeg', byteSize: jpg.byteLength });
    expect(validateCoverImageBytes(webp)).toEqual({ ok: true, mimeType: 'image/webp', byteSize: webp.byteLength });
  });

  it('rejects raw SVG, XML, HTML, PDF, empty files, and oversized payloads', () => {
    const enc = new TextEncoder();
    expect(validateCoverImageBytes(new Uint8Array()).ok).toBe(false);
    expect(validateCoverImageBytes(enc.encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')).ok).toBe(false);
    expect(validateCoverImageBytes(enc.encode('<?xml version="1.0"?><svg></svg>')).ok).toBe(false);
    expect(validateCoverImageBytes(enc.encode('<!DOCTYPE html><html><script>alert(1)</script></html>')).ok).toBe(false);
    expect(validateCoverImageBytes(enc.encode('%PDF-1.7\n...')).ok).toBe(false);
    expect(validateCoverImageBytes(enc.encode('not an image')).ok).toBe(false);
    expect(validateCoverImageBytes(new Uint8Array(UPLOAD_LIMITS.rasterMaxBytes + 1)).ok).toBe(false);
  });
});

describe('DashboardView & Theme Toggle', () => {
  it('switches Quick Views, restores trashed notebook, and toggles Night Desk', () => {
    function Harness() {
      const [nbs, setNbs] = React.useState<NotebookSummary[]>([
        makeNotebook(NB_1, 'Cell Notes'),
        makeNotebook(NB_2, 'Algebra Notes', { isBookmarked: true, folderId: null }),
        makeNotebook(NB_TRASH, 'Old Seminar', { deletedAt: NOW, folderId: null }),
      ]);
      return (
        <ThemeProvider>
          <DashboardView
            folders={[makeFolder()]}
            notebooks={nbs}
            customArtByNotebookId={{}}
            onOpenNotebook={vi.fn()}
            onNewNotebook={vi.fn()}
            onEditCover={vi.fn()}
            onToggleBookmark={vi.fn()}
            onMoveToTrash={vi.fn()}
            onRestoreNotebook={(id) =>
              setNbs((prev) => prev.map((n) => (n.id === id ? { ...n, deletedAt: null } : n)))
            }
            onDeletePermanently={vi.fn()}
          />
        </ThemeProvider>
      );
    }

    render(<Harness />);
    expect(screen.getByText('Cell Notes')).toBeTruthy();
    expect(screen.getByText('Algebra Notes')).toBeTruthy();
    expect(screen.queryByText('Old Seminar')).toBeNull();

    const rail = screen.getByLabelText('Library navigation');
    fireEvent.click(within(rail).getByRole('button', { name: /Bookmarks/i }));
    expect(screen.getByText('Algebra Notes')).toBeTruthy();
    expect(screen.queryByText('Cell Notes')).toBeNull();

    fireEvent.click(within(rail).getByRole('button', { name: /Trash/i }));
    expect(screen.getByText('Old Seminar')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    expect(screen.getByText('Trash is empty.')).toBeTruthy();

    fireEvent.click(within(rail).getByRole('button', { name: /Recent/i }));
    expect(screen.getByText('Old Seminar')).toBeTruthy();

    expect(document.documentElement.getAttribute('data-theme')).toBe('muji-light');
    fireEvent.click(screen.getByRole('button', { name: 'Switch to Night Desk' }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('night-desk');
  });

  it('filters notebooks by Subject folder', () => {
    render(
      <ThemeProvider>
        <DashboardView
          folders={[makeFolder()]}
          notebooks={[
            makeNotebook(NB_1, 'Cell Notes'),
            makeNotebook(NB_2, 'Algebra Notes', { folderId: null }),
          ]}
          customArtByNotebookId={{}}
          onOpenNotebook={vi.fn()}
          onNewNotebook={vi.fn()}
          onEditCover={vi.fn()}
          onToggleBookmark={vi.fn()}
          onMoveToTrash={vi.fn()}
          onRestoreNotebook={vi.fn()}
          onDeletePermanently={vi.fn()}
        />
      </ThemeProvider>,
    );

    const rail = screen.getByLabelText('Library navigation');
    fireEvent.click(within(rail).getByRole('button', { name: /^Biology/i }));
    expect(screen.getByText('Cell Notes')).toBeTruthy();
    expect(screen.queryByText('Algebra Notes')).toBeNull();
  });
});

describe('CoverStudioModal', () => {
  it('switches bindings, rejects uploaded SVG files, and saves changes', async () => {
    const onSave = vi.fn();
    render(
      <ThemeProvider>
        <CoverStudioModal
          open
          mode="edit"
          initialSpec={makeNotebook(NB_1, 'Cell Notes').coverSpec}
          onCancel={vi.fn()}
          onSave={onSave}
        />
      </ThemeProvider>,
    );

    const dialog = screen.getByRole('dialog', { name: 'Cover Studio' });
    const preview = within(dialog).getByTestId('cover-studio-preview');
    expect(preview.getAttribute('data-binding')).toBe('muji-cloth-tape');

    fireEvent.click(within(dialog).getByRole('button', { name: /Double-Ring Spiral/i }));
    expect(preview.getAttribute('data-binding')).toBe('double-ring-spiral');
    fireEvent.click(within(dialog).getByRole('button', { name: /Hardcover Linen/i }));
    expect(preview.getAttribute('data-binding')).toBe('hardcover-linen');
    fireEvent.click(within(dialog).getByRole('button', { name: /Frosted PP/i }));
    expect(preview.getAttribute('data-binding')).toBe('translucent-frosted-pp');

    const fileInput = within(dialog).getByLabelText('Upload cover artwork');
    const svgFile = new File(['<svg><script>alert(1)</script></svg>'], 'evil.svg', { type: 'image/svg+xml' });
    fireEvent.change(fileInput, { target: { files: [svgFile] } });

    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toMatch(/SVG/i);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Save Cover' }));
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('preserves typed title when changing the Subject folder dropdown', () => {
    const onSave = vi.fn();
    function Harness() {
      const [folderId, setFolderId] = React.useState<string | null>(null);
      return (
        <ThemeProvider>
          <CoverStudioModal
            open
            mode="create"
            initialSpec={{
              sizePreset: 'A4',
              binding: 'muji-cloth-tape',
              stock: 'kraft',
              colorToken: '#DFD3BE',
              spineColorToken: '#2C2A27',
              label: { title: '', position: 'middle-band', style: 'paper-label' },
              customArtAssetSha256: null,
              renderedCoverSha256: null,
            }}
            folders={[{ id: FOLDER_ID, name: 'Physics 101' }]}
            defaultFolderId={folderId}
            onFolderSelect={setFolderId}
            onCancel={vi.fn()}
            onSave={onSave}
          />
        </ThemeProvider>
      );
    }

    render(<Harness />);
    const dialog = screen.getByRole('dialog', { name: 'Cover Studio' });
    fireEvent.change(within(dialog).getByLabelText('Notebook Title'), {
      target: { value: 'My Optics Notes' },
    });
    fireEvent.change(within(dialog).getByLabelText('Subject'), {
      target: { value: FOLDER_ID },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create Notebook' }));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0]?.[0]?.label?.title).toBe('My Optics Notes');
  });
});

describe('PageOverviewGrid', () => {
  it('supports filtering, interleave page insertion, rotate, bookmark, reorder, and clean tabs', () => {
    function Harness() {
      const [pages, setPages] = React.useState<PageDescriptor[]>(makePages);
      const [tab, setTab] = React.useState<'overview' | 'study-canvas' | 'review-deck'>('overview');
      return (
        <ThemeProvider>
          <PageOverviewGrid
            notebook={makeNotebook(NB_1, 'Cell Notes', { dueReviewCount: 5 })}
            pages={pages}
            activeTab={tab}
            dueReviewCount={5}
            onTabChange={setTab}
            onBackToDashboard={vi.fn()}
            onEditCover={vi.fn()}
            onRenameNotebook={vi.fn()}
            onOpenPageInCanvas={vi.fn()}
            onUpdatePages={setPages}
          />
        </ThemeProvider>
      );
    }

    render(<Harness />);
    expect(screen.getByRole('button', { name: /Resume Page 3/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: /Bookmarked/i }));
    expect(screen.getByTestId('page-overview-grid').querySelectorAll('article').length).toBe(2);

    fireEvent.click(screen.getByRole('tab', { name: /PDF Slides/i }));
    expect(screen.getByTestId('page-overview-grid').querySelectorAll('article').length).toBe(1);

    fireEvent.click(screen.getByRole('tab', { name: /Added Notes/i }));
    expect(screen.getByTestId('page-overview-grid').querySelectorAll('article').length).toBe(2);

    fireEvent.click(screen.getByRole('tab', { name: /^All/i }));
    expect(screen.getByTestId('page-overview-grid').querySelectorAll('article').length).toBe(3);

    fireEvent.click(screen.getByRole('button', { name: 'Insert study page after page 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cornell Notes' }));
    expect(screen.getByTestId('page-overview-grid').querySelectorAll('article').length).toBe(4);

    fireEvent.click(screen.getByRole('button', { name: 'Rotate page 1' }));
    expect(screen.getByTestId('page-overview-grid').querySelectorAll('article')[0]?.textContent).toContain('90°');

    fireEvent.click(screen.getByRole('button', { name: 'Bookmark page 1' }));
    expect(screen.getByRole('tab', { name: /Bookmarked \(3\)/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Move page 2 left' }));
    const afterReorderCards = screen.getByTestId('page-overview-grid').querySelectorAll('article');
    expect(afterReorderCards[0]?.textContent).toContain('Cornell Notes');
    expect(afterReorderCards[1]?.textContent).toContain('PDF Slide 1');

    fireEvent.click(screen.getByRole('tab', { name: 'Study Canvas' }));
    expect(screen.getByRole('heading', { name: /^Study Canvas$/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: /Review Deck/i }));
    expect(screen.getByRole('heading', { name: /^Review Deck$/i })).toBeTruthy();
    expect(within(screen.getByRole('main')).getByText(/5/)).toBeTruthy();
  });
});
