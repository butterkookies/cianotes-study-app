# CiaNotes — Open-Source Security, License Compliance & Multi-User Hardening Audit

**Document ID:** `03-security-and-license-audit.md`  
**Owner:** `sec-auditor` (Open-Source Security, License & Architecture Verifier)  
**Inputs Audited:**
- `00-requirements-rubric.md` (`#5` by `planner`)
- `01-oss-canvas-and-excalidraw.md` (`#7` `[canvas-ready]` by `oss-canvas`)
- `02-oss-pdf-sync-and-integrations.md` (`#6` `[stack-ready]` by `oss-pdf-stack`)  
**Audit Date:** `2026-12-10` (Live GitHub REST/Advisory API + NVD/CVE verification)  
**Target Consumer:** `planner` (Mandatory binding gate for `04-cianotes-master-plan.md`)

---

## 1. Executive Audit Summary & Binding Rules for `04-cianotes-master-plan.md`

Every open-source repository, npm package, and Cargo crate proposed across `01-oss-canvas-and-excalidraw.md` (`#7`) and `02-oss-pdf-sync-and-integrations.md` (`#6`) has been audited for:
1. **License Compliance (`R-SEC-01`):** Verbatim inspection of `LICENSE` / `LICENSE.md` / `package.json` via GitHub API to verify permissive OSI licensing (`MIT`, `Apache-2.0`, `BSD-3-Clause`, `ISC`, `CC0-1.0`, `Unlicense`) and block proprietary watermarked SDKs (`tldraw`), Fair-Source mixed monorepos (`embedpdf/cloudpdf`, `AFFiNE` server), and viral copyleft (`AGPL-3.0`, `GPL-3.0`, `GPL-2.0`, `LGPL-2.1`).
2. **CVE, GHSA & Source-Level Vulnerability Audit (`R-SEC-02`):** Live GitHub Security Advisory & CVE database verification through **December 2026**, uncovering critical active advisories that **must** be mitigated via exact version pins and runtime flags — including **`pdf.js` `CVE-2026-16633` (CVSS 8.6) & `CVE-2024-4367`**, **`Excalidraw` unpatched `CVE-2026-97224` (`restore.ts` Stored XSS)**, **`@cantoo/pdf-lib` inherited `DecodeStream.ensureBuffer()` FlateDecode Decompression Bomb (`CWE-409`)**, **`tauri` `GHSA-w28w-mhc8-qvjv` & `CVE-2026-42184`**, **`better-auth` `CVE-2026-114607` & `GHSA-fvxx-76fc-893x`**, **`drizzle-orm` `CVE-2026-39356`**, **`vite` `CVE-2026-140097`**, **`marked` `CVE-2026-41680`**, **`DOMPurify` `CVE-2026-144292`**, **`KaTeX` `CVE-2026-103923`**, and **`nanoid` `CVE-2026-73086`**.
3. **Multi-User Tenant Isolation, Asset Sanitization & Secret/OAuth/Gemini Hardening (`R-SEC-03`, `R-PROD-02`):** Binding server, client, WebSocket, database, object-storage, and Tauri v2 capability controls required from day one.

### Binding Gate for `@planner`
- **Rule 1 (Allowlist Only):** `04-cianotes-master-plan.md` may **ONLY** adopt packages marked `APPROVED` or `APPROVED WITH MITIGATIONS` in Section 2. Zero packages or copied source lines from `REJECTED` repositories may enter the CiaNotes monorepo.
- **Rule 2 (100% Mitigation Enforcement):** Every version pin, runtime configuration flag, Worker isolation boundary, SQL RLS policy, OAuth encryption control, and CSP directive listed in Sections 2 and 3 **must** be incorporated directly into the architecture specifications and build milestones of `04-cianotes-master-plan.md`.
- **Rule 3 (Cross-Report Reconciliation Fixes Required in `04`):**
  1. **Zero AI Sparkle Glyphs (`R-UI-03`):** `01-oss-canvas-and-excalidraw.md` line 285 showed a wireframe string `[ Ask Gemini ✦ ]`. Per `R-UI-03` (*"ZERO AI sparkle spam"*) and `02-oss-pdf-sync-and-integrations.md` Section 5.3, **ban all `✦` / sparkle icons** — use plain rectilinear typographic buttons (`Transcribe`, `Explain`, `AI Study`).
  2. **Unified Sticker & Upload XSS Policy (`R-SEC-02`):** Reconcile `01` (DOMPurify SVG mention) with `02` (raw SVG upload ban): **ban all raw `image/svg+xml` user file uploads** (covers, images, uploaded stickers accept only magic-byte-verified `PDF`, `PNG`, `JPEG`, `WebP`, `GIF`), while **vector Personal Stickers created via Lasso ("Save Selection as Sticker")** are stored as schema-validated CiaNotes `StrokeGroupSticker` data (rendered natively by `@cianotes/canvas-engine`, never raw `<svg>` DOM injection).

---

## 2. Complete Open-Source Verdict Matrix (`01` Canvas + `02` PDF/Sync/Stack)

### 2.1 Approved Runtime & Build Dependencies (`APPROVED` / `APPROVED WITH MITIGATIONS`)

