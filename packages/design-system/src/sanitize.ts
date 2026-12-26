import { UPLOAD_LIMITS } from '@cianotes/shared-types';
import DOMPurify from 'dompurify';
import katex from 'katex';
import { Marked, type Tokens } from 'marked';

const FORBID_TAGS = [
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'form',
  'input',
  'button',
  'foreignObject',
  'svg',
  'math',
] as const;

const FORBID_ATTR = ['onerror', 'onload', 'onclick', 'onmouseover', 'style'] as const;

const textEncoder = new TextEncoder();

/**
 * Centralized DOMPurify sanitizer for study HTML, Markdown output, and AI responses.
 * Always runs with IN_PLACE: false and ALLOW_UNKNOWN_PROTOCOLS: false.
 */
export function sanitizeStudyHtml(rawHtml: string): string {
  return String(
    DOMPurify.sanitize(rawHtml, {
      USE_PROFILES: { html: true },
      FORBID_TAGS: [...FORBID_TAGS],
      FORBID_ATTR: [...FORBID_ATTR],
      ALLOW_UNKNOWN_PROTOCOLS: false,
      IN_PLACE: false,
    }),
  );
}

interface PlaceholderToken {
  readonly token: string;
  readonly value: string;
  readonly display?: boolean;
}

function makeUniqueNonce(source: string): string {
  let nonce = '7Q9Z';
  while (source.includes(nonce)) {
    nonce += 'X';
  }
  return nonce;
}

function renderKatexSafe(expr: string, displayMode: boolean): string {
  const rendered = katex.renderToString(expr.trim(), {
    trust: false,
    throwOnError: false,
    maxSize: 10,
    maxExpand: 1000,
    output: 'html',
    displayMode,
  });

  if (displayMode) {
    return `<div class="cia-math-display" data-math-display="true">${rendered}</div>`;
  }
  return `<span class="cia-math-inline" data-math-inline="true">${rendered}</span>`;
}

function extractMathOutsideCode(
  markdown: string,
  nonce: string,
): { processed: string; mathTokens: PlaceholderToken[]; codeTokens: PlaceholderToken[] } {
  const codeTokens: PlaceholderToken[] = [];
  const mathTokens: PlaceholderToken[] = [];

  const pushCode = (raw: string): string => {
    const token = `XCIACODE${nonce}I${codeTokens.length}X`;
    codeTokens.push({ token, value: raw });
    return token;
  };

  const pushMath = (expr: string, display: boolean): string => {
    const token = `XCIAMATH${nonce}I${mathTokens.length}X`;
    mathTokens.push({ token, value: renderKatexSafe(expr, display), display });
    return token;
  };

  // 1. Temporarily mask fenced code blocks and inline code spans so `$` inside code is untouched.
  let out = '';
  let i = 0;
  const len = markdown.length;

  while (i < len) {
    const ch = markdown[i];

    // Fenced code blocks at line start (``` or ~~~)
    if (
      (i === 0 || markdown[i - 1] === '\n') &&
      (markdown.startsWith('```', i) || markdown.startsWith('~~~', i))
    ) {
      const fence = markdown.slice(i, i + 3);
      const closeIdx = markdown.indexOf(`\n${fence}`, i + 3);
      if (closeIdx !== -1) {
        const lineEnd = markdown.indexOf('\n', closeIdx + 4);
        const end = lineEnd === -1 ? len : lineEnd;
        out += pushCode(markdown.slice(i, end));
        i = end;
        continue;
      }
      out += pushCode(markdown.slice(i));
      break;
    }

    // Inline code spans (`...`)
    if (ch === '`') {
      let tickCount = 0;
      while (markdown[i + tickCount] === '`') {
        tickCount += 1;
      }
      const ticks = markdown.slice(i, i + tickCount);
      let search = i + tickCount;
      let found = -1;
      while (search < len) {
        const next = markdown.indexOf(ticks, search);
        if (next === -1) break;
        if (markdown[next + tickCount] !== '`' && markdown[next - 1] !== '`') {
          found = next;
          break;
        }
        search = next + 1;
      }
      if (found !== -1) {
        const end = found + tickCount;
        out += pushCode(markdown.slice(i, end));
        i = end;
        continue;
      }
      out += ticks;
      i += tickCount;
      continue;
    }

    // Escaped dollar sign
    if (ch === '\\' && markdown[i + 1] === '$') {
      out += '\\$';
      i += 2;
      continue;
    }

    // Display math: $$...$$
    if (ch === '$' && markdown[i + 1] === '$') {
      let close = i + 2;
      let found = -1;
      while (close < len - 1) {
        if (markdown[close] === '\\' && markdown[close + 1] === '$') {
          close += 2;
          continue;
        }
        if (markdown[close] === '$' && markdown[close + 1] === '$') {
          found = close;
          break;
        }
        close += 1;
      }
      if (found !== -1 && found > i + 2) {
        const expr = markdown.slice(i + 2, found);
        if (expr.trim().length > 0) {
          out += pushMath(expr, true);
          i = found + 2;
          continue;
        }
      }
      out += '$$';
      i += 2;
      continue;
    }

    // Inline math: $...$ (non-empty, not flanked by whitespace inside, closing not followed by digit)
    if (ch === '$') {
      const nextCh = markdown[i + 1];
      if (nextCh !== undefined && nextCh !== '$' && !/\s/.test(nextCh)) {
        let close = i + 1;
        let found = -1;
        while (close < len) {
          const cur = markdown[close];
          if (cur === '\\' && markdown[close + 1] === '$') {
            close += 2;
            continue;
          }
          // Disallow blank lines inside inline math
          if (cur === '\n' && markdown[close + 1] === '\n') {
            break;
          }
          if (cur === '$') {
            const prevCh = markdown[close - 1] ?? '';
            const afterCh = markdown[close + 1];
            if (!/\s/.test(prevCh) && (afterCh === undefined || !/[0-9]/.test(afterCh))) {
              found = close;
            }
            break;
          }
          close += 1;
        }
        if (found !== -1) {
          const expr = markdown.slice(i + 1, found);
          if (expr.trim().length > 0) {
            out += pushMath(expr, false);
            i = found + 1;
            continue;
          }
        }
      }
      out += '$';
      i += 1;
      continue;
    }

    out += ch ?? '';
    i += 1;
  }

  // Restore code blocks/spans verbatim before marked parses markdown.
  for (const entry of codeTokens) {
    out = out.replace(entry.token, () => entry.value);
  }

  return { processed: out, mathTokens, codeTokens };
}

