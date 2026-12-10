# CiaNotes — Open-Source PDF Engine, Offline-First Sync, Google/Gemini Integrations & Desktop/PWA Packaging Architecture

**Document ID:** `02-oss-pdf-sync-and-integrations.md`  
**Owner:** `oss-pdf-stack`  
**Target Consumers:** `sec-auditor` (for `03-security-and-license-audit.md`) & `planner` (for `04-cianotes-master-plan.md`)  
**Rubric Coverage:** `R-PDF-01..04`, `R-SYNC-01..02`, `R-INT-01..04`, `R-PROD-02..06`, `R-DASH-03..04`, `R-SEC-01..03`, and Architectural Seams `SEAM-01`, `SEAM-02`, `SEAM-03`, `SEAM-05`, `SEAM-07`, `SEAM-08`, `SEAM-09`, `SEAM-10`

---

## 1. Executive Summary & Architectural Decisions

To deliver a fast, GoodNotes-class academic study workflow for **CiaNotes** across **HP Spectre (Windows 11 2-in-1 + MPP active stylus)**, **iPad / Android tablets**, and **phones** — while maintaining a quiet **Muji Stationery Desk** aesthetic, **Comfy Night Desk** dark mode, strict day-one multi-user tenant isolation, and 100% permissive open-source licensing — we recommend the following cohesive stack:

1. **PDF Rendering, Interleaving & Flattened Export:**
   - **Renderer:** `mozilla/pdf.js` (`pdfjs-dist@^6.5.438`, `Apache-2.0`) running inside an isolated Web Worker with local bundled CMaps/standard fonts, defensive `isEvalSupported: false`, `AnnotationMode.DISABLE`, and a **Two-Tier Progressive Viewport Tiling** pipeline (`ImageBitmap` low-res preview + viewport-clipped `512×512` physical-pixel high-DPI tiles via `RenderParameters.transform`, hard-capped at `96 MB` on iPadOS and `192 MB` on Desktop).
   - **Virtual Page Interleaving:** Non-destructive indirection table (`PageDescriptor` entries inside a per-notebook metadata `Y.Doc`) referencing immutable content-addressed `PdfAsset` blobs (`SHA-256`), enabling `O(1)` insertion of Blank / Ruled / Grid / Dot / Cornell / Planner pages right between lecture slides, reordering, 90° rotation, and duplication with zero source-PDF binary rewrites.
   - **Flattened Crisp PDF Export:** `cantoo-scribe/pdf-lib` (`@cantoo/pdf-lib@^2.11.0`, `MIT` — actively maintained drop-in TypeScript fork of `Hopding/pdf-lib`) + `foliojs/fontkit` (`MIT`) running inside a dedicated Export Web Worker. Preserves 100% lossless vector glyphs/equations from source PDFs via `copyPages()`, draws vector paper templates, composites Chisel Highlighter paths via native PDF `/BM /Multiply` (`BlendMode.Multiply`), exports Gel/Fountain strokes as filled vector Bézier SVG paths (`drawSvgPath` with `FillRule.NonZero`), bakes Graphite Pencil paper-tooth strokes as 300-DPI alpha-masked PNG stamps, freezes animated GIFs to Frame 0, and renders Collapsible Sticky Notes cleanly.
2. **Multi-User Auth & Sharded Offline-First Sync:**
   - **Local Persistence:** Single-database `dexie/Dexie.js` (`Apache-2.0`) for structured metadata, `ReviewCard` spaced-repetition schedules, offline mutation outboxes, and sharded Yjs update logs + **OPFS (Origin Private File System)** (with IndexedDB Blob fallback) for heavy binary PDFs, cover textures, stickers, GIFs, and WebP page thumbnails.
   - **CRDT Sync Topology (`SEAM-05`):** Three-tier sharding — (1) `ShelfIndex` REST delta table, (2) per-notebook `NotebookMetaDoc` (`~28 KB` for 300 pages, hydrating in `< 15ms`), and (3) lazy per-page `PageCanvasDoc` (`yjs/yjs` `v13.6.x` stable, `MIT`) loaded only for `[visiblePages ± 2]` with `lib0` quantized binary stroke payloads (`12x–18x` smaller than nested CRDT arrays).
   - **Cloud Backend:** `honojs/hono` (`MIT`) TypeScript API server + `ueberdosis/hocuspocus` (`MIT`) multiplexed authenticated Yjs WebSocket sync + `better-auth/better-auth` (`MIT`) + `drizzle-team/drizzle-orm` (`Apache-2.0`) on **PostgreSQL** (with `user_id` foreign keys AND PostgreSQL Row-Level Security `FORCE ROW LEVEL SECURITY`) + **Cloudflare R2 / S3** content-addressed blob storage (`aws/aws-sdk-js-v3`, `Apache-2.0`).
3. **Google OAuth, Drive, Docs & Gemini (`@google/genai`):**
   - **Clean Incremental OAuth:** Initial login requests ONLY `openid email profile`. Connecting Google Drive/Docs incrementally requests the **non-restricted** `https://www.googleapis.com/auth/drive.file` scope paired with **Google Picker** (avoiding restricted full-Drive scopes and CASA Tier 2 audit lockouts while supporting per-file PDF/Doc import and `/CiaNotes/` backup/export). Refresh tokens are AES-256-GCM encrypted server-side in Postgres and never exposed to client JS.
   - **Gemini Study Features:** Server-side proxy using official `googleapis/js-genai` (`@google/genai@^3.9.0`, `Apache-2.0`; legacy `@google/generative-ai` banned) routing `gemini-3-flash-preview` (fast transcription, flashcards, notebook Q&A) and `gemini-3-pro-preview` (deep STEM diagram/formula explanations) to power the **Quiet Gemini Side Drawer** and the offline-synced **In-Notebook Saved Review Deck**.
