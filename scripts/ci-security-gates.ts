import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export type GateName =
  | 'banned-deps'
  | 'cve-pins'
  | 'secret-vite-vars'
  | 'anti-slop-ui'
  | 'security-boundaries'
  | 'packaging-security'
  | 'required-artifacts';

export interface GateViolation {
  gate: GateName;
  file: string;
  line?: number;
  message: string;
}

export interface FileEntry {
  path: string;
  content: string;
}

export interface PackageJsonEntry {
  path: string;
  json: {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
  };
}

export interface CvePinRule {
  min: string;
  maxExclusive?: string;
  noPrerelease?: boolean;
  reason: string;
}

export const BANNED_EXACT_PACKAGES = new Set<string>([
  'tldraw',
  '@excalidraw/excalidraw',
  '@excalidraw/sloppy',
  'roughjs',
  'mupdf',
  'mupdf.js',
  'pdfme',
  '@pdfme/pdf-lib',
  'pdf-lib', // Dormant Hopding/pdf-lib; @cantoo/pdf-lib is allowed.
  'react-pdf',
  'y-indexeddb',
  'tauri-plugin-shell',
  '@tauri-apps/plugin-shell',
  '@google/generative-ai',
  '@better-auth/electron',
  '@better-auth/sso',
]);

export const BANNED_PREFIX_PACKAGES: readonly string[] = [
  '@tldraw/',
  '@embedpdf/',
  '@affine/',
  '@blocksuite/',
];

export const CVE_PIN_RULES: Record<string, CvePinRule> = {
  'perfect-freehand': { min: '1.2.3', reason: 'BOM baseline pin' },
  rbush: { min: '4.0.1', reason: 'BOM baseline pin' },
  'twgl.js': { min: '5.5.4', reason: 'BOM baseline pin' },
  'fractional-indexing': { min: '3.2.0', reason: 'BOM baseline pin' },
  '@excalidraw/math': { min: '0.18.0', reason: 'BOM baseline pin' },
  '@excalidraw/laser-pointer': { min: '1.3.1', reason: 'BOM baseline pin' },
  'gifuct-js': { min: '2.1.2', reason: 'BOM baseline pin' },
  nanoid: { min: '5.1.11', reason: 'CVE-2026-73086 floor' },
  marked: { min: '18.4.1', reason: 'CVE-2026-41680 floor' },
  dompurify: { min: '3.5.1', reason: 'CVE-2026-144292 floor' },
  katex: { min: '0.19.1', reason: 'CVE-2026-103923 floor' },
  'pdfjs-dist': { min: '6.5.438', reason: 'CVE-2024-4367 & CVE-2026-16633 floor' },
  '@cantoo/pdf-lib': { min: '2.11.0', reason: 'Active maintained pdf-lib fork floor' },
  fontkit: { min: '2.0.4', reason: 'BOM baseline pin' },
  yjs: {
    min: '13.6.27',
    maxExclusive: '14.0.0',
    noPrerelease: true,
    reason: 'Stable Yjs 13.6.x only (no v14 RC)',
  },
  'y-protocols': { min: '1.0.6', reason: 'BOM baseline pin' },
  lib0: { min: '0.2.99', reason: 'BOM baseline pin' },
  dexie: { min: '4.4.7', reason: 'BOM baseline pin' },
  'dexie-react-hooks': { min: '4.2.0', reason: 'BOM baseline pin' },
  '@hocuspocus/server': { min: '2.15.0', reason: 'BOM baseline pin' },
  '@hocuspocus/provider': { min: '2.15.0', reason: 'BOM baseline pin' },
  hono: { min: '5.0.1', reason: 'GHSA-586x-c76g-h528 & GHSA-39q9-qp46-w8xg floor' },
  'better-auth': {
    min: '1.7.30',
    maxExclusive: '1.8.0',
    noPrerelease: true,
    reason: 'CVE-2026-114607 & GHSA-fvxx-76fc-893x floor (no 1.8 beta)',
  },
  'drizzle-orm': {
    min: '0.45.4',
    maxExclusive: '1.0.0',
    noPrerelease: true,
    reason: 'CVE-2026-39356 floor (no 1.0 RC)',
  },
  pg: { min: '8.16.0', reason: 'BOM baseline pin' },
  zod: { min: '3.24.0', reason: 'BOM baseline pin' },
  '@google/genai': { min: '3.9.0', reason: 'Server-only Gemini SDK floor' },
  vite: { min: '8.4.2', reason: 'CVE-2026-140097 floor' },
  'vite-plugin-pwa': { min: '1.1.0', reason: 'BOM baseline pin' },
  '@tauri-apps/cli': { min: '2.13.0', reason: 'GHSA-w28w-mhc8-qvjv & CVE-2026-42184 floor' },
};

