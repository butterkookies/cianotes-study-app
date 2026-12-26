# CiaNotes (`cianotes-study-app`) — Agent Guardrails

**Product:** Offline-first, multi-user academic study app (handwriting, typing, PDF annotation, active-recall Review Deck) targeting HP Spectre Windows 11 2-in-1 (primary), iPad/Android tablets, and phones via Web PWA + Tauri v2 desktop.

**Source of Truth:**
- Master blueprint & §5.2 phased matrix: `cianotes-plan/04-cianotes-master-plan.md`
- Active phase status & handoffs: `.agents/PHASE_TRACKER.md`
- Master workflow skill: `.agents/skills/cianotes-study-workflow/SKILL.md`

## 1. Strict Anti-Slop UI Laws (Machine-Enforced)
- Rectilinear geometry only: `0px` on docked bars/sheets, `2px–4px` max on buttons/cards/inputs.
- Banned: `rounded-full`, `9999px`, `border-radius: 50%` (except explicit `4px–8px` ink-width preview dots marked with `cia-allow-ink-dot`).
- Banned: `backdrop-filter: blur(...)` / `backdrop-blur` glassmorphism, neon/saturated gradients, glow shadows, and surviving OSS floating pill chrome.
- Banned: AI sparkle glyphs (`U+2728`, `U+2726`, `U+2727`, `U+1FA84`) and `Sparkles`/`WandSparkles` icons. Use plain labels: `AI Study`, `Transcribe`, `Explain`.
- Palette: Muji Stationery Desk light (`#F4F1EA` / `#FAF9F6` / `#DFDBD2` / `#23211E` / `#9E3B33`) and Comfy Night Desk dark (`#171614` / `#201E1B` / `#E6E2D8`).

## 2. Security, License & CVE Guardrails (Non-Negotiable)
- **Permissive OSS only:** `MIT`, `Apache-2.0`, `CC0-1.0`. Zero banned/copyleft/proprietary packages (`tldraw`, `@excalidraw/excalidraw`, `roughjs`, `mupdf`, `pdf-lib`, `react-pdf`, `y-indexeddb`, `tauri-plugin-shell`, `@google/generative-ai`, `@better-auth/electron`, `@better-auth/sso`, etc.).
- **CVE minimum floors:** Preserve exact minimum/max-major pins enforced by `scripts/ci-security-gates.ts` and `pnpm-workspace.yaml` (`overrides`) (`pdfjs-dist >= 6.5.438`, `@cantoo/pdf-lib >= 2.11.0`, `nanoid >= 5.1.11`, `marked >= 18.4.1`, `dompurify >= 3.5.1`, `katex >= 0.19.1`, `hono >= 5.0.1`, `better-auth >= 1.7.30` `< 1.8.0`, `drizzle-orm >= 0.45.4` `< 1.0.0`, `vite >= 8.4.2`, `yjs >= 13.6.27` `< 14.0.0`, `@google/genai >= 3.9.0`).
- **Tenant isolation:** Postgres `FORCE ROW LEVEL SECURITY` via `withTenantContext` (`set_config(..., true)`), canonical Yjs room keys `u:{userId}:nb:{notebookId}:(meta|p:{pageId})`, and per-user `Dexie`/OPFS partitions.
- **Asset & renderer hardening:** Raw `image/svg+xml` uploads banned; `pdfjs-dist` hardcodes `isEvalSupported: false`, `enableXfa: false`, `AnnotationMode.DISABLE`; `@cantoo/pdf-lib` runs in client `pdf-export.worker.ts` ONLY (never `apps/api`); `@google/genai` runs in server `apps/api` ONLY (never `apps/web`); Markdown/KaTeX passes `marked` -> `katex({ trust: false })` -> `DOMPurify({ IN_PLACE: false })`; CSP prohibits `'unsafe-eval'`; zero secret `VITE_*` env vars.

## 3. Verification & Git Gate
- Never commit directly to `main`. Work on scoped feature branches (`feat/phase-X-...`, `fix/...`).
- Must pass `pnpm verify` (`pnpm check:gates && pnpm typecheck && pnpm test && pnpm build`) before opening a PR.
- Open PRs via `gh pr create` and watch GitHub Actions pass (`gh run watch --exit-status`) before reporting done.

## 4. Token Budgeting
- Delegate broad plan or codebase searches to `research` (`Model: "flash"`) and web UI smoke checks to `browser` (`Model: "flash"`).
- Keep sessions scoped to one phase or lane, and record progress in `.agents/PHASE_TRACKER.md`.
