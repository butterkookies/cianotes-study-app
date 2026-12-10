# CiaNotes — Definitive Full-Stack Master Plan & Safety-Vetted Open-Source Replication Blueprint

**Document ID:** `04-cianotes-master-plan.md`  
**Owner:** `planner` (Lead Architecture & Coordination Planner)  
**Synthesized & Verified Inputs:**
- `00-requirements-rubric.md` (`#5` — Requirements `R-PROD`, `R-UI`, `R-DASH`, `R-PAGE`, `R-CANVAS`, `R-PDF`, `R-SYNC`, `R-INT`, `R-SEC` & Architectural Seams `SEAM-01..10`)
- `01-oss-canvas-and-excalidraw.md` (`#7` — Open-Source Canvas, Excalidraw v0.18 Monorepo Audit & Hybrid WebGL2/Canvas2D Textured Ink Engine)
- `02-oss-pdf-sync-and-integrations.md` (`#6` — `pdf.js` Two-Tier Tiling, `@cantoo/pdf-lib` Worker Export, Sharded Yjs/Dexie/OPFS Sync, Google Drive/Docs, `@google/genai` & PWA/Tauri v2)
- `03-security-and-license-audit.md` (`#8` — Binding Permissive License Gate, December 2026 CVE Version Pins & 7 Multi-User Security Control Domains)  
**Status:** Implementation-Ready Master Blueprint v1.0

---

## Executive Summary & Rubric Traceability Matrix

**CiaNotes** is a calm, offline-first, multi-user hybrid handwriting, typing, and PDF academic study application built first and foremost for friction-free daily university studying on an **HP Spectre (Windows 11 2-in-1 touchscreen + MPP 2.0 active stylus)**, while syncing seamlessly across **iPad / Android tablets** and **phones**, delivered both as an **installable offline-first Web PWA** and a **lightweight downloadable Tauri v2 desktop application**.

Visually and ergonomically, CiaNotes rejects modern "AI SaaS slop" in favor of a **Muji Stationery Desk** light theme and an eye-friendly **Comfy Night Desk** dark mode: crisp rectilinear `2px–4px` geometry, `1px` warm hairline borders, zero pill buttons, zero glassmorphism, zero floating cartoon toolbars, and zero AI sparkle glyphs — allowing straight-on physical notebook covers, tactile paper grain, crisp PDF equations, and textured ink to carry 100% of the visual richness.

### Master Rubric & Architectural Seam Traceability

| Rubric / Seam IDs | Architectural Domain | Primary Section(s) in This Plan |
| :--- | :--- | :--- |
| `R-PROD-01..06` | Product identity, day-one multi-user tenant isolation, HP Spectre + Tablet + Phone delivery, Web PWA + Tauri v2 | §3.6, §4.1, §4.5, §5.1 |
| `R-UI-01..05` | Muji Stationery light tokens, Comfy Night Desk dark tokens + ink LUT, anti-slop rules, typography, zero OSS pill chrome | §1.1, §1.2, §1.3, §2.2 |
| `R-DASH-01..04` | Orthographic front-view physical covers, true paper ratios & 4 bindings, Cover Studio art-under-grain pipeline, Page Overview Grid | §1.4, §1.5 |
| `R-PAGE-01..02`, `SEAM-01` | Fixed physical pages v1 (mixed per-page templates & sizes) + zero-rewrite `InfinitePage` (`bounds: null`) coordinate seam | §2.3 |
| `R-CANVAS-01..07`, `SEAM-03`, `SEAM-06..08` | Textured brushes (`twgl.js` world-UV graphite & fountain), `cutStroke()` + 6-Gate Magic Scribble-to-Erase, Hold-to-Snap + Muji Tables, Markdown baseline snap, hybrid Collapsible Sticky Notes, GIFs w/ Focus Pause, Personal Sticker Drawer | §3.1, §3.2, §3.3, §3.4 |
| `R-PDF-01..04`, `SEAM-02`, `SEAM-03` | Non-destructive PDF page interleaving, hardened `pdfjs-dist >= 6.5.438` 2-tier `512×512` tiling, 7-layer `multiply`/`screen` highlighter stack, isolated client-worker `@cantoo/pdf-lib >= 2.11.0` flattened export | §3.1, §3.5 |
| `R-SYNC-01..02`, `SEAM-05` | Better Auth (`>= 1.7.30`), sharded `NotebookMetaDoc` + lazy per-page `PageCanvasDoc` (`yjs` + `lib0` 7B/sample packing), single-DB `Dexie.js` + OPFS, Hocuspocus multiplexed WS | §4.1, §4.2 |
| `R-INT-01..04` | Incremental `drive.file` + Google Picker Drive/Docs flows, AES-256-GCM (+ `user_id` AAD) token vault, server-proxied `@google/genai >= 3.9.0` Quiet Gemini Side Drawer & offline In-Notebook Review Deck | §4.3, §4.4 |
| `R-SEC-01..03` | 100% permissive OSS BOM, December 2026 CVE pins, Postgres `FORCE RLS`, raw SVG upload ban + magic-byte checks, 5-min presigned R2 URLs, `'unsafe-eval'`-free CSP & Tauri capabilities | §2.1, §4.1, §4.5 |
| `SEAM-04`, `SEAM-09`, `SEAM-10` | Selective Excalidraw math replication boundary, HP Spectre Win11/iPad pointer hysteresis state machine, non-overlapping monorepo & build-swarm slices | §2.2, §3.6, §5.1–5.3 |

---

## 1. Muji Design System, Comfy Night Desk & Static Front-View Cover Studio Specification

### 1.1 Strict Anti-Slop Design Law (`R-UI-03`, `R-UI-05`)

Every component in `packages/design-system` and `apps/web` is governed by six machine-enforced UI constraints (verified in CI by `scripts/ci-security-gates.ts`):

1. **Rectilinear `0px–4px` Geometry Only:** Docked rails, headers, drawers, and page sheets use `0px` or `2px` corners; buttons, inputs, cards, and selection bars use `2px`, `3px`, or `4px` maximum. **`rounded-full`, `9999px`, `border-radius: 50%` (except `4px–8px` ink-width preview dots), and pill toolbars are banned.**
2. **Zero Glassmorphism:** **`backdrop-filter: blur(...)` and translucent frosted UI toolbars are banned.** Tool rails and contextual action bars use solid opaque stationery surfaces (`--cia-bg-surface`) framed by crisp `1px` hairline borders (`--cia-border-hairline`).
3. **Zero Neon, Saturated Gradients, or Glow Shadows:** No linear/radial SaaS gradients on chrome, no colored drop-shadow glows, and no pure `#000000` on `#FFFFFF` harsh contrast. Depth comes exclusively from `1px` borders and grounded `2px–6px` low-opacity contact shadows.
4. **Zero Floating Clutter & Zero AI Sparkle Spam:** No floating pill islands hovering over note content. AI features never auto-popup, never display ghost text while writing, and **never use sparkle glyphs (`U+2728`, `U+2726`, magic-wand icons)**. All AI triggers use quiet, plain typographic labels: `AI Study` (top rail drawer toggle) and `Transcribe` / `Explain` (contextual Lasso bar).
5. **Zero Surviving OSS Chrome:** Because we build `@cianotes/canvas-engine` clean-room rather than mounting `<Excalidraw />`, 0% of Excalidraw's `Island.scss` floating pills, `Virgil`/`Excalifont` comic fonts, or `@excalidraw/sloppy` (`roughjs`) sketchy lines exist in the codebase.

### 1.2 Complete CSS Custom Properties Token Specification (`R-UI-01`, `R-UI-02`)

```css
/* packages/design-system/src/tokens.css */
:root,
[data-theme="muji-light"] {
  /* Workspace & Chrome Surfaces ("Muji Stationery Desk") */
  --cia-bg-desk: #F4F1EA;            /* Warm unbleached paper stone workspace */
  --cia-bg-surface: #FAF9F6;         /* Clean ivory rail, drawer, card & default sheet */
  --cia-bg-surface-subtle: #EFECE4;  /* Pressed/active rectilinear control fill */
  --cia-bg-surface-elevated: #FCFBF8;/* Popover / Cover Studio modal surface */

  /* Hairline Borders & Dividers (Always 1px solid) */
  --cia-border-hairline: #DFDBD2;    /* Primary 1px warm hairline */
  --cia-border-strong: #C8C2B6;      /* Active input / table outer frame / paper edge */
  --cia-border-focus: #9E3B33;       /* Keyboard & active tool 1px crimson indicator */

  /* Typography & Iconography */
  --cia-text-primary: #23211E;       /* Deep sumi charcoal UI & default ink */
  --cia-text-secondary: #524E47;     /* Secondary labels & drawer body */
  --cia-text-muted: #767168;         /* Muted stone metadata, timestamps, page counts */
  --cia-accent-crimson: #9E3B33;     /* Sparing Muji crimson stamp accent */
  --cia-accent-crimson-tint: #F5EAE8;/* Subtle active selection background */
  --cia-status-ok: #4A6B53;          /* Muted sage sync indicator */
  --cia-status-warn: #9C6B30;        /* Warm ochre offline indicator */

  /* Physical Paper Stocks (Light Mode Default) */
  --cia-paper-ivory: #FAF9F6;
  --cia-paper-cotton: #F5F1E6;
  --cia-paper-kraft: #DFD3BE;
  --cia-paper-rule-line: #E2DDD3;    /* Crisp 0.5pt ruled/grid/dot template pigment */
  --cia-paper-cornell-cue: #D5CFC3;  /* Cornell left cue column & summary rule */

  /* Strict Anti-Slop Radii & Shadows */
  --cia-radius-none: 0px;
  --cia-radius-xs: 2px;              /* Paper corners, sticky tabs, swatches, badges */
  --cia-radius-sm: 3px;              /* Buttons, inputs, contextual lasso bar */
  --cia-radius-md: 4px;              /* Modal panels, notebook cover outer corners */
  --cia-shadow-sheet: 0 1px 3px rgba(35, 33, 30, 0.06), 0 4px 12px rgba(35, 33, 30, 0.04);
  --cia-shadow-cover: 0 2px 5px rgba(35, 33, 30, 0.08), 0 8px 20px rgba(35, 33, 30, 0.05);
}

[data-theme="night-desk"] {
  /* Workspace & Chrome Surfaces ("Comfy Night Desk" — low-contrast warm charcoal) */
  --cia-bg-desk: #171614;            /* Deep warm desk slate (zero harsh #000000) */
  --cia-bg-surface: #201E1B;         /* Quiet warm charcoal rail & drawer chrome */
  --cia-bg-surface-subtle: #2A2723;  /* Active tool / hover rectilinear state */
  --cia-bg-surface-elevated: #262420;/* Contextual bar / Cover Studio surface */

  /* Hairline Borders */
  --cia-border-hairline: #33302B;
  --cia-border-strong: #46423B;
  --cia-border-focus: #C25950;

  /* Typography & Accents (Calibrated warm low-glare luminance) */
  --cia-text-primary: #E6E2D8;       /* Warm parchment chalk */
  --cia-text-secondary: #B8B2A6;
  --cia-text-muted: #8E887D;
  --cia-accent-crimson: #C25950;     /* Softened night terracotta-crimson */
  --cia-accent-crimson-tint: #332220;
  --cia-status-ok: #6D9477;
  --cia-status-warn: #C49358;

  /* Night Paper Stocks */
  --cia-paper-night-slate: #1F1E1C;  /* Default Night Desk study sheet */
  --cia-paper-night-espresso: #241F1B;/* Extra-warm late-night reading stock */
  --cia-paper-rule-line: #302D28;
  --cia-paper-cornell-cue: #3B3730;

  --cia-shadow-sheet: 0 2px 6px rgba(0, 0, 0, 0.28);
  --cia-shadow-cover: 0 3px 10px rgba(0, 0, 0, 0.36);
}
```

