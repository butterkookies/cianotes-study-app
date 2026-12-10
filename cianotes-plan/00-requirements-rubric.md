# CiaNotes — Complete Requirements Verification Rubric & Architectural Integration Contract

**Document ID:** `00-requirements-rubric.md`  
**Owner:** `planner` (Lead Architecture & Coordination Planner)  
**Consumers:** `planner` (for `04-cianotes-master-plan.md` synthesis) & `sec-auditor` (for Stage 2 100%-compliance verification)  
**Status:** Locked Baseline v1.0

---

## 1. Purpose & Governance Rules

This document establishes the **complete verification rubric** and **cross-subsystem integration contract** for **CiaNotes** — an offline-first, multi-user, GoodNotes-class hybrid handwriting, typing, and PDF academic study application designed with a **Muji Stationery Desk** aesthetic and a **Comfy Night Desk** dark mode.

Every requirement below (`R-*`) and every architectural seam (`SEAM-*`) **must** be explicitly answered with concrete schemas, algorithms, CSS tokens, security controls, and module boundaries in `/home/antigravity/cianotes-plan/04-cianotes-master-plan.md`.

### Mandatory OSS & Security Gate
1. **Zero Rejected Dependencies:** `04-cianotes-master-plan.md` may ONLY include repositories and npm/Cargo packages marked `APPROVED` or `APPROVED WITH MITIGATIONS` in `03-security-and-license-audit.md`. Any dependency marked `REJECTED` (e.g., commercial-watermarked licenses such as `tldraw` v2+, viral AGPL/GPL copyleft packages, or abandoned/unpatched libraries) is strictly prohibited.
2. **100% Mitigation Incorporation:** Every mandatory condition attached to an `APPROVED WITH MITIGATIONS` dependency in `03-security-and-license-audit.md` must appear verbatim as an enforceable engineering control and milestone deliverable in `04-cianotes-master-plan.md`.

---

## 2. Master Verification Rubric

### A. Product Vision, Multi-User Isolation & Cross-Device Delivery (`R-PROD`)

| ID | Requirement | Mandatory Acceptance Criteria in `04-cianotes-master-plan.md` |
| :--- | :--- | :--- |
| `R-PROD-01` | **CiaNotes Identity & Study Focus** | Branded consistently as **CiaNotes**; focused on friction-free daily academic lecture annotation, problem solving, note organization, and active-recall exam study without bloat or gimmicks. |
| `R-PROD-02` | **Day-One Multi-User Tenant Isolation** | Architected for multiple concurrent users from day one (so the primary user can study reliably while testers use isolated accounts). Every DB table, sync document/channel, object-storage key, search index, and AI prompt context enforces strict `user_id` ownership and row/tenant isolation. |
| `R-PROD-03` | **Primary Device: HP Spectre (Windows 11 2-in-1 + Active Stylus)** | Full specification for laptop mode (keyboard shortcuts, trackpad pan/zoom, rapid Markdown typing) and folded tablet mode (`PointerEvent` `pointerType === "pen"` vs `"touch"` palm rejection, Windows Ink / MPP pressure & tilt X/Y curves, barrel-button/tail-eraser `buttons === 32` / `button === 5` mapping, `getCoalescedEvents()` high-frequency sampling). |
| `R-PROD-04` | **Tablet Support (iPadOS & Android Tablets)** | Apple Pencil & S-Pen pressure/tilt support, two-finger tap Undo / three-finger tap Redo, seamless two-finger pan/pinch-zoom while pen writes, left-handed vs right-handed dockable tool rail toggle, iOS Safari/PWA gesture/callout suppression (`touch-action: none`, `-webkit-touch-callout: none`). |
| `R-PROD-05` | **Phone Support (iOS & Android Responsive)** | Dedicated narrow-viewport layout (`< 640px`): smooth notebook reading/search, one-handed **Review Deck** flashcard study, camera photo/document capture directly into pages/stickers, quick collapsible sticky notes, and a compact rectilinear bottom ink/annotation bar. |
| `R-PROD-06` | **Web PWA + Downloadable Desktop App** | Offline-first installable PWA (Service Worker precache + runtime asset cache + IndexedDB/OPFS local persistence) AND downloadable desktop wrapper (e.g., **Tauri v2** for Windows 11 WebView2 & macOS) sharing >95% of frontend code with verified Windows 11 stylus `PointerEvent` fidelity. |

---

### B. Muji Stationery Design System, Comfy Night Desk & Anti-Slop Rules (`R-UI`)

