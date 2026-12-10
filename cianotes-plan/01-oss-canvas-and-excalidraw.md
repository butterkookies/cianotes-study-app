# 01 — Open-Source Canvas, Excalidraw & Textured Ink Engine Research for CiaNotes

> **Research Scope:** Deep source-code inspection of `excalidraw/excalidraw` (v0.18.0 monorepo), complete open-source GoodNotes-style handwriting & whiteboard applications across TypeScript/Rust/Flutter/Godot/C++, core ink/spatial/WebGL2 libraries (`perfect-freehand`, `tldraw`, `rbush`, `pixijs`, `twgl.js`, `gifuct-js`), gesture algorithms (**Magic Scribble-to-Erase** & **Hold-to-Snap Shapes + Tables**), cross-device active stylus architecture (**HP Spectre Windows 11 2-in-1**, iPad Apple Pencil, Android S-Pen, phones), and a concrete build-vs-fork architectural recommendation for **CiaNotes**.

---

## Executive Summary

1. **Do NOT embed `<Excalidraw />` UI, do NOT adopt `tldraw`, and do NOT fork a GPL/AGPL app:**
   - **`excalidraw/excalidraw` (`@excalidraw/excalidraw` v0.18.0, MIT):** Its `<Excalidraw />` React component is a 9,000+ line monolith tightly coupled to floating pill toolbars (`Island.scss`, `LayerUI.tsx`), Jotai UI state, cartoon `@excalidraw/sloppy` (vendored Rough.js 4.6.4) geometry, whole-element-only erasing (zero partial stroke splitting), static single-frame `drawImage` caching (animated GIFs freeze on Frame 0), and a single unbounded plane with no multi-page vertical sheet stack or `Paper → PDF → Multiply Highlighter → Dark Ink` layer sandwich.
   - **`tldraw/tldraw` (★51,804, Custom Proprietary License):** **Hard legal & technical disqualifier.** `LICENSE.md` explicitly prohibits use in any `"Production Environment"` without a paid commercial license key and embeds runtime license-key verification, watermark enforcement, and compliance telemetry.
   - **Top native GoodNotes clones (`flxzt/rnote`, `saber-notes/saber`, `LinwoodDev/Butterfly`, `xournalpp/xournalpp`, `Joost-8/FineNotes`):** All are licensed under **GPL-2.0 / GPL-3.0 / AGPL-3.0** (and three are written in Rust/Flutter/C++). They are goldmines for UX and mathematical patterns, but **zero source code** should be copied into CiaNotes.