#### Curated Muted Natural Ink & Highlighter Palette (Canonical Storage vs Night Display LUT)
All strokes store **canonical daytime hex tokens** in Yjs so daytime viewing and `@cantoo/pdf-lib` PDF exports remain 100% authentic stationery colors. When `data-theme="night-desk"` is active (unless the user toggles **1-Tap Daylight Paper Preview**), `@cianotes/canvas-engine` applies a non-destructive display-time color lookup table (`SEAM-02`):

| Token ID | Stationery Name | Canonical Hex (Light & PDF Export) | Night Desk Display Hex (Dark Slate / Espresso Paper) |
| :--- | :--- | :---: | :---: |
| `ink-sumi` | Muji Sumi Charcoal *(Default)* | `#23211E` | `#EAE5DC` *(Warm Bone Chalk)* |
| `ink-blueblack` | Blue-Black Fountain | `#24364A` | `#8FAEC9` |
| `ink-crimson` | Muji Annotate Crimson | `#9E3B33` | `#D9776F` |
| `ink-pine` | Forest Pine | `#2F5241` | `#7EB095` |
| `ink-ochre` | Raw Ochre | `#8F6528` | `#D4A762` |
| `ink-terracotta` | Burnt Terracotta | `#9A5236` | `#D88C6F` |
| `ink-plum` | Muted Plum | `#5B3E5C` | `#B592B6` |
| `ink-graphite` | 2B Graphite Lead | `#34322E` | `#CFC9BE` |
| `hl-ochre` | Soft Ochre Highlighter | `#E9D282` (`multiply @ 0.38`) | `#6B5B28` (`screen @ 0.28`) |
| `hl-sage` | Matcha Sage Highlighter | `#BBD4B8` (`multiply @ 0.38`) | `#2E4F37` (`screen @ 0.28`) |
| `hl-blush` | Dusty Sakura Highlighter | `#E6C2BE` (`multiply @ 0.38`) | `#5E3432` (`screen @ 0.28`) |
| `hl-sky` | Pale Slate-Sky Highlighter | `#BDD2DE` (`multiply @ 0.38`) | `#2D4859` (`screen @ 0.28`) |
| `hl-stone` | Warm Fog Gray Highlighter | `#D6D2C9` (`multiply @ 0.38`) | `#45423C` (`screen @ 0.28`) |

### 1.3 Stationery Typography Hierarchy (`R-UI-04`)

All fonts are **self-hosted WOFF2** precached by the PWA Service Worker and bundled in Tauri (zero runtime Google Fonts requests, zero offline layout shift):
- **UI & Metadata Sans (`--cia-font-sans`):** `'Inter Variable', system-ui, sans-serif` — `12px–14px` UI labels, `letter-spacing: -0.01em`, mandatory `font-variant-numeric: tabular-nums` on all page counters (`p. 014 / 180`), dates, zoom badges (`125%`), and ruler ticks.
- **Academic Study Serif (`--cia-font-serif`):** `'Source Serif 4 Variable', Georgia, serif` — selectable per Markdown Text Box and Review Deck card for textbook-grade long-form reading comfort.
- **Code & Formula Source Mono (`--cia-font-mono`):** `'JetBrains Mono', monospace` — inline code spans, fenced code blocks, and KaTeX authoring inputs.
- **Math Typesetting:** `KaTeX >= 0.19.1` self-hosted fonts for `$...$` inline and `$$...$$` display equations.

### 1.4 Dashboard, Static Front-View Physical Covers & Cover Studio Pipeline (`R-DASH-01..03`)

#### Orthographic Shelf Organization
- **Navigation Rail (`220px` left docked rail on desktop/tablet; collapsible drawer on phone):**
  - **Quick Views:** `Recent`, `Bookmarks`, `Trash` (30-day soft-delete via `notebooks.deleted_at`; 1-click `Restore` or `Delete Permanently`).
  - **Subjects / Folders:** Nested 2-level academic hierarchy (e.g., `Fall Semester -> BIO 204 Cell Biology`, `MATH 301 Linear Algebra`) with muted stationery folder color tags.
- **Strictly Straight-On Static Front-View Physical Covers (`R-DASH-01`, `R-DASH-02`):**
  - **Zero tilted 3D models or hover perspective rotations.** Every notebook renders as a true orthographic front elevation resting flat on the `#F4F1EA` / `#171614` desk, scaled proportionally to its real physical paper dimensions:
    - `A4 Portrait` (`210 × 297 mm` -> `1 : 1.414`, card width `188px × 266px`)
    - `B5 JIS Portrait` (`182 × 257 mm` -> `1 : 1.412`, card width `172px × 243px`)
    - `A5 Portrait` (`148 × 210 mm` -> `1 : 1.419`, card width `150px × 213px`)
    - `Slide Landscape 16:9` (`240px × 135px`) & `Slide Landscape 4:3` (`220px × 165px`)
  - **Stacked Paper-Edge Thickness:** Right and bottom edges display a `3px` stepped paper-block rim (`1px` `#EAE6DC`, `1px` `#DED9CE`, `1px` `#CFC9BC`) plus a small rectilinear Muji crimson bookmark ribbon tail at the bottom edge when the notebook is bookmarked.

#### Four Authentic Left-Edge Bindings & Cover Studio 6-Pass `<canvas>` Compositing Pipeline (`R-DASH-03`)

```mermaid
flowchart LR
  U["1. Base Stock OR Sanitized User Cover Art\n(PNG/JPEG/WebP via createImageBitmap — Raw SVG Banned)"]
  G["2. Material Texture Grain Pass\n(Tileable 256x256 Kraft / Linen / Cotton Heightmap\nmultiply @ 0.14 + soft-light @ 0.22)"]
  S["3. Spine Crease & French-Joint Groove\n(1px dark line + 2px warm highlight bevel at x = 14%)"]
  B["4. Left-Edge Binding Hardware Overlay\n(Cloth Tape | Double-Ring Wire | Woven Linen | Frosted PP)"]
  L["5. Muji Kraft/Ivory Paper Label or Stamped Foil Title\n(Course Code, Title, Term, Page Count)"]
  O["6. Cached 2x WebP Cover Bitmap\n(Stored in OPFS + R2, rendered in <0.5ms on Shelf)"]
  U --> G --> S --> B --> L --> O
```

1. **Four Binding Renderers:**
   - **`muji-cloth-tape`:** Iconic `14%`-width matte woven bookcloth tape spine (charcoal `#2C2A27`, navy `#273445`, crimson `#8A332C`, or forest `#2D4739`) over unbleached kraft/ivory paperboard with a crisp `1px` pressed seam.
   - **`double-ring-spiral`:** Punched `4×4px` rectilinear die-cut holes along the left margin paired with crisp SVG twin-loop matte steel/gunmetal wire rings casting a `1px` contact shadow onto the cover.
   - **`hardcover-linen`:** Full-bleed cross-woven book-linen normal/heightmap grain with a vertical French-joint debossed hinge crease (`x = 18px`) and `3px` rounded right corners.
   - **`translucent-frosted-pp`:** Semi-translucent (`alpha = 0.80`) matte frosted polypropylene overlay gently composited over a low-contrast desaturated thumbnail of Page 1 (e.g., showing the faint outline of the lecture title slide or Cornell grid underneath, exactly like a real Muji PP ring notebook!).
2. **Custom Cover Art Under Physical Grain (`R-DASH-03`, `R-SEC-02`):**
   - Users can upload custom cover artwork (`PNG`, `JPEG`, `WebP` `<= 15 MB`, `<= 8192×8192 px`, magic-byte validated; **raw `image/svg+xml` strictly rejected**).
   - Cover Studio decodes the image via `createImageBitmap()` (stripping EXIF metadata and trailing polyglot bytes), crops/positions it into the cover frame, and composites Pass 2 (tileable material grain in `multiply` + `soft-light`), Pass 3 (spine groove shading), Pass 4 (binding hardware), and Pass 5 (optional rectilinear paper label sticker) **on top of the uploaded art**, so even anime art, botanical prints, or anatomy diagrams look physically printed onto real textured stationery rather than pasted as a flat digital JPEG.

### 1.5 Page Overview Grid (`R-DASH-04`)

Clicking any notebook cover on the Dashboard opens the **Page Overview Grid** (instant `< 60ms` load from `NotebookMetaDoc` + cached OPFS `320px` WebP thumbnails):
- **Header Bar:** Breadcrumb (`Subjects / BIO 204 / Lecture 07`), inline title/cover edit button, prominent primary rectilinear CTA **`Resume Page 14 ->`** (jumps straight to `last_opened_page_id`), and notebook tab switcher (`Overview | Study Canvas | Review Deck [12 Due]`).
- **Filter Strip:** `All (64) | Bookmarked (5) | Annotated (28) | PDF Slides (52) | Added Notes (12)` (zero pill tabs — crisp `1px` bottom-underline active indicator in `--cia-accent-crimson`).
- **Interactive Page Grid Operations (All `O(1)` via `NotebookMetaDoc`):**
  - **Drag-and-Drop Reorder:** Updates `PageDescriptor.index` via `fractional-indexing` (`generateKeyBetween(prev, next)`).
  - **Interleave Study Page (`+` button visible between every pair of thumbnails):** Inserts a `Blank`, `Dot Grid`, `Square Grid`, `Ruled`, `Cornell Notes`, or `Study Planner` page (matching either the adjacent PDF slide dimensions or standard `A4`/`B5`) directly between two lecture slides.
  - **Per-Page & Multi-Select Actions:** `Duplicate Page` (clones `PageDescriptor` + `PageCanvasDoc` without duplicating source PDF bytes), `Rotate 90°`, `Bookmark` (crimson corner tab), `Export Selected Pages to PDF`, and `Delete`.

---

## 2. Safety-Vetted Open-Source Replication & Excalidraw Adaptation Strategy

### 2.1 Complete Security-Audited Open-Source Bill of Materials (`R-SEC-01`, `R-SEC-02`)

Per `03-security-and-license-audit.md` (`#8`), **100% of CiaNotes runtime and build dependencies carry permissive OSI licenses (`MIT`, `Apache-2.0`, `CC0-1.0`)** and are pinned to exact patched December 2026 versions:

