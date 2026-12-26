import React, { useState } from 'react';
import { UPLOAD_LIMITS } from '@cianotes/shared-types';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Badge,
  Button,
  Divider,
  Drawer,
  Input,
  Rail,
  Select,
  SyncStatusIndicator,
  TabStrip,
  ThemeProvider,
  renderStudyMarkdown,
  sanitizeStudyHtml,
  useTheme,
} from '../index.js';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

describe('sanitizeStudyHtml', () => {
  it('strips scripts, dangerous tags, inline event handlers, styles, and javascript URLs', () => {
    const dirty = [
      '<p style="color:red" onclick="alert(1)">Hello <strong>world</strong></p>',
      '<script>alert("xss")</script>',
      '<style>body{display:none}</style>',
      '<img src="x" onerror="alert(2)" alt="pic">',
      '<svg onload="alert(3)"><foreignObject><script>alert(4)</script></foreignObject></svg>',
      '<math><mi>x</mi></math>',
      '<iframe src="https://evil.example"></iframe>',
      '<form action="/steal"><input name="pw"><button>Go</button></form>',
      '<a href="javascript:alert(5)">Bad link</a>',
      '<a href="https://example.edu/notes">Good link</a>',
    ].join('\n');

    const clean = sanitizeStudyHtml(dirty);
    const container = document.createElement('div');
    container.innerHTML = clean;

    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('style')).toBeNull();
    expect(container.querySelector('svg')).toBeNull();
    expect(container.querySelector('foreignobject')).toBeNull();
    expect(container.querySelector('math')).toBeNull();
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.querySelector('form')).toBeNull();
    expect(container.querySelector('input')).toBeNull();
    expect(container.querySelector('button')).toBeNull();

    const p = container.querySelector('p');
    expect(p?.getAttribute('style')).toBeNull();
    expect(p?.getAttribute('onclick')).toBeNull();
    expect(p?.textContent).toContain('Hello');
    expect(p?.querySelector('strong')?.textContent).toBe('world');

    const img = container.querySelector('img');
    expect(img?.getAttribute('onerror')).toBeNull();

    const links = Array.from(container.querySelectorAll('a'));
    const badHref = links.find((a) => a.textContent === 'Bad link')?.getAttribute('href');
    expect(badHref ?? '').not.toMatch(/javascript:/i);
    const goodHref = links.find((a) => a.textContent === 'Good link')?.getAttribute('href');
    expect(goodHref).toBe('https://example.edu/notes');
  });
});

describe('renderStudyMarkdown', () => {
  it('enforces the 64 KB UTF-8 cap from UPLOAD_LIMITS.markdownMaxBytes', () => {
    const oversized = 'a'.repeat(UPLOAD_LIMITS.markdownMaxBytes + 1);
    expect(() => renderStudyMarkdown(oversized)).toThrow(/byte limit/i);

    const multibyteOversized = 'é'.repeat(UPLOAD_LIMITS.markdownMaxBytes / 2 + 1);
    expect(() => renderStudyMarkdown(multibyteOversized)).toThrow(/byte limit/i);
  });

  it('renders headings, lists, and safe non-input task checkboxes', () => {
    const md = [
      '# Lecture 07 Summary',
      '',
      '- Mitosis',
      '- [x] Review interphase',
      '- [ ] Memorize checkpoints',
    ].join('\n');

    const html = renderStudyMarkdown(md);
    const container = document.createElement('div');
    container.innerHTML = html;

    expect(container.querySelector('h1')?.textContent).toBe('Lecture 07 Summary');
    expect(container.querySelectorAll('li').length).toBe(3);
    expect(container.querySelector('input')).toBeNull();

    const checkboxes = container.querySelectorAll('[role="checkbox"]');
    expect(checkboxes.length).toBe(2);
    expect(checkboxes[0]?.getAttribute('aria-checked')).toBe('true');
    expect(checkboxes[1]?.getAttribute('aria-checked')).toBe('false');
  });

  it('renders inline and display KaTeX HTML spans safely with trust: false and strips style attrs', () => {
    const md = [
      'Inline energy $E = mc^2$ and cost \\$20.',
      '',
      '$$',
      '\\int_0^1 x^2 \\, dx = \\frac{1}{3}',
      '$$',
      '',
      'Untrusted LaTeX: $\\href{javascript:alert(1)}{click}$',
      '',
      'Code span keeps dollars: `$x + y$`',
    ].join('\n');

    const html = renderStudyMarkdown(md);
    const container = document.createElement('div');
    container.innerHTML = html;

    // Safe KaTeX spans survived sanitizeStudyHtml
    const katexSpans = container.querySelectorAll('span.katex');
    expect(katexSpans.length).toBeGreaterThanOrEqual(2);
    expect(container.querySelector('.cia-math-inline .katex')).not.toBeNull();
    expect(container.querySelector('.cia-math-display .katex')).not.toBeNull();

    // Forbidden tags/attributes stripped
    expect(container.querySelector('math')).toBeNull();
    expect(container.querySelector('svg')).toBeNull();
    expect(container.querySelector('[style]')).toBeNull();

    // trust: false prevented javascript href inside KaTeX
    expect(container.querySelector('a[href^="javascript:"]')).toBeNull();

    // Literal code span preserved without KaTeX rendering
    expect(container.querySelector('code')?.textContent).toBe('$x + y$');
    // Escaped dollar remained literal
    expect(container.textContent).toContain('$20');
  });

  it('strips embedded XSS payloads inside markdown', () => {
    const md = [
      'Safe text',
      '<script>alert(1)</script>',
      '<img src="x" onerror="alert(2)">',
      '<svg onload="alert(3)"></svg>',
      '[bad](javascript:alert(4))',
    ].join('\n');

    const html = renderStudyMarkdown(md);
    const container = document.createElement('div');
    container.innerHTML = html;

    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('svg')).toBeNull();
    expect(container.querySelector('img')?.getAttribute('onerror')).toBeNull();
    const badLink = container.querySelector('a');
    expect(badLink?.getAttribute('href') ?? '').not.toMatch(/javascript:/i);
    expect(container.textContent).toContain('Safe text');
  });
});