| ID | Requirement | Mandatory Acceptance Criteria in `04-cianotes-master-plan.md` |
| :--- | :--- | :--- |
| `R-UI-01` | **Light Mode ("Muji Stationery Desk") Tokens** | Exact CSS custom properties using locked palette: Desk `#F4F1EA` (warm unbleached paper stone), Surface/Paper `#FAF9F6` (clean ivory), `1px` crisp warm hairline borders `#DFDBD2`, primary charcoal ink `#23211E`, muted stone metadata `#767168`, sparing Muji crimson accent `#9E3B33`, plus a curated muted natural ink palette (charcoal, blue-black, forest pine, raw ochre, terracotta, muted plum, sage). |
| `R-UI-02` | **Comfy Dark Mode ("Night Desk") Tokens** | Eye-friendly low-contrast warm charcoal workspace tokens (no harsh `#000000` pure black + `#FFFFFF` glare) paired with Night Paper presets (*Dark Slate* and *Warm Espresso*) + non-destructive display-time ink legibility mapping (so dark charcoal ink stays readable at night while preserving canonical ink colors for daytime & PDF export) + quick per-notebook *"Daylight Paper Preview"* toggle for color-critical slides. |
| `R-UI-03` | **Strict Anti-Slop Geometry & Chrome Rules** | Enforced CSS/lint constraints: rectilinear `2px–4px` radii ONLY (`0px` on docked bars, `2px–4px` on buttons/cards/inputs); **ZERO pill buttons (`rounded-full` / `9999px` banned)**; **ZERO glassmorphism (`backdrop-filter: blur` banned)**; **ZERO neon/saturated gradients or glow shadows**; **ZERO floating pill toolbars or AI sparkle spam**. Flat `1px`-bordered docked bars so physical covers, paper grain, and ink provide all visual warmth. |
| `R-UI-04` | **Stationery Typography Hierarchy** | Concrete self-hosted/local-cached font stack: crisp humanist UI sans, tabular numerals (`font-variant-numeric: tabular-nums`) for page counters/dates/rulers, editorial serif/sans options for Markdown notes, and clean monospace + KaTeX math rendering. |
| `R-UI-05` | **Zero Surviving OSS Default UI Chrome** | Explicit guarantee and module-boundary proof that if any OSS canvas code (e.g., Excalidraw math/element packages) is reused or replicated, **none** of its default floating pill islands, comic/hand-drawn UI icons, or Rough.js sketchy chrome are shipped. |

---

### C. Dashboard, Static Front-View Physical Covers, Cover Studio & Page Overview (`R-DASH`)

| ID | Requirement | Mandatory Acceptance Criteria in `04-cianotes-master-plan.md` |
| :--- | :--- | :--- |
| `R-DASH-01` | **Orthographic Front-View Notebook Shelf** | Straight-on static 2D front-view notebook covers (strictly NO tilted 3D perspective models) organized by **Subject / Folder**, **Recent**, **Bookmarks**, and **Trash** (soft-delete + restore + permanent purge). |
| `R-DASH-02` | **True Paper Proportions & Left-Edge Bindings** | True aspect-ratio cover geometry (`A4`, `B5`, `A5`, `Slide Landscape 16:9 / 4:3`); 4 procedural SVG/Canvas left-edge bindings (*Muji cloth tape spine*, *double-ring wire spiral*, *hardcover woven linen*, *translucent frosted PP* gently revealing page 1 underneath); subtle right/bottom stacked paper-edge lines and soft contact desk shadow. |
| `R-DASH-03` | **Cover Studio & Custom Cover Art Compositing** | Interactive Cover Studio specifying binding type, cover stock texture, muted stationery color swatches, Muji paper/printed label placement & typography, AND **custom uploaded cover art** composited *beneath* procedural/tileable material grain, spine crease groove shading, and binding hardware so uploaded art looks physically printed on real stationery. |
| `R-DASH-04` | **Page Overview Grid** | Clicking a notebook opens the **Page Overview Grid** with sharp lazy-cached thumbnails, prominent 1-click **"Resume Page X"** button, drag-and-drop reorder, **insert blank/lined/Cornell/grid page right between PDF slides**, duplicate, 90° rotate, per-page bookmark toggle, multi-select delete/export, and filter bar (`All`, `Bookmarked`, `Annotated`, `PDF Slides`, `Added Notes`). |

---

### D. Dual-Horizon Page Model: Fixed Pages v1 + Infinite Page Ready (`R-PAGE`)