| Package & **Mandatory Version Pin** | Repo (`owner/repo`) | License | Audit Verdict | Role & Enforced CVE / Engineering Mitigations |
| :--- | :--- | :---: | :---: | :--- |
| `perfect-freehand@^1.2.3` | `steveruizok/perfect-freehand` | `MIT` | `APPROVED` | Variable-width stroke outlines (`PF_SCALE = 4` + quadratic midpoint smoothing) for Muji Gel & Fountain Pen. Zero deps. |
| `rbush@^4.0.1` | `mourner/rbush` | `MIT` | `APPROVED` | 2D R-tree spatial index per page surface for 120Hz eraser hit-testing, Scribble-to-Erase target lookup, Lasso, and tile culling. |
| `twgl.js@^5.5.4` | `greggman/twgl.js` | `MIT` | `APPROVED WITH MITIGATIONS` | ~9 KB gzip WebGL2 helper. **Mitigations:** Single shared viewport WebGL2 context; handle `webglcontextlost`/`restored`; compile static bundled GLSL ES 3.00 shaders only. |
| `fractional-indexing@^3.2.0` | `rocicorp/fractional-indexing` | `CC0-1.0` | `APPROVED` | Conflict-free lexicographical z-index (`BaseCanvasElement.index`) and page ordering (`PageDescriptor.index`). |
| `@excalidraw/math@^0.18.1`, `@excalidraw/laser-pointer@^1.3.1` | `excalidraw/excalidraw` | `MIT` | `APPROVED WITH MITIGATIONS` | Zero-dep 2D vector/PCA math & decaying study laser trail. **Mitigations:** **Strictly ban `@excalidraw/excalidraw` monolithic UI (`CVE-2026-97224`) and `@excalidraw/sloppy` (`roughjs`)**; never parse `.excalidraw` `customData` HTML. |
| `gifuct-js@^2.1.2` | `matt-way/gifuct-js` | `MIT` | `APPROVED WITH MITIGATIONS` | Pure-JS GIF frame fallback alongside WebCodecs `ImageDecoder`. **Mitigations:** Enforce `<= 15 MB`, `<= 2048×2048 px`, `<= 400` frames, `<= 64 MB` decoded memory cap per active GIF. |
| `nanoid@^5.1.11` | `ai/nanoid` | `MIT` | `APPROVED WITH MITIGATIONS` | Mitigates `CVE-2026-73086`. Non-secret element/stroke/page IDs only (auth/capability secrets use `crypto.randomBytes(32)`). |
| `marked@^18.4.1` | `markedjs/marked` | `MIT` | `APPROVED WITH MITIGATIONS` | Mitigates `CVE-2026-41680` OOM recursion. Cap per-box input `<= 64 KB`; 100% output piped through `sanitizeStudyHtml()` (`DOMPurify`). |
| `dompurify@^3.5.1` | `cure53/DOMPurify` | `Apache-2.0` *(elected)* | `APPROVED WITH MITIGATIONS` | Mitigates `CVE-2026-144292`. Centralized `sanitizeStudyHtml()` with `IN_PLACE: false`, `ALLOW_UNKNOWN_PROTOCOLS: false`, forbidding `script`, `style`, `iframe`, `object`, `embed`, `form`, `svg`, `foreignObject`, `math`, and inline `on*`/`style` attrs. |
| `katex@^0.19.1` | `KaTeX/KaTeX` | `MIT` | `APPROVED WITH MITIGATIONS` | Mitigates `CVE-2026-103923`. Hardcode `{ trust: false, throwOnError: false, maxSize: 10, maxExpand: 1000 }` at every math render site. |
| `pdfjs-dist@^6.5.438` | `mozilla/pdf.js` | `Apache-2.0` | `APPROVED WITH MITIGATIONS` | Mitigates `CVE-2024-4367` & `CVE-2026-16633` (CVSS 8.6). Hardcode `isEvalSupported: false`, `enableXfa: false`, `annotationMode: AnnotationMode.DISABLE`, zero `PDFScriptingManager`/`XfaLayer`, `https:`/`mailto:` link validator, local worker/CMaps/fonts, `'unsafe-eval'`-free CSP. |
| `@cantoo/pdf-lib@^2.11.0` | `cantoo-scribe/pdf-lib` | `MIT` | `APPROVED WITH MITIGATIONS` | Active MIT replacement for dormant `Hopding/pdf-lib`. **Mitigations (`CWE-409` Flate bomb):** Execute **exclusively in client `pdf-export.worker.ts`** (NEVER on Node server), `30,000 ms` Worker watchdog (`worker.terminate()`), pre-validate PDFs `<= 150 MB` & `<= 1,000 pages`. |
| `fontkit@^2.0.4` | `foliojs/fontkit` | `MIT` | `APPROVED WITH MITIGATIONS` | Unicode TTF subsetter inside `pdf-export.worker.ts`. Feed **only** trusted bundled CiaNotes fonts (`Inter`, `Source Serif 4`, `JetBrains Mono`). |
| `yjs@^13.6.27`, `y-protocols@^1.0.6`, `lib0@^0.2.99` | `yjs/yjs`, `dmonad/lib0` | `MIT` | `APPROVED WITH MITIGATIONS` | Sharded CRDT & compact binary stroke encoder. Pin stable `13.6.x` (no v14 RC); cap update frames `<= 2 MB` and per-page snapshots `<= 16 MB`. |
| `dexie@^4.4.7`, `dexie-react-hooks@^4.2.0` | `dexie/Dexie.js` | `Apache-2.0` | `APPROVED WITH MITIGATIONS` | Single per-user IndexedDB (`cianotes_${userId}`) + OPFS `/opfs/users/${userId}/` with shared-device sign-out data purge flow. |
| `@hocuspocus/server@^2.15.x`, `@hocuspocus/provider@^2.15.x` | `ueberdosis/hocuspocus` | `MIT` | `APPROVED WITH MITIGATIONS` | Multiplexed Yjs WS sync. Mandatory `onAuthenticate` verifying session + `u:${userId}:nb:${nbId}:*` + Postgres ownership, 5-min session re-check, `maxPayload: 2 MB`. |
| `hono@^5.0.1`, `@hono/node-server` | `honojs/hono` | `MIT` | `APPROVED WITH MITIGATIONS` | Mitigates `GHSA-586x-c76g-h528` & `GHSA-39q9-qp46-w8xg`. Explicit `requireAuth` on `/api/*` (never `except()`), JSON/API body cap `<= 10 MB`. |
| `better-auth@^1.7.30` | `better-auth/better-auth` | `MIT` | `APPROVED WITH MITIGATIONS` | Mitigates `CVE-2026-114607` & `GHSA-fvxx-76fc-893x`. Enable **ONLY** `emailAndPassword` (Argon2id) + `socialProviders.google` (PKCE `S256` + `email_verified === true`); ban `magicLink`, `emailOTP`, `oauthProxy`, `electron`, `sso`; disable stateless `cookieCache`. |
| `drizzle-orm@^0.45.4`, `pg@^8.16.x` | `drizzle-team/drizzle-orm`, `brianc/node-postgres` | `Apache-2.0` / `MIT` | `APPROVED WITH MITIGATIONS` | Mitigates `CVE-2026-39356`. Enforce UUID validation + `SELECT set_config('app.current_user_id', $1, true)` inside `withTenantContext` RLS transactions + TLS `rejectUnauthorized: true`. |
| `@aws-sdk/client-s3@^3.x`, `@aws-sdk/s3-request-presigner@^3.x` | `aws/aws-sdk-js-v3` | `Apache-2.0` | `APPROVED WITH MITIGATIONS` | Server-only private R2/S3 presigner (`<= 300s` TTL, `tenants/${userId}/blobs/${sha256}`, exact `Content-Type`/`Content-Length`, `attachment` + `nosniff`). |
| `zod@^3.24.x` | `colinhacks/zod` | `MIT` | `APPROVED` | Runtime boundary schema validation across REST, WS, Gemini JSON, and sticker imports. |
| `@google/genai@^3.9.0` | `googleapis/js-genai` | `Apache-2.0` | `APPROVED WITH MITIGATIONS` | **Server-side `apps/api` ONLY** (legacy `@google/generative-ai` banned); sliding-window per-user rate limits + daily token budget; untrusted outputs sanitized via `sanitizeStudyHtml()`. |
| `vite@^8.4.2`, `vite-plugin-pwa@^1.1.x` | `vitejs/vite`, `vite-pwa/vite-plugin-pwa` | `MIT` | `APPROVED WITH MITIGATIONS` | Mitigates `CVE-2026-140097`. Lock dev host to `127.0.0.1`; CI gate blocking secret `VITE_*` vars; Workbox `navigateFallbackDenylist: [/^\/api\//]` + zero `/api/*` SW caching. |
| `tauri >= 2.11.6`, `@tauri-apps/cli >= 2.13.0`, `plugin-{opener,deep-link,dialog,updater}` | `tauri-apps/tauri`, `plugins-workspace` | `Apache-2.0 OR MIT` | `APPROVED WITH MITIGATIONS` | Mitigates `GHSA-w28w-mhc8-qvjv` & `CVE-2026-42184`. **Ban `tauri-plugin-shell`**; keep main WebView on bundled app origin; Ed25519-signed updates. |

#### Strictly Banned / Rejected Packages (Enforced by CI `package.json` & Lockfile Gate)
`tldraw` / `@tldraw/*` (proprietary watermark license), `@excalidraw/excalidraw` (`CVE-2026-97224` + pill UI), `@excalidraw/sloppy` / `roughjs`, `LinwoodDev/Butterfly` / `mupdf.js` / `obsidian-excalidraw-plugin` / `leed_pdf_viewer` / `thesys-core` (`AGPL-3.0`), `rnote` / `saber` / `FineNotes` / `xournalpp` / `wournal` (`GPL`/`LGPL` — zero code copy), `embedpdf/*` & `cloudpdf/server` (mixed `FCL-1.0-ALv2`), `toeverything/AFFiNE`, `Hopding/pdf-lib`, `wojtekmaj/react-pdf`, `y-indexeddb`, `tauri-plugin-shell`, and `@google/generative-ai`.

### 2.2 Excalidraw & Permissive MIT Selective Replication Blueprint (`SEAM-04`)

Rather than mounting Excalidraw's 9,000-line `<Excalidraw />` React monolith (which locks in floating pill islands, lacks partial-stroke erasing, freezes GIFs on Frame 0, lacks textured shaders, and cannot interleave multi-page `pdf.js` + `multiply` highlighter stacks), CiaNotes builds a focused ~4,500-LOC framework-agnostic **`@cianotes/canvas-engine`** package combining:

1. **Direct Permissive Runtime Imports:** `perfect-freehand`, `rbush`, `twgl.js`, `fractional-indexing`, `@excalidraw/math` (2D vectors, segments, polygons, `pca.ts` eigenvalues/skewness/kurtosis), and `@excalidraw/laser-pointer`.
2. **Clean-Room Replicated MIT Algorithmic Patterns (Retaining Upstream MIT Copyright Notices in `THIRD_PARTY_NOTICES.md`):**
   - *From `excalidraw/excalidraw` (`MIT`):* (a) 64-point resampled statistical-moment shape classifier features (`gapRatio`, `elongation`, `majorSkew`, `hullFillRatio`, `cornerTurnShare`, `kurtosisProduct`, `shaftDeviationRatio` from `packages/element/src/convertToShape.ts`), extended with RDP & Taubin circle/ellipse fitting; (b) `version` + `versionNonce` + `isDeleted` optimistic element reconciliation fields; (c) property-delta local Undo/Redo stack (`packages/history`) layered cleanly over `Y.UndoManager`.
   - *From `swimmingbrain/brainotes` (`MIT`) & `personalizedrefrigerator/js-draw` (`MIT`):* (a) 1-Euro adaptive low-pass digitizer filter (`minCutoff = 1.4 Hz, beta = 0.035`) + bounded (`0.6pt`) corner-preserving Gaussian lift `refit()`; (b) 14-iteration binary-search centerline `cutStroke()` partial-stroke splitter; (c) isolated `OffscreenCanvas` `alpha = 1.0` highlighter pool composited via `multiply`; (d) `navigator.ink.requestPresenter()` Windows 11 DirectComposition delegated trail lifecycle.