2. **Recommended Strategy — Option C (Custom `@cianotes/canvas-engine` + Permissive MIT Micro-Libraries + Clean-Room MIT Patterns):**
   - Build a dedicated, framework-decoupled TypeScript **CiaNotes Canvas Engine** (`@cianotes/canvas-engine`) rendered inside our strict **Muji Anti-Slop UI** (`2–4px` rectilinear borders, `#F4F1EA` / `#FAF9F6` / `#23211E` / `#9E3B33` + **Comfy Night Desk** dark mode).
   - Combine battle-tested permissive packages — **`perfect-freehand` (MIT)**, **`rbush` (MIT)**, **`@excalidraw/fractional-indexing` / `rocicorp/fractional-indexing` (CC0-1.0)**, **`@excalidraw/math` (MIT)** (or selective MIT math helpers), **`twgl.js` (MIT)** (lightweight WebGL2 wrapper, ~25 KB, avoiding PixiJS's ~450 KB game-engine overhead), **`gifuct-js` (MIT)** + native WebCodecs `ImageDecoder`, and **`marked` + `DOMPurify` + `KaTeX` (MIT/Apache-2.0)** — with clean-room architectural patterns proven in **`excalidraw/excalidraw` (MIT)**, **`swimmingbrain/brainotes` (MIT)**, **`personalizedrefrigerator/js-draw` (MIT)**, and **`flxzt/rnote` (reference model)**.
   - Use a **Unified World-Coordinate Scene Graph** with a switchable `PageLayoutMode` (`'paginated-vertical' | 'paginated-horizontal' | 'infinite-whiteboard'`), enabling **fixed physical paper pages** (A4, B5, A5, Slide 16:9/4:3 with per-page mixable templates and interleaved PDF slides) in v1 while unlocking **Infinite Page / Whiteboard mode** inside notebooks via a camera-constraint and background-tiler mode switch with zero data migration.

---

## 1. Deep-Dive on Excalidraw (`excalidraw/excalidraw`)

### 1.1 Repository & Monorepo Architecture (Verified Source Inspection)

- **Repository:** `excalidraw/excalidraw`
- **License:** MIT (`CC0-1.0` for `packages/fractional-indexing`)
- **Stars:** 137,193 | **Last Pushed:** `2026-12-10T07:58:58Z` | **Current Version:** `0.18.0`

Inspection of `packages/*` in the `excalidraw/excalidraw` monorepo reveals **9 internal workspace packages**:

| Package | License | Dependencies | Architectural Role & Key Modules | Reusable Standalone? |
| :--- | :--- | :--- | :--- | :--- |
| `@excalidraw/math` (`0.18.0`) | MIT | *Zero dependencies* | Pure 2D geometry: `point.ts`, `vector.ts`, `segment.ts`, `polygon.ts`, `ellipse.ts`, `curve.ts`, `curveToBezier.ts`, `pointsOnCurve.ts`, `pca.ts` (principal component analysis, elongation, skewness, kurtosis). | **YES (High Value)** — clean zero-dep TS math library. |
| `@excalidraw/fractional-indexing` (`3.3.0`) | CC0-1.0 | *Zero dependencies* | Conflict-free lexicographical z-order strings (`FractionalIndex`) based on `rocicorp/fractional-indexing` for CRDT/multi-device z-index sync. | **YES (High Value)** — tiny, zero-dep z-ordering. |
| `@excalidraw/laser-pointer` (`1.3.1`) | MIT | *Zero dependencies* | Decay-trail streamline & outline generator (`src/index.ts`, `simplify.ts`, `math.ts`). Also reused by Excalidraw for constant-width freedraw lines. | **YES** — useful for presentation laser tool. |
| `@excalidraw/sloppy` (`0.18.0`) | MIT | `@excalidraw/math` | **New (`2026-12-03`):** Excalidraw vendored `roughjs@4.6.4` (`hachure-fill`, `path-data-parser`, `points-on-path`) into `@excalidraw/sloppy` with `ellipseArc` extensions. | **NO (Anti-Goal)** — generates Excalidraw's sketchy cartoon look. |
| `@excalidraw/common` (`0.18.0`) | MIT | `@excalidraw/math`, `nanoid`, `tinycolor2`, `@braintree/sanitize-url` | Constants, MIME types, font registries (`Excalifont`/`Virgil`), color palettes, bound types, URL sanitization. | **Partial** — carries Excalidraw-specific defaults & fonts. |
| `@excalidraw/element` (`0.18.0`) | MIT | `common`, `math`, `sloppy`, `fractional-indexing`, `perfect-freehand@1.2.0` | Element schema (`src/types.ts`), `Scene.ts`, `renderElement.ts` (per-element Canvas2D cache), `shape.ts`, `convertToShape.ts`, `bounds.ts`, `collision.ts`, `frame.ts`, `stickyNote.ts`, `image.ts`, `cropElement.ts`. | **Reference / Selective** — hardcoded to `@excalidraw/sloppy` `RoughCanvas` & Canvas2D only. |
| `@excalidraw/history` (`0.18.0`) | MIT | `common`, `element` | Delta-based undo/redo stack (`delta.ts`, `store.ts`, `history.ts`) recording property-level diffs rather than full scene snapshots. | **Replicate Pattern** — delta history is ideal for collaborative/CRDT undo. |
| `@excalidraw/excalidraw` (`0.18.0`) | MIT | All above + `jotai`, `radix-ui`, `@codemirror/*`, `pica`, `pako`, `sass` | Monolithic React editor (`components/App.tsx`, `LayerUI.tsx`, `Island.scss`, `eraser/index.ts`, `lasso/index.ts`, `renderer/staticScene.ts`, `renderer/interactiveScene.ts`, `viewport.ts`). | **NO** — tightly coupled to Excalidraw pill UI & single-sheet model. |
| `@excalidraw/utils` (`0.1.2`) | MIT | `laser-pointer`, `perfect-freehand`, `pako`, `png-chunks-*` | Headless `exportToCanvas`, `exportToSvg`, `exportToBlob` utilities. | **NO** — export only. |

### 1.2 Scene Element Schema (`packages/element/src/types.ts`)

Every object in Excalidraw inherits from an immutable flat record `_ExcalidrawElementBase`:
- **Identity & Transform:** `id: string`, `x: number`, `y: number`, `width: number`, `height: number`, `angle: Radians` (rotation around element center).
- **Styling:** `strokeColor`, `backgroundColor`, `fillStyle` (`"hachure" | "cross-hatch" | "solid" | "zigzag"`), `strokeWidth`, `strokeStyle` (`"solid" | "dashed" | "dotted"`), `roughness` (`0 | 1 | 2`), `roundness`, `opacity` (`0–100`).
- **Sync & Ordering Primitives (Worth Replicating!):**
  - `version: number` (monotonic edit counter) + `versionNonce: number` (random integer tie-breaker for deterministic LWW conflict resolution across devices).
  - `index: FractionalIndex | null` (lexicographical z-index string avoiding full-array rewrites when moving one stroke forward/backward).
  - `isDeleted: boolean` (tombstone flag for offline sync reconciliation).
- **Grouping & Containment:** `groupIds: readonly GroupId[]`, `frameId: string | null`, `boundElements: readonly BoundElement[] | null` (arrows/labels attached to shapes), `locked: boolean`, `customData?: Record<string, any>`.
- **Specialized Variants:**
  - `ExcalidrawFreeDrawElement`: adds `points: readonly LocalPoint[]` (stored relative to element `[x, y]`), `pressures: readonly number[]`, `simulatePressure: boolean`, `strokeOptions: StrokeOptions`.
  - `ExcalidrawImageElement`: adds `fileId: FileId | null` (referencing a separate `BinaryFiles` blob map), `status: "pending" | "saved" | "error"`, `scale: [number, number]`, `crop: ImageCrop | null`.
  - `ExcalidrawStickyNoteElement` (`packages/element/src/stickyNote.ts`): adds `baseHeight: number` (auto-grows height for bound text, rendered with a curved corner shadow jittered by `STICKY_NOTE_RENDER_ROUGHNESS`) — **lacks collapse/minimize state** required by CiaNotes.
  - `ExcalidrawFrameElement`: rectangular clipping region (`name: string | null`).

**Schema Gaps for CiaNotes:**
1. No `pageId` or physical sheet attachment (everything lives in one flat `ElementsMap`).
2. `ExcalidrawFreeDrawElement` stores only `points` and `pressures` — **no stylus `tiltX` / `tiltY` (or altitude/azimuth) or per-point timestamps**, which are mandatory for CiaNotes' **Graphite Pencil** tilt-shading and **Fountain Pen** velocity dynamics.
3. No `blendMode` or dedicated layer channel (`highlighter` vs `ink` vs `pdf-underlay`).
4. No **Table** element type, no **Markdown** block element type (Excalidraw text is plain canvas-wrapped text), and no **Animated GIF playback state** (`paused`, `frameIndex`).

### 1.3 `perfect-freehand` Integration & `@excalidraw/sloppy` (Rough.js) Rendering

- **Freedraw (`packages/element/src/shape.ts:1317–1365`):**
  - Excalidraw does **not** pass freedraw strokes through Rough.js. Instead, it offers two freedraw modes:
    1. **Variable-width (`getVariableWidthFreedrawOutline`):** Calls `getStroke()` from `perfect-freehand@1.2.0` with fixed constants (`thinning`, `smoothing`, `streamline`, `easing: easeOutSine`), generating a 2D outline polygon converted into an SVG path / `Path2D` filled with solid `fillStyle = strokeColor`.
    2. **Constant-width (`getConstantWidthFreedrawOutline`):** Uses `@excalidraw/laser-pointer` with pressure pinned to `1`.
  - **Pen Mode (`packages/excalidraw/components/App.tsx:7671`):** When `event.pointerType === "pen"` is first seen, Excalidraw flips `penMode: true` (ignoring single-finger touch drawing) and switches `currentItemStrokeVariability` to `"variable"` (`simulatePressure: false`, using `event.pressure`).
  - **Limitation:** Because `renderElement.ts` simply calls `ctx.fill(path2D)` with a flat CSS color onto a cached per-element `<canvas>`, **every pen in Excalidraw is a flat, untextured vector blob**. It cannot render grainy graphite catching paper tooth, directional fountain nibs, or non-accumulating `multiply` chisel highlighters.
- **Shapes (`packages/sloppy` & `packages/element/src/shape.ts`):**
  - All geometric shapes (`rectangle`, `ellipse`, `diamond`, `line`, `arrow`) are compiled into `@excalidraw/sloppy` `Drawable` objects. Setting `roughness: 0` ("Architect" style) disables random path perturbation, producing clean geometric strokes, **but** `@excalidraw/element` still pulls in the entire `@excalidraw/sloppy` generator pipeline, hachure fillers, and default cartoon font metrics.

### 1.4 Eraser, Lasso, Laser & Shape Recognition Logic

- **Eraser (`packages/excalidraw/eraser/index.ts`):**
  - `EraserTrail` extends `AnimatedTrail`. On pointer move, `eraserTest()` checks AABB bounds intersection, point-in-element, and `lineSegmentsDistance(seg, pathSegment) <= Math.max(2.25, 5 / zoom)` against the freedraw outline segments.
  - **Critical Finding:** Excalidraw's eraser **ONLY supports whole-element deletion** (`this.elementsToErase.add(element.id)` — dimming elements while dragging, then setting `isDeleted: true` on pointer up). It has **zero support for Precision / Partial-Stroke Erasing** (splitting a stroke into two trimmed sub-strokes) and **zero support for Magic Scribble-to-Erase**.
- **Lasso (`packages/excalidraw/lasso/index.ts`):**
  - `LassoTrail` draws a streamlined closed selection trail and calls `getLassoSelectedElementIds` (`lasso/utils.ts`) checking polygon enclosure/intersection against cached `getElementLineSegments` for visible elements. Note: Excalidraw iterates linearly over `app.visibleElements` without an R-tree (`rbush`), which degrades on dense handwritten lecture pages (2,000–5,000 strokes/page).
- **Shape Recognition (`packages/element/src/convertToShape.ts` — High-Value MIT Reference!):**
  - Excalidraw recently implemented a concise, dependency-free **statistical moment-based shape recognizer** using `@excalidraw/math`:
    - Resamples input points to `RESAMPLE_N = 64` equidistant points.
    - Extracts 7 scale-invariant features: `gapRatio` (open vs closed threshold `0.15`), `elongation` (PCA eigenvalue ratio), `majorSkew` (`>= 0.3` detects arrowhead mass at one end!), `hullFillRatio` (`convexHullArea / aabbArea`: `~1.0` rect, `~π/4` ellipse, `~0.5` diamond), `cornerTurnShare` (fraction of turning angle concentrated in the 4 sharpest peaks: `~1.0` rect vs `~0.5` ellipse), `kurtosisProduct` (`kurtX * kurtY`: `~1.83` rect, `2.25` ellipse, `3.24` diamond), and `shaftDeviationRatio` (rejects arcs/handwriting).
  - This math is MIT-licensed, fast (`O(N)`), and vastly cleaner than brittle template-only matching for basic shapes.

### 1.5 Image & Animated GIF Handling (`packages/element/src/renderElement.ts`)

- Excalidraw includes `gif: "image/gif"` in `IMAGE_MIME_TYPES` (`packages/common/src/constants.ts:451`), allowing users to paste or upload `.gif` files into `BinaryFiles`.
- **However, GIFs DO NOT ANIMATE in Excalidraw:**
  - `packages/element/src/image.ts` loads the blob into an `HTMLImageElement`.
  - `packages/element/src/renderElement.ts:618` draws `context.drawImage(img, ...)` **once** into a per-element offscreen bitmap cache (`generateElementCanvas`), which `staticScene.ts` blits onto `StaticCanvas`.
  - Inspection of every `AnimationController.start()` call across the monorepo (`animatedTrail.ts`, `InteractiveCanvas.tsx`, `App.viewport.ts`) confirms Excalidraw only animates laser/eraser trails and viewport scroll transitions — **never image frames**. Thus `.gif` files render frozen on Frame 0, and there is no GIF play/pause toggle.

### 1.6 Headless / Custom-UI Capabilities vs Muji Anti-Slop Requirements

- **Can `<Excalidraw />` be used "headless" with a custom Muji UI?** **Practically NO.**
  - `UIOptions` (`packages/excalidraw/types.ts:1254–1270`) only lets consumers toggle `canvasActions` (clearCanvas, export, loadScene, saveToActiveFile, toggleTheme), `tools.image`, and `dockedSidebarBreakpoint`.
  - `components/App.tsx` directly mounts `LayerUI.tsx`, which renders floating `<Island>` containers (`Island.scss`: `border-radius: var(--border-radius-lg)` / `0.5rem`, floating drop shadows, pill buttons `border-radius: 100%` in `variables.module.scss:198–227`, Radix popovers, and mobile bottom bars).
  - Consumers like `zsviczian/obsidian-excalidraw-plugin` (★7,946) have to resort to fragile CSS `display: none !important` hacks and private `excalidrawAPI` monkey-patching that break across minor releases (as evidenced by upstream breaking-change issues in 0.17→0.18).
- **Can Fixed Physical Pages + Future Infinite Pages work inside `<Excalidraw />`?** **NO.**
  - Excalidraw v0.18 added `ScrollConstraints` (`packages/excalidraw/viewport.ts:121–160`) for rubberband clamping to a *single* bounding box, plus `ExcalidrawFrameElement` (`packages/element/src/frame.ts`) for clipping boxes on an infinite canvas.
  - Neither provides a **multi-page vertical notebook stack** where Page 1 is A4 Cornell, Page 2 is a 16:9 Lecture Slide PDF with `multiply` highlighter *behind* PDF vector text, and Page 3 is B5 Dot Grid, with page-level virtualization, Page Overview Grid reordering, and crisp per-page `pdf-lib` export.

### 1.7 Verdict on Excalidraw Components: Reuse vs Replicate vs Reject

| Excalidraw Component | Action for CiaNotes | Rationale |
| :--- | :--- | :--- |
| `@excalidraw/math` & `@excalidraw/fractional-indexing` | **Reuse Directly (or vendor MIT/CC0)** | Zero dependencies, pure TypeScript 2D geometry, PCA moments, and conflict-free CRDT z-ordering. |
| `@excalidraw/laser-pointer` | **Reuse Directly (MIT)** | Zero dependencies; clean decaying trail geometry for presentation/study pointing. |
| `convertToShape.ts` moment recognizer & `@excalidraw/history` delta pattern | **Replicate / Adapt MIT Logic** | Moment-based shape classification + property-delta undo/redo are ideal building blocks for Hold-to-Snap and offline CRDT history. |
| `_ExcalidrawElementBase` reconciliation fields (`version`, `versionNonce`, `index`, `isDeleted`) | **Replicate Schema Pattern** | Proven optimistic concurrency & fractional z-ordering model for multi-device sync. |
| `@excalidraw/sloppy` (Rough.js) & `Excalifont` | **REJECT Completely** | Cartoon sketchy aesthetic violates CiaNotes' strict Muji stationery design language. |
| `@excalidraw/excalidraw` (`<Excalidraw />`, `LayerUI`, `eraser`, `StaticCanvas`) | **REJECT Completely** | Pill UI chrome, no partial eraser, no animated GIFs, no textured WebGL brushes, no multi-page PDF/highlighter layer sandwich. |

---

## 2. Complete Open-Source GoodNotes-Like Reference Apps on GitHub

We inspected the top open-source handwriting, digital paper, and hybrid whiteboard applications across all ecosystems and active TypeScript/Web repositories (all metrics verified via GitHub API on `2026-12-10`):

### 2.1 Master Comparison Table of Reference Applications

| Repository (`owner/repo`) | Stack | License | Stars | Last Pushed | Page Model | Key Strengths & Replicable Patterns | Legal / Code Reuse Status |
| :--- | :--- | :--- | ---: | :--- | :--- | :--- | :--- |
| `toeverything/AFFiNE` (incl. `blocksuite`) | TypeScript, React, Lit, Yjs, Canvas2D/DOM | MIT (frontend/gfx); custom server license (`packages/backend`); `blocksuite` standalone is MPL-2.0 | 82,700 (`blocksuite`: 6,121) | `2026-12-10` | Dual `Page` (doc) + `Edgeless` (infinite whiteboard) | Unreliable-stylus pressure detection (`_pressureSupportedPointerIds`), `turbo-renderer` Web Worker bitmap cache, iOS low-zoom memory survival (`zoom <= 0.5`). | **MIT (`blocksuite/affine/gfx`)** patterns safe; heavy block editor itself is overkill. |
| `xournalpp/xournalpp` | C++17, GTK3, Cairo, Poppler | GPL-2.0 | 15,800 | `2026-12-10` | Multi-page fixed sheets + PDF background pages | Gold-standard academic PDF annotation + interleaved paper templates (ruled/graph/dotted) + stroke recognizer UX. | **GPL-2.0 — UX/Architecture Reference Only** (zero code copy). |
| `plait-board/drawnix` (built on `worktile/plait`) | TypeScript, React/Angular, Rough/Canvas/SVG | MIT (`drawnix` & `plait` both MIT) | 15,165 (`plait`: 707) | `2026-12-09` | Infinite whiteboard | Clean plugin architecture (`withFreehand`, `withMind`, `withDraw`), board transform & hit-test separation. | **MIT** — useful whiteboard plugin reference, lacks PDF/study pages & textured pens. |
| `flxzt/rnote` | Rust, GTK4, Piet / Vello, `rstar`, `p2d` | GPL-3.0 | 11,961 | `2026-12-09` | **Unified 4-mode `Layout`**: `FixedSize`, `ContinuousVertical`, `SemiInfinite`, `Infinite` | Best-in-class unified fixed-page + infinite-canvas coordinate architecture; R-tree spatial store; `TexturedOptions` grain distribution; `Trash` vs `Split` erasers. | **GPL-3.0 — Architecture Reference Only** (zero code copy). |
| `mbrlabs/Lorien` | GDScript, Godot Engine | MIT | 6,914 | `2025-09-22` | Infinite canvas | Ultra-low-latency GPU polyline batching, aggressive frustum stroke culling, minimalist distraction-free palette. | **MIT** — GPU stroke batching & culling concepts. |
| `saber-notes/saber` | Dart, Flutter, GLSL Fragment Shader | GPL-3.0 | 5,147 | `2026-12-09` | Multi-page vertical notebook + PDF import | Paginated study UX, dark-mode smart ink/PDF inversion, `shaders/pencil.frag` FBM procedural noise shader for pencil grain. | **GPL-3.0 — UX/Shader Concept Reference Only** (zero code copy). |
| `LinwoodDev/Butterfly` | Dart, Flutter | AGPL-3.0 | 2,144 | `2026-12-08` | Infinite canvas + bounded `Area` regions & templates | `Packs` / reusable component stamp library (strong UX precedent for CiaNotes' **Personal Sticker Drawer**), PDF bake-in. | **AGPL-3.0 — UX Reference Only** (strictly zero code copy). |
| `personalizedrefrigerator/js-draw` | TypeScript, Canvas2D / WebGL / SVG | MIT | 304 | `2026-03-31` | Bounded image or infinite canvas | Powers Joplin's handwriting plugin; `AcceleratedInkingCanvasRenderer` (`navigator.ink`), `PartialStroke` vs `FullStroke` eraser commands, R-tree spatial quad/tree. | **MIT — Safe TS Reference / Library**. |
| `swimmingbrain/brainotes` | TypeScript, Svelte 5, `perfect-freehand`, `rbush`, `pdf.js`, `pdf-lib` | **MIT** | 92 | `2026-10-13` | **Dual `NotebookKind`**: `'paper'` (paginated vertical sheets + PDFs) & `'board'` (infinite whiteboard) | **Closest clean TypeScript engine (`src/lib/engine/*`):** dirty `OffscreenCanvas` tiles, 1-Euro filter + corner-preserving `refit()`, 14-step binary-search `cutStroke()` partial eraser, `OffscreenCanvas` `multiply` highlighter under ink & over PDF, `pointerrawupdate` + `navigator.ink` + palm rejection, hold-to-snap shapes. | **MIT — Highest-Value TypeScript Engine Reference**. |
| `Joost-8/FineNotes` | TypeScript (Obsidian Plugin), Canvas2D, PDF.js | GPL-3.0 (`>=2.0`; `<2.0` was MIT) | 83 | `2026-12-10` | Paginated vertical & single-page horizontal notebooks | GoodNotes-like cover/page sidebar UX, Scribble-to-Erase behavior rules ("scribble on empty paper stays as ink"), iPadOS Scribble/callout event traps. | **GPL-3.0 — UX/Input Reference Only** (zero code copy). |
| `dominiksta/wournal` | TypeScript, Lit/Web Components, SVG/PDF.js | LGPL-2.1 | 77 | `2026-07-14` | Multi-page Xournal-style sheets | Maintenance mode; demonstrates why SVG-DOM per-stroke rendering bottlenecks past ~1,500 strokes compared to tiled Canvas/WebGL. | **LGPL-2.1 — Historical Lesson** (avoid SVG-per-stroke). |

### 2.2 Five Crucial Architectural Patterns Extracted from Inspection

1. **Rnote & `brainotes` Unified Fixed-Page + Infinite-Canvas Layout Model (`rnote-engine/src/document/layout.rs`, `brainotes/src/lib/engine/camera.ts`):**
   - Instead of building two separate editors for paginated notebooks and infinite whiteboards, store all elements in a single 2D world coordinate space (or page-anchored world offsets `pageRect.x, pageRect.y`).
   - In **`paginated-vertical` mode** (v1 default), Page $i$ of size $(w_i, h_i)$ (allowing an A4 portrait note page to sit directly below a 16:9 landscape PDF slide!) is laid out at `x = -w_i / 2`, `y = sum(h_0..i-1) + i * PAGE_GAP`. The camera clamps horizontal pan (`clampCamera`) with gentle overscroll and draws discrete Muji paper sheets + `1px` crisp rectilinear borders (`#DDD8CE` light / `#33302B` night).
   - In **`infinite-whiteboard` mode** (upcoming notebook page/tab type), camera clamping is disabled (`contentRect = ±∞`) and the background pattern tiler (`everywhere = true`) repeats infinitely across the viewport. **Zero change** to stroke math, `rbush` hit-testing, lasso, eraser, or tool state machines.
2. **`brainotes` OffscreenCanvas `multiply` Highlighter Layer Sandwich (`brainotes/src/lib/engine/render.ts:251–303`):**
   - Drawing translucent highlighter strokes directly onto paper with `globalAlpha = 0.35` washes out PDF text if drawn on top, and creates ugly dark overlaps where two highlighter strokes cross.
   - **The Solution:** Composite each tile/page in 4 strict passes:
     1. **Paper & Template Layer:** Solid warm paper fill (`#FAF9F6`) + crisp pixel-snapped lines (`Math.round(y) + 0.5`) or cached `OffscreenCanvas` `CanvasPattern` for dot grids (renders 10,000 dots in `<0.1ms`) + subtle paper-grain overlay.
     2. **PDF & Media Underlay:** `pdf.js` high-DPI page bitmap + placed raster images.
     3. **Highlighter Buffer:** Draw all chisel highlighter strokes onto a dedicated `OffscreenCanvas` at **full opacity (`alpha = 1.0`)** per color group (so overlapping strokes merge into one flat wet pool rather than doubling up!), then composite that `OffscreenCanvas` onto `(Paper + PDF)` with `globalAlpha = 0.38` and `globalCompositeOperation = 'multiply'` (in light mode; in Comfy Night Desk dark mode where paper is `#22201D`, composite highlighter *under* inverted PDF text or use `screen`/`source-over` at `alpha = 0.28` so dark paper isn't multiplied to black). Because `multiply` computes $C_{\text{out}} = C_{\text{src}} \times C_{\text{dst}}$, black PDF text (`#000000`) stays **100% razor-sharp black** while cream paper (`#FAF9F6`) takes the warm highlighter tint!
     4. **Opaque / Textured Ink Layer:** Muji Gel, Fountain Pen, and Graphite Pencil strokes sit *above* the highlighter layer so dark `#23211E` ink stays crisp and colored gel pens aren't muddied.
3. **`brainotes` Binary-Search Centerline `cutStroke()` for 120Hz Precision Erasing (`brainotes/src/lib/engine/hit.ts:75–130`):**
   - Polygon boolean clipping libraries (like `clipper2`) on complex freehand outlines cause frame drops during rapid erasing.
   - Because handwritten strokes are parameterized by centerline tuples `(x, y, pressure, tiltX, tiltY)`, erasing with a circular cursor of radius $r$ along segment $\overline{AB}$ reduces to testing segment-to-segment distance $< r + w_i/2$ and running a **14-iteration binary search** (`edge()`) to find the exact parameter $t \in [0, 1]$ where the centerline enters/exits the eraser capsule.
   - Interpolating `(x, y, pressure, tilt)` at $t$ splits one stroke into 0, 1, or 2+ child strokes in `<0.05ms`, marking cut endpoints with `part: { start: boolean, end: boolean }` so `perfect-freehand` puts a clean cap rather than re-tapering a sliced stroke middle!
4. **Saber's `pencil.frag` FBM Shader — and Fixing Its Screen-Space Bug (`saber-notes/saber/shaders/pencil.frag:88–97`):**
   - Saber multiplies stroke alpha by 2-octave FBM noise (`easeInOutQuad(fbm(FlutterFragCoord().xy * vec2(0.7, 0.35)) * 0.5 + 0.5) * 0.7`), which looks convincing while static.
   - **Bug to Fix in CiaNotes:** Saber samples `FlutterFragCoord().xy` (screen pixels). When zooming or panning, the grain slides across the stroke ("shower-door effect"). CiaNotes **must** pass **page/world UV coordinates (`v_worldPos`)** into the fragment shader (or `CanvasPattern` matrix) so graphite grain remains permanently locked to the underlying paper fibers at every zoom level.
5. **AFFiNE BlockSuite's Unreliable Stylus Pressure & iOS Low-Zoom Guards (`blocksuite/affine/gfx`):**
   - Some Windows 11 / generic USI active pens report `pointerType === "pen"` while sending constant `pressure === 0.5` on every event (`highlighter-tool.ts:44–62`). Tracking `_pressureSupportedPointerIds` (verifying `pressures.some(p => p !== pressures[0])`) lets CiaNotes automatically fall back to velocity-simulated pressure (`simulatePressure: true`) for non-pressure pens while using true hardware pressure on HP Spectre MPP 2.0 / Apple Pencil / S-Pen!
   - On iPad Safari/WebKit (`turbo-renderer.ts:41–58`), allocating full-DPR tile bitmaps for 10+ visible pages when zoomed out (`zoom <= 0.5`) hits WebKit's strict ~384 MB canvas memory ceiling and crashes the tab. Downscaling tile DPR proportionally when `zoom < 0.5` and pooling `OffscreenCanvas` tiles (`MAX_TILE_BUDGET = 64`) prevents iPad Safari Jetsam crashes.

---

## 3. Best-in-Class Core Canvas & Ink Libraries + Algorithm Designs

### 3.1 `steveruizok/perfect-freehand`

- **Repository:** `steveruizok/perfect-freehand` | **License:** MIT | **Stars:** 5,879 | **Last Pushed:** `2026-04-13T04:44:47Z` | **npm:** `perfect-freehand@1.2.3` (zero runtime dependencies)
- **Internal Architecture (`packages/perfect-freehand/src/`):**
  1. `getStrokePoints.ts`: Streamlines noisy input tuples `[x, y, pressure]` via linear interpolation (`streamline`) and computes unit tangent `vector`, segment `distance`, and cumulative `runningLength`.
  2. `getStrokeRadius.ts`: Computes instantaneous radius $r = \text{size} \times (0.5 - \text{thinning} \times (0.5 - \text{easing}(p)))$.
  3. `getStrokeOutlinePoints.ts`: Walks left/right offset normals along `StrokePoint[]`, adds start/end tapers (`start.taper`, `end.taper`), round or flat caps (`cap: boolean`), and corners, returning a closed `[x, y][]` polygon.
- **Critical Production Tweaks Discovered in Inspection:**
  - **Coordinate Upscaling (`PF_SCALE = 4`):** `perfect-freehand` uses fixed distance thresholds suited to CSS pixels; on pages measured in physical points (`595×842pt`), tiny handwriting loops lose tail vertices unless input coordinates are multiplied by `4` before `getStrokeOutlinePoints()` and scaled by `0.25` when building the `Path2D` / triangle strip (`brainotes/src/lib/engine/stroke.ts:7`).
  - **Quadratic Midpoint Curve Smoothing:** Connecting `outline[i]` vertices with `ctx.quadraticCurveTo(a.x, a.y, (a.x+b.x)/2, (a.y+b.y)/2)` eliminates polygonal faceting at high zoom (`>300%`).
- **Fit per CiaNotes Pen:**
  - **Muji Gel Pen (`0.38 / 0.5 / 0.7mm`):** **10/10 fit.** Use `thinning: 0.12`, `smoothing: 0.25`, `start.taper: 0`, `end.taper: 0.15 * size`, calibrated widths (`0.38mm → 1.08pt`, `0.5mm → 1.42pt`, `0.7mm → 1.98pt`).
  - **Fountain Pen:** **8.5/10 fit out-of-box → 10/10 with nib-angle pre-pass.** Feed `perfect-freehand` a synthetic effective pressure $p_{\text{eff}} = 0.65 p_{\text{hw}} + 0.35 (1 - \text{clamp}(v / v_{\max})) \times (0.55 + 0.45 |\sin(\theta_{\text{dir}} - \theta_{\text{nib}})|)$ with `thinning: 0.62`, `start.taper: 1.4 * size`, `end.taper: 3.2 * size`.
  - **Chisel Highlighter:** **Needs custom ribbon generator (30 lines of TS).** `perfect-freehand` assumes circular brush cross-sections, whereas a Muji chisel highlighter has a fixed $30^\circ$ flat chisel tip (`width: 10–18pt`, `thickness: 2.5pt`). Sweeping a fixed-angle chisel segment `[-dx, -dy]..[+dx, +dy]` at each point produces crisp calligraphic chisel corners!
  - **Graphite Pencil:** `perfect-freehand` (or a tilt-widened quad strip) generates the geometric envelope, **but cannot texture the interior** — requiring our WebGL2 paper-grain shader (Section 3.3).

### 3.2 `tldraw/tldraw` — Legal Disqualification & Clean-Room Architecture Lessons

- **Repository:** `tldraw/tldraw` | **License:** Custom Proprietary ("tldraw license") | **Stars:** 51,804 | **Last Pushed:** `2026-12-09T22:06:01Z`
- **License Audit (`LICENSE.md` verified verbatim):**
  - Explicitly forbids deploying `tldraw` in any `"Production Environment"` (*"where the software is used to provide functionality to end users, customers, or the public"*) without purchasing a time-limited commercial `License Key` from tldraw Inc.
  - Prohibits removing or interfering with technical License Key verification, mandatory `"Made with tldraw"` watermark enforcement, and license-compliance usage data transmission.
  - **Decision:** **Strictly excluded** from CiaNotes' dependency tree.
- **Clean-Room Architectural Concepts Worth Designing Toward (Zero Code Needed):**
  1. **Hierarchical Statechart Tool System:** Model input tools as deterministic finite state machines (e.g., `PenTool: Idle -> Drawing -> DwellHoldSnap -> DraggingSnappedShape`; `SelectTool: Idle -> Lassoing | Translating | Resizing | Rotating`) so pointer cancel, palm touch, and Alt-Tab transitions never leave ghost state.
  2. **HTML Overlay Transform Sync:** Mount rich DOM interactive elements (Markdown Text Boxes, Collapsible Sticky Notes, Table cell editors, paused/playing GIF badges) inside a single `<div class="cia-world-overlay">` transformed via `transform: matrix(zoom, 0, 0, zoom, -cam.x * zoom, -cam.y * zoom)` (`transform-origin: 0 0`), keeping DOM layout passes at zero during 120Hz pan/zoom.

### 3.3 Canvas2D vs WebGL2 / PixiJS (`pixijs/pixijs`) vs Hybrid `twgl.js` Textured Ink Engine

| Criterion | Pure Canvas2D (`OffscreenCanvas`) | Full Scene in PixiJS v8 (`pixijs/pixijs`, MIT, ★49,064) | **Recommended: Hybrid Canvas2D + Lean WebGL2 (`greggman/twgl.js`, MIT, ★3,040)** |
| :--- | :--- | :--- | :--- |
| **Bundle Weight** | `0 KB` | `~420–500 KB` min (~140 KB gzip) | **`~26 KB` min (~9 KB gzip)** (or raw 250-line WebGL2 helper) |
| **Muji Gel & Fountain Crispness** | Excellent vector `Path2D` MSAA | Requires 4x MSAA FBOs or SDF shaders to avoid jagged thin `0.38mm` lines | **10/10:** Triangle-strip SDF / 4x MSAA WebGL2 + crisp vector PDF export |
| **Graphite Pencil (Pressure + Tilt + Paper Tooth)** | Slow/limited: `globalCompositeOperation = 'destination-in'` pattern masks cannot vary grain threshold per-vertex along a single stroke! | Possible via custom `Mesh` + fragment shader | **10/10:** Per-vertex `(x, y, pressure, tiltMag, tiltAngle)` attributes fed directly to a 30-line GLSL fragment shader sampling a tileable $512 \times 512$ Muji paper heightmap texture in **world UV space**! |
| **Chisel Highlighter (`multiply` over PDF)** | Native `globalCompositeOperation = 'multiply'` | Requires reading `pdf.js` texture into WebGL scene to blend | **10/10:** Offscreen layer composited over `pdf.js` Canvas2D via CSS `mix-blend-mode: multiply` or 2D `multiply` blit! |
| **WebView2 (HP Spectre) & iPad Safari Stability** | Universal | Heavy WebGL context footprint if multiple canvases exist | **10/10:** Single shared viewport-sized `<canvas>` WebGL2 context (zero per-page WebGL context limit issues) + pooled `OffscreenCanvas` 2D tile cache! |

#### Concrete WebGL2 Graphite & Fountain Brush Shader Design (`@cianotes/canvas-engine`)
Instead of spawning one WebGL context per page (browsers cap active WebGL contexts at 8–16!), CiaNotes allocates **one viewport-sized WebGL2 `<canvas>`** (`twgl.js`) for active & visible tile ink rendering:
- **Tessellation vs Stamp Trade-off:**
  - **Gel Pen, Fountain Pen & Highlighter:** Tessellate the `perfect-freehand` / chisel outline (or centerline + analytical signed-distance edge AA) into an instanced triangle strip. Fountain pen fragment shader adds a subtle **wet-edge ink rim** (`rim = smoothstep(0.65, 0.95, v_edgeDist) * 0.14`) that replicates real liquid ink capillary pooling on Muji paper.
  - **Graphite Pencil (`pencil.frag` in GLSL ES 3.00):**
    - Input stylus telemetry: `pressure` $\in [0, 1]$, `tiltX, tiltY` $\in [-90^\circ, 90^\circ]$. Compute tilt magnitude $\tau = \text{clamp}(\sqrt{\text{tiltX}^2 + \text{tiltY}^2} / 65^\circ, 0, 1)$ and tilt azimuth $\phi = \text{atan2}(\text{tiltY}, \text{tiltX})$.
    - As the user tilts the stylus on the HP Spectre or iPad to shade with the broad side of the lead, stroke width expands elliptically perpendicular to $\phi$ (`width = baseSize * (1.0 + 3.2 * τ)`), peak opacity softens (`maxAlpha = mix(0.88, 0.42, τ)`), and a **dual-scale tileable Blue-Noise + Cold-Press Paper Fiber Heightmap** $H(\mathbf{p}_{\text{world}})$ is sampled in **page-local coordinates**:
      $$\alpha_{\text{graphite}} = \text{maxAlpha} \cdot \text{smoothstep}\!\left(1.0 - p_{\text{eff}} \cdot 0.85 - 0.12,\; 1.0 - p_{\text{eff}} \cdot 0.35,\; H(\mathbf{p}_{\text{world}})\right) \cdot \text{falloff}_{\text{cross}}(v_{\text{uv}}, \tau)$$
    - Light pressure skims only the highest paper fiber peaks ($H > 0.75$, leaving authentic white paper valleys), while firm pressure fills the valleys ($H > 0.15$) into rich dark `#2A2825` 2B graphite!

### 3.4 Magic Scribble-to-Erase Gesture Algorithm

To let users scratch out mistakes mid-sentence without switching to the eraser—while achieving **~0% false positives** on cursive `"m"/"w"`, mathematical $\sum / \xi / \approx$ symbols, or Graphite Pencil broad-side shading—run a **6-Gate Deterministic Classifier** on `pointerup` whenever the active tool is Gel Pen, Fountain Pen, Pencil, or Highlighter:

1. **Gate 1 — Pencil Tilt-Shading Exemption (Hardware Guard):**
   - If active tool is `pencil` AND mean stylus tilt magnitude $\bar{\tau} > 0.48$ ($\approx 31^\circ$ tilt from vertical), **abort immediately** (user is deliberately shading with the side of the pencil).
2. **Gate 2 — Duration & Minimum Complexity:**
   - Stroke duration $\Delta t \in [120\text{ ms}, 2200\text{ ms}]$, total path arc-length $L \ge 48\text{ pt}$ (scaled by `1 / zoom` clamp so micro-scribbles at `300%` zoom still work).
3. **Gate 3 — Tortuosity (Path-Length-to-Displacement Ratio):**
   - Let $D = \|\mathbf{p}_{\text{end}} - \mathbf{p}_0\|$ and $B_{\text{diag}} = \sqrt{W_{\text{bbox}}^2 + H_{\text{bbox}}^2}$. Require:
     $$\frac{L}{B_{\text{diag}}} \ge 2.6 \quad \text{and} \quad \frac{L}{\max(D, 1\text{ pt})} \ge 3.2$$
     (Normal cursive words advance monotonically along the baseline with $L / B_{\text{diag}} \approx 1.1\text{–}2.1$.)
4. **Gate 4 — Principal-Axis Zigzag Reversal Count (`>= 3` sharp reversals):**
   - Project points onto the stroke point-cloud's PCA major & minor axes (`@excalidraw/math` `principalAxes`). Smooth 1D velocity along the dominant oscillation axis with a 3-sample moving window and count sign reversals separated by amplitude $\ge 0.22 \cdot B_{\text{major}}$ and interior turn angle $\theta_{\text{turn}} > 135^\circ$ (hairpin back-and-forth). Require **`reversals >= 3`** (at least 4 back-and-forth passes).
5. **Gate 5 — Bounding-Box Ink Coverage Density:**
   - Rasterize/accumulate segment swept area $L \times w_{\text{virtual}}$ over $\text{Area}(\text{convexHull}(\mathbf{p}))$. Tight scratch-outs exhibit high self-overlap density ($\rho \ge 0.32$), rejecting open loopy coils or decorative borders.
6. **Gate 6 — Target Underlying Stroke Overlap (`rbush` Spatial Query):**
   - Query the page's `RBush` index for pre-existing unlocked strokes on the same page created $> 150\text{ ms}$ prior whose AABBs intersect `scribbleHull`.
   - For each candidate target stroke $S_k$, compute the fraction of $S_k$'s sampled centerline points lying within `scribbleExpandedHull` (expanded by `4pt`).
   - Erase every $S_k$ with **overlap coverage $\ge 0.45$** (or segment crossings $\ge 2$ AND coverage $\ge 0.28$).
   - **Empty-Paper Rule (per FineNotes/GoodNotes UX):** If **zero** underlying strokes meet the overlap threshold, **keep the scribble as normal ink**! Never swallow a stroke drawn on blank paper.
   - Commit `{ added: [], deleted: [targetStrokes] }` as a **single atomic Undo step** (so `Ctrl+Z` restores the erased text; pressing `Ctrl+Z` a second time optionally restores or drops the scribble). Trigger a subtle `120ms` Muji fade-out micro-animation (no cartoon sparkles).

### 3.5 Hold-to-Snap Shapes + Structured Tables

#### A. Hold-to-Snap Shape Pipeline
1. **Dwell Trigger (`Drawing -> SnappedPreview`):**
   - During an active pen stroke, maintain a ring buffer of samples over the last `380ms`. If total path length $L \ge 24\text{ px}$ AND every sample in the last `380ms` stayed within a `4.5 CSS px` radius of the current pen position while the stylus remains pressed, fire `trySnapShape(rawPoints)`.
2. **Hybrid Recognizer (Statistical Moments + Geometric Primitive Fitting):**
   - Run the **64-point resampled statistical moment classifier** (adapted from Excalidraw's MIT `convertToShape.ts` + `brainotes/src/lib/engine/snap.ts`) first, augmented with **Ramer-Douglas-Peucker (RDP)** polygon vertex detection and **Taubin algebraic circle/ellipse fitting**:
     - **Open Strokes (`gapRatio > 0.18`):**
       - *Straight Line:* `shaftDeviationRatio <= 0.12` and `elongation <= 0.22` → snaps to `LineElement` (holding `Shift` or within $\pm 4^\circ$ of $0^\circ/45^\circ/90^\circ$ soft-snaps to cardinal/diagonal angles with a subtle `1px` Muji crimson `#9E3B33` alignment tick).
       - *Single-Stroke Arrow:* Straight shaft + bilateral arrowhead turn near tip → snaps to `ArrowElement`.
       - *Polyline / Right-Angle Axis Axes (e.g., L-chart axes for math/econ notes) & Smooth Arc:* RDP with $\epsilon = 0.035 \cdot B_{\text{diag}}$: if 2–5 clean straight segments (`segmentR2 > 0.97`), snap to crisp multi-vertex `PolylineElement`; if monotonic curvature (`totalTurn` $\in [45^\circ, 210^\circ]$, zero inflection reversals), fit a 3-point `QuadraticArcElement`!
     - **Closed Strokes (`gapRatio <= 0.18`):**
       - *Circle vs Ellipse:* `cornerTurnShare < 0.68` and `hullFillRatio` $\approx \pi/4$. Fit ellipse via Taubin/PCA; if aspect ratio $a/b \in [0.88, 1.13]$, snap to exact **Circle**, else rotated **Ellipse**.
       - *Triangle / Rectangle / Square / Diamond / N-gon:* RDP corner detection + `cornerTurnShare >= 0.72`:
         - 3 corners → **Triangle** (snaps to isosceles/right-angle if within $6^\circ$).
         - 4 corners → **Square** (if aspect $\in [0.9, 1.1]$ and angles $\approx 90^\circ$), **Rectangle**, **Diamond**, or **Parallelogram**.
         - 5–6 corners → **Pentagon / Hexagon** (essential for organic chemistry benzene/ribose rings in study notes!).
3. **Post-Snap Live Manipulation:**
   - Once snapped (while pen is still held down!), moving the pen dynamically scales/rotates the snapped shape's endpoint or bounding radius in real time until `pointerup` commits the clean vector `ShapeElement` (rendered with crisp geometric lines or optional subtle Muji pen texture—zero Rough.js wobble).

#### B. Structured Muji Tables on Canvas
- Freehand drawing a grid is tedious for study comparison charts; CiaNotes provides a first-class **`TableElement`** in the scene graph (`rows: number[]`, `cols: number[]`, `cells: Record<`${r},${c}`, { markdown: string; bg?: string }>`):
  - Rendered via the synchronized DOM overlay with strict **Muji rectilinear styling**: `1px solid #C8C2B6` (`#3A3732` dark mode) hairline grid, `2px` outer border, zero rounded pill corners, optional subtle header tint (`#EFECE4`).
  - Column/row borders drag-resize; Tab/Enter navigates cells with inline Markdown + KaTeX math (`$...$`); freehand ink strokes drawn *inside* a table bounds can optionally group-anchor to the table (`parentId: table.id`) so moving the table carries handwritten checkmarks or chemical structures inside cells along with it!

### 3.6 Cross-Device Stylus & Touch Pipeline (HP Spectre Windows 11 2-in-1, iPad, Android, Phone)

Primary hardware validation target: **HP Spectre x360 Windows 11 2-in-1 (MPP 2.0 active tilt/pressure stylus + multi-touch screen)** running in Chromium/Edge PWA or Tauri v2 (WebView2 = Chromium):

1. **Sub-Frame Sampling (`pointerrawupdate` + `getCoalescedEvents()`):**
   - Attach `pointerrawupdate` on Chromium/WebView2 (fires immediately on HID digitizer interrupts at 133–240Hz rather than waiting for `requestAnimationFrame`) with fallback to `pointermove` + `e.getCoalescedEvents()` on Safari/WebKit (iPadOS Apple Pencil 240Hz).
2. **Zero-Latency Hardware Delegated Ink Trail (`navigator.ink`):**
   - Call `navigator.ink?.requestPresenter({ presentationArea: liveCanvas })` (`brainotes/src/lib/engine/ink.ts`, `js-draw/AcceleratedInkingCanvasRenderer.ts`). On Windows 11 Edge / Chrome / Tauri WebView2, DirectComposition renders the last 1–2 frames of wet ink directly in the OS DWM compositor ahead of the browser swapchain—making the HP Spectre stylus feel indistinguishable from native Windows Journal / OneNote!
   - On iPad Safari (where `navigator.ink` is absent), draw a transient 2-point predicted tip (`e.getPredictedEvents()`) on the wet layer that is overwritten on the next frame.
3. **1-Euro Adaptive Jitter Filter + Corner-Preserving Lift Refit:**
   - MPP 2.0 capacitive digitizers on Windows 2-in-1s exhibit slight diagonal slow-line wobble ("diagonal jitter"). Apply a **1-Euro Filter** (`minCutoff = 1.4 Hz`, `beta = 0.035`) during slow movement (eliminating MPP diagonal wave while introducing `<0.4ms` lag at fast writing speeds), followed by a bounded (`maxMove = 0.6pt`) corner-preserving Gaussian arc-length refit on `pointerup` (`turnAngle > 70°` pinned).
4. **Hardware Tail Eraser, Barrel Button & Strict Palm Rejection:**
   - **Stylus Buttons:** Automatically route `e.pointerType === 'pen'` with `(e.button === 5 || (e.buttons & 32) !== 0)` (MPP tail eraser) to `EraserTool`, and `(e.button === 2 || (e.buttons & 2) !== 0)` (barrel button) to configurable **Lasso** or **Precision Eraser** while held!
   - **Palm Rejection State Machine:**
     - Once a `pen` event has been observed in the session (`penMode = true`, overridable via a rectilinear status bar toggle on phones), `touch` pointers **never draw**: 1-finger touch pans, 2-finger touch pinch-zooms with velocity fling.
     - **Immediate Preemption:** If a resting palm triggers a 1-finger touch pan *before* the stylus tip comes within hover/contact range (`pointerdown` or `pointerenter` with `pointerType === 'pen'`), immediately cancel and roll back the uncommitted touch pan delta (`< 120ms` window) and lock out all `touch` events while `penIsDown() || (now - lastPenLiftTime < 260ms)`.
   - **iPadOS Safari / PWA Defenses:** Apply `touch-action: none; -webkit-user-select: none; -webkit-touch-callout: none;` on the canvas stage and register `{ passive: false }` `touchstart` `preventDefault()` on the canvas surface so iPadOS Apple Pencil "Scribble" and long-press magnifier loupes never steal stationary Hold-to-Snap dwells.

### 3.7 Supporting Elements: Lasso Actions, Markdown Boxes, Collapsible Sticky Notes, GIFs & Stickers

- **Lasso Tool & Rectilinear Action Bar:**
  - Broadphase `rbush.search(lassoBBox)` → narrowphase `pointInPolygon` / segment crossing selects strokes, shapes, text boxes, images, and stickers.
  - Renders a crisp `1px` dashed `#9E3B33` (Muji crimson) selection marquee with 8 square (`4×4px`, `border-radius: 1px`) resize handles and a rectilinear floating toolbar (`border-radius: 3px`, `#FAF9F6` fill, `1px solid #D6D1C7`, zero glassmorphism):
    `[ Recolor ] [ Copy ] [ Save Sticker ] [ Ask Gemini ✦ ] [ Delete ]`
  - **Send to Gemini:** Crops the lasso AABB across both the underlying `pdf.js` page and the selected ink layers into an offscreen `2x` PNG + extracts overlapping `pdf.js` text spans, passing multimodal context straight into the Quiet Gemini Side Drawer (*Transcribe Handwriting*, *Explain Formula/Diagram*, *Turn into Review Deck Flashcard*).
- **Collapsible Matte Sticky Notes:**
  - Stored as a scene element `{ type: 'sticky', pageId, x, y, w, h, collapsed: boolean, color: 'kraft' | 'sage' | 'blush' | 'stone', title: string, markdown: string }`.
  - **Expanded:** Matte paper card (`border-radius: 2px`, `1px` darker paper border, `3px` solid top tape strip, subtle `0 2px 6px rgba(35,33,30,0.08)` paper lift—no glossy blur), editable Markdown body, `[—]` collapse button in top-right corner.
  - **Collapsed:** Shrinks cleanly to a `28×28pt` rectilinear paper tab (`border-radius: 2px`) showing a crisp stationery note icon + optional 1-line label pill-free tag; hovering/tapping previews or expands in place without shifting underlying PDF ink!
- **Animated GIFs with Pause Toggle:**
  - Decode animated GIFs via **WebCodecs `ImageDecoder`** (`new ImageDecoder({ data, type: 'image/gif' })` in Chromium/Edge/WebView2/Safari 17.4+) with **`matt-way/gifuct-js` (MIT)** fallback.
  - Render animated GIF elements as lightweight viewport-culled `<canvas>` nodes in the DOM world overlay (so playing a 24fps GIF never forces re-compositing static ink tiles!), driven by a single shared scheduler when visible and `!element.gifPaused`.
  - Display a subtle rectilinear Muji `[⏸]` / `[▶]` corner badge (`border-radius: 2px`, `#23211E` / `#FAF9F6`) on hover/selection (and global *"Pause All GIFs"* quiet study toggle); `element.pausedFrame` is persisted and rasterized cleanly during `pdf-lib` PDF export.
- **Personal Sticker Drawer:**
  - Lasso → *Save Sticker* serializes either a **Vector Stroke-Group Sticker** (normalized local coordinates + original pen styles, infinitely scalable and recolorable!) or a **Cropped Media/GIF Sticker** into IndexedDB + cross-device sync, surfaced in a collapsible rectilinear side tray with tag tabs (*Diagrams*, *Stamps*, *Labels*, *GIFs*).

---

## 4. Concrete Architectural Recommendation

### 4.1 Decision Matrix: Option A vs Option B vs Option C

| Evaluation Dimension | Option A: Adapt a Complete OSS App (`brainotes`, `rnote`, `saber`, `AFFiNE`) | Option B: Fork / Embed Excalidraw (`@excalidraw/excalidraw` + `@excalidraw/element`) | **Option C (RECOMMENDED): Custom CiaNotes Canvas Engine (`@cianotes/canvas-engine`) + Permissive Micro-Libs** |
| :--- | :--- | :--- | :--- |
| **License & Commercial Safety** | `rnote`/`saber`/`FineNotes`/`Butterfly` are **GPL/AGPL** (blocked); `AFFiNE` carries massive block-editor complexity; `brainotes` is Svelte-coupled & single-user local-only. | MIT (safe), **but** forking 100k+ LOC of Excalidraw creates permanent upstream maintenance debt. | **100% Permissive (MIT / CC0 / Apache-2.0)** across every runtime dependency; ~4,500 LOC clean, owned TypeScript engine. |
| **Strict Muji Anti-Slop UI** | Requires ripping out Flutter/GTK/Svelte or BlockSuite UI chrome. | Requires fighting `LayerUI.tsx`, `Island.scss` pill toolbars, Jotai atoms, and `@excalidraw/sloppy`. | **Native from line 1:** Zero pill chrome; pure rectilinear `2–4px` Muji stationery UI & Comfy Night Desk theme. |
| **Fixed Physical Pages (v1) + Infinite Whiteboard (v1.x)** | `brainotes` & `rnote` prove the dual model, but aren't React/multi-user synced. | Poor fit: single infinite plane; no multi-page vertical stack or per-page mixed templates. | **First-class Unified World-Coordinate Camera:** Seamless paginated A4/B5/A5/Slide sheets today + `infinite-whiteboard` mode switch tomorrow. |
| **Textured Brushes (Gel, Fountain, Tilt Graphite, Multiply Highlighter)** | Canvas2D-only in `brainotes`/`AFFiNE`; no tilt-sensitive world-UV WebGL2 graphite. | Flat untextured Canvas2D fills only; no `multiply` PDF highlighter sandwich. | **Best-in-Class:** Hybrid `perfect-freehand` + `twgl.js` WebGL2 world-UV graphite/fountain shaders + `OffscreenCanvas` `multiply` highlighter over `pdf.js`. |
| **Precision Split Eraser + Magic Scribble-to-Erase + Hold-to-Snap + GIF Pause** | Partial coverage only; no GIF pause or tables or Gemini lasso crop. | Whole-stroke eraser only; GIFs frozen on Frame 0; no scribble-to-erase; no collapsible stickies. | **100% Feature Match:** Binary-search `cutStroke()` split eraser, 6-gate Scribble-to-Erase, moment+RDP Hold-to-Snap, structured Muji Tables, WebCodecs/`gifuct-js` GIF toggle. |
| **HP Spectre Win11 Stylus + iPad Performance** | `brainotes` proves `pointerrawupdate` + `navigator.ink` works brilliantly in TS. | No `navigator.ink` presenter, no R-tree spatial index, no tile cache for 5,000+ ink strokes. | **120Hz Native Feel:** `pointerrawupdate` + `navigator.ink` + 1-Euro filter + `rbush` R-tree + pooled dirty tile cache. |

### 4.2 Recommended Blueprint for `@cianotes/canvas-engine`

```mermaid
flowchart TD
    subgraph Input["Cross-Device Input & Gesture Layer"]
        PE["PointerEvent + pointerrawupdate + getCoalescedEvents()"]
        PR["Palm Rejection + MPP Tail Eraser / Barrel Button Router"]
        INK["navigator.ink Delegated Trail (Win11 WebView2/Edge) + 1-Euro Filter"]
        GEST["Gesture Classifiers: 6-Gate Scribble-to-Erase & 380ms Hold-to-Snap"]
        PE --> PR --> INK --> GEST
    end

    subgraph Scene["Unified Scene Graph & Spatial Store (CRDT / Sync Ready)"]
        DOC["Notebook Layout: Paginated Sheets (A4/B5/A5/Slide) OR Infinite Whiteboard"]
        ELEM["Immutable Elements (version, versionNonce, FractionalIndex, pageId)"]
        RTREE["Per-Page / World RBush 2D R-Tree Index (Hit-Test, Lasso, Split Eraser)"]
        DOC --> ELEM --> RTREE
    end

    subgraph Render["6-Layer Hybrid Compositor Stack (Muji Light & Comfy Night Desk)"]
        L1["1. Paper & Template Canvas2D (Warm #FAF9F6, Grain, Pixel-Snapped Rules / Pattern Dots)"]
        L2["2. PDF.js & Static Raster Underlay (Tiled High-DPI Vector Zoom)"]
        L3["3. Chisel Highlighter OffscreenCanvas -> Composited via multiply Blend"]
        L4["4. Committed Ink Tile Cache (twgl.js WebGL2 World-UV Graphite/Fountain/Gel -> Pooled 2D Tiles)"]
        L5["5. Wet Active Stroke Canvas (WebGL2 Live Ribbon/Shader)"]
        L6["6. CSS-Matrix World DOM Overlay (Markdown Boxes, Collapsible Matte Stickies, Tables, GIFs w/ Pause)"]
        L1 --> L2 --> L3 --> L4 --> L5 --> L6
    end

    GEST --> Scene --> Render
```

#### Core Scene Schema Contract (Supports Both Fixed Pages & Future Infinite Canvas)
```ts
export type PageLayoutMode = 'paginated-vertical' | 'paginated-horizontal' | 'infinite-whiteboard';

export type PaperSizePreset = 'A4' | 'B5' | 'A5' | 'SLIDE_16_9' | 'SLIDE_4_3' | 'CUSTOM' | 'INFINITE';
export type PaperTemplate = 'blank' | 'dot-grid' | 'square-grid' | 'ruled' | 'cornell' | 'study-planner';

export interface NotebookPage {
  id: string;
  index: FractionalIndex;           // Reorderable / interleavable between PDF slides
  sizePreset: PaperSizePreset;
  widthPt: number;                  // e.g. 595.28 for A4; ignored when sizePreset === 'INFINITE'
  heightPt: number;                 // e.g. 841.89 for A4; ignored when sizePreset === 'INFINITE'
  rotation: 0 | 90 | 180 | 270;
  template: PaperTemplate;
  paperTone: 'muji-cream' | 'muji-white' | 'kraft' | 'night-desk';
  grainIntensity: number;           // 0..1 world-locked paper fiber heightmap strength
  pdfSource?: { assetId: string; pdfPageNumber: number; intrinsicWidthPt: number; intrinsicHeightPt: number };
}

export interface BaseCanvasElement {
  id: string;
  pageId: string;                   // Anchors to a physical sheet OR an infinite-whiteboard page tab
  index: FractionalIndex;           // Conflict-free z-ordering within layer
  layer: 'underlay-media' | 'highlighter' | 'ink-and-shapes' | 'dom-overlay';
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  version: number;                  // Excalidraw-pattern optimistic sync counter
  versionNonce: number;
  isDeleted: boolean;
  locked: boolean;
  parentId?: string | null;         // e.g. group ink annotation to a TableElement or StickyNote
}

export interface InkStrokeElement extends BaseCanvasElement {
  type: 'stroke';
  brush: 'muji-gel' | 'fountain' | 'graphite-pencil' | 'chisel-highlighter';
  color: string;
  sizePt: number;                   // 0.38mm = 1.08pt, 0.5mm = 1.42pt, 0.7mm = 1.98pt
  nibAngleRad?: number;             // For chisel highlighter & fountain nib
  /** Packed Float32Array stride 5: [dx, dy, pressure, tiltMag, tiltAzimuth] in page-local pts */
  samples: Float32Array;
  capStart: boolean;                // false on sliced ends produced by Precision Split Eraser
  capEnd: boolean;
}
```

### 4.3 Explicit Resolution of Canvas Integration Seams (`SEAM-01`–`SEAM-04`, `SEAM-06`–`SEAM-09`)

To guarantee seamless synthesis with `00-requirements-rubric.md` and `02-oss-pdf-sync-and-integrations.md`:

- **`SEAM-01` (Unified Bounded-Page, Two-Page Spread & Infinite-Page Coordinates):**
  - All elements store `SurfaceLocal` coordinates in **canonical PDF points (`1pt = 1/72 in`)**, giving a 1:1 zero-drift match with `pdf.js` viewports and `@cantoo/pdf-lib` export coordinates.
  - A pure layout function `computeSurfaceRects(pages, viewMode)` maps each `NotebookPage` into `World` coordinates:
    - `ContinuousVertical`: stacked centered on `x = 0` with `24pt` vertical gap (supports heterogeneous page widths, e.g., Landscape 16:9 slide above Portrait A4 Cornell page).
    - `SinglePage` / `TwoPageSpread`: positions 1 or 2 adjacent pages side-by-side (`x = -w_L - 8pt` and `x = +8pt`) with horizontal swipe/PageDown stepping.
    - `InfinitePage` (`sizePreset: 'INFINITE'`, `bounds: null`): `SurfaceLocal === World`, `clampCamera` disabled, template pattern tiled across current viewport frustum, and the per-surface `RBush` handles unbounded coordinates natively without chunk rewrites.
- **`SEAM-02` (Highlighter `multiply` & Comfy Night Desk Non-Destructive Ink Mapping):**
  - Canonical daytime hex colors (e.g., `#23211E` Muji sumi charcoal) are stored immutably in `InkStrokeElement.color`.
  - In **Comfy Night Desk** (`#22201D` Warm Espresso / `#1E2022` Dark Slate paper), a display-time LUT maps low-luminance neutrals (`L < 0.18`, low chroma) to warm bone chalk (`#E6E1D6`) while keeping chromatic inks (crimson, forest pine, ochre, blue-black) shifted +22% lightness in OKLCH so they remain legible without mutating saved data or daytime PDF exports.
  - For bright white PDF slides at night, users get a 1-click *"Daylight Paper Preview"* toggle alongside *"Smart Dark Slide Filter"* (CSS/Canvas luminance-invert + hue-rotate `invert(0.88) hue-rotate(180deg)` applied ONLY to the `pdf.js` underlay, with highlighter rendered in `source-over` at `0.26` alpha in Night mode and `multiply` at `0.38` alpha in Daylight/Export mode).
- **`SEAM-03` (120Hz Wet Ink → Tile Baking → `@cantoo/pdf-lib` Flattened Export):**
  - During `pointerdown..move`, samples stream through the 1-Euro filter into the WebGL2 Wet Canvas (+ `navigator.ink` OS trail). On `pointerup`, corner-preserving `refit()` runs, the element commits to the page doc + `RBush`, and only overlapping `512×512` device-pixel tiles are marked dirty and re-baked asynchronously when `!penBusy(180)`.
  - **PDF Export Serialization:** Muji Gel, Fountain Pen, and Chisel Highlighter `perfect-freehand` / chisel outlines export as **pure vector cubic/quadratic PDF paths** (`drawSvgPath` in `@cantoo/pdf-lib`, with PDF `/Multiply` ExtGState blend mode on highlighter paths!). **Graphite Pencil** strokes (whose paper-tooth grain lives in the WebGL2 world-UV shader) are batch-rendered per page (or per stroke AABB) via an offscreen WebGL2 FBO at **`300 DPI`** with transparent alpha and embedded as a crisp lossless alpha-PNG layer over the vector page so exported PDFs preserve authentic Muji graphite grain!
- **`SEAM-04` (Markdown Baseline Snap & Hybrid Collapsible Sticky Notes `SEAM-07`):**
  - **Ruled/Grid Baseline Snap (`R-CANVAS-04`):** When placing or dragging a `MarkdownTextBox` on `ruled`, `square-grid`, or `cornell` paper (`spacingPt`), setting `snapToLines: true` quantizes `y` to `marginTopPt + Math.round((y - marginTopPt) / spacingPt) * spacingPt` and locks CSS `line-height: ${spacingPt}pt` so typed Markdown and KaTeX baselines sit directly on the physical Muji rules.
  - **Hybrid Markdown + Local-Ink Collapsible Sticky Notes (`R-CANVAS-06`, `SEAM-07`):** `StickyNoteElement` acts as a bounded sub-surface (`bounds: [0, 0, w, h]`). Child ink strokes drawn while targeting an expanded sticky store `parentId: sticky.id` and sticky-local coordinates. When `collapsed: true`, both the sticky's Markdown body and any strokes with `parentId === sticky.id` hide behind the `26×26pt` rectilinear paper tab (zero page-layout reflow). During PDF export, an export option lets the user either render stickies expanded in place or render collapsed tabs + an appended *"Sticky Note Callouts"* margin/appendix sheet.
- **`SEAM-08` & `SEAM-09` (GIF Focus Pause & Multi-Touch Undo/Redo Disambiguation):**
  - A workspace-level `focusPauseGifs: boolean` atom freezes the shared GIF frame scheduler globally with 1 click; PDF export always composites `pausedFrame ?? 0`.
  - **2-Finger Tap Undo / 3-Finger Tap Redo (`R-PROD-04`):** Touch gesture recognizer buffers touch-down centroids for `90ms` before starting camera pan/pinch unless displacement exceeds `10 CSS px`. If 2 (or 3) fingers touch down and all lift within `220ms` with `< 10 CSS px` travel and `!penIsDown()`, trigger `undo()` (or `redo()`) cleanly with zero camera jump.

---

## 5. Security & License Audit Manifest for `@sec-auditor`

Every candidate repository and package evaluated in this report is categorized below with exact GitHub `owner/repo`, SPDX license, star count, and `pushedAt` date (verified `2026-12-10`) for security, supply-chain, and license auditing:

### A. Recommended Direct Runtime Dependencies to Audit (100% Permissive)

| `owner/repo` (npm package) | License | Stars | Last Pushed | Proposed Usage in CiaNotes |
| :--- | :--- | ---: | :--- | :--- |
| `steveruizok/perfect-freehand` (`perfect-freehand`) | MIT | 5,879 | `2026-04-13` | Core variable-width stroke outline math for Muji Gel & Fountain Pen. Zero dependencies. |
| `mourner/rbush` (`rbush`) | MIT | 2,792 | `2026-11-26` | High-speed 2D R-tree spatial index for 120Hz eraser hit-testing, Scribble-to-Erase target lookup, Lasso, and viewport culling. |
| `greggman/twgl.js` (`twgl.js`) | MIT | 3,040 | `2026-12-01` | Tiny (~9 KB gzip), zero-dependency WebGL2 boilerplate helper for world-UV Graphite Pencil paper-grain & Fountain Pen shaders. |
| `rocicorp/fractional-indexing` (`fractional-indexing`) | CC0-1.0 | 605 | `2026-08-26` | Conflict-free lexicographical z-index & page-interleaving ordering strings for offline CRDT sync (also packaged as `@excalidraw/fractional-indexing`). |
| `matt-way/gifuct-js` (`gifuct-js`) | MIT | 519 | `2024-11-12` | Pure JS animated GIF frame parser/decoder fallback alongside native browser WebCodecs `ImageDecoder` for pauseable GIFs. |
| `ai/nanoid` (`nanoid`) | MIT | 27,150 | `2026-11-25` | Compact collision-resistant element, stroke, sticker, and page IDs. |
| `markedjs/marked` (`marked`) | MIT | 37,355 | `2026-12-10` | Fast Markdown parser for on-canvas Markdown Text Boxes, Collapsible Matte Sticky Notes, and Table cells. |
| `cure53/DOMPurify` (`dompurify`) | Apache-2.0 / MPL-2.0 | 17,581 | `2026-12-08` | Mandatory XSS sanitization for rendered Markdown / pasted HTML / SVG stickers inside the DOM world overlay. |
| `KaTeX/KaTeX` (`katex`) | MIT | 20,597 | `2026-12-10` | Fast client-side math typesetting inside study Markdown Text Boxes and Tables. |

### B. Permissive MIT Repositories Audited for Selective Math / Architectural Replication (Optional Vendor or Reference)

| `owner/repo` | License | Stars | Last Pushed | Scope of Use |
| :--- | :--- | ---: | :--- | :--- |
| `excalidraw/excalidraw` (`packages/math`, `packages/laser-pointer`, `packages/element/src/convertToShape.ts`, `packages/history`) | MIT (`CC0-1.0` fractional-indexing) | 137,193 | `2026-12-10` | Reuse or vendor zero-dep `@excalidraw/math` (PCA, curves, polygons) & `@excalidraw/laser-pointer`; replicate `version`/`versionNonce` schema, delta history, and moment-based shape classification. **Do NOT install `@excalidraw/excalidraw` or `@excalidraw/sloppy`.** |
| `swimmingbrain/brainotes` (`src/lib/engine/*`) | MIT | 92 | `2026-10-13` | Clean-room MIT TypeScript reference for dirty `OffscreenCanvas` tile caching, 1-Euro filter + corner-preserving `refit()`, binary-search `cutStroke()` partial eraser, `OffscreenCanvas` `multiply` highlighter sandwich, and `navigator.ink` trail presenter. |
| `personalizedrefrigerator/js-draw` | MIT | 304 | `2026-03-31` | MIT TypeScript reference for `navigator.ink` presenter lifecycle and partial/full eraser command batching. |
| `pixijs/pixijs` (`pixi.js`) | MIT | 49,064 | `2026-12-01` | Evaluated as full WebGL2 scene engine alternative; **not recommended** over lean `twgl.js` (~9 KB vs ~140 KB gzip), though license is permissive MIT. |
| `toeverything/AFFiNE` (`blocksuite/affine/gfx`) | MIT (gfx frontend) / MPL-2.0 (`toeverything/blocksuite`) | 82,700 / 6,121 | `2026-12-10` | Reference only for unreliable-stylus pressure fallback (`_pressureSupportedPointerIds`) and iOS Safari low-zoom canvas memory throttling. Do not pull monorepo packages. |
| `plait-board/drawnix` / `worktile/plait` | MIT | 15,165 / 707 | `2026-12-09` / `2026-12-10` | Reference only for whiteboard tool plugin separation. |
| `mbrlabs/Lorien` | MIT | 6,914 | `2025-09-22` | Reference only (Godot/GDScript) for infinite-canvas stroke culling. |
| `rough-stuff/rough` (`roughjs`) | MIT | 21,596 | `2024-07-28` | **Explicitly excluded** (sketchy cartoon lines violate Muji Anti-Slop aesthetic). |

### C. Copyleft & Proprietary Repositories — Strictly Reference-Only / Excluded (ZERO Code Import)

| `owner/repo` | License | Stars | Last Pushed | Restriction & Enforcement Rule |
| :--- | :--- | ---: | :--- | :--- |
| `tldraw/tldraw` | **Custom Proprietary ("tldraw license")** | 51,804 | `2026-12-09` | **BANNED FROM DEPENDENCIES:** Prohibits production deployment without paid commercial License Key; embeds watermark & telemetry enforcement. |
| `xournalpp/xournalpp` | **GPL-2.0** | 15,800 | `2026-12-10` | Copyleft C++ app — high-level UX reference only; zero code reuse. |
| `flxzt/rnote` | **GPL-3.0** | 11,961 | `2026-12-09` | Copyleft Rust app — conceptual layout/brush reference only; zero code reuse. |
| `saber-notes/saber` | **GPL-3.0** | 5,147 | `2026-12-09` | Copyleft Flutter app — conceptual study UX & FBM noise insight only; zero code reuse. |
| `LinwoodDev/Butterfly` | **AGPL-3.0** | 2,144 | `2026-12-08` | Strong network copyleft Flutter app — UX reference only; zero code reuse. |
| `zsviczian/obsidian-excalidraw-plugin` | **AGPL-3.0** | 7,946 | `2026-12-09` | Strong copyleft Obsidian plugin — proves Excalidraw UI override fragility; zero code reuse. |
| `Joost-8/FineNotes` | **GPL-3.0** | 83 | `2026-12-10` | Copyleft TS Obsidian plugin — UX & iPadOS Safari input quirk reference only; zero code reuse. |
| `dominiksta/wournal` | **LGPL-2.1** | 77 | `2026-07-14` | Maintenance-mode LGPL app — excluded. |