| ID | Requirement | Mandatory Acceptance Criteria in `04-cianotes-master-plan.md` |
| :--- | :--- | :--- |
| `R-PAGE-01` | **Fixed Physical Paper Pages (v1)** | GoodNotes-style bounded physical pages supporting Continuous Vertical Scroll, Single-Page view, and Two-Page Spread view; heterogeneous per-page sizes within one notebook (e.g., landscape lecture slide followed by portrait A4 Cornell page); per-page templates (`Blank`, `Dot Grid`, `Square Grid`, `Ruled`, `Cornell Notes`, `Study Planner`) and subtle procedural/tileable paper grain presets. |
| `R-PAGE-02` | **Zero-Rewrite Infinite Page Seam** | Scene graph, coordinate system (`PageSurface` with `bounds: Rect \| null`), spatial index (R-tree / unbounded chunked hash grid), tile cache, and camera transform (`Screen <-> World <-> SurfaceLocal`) designed upfront so adding `surfaceMode: "infinite"` as a page/board option inside any notebook requires **zero canvas, tool, hit-test, or sync-schema rewrite**. |

---

### E. Study Canvas, Textured Ink, Gestures, Hybrid Elements & Rich Media (`R-CANVAS`)

| ID | Requirement | Mandatory Acceptance Criteria in `04-cianotes-master-plan.md` |
| :--- | :--- | :--- |
| `R-CANVAS-01` | **Textured Pen Set & Pinned Pen Tray** | Concrete stroke math & rendering pipeline (Canvas2D / WebGL2 stamp or shader) for: (1) **Muji Gel Pen** (`0.38 / 0.5 / 0.7mm`), (2) **Fountain Pen** (pressure + velocity taper), (3) **Graphite Pencil** (paper-tooth grain modulation + pressure + tilt shading), (4) **Chisel Highlighter** (angled nib, `multiply` blend under ink/text), plus a **Pinned Pen Tray** of 1-tap favorite pen presets. |
| `R-CANVAS-02` | **Erasers & Magic Scribble-to-Erase** | Whole-stroke vector eraser + precision partial-stroke splitting eraser + **Magic Scribble-to-Erase** gesture recognizer (exact geometric heuristics detecting rapid zigzag scratch-out strokes, erasing intersecting underlying ink strokes without tool switching, discarding the scribble stroke, and grouping as a single Undo transaction; disabled on Pencil shading false-positives). |
| `R-CANVAS-03` | **Lasso Selection Tool** | Freeform & rectangular selection across ink, text boxes, shapes, sticky notes, and media; move, scale, rotate, recolor ink, copy/paste across pages, **Save Selection as Personal Sticker**, and 1-click handoff to Gemini Side Drawer (*Transcribe* / *Explain*). |
| `R-CANVAS-04` | **Click-Anywhere Markdown Text Boxes** | Click/tap with Text tool to place structured Markdown boxes (headings, lists, task checkboxes, code spans, inline/display KaTeX math) with optional vertical baseline snap to Ruled/Grid/Cornell page lines. |
| `R-CANVAS-05` | **Hold-to-Snap Shapes & Study Tables** | Draw stroke + hold stylus stationary (~350ms) at stroke end to snap into clean lines, arrows, rectangles, ellipses, triangles, or polylines with control handles; plus clean rectilinear study tables (resizable rows/columns). |
| `R-CANVAS-06` | **Collapsible Tactile Matte Sticky Notes** | Paper-tinted rectilinear sticky notes supporting **both** typed Markdown text and local handwritten ink strokes, **collapsible into a compact `24–28px` corner/margin paper tab** so dense lecture slides stay unobstructed until clicked/tapped to expand. |
| `R-CANVAS-07` | **Images, GIFs (Focus Pause) & Personal Sticker Drawer** | Paste/upload/drag images (PNG/JPEG/WebP) and **animated GIFs** (with a prominent **Focus Pause GIFs** toggle in workspace view options + per-GIF play/pause control), plus a synced **Personal Sticker Drawer** holding uploaded custom stickers and lassoed handwritten doodles/diagrams. |

---

### F. First-Class PDF Import, High-DPI Tiling, Annotation & Flattened Export (`R-PDF`)