3. **100% Purpose-Built CiaNotes Subsystems:** Unified multi-page + infinite-surface camera & coordinate engine, world-UV `twgl.js` Graphite Pencil paper-tooth & Fountain Pen capillary-rim GLSL shaders, 6-Gate Magic Scribble-to-Erase classifier, Muji rectilinear Tables, hybrid Markdown + local-ink Collapsible Sticky Notes, pauseable GIF scheduler, and 2-tier `512×512` `pdf.js` tile compositor.

### 2.3 Unified Bounded-Page (v1) + Zero-Rewrite Infinite-Page Coordinate Seam (`R-PAGE-01..02`, `SEAM-01`)

#### Canonical Unit: `1 Surface Unit = 1 PDF Point = 1/72 inch`
Storing all geometry in **72-DPI PDF Points (`pt`)** with top-left surface origin `(0, 0)` eliminates every unit-conversion seam between `pdf.js` (`scale: 1` viewport is natively `72-DPI pt`), `@cianotes/canvas-engine` brushes (`0.38mm = 1.08pt`, `0.5mm = 1.42pt`, `0.7mm = 1.98pt`), and `@cantoo/pdf-lib` export (`drawSvgPath` `{ x: 0, y: pageHeight, scale: 1 }` maps `(xPt, yPt)` losslessly to `(xPt, pageHeight - yPt)`):

| Surface Preset | `kind` | `bounds` (`SurfaceLocal` in `pt`) | Supported Templates |
| :--- | :---: | :--- | :--- |
| **A4 Portrait** *(Default)* | `'paper'` | `{ x: 0, y: 0, w: 595.28, h: 841.89 }` | `blank`, `dot`, `grid`, `ruled` (`24pt` spacing), `cornell`, `planner` |
| **B5 JIS Portrait** *(Muji Standard)* | `'paper'` | `{ x: 0, y: 0, w: 515.91, h: 728.50 }` | `blank`, `dot`, `grid`, `ruled` (`21pt` spacing), `cornell`, `planner` |
| **A5 Portrait** | `'paper'` | `{ x: 0, y: 0, w: 419.53, h: 595.28 }` | `blank`, `dot`, `grid`, `ruled` (`20pt` spacing), `cornell`, `planner` |
| **Slide 16:9 / 4:3** | `'paper'` | `960 × 540 pt` / `720 × 540 pt` | `blank`, `dot`, `grid`, `cornell` |
| **Imported PDF Page** | `'pdf'` | `{ x: 0, y: 0, w: pdfViewport.width, h: pdfViewport.height }` | PDF slide underlay + optional subtle margin extension |
| **Infinite Page (`v1.1` Seam)** | `'infinite'` | **`null` (Unbounded 2D `pt` plane)** | `blank`, `dot`, `grid` (viewport-frustum tiled) |

#### Zero-Rewrite Camera & Scene Graph Seam (`computeSurfacePlacements`)
Every canvas tool, hit-tester (`RBush`), Lasso crop, Sticky Note, and `PageCanvasDoc` (`Y.Doc`) addresses a **`SurfaceAdapter`** interface:
```typescript
export interface SurfacePlacement {
  pageId: string;
  worldOriginXPt: number;           // World X of surface (0,0)
  worldOriginYPt: number;           // World Y of surface (0,0)
  boundsPt: { w: number; h: number } | null; // null => Infinite Page!
}
```
1. **`ContinuousVertical` (v1 Default):** Stacks heterogeneous pages centered horizontally (`worldOriginXPt = -w_i / 2`, `worldOriginYPt = cumulativeHeight + i * 24pt`), so a `960pt`-wide 16:9 lecture slide sits cleanly above a `595.28pt`-wide A4 Cornell notes sheet! Camera clamps horizontal overscroll softly to `maxVisibleWidth + 160pt`.
2. **`SinglePage` & `TwoPageSpread`:** Places 1 page centered or 2 adjacent pages side-by-side (`[-w_L - 8pt, 0]` and `[+8pt, 0]`) with discrete page-turn navigation.
3. **`InfinitePage` (`kind: 'infinite'`, `boundsPt: null`):** Sets `worldOriginXPt = 0, worldOriginYPt = 0`, disables camera pan clamping (`clampCamera = false`), switches Layer 0 template rendering from `[0..w, 0..h]` to current camera frustum `[camLeft..camRight, camTop..camBottom]`, and hashes dirty ink tiles by unbounded integer tile coordinates `(Math.floor(xPx / 512), Math.floor(yPx / 512))`. **Zero changes** are required to `InkStrokeElement`, `RBush`, `lib0` stroke binary packing, Lasso, Sticky Notes, or Hocuspocus sync when enabling Infinite Pages!


---

## 3. Study Canvas, Textured Brush Shaders, Gestures, Hybrid Elements, PDF Engine & Device Input Matrix

### 3.1 Seven-Layer Isolated Page Compositor (`R-PDF-03`, `SEAM-02`)

Every visible page container applies CSS `isolation: isolate` so blend operations composite strictly against that sheet's paper + PDF pixels and never bleed into the `--cia-bg-desk` workspace:

```mermaid
flowchart TB
  L6["Layer 6 (DOM World Matrix Overlay): Markdown/KaTeX Boxes, Muji Tables, Collapsible Matte Stickies, Pauseable GIFs, Lasso Bar"]
  L5["Layer 5 (pdf.js Selectable TextLayer): Transparent spans; pointer-events:none while drawing, auto in Text-Select / Alt-hold"]
  L4["Layer 4 (120Hz Wet-Ink Active Stroke Overlay): Viewport WebGL2/2D desynchronized canvas + Win11 navigator.ink OS trail"]
  L3["Layer 3 (Committed Static Ink & Shapes Tile Cache): Pooled 512x512 tiles baked from shared twgl.js WebGL2 world-UV shaders"]
  L2["Layer 2 (Isolated Chisel Highlighter Buffer): Same-color alpha=1.0 pool -> mix-blend-mode: multiply (Light) / screen (Night Smart)"]
  L1["Layer 1 (pdf.js Slide Base + 512x512 High-DPI Tile Pool + Underlay Images): multiply over ivory (Light) or 3 Night Modes"]
  L0["Layer 0 (Paper Stock, Procedural Tooth Grain & Pixel-Snapped Vector Templates): #FAF9F6 Ivory / #1F1E1C Night Slate"]
  L0 --> L1 --> L2 --> L3 --> L4 --> L5 --> L6
```

#### Light Mode vs Comfy Night Desk PDF & Highlighter Blending (`SEAM-02`)
- **In Light Mode ("Muji Stationery Desk"):**
  - `pdf.js` slides render onto Layer 1 and composite over `#FAF9F6` Muji ivory (`multiply`), softening harsh `#FFFFFF` slide whitespace into glare-free paper ivory while keeping color figures faithful.
  - Chisel Highlighter strokes render onto Layer 2's isolated `OffscreenCanvas` at **full opacity (`alpha = 1.0`) per color bucket** (preventing ugly dark overlap knots where two strokes cross), then composite onto `(Layer 0 + Layer 1)` via **`mix-blend-mode: multiply` at `alpha = 0.38`**. Because $0 \times C_{\text{hl}} = 0$, black PDF text (`#000000`) stays **100% razor-sharp black** in front of the highlighter, and Layer 3 foreground ink sits on top (`source-over`) completely untinted.
- **In Comfy Dark Mode ("Night Desk"):**
  - Users can switch among **3 Slide Night Modes** from a 1-click rectilinear top-bar toggle without altering stored strokes:
    1. **Smart Night Slide *(Default for text/math slides)*:** `pdf.js` renders with `background: '#1F1E1C'` and `pageColors: { background: '#1F1E1C', foreground: '#E8E3D9' }`; Layer 2 switches to **`mix-blend-mode: screen` (`alpha = 0.28`)** using the calibrated Night Highlighter LUT (§1.2), glowing gently behind warm chalk text; Layer 3 maps `#23211E` sumi ink to `#EAE5DC`.
    2. **Dimmed Daylight *(For histology/photography/art slides)*:** Preserves true chromatic hues at `filter: brightness(0.88)` with standard `multiply` highlighter.
    3. **1-Tap Daylight Paper Preview:** Temporarily displays `#FAF9F6` ivory sheets inside the `#171614` Night Desk to preview exact daytime/print colors.

### 3.2 Textured Brush Engine (`twgl.js` World-UV Shaders) & Pinned Pen Tray (`R-CANVAS-01`, `SEAM-03`)

To respect browser WebGL context limits (`8–16` max contexts) and recover seamlessly from Windows 11 2-in-1 tablet fold / iPad backgrounding GPU resets, `@cianotes/canvas-engine` allocates **exactly one shared viewport-sized WebGL2 context** via `twgl.js@^5.5.4` (listening to `webglcontextlost` / `webglcontextrestored` to re-upload static shaders + grain heightmaps and re-bake visible tiles from `PageCanvasDoc` with zero data loss):

1. **Muji Gel Pen (`0.38mm = 1.08pt`, `0.5mm = 1.42pt`, `0.7mm = 1.98pt`):**
   - Feeds 1-Euro filtered `(xPt * 4, yPt * 4, pressure)` samples (`PF_SCALE = 4` prevents micro-loop vertex loss at `72-DPI pt` scale) into `perfect-freehand@^1.2.3` (`thinning: 0.12`, `smoothing: 0.25`, `streamline: 0.32`, `start.taper: 0`, `end.taper: 0.15 * size`), smoothed with quadratic midpoint curves and tessellated with analytical SDF edge anti-aliasing.
2. **Fountain Pen (Pressure + Velocity + Nib-Angle Calligraphic Taper + Capillary Rim):**
   - Computes synthetic effective pressure $p_{\text{eff}} = 0.65 p_{\text{hw}} + 0.35 (1 - \text{clamp}(v / v_{\max})) \cdot (0.55 + 0.45 |\sin(\theta_{\text{dir}} - \theta_{\text{nib}})|)$ (`thinning: 0.62`, `start.taper: 1.4 * size`, `end.taper: 3.2 * size`).
   - WebGL2 fragment shader adds a subtle physical liquid-ink capillary pooling rim along the stroke boundary (`rim = smoothstep(0.65, 0.95, v_edgeDist) * 0.14`).
3. **Graphite Pencil (World-UV Paper-Tooth Heightmap + Pressure + Stylus Tilt Shading):**
   - Computes stylus tilt magnitude $\tau = \text{clamp}(\sqrt{\text{tiltX}^2 + \text{tiltY}^2} / 65^\circ, 0, 1)$ and azimuth $\phi = \text{atan2}(\text{tiltY}, \text{tiltX})$.
   - Tilting the HP Spectre MPP 2.0 Pen or Apple Pencil widens the quad strip elliptically perpendicular to $\phi$ (`width = baseSize * (1.0 + 3.2 * τ)`) and softens peak opacity (`maxAlpha = mix(0.88, 0.42, τ)`).
   - **World-UV Fiber Lock (No Screen-Space "Shower-Door" Drift):** The static bundled GLSL ES 3.00 fragment shader samples a tileable $512 \times 512$ dual-scale Blue-Noise + Cold-Press Paper Fiber Heightmap $H(\mathbf{p}_{\text{surfacePt}})$ indexed strictly by **`SurfaceLocal` coordinates (`v_surfacePt / 64.0`)**, never `gl_FragCoord.xy`:
     $$\alpha_{\text{graphite}} = \text{maxAlpha} \cdot \text{smoothstep}\!\left(1.0 - p_{\text{eff}} \cdot 0.85 - 0.12,\; 1.0 - p_{\text{eff}} \cdot 0.35,\; H(\mathbf{p}_{\text{surfacePt}})\right) \cdot \text{falloff}_{\text{cross}}(v_{\text{uv}}, \tau)$$
     Light pressure skims only high paper-fiber peaks ($H > 0.75$), leaving natural paper valleys visible; firm pressure fills the valleys into dense `#34322E` 2B graphite.