const SECRET_VITE_TOKENS = [
  'GEMINI',
  'SECRET',
  'KEK',
  'R2_',
  'S3_',
  'PRIVATE_KEY',
  'PASSWORD',
  'DATABASE_URL',
  'REFRESH_TOKEN',
] as const;

const SPARKLE_GLYPH_RE = /[\u2728\u2726\u2727\u{1FA84}]/u;
const SPARKLE_IMPORT_RE = /import\s+(?:type\s+)?\{[^}]*\b(?:Sparkles|WandSparkles)\b[^}]*\}\s*from\s*['"][^'"]+['"]/s;
const VITE_VAR_RE = /\bVITE_[A-Z0-9_]*\b/g;

const IGNORED_DIRS = new Set(['node_modules', 'dist', '.turbo', '.git', 'coverage']);

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string | undefined;
}

function parseSemver(raw: string): ParsedSemver | null {
  const cleaned = raw.trim().replace(/^[\^~>=<=\s]+/, '').split(/\s+/)[0];
  if (!cleaned) return null;
  const match = /^(\d+)\.(\d+)(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?/.exec(cleaned);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = match[3] ? Number(match[3]) : 0;
  return { major, minor, patch, prerelease: match[4] };
}

function compareCore(a: ParsedSemver, b: ParsedSemver): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  return a.patch - b.patch;
}

function isBannedPackageName(name: string): boolean {
  if (BANNED_EXACT_PACKAGES.has(name)) return true;
  return BANNED_PREFIX_PACKAGES.some((prefix) => name.startsWith(prefix));
}

function extractLockfilePackages(lockfileContent: string): Array<{ name: string; version: string; line: number }> {
  const results: Array<{ name: string; version: string; line: number }> = [];
  const lines = lockfileContent.split(/\r?\n/);
  let section: 'none' | 'packages' | 'snapshots' | 'other' = 'none';

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i] ?? '';
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (!rawLine.startsWith(' ') && !rawLine.startsWith('\t')) {
      if (trimmed === 'packages:') section = 'packages';
      else if (trimmed === 'snapshots:') section = 'snapshots';
      else section = 'other';
      continue;
    }

    if (section !== 'packages' && section !== 'snapshots') continue;

    // Top-level entry inside packages: or snapshots: (2-space indent)
    const entryMatch = /^  (?:'([^']+)'|"([^"]+)"|([^:\s]+)):/.exec(rawLine);
    if (!entryMatch) continue;
    const spec = (entryMatch[1] ?? entryMatch[2] ?? entryMatch[3] ?? '').split('(')[0] ?? '';
    if (!spec) continue;

    // Support both pnpm v9+ (`name@1.2.3`) and legacy (`/name@1.2.3` or `/name/1.2.3`)
    const normalized = spec.startsWith('/') ? spec.slice(1) : spec;
    const atIndex = normalized.startsWith('@') ? normalized.indexOf('@', 1) : normalized.indexOf('@');
    if (atIndex === -1) continue;

    const name = normalized.slice(0, atIndex);
    const version = normalized.slice(atIndex + 1);
    if (name && version) {
      results.push({ name, version, line: i + 1 });
    }
  }

  return results;
}

function isTestFile(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/');
  return /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(normalized);
}

function normalizePath(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}