| ID | Requirement | Mandatory Acceptance Criteria in `04-cianotes-master-plan.md` |
| :--- | :--- | :--- |
| `R-PDF-01` | **Non-Destructive Multi-Page PDF Import & Interleaving** | Import multi-page lecture PDFs as a new notebook or into an existing notebook via virtual page descriptors (`sourcePdfAssetId`, `sourcePdfPageIndex`, `rotation`), allowing instant page insertion (interleaving blank/lined/Cornell note pages between slides), reordering, duplication, and deletion without rewriting source PDF binaries. |
| `R-PDF-02` | **Sharp High-DPI Zoom & Tile/Viewport Pipeline** | `pdf.js` Web Worker rendering pipeline with multi-resolution viewport tiling (`devicePixelRatio * zoom`), debounced crisp re-rasterization on zoom settle, LRU GPU/canvas memory cap for mobile Safari/tablets, and instant cached low-res fallback during fast scroll. |
| `R-PDF-03` | **Multiply Highlighter Behind Text & Underlying Text Selection** | Explicit multi-layer compositing order ensuring Chisel Highlighter (`multiply`) renders *behind* dark PDF text and foreground ink (never washing out black text) while maintaining an aligned `pdf.js` text/selection model for selecting/copying underlying slide text and feeding grounded text to Gemini. |
| `R-PDF-04` | **Flattened Crisp PDF Export** | Client- or worker-side `pdf-lib` export pipeline producing standard flattened PDFs: preserves original vector PDF pages, generates vector paper templates for interleaved note pages, composites `Multiply` highlighters, embeds vector ink paths / high-DPI textured pencil stamps, renders Markdown text & optional expanded sticky notes, and freezes animated GIFs to frame 0. |

---

### G. Auth, Offline-First Sync, Google Drive/Docs, Gemini Drawer & Review Deck (`R-SYNC` & `R-INT`)

| ID | Requirement | Mandatory Acceptance Criteria in `04-cianotes-master-plan.md` |
| :--- | :--- | :--- |
| `R-SYNC-01` | **Multi-User Auth (Google Sign-In + Email)** | Production auth design supporting Google Sign-In (OIDC) and standard Email authentication, account linking, secure session lifecycle, and desktop Tauri deep-link / loopback OAuth callback flow. |
| `R-SYNC-02` | **Offline-First Local Storage & Sharded Cloud Sync** | Local-first IndexedDB / OPFS storage for instant offline reading/writing + sharded CRDT or idempotent oplog sync (`NotebookMeta` separated from per-page `PageDoc` payloads + content-addressed binary blob store in S3/R2) with conflict-free multi-device merge, offline mutation queue, and sync status indicator (quiet 1-word/dot indicator, zero modal nagging). |
| `R-INT-01` | **Google Drive Integration** | Incremental OAuth with least-privilege Drive scopes (`drive.file` + Google Picker where applicable); browse/import PDFs & images from Google Drive; export/backup flattened PDFs (and notebook backups) directly to Google Drive. |
| `R-INT-02` | **Google Docs Integration** | Incremental OAuth for Docs export/import: export typed Markdown boxes + Gemini-transcribed handwriting + optional diagram crops into a clean formatted Google Doc; import a Google Doc's headings/paragraphs/images into CiaNotes study pages. |
| `R-INT-03` | **Quiet Gemini Side Drawer** | Single understated rectilinear button (plus contextual Lasso action) opening a calm dockable side drawer backed by server-side `@google/genai`: (1) **Lasso -> Transcribe** (handwriting/math to Markdown/KaTeX), (2) **Lasso -> Explain** (cropped visual + underlying slide text), (3) **Study Prep** (concise summaries & practice prompts), (4) **Ask Notebook** (page-cited Q&A grounded in notebook text & transcriptions). |
| `R-INT-04` | **In-Notebook Saved Review Deck** | Dedicated **Review Deck** tab inside every notebook storing active-recall flashcards/questions (`front`, `back`, `sourcePageId`, optional cropped snippet `assetId` / bounding box, confidence state `again / hard / good / easy`, `nextReviewAt`), synced offline across HP Spectre, iPad, and Phone, with 1-click **"Jump to Source Page X"**. |

---

### H. Security, License Compliance & Operational Hardening (`R-SEC`)

| ID | Requirement | Mandatory Acceptance Criteria in `04-cianotes-master-plan.md` |
| :--- | :--- | :--- |
| `R-SEC-01` | **Permissive License & Provenance Compliance** | Complete bill of materials mapped to `03-security-and-license-audit.md` verdicts; zero GPL/AGPL/proprietary-watermarked packages. |
| `R-SEC-02` | **PDF & Uploaded Asset Sanitization** | Patched `pdf.js` (`isEvalSupported: false`, sandboxed worker, strict CSP); server & client validation for uploaded PDFs, custom cover images, GIFs, and stickers (MIME magic-byte check, pixel-dimension & file-size caps, SVG execution ban or strict rasterization/sanitization). |
| `R-SEC-03` | **Secrets, OAuth Tokens, Gemini Proxy & Tenant Boundaries** | AES-256-GCM encrypted server-side storage for Google OAuth refresh tokens; server-side Gemini proxy with per-user rate/quota limits (zero client-exposed API keys); user-scoped pre-signed URLs for binary blobs; strict CSP, HSTS, CSRF protection, and locked-down Tauri v2 `capabilities` permissions. |