function createStudyMarked(): Marked {
  const instance = new Marked({
    gfm: true,
    breaks: false,
  });

  instance.use({
    renderer: {
      // Emit safe rectilinear non-input checkbox markup so FORBID_TAGS=['input'] preserves task lists.
      checkbox({ checked }: Tokens.Checkbox): string {
        const cls = checked ? 'cia-md-checkbox is-checked' : 'cia-md-checkbox';
        const state = checked ? 'true' : 'false';
        const mark = checked ? '&#x2713;' : '&nbsp;';
        return `<span class="${cls}" role="checkbox" aria-checked="${state}" data-checked="${state}">${mark}</span> `;
      },
    },
  });

  return instance;
}

const studyMarked = createStudyMarked();

/**
 * Safely renders study Markdown + LaTeX math into sanitized HTML.
 * - Enforces UPLOAD_LIMITS.markdownMaxBytes (64 KB UTF-8 cap)
 * - Renders $$...$$ and $...$ via KaTeX with { trust: false, throwOnError: false, maxSize: 10, maxExpand: 1000, output: 'html' }
 * - Parses GFM Markdown (replacing <input type="checkbox"> with safe <span> checkboxes)
 * - Pipes 100% of final output through sanitizeStudyHtml()
 */
export function renderStudyMarkdown(markdown: string): string {
  const byteLength = textEncoder.encode(markdown).byteLength;
  if (byteLength > UPLOAD_LIMITS.markdownMaxBytes) {
    throw new Error(
      `Markdown exceeds ${UPLOAD_LIMITS.markdownMaxBytes} byte limit (received ${byteLength} bytes)`,
    );
  }

  const nonce = makeUniqueNonce(markdown);
  const { processed, mathTokens } = extractMathOutsideCode(markdown, nonce);

  let html = String(studyMarked.parse(processed, { async: false }));

  for (const entry of mathTokens) {
    if (entry.display) {
      html = html.replace(`<p>${entry.token}</p>`, () => entry.value);
    }
    html = html.replace(entry.token, () => entry.value);
  }

  return sanitizeStudyHtml(html);
}