function isIgnoredProtocolSpec(spec: string): boolean {
  const trimmed = spec.trim();
  return (
    trimmed.startsWith('workspace:') ||
    trimmed.startsWith('catalog:') ||
    trimmed.startsWith('file:') ||
    trimmed.startsWith('link:') ||
    trimmed.startsWith('patch:')
  );
}

function validateVersionAgainstRule(pkgName: string, rawSpec: string, rule: CvePinRule): string | null {
  if (isIgnoredProtocolSpec(rawSpec)) return null;
  const parsed = parseSemver(rawSpec);
  const min = parseSemver(rule.min);
  if (!parsed || !min) {
    return `${pkgName} has unparseable version spec "${rawSpec}" (required >= ${rule.min})`;
  }
  if (rule.noPrerelease && parsed.prerelease) {
    return `${pkgName} uses prerelease "${rawSpec}", which is forbidden (${rule.reason})`;
  }
  const cmpMin = compareCore(parsed, min);
  if (cmpMin < 0 || (cmpMin === 0 && parsed.prerelease !== undefined)) {
    return `${pkgName} version "${rawSpec}" is below minimum ${rule.min} (${rule.reason})`;
  }
  if (rule.maxExclusive) {
    const maxEx = parseSemver(rule.maxExclusive);
    if (maxEx && compareCore(parsed, maxEx) >= 0) {
      return `${pkgName} version "${rawSpec}" must be < ${rule.maxExclusive} (${rule.reason})`;
    }
  }
  return null;
}

export function checkBannedDependencies(
  packageJsons: readonly PackageJsonEntry[],
  lockfile?: FileEntry,
  cargoTomls: readonly FileEntry[] = [],
): GateViolation[] {
  const violations: GateViolation[] = [];

  for (const pkg of packageJsons) {
    const sections = [
      pkg.json.dependencies,
      pkg.json.devDependencies,
      pkg.json.optionalDependencies,
      pkg.json.peerDependencies,
    ];
    for (const section of sections) {
      if (!section) continue;
      for (const depName of Object.keys(section)) {
        if (isBannedPackageName(depName)) {
          violations.push({
            gate: 'banned-deps',
            file: pkg.path,
            message: `Banned dependency "${depName}" is prohibited by CiaNotes license/security policy`,
          });
        }
      }
    }
  }

  if (lockfile) {
    for (const entry of extractLockfilePackages(lockfile.content)) {
      if (isBannedPackageName(entry.name)) {
        violations.push({
          gate: 'banned-deps',
          file: lockfile.path,
          line: entry.line,
          message: `Banned dependency "${entry.name}@${entry.version}" resolved in lockfile`,
        });
      }
    }
  }

  for (const cargo of cargoTomls) {
    const lines = cargo.content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? '';
      if (/^\s*tauri-plugin-shell\s*=/.test(line) || /["']tauri-plugin-shell["']/.test(line)) {
        violations.push({
          gate: 'banned-deps',
          file: cargo.path,
          line: i + 1,
          message: 'Banned crate "tauri-plugin-shell" is prohibited (use tauri-plugin-opener)',
        });
      }
    }
  }

  return violations;
}

export function checkCveVersionPins(
  packageJsons: readonly PackageJsonEntry[],
  lockfile?: FileEntry,
): GateViolation[] {
  const violations: GateViolation[] = [];

  for (const pkg of packageJsons) {
    const sections = [
      pkg.json.dependencies,
      pkg.json.devDependencies,
      pkg.json.optionalDependencies,
    ];
    for (const section of sections) {
      if (!section) continue;
      for (const [depName, spec] of Object.entries(section)) {
        const rule = CVE_PIN_RULES[depName];
        if (!rule) continue;
        const problem = validateVersionAgainstRule(depName, spec, rule);
        if (problem) {
          violations.push({ gate: 'cve-pins', file: pkg.path, message: problem });
        }
      }
    }
  }

  if (lockfile) {
    for (const entry of extractLockfilePackages(lockfile.content)) {
      const rule = CVE_PIN_RULES[entry.name];
      if (!rule) continue;
      const problem = validateVersionAgainstRule(entry.name, entry.version, rule);
      if (problem) {
        violations.push({
          gate: 'cve-pins',
          file: lockfile.path,
          line: entry.line,
          message: problem,
        });
      }
    }
  }

  return violations;
}