describe('ThemeProvider and primitives', () => {
  it('toggles between muji-light and night-desk themes', () => {
    function Harness() {
      const { theme, toggleTheme } = useTheme();
      const [activeTab, setActiveTab] = useState<'a' | 'b'>('a');
      const [drawerOpen, setDrawerOpen] = useState(false);

      return (
        <div>
          <Rail side="top" as="header">
            <span data-testid="theme-label">{theme}</span>
            <Button variant="primary" onClick={toggleTheme}>
              Toggle Theme
            </Button>
            <Button onClick={() => setDrawerOpen(true)}>Open Drawer</Button>
            <SyncStatusIndicator status="offline" />
          </Rail>
          <TabStrip
            ariaLabel="Demo tabs"
            activeId={activeTab}
            onChange={setActiveTab}
            tabs={[
              { id: 'a', label: 'All', count: 12 },
              { id: 'b', label: 'Bookmarked', count: 3 },
            ]}
          />
          <Badge variant="crimson" tabular>
            12
          </Badge>
          <Input aria-label="Search notes" placeholder="Search" />
          <Select aria-label="Stock" defaultValue="kraft">
            <option value="kraft">Kraft</option>
          </Select>
          <Divider />
          <Drawer open={drawerOpen} onClose={() => setDrawerOpen(false)} title="Inspector">
            <p>Drawer content</p>
          </Drawer>
        </div>
      );
    }

    render(
      <ThemeProvider>
        <Harness />
      </ThemeProvider>,
    );

    expect(document.documentElement.getAttribute('data-theme')).toBe('muji-light');
    expect(screen.getByTestId('theme-label').textContent).toBe('muji-light');
    expect(screen.getByText('Offline · Saved locally')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Toggle Theme' }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('night-desk');
    expect(screen.getByTestId('theme-label').textContent).toBe('night-desk');

    const bookmarkedTab = screen.getByRole('tab', { name: /Bookmarked/i });
    fireEvent.click(bookmarkedTab);
    expect(bookmarkedTab.getAttribute('aria-selected')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Open Drawer' }));
    expect(screen.getByRole('dialog', { name: 'Inspector' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Inspector' })).toBeNull();
  });

  it('calls onChange in TabStrip and renders all SyncStatusIndicator states', () => {
    const onChange = vi.fn();
    render(
      <ThemeProvider>
        <TabStrip
          tabs={[
            { id: 'overview', label: 'Overview' },
            { id: 'canvas', label: 'Study Canvas' },
          ]}
          activeId="overview"
          onChange={onChange}
        />
        <SyncStatusIndicator status="saved" />
        <SyncStatusIndicator status="syncing" />
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Study Canvas' }));
    expect(onChange).toHaveBeenCalledWith('canvas');
    expect(screen.getByText('Saved')).toBeTruthy();
    expect(screen.getByText('Syncing')).toBeTruthy();
  });
});