4. **Chisel Highlighter ($30^\circ$ Angled Nib Ribbon):**
   - Custom 30-line flat-nib ribbon sweeper offsets `[-dx, -dy]..[+dx, +dy]` at fixed $30^\circ$ chisel angle (`10pt / 14pt / 18pt`), supporting optional straight-line horizontal/vertical snap on `380ms` dwell or `Shift`.
5. **Pinned Pen Tray:**
   - Docked directly inside the `44px` rectilinear tool rail (top or left/right user-dockable), holding up to **6 one-tap pinned pen presets** (e.g., *0.38 Black Gel*, *0.5 Crimson Gel*, *0.5 Blue-Black Fountain*, *2B Graphite*, *Ochre Chisel*, *Sage Chisel*) with crisp `2px`-radius swatch squares so students switch pens mid-lecture in a single tap with zero nested popovers.

### 3.3 Dual Eraser & 6-Gate Magic Scribble-to-Erase Gesture (`R-CANVAS-02`, `SEAM-06`)

1. **Whole-Stroke & Precision Partial-Stroke Split Eraser (`cutStroke()`):**
   - **Whole-Stroke Mode:** Queries page `RBush` along the eraser capsule segment and tombstones (`isDeleted = true`) intersecting unlocked strokes.
   - **Precision Split Mode:** Avoids slow polygon boolean clipping by running a **14-iteration binary search** (`< 0.05ms`) along intersected stroke centerline segments `(x, y, pressure, tiltMag, tiltAzimuth)` to locate exact capsule entry/exit parameters $t \in [0, 1]$. Splits a stroke cleanly into `0, 1, or 2+` child strokes with `capStart: false` / `capEnd: false` on cut faces so `perfect-freehand` renders crisp flat cuts rather than re-tapering sliced middles.
2. **6-Gate Deterministic Magic Scribble-to-Erase Classifier (`SEAM-06`):**
   - Evaluated on `pointerup` when active tool is Gel, Fountain, Pencil, or Highlighter (toggleable in settings, enabled by default):
     - **Gate 1 (Pencil Tilt-Shading Hardware Exemption):** If `tool === 'graphite-pencil'` AND mean tilt $\bar{\tau} > 0.48$ ($\approx 31^\circ$), **abort** (protects broad-side pencil shading).
     - **Gate 2 (Duration & Arc-Length Window):** Require $\Delta t \in [120\text{ ms}, 2200\text{ ms}]$ and arc-length $L \ge \max(36\text{ pt}, 48\text{ pt} / \text{zoom})$.
     - **Gate 3 (Tortuosity Ratio):** With net displacement $D = \|\mathbf{p}_{\text{end}} - \mathbf{p}_0\|$ and bounding-box diagonal $B_{\text{diag}}$, require $L / B_{\text{diag}} \ge 2.6$ AND $L / \max(D, 1\text{ pt}) \ge 3.2$ (rejects cursive `"m"/"w"` where $L / B_{\text{diag}} \approx 1.1\text{–}2.1$).
     - **Gate 4 (PCA Zigzag Reversals `>= 3`):** Project samples onto `@excalidraw/math` `principalAxes`; count smoothed 1D velocity sign reversals separated by amplitude $\ge 0.22 \cdot B_{\text{major}}$ and interior hairpin turn angle $\theta_{\text{turn}} > 135^\circ$. Require **`reversals >= 3`** (at least 4 back-and-forth passes).
     - **Gate 5 (Hull Self-Overlap Density):** Require swept virtual ribbon area divided by $\text{Area}(\text{convexHull}(\mathbf{p}))$ to satisfy $\rho \ge 0.32$ (rejects open spirals/diagrams).
     - **Gate 6 (`RBush` Underlying Target Coverage + Empty-Paper Rule):** Query `RBush` for unlocked strokes on the same surface created `> 150ms` earlier intersecting `scribbleHull (+4pt)`. Erase all strokes with **centerline coverage $\ge 0.45$** (or `>= 2` crossings AND coverage $\ge 0.28$). **Empty-Paper Rule:** If **zero** underlying strokes qualify, keep the stroke as normal ink! Commits `{ added: [], deleted: targetIds }` as **one atomic Undo step** with a quiet `120ms` opacity fade.

### 3.4 Lasso, Hold-to-Snap Shapes, Muji Tables, Markdown Boxes, Collapsible Sticky Notes, GIFs & Stickers (`R-CANVAS-03..07`, `SEAM-07`, `SEAM-08`)

1. **Lasso Selection & Plain-Typography Rectilinear Action Strip (`R-CANVAS-03`, `R-UI-03`):**
   - `RBush` broadphase + polygon enclosure/intersection selects strokes, shapes, Markdown boxes, tables, sticky notes, images, GIFs, and stickers.
   - Displays a `1px` dashed `--cia-accent-crimson` marquee with `4×4px` square handles and a flat `1px`-bordered rectilinear action strip (`border-radius: 3px`, zero glassmorphism, **zero sparkle glyphs**):
     `[ Recolor ] [ Copy ] [ Save Sticker ] [ Transcribe ] [ Explain ] [ Create Card ] [ Delete ]`
2. **Click-Anywhere Markdown + KaTeX Text Boxes (`R-CANVAS-04`):**
   - Clicking with the Text tool places a rectilinear box supporting Markdown headings, bullet/numbered lists, interactive study task checkboxes (`- [x]`), fenced code, and `$...$` / `$$...$$` KaTeX math.
   - **Ruled/Grid Baseline Snap:** When `snapToTemplateLines: true` on `ruled`, `grid`, or `cornell` pages (`spacingPt`), box `yPt` snaps to `marginTopPt + Math.round((yPt - marginTopPt) / spacingPt) * spacingPt` with `line-height: ${spacingPt}pt` so typed notes align directly onto physical sheet lines.
   - **Mandatory XSS Pipeline:** Input capped at `64 KB` -> `marked@^18.4.1` -> `katex@^0.19.1` (`{ trust: false, throwOnError: false, maxSize: 10, maxExpand: 1000 }`) -> centralized `sanitizeStudyHtml()` (`dompurify@^3.5.1`, `IN_PLACE: false`, forbidding `<script>`, `<style>`, `<iframe>`, `<svg>`, `<foreignObject>`, `<form>`, and `on*`).
3. **Hold-to-Snap Shapes (`380ms` Dwell) & Structured Muji Tables (`R-CANVAS-05`):**
   - **Hold-to-Snap:** Holding the stylus within `4.5 CSS px` for `380ms` at stroke end triggers our 64-point statistical-moment + RDP + Taubin algebraic fitter, snapping rough strokes into crisp geometric **Lines** (cardinal/45° soft-snap), **Single-Stroke Arrows**, **Polylines / L-Chart Axes**, **Quadratic Arcs**, **Circles**, **Ellipses**, **Triangles**, **Rectangles/Squares/Diamonds**, and **Pentagons/Hexagons** (chemistry rings), with live scale/rotate while the pen remains pressed.
   - **Structured Muji Tables:** First-class `TableElement` (`rowsPt[]`, `colsPt[]`, `cells`) rendered with `1px solid --cia-border-strong` rectilinear hairlines, Tab/Enter cell navigation, Markdown + KaTeX support, and optional `parentId: table.id` anchoring so handwritten annotations drawn inside table cells move together with the table.
4. **Collapsible Tactile Matte Sticky Notes — Hybrid Typing + Local Ink (`R-CANVAS-06`, `SEAM-07`):**
   - Modeled as a bounded sub-surface element:
     `{ id, type: 'sticky', pageId, xPt, yPt, widthPt: 180, heightPt: 150, collapsed: boolean, stock: 'kraft' | 'sage' | 'blush' | 'stone', title: string, markdown: string }`.
   - **Expanded State:** Matte paper rectangle (`border-radius: 2px`, `1px` border, `3px` top washi-tape strip, grounded `0 2px 6px rgba(35,33,30,0.08)` lift) hosting **both** an editable Markdown area **and** sticky-local handwritten ink strokes (`InkStrokeElement.parentId = sticky.id`, coordinates stored relative to `(sticky.xPt, sticky.yPt)` and clipped to `[0..widthPt, 0..heightPt]`).
   - **Collapsed State:** Clicking `[–]` folds the sticky cleanly in place into a **`26 × 26 pt` rectilinear corner/margin paper tab** (`border-radius: 2px`) displaying a crisp stationery fold icon + optional compact 1-word label, hiding both its Markdown and child `parentId` ink strokes so dense lecture slides stay 100% uncluttered without shifting page layout.
5. **Images, Animated GIFs with Focus Pause (`SEAM-08`) & Personal Sticker Drawer (`R-CANVAS-07`, `R-SEC-02`):**
   - **Animated GIFs:** Pre-flight validated (`GIF87a`/`GIF89a` magic bytes, `<= 15 MB`, `<= 2048×2048 px`, `<= 400` frames, `<= 64 MB` decoded frame buffer cap). Decoded via native **WebCodecs `ImageDecoder`** with **`gifuct-js@^2.1.2`** fallback and rendered onto lightweight viewport-culled `<canvas>` nodes in Layer 6 (so 24fps GIFs never trigger Layer 3 ink tile re-bakes!). Includes per-GIF rectilinear `[Pause]` / `[Play]` corner control AND a global top-bar **`Focus: Pause GIFs`** workspace toggle (`focusPauseGifs: boolean`) that freezes all animations during deep reading.
   - **Personal Sticker Drawer:** Dockable rectilinear drawer (`Diagrams | Stamps | Labels | GIFs`) synced across devices via `user_stickers` + OPFS/R2. Supports (a) uploaded magic-byte-verified `PNG / JPEG / WebP / GIF` stickers (**raw `image/svg+xml` uploads banned**), and (b) **Lasso -> Save Sticker** vector doodles stored as Zod-validated `StrokeGroupSticker` JSON (infinitely scalable & recolorable via `@cianotes/canvas-engine` with zero DOM `<svg>` XSS surface).

### 3.5 First-Class PDF Engine: Non-Destructive Interleaving, Two-Tier Tiling & Worker Export (`R-PDF-01..04`)

1. **Non-Destructive Multi-Page PDF Indirection (`R-PDF-01`):**
   - Source PDF binaries (`<= 150 MB`, `<= 1,000 pages`, `%PDF-` magic-byte verified) are content-addressed (`sha256`) and stored immutably once in OPFS (`/opfs/users/${userId}/blobs/${sha256}`) and private R2 (`tenants/${userId}/blobs/${sha256}`).
   - `NotebookMetaDoc` stores lightweight `PageDescriptor` records (`kind: 'pdf'`, `sourceAssetId`, `sourcePageIndex`, `pdfRotationDelta`, `index: FractionalIndex`), making slide interleaving with Blank/Ruled/Cornell sheets, reordering, duplication, and rotation instantaneous (`O(1)`) with zero PDF binary duplication.
