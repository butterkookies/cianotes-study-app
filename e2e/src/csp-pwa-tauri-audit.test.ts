import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildContentSecurityPolicy, createApiApp, type R2Presigner } from '@cianotes/api';
import { describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');

function makeMockPresigner(): R2Presigner {
  return {
    presignUpload: async ({ userId, sha256, mimeType }) => ({
      objectKey: `tenants/${userId}/blobs/${sha256}`,
      uploadUrl: `https://r2.example.invalid/tenants/${userId}/blobs/${sha256}`,
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
      requiredHeaders: { 'content-type': mimeType },
    }),
    presignDownload: async ({ userId, sha256, mimeType }) => ({
      downloadUrl: `https://r2.example.invalid/tenants/${userId}/blobs/${sha256}`,
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
      contentType: mimeType,
    }),
  };
}

function parseSemverFloor(raw: string): [number, number, number] {
  const match = raw.match(/(\d+)\.(\d+)\.(\d+)/);
  if (!match) throw new Error(`Cannot parse semver from "${raw}"`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function isVersionAtLeast(actual: string, minimum: string): boolean {
  const a = parseSemverFloor(actual);
  const m = parseSemverFloor(minimum);
  for (let i = 0; i < 3; i++) {
    if (a[i]! !== m[i]!) return a[i]! > m[i]!;
  }
  return true;
}

describe('Phase 3 E2E — CSP, PWA precache & Tauri v2 hardening audit', () => {
  it('emits hardened CSP without unsafe-eval and strict transport/browser headers', async () => {
    const csp = buildContentSecurityPolicy();
    expect(csp).not.toMatch(/(?<!wasm-)'unsafe-eval'/);
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'self'");

    const app = createApiApp({
      resolveSession: async () => null,
      assets: { presigner: makeMockPresigner(), findUserAsset: async () => null },
      syncReviewCards: async () => ({ serverCursor: '2026-12-26T00:00:00.000Z', cards: [] }),
    });
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'self'");
    expect(res.headers.get('Content-Security-Policy')).not.toMatch(/(?<!wasm-)'unsafe-eval'/);
    expect(res.headers.get('Strict-Transport-Security')).toContain('max-age=63072000');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('Permissions-Policy')).toContain('camera=(self)');
  });

  it('generates offline-first PWA service worker precaching pdfjs worker and excluding /api/', () => {
    const distDir = path.join(REPO_ROOT, 'apps/web/dist');
    const swPath = path.join(distDir, 'sw.js');
    const manifestPath = path.join(distDir, 'manifest.webmanifest');

    expect(fs.existsSync(swPath), 'apps/web/dist/sw.js must be built before e2e audit').toBe(true);
    expect(fs.existsSync(manifestPath), 'apps/web/dist/manifest.webmanifest must exist').toBe(true);

    const sw = fs.readFileSync(swPath, 'utf8');
    expect(sw).toContain('assets/pdfjs/pdf.worker.min.mjs');
    expect(sw).toContain('/^\\/api\\//');
    expect(sw).toMatch(/NetworkOnly/);
    expect(sw).not.toMatch(/CacheFirst.*\/api\//);

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      name: string;
      icons?: Array<{ src: string; sizes: string }>;
    };
    expect(manifest.name).toContain('CiaNotes');
    expect(Array.isArray(manifest.icons) && manifest.icons.length >= 2).toBe(true);
    for (const icon of manifest.icons ?? []) {
      const iconFile = path.join(distDir, icon.src.replace(/^\//, ''));
      expect(fs.existsSync(iconFile), `Missing built PWA icon: ${icon.src}`).toBe(true);
    }
  });

  it('audits Tauri v2 desktop version floors, WebView2 flags, CSP, and banned plugins', () => {
    const cargoPath = path.join(REPO_ROOT, 'apps/desktop/src-tauri/Cargo.toml');
    const confPath = path.join(REPO_ROOT, 'apps/desktop/src-tauri/tauri.conf.json');
    const capPath = path.join(REPO_ROOT, 'apps/desktop/src-tauri/capabilities/default.json');
    const pkgPath = path.join(REPO_ROOT, 'apps/desktop/package.json');

    const cargo = fs.readFileSync(cargoPath, 'utf8');
    const tauriMatch = cargo.match(/^tauri\s*=\s*\{[^}]*version\s*=\s*"([^"]+)"/m);
    expect(tauriMatch).not.toBeNull();
    expect(isVersionAtLeast(tauriMatch![1]!, '2.11.6')).toBe(true);
    expect(cargo).not.toContain('tauri-plugin-shell');
    expect(cargo).not.toContain('tauri-plugin-fs');

    const desktopPkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const cliVer = desktopPkg.devDependencies?.['@tauri-apps/cli'] ?? '';
    expect(isVersionAtLeast(cliVer, '2.13.1')).toBe(true);
    expect(desktopPkg.dependencies?.['@tauri-apps/plugin-shell']).toBeUndefined();
    expect(desktopPkg.dependencies?.['@tauri-apps/plugin-fs']).toBeUndefined();

    const conf = JSON.parse(fs.readFileSync(confPath, 'utf8')) as {
      app: {
        windows: Array<{ additionalBrowserArgs?: string }>;
        security: { csp?: string };
      };
      build: { devUrl?: string };
    };
    const mainWin = conf.app.windows[0];
    expect(mainWin?.additionalBrowserArgs).toContain('--overscroll-history-navigation=0');
    expect(mainWin?.additionalBrowserArgs).toContain('--disable-features=msEdgeSidebarV2');
    expect(conf.app.security.csp).toBeTruthy();
    expect(conf.app.security.csp).not.toMatch(/(?<!wasm-)'unsafe-eval'/);
    expect(conf.app.security.csp).toContain("object-src 'none'");
    expect(conf.build.devUrl).toBe('http://127.0.0.1:5173');

    const cap = JSON.parse(fs.readFileSync(capPath, 'utf8')) as {
      permissions: Array<string | { identifier: string; allow?: Array<{ url?: string }> }>;
    };
    const serialized = JSON.stringify(cap);
    expect(serialized).not.toContain('shell:');
    expect(serialized).not.toContain('fs:');
    expect(serialized).not.toContain('"fs:allow');
    const openerPerm = cap.permissions.find(
      (p) => typeof p === 'object' && p.identifier === 'opener:allow-open-url',
    );
    expect(openerPerm).toBeDefined();
    if (openerPerm && typeof openerPerm === 'object') {
      expect(openerPerm.allow?.map((e) => e.url)).toEqual(['https://*', 'mailto:*']);
    }
  });
});