export function checkSecretViteVars(files: readonly FileEntry[]): GateViolation[] {
  const violations: GateViolation[] = [];

  for (const file of files) {
    if (isTestFile(file.path)) continue;
    const lines = file.content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? '';
      VITE_VAR_RE.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = VITE_VAR_RE.exec(line)) !== null) {
        const varName = match[0];
        if (SECRET_VITE_TOKENS.some((token) => varName.includes(token))) {
          violations.push({
            gate: 'secret-vite-vars',
            file: file.path,
            line: i + 1,
            message: `Sensitive environment variable "${varName}" must not use VITE_ prefix`,
          });
        }
      }
    }
  }

  return violations;
}

export function checkAntiSlopSource(files: readonly FileEntry[]): GateViolation[] {
  const violations: GateViolation[] = [];

  for (const file of files) {
    if (isTestFile(file.path)) continue;
    const lines = file.content.split(/\r?\n/);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? '';
      if (line.includes('rounded-full')) {
        violations.push({
          gate: 'anti-slop-ui',
          file: file.path,
          line: i + 1,
          message: 'Anti-slop violation: "rounded-full" is banned (use 0px–4px rectilinear radii)',
        });
      }
      if (line.includes('9999px')) {
        violations.push({
          gate: 'anti-slop-ui',
          file: file.path,
          line: i + 1,
          message: 'Anti-slop violation: "9999px" pill radius is banned',
        });
      }
      if (line.includes('backdrop-blur') || /backdrop-filter\s*:\s*blur/i.test(line)) {
        violations.push({
          gate: 'anti-slop-ui',
          file: file.path,
          line: i + 1,
          message: 'Anti-slop violation: backdrop blur glassmorphism is banned',
        });
      }
      if (/border-radius\s*:\s*50%/i.test(line) && !line.includes('cia-allow-ink-dot')) {
        violations.push({
          gate: 'anti-slop-ui',
          file: file.path,
          line: i + 1,
          message:
            'Anti-slop violation: "border-radius: 50%" is banned (only ink-width preview dots marked with cia-allow-ink-dot are permitted)',
        });
      }
      if (SPARKLE_GLYPH_RE.test(line)) {
        violations.push({
          gate: 'anti-slop-ui',
          file: file.path,
          line: i + 1,
          message: 'Anti-slop violation: AI sparkle/wand glyphs are banned (use plain typographic labels)',
        });
      }
    }

    if (SPARKLE_IMPORT_RE.test(file.content)) {
      violations.push({
        gate: 'anti-slop-ui',
        file: file.path,
        message: 'Anti-slop violation: importing Sparkles or WandSparkles icon is banned',
      });
    }
  }

  return violations;
}