| Repository (`owner/repo`) | Package & **Mandatory Version Pin** | Verified License | Stars / Last Push | Verdict | Security Advisory Findings & Mandatory Engineering Mitigations |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `steveruizok/perfect-freehand` | `perfect-freehand@^1.2.3` | `MIT` | ★5,879 (`2026-04-13`) | **`APPROVED`** | Zero runtime dependencies, zero published CVEs. Pure TypeScript stroke-outline geometry for Muji Gel & Fountain Pen. |
| `mourner/rbush` | `rbush@^4.0.1` | `MIT` | ★2,792 (`2026-11-26`) | **`APPROVED`** | Zero CVEs; actively maintained 2D R-tree spatial index for 120Hz eraser hit-testing, Scribble-to-Erase overlap queries, and Lasso. |
| `greggman/twgl.js` | `twgl.js@^5.5.4` | `MIT` | ★3,040 (`2026-12-01`) | **`APPROVED WITH MITIGATIONS`** | Zero dependencies, zero CVEs (~9 KB gzip WebGL2 helper). **Mitigations:** Allocate **one** shared viewport-sized WebGL2 context (handle `webglcontextlost` / `webglcontextrestored` cleanly so GPU resets on folded Windows 11 tablets or backgrounded iPads recover without losing strokes); compile only static bundled GLSL shaders (never dynamic user strings). |
| `rocicorp/fractional-indexing` (or `@excalidraw/fractional-indexing`) | `fractional-indexing@^3.2.0` | `CC0-1.0` | ★605 (`2026-08-26`) | **`APPROVED`** | Public-domain (`CC0-1.0`), zero dependencies, zero CVEs. Safe for CRDT element z-order and page ordering. |
| `excalidraw/excalidraw` *(Selective zero-dep math/laser packages & clean-room MIT patterns ONLY)* | `@excalidraw/math@^0.18.1`, `@excalidraw/laser-pointer@^1.3.1` *(or vendored MIT math w/ `LICENSE`)* | `MIT` | ★137,193 (`2026-12-10`) | **`APPROVED WITH MITIGATIONS`** | **Critical Finding:** Monolithic `@excalidraw/excalidraw` has **3 XSS CVEs**, including **unpatched `CVE-2026-97224`** (`packages/excalidraw/data/restore.ts` unsanitized `customData.generationData.html` DOM injection in `<= 0.18.1`), `CVE-2025-54881` (`GHSA-39h7-pwv7-rc3x`, Mermaid KaTeX XSS), and `CVE-2024-32472` (`GHSA-m64q-4jqh-f72f`, web-embed `srcdoc` XSS). **Mitigations:** (1) **Strictly ban `@excalidraw/excalidraw` UI package and `@excalidraw/sloppy`**; (2) Only consume zero-dep `@excalidraw/math` & `@excalidraw/laser-pointer` (plus clean-room replication of `convertToShape.ts` statistical moments, delta history, and `version`/`versionNonce`, preserving Excalidraw's MIT copyright notice); (3) Never parse `.excalidraw` `customData` HTML. |
| `matt-way/gifuct-js` | `gifuct-js@^2.1.2` | `MIT` | ★519 (`2024-11-12`) | **`APPROVED WITH MITIGATIONS`** | Pure-JS GIF parser fallback alongside native WebCodecs `ImageDecoder`. **Mitigations (GIF Decompression/Frame Bomb Defense):** Enforce `byteSize <= 15 MB`, `width * height <= 4,194,304 px` (`2048×2048` max for animated GIFs), `maxFrames <= 400`, and decode lazily/streamingly with a decoded memory cap (`<= 64 MB` per active GIF) so malformed LZW GIF bombs cannot OOM the tab. |
| `ai/nanoid` | `nanoid@^5.1.11` *(or `^6.0.2`)* | `MIT` | ★27,150 (`2026-11-25`) | **`APPROVED WITH MITIGATIONS`** | **Advisory:** `CVE-2026-73086` (`GHSA-xwg4-73v4-xw9w`, High — Integer Overflow/Wraparound in `nanoid < 5.1.11`). **Mitigations:** Pin `nanoid >= 5.1.11` (or `>= 6.0.2`); use `nanoid()` only for non-secret element/page IDs (never for auth tokens or presigned capability secrets, which must use `crypto.randomBytes(32)`). |
| `markedjs/marked` | `marked@^18.4.1` | `MIT` (+ BSD-3 Markdown notice) | ★37,355 (`2026-12-10`) | **`APPROVED WITH MITIGATIONS`** | **Advisory:** `CVE-2026-41680` (`GHSA-6v9c-7cg6-27q7`, High — OOM DoS via infinite recursion in `marked@18.0.0` tokenizer, fixed in `18.0.2`). **Mitigations:** (1) Pin `marked >= 18.4.1`; (2) Cap per-box Markdown input length (`<= 64 KB`); (3) `marked` does **not** sanitize HTML — **100% of `marked.parse()` output MUST pass through `DOMPurify.sanitize()`** before DOM render, or render via a virtual-DOM AST renderer without `dangerouslySetInnerHTML`. |
| `cure53/DOMPurify` | `dompurify@^3.5.1` | `Apache-2.0 OR MPL-2.0` *(elect `Apache-2.0`)* | ★17,581 (`2026-12-08`) | **`APPROVED WITH MITIGATIONS`** | **Advisories:** Multiple Nov/Dec 2026 bypasses (`CVE-2026-144292` / `GHSA-hrxw-jjj6-2g2j` fixed in `3.5.0`; `GHSA-qm7q-q8h9-jg8q` fixed in `3.4.18`; `IN_PLACE` hook DOM XSS `GHSA-mrv2-3pqr-j5jr` fixed in `3.4.17`). **Mitigations:** (1) Pin `dompurify >= 3.5.1`; (2) Elect `Apache-2.0` license; (3) Centralize a single `sanitizeStudyHtml()` wrapper with `{ USE_PROFILES: { html: true }, FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'foreignObject', 'svg', 'math'], FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'style'], ALLOW_UNKNOWN_PROTOCOLS: false, IN_PLACE: false }` (KaTeX math renders separately via `katex.renderToString` before or in isolated math spans). |
| `KaTeX/KaTeX` | `katex@^0.19.1` | `MIT` | ★20,597 (`2026-12-10`) | **`APPROVED WITH MITIGATIONS`** | **Advisories:** `CVE-2026-103923` (`GHSA-238p-pmpm-9mq7`, trust-restriction bypass via prototype pollution, fixed in `0.18.2`), `CVE-2025-23207` (`\htmlData` attribute injection, fixed in `0.16.21`), `CVE-2024-28243..28246` (`maxExpand` & protocol bypasses). **Mitigations:** Pin `katex >= 0.19.1`; hardcode `{ trust: false, throwOnError: false, maxSize: 10, maxExpand: 1000 }` on every `katex.renderToString()` call across Markdown boxes, Tables, Gemini Drawer, and Review Deck cards. |
| `mozilla/pdf.js` | `pdfjs-dist@^6.5.438` | `Apache-2.0` | ★54,269 (`2026-12-10`) | **`APPROVED WITH MITIGATIONS`** | **TWO High-Severity RCE/XSS CVEs:** (1) `CVE-2024-4367` (`GHSA-wgrm-67xf-hhpq` — `FontMatrix` arbitrary JS execution via `eval()` when `isEvalSupported: true`, fixed in `>= 4.2.67`); (2) **`CVE-2026-16633` (`GHSA-hq66-cqwq-w95j`, CVSS 8.6, July 2026)** — arbitrary JS execution via `PDFScriptingManager` (`enableScripting: true` default) and unsanitized XFA rich-text in `XfaLayer` (`enableXfa: true` default) in `>= 5.6.83, < 6.2.108`! **Mitigations:** (1) Pin `pdfjs-dist >= 6.5.438`; (2) Hardcode `isEvalSupported: false` AND `enableXfa: false` in `getDocument()`; (3) Never instantiate `PDFScriptingManager` or `XfaLayer`, pass `annotationMode: AnnotationMode.DISABLE` on all tile renders, and route any link annotations through an explicit `https:`/`mailto:` allowlist validator (`javascript:`, `data:`, `file:`, `vbscript:` blocked); (4) Bundle `pdf.worker.min.mjs`, CMaps, and standard fonts locally (zero third-party CDN); (5) Enforce strict CSP **without `'unsafe-eval'`**. |
| `cantoo-scribe/pdf-lib` | `@cantoo/pdf-lib@^2.11.0` | `MIT` | ★373 (`2026-11-18`) | **`APPROVED WITH MITIGATIONS`** | Active MIT TypeScript fork replacing dormant `Hopding/pdf-lib`. **Source-Code Audit Finding (`CWE-409`):** Live inspection of `cantoo-scribe/pdf-lib/src/core/streams/DecodeStream.ts` (lines 147–160) confirmed `ensureBuffer()` still doubles `Uint8Array` size without an upper bound during `FlateStream` decompression (same root cause as `GHSA-vrqm-gvq7-rrwh` decompression bomb). **Mitigations:** (1) **NEVER execute `@cantoo/pdf-lib` on the multi-user Node/Hono server** (prevents cross-tenant server OOM DoS); (2) Run `@cantoo/pdf-lib` **exclusively inside the client's isolated `pdf-export.worker.ts` Web Worker**; (3) Enforce a `30s` / memory-stall watchdog on `pdf-export.worker.ts` (`worker.terminate()` + clean user error toast) and pre-validate all imported PDFs (`<= 150 MB`, `<= 1,000 pages`). |
| `foliojs/fontkit` | `fontkit@^2.0.4` | `MIT` | ★1,691 (`2026-12-10`) | **`APPROVED WITH MITIGATIONS`** | Permissive MIT OpenType/TrueType font subsetter for `@cantoo/pdf-lib`. **Mitigations:** Pass **only** CiaNotes' own trusted, self-hosted stationery font files (`Inter`, `Source Serif 4`, `JetBrains Mono`) into `fontkit` inside `pdf-export.worker.ts` — never feed arbitrary user-uploaded font binaries into `fontkit`. |
| `yjs/yjs`, `yjs/y-protocols`, `dmonad/lib0` | `yjs@^13.6.27`, `y-protocols@^1.0.6`, `lib0@^0.2.99` | `MIT` *(verified verbatim in `LICENSE` & `package.json`)* | ★23,161 (`2026-12-09`) | **`APPROVED WITH MITIGATIONS`** | Zero published CVEs. *(GitHub API reports `"Other"` only due to multi-author RWTH Aachen copyright lines; license text is verbatim MIT.)* **Mitigations:** (1) Pin stable `yjs@^13.6.x` + `lib0@^0.2.x` (do **not** use pre-release `@y/y@14.0.0-rc.*`); (2) Cap individual Yjs update frames at `<= 2 MB` and per-page `Y.Doc` snapshot size at `<= 16 MB` on Hocuspocus to block malformed CRDT payload amplification. |
| `dexie/Dexie.js` | `dexie@^4.4.7`, `dexie-react-hooks@^4.2.0` | `Apache-2.0` | ★14,706 (`2026-12-08`) | **`APPROVED WITH MITIGATIONS`** | Zero published CVEs; actively maintained. **Mitigations:** Namespace local IndexedDB (`cianotes_${userId}`) and OPFS (`/opfs/users/${userId}/`) strictly per authenticated `userId`; provide an explicit *"Sign out & clear local notes on this shared device"* flow that deletes `cianotes_${userId}` and purges OPFS blobs. |
| `ueberdosis/hocuspocus` | `@hocuspocus/server@^2.15.x` / `@hocuspocus/provider` *(latest stable)* | `MIT` | ★2,689 (`2026-12-10`) | **`APPROVED WITH MITIGATIONS`** | Zero published CVEs. **Mitigations:** (1) Mandatory `onAuthenticate` hook verifying active Better Auth session + asserting `documentName` matches `^u:${session.user.id}:nb:[0-9a-f-]{36}:(meta\|p:[0-9a-f-]{36})$` + verifying Postgres `notebooks.user_id = session.user.id`; (2) Re-verify session expiry periodically on long-lived WebSockets and disconnect immediately on session revocation; (3) Enforce `maxPayload: 2 * 1024 * 1024` (`2 MB`) on `ws`. |
| `honojs/hono` | `hono@^5.0.1` *(or `^4.13.24`)*, `@hono/node-server` | `MIT` | ★33,490 (`2026-12-10`) | **`APPROVED WITH MITIGATIONS`** | **Advisories:** `GHSA-586x-c76g-h528` (`except()` middleware bypass), `GHSA-656w-x92q-369m` (`__proto__` method prototype pollution), and `GHSA-39q9-qp46-w8xg` (`bodyLimit` chunk memory exhaustion), all patched in `>= 4.13.23` / `>= 5.0.1`. **Mitigations:** (1) Pin `hono >= 5.0.1` (or `>= 4.13.24`); (2) Never use negative `except()` path exclusions for authentication — mount an explicit `requireAuth` middleware on `/api/*` and keep public auth routes under `/api/auth/*` only; (3) Enforce upstream Node/reverse-proxy socket body size limits (`<= 10 MB` on JSON/API endpoints; binary PDFs upload directly to presigned R2/S3). |
| `better-auth/better-auth` | `better-auth@^1.7.30` | `MIT` | ★31,055 (`2026-12-10`) | **`APPROVED WITH MITIGATIONS`** | **Critical/High 2026 Advisories:** `CVE-2026-114607` (`GHSA-965c-763c-88jm`, Critical — OAuth state abused as Magic Link to sign in as another user, fixed in `1.7.7`), `GHSA-fvxx-76fc-893x` (revoked sessions staying valid via cookie cache, fixed in `1.7.16`), `GHSA-9p5w-h4pr-fcrc` (`@better-auth/electron`), `GHSA-mx9r-x6ww-qjw9` (`@better-auth/sso`), `GHSA-r4xp-prcw-77qf` (`oauthProxy`). **Mitigations:** (1) **Pin `better-auth >= 1.7.30`** (stable, NOT `1.8.0-beta.*`); (2) Enable **ONLY** core `emailAndPassword` (Argon2id hashing) and `socialProviders.google` (OIDC with PKCE `S256` & `email_verified === true` check before account linking) — **do NOT install or enable `magicLink`, `emailOTP`, `oauthProxy`, `@better-auth/electron`, or `@better-auth/sso`**; (3) Disable stateless `cookieCache` (or cap `maxAge <= 60s` with immediate DB revocation check on sensitive endpoints); (4) Enforce `HttpOnly; Secure; SameSite=Lax` cookies + strict `trustedOrigins` allowlist + CSRF origin verification. |
| `drizzle-team/drizzle-orm` | `drizzle-orm@^0.45.4` | `Apache-2.0` | ★36,649 (`2026-12-09`) | **`APPROVED WITH MITIGATIONS`** | **Advisory:** `CVE-2026-39356` (`GHSA-gpj5-g38j-94v9`, High — SQL injection via improperly escaped SQL identifiers, fixed in `0.45.2`). **Mitigations:** Pin `drizzle-orm >= 0.45.4` (stable, not `1.0.0-rc.*`); never interpolate dynamic identifiers; assert `z.string().uuid().parse(userId)` before executing `select set_config('app.current_user_id', $1, true)` inside RLS transactions. |
| `brianc/node-postgres` *(alt: `porsager/postgres`)* | `pg@^8.16.x` | `MIT` *(alt: `Unlicense`)* | ★13,251 (`2026-10-23`) | **`APPROVED`** | Standard Postgres client. Enforce parameterized queries via Drizzle and `ssl: { rejectUnauthorized: true }` in production. |
| `aws/aws-sdk-js-v3` | `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner` *(latest `^3.x`)* | `Apache-2.0` | ★3,688 (`2026-12-10`) | **`APPROVED WITH MITIGATIONS`** | **Mitigations:** Server-side only; zero R2/S3 credentials in client. Presigned `PUT`/`GET` URLs expire in `<= 300s`, bind exact `Content-Type` + `Content-Length`, scope strictly to `tenants/${userId}/blobs/${sha256}`, and set `ResponseContentDisposition: 'attachment'` + `X-Content-Type-Options: nosniff`. |
| `colinhacks/zod` | `zod@^3.24.x` *(or `^4.x` stable)* | `MIT` | ★44,675 (`2026-12-02`) | **`APPROVED`** | Runtime boundary validation across every REST route, WebSocket payload, Gemini JSON response, and local import. |
| `googleapis/js-genai` | `@google/genai@^3.9.0` | `Apache-2.0` | ★1,733 (`2026-12-10`) | **`APPROVED WITH MITIGATIONS`** | Official unified Google Gen AI SDK. **Mitigations:** (1) **Server-side `apps/api` ONLY** — never import `@google/genai` in `apps/web` and ban legacy `@google/generative-ai`; (2) Enforce per-user sliding-window rate limits + daily token budgets; (3) Treat all Gemini outputs (`markdown`, flashcards, transcriptions) as **untrusted text** — render strictly through `marked` -> `DOMPurify` + `KaTeX ({ trust: false })` to defeat indirect PDF-prompt-injection -> XSS chains. |
| `vitejs/vite` | `vite@^8.4.2` | `MIT` | ★84,582 (`2026-12-10`) | **`APPROVED WITH MITIGATIONS`** | **Critical Advisory:** `CVE-2026-140097` (`GHSA-p4f5-76q4-ffq7`, Critical RCE via `__vite-browser-external` in dev server, Nov 2026, fixed in `8.3.7`) + `server.fs.deny` bypasses (`CVE-2026-118662`, `CVE-2026-112946`). **Mitigations:** (1) Pin `vite >= 8.4.2` (never beta); (2) Lock dev server to loopback `server: { host: '127.0.0.1', strictPort: true }`; (3) Add a CI build gate verifying zero `GEMINI_`, `SECRET`, `KEK`, or `R2_` variables carry a `VITE_` prefix. |
| `vite-pwa/vite-plugin-pwa` *(alt: `Serwist/serwist`)* | `vite-plugin-pwa@^1.1.x` *(or `serwist`)* | `MIT` | ★4,326 (`2026-12-01`) | **`APPROVED WITH MITIGATIONS`** | **Mitigations:** Configure Workbox `navigateFallbackDenylist: [/^\/api\//]` and **never cache `/api/*` authenticated responses** in Service Worker `CacheStorage` (all user data lives in per-user `Dexie.js` + OPFS; `CacheStorage` holds only static app shell, self-hosted fonts, KaTeX, `pdf.worker.min.mjs`, CMaps, and grain textures). |
| `tauri-apps/tauri` & `tauri-apps/plugins-workspace` | `tauri >= 2.11.6`, `@tauri-apps/cli >= 2.13.0`, `plugin-opener`, `plugin-deep-link`, `plugin-dialog`, `plugin-updater` | `Apache-2.0 OR MIT` | ★113,610 (`2026-12-10`) | **`APPROVED WITH MITIGATIONS`** | **2026 High/Medium Advisories:** `GHSA-w28w-mhc8-qvjv` (Sept 2026, High — Improper Tauri IPC Access Control for Fetch Command in `2.0.0..2.11.5`, **fixed in `>= 2.11.6`**); `CVE-2026-42184` (`GHSA-7gmj-67g7-phm9`, May 2026, Medium — Origin Confusion allowing remote pages to invoke local IPC in `<= 2.11.0`, fixed in `>= 2.11.1`); `CVE-2025-31477` (`tauri-plugin-shell` scope bypass). **Mitigations:** (1) **Pin Rust `tauri >= 2.11.6` and `@tauri-apps/cli >= 2.13.0`**; (2) **Do NOT install `tauri-plugin-shell`** (use `tauri-plugin-opener` restricted to `https://*` and `mailto:*`); (3) Never navigate the main Tauri WebView window away from the bundled local app origin (Google OAuth opens in the OS browser via `plugin-opener` and returns via loopback/deep-link); (4) Lock `src-tauri/capabilities/default.json` to least-privilege permissions and require Ed25519 signature verification on `plugin-updater`. |

---

### 2.2 Permissive Reference-Only / Evaluated-Not-Selected Repositories (Safe Clean-Room Reference, Do Not Install)

| Repository (`owner/repo`) | Verified License | Stars / Last Push | Audit Verdict & Boundary Rule |
| :--- | :--- | :--- | :--- |
| `swimmingbrain/brainotes` | `MIT` | ★92 (`2026-10-13`) | **`APPROVED AS CLEAN-ROOM MIT REFERENCE ONLY`** — Permissive MIT license allows studying/adapting its `OffscreenCanvas` dirty-tile sandwich, 1-Euro filter, and binary-search `cutStroke()` math into `@cianotes/canvas-engine` (retain MIT attribution header if adapting math directly). Do not depend on the single-maintainer repo as a runtime package. |
| `personalizedrefrigerator/js-draw` | `MIT` | ★304 (`2026-03-31`) | **`APPROVED AS CLEAN-ROOM MIT REFERENCE ONLY`** — Safe MIT reference for `navigator.ink` delegated trail lifecycle. Do not install full library. |
| `pixijs/pixijs`, `plait-board/drawnix`, `worktile/plait`, `mbrlabs/Lorien` | `MIT` | ★49k / ★15k / ★707 / ★6.9k | **`APPROVED AS REFERENCE ONLY (NOT SELECTED)`** — Permissive MIT, but omitted to keep bundle size lean (`twgl.js` ~9 KB gzip replaces ~140 KB gzip PixiJS). |
| `automerge/automerge`, `powersync-ja/powersync-js`, `powersync-ja/powersync-service`, `jakearchibald/idb`, `fastify/fastify`, `vercel/next.js`, `supabase/supabase`, `electron/electron`, `yjs/y-websocket`, `pdfme/pdfme`, `agentcooper/react-pdf-highlighter`, `DanielArnould/react-pdf-highlighter-extended`, `annotorious/annotorious` | `MIT` / `Apache-2.0` / `ISC` / `BSD-3-Clause` | Verified `2026-12-10` | **`PERMISSIVE — EVALUATED / NOT SELECTED`** — Licenses are permissive, but architectural trade-offs favor Vite PWA + Tauri v2 + Hono + Hocuspocus + Yjs + Dexie + `@cantoo/pdf-lib`. *(Note: `@pdfme/pdf-lib` carries `GHSA-vrqm-gvq7-rrwh`; do not install `pdfme`.)* |

---

### 2.3 Strictly Rejected Repositories & Packages (`REJECTED` — Zero Installation, Zero Code Copy)

| Repository / Package | Verified License / Defect | Stars | Verdict | Exact Legal, Security, or Product Disqualifier |
| :--- | :--- | ---: | :--- | :--- |
| `tldraw/tldraw` (`tldraw`, `@tldraw/*`) | **Custom Proprietary ("tldraw license", `NOASSERTION`)** | ★51,804 | **`REJECTED`** | Verbatim `LICENSE.md` inspection confirms **non-OSI proprietary license**: forbids all `"Production Environment"` deployments without a paid commercial `License Key`, mandates visible watermark enforcement, and permits compliance telemetry transmission to tldraw Inc. |
| `@excalidraw/excalidraw` *(monolithic UI)*, `@excalidraw/sloppy`, `rough-stuff/rough` | `MIT`, **Unpatched `CVE-2026-97224` + Anti-Slop Violation** | ★137,193 / ★21,596 | **`REJECTED`** | `@excalidraw/excalidraw@0.18.1` contains **unpatched `CVE-2026-97224`** (`restore.ts` Stored XSS via `customData.generationData.html`), embeds floating pill toolbars (`Island.scss`, `border-radius: 100%`), and `@excalidraw/sloppy` / `roughjs` imposes sketchy cartoon lines violating `R-UI-03` & `R-UI-05`. |
| `LinwoodDev/Butterfly`, `zsviczian/obsidian-excalidraw-plugin`, `ArtifexSoftware/mupdf.js`, `rudi-q/leed_pdf_viewer`, `Sreehari05055/thesys-core` | **`AGPL-3.0`** | ★2,144 / ★7,946 / ★615 / ★449 / ★189 | **`REJECTED`** | Viral network copyleft (`AGPL-3.0`) — linking, bundling, or copying code into a hosted multi-user web app forces complete AGPL source disclosure of the entire application stack. |
| `flxzt/rnote`, `saber-notes/saber`, `Joost-8/FineNotes`, `xournalpp/xournalpp`, `dominiksta/wournal` | **`GPL-3.0` / `GPL-2.0` / `LGPL-2.1`** | ★11,961 / ★5,147 / ★83 / ★15,800 / ★77 | **`REJECTED`** | Copyleft licenses incompatible with permissive/proprietary distribution. **Zero lines of code or direct shader/function translations** may be copied (high-level black-box UX/functional observation only). |
| `embedpdf/embed-pdf-viewer` & `embedpdf/runtime` | **Mixed Repo (`Apache-2.0` + `FCL-1.0-ALv2` Fair Core License)** | ★4,720 / ★23 | **`REJECTED`** | `LICENSE` explicitly warns `cloudpdf/server` is licensed under non-OSI Fair Core License (`FCL-1.0-ALv2`). Excluded to prevent monorepo license contamination and avoid ~5 MB extra PDFium WASM weight over `mozilla/pdf.js`. |
| `toeverything/AFFiNE` & `toeverything/blocksuite` | **Mixed Repo (Custom `packages/backend` license + `MPL-2.0` BlockSuite)** | ★82,700 / ★6,121 | **`REJECTED AS DEPENDENCY`** | Mixed commercial/EE backend license + massive block-editor dependency tree incompatible with lean CiaNotes architecture. |
| `Hopding/pdf-lib` (`pdf-lib@1.17.1`) | `MIT` *(Unmaintained since 2021 release)* | ★8,719 | **`REJECTED (SUPERSEDED)`** | Dormant upstream (`v1.17.1` released Nov 2021) lacking modern TypeScript/object-stream fixes; superseded by active drop-in MIT fork `@cantoo/pdf-lib@^2.11.0` (with Web Worker isolation). |
| `wojtekmaj/react-pdf`, `yjs/y-indexeddb`, `recogito/pdf-annotator-js`, `Laomai-codefee/inklayer-react`, `mensi/agentpdf`, `StrivenWord/agentpdf` | `MIT` / `BSD-3` *(Archived / Low-Maturity / Flawed)* | Various | **`REJECTED`** | `recogito/pdf-annotator-js` is **archived**; `agentpdf` repos have 0 stars / vibe-coded CLI code; `inklayer-react` has insufficient supply-chain maturity (40 stars); `y-indexeddb` creates 1 IndexedDB per page doc; `react-pdf` blocks custom `OffscreenCanvas` tile pooling and lagged transitive `pdf.js` CVE patches. |
| `@google/generative-ai` | Deprecated npm SDK | Legacy | **`REJECTED`** | Deprecated legacy Gemini SDK; **must** use `@google/genai@^3.9.0` exclusively on the server. |

---

## 3. Mandatory Multi-User, Asset, OAuth, Gemini & Packaging Security Controls (`R-SEC-01..03`)

`@planner` must embed all seven security control domains below into `04-cianotes-master-plan.md` as concrete architectural specifications and milestone acceptance gates.

### Control Domain 1 — Day-One Multi-User Tenant Isolation (`R-PROD-02`, `R-SEC-03`)
1. **Defense-in-Depth PostgreSQL Isolation (`user_id` + `FORCE ROW LEVEL SECURITY`):**
   - Every tenant-owned table (`folders`, `notebooks`, `yjs_documents`, `assets`, `user_stickers`, `review_cards`, `oauth_accounts`, `ai_usage_ledger`) **must** include `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE` and composite `(user_id, ...)` indexes.
   - Enable `ALTER TABLE <tbl> ENABLE ROW LEVEL SECURITY; ALTER TABLE <tbl> FORCE ROW LEVEL SECURITY;` with a tenant policy `USING (user_id = current_setting('app.current_user_id', true)::uuid) WITH CHECK (user_id = current_setting('app.current_user_id', true)::uuid)`.
   - All authenticated Drizzle queries execute inside a `withTenantContext(session.user.id, tx => ...)` transaction helper that validates `z.string().uuid().parse(userId)` and runs `SELECT set_config('app.current_user_id', $1, true)` (`is_local = true`, scoped strictly to the current transaction so pooled `pg` connections can never leak tenant context across requests!).
2. **Hocuspocus WebSocket Room Authorization:**
   - Room names follow strict canonical format `u:{userId}:nb:{notebookId}:meta` and `u:{userId}:nb:{notebookId}:p:{pageId}`.
   - `onAuthenticate` validates the Better Auth session token/cookie from the upgrade handshake, enforces `userId === session.user.id`, verifies `notebooks.user_id = session.user.id` in Postgres, and rejects unauthorized upgrades with `4403 Forbidden`.
   - Active WebSocket connections re-validate session validity every 5 minutes and terminate immediately upon user logout / session revocation.
3. **Search & Grounding Isolation (`Ask Notebook`):**
   - Full-text / RAG queries for *Ask Notebook* **must** filter `WHERE user_id = $1 AND notebook_id = $2` inside a `withTenantContext` RLS transaction so one user's study notes or PDF text can never bleed into another user's prompt context.
4. **Client Multi-Account Local Storage Isolation:**
   - Local `Dexie.js` databases (`cianotes_${userId}`) and OPFS directories (`/opfs/users/${userId}/blobs/`) are partitioned by `userId`. Service Worker `CacheStorage` caches **zero** `/api/*` user payloads.

### Control Domain 2 — `pdf.js` & `@cantoo/pdf-lib` Hardening (`R-SEC-02`, `R-PDF-02..04`)
1. **Mandatory `pdf.js` Configuration (`CVE-2024-4367` + `CVE-2026-16633` Defense):**
   - Pin `pdfjs-dist >= 6.5.438`.
   - Every `getDocument()` call **must** hardcode:
     ```ts
     getDocument({
       data,
       isEvalSupported: false,
       enableXfa: false,
       cMapUrl: '/assets/pdfjs/cmaps/',
       cMapPacked: true,
       standardFontDataUrl: '/assets/pdfjs/standard_fonts/',
     });
     ```
   - Never initialize `PDFScriptingManager` or `XfaLayer`. All tile/preview `page.render()` calls pass `annotationMode: AnnotationMode.DISABLE`. External links extracted from PDF pages are validated through a strict URL parser permitting **only** `https:` and `mailto:` schemes (blocking `javascript:`, `data:`, `blob:`, `file:`, `vbscript:`) and opened with `rel="noopener noreferrer"` (or Tauri `plugin-opener`).
2. **Mandatory `@cantoo/pdf-lib` Client Worker Isolation (`CWE-409` Decompression Bomb Defense):**
   - Execute `@cantoo/pdf-lib` **exclusively** inside `pdf-export.worker.ts` on the client — never on the Node.js API server.
   - Enforce a `30,000 ms` Worker execution watchdog (`worker.terminate()` on timeout) and pre-flight upload limits (`byteSize <= 150 MB`, `pageCount <= 1,000`).

### Control Domain 3 — Uploaded Covers, Images, GIFs, Stickers & On-Canvas Markdown/Math Sanitization (`R-SEC-02`, `R-DASH-03`, `R-CANVAS-04..07`)
1. **Strict Binary Upload Validation & Raw SVG Ban:**
   - Both client pre-flight and `POST /api/assets/presign-upload` + post-upload verification enforce strict **magic-byte signature inspection** (never trusting browser `File.type` or file extension alone):
     - `application/pdf`: `%PDF-` (`25 50 44 46 2D`), `<= 150 MB`
     - `image/png`: `89 50 4E 47 0D 0A 1A 0A`, `<= 15 MB`, dimensions `<= 8192 × 8192 px`
     - `image/jpeg`: `FF D8 FF`, `<= 15 MB`, dimensions `<= 8192 × 8192 px`
     - `image/webp`: `RIFF....WEBP`, `<= 15 MB`, dimensions `<= 8192 × 8192 px`
     - `image/gif`: `GIF87a` / `GIF89a`, `<= 15 MB`, dimensions `<= 2048 × 2048 px`, `<= 400` frames
   - **Raw `image/svg+xml` and `.html` / `.xml` uploads are strictly REJECTED** for Cover Studio custom art, canvas images, and uploaded stickers (eliminating `<script>`, `<foreignObject>`, SMIL `animate`, and `onload` stored XSS).
   - **Cover Studio Custom Cover Art (`R-DASH-03`):** Decoded via `createImageBitmap()` (strips EXIF GPS metadata and trailing polyglot payloads) and composited beneath procedural material grain/spine shading on `<canvas>`.
   - **Vector Personal Stickers (`R-CANVAS-03`, `R-CANVAS-07`):** Lasso-saved vector stickers store normalized CiaNotes `StrokeGroupSticker` JSON validated by `zod` and rendered through `@cianotes/canvas-engine` — never raw SVG markup.
2. **Markdown, Sticky Note, Table & Flashcard XSS Defense:**
   - Every Markdown render site (Canvas Text Boxes, Collapsible Sticky Notes, Table cells, Gemini Side Drawer responses, Review Deck `frontMarkdown`/`backMarkdown`) runs `marked (>= 18.4.1)` -> `KaTeX (>= 0.19.1, { trust: false, maxExpand: 1000 })` -> `DOMPurify (>= 3.5.1, IN_PLACE: false, FORBID_TAGS: ['script','style','iframe','object','embed','form','svg','foreignObject'], ALLOW_UNKNOWN_PROTOCOLS: false)`.

### Control Domain 4 — Signed Short-Lived Object Storage (Cloudflare R2 / S3) (`R-SEC-03`)
1. **Zero Public Buckets & Content-Addressed Tenant Prefixes:**
   - R2/S3 bucket is **100% private** (public bucket access blocked). Object keys are strictly scoped to `tenants/{userId}/blobs/{sha256}` (where `sha256` is verified against actual content).
2. **Short-Lived Presigned URLs & Safe Response Headers:**
   - Presigned `PUT` and `GET` URLs carry a maximum TTL of **`300 seconds` (5 minutes)** (`60 seconds` single-purpose HMAC URL when exporting an inline diagram crop to Google Docs `insertInlineImage`).
   - Presigned `PUT` binds exact `Content-Length` and allowlisted `Content-Type`.
   - Object downloads serve `X-Content-Type-Options: nosniff` and `Content-Disposition: attachment; filename="..."` (client fetches into `ArrayBuffer` / `Blob` / OPFS rather than navigating top-level browser tabs to storage URLs).
   - Bucket CORS policy restricts `AllowedOrigins` strictly to the production CiaNotes web origin and Tauri app origin (`tauri://localhost` / `http://tauri.localhost`), allowing only `GET`, `PUT`, `HEAD`.

### Control Domain 5 — Google OAuth Incremental Scopes & AES-256-GCM Server Token Vault (`R-SYNC-01`, `R-INT-01..02`, `R-SEC-03`)
1. **Least-Privilege Incremental OAuth (`PKCE S256` + `state`):**
   - **Stage 1 (Login):** Requests **only** `openid email profile`. Account linking between Email/Password and Google OIDC requires `email_verified === true` from Google's signed ID token.
   - **Stage 2 (Drive / Docs Action):** Requests incremental non-restricted scope **`https://www.googleapis.com/auth/drive.file`** (+ Google Picker for user-selected existing files, plus optional incremental `https://www.googleapis.com/auth/documents` only if pasting external Doc links without Picker) with `access_type=offline`, PKCE `S256`, and single-use cryptographic `state` cookie/nonce. **Restricted `drive` and `drive.readonly` scopes are prohibited.**
2. **AES-256-GCM Encrypted Refresh-Token Vault:**
   - OAuth `code` exchange and token refresh occur **exclusively on the Hono backend**.
   - `refresh_token` and short-lived `access_token` values stored in `oauth_accounts` are encrypted at rest using **AES-256-GCM** (`node:crypto`, random 96-bit IV per write, 128-bit auth tag, key-versioned `GOOGLE_OAUTH_KEK_V1` loaded from secret manager / server env, with user `user_id` bound as GCM Additional Authenticated Data `AAD` so ciphertext cannot even be transplanted across rows in Postgres!).
   - Refresh tokens are **never** sent to browser JS; Google Picker receives only a short-lived downscoped access token when actively opened by the user, and users have a 1-click *"Disconnect Google Drive & Revoke Token"* button calling Google's `/o/oauth2/revoke` endpoint and wiping the vault row.

### Control Domain 6 — Server-Side Gemini Proxy, Rate Limits & Prompt-Injection Containment (`R-INT-03..04`, `R-SEC-03`)
1. **Zero Client API Keys:**
   - `GEMINI_API_KEY` exists solely in the Hono backend process environment consumed by `@google/genai@^3.9.0`.
2. **Multi-Tier Rate Limiting & Payload Caps:**
   - Enforce authenticated session check + per-user sliding-window rate limits (e.g., `30 requests / 15 min` for `gemini-3-flash-preview` actions; `10 requests / 15 min` for `gemini-3-pro-preview` deep explanations) + daily per-user token budget tracked in `ai_usage_ledger` + request payload caps (`lassoPngBase64 <= 4 MB`, `pagesContext <= 120 KB`).
3. **Indirect Prompt-Injection Containment:**
   - Because imported PDFs may contain adversarial hidden text, Gemini requests run with **zero server-side tool/function-calling side effects** (pure text/JSON generation with `responseJsonSchema`), clearly delimit untrusted document text inside XML tags, validate JSON outputs with `zod`, and sanitize all rendered Markdown/KaTeX via Control Domain 3.

### Control Domain 7 — HTTP Security Headers, Strict CSP & Tauri v2 Desktop Hardening (`R-PROD-06`, `R-SEC-02..03`)
1. **Mandatory HTTP & Tauri Content Security Policy (No `'unsafe-eval'`!):**
   ```http
   Content-Security-Policy:
     default-src 'self';
     script-src 'self' 'wasm-unsafe-eval' https://apis.google.com;
     worker-src 'self' blob:;
     style-src 'self' 'unsafe-inline';
     font-src 'self' data:;
     img-src 'self' blob: data: https://*.r2.cloudflarestorage.com https://*.googleusercontent.com;
     connect-src 'self' https://<api-domain> wss://<api-domain> https://*.r2.cloudflarestorage.com https://www.googleapis.com;
     frame-src https://docs.google.com https://accounts.google.com;
     object-src 'none';
     base-uri 'self';
     form-action 'self';
     frame-ancestors 'none';
   ```
   *(Note: `https://apis.google.com` and `frame-src https://docs.google.com` are loaded dynamically/on-demand ONLY when the user invokes Google Picker; `'unsafe-eval'` is strictly prohibited everywhere so `pdf.js` `eval()` exploits are structurally blocked by the browser engine itself.)*
2. **Companion Transport Headers:**
   - `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`
   - `X-Content-Type-Options: nosniff`
   - `Referrer-Policy: strict-origin-when-cross-origin`
   - `Permissions-Policy: camera=(self), microphone=(), geolocation=(), payment=()` (`camera=(self)` enables phone study photo/scan capture `R-PROD-05` while blocking unused sensors).
3. **Tauri v2 Desktop Lockdown (`src-tauri/`):**
   - Pin `tauri >= 2.11.6`, `@tauri-apps/cli >= 2.13.0`.
   - `capabilities/default.json` grants **only**: `core:default`, `opener:allow-open-url` (scoped to `https://*`, `mailto:*`), `deep-link:default` (`cianotes://auth/callback`), `dialog:allow-open` / `dialog:allow-save` (`.pdf`, `.png`, `.jpg`, `.webp`, `.gif`), and Ed25519-verified `updater:default`. **`tauri-plugin-shell` and wildcard `fs` scopes are banned.**

---

## 4. Stage 2 Master Plan Verification Checklist (Pre-Flight Gate for `04-cianotes-master-plan.md`)

When `@planner` submits `04-cianotes-master-plan.md` (`[plan-ready]`), `sec-auditor` will verify 100% pass across:
- [ ] **Zero Rejected Dependencies:** No `tldraw`, no `@excalidraw/excalidraw` monolithic UI or `@excalidraw/sloppy`/`roughjs`, no `AGPL`/`GPL`/`LGPL` code, no `embedpdf`/`AFFiNE` mixed-license packages, no dormant `Hopding/pdf-lib`, no legacy `@google/generative-ai`, no `tauri-plugin-shell`.
- [ ] **Exact CVE Version Pins & Flags Present:** `pdfjs-dist >= 6.5.438` (`isEvalSupported: false`, `enableXfa: false`, `AnnotationMode.DISABLE`), `@cantoo/pdf-lib >= 2.11.0` (client Export Web Worker + `30s` watchdog), `tauri >= 2.11.6`, `better-auth >= 1.7.30` (unsafe plugins disabled), `hono >= 5.0.1` / `4.13.24`, `drizzle-orm >= 0.45.4`, `vite >= 8.4.2`, `marked >= 18.4.1`, `dompurify >= 3.5.1`, `katex >= 0.19.1` (`trust: false`), `nanoid >= 5.1.11`.
- [ ] **All 7 Security Control Domains Embedded:** Postgres `user_id` + `FORCE ROW LEVEL SECURITY` (`set_config(..., true)`), Hocuspocus `u:{userId}:*` room auth, magic-byte upload validation + raw SVG upload ban, 5-min presigned R2/S3 URLs, AES-256-GCM (+ `user_id` AAD) Google OAuth refresh-token vault with `drive.file` incremental scope, server-side `@google/genai` rate-limited proxy, and strict `'unsafe-eval'`-free CSP.
- [ ] **100% Product & Rubric Coverage (`R-PROD`, `R-UI`, `R-DASH`, `R-PAGE`, `R-CANVAS`, `R-PDF`, `R-SYNC`, `R-INT`, `SEAM-01..10`):** CiaNotes branding, Muji Stationery light theme + Comfy Night Desk dark mode, strict rectilinear `2–4px` anti-slop rules (zero pill buttons, zero glassmorphism, **zero `✦` AI sparkles**), orthographic front-view covers + Cover Studio texture compositing over uploaded art, Page Overview Grid, fixed physical pages v1 + zero-rewrite Infinite Page seam, textured pens + 6-gate Magic Scribble-to-Erase + Hold-to-Snap shapes/tables + Markdown boxes + hybrid collapsible sticky notes + GIFs w/ Focus Pause + Personal Sticker Drawer, non-destructive PDF interleaving/tiling/`multiply` highlighter/flattened export, HP Spectre Win11 + iPad + Phone matrix, Google Drive + Docs, Quiet Gemini Side Drawer + In-Notebook Review Deck, PWA + Tauri v2, and non-overlapping build-swarm milestones.