2. **Hardened `pdfjs-dist@^6.5.438` Two-Tier `512×512` Viewport Tile Pyramid (`R-PDF-02`, `R-SEC-02`):**
   - Runs in local bundled `pdf.worker.min.mjs` with **mandatory CVE-2024-4367 & CVE-2026-16633 lockdown**: `isEvalSupported: false`, `enableXfa: false`, `annotationMode: AnnotationMode.DISABLE`, zero `PDFScriptingManager`/`XfaLayer`, local `/assets/pdfjs/cmaps/` & `standard_fonts/`, and custom `https:`/`mailto:` link allowlist validator.
   - **Tier 1 Base Preview:** `1.25x DPR` `ImageBitmap` (`[visiblePages ± 2]`) for `0ms` white-flash-free fast scrolling and live pinch-zoom.
   - **Tier 2 Crisp High-DPI Tiles:** `90ms` after zoom/pan settles (`zoom > 1.35`, quantized to `√2` buckets `1.5x, 2x, 3x, 4x, 6x`), renders only viewport-intersecting `512×512` physical-pixel tiles via `pdfPage.render({ canvas: pooledOffscreen, viewport, transform: [1, 0, 0, 1, -col * 512, -row * 512] })`.
   - **WebKit Jetsam Memory Cap:** Hard LRU cap of **`96 MB` on iPad/iOS/Android** and **`192 MB` on Desktop** (`zoom < 0.5` downscales DPR proportionally; evicted canvases explicitly execute `bitmap.close(); canvas.width = 1; canvas.height = 1;` to force immediate iPad WebKit GPU memory release).
3. **Isolated Client-Worker Flattened PDF Export (`@cantoo/pdf-lib@^2.11.0` + `fontkit@^2.0.4`) (`R-PDF-04`, `SEAM-03`, `R-SEC-02`):**
   - **CWE-409 Isolation:** Executed **100% inside client `pdf-export.worker.ts`** (never on the Node/Hono server) under a **`30,000 ms` main-thread watchdog timer** (`worker.terminate()` on stall/decompression bomb).
   - **Lossless Vector + 300-DPI Graphite Composition:**
     - `kind === 'pdf'` pages copy lossless vector source slides via `outDoc.copyPages()`; `kind === 'paper'` pages generate crisp `0.5pt` vector Ruled/Grid/Dot/Cornell/Planner lines + a single shared `18 KB` paper-grain PNG `XObject`.
     - Chisel Highlighters emit vector paths via `page.drawSvgPath(..., { x: 0, y: page.getHeight(), scale: 1, blendMode: BlendMode.Multiply, opacity: 0.42, fillRule: FillRule.NonZero })` using canonical daytime RGB tokens.
     - Muji Gel & Fountain Pen strokes emit crisp vector quadratic Bézier SVG paths (`~400 B/stroke`).
     - Graphite Pencil strokes batch-render per page through an offscreen `300-DPI` (`scale = 300/72`) WebGL2 FBO with world-UV paper-tooth alpha and embed as lossless transparent PNG overlays.
     - Markdown/KaTeX text subsets trusted bundled CiaNotes fonts (`Inter`, `Source Serif 4`, `JetBrains Mono`) via `fontkit`; Animated GIFs freeze to Frame `pausedFrame ?? 0`; Collapsible Sticky Notes export either **`inline-expanded`** (default, clipped to card bounds) or **`appendix`** (numbered `[1]` slide callout badge + appended full-card study sheet).

### 3.6 Cross-Device Input, Palm-Rejection State Machine & Layout Matrix (`R-PROD-03..05`, `SEAM-09`)

| Capability / Control | **Primary: HP Spectre Win11 2-in-1** *(Edge/Chrome PWA & Tauri v2 WebView2)* | **iPadOS & Android Tablets** *(Apple Pencil / S-Pen)* | **Phones (`< 640px` Responsive)** *(iOS & Android)* |
| :--- | :--- | :--- | :--- |
| **Digitizer Sampling & Latency** | `pointerrawupdate` (133–266Hz) + `getCoalescedEvents()` + **`navigator.ink` OS DirectComposition delegated trail** + 1-Euro filter (`1.4Hz`). | `pointermove` + `getCoalescedEvents()` (240Hz Apple Pencil) + 1-frame `getPredictedEvents()` wet tip + 1-Euro filter. | Touch/passive-stylus 60–120Hz with `simulatePressure: true` velocity taper when hardware pressure is absent. |
| **Pressure, Tilt & Hardware Buttons** | 4,096-level pressure + `tiltX`/`tiltY` (`_pressureSupportedPointerIds` fallback for generic USI pens); **MPP tail eraser** (`button === 5` / `buttons & 32`) -> `Eraser`; **barrel button** (`button === 2`) -> momentary `Lasso`; `contextmenu` suppressed on `380ms` Hold-to-Snap dwell. | Hardware pressure + `tiltX`/`tiltY` (`altitudeAngle`/`azimuthAngle`); Apple Pencil Pro/2 double-tap (`pointerenter`/tool switch) supported; `-webkit-touch-callout: none` & `{ passive: false }` prevent Scribble/loupe theft. | Explicit 1-tap `Finger Draw / Scroll` rectilinear toggle in bottom bar so 1-finger scrolling never drops accidental ink marks. |
| **Palm-Rejection State Machine (`SEAM-09`)** | `IDLE -> HOVERING (~10mm proximity) -> DOWN -> POST_LIFT_COOLDOWN (350ms)`. Enters `HOVERING`/`DOWN` immediately on `pen` proximity, **rolling back any 1-finger palm pan started `< 80ms` prior** and locking out 1-finger touch while `penState !== 'IDLE'`. | Identical `350ms` post-lift hysteresis + `< 80ms` palm-touch rollback; 1-finger touch pans, 2-finger touch pinch-zooms when `penState !== 'DOWN'`. | Standard 1-finger vertical scroll + 2-finger pinch-zoom in Read/Review mode. |
| **Multi-Touch Shortcuts** | `Ctrl+Z` / `Ctrl+Shift+Z` keyboard (laptop mode) **AND** 2-finger tap `Undo` / 3-finger tap `Redo` (`< 220ms`, `< 10px` travel) when folded! WebView2 `--overscroll-history-navigation=0` blocks edge-swipe back jumps. | **2-finger tap `Undo` / 3-finger tap `Redo`** (`90ms` centroid buffer before pan start prevents camera micro-jumps). | Dedicated rectilinear `Undo` / `Redo` buttons in compact bottom bar. |
| **Workspace Chrome & Ergonomics** | `40px` top notebook header + `44px` **left- or right-dockable tool rail** + Pinned Pen Tray + optional `340px` right `AI Study` / `Stickers` drawer; full keyboard Markdown + trackpad zoom. | **1-tap Left-Handed / Right-Handed tool rail dock switch** (prevents resting palm from brushing tool buttons); split-screen multitasking responsive down to `640px`. | Compact top breadcrumb + **one-handed thumb-friendly `Review Deck` flashcard view** (`Again | Hard | Good | Easy`), `<input type="file" accept="image/*" capture="environment">` whiteboard/page camera capture, quick collapsible sticky creation, and compact bottom ink bar. |


---

## 4. Full-Stack Multi-User Data Schema, Sharded Offline-First Sync, Google/Gemini Integrations, Security & Packaging

### 4.1 Multi-User PostgreSQL Schema & Defense-in-Depth `FORCE ROW LEVEL SECURITY` (`R-PROD-02`, `R-SEC-03`)

Every tenant-owned table enforces **dual isolation**: explicit application-layer `WHERE user_id = $1` predicates AND database-enforced PostgreSQL 16+ `FORCE ROW LEVEL SECURITY` scoped per transaction via `SELECT set_config('app.current_user_id', $1, true)` (`is_local = true`, guaranteeing pooled `pg` connections never leak tenant state across requests):

```sql
-- Core Identity & Hardened Better Auth (>= 1.7.30) Tables
CREATE TABLE users (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Encrypted Google Incremental OAuth Vault (AES-256-GCM + user_id AAD)
CREATE TABLE oauth_accounts (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('google')),
  provider_account_id TEXT NOT NULL,
  granted_scopes TEXT[] NOT NULL DEFAULT '{}',
  kek_version SMALLINT NOT NULL DEFAULT 1,
  refresh_token_iv BYTEA,             -- 12-byte random GCM IV
  refresh_token_ct BYTEA,             -- AES-256-GCM ciphertext (AAD = user_id UTF-8 bytes)
  refresh_token_tag BYTEA,            -- 16-byte GCM auth tag
  access_token_iv BYTEA,
  access_token_ct BYTEA,
  access_token_tag BYTEA,
  access_token_expires_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider, provider_account_id)
);

CREATE TABLE folders (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id UUID REFERENCES folders(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color_token TEXT NOT NULL DEFAULT 'stone',
  sort_index TEXT NOT NULL,           -- fractional-indexing key
  deleted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_folders_user ON folders (user_id, sort_index);

CREATE TABLE notebooks (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  folder_id UUID REFERENCES folders(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  cover_spec JSONB NOT NULL,          -- { sizePreset, binding, stock, colorToken, label, customArtAssetSha256, renderedCoverSha256 }
  default_page_spec JSONB NOT NULL,   -- { sizePreset, widthPt, heightPt, templateId, paperStock, grainIntensity }
  last_opened_page_id UUID,
  page_count INT NOT NULL DEFAULT 1,
  drive_backup_file_id TEXT,
  is_bookmarked BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,             -- 30-day Trash soft-delete
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_notebooks_user_recent ON notebooks (user_id, updated_at DESC);

-- Sharded Yjs Documents: 1 meta doc + N lazy per-page docs per notebook
CREATE TABLE yjs_documents (
  doc_key TEXT PRIMARY KEY,           -- Canonical: "u:{userId}:nb:{notebookId}:meta" or "...:p:{pageId}"
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notebook_id UUID NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  page_id UUID,                       -- NULL for meta doc
  state_vector BYTEA NOT NULL,
  snapshot_blob BYTEA NOT NULL CHECK (octet_length(snapshot_blob) <= 16777216), -- <= 16 MB cap
  extracted_search_text TEXT,         -- PDF slide text + Markdown +Sticky text + cached Gemini transcripts
  search_tsv TSVECTOR GENERATED ALWAYS AS (to_tsvector('simple', coalesce(extracted_search_text, ''))) STORED,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_yjs_docs_user_nb ON yjs_documents (user_id, notebook_id);
CREATE INDEX idx_yjs_docs_fts ON yjs_documents USING GIN (search_tsv);

-- Content-Addressed Tenant Binary Assets (Private R2/S3)
CREATE TABLE assets (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sha256 CHAR(64) NOT NULL,
  object_key TEXT NOT NULL,           -- Strictly "tenants/{userId}/blobs/{sha256}"
  mime_type TEXT NOT NULL CHECK (mime_type IN ('application/pdf','image/png','image/jpeg','image/webp','image/gif')),
  byte_size BIGINT NOT NULL,
  width_px INT,
  height_px INT,
  page_count INT,
  frame_count INT,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, sha256)
);

-- Personal Sticker Drawer (Uploaded PNG/WebP/GIF + Zod-Validated Vector StrokeGroupSticker JSON)
CREATE TABLE user_stickers (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('diagrams','stamps','labels','gifs')),
  title TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('raster','gif','stroke_group')),
  asset_sha256 CHAR(64),              -- Populated for raster/gif
  stroke_group_json JSONB,            -- Populated for Lasso vector doodle stickers (never raw SVG)
  width_pt REAL NOT NULL,
  height_pt REAL NOT NULL,
  deleted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_stickers_user ON user_stickers (user_id, updated_at DESC);

-- In-Notebook Saved Review Deck (Offline-Synced Active-Recall Flashcards)
CREATE TABLE review_cards (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notebook_id UUID NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  source_page_id UUID,
  source_rect_pt JSONB,               -- { x, y, w, h } in SurfaceLocal pt
  snippet_asset_sha256 CHAR(64),      -- Cropped formula/diagram snapshot
  card_type TEXT NOT NULL CHECK (card_type IN ('qa','cloze','formula','diagram')),
  front_markdown TEXT NOT NULL,
  back_markdown TEXT NOT NULL,
  tags TEXT[] NOT NULL DEFAULT '{}',
  origin TEXT NOT NULL CHECK (origin IN ('manual','gemini_lasso','gemini_study_prep')),
  srs_state TEXT NOT NULL DEFAULT 'new' CHECK (srs_state IN ('new','learning','review','relearning')),
  ease_factor REAL NOT NULL DEFAULT 2.5,
  interval_days REAL NOT NULL DEFAULT 0,
  repetitions INT NOT NULL DEFAULT 0,
  lapses INT NOT NULL DEFAULT 0,
  last_rating TEXT CHECK (last_rating IN ('again','hard','good','easy')),
  last_reviewed_at TIMESTAMPTZ,
  next_review_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_review_cards_due ON review_cards (user_id, notebook_id, next_review_at);

-- Per-User Gemini Quota & Rate-Limit Ledger
CREATE TABLE ai_usage_ledger (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INT NOT NULL,
  output_tokens INT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_ai_ledger_user_time ON ai_usage_ledger (user_id, created_at DESC);
```

