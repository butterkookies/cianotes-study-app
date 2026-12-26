# Third-Party Notices & Open-Source Attribution Manifest

CiaNotes (`cianotes-study-app`) permits **100% permissive OSI-licensed dependencies (`MIT`, `Apache-2.0`, `CC0-1.0`)**. Proprietary watermarked SDKs, Fair-Source mixed repositories, and viral copyleft (`AGPL`, `GPL`, `LGPL`) packages are prohibited and blocked by `scripts/ci-security-gates.ts`.

## Approved Bill of Materials (Master Plan §2.1)

| Package | Minimum Version | License | Upstream Repository | Role |
| :--- | :--- | :---: | :--- | :--- |
| `zod` | `>=3.24.0` (`^4.6.7` installed) | `MIT` | `colinhacks/zod` | Runtime schema validation across shared contracts, REST, WS, and AI JSON |
| `perfect-freehand` | `>=1.2.3` | `MIT` | `steveruizok/perfect-freehand` | Variable-width Muji Gel & Fountain Pen stroke outlines |
| `rbush` | `>=4.0.1` | `MIT` | `mourner/rbush` | 2D R-tree spatial index for hit-testing, Lasso, and culling |
| `twgl.js` | `>=5.5.4` | `MIT` | `greggman/twgl.js` | Shared WebGL2 helper for world-UV graphite & fountain shaders |
| `fractional-indexing` | `>=3.2.0` | `CC0-1.0` | `rocicorp/fractional-indexing` | Conflict-free lexicographical z-index and page order keys |
| `@excalidraw/math` | `>=0.18.0` | `MIT` | `excalidraw/excalidraw` | Zero-dep 2D vector, segment, polygon, and PCA math |
| `@excalidraw/laser-pointer` | `>=1.3.1` | `MIT` | `excalidraw/excalidraw` | Decaying laser pointer trail |
| `gifuct-js` | `>=2.1.2` | `MIT` | `matt-way/gifuct-js` | GIF frame decoder fallback alongside WebCodecs `ImageDecoder` |
| `nanoid` | `>=5.1.11` | `MIT` | `ai/nanoid` | Non-secret element/page IDs (`CVE-2026-73086` floor) |
| `marked` | `>=18.4.1` | `MIT` | `markedjs/marked` | Markdown parser (`CVE-2026-41680` floor) |
| `dompurify` | `>=3.5.1` | `Apache-2.0` (elected) | `cure53/DOMPurify` | Mandatory HTML sanitization (`CVE-2026-144292` floor) |
| `katex` | `>=0.19.1` | `MIT` | `KaTeX/KaTeX` | Math typesetting (`trust: false`, `CVE-2026-103923` floor) |
| `pdfjs-dist` | `>=6.5.438` | `Apache-2.0` | `mozilla/pdf.js` | Hardened PDF rendering (`CVE-2024-4367` & `CVE-2026-16633` floor) |
| `@cantoo/pdf-lib` | `>=2.11.0` | `MIT` | `cantoo-scribe/pdf-lib` | Client-worker flattened PDF export (`CWE-409` isolated) |
| `fontkit` | `>=2.0.4` | `MIT` | `foliojs/fontkit` | Trusted bundled font subsetting in export worker |
| `yjs` / `y-protocols` / `lib0` | `>=13.6.27` (`<14.0.0`) / `>=1.0.6` / `>=0.2.99` | `MIT` | `yjs/yjs`, `dmonad/lib0` | Sharded CRDT & binary stroke encoding |
| `dexie` / `dexie-react-hooks` | `>=4.4.7` / `>=4.2.0` | `Apache-2.0` | `dexie/Dexie.js` | Per-user IndexedDB local store |
| `@hocuspocus/server` / `provider` | `>=2.15.0` | `MIT` | `ueberdosis/hocuspocus` | Multiplexed authenticated Yjs WebSocket sync |
| `hono` / `@hono/node-server` | `>=5.0.1` | `MIT` | `honojs/hono` | Backend API runtime |
| `better-auth` | `>=1.7.30` (`<1.8.0`) | `MIT` | `better-auth/better-auth` | Hardened Argon2id + Google OIDC authentication |
| `drizzle-orm` / `pg` | `>=0.45.4` (`<1.0.0`) / `>=8.16.0` | `Apache-2.0` / `MIT` | `drizzle-team/drizzle-orm`, `brianc/node-postgres` | Parameterized Postgres + RLS transactions |
| `@aws-sdk/client-s3` / `s3-request-presigner` | `^3.x` | `Apache-2.0` | `aws/aws-sdk-js-v3` | Private R2/S3 short-lived presigned URLs |
| `@google/genai` | `>=3.9.0` | `Apache-2.0` | `googleapis/js-genai` | Server-only Gemini API proxy |
| `vite` / `vite-plugin-pwa` | `>=8.4.2` / `>=1.1.0` | `MIT` | `vitejs/vite`, `vite-pwa/vite-plugin-pwa` | Web app bundler & offline PWA service worker |
| `tauri` / `@tauri-apps/cli` | `>=2.11.6` / `>=2.13.0` | `Apache-2.0 OR MIT` | `tauri-apps/tauri` | Desktop shell (zero `tauri-plugin-shell`) |

## Clean-Room MIT Algorithmic Pattern Attributions (Master Plan §2.2)

Attribution placeholders preserved for upcoming Phase 1 implementation in `@cianotes/canvas-engine`:

- **`excalidraw/excalidraw` (`MIT`):** Copyright (c) Excalidraw contributors — 64-point statistical-moment shape classifier features (`convertToShape.ts`), optimistic `version`/`versionNonce`/`isDeleted` element reconciliation fields, and property-delta local Undo/Redo stack patterns. *(Note: monolithic `@excalidraw/excalidraw` UI and `@excalidraw/sloppy`/`roughjs` are strictly excluded.)*
- **`swimmingbrain/brainotes` (`MIT`):** Copyright (c) brainotes contributors — 1-Euro adaptive digitizer filter, corner-preserving Gaussian lift `refit()`, 14-iteration binary-search centerline `cutStroke()` partial-stroke splitter, and isolated `OffscreenCanvas` highlighter pooling pattern.
- **`personalizedrefrigerator/js-draw` (`MIT`):** Copyright (c) js-draw contributors — `navigator.ink.requestPresenter()` delegated OS trail lifecycle pattern.
