import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkAntiSlopSource,
  checkBannedDependencies,
  checkCveVersionPins,
  checkSecretViteVars,
  checkSecurityBoundaries,
  runAllGates,
} from './ci-security-gates.js';

describe('ci-security-gates', () => {
  it('Gate 1: blocks banned packages while allowing @cantoo/pdf-lib', () => {
    const clean = checkBannedDependencies(
      [
        {
          path: 'packages/pdf-engine/package.json',
          json: { dependencies: { '@cantoo/pdf-lib': '^2.11.1', 'pdfjs-dist': '^6.5.438' } },
        },
      ],
      {
        path: 'pnpm-lock.yaml',
        content: [
          'packages:',
          "  '@cantoo/pdf-lib@2.11.1':",
          '    resolution: {integrity: sha512-abc}',
        ].join('\n'),
      },
    );
    expect(clean).toEqual([]);

    const dirty = checkBannedDependencies(
      [
        {
          path: 'apps/web/package.json',
          json: {
            dependencies: {
              tldraw: '^3.0.0',
              '@excalidraw/excalidraw': '^0.18.1',
              'pdf-lib': '^1.17.1',
              '@google/generative-ai': '^0.21.0',
              '@embedpdf/core': '^1.0.0',
            },
          },
        },
      ],
      {
        path: 'pnpm-lock.yaml',
        content: [
          'packages:',
          "  'y-indexeddb@9.0.12':",
          '    resolution: {integrity: sha512-xyz}',
          "  'pdf-lib@1.17.1':",
          '    resolution: {integrity: sha512-old}',
        ].join('\n'),
      },
      [
        {
          path: 'apps/desktop/src-tauri/Cargo.toml',
          content: '[dependencies]\ntauri-plugin-shell = "2"\n',
        },
      ],
    );
    expect(dirty.length).toBeGreaterThanOrEqual(8);
    expect(dirty.some((v) => v.message.includes('pdf-lib'))).toBe(true);
    expect(dirty.some((v) => v.message.includes('tldraw'))).toBe(true);
    expect(dirty.some((v) => v.message.includes('y-indexeddb'))).toBe(true);
    expect(dirty.some((v) => v.message.includes('tauri-plugin-shell'))).toBe(true);
  });

  it('Gate 2: enforces CVE minimum and max-major version pins', () => {
    const clean = checkCveVersionPins(
      [
        {
          path: 'apps/api/package.json',
          json: {
            dependencies: {
              hono: '^5.0.6',
              'better-auth': '^1.7.32',
              'drizzle-orm': '^0.45.4',
              yjs: '^13.6.33',
              '@google/genai': '^3.12.0',
            },
          },
        },
      ],
      {
        path: 'pnpm-lock.yaml',
        content: [
          'packages:',
          "  'pdfjs-dist@6.5.438':",
          '    resolution: {}',
          "  'nanoid@6.0.2':",
          '    resolution: {}',
        ].join('\n'),
      },
    );
    expect(clean).toEqual([]);

    const dirty = checkCveVersionPins([
      {
        path: 'apps/api/package.json',
        json: {
          dependencies: {
            'pdfjs-dist': '^6.2.100',
            'better-auth': '^1.8.0-beta.1',
            'drizzle-orm': '^1.0.0-rc.1',
            yjs: '^14.0.0-rc.2',
            marked: '^18.0.0',
          },
        },
      },
    ]);
    expect(dirty).toHaveLength(5);
  });

  it('Gate 3: catches secret VITE_ environment variable leaks', () => {
    const clean = checkSecretViteVars([
      { path: 'apps/web/src/env.ts', content: 'export const apiUrl = import.meta.env.VITE_API_URL;\n' },
      { path: 'apps/web/src/env.test.ts', content: 'const x = "VITE_GEMINI_API_KEY";\n' },
    ]);
    expect(clean).toEqual([]);

    const dirty = checkSecretViteVars([
      { path: '.env.example', content: 'VITE_GEMINI_API_KEY=nope\nVITE_R2_SECRET_KEY=nope\n' },
    ]);
    expect(dirty).toHaveLength(2);
  });

  it('Gate 4: enforces anti-slop UI constraints while allowing marked ink dots', () => {
    const clean = checkAntiSlopSource([
      {
        path: 'packages/design-system/src/pen.css',
        content: '.btn { border-radius: 3px; }\n.ink-dot { width: 6px; height: 6px; border-radius: 50%; /* cia-allow-ink-dot */ }\n',
      },
    ]);
    expect(clean).toEqual([]);

    const dirty = checkAntiSlopSource([
      {
        path: 'apps/web/src/Button.tsx',
        content: [
          'import { Sparkles } from "lucide-react";',
          'export const Btn = () => <button className="rounded-full backdrop-blur">AI \u2728</button>;',
          '.avatar { border-radius: 50%; }',
          '.pill { border-radius: 9999px; }',
          '.glass { backdrop-filter: blur(12px); }',
        ].join('\n'),
      },
    ]);
    expect(dirty.length).toBeGreaterThanOrEqual(6);
  });

  it('Gate 5: enforces renderer, AI proxy, and PDF worker security boundaries', () => {
    const clean = checkSecurityBoundaries([
      { path: 'apps/api/src/ai.ts', content: "import { GoogleGenAI } from '@google/genai';\n" },
      { path: 'packages/pdf-engine/src/pdf-export.worker.ts', content: "import { PDFDocument } from '@cantoo/pdf-lib';\n" },
      { path: 'packages/pdf-engine/src/load.ts', content: 'getDocument({ isEvalSupported: false, enableXfa: false });\n' },
    ]);
    expect(clean).toEqual([]);

    const dirty = checkSecurityBoundaries([
      { path: 'apps/web/src/ai.ts', content: "import { GoogleGenAI } from '@google/genai';\n" },
      { path: 'apps/api/src/export.ts', content: "import { PDFDocument } from '@cantoo/pdf-lib';\n" },
      { path: 'apps/web/src/csp.ts', content: "const csp = \"script-src 'self' 'unsafe-eval'\";\n" },
      { path: 'packages/pdf-engine/src/bad.ts', content: 'const opts = { isEvalSupported: true, enableXfa: true };\n' },
      { path: 'packages/design-system/src/md.ts', content: 'katex.renderToString(x, { trust: true }); DOMPurify.sanitize(x, { IN_PLACE: true });\n' },
    ]);
    expect(dirty).toHaveLength(7);
  });

  it('Gate 6: fails when required artifacts are missing and ignores docs', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cianotes-gates-'));
    try {
      fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: 'test' }));
      fs.mkdirSync(path.join(tmp, 'packages'), { recursive: true });
      fs.mkdirSync(path.join(tmp, 'apps'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'AGENTS.md'), 'rounded-full tldraw');
      const res = runAllGates(tmp);
      expect(res.ok).toBe(false);
      expect(res.violations.filter((v) => v.gate === 'required-artifacts')).toHaveLength(2);
      expect(res.violations.some((v) => v.file === 'AGENTS.md')).toBe(false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('Gate 7: enforces Tauri v2 desktop and Vite PWA security invariants', async () => {
    const { checkPackagingSecurity } = await import('./ci-security-gates.js');

    const clean = checkPackagingSecurity({
      cargoToml: {
        path: 'apps/desktop/src-tauri/Cargo.toml',
        content: '[dependencies]\ntauri = { version = ">=2.11.6, <3", features = [] }\ntauri-plugin-opener = "2"\n',
      },
      capabilitiesJson: {
        path: 'apps/desktop/src-tauri/capabilities/default.json',
        content: JSON.stringify({
          permissions: [
            'core:default',
            { identifier: 'opener:allow-open-url', allow: [{ url: 'https://*' }, { url: 'mailto:*' }] },
          ],
        }),
      },
      tauriConf: {
        path: 'apps/desktop/src-tauri/tauri.conf.json',
        content: JSON.stringify({
          app: {
            security: { csp: "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'" },
            windows: [{ additionalBrowserArgs: '--overscroll-history-navigation=0' }],
          },
        }),
      },
      viteConfig: {
        path: 'apps/web/vite.config.ts',
        content:
          "server: { host: '127.0.0.1' }, workbox: { navigateFallbackDenylist: [/^\\/api\\//], runtimeCaching: [{ urlPattern: /^\\/api\\//, handler: 'NetworkOnly' }] }",
      },
    });
    expect(clean).toEqual([]);

    const dirty = checkPackagingSecurity({
      cargoToml: {
        path: 'apps/desktop/src-tauri/Cargo.toml',
        content: '[dependencies]\ntauri = "2.10.0"\ntauri-plugin-fs = "2"\n',
      },
      capabilitiesJson: {
        path: 'apps/desktop/src-tauri/capabilities/default.json',
        content: JSON.stringify({
          permissions: [
            'shell:allow-execute',
            'fs:allow-read',
            { identifier: 'opener:allow-open-url', allow: [{ url: 'file://*' }] },
          ],
        }),
      },
      tauriConf: {
        path: 'apps/desktop/src-tauri/tauri.conf.json',
        content: JSON.stringify({
          app: {
            security: { csp: "script-src 'self' 'unsafe-eval'" },
            windows: [{}],
          },
        }),
      },
      viteConfig: {
        path: 'apps/web/vite.config.ts',
        content: "server: { host: '0.0.0.0' }, runtimeCaching: [{ urlPattern: /^\\/api\\//, handler: 'CacheFirst' }]",
      },
    });
    expect(dirty.length).toBeGreaterThanOrEqual(8);
  });
});