export function checkSecurityBoundaries(files: readonly FileEntry[]): GateViolation[] {
  const violations: GateViolation[] = [];

  for (const file of files) {
    if (isTestFile(file.path)) continue;
    const norm = normalizePath(file.path);
    const lines = file.content.split(/\r?\n/);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? '';
      if (norm.startsWith('apps/web/src/') && /['"]@google\/genai['"]/.test(line)) {
        violations.push({
          gate: 'security-boundaries',
          file: file.path,
          line: i + 1,
          message: '@google/genai must run strictly server-side in apps/api, never in apps/web',
        });
      }
      if (norm.startsWith('apps/api/src/') && /['"]@cantoo\/pdf-lib['"]/.test(line)) {
        violations.push({
          gate: 'security-boundaries',
          file: file.path,
          line: i + 1,
          message: '@cantoo/pdf-lib must run strictly in client pdf-export.worker.ts, never in apps/api (CWE-409)',
        });
      }
      if (/['"]unsafe-eval['"]/.test(line)) {
        violations.push({
          gate: 'security-boundaries',
          file: file.path,
          line: i + 1,
          message: "CSP 'unsafe-eval' is strictly prohibited",
        });
      }
      if (/isEvalSupported\s*:\s*true/.test(line)) {
        violations.push({
          gate: 'security-boundaries',
          file: file.path,
          line: i + 1,
          message: 'pdf.js isEvalSupported must be hardcoded to false (CVE-2024-4367)',
        });
      }
      if (/enableXfa\s*:\s*true/.test(line)) {
        violations.push({
          gate: 'security-boundaries',
          file: file.path,
          line: i + 1,
          message: 'pdf.js enableXfa must be hardcoded to false (CVE-2026-16633)',
        });
      }
      if (/\btrust\s*:\s*true/.test(line)) {
        violations.push({
          gate: 'security-boundaries',
          file: file.path,
          line: i + 1,
          message: 'KaTeX trust must be hardcoded to false (CVE-2026-103923)',
        });
      }
      if (/\bIN_PLACE\s*:\s*true/.test(line)) {
        violations.push({
          gate: 'security-boundaries',
          file: file.path,
          line: i + 1,
          message: 'DOMPurify IN_PLACE must be false (GHSA-mrv2-3pqr-j5jr)',
        });
      }
    }
  }

  return violations;
}

export function checkPackagingSecurity(files: {
  cargoToml?: FileEntry;
  capabilitiesJson?: FileEntry;
  tauriConf?: FileEntry;
  viteConfig?: FileEntry;
}): GateViolation[] {
  const violations: GateViolation[] = [];

  if (files.cargoToml) {
    const content = files.cargoToml.content;
    if (/^\s*tauri-plugin-fs\s*=/m.test(content) || /["']tauri-plugin-fs["']/.test(content)) {
      violations.push({
        gate: 'packaging-security',
        file: files.cargoToml.path,
        message: 'Wildcard tauri-plugin-fs is prohibited in Tauri Cargo.toml',
      });
    }
    const tauriMatch = /^\s*tauri\s*=\s*(?:\{\s*version\s*=\s*)?["']([^"']+)["']/m.exec(content);
    if (!tauriMatch || !tauriMatch[1]) {
      violations.push({
        gate: 'packaging-security',
        file: files.cargoToml.path,
        message: 'Cargo.toml must explicitly pin tauri >= 2.11.6',
      });
    } else {
      const parsed = parseSemver(tauriMatch[1]);
      const min = parseSemver('2.11.6');
      if (!parsed || !min || compareCore(parsed, min) < 0) {
        violations.push({
          gate: 'packaging-security',
          file: files.cargoToml.path,
          message: `Tauri crate version "${tauriMatch[1]}" must be >= 2.11.6 (GHSA-w28w-mhc8-qvjv & CVE-2026-42184)`,
        });
      }
    }
  }

  if (files.capabilitiesJson) {
    try {
      const caps = JSON.parse(files.capabilitiesJson.content) as {
        permissions?: Array<string | { identifier?: string; allow?: Array<{ url?: string }> }>;
      };
      for (const perm of caps.permissions ?? []) {
        if (typeof perm === 'string') {
          if (perm.startsWith('shell:') || perm.startsWith('fs:')) {
            violations.push({
              gate: 'packaging-security',
              file: files.capabilitiesJson.path,
              message: `Prohibited Tauri capability permission "${perm}"`,
            });
          }
        } else if (perm && typeof perm === 'object') {
          const id = perm.identifier ?? '';
          if (id.startsWith('shell:') || id.startsWith('fs:')) {
            violations.push({
              gate: 'packaging-security',
              file: files.capabilitiesJson.path,
              message: `Prohibited Tauri capability permission "${id}"`,
            });
          }
          if (id === 'opener:allow-open-url') {
            for (const entry of perm.allow ?? []) {
              const url = entry.url ?? '';
              if (!url.startsWith('https://') && !url.startsWith('mailto:')) {
                violations.push({
                  gate: 'packaging-security',
                  file: files.capabilitiesJson.path,
                  message: `opener:allow-open-url must allow only https:// or mailto: (found "${url}")`,
                });
              }
            }
          }
        }
      }
    } catch {
      violations.push({
        gate: 'packaging-security',
        file: files.capabilitiesJson.path,
        message: 'capabilities/default.json is not valid JSON',
      });
    }
  }

  if (files.tauriConf) {
    try {
      const conf = JSON.parse(files.tauriConf.content) as {
        app?: {
          security?: { csp?: string | null };
          windows?: Array<{ additionalBrowserArgs?: string }>;
        };
      };
      const csp = conf.app?.security?.csp ?? '';
      if (!csp) {
        violations.push({
          gate: 'packaging-security',
          file: files.tauriConf.path,
          message: 'tauri.conf.json must define a non-empty app.security.csp',
        });
      } else if (/(?<!wasm-)unsafe-eval/i.test(csp)) {
        violations.push({
          gate: 'packaging-security',
          file: files.tauriConf.path,
          message: "tauri.conf.json CSP must not contain 'unsafe-eval'",
        });
      }
      const winArgs = conf.app?.windows?.[0]?.additionalBrowserArgs ?? '';
      if (!winArgs.includes('--overscroll-history-navigation=0')) {
        violations.push({
          gate: 'packaging-security',
          file: files.tauriConf.path,
          message: 'Main Tauri window must pass --overscroll-history-navigation=0 for Windows 11 stylus stability',
        });
      }
    } catch {
      violations.push({
        gate: 'packaging-security',
        file: files.tauriConf.path,
        message: 'tauri.conf.json is not valid JSON',
      });
    }
  }

  if (files.viteConfig) {
    const content = files.viteConfig.content;
    if (!/host\s*:\s*['"]127\.0\.0\.1['"]/.test(content)) {
      violations.push({
        gate: 'packaging-security',
        file: files.viteConfig.path,
        message: "apps/web/vite.config.ts must bind server host strictly to '127.0.0.1' (CVE-2026-140097)",
      });
    }
    if (!content.includes('navigateFallbackDenylist') || !content.includes('/api')) {
      violations.push({
        gate: 'packaging-security',
        file: files.viteConfig.path,
        message: 'apps/web/vite.config.ts must set navigateFallbackDenylist excluding /^\\/api\\//',
      });
    }
    if (/\/api\\?\//.test(content) && /\b(?:CacheFirst|StaleWhileRevalidate|NetworkFirst)\b/.test(content)) {
      violations.push({
        gate: 'packaging-security',
        file: files.viteConfig.path,
        message: 'Service Worker must never cache /api/* responses (use NetworkOnly)',
      });
    }
  }

  return violations;
}

function walkFiles(baseDir: string, rootDir: string, out: string[]): void {
  if (!fs.existsSync(baseDir)) return;
  const entries = fs.readdirSync(baseDir, { withFileTypes: true });
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(baseDir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, rootDir, out);
    } else if (entry.isFile()) {
      out.push(normalizePath(path.relative(rootDir, full)));
    }
  }
}

function readEntries(rootDir: string, relPaths: readonly string[]): FileEntry[] {
  const entries: FileEntry[] = [];
  for (const rel of relPaths) {
    if (/\.(?:png|jpe?g|webp|gif|pdf|woff2?|ttf|otf|ico|wasm)$/i.test(rel)) continue;
    const full = path.join(rootDir, rel);
    if (!fs.existsSync(full)) continue;
    entries.push({ path: rel, content: fs.readFileSync(full, 'utf8') });
  }
  return entries;
}

export function runAllGates(rootDir: string): { ok: boolean; violations: GateViolation[] } {
  const violations: GateViolation[] = [];

  // Gate 6: Required repo artifacts
  for (const required of ['THIRD_PARTY_NOTICES.md', 'pnpm-lock.yaml']) {
    const full = path.join(rootDir, required);
    if (!fs.existsSync(full) || fs.statSync(full).size === 0) {
      violations.push({
        gate: 'required-artifacts',
        file: required,
        message: `Required artifact "${required}" is missing or empty`,
      });
    }
  }

  const allFiles: string[] = [];
  walkFiles(path.join(rootDir, 'packages'), rootDir, allFiles);
  walkFiles(path.join(rootDir, 'apps'), rootDir, allFiles);

  // Include root package.json and root .env* files (never cianotes-plan, .agents, AGENTS.md, THIRD_PARTY_NOTICES.md, scripts/ci-security-gates*)
  const rootEntries = fs.readdirSync(rootDir, { withFileTypes: true });
  const envFiles: string[] = [];
  for (const entry of rootEntries) {
    if (entry.isFile() && entry.name.startsWith('.env')) {
      envFiles.push(entry.name);
    }
  }

  const pkgPaths = ['package.json', ...allFiles.filter((f) => path.basename(f) === 'package.json')];
  const packageJsons: PackageJsonEntry[] = pkgPaths
    .filter((rel) => fs.existsSync(path.join(rootDir, rel)))
    .map((rel) => ({
      path: rel,
      json: JSON.parse(fs.readFileSync(path.join(rootDir, rel), 'utf8')) as PackageJsonEntry['json'],
    }));

  const lockfilePath = path.join(rootDir, 'pnpm-lock.yaml');
  const lockfile = fs.existsSync(lockfilePath)
    ? { path: 'pnpm-lock.yaml', content: fs.readFileSync(lockfilePath, 'utf8') }
    : undefined;

  const cargoPaths = allFiles.filter((f) => path.basename(f) === 'Cargo.toml');
  const cargoTomls = readEntries(rootDir, cargoPaths);

  const viteScanPaths = [
    ...envFiles,
    ...allFiles.filter(
      (f) =>
        path.basename(f).startsWith('.env') ||
        /\.[cm]?[jt]sx?$|\.html?|\.css$|\.json$/.test(f),
    ),
  ];
  const antiSlopPaths = allFiles.filter(
    (f) =>
      f.startsWith('packages/design-system/src/') ||
      f.startsWith('apps/web/src/') ||
      f === 'apps/web/index.html',
  );
  const securityBoundaryPaths = allFiles.filter(
    (f) => /^(?:packages|apps)\/[^/]+\/src\//.test(f),
  );

  const readIfExists = (rel: string): FileEntry | undefined => {
    const full = path.join(rootDir, rel);
    return fs.existsSync(full) ? { path: rel, content: fs.readFileSync(full, 'utf8') } : undefined;
  };

  violations.push(...checkBannedDependencies(packageJsons, lockfile, cargoTomls));
  violations.push(...checkCveVersionPins(packageJsons, lockfile));
  violations.push(...checkSecretViteVars(readEntries(rootDir, viteScanPaths)));
  violations.push(...checkAntiSlopSource(readEntries(rootDir, antiSlopPaths)));
  violations.push(...checkSecurityBoundaries(readEntries(rootDir, securityBoundaryPaths)));
  // Gate 7: Packaging & PWA security invariants
  violations.push(
    ...checkPackagingSecurity({
      cargoToml: readIfExists('apps/desktop/src-tauri/Cargo.toml'),
      capabilitiesJson: readIfExists('apps/desktop/src-tauri/capabilities/default.json'),
      tauriConf: readIfExists('apps/desktop/src-tauri/tauri.conf.json'),
      viteConfig: readIfExists('apps/web/vite.config.ts'),
    }),
  );

  return { ok: violations.length === 0, violations };
}

const isCli =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isCli) {
  const rootDir = process.cwd();
  const result = runAllGates(rootDir);
  if (!result.ok) {
    console.error(`CiaNotes CI security & anti-slop gates FAILED (${result.violations.length} violation(s)):`);
    for (const v of result.violations) {
      const loc = v.line !== undefined ? `${v.file}:${v.line}` : v.file;
      console.error(`  [${v.gate}] ${loc} — ${v.message}`);
    }
    process.exit(1);
  }
  console.log('CiaNotes CI security & anti-slop gates PASSED (7/7 gates clean).');
}
