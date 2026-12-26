import React from 'react';
import { UPLOAD_LIMITS } from '@cianotes/shared-types';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Phase1Shell } from '../../Phase1Shell.js';
import { validateCoverImageBytes } from '../cover-studio/coverCompositor.js';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

describe('validateCoverImageBytes', () => {
  it('accepts valid PNG, JPEG, and WebP magic bytes', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const webp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);

    expect(validateCoverImageBytes(png)).toEqual({
      ok: true,
      mimeType: 'image/png',
      byteSize: png.byteLength,
    });
    expect(validateCoverImageBytes(jpg)).toEqual({
      ok: true,
      mimeType: 'image/jpeg',
      byteSize: jpg.byteLength,
    });
    expect(validateCoverImageBytes(webp)).toEqual({
      ok: true,
      mimeType: 'image/webp',
      byteSize: webp.byteLength,
    });
  });

  it('rejects raw SVG, XML, HTML, PDF, empty files, and oversized payloads', () => {
    const enc = new TextEncoder();

    expect(validateCoverImageBytes(new Uint8Array()).ok).toBe(false);
    expect(validateCoverImageBytes(enc.encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')).ok).toBe(false);
    expect(validateCoverImageBytes(enc.encode('<?xml version="1.0"?><svg></svg>')).ok).toBe(false);
    expect(validateCoverImageBytes(enc.encode('<!DOCTYPE html><html><script>alert(1)</script></html>')).ok).toBe(false);
    expect(validateCoverImageBytes(enc.encode('%PDF-1.7\n...')).ok).toBe(false);
    expect(validateCoverImageBytes(enc.encode('not an image')).ok).toBe(false);

    const huge = new Uint8Array(UPLOAD_LIMITS.rasterMaxBytes + 1);
    expect(validateCoverImageBytes(huge).ok).toBe(false);
  });
});

