# CiaNotes — Phase & Wave Tracker

Tracks progress against `cianotes-plan/04-cianotes-master-plan.md` §5.2 (Non-Overlapping Build-Swarm File Ownership Matrix).

## Milestone Status

| Phase & Wave | Worker Role | Exclusive Directory / File Ownership | Status | Branch / PR | Verification Gate |
| :--- | :--- | :--- | :---: | :--- | :--- |
| **Phase 0: Foundation & Contract Freeze** | `foundation-lead` | `/package.json`, `/pnpm-workspace.yaml`, `/turbo.json`, `/tsconfig.base.json`, `/.gitignore`, `/scripts/*`, `/packages/shared-types/**`, `/THIRD_PARTY_NOTICES.md`, `/AGENTS.md`, `/.agents/**`, `/.github/workflows/ci.yml` | `DONE (Merged — PR #1)` | `main` (`bf316d9`) | `pnpm verify` + GitHub Actions CI |
| **Phase 1 (Wave A — Lane 1)** | `ui-stationery` | `/packages/design-system/**`, `/apps/web/src/features/dashboard/**`, `/apps/web/src/features/cover-studio/**`, `/apps/web/src/features/page-overview/**` | `DONE (Merged — PR #2)` | `main` (`0427ee4`) | `pnpm verify` + Browser UI check |
| **Phase 1 (Wave A — Lane 2)** | `canvas-ink` | `/packages/canvas-engine/**` | `DONE (Merged — PR #2)` | `main` (`0427ee4`) | `pnpm verify` + InfinitePage & gesture unit tests |
| **Phase 1 (Wave A — Lane 3)** | `pdf-worker` | `/packages/pdf-engine/**`, `/apps/web/public/assets/pdfjs/**` | `DONE (Merged — PR #2)` | `main` (`0427ee4`) | `pnpm verify` + PDF security/worker tests |
| **Phase 1 (Wave A — Lane 4)** | `backend-sync` | `/apps/api/src/{index.ts,db,auth,sync,assets}/**`, `/packages/sync-client/**` | `DONE (Merged — PR #2)` | `main` (`0427ee4`) | `pnpm verify` + RLS & codec tests |
| **Phase 2 (Wave B — Lane 1)** | `study-workspace` | `/apps/web/src/{app,features/workspace,features/stickers,features/review-deck}/**` | `DONE (PR Pending Review)` | `feat/phase-2-wave-b` | `pnpm verify` + Browser UI check |
| **Phase 2 (Wave B — Lane 2)** | `integrations-ai` | `/apps/api/src/{routes/google,routes/ai,services}/**`, `/apps/web/src/features/{integrations,gemini-drawer}/**` | `DONE (PR Pending Review)` | `feat/phase-2-wave-b` | `pnpm verify` + Integration/proxy tests |
| **Phase 3 (Wave C — Packaging & Security QA)** | `packaging-qa` | `/apps/desktop/src-tauri/**`, `/apps/web/vite.config.ts`, `/e2e/**` | `PENDING` | — | `pnpm verify` + E2E + CSP & Tauri audit |

## Session Handoff Log

- **2026-12-26 (Phase 0 merged — PR #1):** Squash-merged PR #1 (`bf316d9`) to `main`.
- **2026-12-26 (Phase 1 Wave A merged — PR #2):** Squash-merged PR #2 (`0427ee4`) to `main` after clean-room `pnpm verify` (`94/94` tests) and GitHub Actions green.
- **2026-12-26 (Phase 2 Wave B complete — pending PR #3 merge):** Added `@google/genai@^3.12.0` (server-only in `apps/api`) and workspace deps in `apps/web`, fixed `/favicon.ico` 404, added slot props to `PageOverviewGrid`, and completed both parallel lanes (`study-workspace` + `integrations-ai`). Wired `GeminiStudyDrawer` and `GoogleIntegrationsModal` into `CiaNotesApp` / `main.tsx`. Browser smoke check caught and we fixed right-edge `position: fixed` docking on `GeminiStudyDrawer` (`{ x: 940, y: 0, width: 340, height: 712 }`) and doubled `/CiaNotes/` Drive path prefix (plus `403` demo fallback). Verified clean-room `pnpm verify` (`6/6` gates, `7/7` builds, `0` TS errors, `119/119` tests). **Next:** Once PR #3 merges to `main`, Phase 3 Wave C (`packaging-qa`: Vite PWA precache, Tauri v2 desktop shell + locked capabilities, cross-tenant RLS/bomb/XSS E2E) is unblocked.
