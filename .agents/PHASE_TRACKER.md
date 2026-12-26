# CiaNotes — Phase & Wave Tracker

Tracks progress against `cianotes-plan/04-cianotes-master-plan.md` §5.2 (Non-Overlapping Build-Swarm File Ownership Matrix).

## Milestone Status

| Phase & Wave | Worker Role | Exclusive Directory / File Ownership | Status | Branch / PR | Verification Gate |
| :--- | :--- | :--- | :---: | :--- | :--- |
| **Phase 0: Foundation & Contract Freeze** | `foundation-lead` | `/package.json`, `/pnpm-workspace.yaml`, `/turbo.json`, `/tsconfig.base.json`, `/.gitignore`, `/scripts/*`, `/packages/shared-types/**`, `/THIRD_PARTY_NOTICES.md`, `/AGENTS.md`, `/.agents/**`, `/.github/workflows/ci.yml` | `DONE (PR Pending Review)` | `feat/phase-0-foundation` | `pnpm verify` + GitHub Actions CI |
| **Phase 1 (Wave A — Lane 1)** | `ui-stationery` | `/packages/design-system/**`, `/apps/web/src/features/dashboard/**`, `/apps/web/src/features/cover-studio/**`, `/apps/web/src/features/page-overview/**` | `PENDING` | — | `pnpm verify` + Browser UI check |
| **Phase 1 (Wave A — Lane 2)** | `canvas-ink` | `/packages/canvas-engine/**` | `PENDING` | — | `pnpm verify` + InfinitePage & gesture unit tests |
| **Phase 1 (Wave A — Lane 3)** | `pdf-worker` | `/packages/pdf-engine/**`, `/apps/web/public/assets/pdfjs/**` | `PENDING` | — | `pnpm verify` + PDF security/worker tests |
| **Phase 1 (Wave A — Lane 4)** | `backend-sync` | `/apps/api/src/{index.ts,db,auth,sync,assets}/**`, `/packages/sync-client/**` | `PENDING` | — | `pnpm verify` + RLS & codec tests |
| **Phase 2 (Wave B — Lane 1)** | `study-workspace` | `/apps/web/src/{app,features/workspace,features/stickers,features/review-deck}/**` | `PENDING` | — | `pnpm verify` + Browser UI check |
| **Phase 2 (Wave B — Lane 2)** | `integrations-ai` | `/apps/api/src/{routes/google,routes/ai,services}/**`, `/apps/web/src/features/{integrations,gemini-drawer}/**` | `PENDING` | — | `pnpm verify` + Integration/proxy tests |
| **Phase 3 (Wave C — Packaging & Security QA)** | `packaging-qa` | `/apps/desktop/src-tauri/**`, `/apps/web/vite.config.ts`, `/e2e/**` | `PENDING` | — | `pnpm verify` + E2E + CSP & Tauri audit |

## Session Handoff Log

- **2026-12-26 (Phase 0 complete — pending PR merge):** Scaffolded `cianotes-study-workflow` skill, `AGENTS.md`, `.agents/PHASE_TRACKER.md`, `.github/workflows/ci.yml`, `THIRD_PARTY_NOTICES.md`, root pnpm 12 workspace (`overrides` & `allowBuilds: { esbuild: true }` in `pnpm-workspace.yaml`), 6 machine-enforced CI security/anti-slop gates (`scripts/ci-security-gates.ts`), and frozen `@cianotes/shared-types` contracts (Zod v4). Switched root `typecheck`/`test`/`build` scripts to `pnpm -r --if-present run` to avoid `turbo` + shebang-less pnpm 12 `ENOEXEC` while preserving `turbo.json`. Verified `pnpm install --frozen-lockfile && pnpm verify` green (`6/6` gates clean, `0` TS errors, `11/11` Vitest tests passed, clean `dist/`). **Next:** Once PR merges to `main`, all 4 Phase 1 Wave A parallel lanes (`ui-stationery`, `canvas-ink`, `pdf-worker`, `backend-sync`) are unblocked.