describe('DashboardView & Theme Toggle', () => {
  it('switches Quick Views, restores trashed notebook, and toggles Night Desk', () => {
    render(<Phase1Shell />);

    // Recent shows 3 active demo notebooks (HIST 112 starts in Trash)
    expect(screen.getByText('BIO 204 Cell Biology')).toBeTruthy();
    expect(screen.getByText('MATH 301 Linear Algebra')).toBeTruthy();
    expect(screen.getByText('CHEM 210 Organic Chemistry')).toBeTruthy();
    expect(screen.queryByText('HIST 112 Seminar Readings')).toBeNull();

    const rail = screen.getByLabelText('Library navigation');

    // Bookmarks view shows only MATH 301 initially
    fireEvent.click(within(rail).getByRole('button', { name: /Bookmarks/i }));
    expect(screen.getByText('MATH 301 Linear Algebra')).toBeTruthy();
    expect(screen.queryByText('BIO 204 Cell Biology')).toBeNull();

    // Trash view shows HIST 112 and restores it
    fireEvent.click(within(rail).getByRole('button', { name: /Trash/i }));
    expect(screen.getByText('HIST 112 Seminar Readings')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    expect(screen.getByText('Trash is empty.')).toBeTruthy();

    // Recent now includes restored HIST 112
    fireEvent.click(within(rail).getByRole('button', { name: /Recent/i }));
    expect(screen.getByText('HIST 112 Seminar Readings')).toBeTruthy();

    // Theme toggles to night-desk
    expect(document.documentElement.getAttribute('data-theme')).toBe('muji-light');
    fireEvent.click(screen.getByRole('button', { name: 'Switch to Night Desk' }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('night-desk');
  });

  it('filters notebooks by nested Subject folder', () => {
    render(<Phase1Shell />);

    const rail = screen.getByLabelText('Library navigation');
    fireEvent.click(within(rail).getByRole('button', { name: /BIO 204/i }));
    expect(screen.getByText('BIO 204 Cell Biology')).toBeTruthy();
    expect(screen.queryByText('MATH 301 Linear Algebra')).toBeNull();
  });
});

describe('CoverStudioModal', () => {
  it('switches bindings, rejects uploaded SVG files, and saves changes', async () => {
    render(<Phase1Shell />);

    const bioCard = screen.getByTestId('notebook-card-30000000-0000-4000-8000-000000000001');
    fireEvent.click(within(bioCard).getByRole('button', { name: 'Edit Cover' }));

    const dialog = screen.getByRole('dialog', { name: 'Cover Studio' });
    const preview = within(dialog).getByTestId('cover-studio-preview');
    expect(preview.getAttribute('data-binding')).toBe('muji-cloth-tape');

    fireEvent.click(within(dialog).getByRole('button', { name: /Double-Ring Spiral/i }));
    expect(preview.getAttribute('data-binding')).toBe('double-ring-spiral');

    fireEvent.click(within(dialog).getByRole('button', { name: /Hardcover Linen/i }));
    expect(preview.getAttribute('data-binding')).toBe('hardcover-linen');

    fireEvent.click(within(dialog).getByRole('button', { name: /Frosted PP/i }));
    expect(preview.getAttribute('data-binding')).toBe('translucent-frosted-pp');

    // Attempt SVG upload — must be rejected inline
    const fileInput = within(dialog).getByLabelText('Upload cover artwork');
    const svgFile = new File(['<svg><script>alert(1)</script></svg>'], 'evil.svg', {
      type: 'image/svg+xml',
    });
    fireEvent.change(fileInput, { target: { files: [svgFile] } });

    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toMatch(/SVG/i);

    // Save cover and close modal
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save Cover' }));
    expect(screen.queryByRole('dialog', { name: 'Cover Studio' })).toBeNull();
  });
});

describe('PageOverviewGrid', () => {
  it('supports filtering, interleave page insertion, rotate, bookmark, reorder, and Wave B tabs', () => {
    render(<Phase1Shell />);

    // Open BIO 204 Cell Biology (starts with 8 pages, lastOpenedPageId = page 3)
    fireEvent.click(screen.getByRole('button', { name: 'Open BIO 204 Cell Biology' }));
    expect(screen.getByRole('button', { name: /Resume Page 3/i })).toBeTruthy();

    // Filter strip checks
    fireEvent.click(screen.getByRole('tab', { name: /Bookmarked/i }));
    expect(screen.getByTestId('page-overview-grid').querySelectorAll('article').length).toBe(2);

    fireEvent.click(screen.getByRole('tab', { name: /PDF Slides/i }));
    expect(screen.getByTestId('page-overview-grid').querySelectorAll('article').length).toBe(5);

    fireEvent.click(screen.getByRole('tab', { name: /Added Notes/i }));
    expect(screen.getByTestId('page-overview-grid').querySelectorAll('article').length).toBe(3);

    fireEvent.click(screen.getByRole('tab', { name: /^All/i }));
    expect(screen.getByTestId('page-overview-grid').querySelectorAll('article').length).toBe(8);

    // Interleave a Cornell Notes page after page 1
    fireEvent.click(screen.getByRole('button', { name: 'Insert study page after page 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cornell Notes' }));
    expect(screen.getByTestId('page-overview-grid').querySelectorAll('article').length).toBe(9);

    // Rotate page 1 (PDF Slide) -> shows 90°
    fireEvent.click(screen.getByRole('button', { name: 'Rotate page 1' }));
    const firstCard = screen.getByTestId('page-overview-grid').querySelectorAll('article')[0];
    expect(firstCard?.textContent).toContain('90°');

    // Bookmark page 1 -> Bookmarked tab count increases from 2 to 3
    fireEvent.click(screen.getByRole('button', { name: 'Bookmark page 1' }));
    expect(screen.getByRole('tab', { name: /Bookmarked \(3\)/i })).toBeTruthy();

    // Reorder: move page 2 (newly inserted Cornell Notes) left before page 1 (PDF Slide 1)
    fireEvent.click(screen.getByRole('button', { name: 'Move page 2 left' }));
    const afterReorderCards = screen.getByTestId('page-overview-grid').querySelectorAll('article');
    expect(afterReorderCards[0]?.textContent).toContain('Cornell Notes');
    expect(afterReorderCards[1]?.textContent).toContain('PDF Slide 1');

    // Study Canvas & Review Deck placeholders
    fireEvent.click(screen.getByRole('tab', { name: 'Study Canvas' }));
    expect(screen.getByRole('heading', { name: /Study Canvas — Phase 2 Wave B/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: /Review Deck/i }));
    expect(screen.getByRole('heading', { name: /Review Deck — Phase 2 Wave B/i })).toBeTruthy();
    expect(within(screen.getByRole('main')).getByText(/12/)).toBeTruthy();
  });
});