```typescript
// apps/api/src/db/rls.ts — Mandatory Drizzle (>= 0.45.4) Tenant Transaction Wrapper
import { sql } from 'drizzle-orm';
import { z } from 'zod';

const UuidSchema = z.string().uuid();

export async function withTenantContext<T>(
  db: DrizzlePool,
  rawUserId: string,
  fn: (tx: DrizzleTx) => Promise<T>,
): Promise<T> {
  const userId = UuidSchema.parse(rawUserId);
  return db.transaction(async (tx) => {
    // third arg `true` => transaction-local (SET LOCAL), auto-cleared on COMMIT/ROLLBACK
    await tx.execute(sql`SELECT set_config('app.current_user_id', ${userId}, true)`);
    return fn(tx);
  });
}
```
*(Every table above — `oauth_accounts`, `folders`, `notebooks`, `yjs_documents`, `assets`, `user_stickers`, `review_cards`, `ai_usage_ledger` — executes `ALTER TABLE <tbl> ENABLE ROW LEVEL SECURITY; ALTER TABLE <tbl> FORCE ROW LEVEL SECURITY;` with policy `USING (user_id = current_setting('app.current_user_id', true)::uuid) WITH CHECK (user_id = current_setting('app.current_user_id', true)::uuid)`.)*

### 4.2 Hardened Auth & Sharded 3-Tier Offline-First Sync Protocol (`R-SYNC-01..02`, `SEAM-05`)

1. **Authentication (`better-auth@^1.7.30`):**
   - Enables **ONLY** `emailAndPassword` (Argon2id password hashing) and `socialProviders.google` (OIDC with PKCE `S256` and strict `email_verified === true` check prior to email-based account linking).
   - Per `CVE-2026-114607` & `GHSA-fvxx-76fc-893x`, **`magicLink`, `emailOTP`, `oauthProxy`, `@better-auth/electron`, and `@better-auth/sso` are never installed**, stateless `cookieCache` is disabled, and sessions use `HttpOnly; Secure; SameSite=Lax` cookies with strict `trustedOrigins` + Origin/CSRF verification.
2. **Sharded Per-Page CRDT + Single-DB `Dexie.js` + OPFS Local Persistence (`SEAM-05`):**
   - **Per-User Local Partitioning:** Local data lives inside `Dexie.js` database `cianotes_${userId}` and OPFS directory `/opfs/users/${userId}/blobs/${sha256}` (with IndexedDB Blob fallback). Signing out offers a clear *"Sign out & remove local offline notes from this device"* toggle that drops `cianotes_${userId}` and purges `/opfs/users/${userId}/`.
   - **Custom `DexieYjsStore` (Replacing `y-indexeddb`):** Stores `yjs_snapshots` and incremental `yjs_updates` for all notebook and page docs inside **one** IndexedDB connection, auto-compacting via `Y.mergeUpdates()` every 50 stroke commits (`< 3ms`).
   - **`lib0` Quantized Binary Stroke Packing (`7 bytes/sample`):** Inside `PageCanvasDoc` (`u:{userId}:nb:{nbId}:p:{pageId}`), finalized stroke trajectories pack into an immutable `Uint8Array` (`originX_f32, originY_f32, sampleCount_varuint` + `[dx_i16_centipt, dy_i16_centipt, pressure_u8, tiltX_i8, tiltY_i8, dt_u8]`). A 300-page textbook notebook with 20,000 handwritten strokes uses only `~2.4 MB` total on disk, while opening the notebook loads ONLY `NotebookMetaDoc` (`~28 KB`) + `[visiblePages ± 2]` (`~24 KB`), hydrating to interactive 120Hz ink in **`< 60ms`**.
   - **Hocuspocus Multiplexed Sync & Quiet Status:** Single authenticated WebSocket multiplexes `NotebookMetaDoc` and currently active `PageCanvasDoc` rooms; `asset_outbox` uploads/downloads immutable content-addressed blobs via presigned R2 URLs. Top rail displays only a calm `6×6px` rectilinear square + 1 status word (`Saved`, `Offline · Saved locally`, or `Syncing`).

### 4.3 Google Drive & Google Docs Incremental OAuth & Study Workflows (`R-INT-01..02`)

1. **Incremental Non-Restricted OAuth & AES-256-GCM (+ `user_id` AAD) Token Vault:**
   - **Sign-In:** Requests only `openid email profile`.
   - **First Drive/Docs Action:** Incrementally requests **`https://www.googleapis.com/auth/drive.file`** (`include_granted_scopes=true`, `access_type=offline`, PKCE `S256`, single-use cryptographic `state` nonce) paired with **Google Picker** (plus optional incremental `https://www.googleapis.com/auth/documents` only if importing unlisted Doc URLs outside Picker). **Restricted `drive` and `drive.readonly` scopes are strictly prohibited.**
   - **Server Token Vault:** Hono exchanges the authorization `code` server-side and encrypts `refresh_token` & `access_token` with Node `node:crypto` **`aes-256-gcm`** (`GOOGLE_OAUTH_KEK_V1`, random 96-bit IV, 128-bit auth tag, **`user_id` bound as GCM `AAD`**). Refresh tokens never leave the server; Settings includes a 1-click *"Disconnect Google Drive & Revoke Token"* action calling Google's `/o/oauth2/revoke` endpoint and wiping `oauth_accounts`.
2. **Four Direct Typed REST Workflows (Zero 180 MB `googleapis` Monolith):**
   - **Drive Import:** Google Picker (`application/pdf,image/png,image/jpeg,image/webp`) -> `POST /api/integrations/google/drive/import` streams Drive `alt=media`, validates magic bytes/limits, stores in R2 `tenants/${userId}/blobs/${sha256}`, caches in client OPFS, and appends `PageDescriptor` entries.
   - **Drive Flattened PDF Backup:** Client `pdf-export.worker.ts` builds flattened PDF -> server writes/updates `/CiaNotes/{Subject}/{Title}.pdf` via Drive v3 (`POST` initial, `PATCH ?uploadType=media` on `notebooks.drive_backup_file_id` for clean Drive revision history without duplicate clutter).
   - **Google Docs Export (*Notes -> Clean Study Doc*):** Aggregates selected pages' Markdown boxes, Sticky Note text, and Gemini-transcribed handwriting + optional `60s`-TTL signed diagram crops -> `POST https://docs.googleapis.com/v1/documents` + `:batchUpdate` (`HEADING_1..3`, lists, code/math spans, `insertInlineImage`).
   - **Google Docs Import (*Google Doc -> Editable Study Pages*):** Picker-selected Doc -> `GET /v1/documents/${docId}` -> paginates headings, paragraphs, tables, and inline images onto Ruled/Cornell CiaNotes pages ready for stylus markup.

### 4.4 Quiet Gemini Side Drawer (`@google/genai@^3.9.0`) & In-Notebook Saved Review Deck (`R-INT-03..04`)

#### Quiet Gemini Side Drawer (`apps/api/src/routes/ai.ts` + `apps/web/src/features/gemini-drawer/`)
- **Calm Stationery UX:** Tucked behind one plain typographic `AI Study` button in the top bar (plus `Transcribe` and `Explain` on the Lasso selection bar), opening a docked `340px` right-hand rectilinear drawer (`1px solid --cia-border-hairline`, zero sparkles).
- **Server-Side `@google/genai@^3.9.0` Hardening (`Control Domain 6`):**
  - `GEMINI_API_KEY` lives exclusively in `apps/api`. Enforces `requireAuth`, per-user sliding-window limits (`30 req / 15 min` on `gemini-3-flash-preview`; `10 req / 15 min` on `gemini-3-pro-preview`), daily token caps in `ai_usage_ledger`, payload bounds (`lassoPngBase64 <= 4 MB`, `pagesContext <= 120 KB`), **zero server tool/function-calling side effects**, XML-delimited untrusted PDF slide context (`<untrusted_slide_text>...</untrusted_slide_text>`), `responseJsonSchema` + `zod` validation, and `sanitizeStudyHtml()` before DOM render.
- **Four Grounded Academic Actions:**
  1. **Lasso -> Transcribe (`gemini-3-flash-preview`):** Converts `2x` high-contrast lasso ink crop + underlying slide vocabulary terms into clean Markdown + `$...$` / `$$...$$` KaTeX, with 1-click *Insert as Text Box*, *Copy*, or *Include in Google Docs Export*.
  2. **Lasso -> Explain (`gemini-3-flash-preview` default / `gemini-3-pro-preview` *"Deep Derivation"* toggle):** Streams concise step-by-step derivation or diagram breakdown via SSE (`generateContentStream`), with 1-click *Save as Collapsible Sticky Note* or *Create Review Card*.
  3. **Study Prep (`gemini-3-flash-preview`):** Generates structured chapter summaries and active-recall candidate flashcards (`qa`, `cloze`, `formula`) across selected pages, previewed with checkboxes for 1-click *Save Selected to Review Deck*.
  4. **Ask Notebook (`gemini-3-flash-preview`):** Queries tenant-scoped Postgres FTS (`WHERE user_id = $1 AND notebook_id = $2` inside `withTenantContext`) + active page visual snapshot, returning answers with clickable rectilinear **`[p. 14]`** citations that scroll the canvas directly to Page 14.

#### In-Notebook Saved Review Deck (`Overview | Study Canvas | Review Deck [N Due]`)
- Stored in `review_cards` (PostgreSQL + local `Dexie.js` index `[notebookId+nextReviewAt]`) so flashcards work **100% offline** on HP Spectre, iPad, and Phone.
- Each card links back to `sourcePageId` + `sourceRectPt` + optional OPFS/R2 cropped formula/diagram `snippetAssetSha256`.
- **Active-Recall Study Loop:** Displays `frontMarkdown` (+ KaTeX & diagram snippet) -> `Space` or thumb tap `Reveal Answer` -> `backMarkdown` -> FSRS-lite / SM-2 confidence rating (`Again [1] | Hard [2] | Good [3] | Easy [4]`) computing `nextReviewAt` locally and delta-syncing via `/api/sync/review-cards`.
- **1-Click *"Jump to Source Page X"*:** Switches tab to `Study Canvas`, centers `sourcePageId`, and highlights `sourceRectPt` with a calm `1.5px` `--cia-accent-crimson` rectilinear frame for `1.8s`.