---

## 3. Ten Cross-Subsystem Architectural Integration Questions (`SEAM-01` – `SEAM-10`)

`04-cianotes-master-plan.md` must explicitly resolve each of these 10 architectural seams where canvas, PDF, UI theming, offline sync, and packaging intersect:

1. **`SEAM-01` — Unified Bounded-Page & Infinite-Page Coordinate System:**  
   How are `SurfaceLocal` coordinates (`pt` / `px` at canonical 72 or 96 DPI), multi-page layout offsets (`ContinuousVertical`, `SinglePage`, `TwoPageSpread`), and future `InfinitePage` (`bounds: null`) unified in the camera transform and spatial index so tools, lasso, sticky notes, and CRDT stroke storage stay identical across both modes?
2. **`SEAM-02` — Highlighter `multiply` & PDF Legibility Across Light Mode + Comfy Night Desk:**  
   How does the layer stack render Chisel Highlighter (`multiply`) behind `pdf.js` slide text without muddying black ink, and how does **Comfy Night Desk** handle bright white PDF slides vs dark slate/espresso note pages without breaking highlighter legibility or mutating canonical ink colors on PDF export?
3. **`SEAM-03` — 120Hz Textured Ink Input -> Tile Baking -> Flattened PDF Export:**  
   How does a stroke flow from zero-latency wet ink (`PointerEvent` `getCoalescedEvents()`) through `perfect-freehand` / stamp or shader texturing (especially **Graphite Pencil paper-tooth grain** and **Fountain Pen taper**), bake into static page tile caches, and serialize cleanly into `pdf-lib` during flattened PDF export?
4. **`SEAM-04` — Excalidraw / OSS Selective Replication Boundary:**  
   Which exact algorithms, packages, or data structures from vetted OSS (`excalidraw`, `perfect-freehand`, OSS note apps) are imported vs cleanly replicated in CiaNotes packages so we inherit battle-tested geometry/hit-testing while achieving 100% Muji rectilinear UI, multi-page PDF layering, and textured brushes?
5. **`SEAM-05` — Sharded Per-Page Offline Sync & Large-PDF Memory Scalability:**  
   How are a 300-page imported textbook PDF and 20,000 ink strokes partitioned across local IndexedDB/OPFS and cloud sync documents so opening a notebook hydrates metadata + visible pages in `< 150ms` and stays within iPad Safari canvas/RAM budgets?
6. **`SEAM-06` — Magic Scribble-to-Erase vs Handwriting/Shading Disambiguation:**  
   What exact quantitative gesture features (oscillation reversal count, bounding-box coverage, path-to-displacement ratio, velocity, active tool exclusions such as wide-tilt Graphite shading) prevent false erasures while making intentional scratch-outs feel instant and single-step undoable?
7. **`SEAM-07` — Collapsible Sticky Notes (Hybrid Typing + Ink + PDF Export):**  
   How is a Sticky Note modeled in the page scene graph so it encapsulates both Markdown text and local ink strokes, collapses cleanly to a `24px` page-anchored tab without shifting page layout, and renders predictably during PDF export?
8. **`SEAM-08` — Animated GIFs & Stickers in a Zoomed/Panned Canvas + Focus Pause:**  
   How are animated GIFs synchronized with the canvas camera transform (`translate3d / scale` viewport overlay vs ImageDecoder frames), paused globally via the **Focus Pause Toggle**, and frozen to a crisp static frame on PDF export?
9. **`SEAM-09` — HP Spectre Windows 11 (Browser + Tauri WebView2) & iPad Pointer Pipeline:**  
   What state machine governs simultaneous `pen` + `touch` + `mouse` events (palm rejection hysteresis window after pen lift, pen hover cursor, barrel/eraser buttons, two-finger tap undo vs pinch-zoom gesture disambiguation)?
10. **`SEAM-10` — Non-Overlapping Monorepo & Build-Swarm Execution Contracts:**  
    What exact workspace directory layout, shared TypeScript type packages, and non-overlapping file ownership slices allow a parallel build swarm to construct CiaNotes phase-by-phase without file collisions?