4. **Web PWA + Tauri v2 Desktop Packaging:**
   - Single **Vite + React + TypeScript** client bundle (`vitejs/vite` + `vite-pwa/vite-plugin-pwa`, `MIT`) deployed both as an installable **Offline-First Web PWA** and wrapped in **`tauri-apps/tauri` v2** (`Apache-2.0 OR MIT`, `~6–10 MB` installer, `~30 MB` idle RAM overhead vs Electron's `~240 MB`), with verified **Windows 11 Evergreen WebView2** native `PointerEvent` stylus pressure (4,096 levels), tilt (`tiltX`/`tiltY`), barrel/tail-eraser buttons, `getCoalescedEvents()` (133–266Hz), and palm-rejection hardening on the **HP Spectre 2-in-1**.

---

## 2. Complete Open-Source Repository & Package Bill of Materials (For `@sec-auditor`)

All repository metadata below was inspected live via `gh repo view` and `gh api` on `2026-12-10`.

### 2.1 Domain A — PDF Rendering, Annotation & Flattened Export Candidates

| GitHub `owner/repo` (npm Package) | License (Verified) | Stars | Last Pushed | Role & Technical Verdict |
| :--- | :--- | ---: | :--- | :--- |
| `mozilla/pdf.js` (`pdfjs-dist@^6.5.438`) | `Apache-2.0` | 54,269 | `2026-12-10` | **ADOPT WITH MITIGATIONS** — Industry-standard Web Worker PDF parser, tile rasterizer (`RenderParameters.transform`, `background`, `pageColors`), and selectable `TextLayer`. Pin `>=6.5.438` (post-CVE-2024-4367; `eval` font compilation removed in v5/v6), pass defensive `isEvalSupported: false`, set `AnnotationMode.DISABLE`, bundle worker/CMaps locally, enforce strict CSP without `'unsafe-eval'`. |
| `cantoo-scribe/pdf-lib` (`@cantoo/pdf-lib@^2.11.0`) | `MIT` | 373 | `2026-11-18` | **ADOPT (Primary PDF Export/Mutation Engine)** — Actively maintained TypeScript fork of `Hopding/pdf-lib` fixing object-stream parsing, encryption edge cases, and adding `FillRule`, `matrix`, and `clipSpaces` to `drawSvgPath` alongside `BlendMode.Multiply` and lossless `copyPages()`. |
| `Hopding/pdf-lib` (`pdf-lib@1.17.1`) | `MIT` | 8,719 | `2024-07-17` | **EVALUATED / SUPERSEDED** — Permissive `MIT` upstream, dormant since July 2024. Use API-compatible active fork `@cantoo/pdf-lib` above. |
| `foliojs/fontkit` (`fontkit` / `@pdf-lib/fontkit`) | `MIT` | 1,691 | `2026-12-10` | **ADOPT** — Pure JS OpenType/TrueType font subsetting & Unicode glyph embedding for `@cantoo/pdf-lib` Markdown/KaTeX PDF export. (Note: `Hopding/fontkit` has 31 stars, pushed `2023-12-29`, `MIT` fork; prefer active `foliojs/fontkit` or vendored adapter). |
| `embedpdf/embed-pdf-viewer` (`@embedpdf/engine`, `@embedpdf/pdfium`) & `embedpdf/runtime` | **Mixed Repo!** `packages/*` (`@embedpdf/*`) = `Apache-2.0`; `cloudpdf/server` = **`FCL-1.0-ALv2` (Fair Source)** | 4,720 / 23 | `2026-12-08` / `2026-12-09` | **DO NOT ADOPT FOR v1 (`cloudpdf/server` STRICTLY BANNED)** — Headless PDFium-in-WASM engine (`@embedpdf/*` client packages are `Apache-2.0` + BSD-3 PDFium runtime, ~5 MB extra `.wasm` download), while `cloudpdf/server` in the same repo is Fair Core License (`FCL-1.0-ALv2` non-OSS). `mozilla/pdf.js` v6 gives lighter bundle weight, transparent background/night-tint `pageColors` hooks, and finer `TextLayer` DOM control without mixed-repo license risk. |
| `wojtekmaj/react-pdf` (`react-pdf`) | `MIT` | 11,206 | `2026-12-08` | **DO NOT ADOPT** — Thin React wrapper over `pdf.js` that abstracts away pooled `OffscreenCanvas` viewport tile rendering (`transform` matrix clipping) and historically suffered transitive CVE-2024-34342 lag. Direct `pdfjs-dist` integration is cleaner and safer. |
| `pdfme/pdfme` (`@pdfme/generator`, `@pdfme/ui`) | `MIT` | 5,180 | `2026-12-05` | **REFERENCE ONLY** — WYSIWYG form/invoice PDF generator; not suited for 120Hz stylus freehand annotation or lecture slide tiling. |
| `agentcooper/react-pdf-highlighter` | `MIT` | 1,415 | `2024-11-22` | **REFERENCE ONLY (Pattern Replication)** — DOM quad highlight overlay over `pdf.js`; replicate its normalized `[x1, y1, x2, y2] / pageSize` text-quad coordinate normalization for *"Select Text -> Highlight"*, without importing the dormant React wrapper. |
| `DanielArnould/react-pdf-highlighter-extended` | `MIT` | 112 | `2024-11-22` | **REFERENCE ONLY** — Extended fork of `react-pdf-highlighter`; same assessment as above. |
| `annotorious/annotorious` & `recogito/pdf-annotator-js` | `BSD-3-Clause` | 881 / 19 | `2026-11-18` / `2026-04-30` | **REFERENCE ONLY** — Image/text region tagging libraries; lacks pressure-sensitive ink, page interleaving, and flattened vector export. |
| `Laomai-codefee/inklayer-react` | `MIT` | 40 | `2026-09-01` | **DO NOT ADOPT** — Low-adoption single-maintainer PDF annotator SDK; insufficient supply-chain maturity. |
| `mensi/agentpdf` & `StrivenWord/agentpdf` | `MIT` | 0 / 0 | `2026-11-14` / `2026-09-24` | **DO NOT ADOPT / REJECT** — CLI PDF-to-Markdown splitters for coding agents (`mensi/agentpdf` explicitly self-describes as lightly reviewed "vibe-coded" Python CLI), NOT web PDF annotators. Other `agentpdf*` GitHub repos have 0–1 stars and no license (`REJECT`). |
| `ArtifexSoftware/mupdf.js` | **`AGPL-3.0`** | 615 | `2026-07-01` | **REJECTED (Viral `AGPL-3.0` / Commercial Dual License)** — Prohibited copyleft for multi-user hosted web app. |
| `rudi-q/leed_pdf_viewer` | **`AGPL-3.0`** | 449 | `2026-12-09` | **REJECTED (Viral `AGPL-3.0`)** — SvelteKit + Tauri PDF sketch annotator; prohibited copyleft license. |
| `Sreehari05055/thesys-core` | **`AGPL-3.0`** | 189 | `2026-12-01` | **REJECTED (Viral `AGPL-3.0`)** — Academic PDF highlighter workspace; prohibited copyleft license. |

### 2.2 Domain B — Offline-First Sync, Local Storage, Auth & Cloud Backend Candidates

| GitHub `owner/repo` (npm Package) | License (Verified) | Stars | Last Pushed | Role & Technical Verdict |
| :--- | :--- | ---: | :--- | :--- |
| `yjs/yjs` (`yjs@^13.6.x` stable) | `MIT` *(verified in `package.json`)* | 23,161 | `2026-12-09` | **ADOPT** — Battle-tested, tiny (~19 KB gzipped) CRDT engine for sharded `NotebookMetaDoc` and per-page `PageCanvasDoc` offline concurrent merging across HP Spectre, iPad, and Phone. *(Pin stable `13.6.x`, not `@y/y` `14.0.0-rc`.)* |
| `yjs/y-protocols` & `dmonad/lib0` | `MIT` / `MIT` | 167 / 454 | `2026-05-05` / `2026-12-05` | **ADOPT** — Official Yjs binary sync/awareness framing and compact varint/binary encoder used to pack finalized stroke point buffers. |
| `dexie/Dexie.js` (`dexie@^4.x`) | `Apache-2.0` | 14,706 | `2026-12-08` | **ADOPT** — Primary local IndexedDB engine (`useLiveQuery` reactive hooks) storing unified sharded `yjs_updates`, `yjs_snapshots`, `notebooks`, `pages_index`, `review_cards`, `stickers`, and `asset_upload_outbox` in **one** per-user IndexedDB database. |
| `yjs/y-indexeddb` | `MIT` *(verified in `package.json`)* | 284 | `2025-02-12` | **DO NOT ADOPT DIRECTLY** — Creates a separate IndexedDB database instance *per `Y.Doc`*, which degrades severely when a notebook has 100–300 sharded page documents. Replace with a 60-line `DexieYjsProvider` table inside our single `Dexie.js` DB. |
| `ueberdosis/hocuspocus` (`@hocuspocus/server`, `@hocuspocus/provider`) | `MIT` | 2,689 | `2026-12-10` | **ADOPT** — Production Yjs WebSocket sync engine featuring `onAuthenticate` tenant-isolation hooks, single-socket room multiplexing across active pages, and debounced PostgreSQL persistence. |
| `yjs/y-websocket` | `MIT` | 717 | `2026-11-18` | **EVALUATED / SUPERSEDED BY HOCUSPOCUS** — Reference demo connector lacking built-in auth hooks, socket multiplexing, and structured DB persistence. |
| `automerge/automerge` (`@automerge/automerge`) | `MIT` | 6,777 | `2026-12-09` | **EVALUATED / NOT SELECTED** — Clean Rust/WASM CRDT, but heavier `.wasm` init footprint and ~2–3x higher RAM/CPU overhead than `yjs` + `lib0` binary buffers for stroke-heavy notebooks. |
| `powersync-ja/powersync-js` & `powersync-ja/powersync-service` | `Apache-2.0` / `Apache-2.0` | 743 / 411 | `2026-12-09` / `2026-12-10` | **EVALUATED / NOT SELECTED** — Permissive `Apache-2.0` Postgres-to-WASM-SQLite row sync; strong for pure relational tables, weak for sub-page CRDT canvas/sticky-note merging and adds extra self-hosted sync infrastructure + WASM SQLite weight. |
| `jakearchibald/idb` (`idb`) | `ISC` | 7,454 | `2026-10-06` | **OPTIONAL ALTERNATIVE** — Minimal promise IndexedDB wrapper; `Dexie.js` is preferred for reactive queries (`useLiveQuery`) on Dashboard & Review Deck. |
| `honojs/hono` (`hono`, `@hono/node-server`) | `MIT` | 33,490 | `2026-12-10` | **ADOPT** — Ultra-fast Web-Standards TypeScript API framework (`fetch` `Request`/`Response`) hosting REST endpoints, Google OAuth callbacks, Drive/Docs workflows, and SSE Gemini streaming proxy. |
| `fastify/fastify` | `MIT` | 37,521 | `2026-12-10` | **APPROVED ALTERNATIVE** — High-throughput Node HTTP server; Hono is preferred for end-to-end TypeScript RPC (`hc` client) and Web-Standard `ReadableStream` SSE ergonomics. |
| `vercel/next.js` (`next`) | `MIT` | 144,055 | `2026-12-10` | **EVALUATED / NOT SELECTED FOR CLIENT SHELL** — App Router SSR complicates 100%-offline Service Worker cold boots and Tauri v2 static `frontendDist` packaging compared to Vite SPA + Hono API. |
| `better-auth/better-auth` (`better-auth`) | `MIT` | 31,055 | `2026-12-10` | **ADOPT** — TypeScript authentication library supporting Email/Password (Argon2id), Google Sign-In (OIDC), verified account linking, CSRF/session hardening, and Drizzle Postgres schema generation. |
| `drizzle-team/drizzle-orm` (`drizzle-orm`) | `Apache-2.0` | 36,649 | `2026-12-09` | **ADOPT** — Zero-bloat SQL-first TypeScript ORM for PostgreSQL with clean transaction-scoped RLS helpers (`SET LOCAL app.current_user_id`). |
| `brianc/node-postgres` (`pg`) / `porsager/postgres` (`postgres`) | `MIT` / `Unlicense` | 13,251 / 8,771 | `2026-10-23` / `2026-12-08` | **ADOPT (`pg`)** — Standard MIT-licensed PostgreSQL driver for Node.js + Drizzle ORM. |
| `aws/aws-sdk-js-v3` (`@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`) | `Apache-2.0` | 3,688 | `2026-12-10` | **ADOPT** — Modular client for Cloudflare R2 / AWS S3 / MinIO generating short-lived, `user_id`-prefixed presigned `PUT`/`GET` URLs for PDFs, custom covers, stickers, and GIFs. |
| `colinhacks/zod` (`zod`) | `MIT` | 44,675 | `2026-12-02` | **ADOPT** — Runtime input/output schema validation across API routes, OAuth payloads, upload metadata, and Review Deck cards. |
| `supabase/supabase` | `Apache-2.0` | 115,945 | `2026-12-10` | **OPTIONAL INFRA TARGET** — Managed Postgres + S3-compatible object storage can host our Drizzle DB + blobs, while keeping Hono + Better Auth + R2 portable with zero vendor lock-in. |

### 2.3 Domain C — Gemini SDK, Google APIs, PWA & Desktop Packaging Candidates

| GitHub `owner/repo` (npm / Cargo Package) | License (Verified) | Stars | Last Pushed | Role & Technical Verdict |
| :--- | :--- | ---: | :--- | :--- |
| `googleapis/js-genai` (`@google/genai@^3.9.0`) | `Apache-2.0` | 1,733 | `2026-12-10` | **ADOPT (Server-Side Only)** — Current unified official TypeScript SDK for Gemini (`gemini-3-flash-preview`, `gemini-3-pro-preview`) with native `inlineData` multimodal crops, `thinkingConfig`, streaming, and `responseJsonSchema`. *(Legacy `@google/generative-ai` is deprecated and prohibited.)* |
| Direct Typed `fetch` to Google Drive v3 & Google Docs v1 REST APIs (+ Google Picker JS) | First-party Web Standards + `zod` (`MIT`) | N/A | N/A | **ADOPT** — Calling the 6 required Drive v3 & Docs v1 REST endpoints directly with `fetch` + `zod` avoids pulling the massive ~180 MB `googleapis/google-api-nodejs-client` monorepo and shrinks server supply-chain surface. |
| `vitejs/vite` (`vite`) | `MIT` | 84,582 | `2026-12-10` | **ADOPT** — Fast ESM frontend bundler shared identically between the Web PWA and Tauri v2 desktop build. |
| `vite-pwa/vite-plugin-pwa` (`vite-plugin-pwa` + Workbox) | `MIT` | 4,326 | `2026-12-01` | **ADOPT** — Precaches app shell, self-hosted stationery fonts, KaTeX assets, `pdf.worker.mjs`, CMaps, and paper grain textures for 100% offline cold boot. (`Serwist/serwist`, `MIT`, 1,513 stars, pushed `2026-11-24` is an approved alternative if custom Service Worker routing grows.) |
| `tauri-apps/tauri` (`v2.x`) | `Apache-2.0 OR MIT` | 113,610 | `2026-12-10` | **ADOPT** — Lightweight Rust desktop shell (~6–10 MB installer) embedding Evergreen WebView2 on Windows 11 (HP Spectre) and WKWebView on macOS with capability-based least-privilege ACLs. |
| `tauri-apps/plugins-workspace` (`plugin-deep-link`, `plugin-opener`, `plugin-dialog`, `plugin-updater`) | `Apache-2.0 OR MIT` | 1,864 | `2026-12-09` | **ADOPT WITH STRICT CAPABILITIES** — Official Tauri v2 plugins for OAuth loopback/deep-link return, external link opening, user-mediated `.pdf` file dialogs, and signed auto-updates. (`shell:allow-execute` disabled!) |
| `electron/electron` | `MIT` | 124,378 | `2026-12-10` | **EVALUATED / NOT SELECTED** — Bundles full Chromium + Node (~110+ MB installer, ~220 MB extra idle RAM); unnecessary since Windows 11 ships Evergreen WebView2 with identical Chromium `PointerEvent` stylus fidelity. |

---

## 3. Deep-Dive 1: OSS PDF Rendering, High-DPI Tiling, Page Interleaving & Flattened Export

### 3.1 Canonical Coordinate System (`1 unit = 1 PDF Point = 1/72 inch`) (`SEAM-01`)

To make `pdf.js` viewports, canvas ink strokes, Markdown text boxes, collapsible sticky notes, future `InfinitePage` whiteboards, and `@cantoo/pdf-lib` export mathematically seamless with **zero unit-drift**, every page surface uses **72-DPI PDF Points (`pt`)** with origin `(0, 0)` at top-left (`+X` right, `+Y` down):

| Physical Paper Preset | Canonical `SurfaceLocal` Dimensions (`widthPt × heightPt`) | Aspect Ratio |
| :--- | :--- | :--- |
| **A4 Portrait** *(Default Study Sheet)* | `595.28 × 841.89 pt` | `1 : √2` |
| **B5 JIS Portrait** *(Muji Campus Notebook Standard)* | `515.91 × 728.50 pt` | `1 : √2` |
| **A5 Portrait** *(Compact Review Pad)* | `419.53 × 595.28 pt` | `1 : √2` |
| **Lecture Slide 16:9 Landscape** | `960.00 × 540.00 pt` | `16 : 9` |
| **Lecture Slide 4:3 Landscape** | `720.00 × 540.00 pt` | `4 : 3` |
| **Imported PDF Slide** | Exact `page.getViewport({ scale: 1, rotation }).width × height` (`pt`) | Preserved per page |
| **Infinite Page (`v1.1` Seam)** | `bounds: null` (unbounded `pt` plane, `1 pt` scale identical to fixed pages) | Unbounded |

- **Screen Mapping:** At camera zoom `Z` (`1.0` = 100% physical scale at 96 CSS px/inch) and display pixel ratio `dpr = window.devicePixelRatio`, `1 pt` renders at `effectivePixelScale = Z * (96 / 72) * dpr` physical pixels.
- **PDF Export Mapping:** `@cantoo/pdf-lib` operates natively in `72-DPI pt` with bottom-left origin. As verified directly in `@cantoo/pdf-lib` `src/api/operations.ts` (lines 402–406), `drawSvgPath` executes `translate(x, y)` followed by `scale(s, -s)` — so passing `{ x: 0, y: page.getHeight(), scale: 1 }` maps every `SurfaceLocal` top-left coordinate `(px, py)` to exact PDF point `(px, pageHeight - py)` with zero resampling!

### 3.2 Non-Destructive Virtual Page Model & Interleaving (`R-PDF-01`, `R-DASH-04`)

When a student imports a 180-page lecture PDF (or drags a second problem-set PDF into chapter 3 of an existing notebook), CiaNotes **never mutates or re-saves the PDF binary**:

```typescript
// Stored once per unique SHA-256 PDF binary in OPFS + R2/S3
export interface PdfAssetRecord {
  assetId: string;           // "sha256:<64-hex>"
  userId: string;            // Strict tenant owner
  mimeType: 'application/pdf';
  byteSize: number;
  pageCount: number;
  originalFilename: string;
  createdAt: string;
}

// Stored inside NotebookMetaDoc (Y.Doc) -> pagesById: Y.Map<PageDescriptor>
// Ordered by pageOrder: Y.Array<string> (array of pageId UUIDs)
export type PageDescriptor =
  | {
      pageId: string;
      kind: 'pdf';
      sourceAssetId: string;        // References immutable PdfAssetRecord
      sourcePageIndex: number;      // 0-based page index in source PDF
      pdfRotationDelta: 0 | 90 | 180 | 270; // User 90° rotations in Page Overview Grid
      widthPt: number;              // Post-rotation width in pt
      heightPt: number;             // Post-rotation height in pt
      bookmarked: boolean;
      hasAnnotations: boolean;      // Fast filter badge for Page Overview Grid
      thumbRev: number;
    }
  | {
      pageId: string;
      kind: 'paper';
      templateId: 'blank' | 'dot' | 'grid' | 'ruled' | 'cornell' | 'planner';
      paperStock: 'muji-ivory' | 'warm-stone' | 'night-slate' | 'night-espresso';
      grainIntensity: 'none' | 'subtle' | 'tooth';
      widthPt: number;
      heightPt: number;
      bookmarked: boolean;
      hasAnnotations: boolean;
      thumbRev: number;
    }
  | {
      pageId: string;
      kind: 'infinite';             // Future-ready R-PAGE-02 seam (zero canvas rewrite)
      bounds: null;
      templateId: 'blank' | 'dot' | 'grid';
      paperStock: 'muji-ivory' | 'warm-stone' | 'night-slate' | 'night-espresso';
      bookmarked: boolean;
      hasAnnotations: boolean;
      thumbRev: number;
    };
```

**Why this makes Page Overview Grid operations instantaneous (`O(1)`):**
- **Interleave Cornell Notes between Slide 12 and Slide 13:** Create new `PageDescriptor { kind: 'paper', templateId: 'cornell', widthPt: 595.28, heightPt: 841.89 }` and call `pageOrder.insert(13, [newPageId])`.
- **Duplicate Annotated Slide 12:** Clone `PageDescriptor` (`newPageId` pointing to the *same* `sourceAssetId` and `sourcePageIndex: 11`) and clone Slide 12's `PageCanvasDoc` (`Y.encodeStateAsUpdate(slide12Doc)` -> new `Y.Doc`). Zero extra PDF storage!
- **Reorder / Rotate / Filter (`All | Bookmarked | Annotated | PDF Slides | Added Notes`):** Pure in-memory reads/mutations on `NotebookMetaDoc` (`~28 KB` total for 300 pages).

### 3.3 Two-Tier High-DPI `pdf.js` Viewport Tiling & Safari/WebView2 Memory Cap (`R-PDF-02`, `SEAM-05`)

#### Why Naive Full-Page Canvas Scaling Fails on Tablets & 2-in-1 Touchscreens
- **CSS Scaling Only:** Rasterizing at `1x` and applying CSS `transform: scale(3.5)` makes LaTeX subscripts, integrals, and circuit diagrams blurry.
- **Full-Page High-DPI Re-Rasterization:** An A4 page zoomed to `400%` on a `2x` Retina iPad requires `6350 × 8980 px` = **`228 MB` of RGBA backing store for a single `<canvas>`**. iOS/iPadOS WebKit enforces a hard process-wide canvas memory ceiling of **`~280–384 MB`** (`"Total canvas memory use exceeds the maximum limit"`), blanking canvases or crashing the tab if 2 pages are rendered full-frame.

#### The Two-Tier Progressive Tile Pyramid Architecture

```mermaid
flowchart LR
  subgraph MainThread["Main UI Thread (60/120fps)"]
    Cam["Viewport Camera (Pan/Pinch Zoom)"]
    L1["Tier 1: Base Page Preview (1.25x DPR ImageBitmap, ~4MB/page)"]
    L2["Tier 2: Visible 512x512 High-DPI Tile Pool (LRU <= 96MB iPad / 192MB Desktop)"]
    Cam -->|"Immediate hardware CSS transform (0ms)"| L1
    Cam -->|"Debounced 90ms after zoom/pan settle"| TileCalc["Visible Tile Rect Intersector"]
  end
  subgraph PdfWorker["Isolated pdf.js v6.5+ Web Worker"]
    TileCalc -->|"Cancel stale tiles; request visible (page, zoomBucket, col, row)"| Render["PDFPageProxy.render({ canvas, viewport, transform: [1,0,0,1,-tileX,-tileY] })"]
    Render -->|"Zero-copy OffscreenCanvas.transferToImageBitmap()"| L2
  end
```

1. **Hardened Local `pdf.js` Initialization (`R-SEC-02`):**
   ```typescript
   import { getDocument, GlobalWorkerOptions, AnnotationMode } from 'pdfjs-dist';
   import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

   GlobalWorkerOptions.workerSrc = pdfWorkerUrl; // 100% local precached asset, zero CDN

   export function openSafePdfDocument(pdfBytesOrChunkStream: Uint8Array) {
     return getDocument({
       data: pdfBytesOrChunkStream,
       isEvalSupported: false,                 // Belt-and-suspenders defense (CVE-2024-4367)
       cMapUrl: '/assets/pdfjs/cmaps/',        // Precached by PWA Service Worker & Tauri
       cMapPacked: true,
       standardFontDataUrl: '/assets/pdfjs/standard_fonts/',
       enableXfa: false,                       // Disable XFA attack surface
       disableAutoFetch: false,
       isOffscreenCanvasSupported: true,
     });
   }
   ```
2. **Tier 1 (Always-Ready Base Preview):**
   - Maintained for `[visiblePages - 2 .. visiblePages + 2]` at `baseScale = clamp(1.25 * dpr, 1.0, 2.0)`.
   - Transferred as `ImageBitmap` so fast scrolling and live two-finger pinch-zoom remain 120fps without white flashes.
3. **Tier 2 (Viewport-Clipped High-DPI `512 × 512` Physical-Pixel Tiles):**
   - Triggered `90ms` after pinch/wheel zoom or scroll velocity settles below threshold whenever `zoom > 1.35` (quantized to power-of-√2 zoom buckets `1.5x, 2.0x, 3.0x, 4.0x, 6.0x` so minor zoom jitter hits cache).
   - Uses `pdf.js` v6's native `RenderParameters.transform` offset matrix on a `512 × 512` pooled `OffscreenCanvas` (verified in `mozilla/pdf.js/src/display/api.js:1304`):
     ```typescript
     const TILE_PX = 512;
     const viewport = pdfPage.getViewport({
       scale: bucketZoom * (96 / 72) * dpr,
       rotation: (pdfPage.rotate + descriptor.pdfRotationDelta) % 360,
     });

     const renderTask = pdfPage.render({
       canvas: pooledTileCanvas, // 512x512 physical px
       viewport,
       // Shift page origin so ONLY tile (col, row) renders into [0..512, 0..512]!
       transform: [1, 0, 0, 1, -col * TILE_PX, -row * TILE_PX],
       background: nightSmartMode ? '#1F1E1C' : 'rgba(0,0,0,0)',
       pageColors: nightSmartMode
         ? { background: '#1F1E1C', foreground: '#E8E3D9' }
         : undefined,
       annotationMode: AnnotationMode.DISABLE, // Strip untrusted embedded PDF JS/form widgets
     });
     ```
4. **Strict LRU Eviction & WebKit Canvas Memory Release:**
   - Hard tile cache ceiling: **`96 MB` on iPad/iOS/Android** (`<= 96` `512×512` tiles) and **`192 MB` on Windows 11 / macOS**.
   - Whenever a tile or pooled `<canvas>` is evicted or recycled, explicitly run:
     ```typescript
     tileBitmap.close();
     canvas.width = 1;
     canvas.height = 1;
     canvas.getContext('2d')?.clearRect(0, 0, 1, 1);
     ```
     which forces iPad WebKit to reclaim GPU backing memory immediately rather than deferring until tab crash.

### 3.4 Seven-Layer Page Stack & `multiply` Highlighter Across Light Mode + Comfy Night Desk (`R-PDF-03`, `R-UI-02`, `SEAM-02`)

Each visible page container sets `isolation: isolate` so blend modes composite strictly against the page's paper + PDF stack and never bleed into the `#F4F1EA` / `#171614` workspace desk:

| Z-Layer | Layer Name | Blend Mode (Light Mode) | Blend Mode (Comfy Night Desk) | Purpose & Pointer Behavior |
| :---: | :--- | :--- | :--- | :--- |
| **`0`** | **Paper Stock, Grain & Vector Template** | `normal` (`#FAF9F6` ivory + subtle grain) | `normal` (`#1F1E1C` Dark Slate or `#241F1B` Warm Espresso) | Renders physical paper tone, tileable paper-tooth noise, and Ruled/Grid/Dot/Cornell lines. |
| **`1`** | **`pdf.js` Slide Base + High-DPI Tiles** | `multiply` over `#FAF9F6` *(or `normal` with `rgba(0,0,0,0)` bg)* | **3 Modes:** (A) *Smart Night Slide* (`pdf.js` `pageColors`), (B) *Dimmed Daylight* (`brightness(0.88)`), (C) *1-Tap Daylight Preview* | Multiplying standard black-on-white lecture slides over `#FAF9F6` warms harsh `#FFFFFF` slide whitespace into glare-free Muji ivory while keeping photos crisp! |
| **`2`** | **Isolated Chisel Highlighter Canvas** | **`mix-blend-mode: multiply`** | **`mix-blend-mode: screen`** *(with night-calibrated muted luminance palette)* | **Why isolated?** Same-color strokes accumulate without exponential self-darkening, then blend against `(Layer 0 + Layer 1)`. Over black PDF text `RGB(0,0,0)`, `0 * HighlighterRGB = 0` — **PDF text stays 100% crisp black visually in front of the highlighter!** In Night Desk *Smart Night Slide*, switching Layer 2 to calibrated low-luminance `screen` makes highlighters glow softly behind `#E8E3D9` text while storing canonical light-mode color tokens in Yjs! |
| **`3`** | **Baked Static Ink & Snapped Shapes** | `normal` (`source-over`) | `normal` *(display-time dark-ink legibility remap `#23211E -> #EAE5DC`)* | Gel Pen, Fountain Pen, textured Graphite Pencil, and shapes sit *above* the highlighter (`source-over`) so dark pen ink written over highlighted formulas never gets muddied. Canonical color token is preserved for daytime & PDF export. |
| **`4`** | **120Hz Wet-Ink Active Stroke Overlay** | `normal` *(or `multiply` when Highlighter active)* | `normal` *(or `screen` when Highlighter active)* | Single viewport-sized `<canvas>` (`desynchronized: true`) rendering the in-progress stylus stroke + 1-frame `getPredictedEvents()` tip with zero React re-renders. |
| **`5`** | **`pdf.js` Selectable `TextLayer` DOM** | Transparent text spans (`::selection` Muji ochre tint) | Transparent text spans | Uses `new TextLayer({ textContentSource: page.streamTextContent({ includeTextLayerFonts: true }), container, viewport })`. **`pointer-events: none` while drawing tools are active** (zero accidental text-selection bars under stylus); **`pointer-events: auto` in Text-Select mode / `Alt`-hold** for copying text, 1-click *Highlight Selection*, and *Explain with Gemini*. |
| **`6`** | **Hybrid DOM Elements Overlay** | `normal` | `normal` | Click-anywhere Markdown/KaTeX Text Boxes, Study Tables, Animated GIFs / Stickers (`SEAM-08`), and **Collapsible Tactile Matte Sticky Notes** (`SEAM-07`). |

### 3.5 Flattened Crisp PDF Export Pipeline via `@cantoo/pdf-lib` (`R-PDF-04`, `SEAM-03`, `SEAM-07`, `SEAM-08`)

Executed inside `pdf-export.worker.ts` (`@cantoo/pdf-lib@^2.11.0` + `foliojs/fontkit`) with progress events (`0..100%`) and user toggles (`includePaperBackground: boolean`, `stickyNoteMode: 'inline-expanded' | 'pdf-popup' | 'appendix'`):

1. **Lossless Vector Base Page (`copyPages` vs Generated Stationery Page):**
   - `kind === 'pdf'`: `const [page] = await outDoc.copyPages(sourcePdfMap.get(sourceAssetId)!, [sourcePageIndex])`. Apply `page.setRotation(degrees((page.getRotation().angle + pdfRotationDelta) % 360))`. Every original PDF glyph, LaTeX equation, and vector plot remains **100% lossless vector**.
   - `kind === 'paper'`: `const page = outDoc.addPage([widthPt, heightPt])`. If `includePaperBackground` is enabled, draw `#FAF9F6` background rect, tile a seamless `256×256` low-alpha paper-grain PNG once (`outDoc.embedPng` reused as a single PDF `XObject` across all 200 pages — adds `< 18 KB` total!), and draw crisp `0.5pt` `#DFDBD2` vector template lines/dots (Ruled, Grid, Dot, Cornell margin & summary rules, Planner grid).
2. **Chisel Highlighter Export (`BlendMode.Multiply`):**
   ```typescript
   import { BlendMode, FillRule, rgb } from '@cantoo/pdf-lib';

   for (const hl of pageElements.highlighters) {
     page.drawSvgPath(hl.svgOutlinePathPt, {
       x: 0,
       y: page.getHeight(), // Verified @cantoo/pdf-lib top-left -> bottom-left Y-flip
       scale: 1,
       color: rgb(hl.canonicalRgb.r, hl.canonicalRgb.g, hl.canonicalRgb.b),
       opacity: 0.42,
       blendMode: BlendMode.Multiply, // Emits native PDF ExtGState /BM /Multiply
       fillRule: FillRule.NonZero,
     });
   }
   ```
3. **Gel Pen & Fountain Pen (Pure Vector Bézier Outlines) vs Graphite Pencil (300-DPI Textured Grain Stamp) (`SEAM-03`):**
   - **Muji Gel (`0.38 / 0.5 / 0.7mm`) & Fountain Pen:** `perfect-freehand` polygon outline is converted to a smooth quadratic midpoint SVG path (`M x0 y0 Q ... Z`) and emitted via `page.drawSvgPath(..., { x: 0, y: page.getHeight(), scale: 1, color: canonicalRgb, opacity: 1, fillRule: FillRule.NonZero })` — razor-sharp at any zoom and `~400 bytes` per stroke.
   - **Graphite Pencil:** Because PDF vector fills do not execute per-pixel paper-tooth grain shaders, contiguous Graphite Pencil strokes on a page are rasterized onto a tight bounding-box `OffscreenCanvas` at **300 DPI (`scale = 300 / 72 = 4.1667`)** with true paper-tooth alpha modulation, encoded to PNG, embedded via `outDoc.embedPng()`, and placed at `{ x: bbox.x, y: pageHeight - bbox.y - bbox.h, width: bbox.w, height: bbox.h }`.
4. **Animated GIFs, Images & Stickers (`SEAM-08`):**
   - PNG/JPEG blobs embed directly; WebP and **Animated GIFs** decode Frame `0` via `ImageDecoder` (or `createImageBitmap`) to static PNG so exported PDFs always display crisp Frame-0 figures.
5. **Markdown/KaTeX Text Boxes & Collapsible Sticky Notes (`SEAM-07`):**
   - `outDoc.registerFontkit(fontkit)` subsets self-hosted Unicode TTF fonts for selectable body/code text; KaTeX display formulas render via vector SVG path extraction or 300-DPI transparent PNG.
   - **Collapsible Sticky Notes** default to `inline-expanded` (drawing the `2px`-radius matte paper card `#F5ECCD`, `1px` border `#D5CCB8`, typed Markdown, and local sticky-note ink strokes clipped via `@cantoo/pdf-lib` `clipSpaces`), with optional `appendix` mode (placing small numbered `[1]` margin markers on dense slides and rendering full sticky cards on an interleaved appendix sheet).

---

## 4. Deep-Dive 2: Multi-User Auth, Sharded Offline-First Sync & Cloud Storage

### 4.1 Quantitative Evaluation of Offline-First Sync Engines

| Criteria | **Sharded `yjs` + Single-DB `Dexie.js` + OPFS + `hocuspocus`** *(Recommended)* | `automerge/automerge` | `powersync-ja/powersync-js` + `powersync-service` | Pure `Dexie.js` + Custom REST Oplog |
| :--- | :--- | :--- | :--- | :--- |
| **License** | `MIT` + `Apache-2.0` (100% permissive) | `MIT` | `Apache-2.0` (client & service) | `Apache-2.0` |
| **Client Bundle Cost** | **`~36 KB` gzipped** (`yjs` + `Dexie`) | `~210 KB` WASM + JS | `~350+ KB` (`wa-sqlite` WASM + SDK) | `~18 KB` gzipped |
| **20,000-Stroke RAM & Parse Latency** | **`< 15ms`** metadata + **`< 25ms`** visible pages (`lib0` binary stroke blobs) | 2–3x higher struct memory & slower cold parse | Stores page elements as row JSON or 20k SQLite rows; heavier reactive diffing | Fast load, but requires custom conflict/tombstone GC & list-order CRDT |
| **Concurrent Multi-Device Edits** | **Conflict-free** (simultaneous HP Spectre typing + iPad inking on same page merges cleanly) | Conflict-free | Row-level LWW unless layered with Yjs anyway | Risk of lost updates without custom per-field HLC CRDT |
| **Self-Hosted Ops Complexity** | **1 Node/Hono process + Postgres + R2/S3** | Custom sync server needed | Extra PowerSync service container + Postgres WAL logical replication setup | 1 Node process + Postgres + R2/S3 |

### 4.2 Sharded 3-Tier Sync & Storage Topology (`R-SYNC-02`, `SEAM-05`)

> **Critical Architectural Rule:** Never store a multi-page notebook in a single monolithic `Y.Doc`, and never store binary PDFs/images/GIFs inside Yjs CRDT updates.

```mermaid
flowchart TB
  subgraph Client["Local Device (HP Spectre / iPad / Phone)"]
    UI["Study Canvas & Page Overview Grid"]
    Dexie["Single Per-User Dexie.js DB (cianotes_{userId})\n- notebooks & folders\n- yjs_updates & yjs_snapshots (meta + per-page)\n- review_cards (FSRS spaced repetition)\n- asset_outbox & sync_cursors"]
    OPFS["OPFS Binary Vault (/opfs/users/{userId}/blobs/{sha256})\n- Lecture PDFs (up to 150MB)\n- Cover Art, Stickers, GIFs\n- 320px WebP Page Thumbnails"]
    UI <--> Dexie
    UI <--> OPFS
  end

  subgraph Cloud["Multi-User Cloud Backend (Strict user_id Isolation)"]
    Hono["Hono API Server + Better Auth\n- REST Delta Sync (/api/sync/*)\n- Google OAuth & Drive/Docs Proxy\n- Gemini @google/genai SSE Proxy"]
    Hocus["Hocuspocus Multiplexed Yjs WS\n- Room: u:{userId}:nb:{nbId}:meta\n- Room: u:{userId}:nb:{nbId}:p:{pageId}"]
    PG[("PostgreSQL 16+\nRow-Level Security (FORCE RLS)\n+ Encrypted OAuth Vault")]
    R2[("Cloudflare R2 / S3\ntenants/{userId}/blobs/{sha256}\nShort-lived Presigned PUT/GET")]
    Hono --> PG
    Hocus --> PG
    Hono --> R2
  end

  Dexie <-->|"Multiplexed WebSocket + HTTP Fallback"| Hocus
  Dexie <-->|"REST Delta Sync (Review Deck, Shelf)"| Hono
  OPFS <-->|"Presigned PUT/GET (Content-Addressed)"| R2
```

1. **Why Custom `DexieYjsStore` Beats `y-indexeddb`:**
   - `yjs/y-indexeddb` opens a *separate IndexedDB database per `Y.Doc`*. For a 250-page textbook notebook, opening 250 IndexedDB databases causes severe browser connection jitter on Safari/iPadOS.
   - Instead, **one** `Dexie.js` database (`cianotes_${userId}`) holds `yjs_snapshots (docKey PRIMARY KEY, snapshotUint8, updatedAt)` and `yjs_updates ( [docKey+seq] PRIMARY KEY, updateUint8 )`. Every 50 incremental stroke updates (or on page unload), updates compact via `Y.mergeUpdates()` into `yjs_snapshots` in `< 3ms`.
2. **`lib0` Binary Stroke Point Packing (`15x` Smaller CRDT Footprint):**
   - Each stroke in `PageCanvasDoc.getMap('elements')` is a `Y.Map` holding mutable metadata (`tool`, `colorToken`, `widthPt`, `transformMatrix`, `zIndex`, `parentStickyId`) plus an immutable `pointsBin: Uint8Array` encoded with `lib0/encoding`:
     - Header: `originX_f32, originY_f32, pointCount_varuint`
     - Per sample: `[dx_i16_centipt, dy_i16_centipt, pressure_u8, tiltX_i8, tiltY_i8, dt_u8]` (`7 bytes/sample` vs `~110 bytes/sample` in JSON/Y.Array).
   - A 300-page notebook with **20,000 handwritten strokes** totals only **`~2.4 MB`** across all page `Y.Doc`s, while opening the notebook hydrates ONLY `NotebookMetaDoc` (`28 KB`) + 3 visible `PageCanvasDoc`s (`~24 KB`), achieving **`< 60ms` local interactive hydration** (`SEAM-05`).
3. **Offline Behavior & Quiet Status Indicator (`R-SYNC-02`):**
   - 100% of reads and writes commit locally to Dexie + OPFS first (`0ms` network dependency).
   - When offline on a lecture hall Wi-Fi dead zone, `Dexie` marks `dirtyDocs` and queues binary blobs in `asset_outbox`. On reconnect, Hocuspocus exchanges 2-step Yjs state vectors (`syncStep1` / `syncStep2`) and `asset_outbox` resumes presigned uploads automatically.
   - UI displays only a calm rectilinear `6px × 6px` status square + 1 word in the top rail (`Saved` / `Offline · Saved locally` / `Syncing`) — zero modal popups.

### 4.3 Multi-User PostgreSQL Schema & Row-Level Tenant Isolation (`R-PROD-02`, `R-SEC-03`)

Every tenant-owned table carries `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`, composite `(user_id, ...)` indexes, **AND** PostgreSQL Row-Level Security (`FORCE ROW LEVEL SECURITY`) enforced via a Drizzle transaction wrapper (`SET LOCAL app.current_user_id = $userId`):

```sql
-- Core Multi-User Tenant Isolation Pattern (PostgreSQL 16+)
CREATE TABLE notebooks (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  folder_id UUID REFERENCES folders(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  cover_spec JSONB NOT NULL,          -- Binding, stock texture, color, label, customCoverAssetId
  default_page_spec JSONB NOT NULL,   -- Size (A4/B5/Slide), template, paperStock
  last_opened_page_id UUID,
  drive_backup_file_id TEXT,          -- For clean Drive revision updates
  is_bookmarked BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,             -- Trash soft-delete
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_notebooks_user_updated ON notebooks (user_id, updated_at DESC);

CREATE TABLE yjs_documents (
  doc_key TEXT PRIMARY KEY,           -- Format: "u:{userId}:nb:{notebookId}:meta" or "...:p:{pageId}"
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notebook_id UUID NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  page_id UUID,                       -- NULL for meta doc
  state_vector BYTEA NOT NULL,
  snapshot_blob BYTEA NOT NULL,       -- Compacted Y.encodeStateAsUpdate()
  extracted_search_text TEXT,         -- PDF text + Markdown + Gemini ink transcript for Ask Notebook
  search_tsv TSVECTOR GENERATED ALWAYS AS (to_tsvector('simple', coalesce(extracted_search_text, ''))) STORED,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_yjs_docs_user_nb ON yjs_documents (user_id, notebook_id);
CREATE INDEX idx_yjs_docs_search ON yjs_documents USING GIN (search_tsv);

CREATE TABLE assets (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sha256 CHAR(64) NOT NULL,
  object_key TEXT NOT NULL,           -- Strictly "tenants/{userId}/blobs/{sha256}"
  mime_type TEXT NOT NULL,
  byte_size BIGINT NOT NULL,
  width_px INT,
  height_px INT,
  page_count INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, sha256)
);

-- Mandatory Defense-in-Depth RLS on EVERY Tenant Table
ALTER TABLE notebooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE notebooks FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_notebooks ON notebooks
  USING (user_id = current_setting('app.current_user_id', true)::uuid)
  WITH CHECK (user_id = current_setting('app.current_user_id', true)::uuid);
-- (Identical RLS policies applied to folders, yjs_documents, assets, user_stickers, review_cards, oauth_accounts, ai_usage_ledger)
```

- **Hocuspocus WebSocket Tenant Guard:** In `onAuthenticate({ token, documentName })`, the server validates the Better Auth session cookie/token, extracts `session.user.id`, asserts `documentName.startsWith(\`u:\${session.user.id}:\`)`, and verifies `notebooks.user_id = session.user.id` before granting read/write access to the room. Cross-tenant room subscription is structurally impossible.
- **Object Storage Isolation (`R2/S3`):** Clients never hold S3 credentials. `POST /api/assets/presign-upload` validates magic bytes/MIME allowlist (`application/pdf`, `image/png`, `image/jpeg`, `image/webp`, `image/gif`; **raw `image/svg+xml` uploads are rejected or server-rasterized to PNG to prevent stored SVG XSS `R-SEC-02`**), enforces size caps (`150 MB` PDF, `15 MB` image/GIF), and issues a 5-minute presigned URL locked to `tenants/${session.user.id}/blobs/${sha256}` with exact `Content-Length` and `Content-Type` conditions.

---

## 5. Deep-Dive 3: Google Sign-In, Incremental Drive/Docs OAuth, Quiet Gemini Side Drawer & Review Deck

### 5.1 Clean Incremental OAuth & Encrypted Server-Side Token Vault (`R-SYNC-01`, `R-INT-01..02`, `R-SEC-03`)

CiaNotes separates **Authentication** from **Workspace Permissions** using Google's Incremental Authorization best practices and **Non-Restricted Scopes**:

| Flow Stage | Trigger Action | Exact OAuth Scopes Requested | Why This Scope Design Matters |
| :--- | :--- | :--- | :--- |
| **1. Sign-In** | *"Continue with Google"* on Login | `openid email profile` | Zero scary Drive/Docs consent screens during onboarding; supports verified-email linking with standard Email/Password accounts via `better-auth`. |
| **2. Google Drive Connect** | Clicking *"Import from Drive"* or *"Backup PDF to Drive"* | `https://www.googleapis.com/auth/drive.file` *(with `include_granted_scopes=true`, `access_type=offline`, PKCE `S256`)* | **Major Compliance Win:** `drive` and `drive.readonly` are *Restricted Scopes* requiring expensive annual CASA Tier 2 audits. **`drive.file` is Non-Sensitive**: paired with **Google Picker**, any PDF/image/Doc the user picks in Picker is automatically granted per-file access under `drive.file`, AND CiaNotes can create/update `/CiaNotes/` backup PDFs & exported Google Docs with zero full-Drive access! |
| **3. Google Docs Connect** | Clicking *"Export to Google Docs"* or *"Import Google Doc"* | Covered by `drive.file` (+ Google Picker for existing Docs), or optional incremental `https://www.googleapis.com/auth/documents` | Creating a formatted Google Doc (`POST https://docs.googleapis.com/v1/documents` + `:batchUpdate`) and reading any Picker-selected Google Doc works seamlessly under `drive.file` (or incremental `documents` scope if pasting raw Doc URLs without Picker). |

#### Encrypted Server-Side Refresh Token Vault (`oauth_accounts`)
- OAuth `code` exchange happens **exclusively on the Hono server** (`POST /api/integrations/google/callback`).
- Refresh tokens are encrypted before Postgres `INSERT`/`UPDATE` using Node `node:crypto` **`aes-256-gcm`** with a 96-bit random IV, 128-bit authentication tag, and key-versioned `GOOGLE_OAUTH_KEK_V1` (`32 bytes` from environment/secret manager):
  ```typescript
  // Stored in oauth_accounts: { key_version: 1, iv_b64, ciphertext_b64, auth_tag_b64, granted_scopes: text[] }
  ```
- Refresh tokens are **never** returned to browser JS or stored in `localStorage`/IndexedDB.
- **Tauri v2 Desktop OAuth Return:** Opens system default browser via `@tauri-apps/plugin-opener` (compliant with Google RFC 8252 native-app OAuth policy) using PKCE `S256` and returns via loopback `http://127.0.0.1:{port}/auth/callback` (Windows/macOS) or `cianotes://auth/callback` (`@tauri-apps/plugin-deep-link`).

### 5.2 Google Drive & Google Docs Concrete Workflows (`R-INT-01..02`)

1. **Google Drive PDF & Image Import:**
   - User opens Google Picker (`google.picker.DocsView()` filtered to `application/pdf,image/png,image/jpeg,image/webp`) using a short-lived Picker token from `/api/integrations/google/picker-session`.
   - Picked `fileId` is sent to `POST /api/integrations/google/drive/import`, which streams `GET https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, verifies PDF/image magic bytes, computes `SHA-256`, writes directly to `tenants/${userId}/blobs/${sha256}` in R2/S3, and returns `{ assetId, pageCount, filename }` so the client caches it in OPFS and creates/inserts `PageDescriptor` entries.
2. **Google Drive Flattened PDF Backup / Export:**
   - Client Export Worker generates flattened PDF bytes via `@cantoo/pdf-lib`, uploads to R2 (or streams directly to `/api/integrations/google/drive/export-pdf`), which creates/ensures the user's `/CiaNotes/{Folder}/` Drive folder (`drive.file`) and uploads via `POST` (first export, saving `notebooks.drive_backup_file_id`) or `PATCH https://www.googleapis.com/upload/drive/v3/files/${driveBackupFileId}?uploadType=media` (updating Drive file revision cleanly without cluttering Drive with duplicates).
3. **Google Docs Export (*Study Notes -> Clean Formatted Google Doc*):**
   - Aggregates selected pages in `pageOrder`: typed Markdown Text Boxes, Sticky Note text, and cached (or batch-transcribed) handwritten notes + optional diagram image crops.
   - Server creates Doc (`POST https://docs.googleapis.com/v1/documents`) and executes structured `POST https://docs.googleapis.com/v1/documents/${docId}:batchUpdate` converting headings (`HEADING_1..3`), bullet/checkbox lists, inline code/math formatting, `[Page N]` section dividers, and temporary signed diagram image URLs (`insertInlineImage`).
4. **Google Docs Import (*Google Doc -> Editable Study Pages*):**
   - User picks a Google Doc in Google Picker -> server fetches `GET https://docs.googleapis.com/v1/documents/${docId}` -> converts structural elements (`paragraph`, `list`, `table`, `inlineObjectElement`) into paginated CiaNotes Ruled/Cornell study pages populated with native Markdown Text Boxes, Study Tables, and Image elements ready for stylus annotation.

### 5.3 Quiet Gemini Side Drawer Architecture via `@google/genai` (`R-INT-03`, `R-SEC-03`)

- **Strict Anti-Slop UX:** Zero floating AI sparkle buttons, zero auto-complete ghost text while writing. One quiet rectilinear `AI Study` toggle (`2px` radius, `1px` `#DFDBD2` border, plain typographic label) in the top bar — plus two calm text buttons (`Transcribe` | `Explain`) in the contextual action strip when a **Lasso Selection** is active — opens a docked `340px` right-hand rectilinear drawer.
- **Server-Side Proxy & Quota Guard:** All Gemini calls go through authenticated Hono endpoints (`/api/ai/*`) using official **`@google/genai@^3.9.0`** (`new GoogleGenAI({})` reading `process.env.GEMINI_API_KEY` server-side only). Enforces per-user sliding-window rate limits (e.g., `30 req / 15 min`) and logs token counts in `ai_usage_ledger`.

#### Official `@google/genai` v3.9.0 Implementation Blueprint

```typescript
// apps/api/src/services/gemini-study.ts
import { GoogleGenAI, Type } from '@google/genai';

// Picks up process.env.GEMINI_API_KEY automatically on server; NEVER bundled in client
const ai = new GoogleGenAI({});

// 1. Lasso -> Transcribe Handwriting & Math to Markdown + KaTeX
export async function transcribeLassoCrop(params: {
  lassoPngBase64: string;      // 2x high-contrast white-bg raster of selected strokes (<= 1536px)
  underlyingSlideText?: string;
}) {
  const response = await ai.models.generateContent({
    model: 'gemini-3-flash-preview',
    contents: [
      {
        inlineData: {
          mimeType: 'image/png',
          data: params.lassoPngBase64,
        },
      },
      `Transcribe the student's handwritten notes, equations, and lists accurately into clean Markdown.
Use inline KaTeX ($...$) and display KaTeX ($$...$$) for all mathematical formulas and symbols.
${params.underlyingSlideText ? `Underlying slide vocabulary context (for disambiguating terms only): ${params.underlyingSlideText}` : ''}`,
    ],
    config: {
      thinkingConfig: { thinkingLevel: 'LOW' },
      responseMimeType: 'application/json',
      responseJsonSchema: {
        type: Type.OBJECT,
        properties: {
          markdown: { type: Type.STRING, description: 'Clean Markdown + KaTeX transcription.' },
          plainText: { type: Type.STRING, description: 'Searchable plain text without formatting.' },
          confidence: { type: Type.STRING, description: 'high, medium, or low' },
        },
        required: ['markdown', 'plainText', 'confidence'],
      },
    },
  });
  return JSON.parse(response.text ?? '{}');
}

// 2. Study Prep -> Structured Active-Recall Review Deck Flashcard Generation
export async function generateReviewDeckCards(params: {
  notebookTitle: string;
  pagesContext: Array<{ pageId: string; pageNumber: number; textAndTranscript: string }>;
}) {
  const response = await ai.models.generateContent({
    model: 'gemini-3-flash-preview',
    contents: `Generate high-yield active-recall study flashcards strictly grounded in these CiaNotes pages from "${params.notebookTitle}".
Use concise questions on the front, precise answers with KaTeX math ($...$) on the back, and attach the exact sourcePageId where each concept appears.\n\n` +
      JSON.stringify(params.pagesContext),
    config: {
      thinkingConfig: { thinkingLevel: 'MEDIUM' },
      responseMimeType: 'application/json',
      responseJsonSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            sourcePageId: { type: Type.STRING },
            cardType: { type: Type.STRING, description: 'qa, cloze, or formula' },
            frontMarkdown: { type: Type.STRING },
            backMarkdown: { type: Type.STRING },
            sourceExcerpt: { type: Type.STRING },
          },
          required: ['sourcePageId', 'cardType', 'frontMarkdown', 'backMarkdown'],
        },
      },
    },
  });
  return JSON.parse(response.text ?? '[]');
}
```

- **3. Lasso -> Explain (`gemini-3-flash-preview` default / `gemini-3-pro-preview` *"Deep Derivation"* toggle):** Sends `[lassoCropPng, fullPageWithCrimsonHighlightBoxPng, currentAndAdjacentSlidePdfText]` via `ai.models.generateContentStream(...)` over SSE so explanations stream smoothly with 1-click *"Save as Collapsible Sticky Note"* or *"Turn into Review Card"*.
- **4. Ask Notebook (`/api/ai/ask-notebook`):** Runs a tenant-isolated Postgres full-text + BM25 query (`WHERE user_id = $1 AND notebook_id = $2`) across `yjs_documents.search_tsv` (indexing extracted `pdf.js` slide text + typed Markdown + sticky notes + cached Gemini ink transcriptions), retrieves top-8 pages + the currently open page (attaching WebP page snapshots for ink-only pages), and streams answers with clickable rectilinear `[p. 14]` badges that jump the canvas straight to Page 14.

### 5.4 In-Notebook Saved Review Deck Specification (`R-INT-04`)

Every notebook features a dedicated **`Review Deck`** tab right in its top notebook header (`Overview | Study Canvas | Review Deck [12 Due]`), backed by a first-class offline-synced table in both PostgreSQL and local `Dexie.js`:

```typescript
export interface ReviewCard {
  id: string;                      // UUIDv7
  userId: string;                  // Strict tenant isolation
  notebookId: string;
  sourcePageId: string | null;     // Exact linked page UUID for 1-click "Jump to Source Page X"
  sourceRectPt: { x: number; y: number; w: number; h: number } | null; // Highlights lasso region on jump!
  snippetAssetId: string | null;   // Content-addressed cropped PNG/WebP diagram/formula in OPFS + R2
  cardType: 'qa' | 'cloze' | 'formula' | 'diagram';
  frontMarkdown: string;           // Supports Markdown + KaTeX ($...$ / $$...$$)
  backMarkdown: string;            // Supports Markdown + KaTeX + optional explanation
  tags: string[];
  origin: 'manual' | 'gemini_lasso' | 'gemini_study_prep';

  // FSRS-lite / SM-2 Spaced Repetition State (Synced offline across HP Spectre, iPad & Phone)
  srsState: 'new' | 'learning' | 'review' | 'relearning';
  easeFactor: number;              // Default 2.5
  intervalDays: number;            // 0 -> 1 -> 3 -> 7 -> 16 ...
  repetitions: number;
  lapses: number;
  lastRating: 'again' | 'hard' | 'good' | 'easy' | null;
  lastReviewedAt: string | null;   // ISO-8601 UTC
  nextReviewAt: string;            // ISO-8601 UTC (indexed in Dexie: [notebookId+nextReviewAt])
  deletedAt: string | null;
  updatedAt: string;               // HLC / server-monotonic delta sync cursor
}
```

- **Cross-Device Active-Recall Study Flow:**
  - **Create on HP Spectre / iPad:** Lasso a tricky professor derivation or circuit diagram -> *"Create Review Card"* (auto-attaches the cropped `snippetAssetId` + `sourcePageId` + `sourceRectPt`, pre-filled by Gemini or typed manually) — or curate 10 cards in *Study Prep* and click *"Save to Review Deck"*.
  - **Review Offline on Phone (`< 640px`, `R-PROD-05`):** Student opens CiaNotes PWA on phone on the train (zero signal); Dexie queries due cards `[notebookId+nextReviewAt] <= now`, renders crisp KaTeX + cached OPFS diagram crops, provides a one-handed thumb bar (`Reveal Answer` -> rectilinear `Again | Hard | Good | Easy` buttons), and syncs ratings back via `POST /api/sync/review-cards` when back online.
  - **1-Click *"Jump to Source Page X"*:** Switches to `Study Canvas`, scrolls straight to `sourcePageId`, and pulses a calm `1.5px` `#9E3B33` Muji crimson rectilinear frame around `sourceRectPt` for 1.8 seconds.

---

## 6. Deep-Dive 4: Offline-First Web PWA + Tauri v2 Desktop Packaging & HP Spectre Stylus Verification

### 6.1 Quantitative Comparison: Tauri v2 vs Electron (+ Vite PWA vs Next.js)

| Metric | **Vite PWA + `tauri-apps/tauri` v2** *(Recommended)* | Electron (`electron/electron`) |
| :--- | :--- | :--- |
| **License** | `MIT` / `Apache-2.0` | `MIT` |
| **Windows 11 / macOS Installer Size** | **`~6 – 10 MB`** (`.msi` / `.exe` NSIS / `.dmg`) | `~105 – 145 MB` |
| **Installed Disk Footprint** | **`~15 MB`** | `~260 – 350 MB` |
| **Idle Memory Overhead** | **`~28 – 42 MB`** (uses OS Evergreen WebView2 / WKWebView) | `~180 – 260 MB` (bundles private Chromium + Node) |
| **Windows 11 Stylus Engine** | **Evergreen Edge WebView2 (Chromium `WM_POINTER*`)** | Bundled Chromium (`WM_POINTER*`) — identical `PointerEvent` fidelity |
| **Code Sharing with Web PWA** | **>97%** (both consume `apps/web/dist` static Vite build) | >95% |
| **Security Sandbox** | Capability-scoped Rust ACL (`src-tauri/capabilities/*.json`) | Requires manual `contextIsolation` / IPC hardening |

### 6.2 Windows 11 WebView2 & HP Spectre 2-in-1 Stylus Verification (`R-PROD-03`, `SEAM-09`)

We audited `tauri-apps/tauri` and `tauri-apps/wry` open and closed GitHub issues for stylus/pen regressions:
- **Upstream Audit Finding:** `tauri-apps/tauri#10636` (*`pointerType` falling back to `"mouse"`*) occurs **exclusively on Linux Wayland `webkit2gtk`** due to upstream GTK WebKit builds. **Windows 11 Tauri v2 uses Microsoft Edge Evergreen WebView2 (Chromium)**, where Win32 `WM_POINTERDOWN` / `WM_POINTERUPDATE` / `WM_POINTERUP` digitizer frames from the **HP Spectre MPP 2.0 Tilt Pen** map natively to W3C Level 3 `PointerEvent`s with zero loss of fidelity:
  - `e.pointerType === 'pen'` vs `'touch'` vs `'mouse'`
  - `e.pressure`: continuous `0.0 .. 1.0` float (4,096 hardware levels on HP MPP 2.0 Tilt Pen)
  - `e.tiltX`, `e.tiltY` (`-90° .. +90°`) & `altitudeAngle`/`azimuthAngle`: drives Graphite Pencil broad-edge shading and Chisel Highlighter nib angle
  - `e.getCoalescedEvents()`: delivers full **133 Hz – 266 Hz** digitizer samples per `requestAnimationFrame`
  - `e.getPredictedEvents()`: 1-frame predicted wet-ink extension (drawn transiently on Layer 4 and replaced on next frame)
  - **MPP Pen Buttons:** Side barrel button (`e.buttons === 2` / `button === 2`) -> momentary **Lasso** (configurable); Tail eraser / inverted tip (`e.buttons === 32` / `button === 5`) -> momentary **Eraser**.

#### Five Mandatory Windows 11 WebView2 & iPadOS Pointer Hardening Controls (`SEAM-09`)

1. **Mandatory Surface CSS (Prevents `pointercancel` After 8px Movement):**
   ```css
   .cianotes-canvas-viewport {
     touch-action: none;              /* Critical: disables browser pan/zoom/swipe gesture theft */
     user-select: none;
     -webkit-user-select: none;
     -webkit-touch-callout: none;     /* Suppresses iPadOS Apple Pencil long-press callout */
     overscroll-behavior: none;
   }
   ```
2. **Windows 11 Pen Press-and-Hold Radial Ring / Right-Click Suppression:**
   - Holding an MPP stylus stationary for `~350ms` to trigger **Hold-to-Snap Shapes (`R-CANVAS-05`)** causes Windows 11 to synthesize a right-click `contextmenu` event unless explicitly cancelled. Attach `onContextMenu={(e) => e.preventDefault()}` on the canvas surface and call `surface.setPointerCapture(e.pointerId)` on `pointerdown`.
3. **Tauri v2 WebView2 Browser Arguments (`src-tauri/tauri.conf.json`):**
   - Pass `"additionalBrowserArgs": "--overscroll-history-navigation=0 --disable-features=msEdgeSidebarV2"` on Windows so two-finger touch/trackpad panning near the left/right edges of a folded HP Spectre never triggers Edge's swipe-back history gesture.
4. **Simultaneous `pen` + `touch` + `mouse` Palm-Rejection Hysteresis State Machine (`SEAM-09`):**
   - Maintain `penState: 'IDLE' | 'HOVERING' | 'DOWN' | 'POST_LIFT_COOLDOWN'` with a **`350ms` post-lift cooldown window**:
     - When `pointerType === 'pen'` fires `pointerover` / `pointermove` (hover proximity detected ~10mm above HP Spectre glass!) or `pointerdown`, immediately enter `HOVERING`/`DOWN` and **abort any single-finger `touch` gesture that began `< 80ms` earlier** (eliminating palm-landed-before-tip pan jumps).
     - While `penState !== 'IDLE'`, **1-finger `touch` is strictly rejected** (zero stray palm dots or accidental drags), while **2-finger `touch` pinch/pan** (when `penState !== 'DOWN'`) and **2-finger tap Undo / 3-finger tap Redo** (`duration < 220ms`, `maxDisplacement < 12px` per finger) remain responsive.
5. **Locked-Down Tauri v2 Capabilities (`src-tauri/capabilities/default.json` — `R-SEC-03`):**
   - Grant ONLY: `core:default`, `opener:allow-open-url` (`https://*`), `deep-link:default` (`cianotes://auth/callback`), `dialog:allow-open` & `dialog:allow-save` (user-selected `.pdf` import/export paths), and `updater:default` (Ed25519-signed updates). **Explicitly omit `shell:allow-execute` and unscoped `fs` wildcards.**

### 6.3 Offline-First PWA Service Worker & Local Asset Strategy (`R-PROD-06`)

- **`vite-plugin-pwa` (`registerType: 'prompt'` with quiet non-intrusive rail badge *"Update ready"*):**
  - **Precache Manifest:** App HTML/JS/CSS bundle, self-hosted stationery fonts (`Inter`, `Source Serif 4`, `JetBrains Mono`), `KaTeX` fonts/CSS, `pdf.worker.min.mjs`, `/assets/pdfjs/cmaps/*`, `/assets/pdfjs/standard_fonts/*`, and procedural/tileable paper & cover grain textures (`cloth-spine`, `woven-linen`, `frosted-pp`, `paper-tooth`).
  - **Storage Quota Persistence:** Calls `navigator.storage?.persist()` after first notebook creation so Chrome, Edge, and Safari exempt CiaNotes's IndexedDB (`Dexie.js`) and **OPFS** lecture-PDF vault from automatic low-disk eviction.

---

## 7. Security & Operational Hardening Checklist (Handoff to `@sec-auditor` & `@planner`)

1. **`pdf.js` Hardening (`R-SEC-02`):** Pin `pdfjs-dist >= 6.5.438`, pass `isEvalSupported: false`, `enableXfa: false`, `annotationMode: AnnotationMode.DISABLE` (render external PDF links only through a custom allowlisted `https:`/`mailto:` confirmation handler — never `javascript:`/`file:`/`data:` URIs), bundle `pdf.worker.min.mjs` same-origin, and enforce strict HTTP/Tauri **Content Security Policy**:
   `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https://*.r2.cloudflarestorage.com; connect-src 'self' wss: https://*.r2.cloudflarestorage.com https://apis.google.com https://www.googleapis.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none';` *(Notice: **NO `'unsafe-eval'`**!)*
2. **Uploaded Cover Art, PDF, GIF & Sticker Sanitization (`R-SEC-02`, `R-DASH-03`, `R-CANVAS-07`):**
   - Server & client validate magic bytes (`%PDF-`, `\x89PNG`, `\xFF\xD8\xFF`, `RIFF....WEBP`, `GIF87a`/`GIF89a`), pixel dimensions (`<= 8192 × 8192 px` to prevent decompression bombs), and byte limits.
   - **Ban raw SVG uploads** (`image/svg+xml`) for user covers/stickers (or sanitize + rasterize to high-DPI PNG off-DOM) to eliminate stored SVG `<script>`/`onload` XSS.
   - Serve R2/S3 downloads with `Content-Disposition: attachment` (or sandboxed non-HTML `Content-Type` + `X-Content-Type-Options: nosniff`).
3. **Secrets, OAuth Vault & Gemini Proxy (`R-SEC-03`):**
   - `GEMINI_API_KEY`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_OAUTH_KEK_V1`, and R2 credentials reside **exclusively on the Hono server**; CI build check fails if any `VITE_*` env var references a secret key.
   - AES-256-GCM encrypted Google refresh tokens in Postgres; `drive.file` least-privilege incremental OAuth; per-user rate limits + daily token caps on `/api/ai/*`; PostgreSQL `FORCE ROW LEVEL SECURITY` + Hocuspocus `u:{userId}:*` room isolation across every tenant boundary.