### 4.5 Consolidated 7-Domain Security Controls & PWA + Tauri v2 Packaging (`R-SEC-01..03`, `R-PROD-06`)

#### Mandatory HTTP & Tauri Content Security Policy (Zero `'unsafe-eval'`)
```http
Content-Security-Policy:
  default-src 'self';
  script-src 'self' 'wasm-unsafe-eval' https://apis.google.com;
  worker-src 'self' blob:;
  style-src 'self' 'unsafe-inline';
  font-src 'self' data:;
  img-src 'self' blob: data: https://*.r2.cloudflarestorage.com https://*.googleusercontent.com;
  connect-src 'self' https://api.cianotes.app wss://api.cianotes.app https://*.r2.cloudflarestorage.com https://www.googleapis.com;
  frame-src https://docs.google.com https://accounts.google.com;
  object-src 'none';
  base-uri 'self';
  form-action 'self';
  frame-ancestors 'none';
```
- **Transport & Upload Controls:** `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(self), microphone=(), geolocation=(), payment=()`. All binary uploads enforce server + client magic-byte checks, raw SVG/HTML upload ban, private R2 `tenants/{userId}/blobs/{sha256}` keys, `<= 300s` presigned TTLs, and `Content-Disposition: attachment`.
- **Offline-First Web PWA (`vite@^8.4.2` + `vite-plugin-pwa@^1.1.x`):**
  - Dev server bound strictly to `host: '127.0.0.1', strictPort: true` (`CVE-2026-140097` mitigation).
  - Workbox precaches app shell, WOFF2 fonts, KaTeX, `pdf.worker.min.mjs`, `/assets/pdfjs/cmaps/`, `standard_fonts/`, and cover/paper grain heightmaps; sets `navigateFallbackDenylist: [/^\/api\//]` and **never caches `/api/*` responses** in `CacheStorage`; calls `navigator.storage?.persist()` after first notebook creation.
- **Downloadable Desktop App (`tauri >= 2.11.6`, `@tauri-apps/cli >= 2.13.0`):**
  - `~8 MB` Windows 11 `.msi`/NSIS & macOS `.dmg` wrapping the identical Vite `dist` bundle over Evergreen Edge WebView2 (`--overscroll-history-navigation=0 --disable-features=msEdgeSidebarV2`) and WKWebView.
  - **Strict `src-tauri/capabilities/default.json` (`GHSA-w28w-mhc8-qvjv` & `CVE-2026-42184` hardened):** Grants **only** `core:default`, `opener:allow-open-url` (`https://*`, `mailto:*`), `deep-link:default` (`cianotes://auth/callback`), `dialog:allow-open` / `dialog:allow-save` (`.pdf`, `.png`, `.jpg`, `.webp`, `.gif`), and Ed25519-signed `updater:default`. **`tauri-plugin-shell` and wildcard `fs` scopes are prohibited**, and Google OAuth launches in the OS browser via `plugin-opener`, returning via loopback/deep-link without navigating the main WebView away from the local app origin.

---

## 5. Monorepo Structure & Phased Build-Swarm Implementation Plan (`SEAM-10`)

### 5.1 Complete `pnpm` + Turborepo Monorepo Layout

```text
cianotes/
├── package.json                       # Pinned engines, pnpm overrides, security/anti-slop scripts
├── pnpm-workspace.yaml
├── turbo.json
├── THIRD_PARTY_NOTICES.md             # MIT/Apache-2.0/CC0 attributions (incl. Excalidraw & brainotes math notices)
├── scripts/
│   └── ci-security-gates.ts           # Fails CI on rejected deps, secret VITE_* vars, rounded-full, backdrop-blur, sparkles
├── packages/
│   ├── shared-types/                  # Frozen Zod + TS schemas: PageDescriptor, CanvasElements, ReviewCard, API RPC types
│   ├── design-system/                 # tokens.css (Muji Light + Night Desk), rectilinear primitives, sanitizeStudyHtml()
│   ├── canvas-engine/                 # Camera/SurfaceAdapter, twgl.js shaders, perfect-freehand, rbush, cutStroke,
│   │                                  #   6-Gate Scribble-to-Erase, Hold-to-Snap, Tables, Stickies, GIF scheduler, Palm FSM
│   ├── pdf-engine/                    # Hardened pdfjs-dist >=6.5.438 2-tier 512x512 tiler, TextLayer, isolated pdf-export.worker.ts
│   └── sync-client/                   # Per-user DexieYjsStore, OPFS blob vault, lib0 7B/sample codec, Hocuspocus client, outbox
└── apps/
    ├── api/                           # Hono >=5.0.1, Better Auth >=1.7.30, Drizzle >=0.45.4 + Postgres FORCE RLS,
    │                                  #   Hocuspocus server, R2 presigner + magic-byte guard, AES-256-GCM Google vault, @google/genai
    ├── web/                           # Vite >=8.4.2 React + PWA app (Dashboard, Cover Studio, Page Grid, 7-Layer Stage,
    │                                  #   Quiet Gemini Side Drawer, In-Notebook Review Deck, Responsive Phone UI)
    └── desktop/
        └── src-tauri/                 # Tauri >=2.11.6 Rust shell, WebView2 stylus flags, locked capabilities/default.json
```

### 5.2 Phased Milestones & Non-Overlapping Build-Swarm File Ownership Matrix

By freezing `packages/shared-types` and `scripts/ci-security-gates.ts` in **Phase 0**, a 4-to-6-worker build swarm can execute Phases 1–3 in parallel with **zero overlapping file edits**:

| Phase & Wave | Swarm Worker Role | Exclusive Directory / File Ownership (Zero Overlap) | Concrete Deliverables & Exit Verification Gate |
| :--- | :--- | :--- | :--- |
| **Phase 0: Foundation & Contract Freeze** | `foundation-lead` | `/package.json`, `/pnpm-workspace.yaml`, `/turbo.json`, `/scripts/*`, `/packages/shared-types/**`, `/THIRD_PARTY_NOTICES.md` | Pinned lockfile verified (`0` rejected deps, exact CVE pins from §2.1); frozen Zod/TS schemas for `NotebookMetaDoc`, `PageCanvasDoc`, `ReviewCard`, `CoverSpec`, and REST/SSE contracts; `pnpm check:gates` passing. |
| **Phase 1 (Parallel Wave A — Lane 1)** | `ui-stationery` | `/packages/design-system/**`, `/apps/web/src/features/dashboard/**`, `/apps/web/src/features/cover-studio/**`, `/apps/web/src/features/page-overview/**` | Muji Light + Comfy Night Desk CSS tokens, rectilinear button/rail/drawer primitives, `sanitizeStudyHtml()` (`marked` + `KaTeX {trust:false}` + `DOMPurify`), Orthographic Shelf (Subjects, Recent, Bookmarks, Trash), 4-binding Cover Studio 6-pass `<canvas>` art-under-grain compositor, and Page Overview Grid (`Resume Page X`, reorder, interleave, filter). |
| **Phase 1 (Parallel Wave A — Lane 2)** | `canvas-ink` | `/packages/canvas-engine/**` | Unified `72-DPI pt` `SurfaceAdapter` (`ContinuousVertical`, `SinglePage`, `TwoPageSpread`, + `InfinitePage` `bounds: null` unit tests), single-context `twgl.js` world-UV Graphite Pencil & Fountain shaders, Gel & $30^\circ$ Chisel Highlighter, `RBush`, `cutStroke()` split eraser, 6-Gate Magic Scribble-to-Erase, `380ms` Hold-to-Snap + Muji Tables, hybrid Collapsible Sticky Notes, pauseable GIF scheduler, `StrokeGroupSticker` codec, and HP Spectre (`navigator.ink` + MPP buttons) / iPad (`350ms` palm hysteresis + 2-finger Undo) input FSM. |
| **Phase 1 (Parallel Wave A — Lane 3)** | `pdf-worker` | `/packages/pdf-engine/**`, `/apps/web/public/assets/pdfjs/**` | Hardened local `pdfjs-dist@^6.5.438` loader (`isEvalSupported: false`, `enableXfa: false`, `AnnotationMode.DISABLE`), 2-tier `512×512` tile pyramid (`96 MB` iPad / `192 MB` Desktop LRU + `1×1` WebKit release), selectable `TextLayer`, and isolated `pdf-export.worker.ts` (`@cantoo/pdf-lib@^2.11.0` + trusted `fontkit` + `30s` watchdog + `/BM /Multiply` highlighters + `300-DPI` graphite FBO stamps). |
| **Phase 1 (Parallel Wave A — Lane 4)** | `backend-sync` | `/apps/api/src/{index.ts,db,auth,sync,assets}/**`, `/packages/sync-client/**` | Postgres 16 migrations + `FORCE ROW LEVEL SECURITY` + `withTenantContext`, `better-auth@^1.7.30` (Argon2id + Google OIDC PKCE), Hocuspocus `u:{userId}:*` room guard + 5-min recheck, private R2 presigner + magic-byte/SVG-ban validator, single-DB `DexieYjsStore`, OPFS vault, `lib0` 7B/sample stroke packer, and shared-device sign-out wipe. |
| **Phase 2 (Parallel Wave B — Lane 1)** | `study-workspace` | `/apps/web/src/{app,features/workspace,features/stickers,features/review-deck}/**` | 7-layer isolated page stage integrating `canvas-engine` + `pdf-engine` + `sync-client`; Night Desk 3-mode slide toggle & ink LUT; left/right dockable rail + Pinned Pen Tray; Personal Sticker Drawer; In-Notebook **Review Deck** tab (offline FSRS-lite + `Jump to Source Page X` crimson frame); Phone (`< 640px`) thumb review, camera capture, and compact bottom ink bar. |
| **Phase 2 (Parallel Wave B — Lane 2)** | `integrations-ai` | `/apps/api/src/{routes/google,routes/ai,services}/**`, `/apps/web/src/features/{integrations,gemini-drawer}/**` | AES-256-GCM (+ `user_id` AAD) Google OAuth vault + 1-click revoke, incremental `drive.file` + Google Picker PDF/image import & `/CiaNotes/` PDF revision backup, Google Docs `:batchUpdate` export & paginated study-page import, rate-limited `@google/genai@^3.9.0` server proxy, and docked `340px` Quiet Gemini Side Drawer (*Transcribe*, *Explain*, *Study Prep*, *Ask Notebook* `[p. N]` citations). |
| **Phase 3 (Wave C — Packaging & Security QA)** | `packaging-qa` | `/apps/desktop/src-tauri/**`, `/apps/web/vite.config.ts`, `/e2e/**` | `vite-plugin-pwa` offline cold-boot precache (`0` `/api/*` SW cache), Tauri `>= 2.11.6` Windows 11 & macOS installers + locked `capabilities/default.json` + loopback/deep-link OAuth, multi-user RLS cross-tenant penetration tests, PDF/GIF/SVG bomb & XSS regression suite, `'unsafe-eval'`-free CSP audit, and 120Hz HP Spectre / iPad / Phone viewport E2E verification. |
