---
name: cianotes-study-workflow
description: >-
  Executes the CiaNotes outcome-driven, verification-first development workflow
  from prompt to behind-the-scenes execution to verified PR output across Phases
  0-3 of cianotes-plan/04-cianotes-master-plan.md. Use whenever implementing a
  phase, lane, feature, or fix in cianotes-study-app.
---

# CiaNotes Study Workflow

Run this 6-step orchestration sequence end-to-end for every CiaNotes phase, lane, feature, or fix. Never skip verification or push directly to `main`.

## 1. Load Context & Scope
- Read `AGENTS.md` and `.agents/PHASE_TRACKER.md`.
- Read only the relevant sections of `cianotes-plan/04-cianotes-master-plan.md` (and `00-requirements-rubric.md` / `03-security-and-license-audit.md` when needed).
- Delegate broad plan or codebase lookups to the `research` subagent (`Model: "flash"`) to conserve primary context tokens.

## 2. Lock Outcome & "Done" Criteria
- Identify the target Phase / Wave / Lane from §5.2 of `04-cianotes-master-plan.md`.
- Lock the exclusive file-ownership boundaries so parallel workers never collide.
- Define concrete acceptance criteria (schemas, security/anti-slop gates, tests, UI checks, CI gate) before editing files. Ask the user only if requirements are genuinely ambiguous.

## 3. Branch & Build (Parallel When Independent)
- Create a scoped feature branch from `main` (e.g., `feat/phase-0-foundation`, `feat/phase-1-wave-a`, `fix/...`).
- Keep single-lane work inline or in one focused session.
- For multi-lane waves (Phase 1 Lanes 1–4, Phase 2 Lanes 1–2), dispatch parallel subagents with non-overlapping directory slices:
  - Use `Model: "flash"` for `research` lookups and `browser` UI checks.
  - Use `Model: "inherit"` for core implementation lanes.

## 4. Built-In Verification Loop (Retry Until Green)
- Run the full local verification pipeline:
  `pnpm verify` (executes `pnpm check:gates && pnpm typecheck && pnpm test && pnpm build`).
- For UI phases (Phase 1 Lane 1, Phase 2, Phase 3), start the web dev server (`IsDaemon: true`, bound strictly to `127.0.0.1`) and delegate a `browser` subagent (`Model: "flash"`) to verify rendering, interactive flows, zero console errors, and anti-slop visual compliance.
- If any gate, typecheck, test, build, or UI check fails, diagnose the root cause, patch it, and re-run until 100% green.

## 5. PR & Clean-Room CI Gate
- Confirm `git status` and review `git diff --stat` for unintended files or edits outside the lane's ownership boundary.
- Commit cleanly on the feature branch and push: `git push -u origin <branch>`.
- Open a Pull Request via `gh pr create --base main --head <branch>` with a concise verification proof summary (gates, typecheck, tests, build, and screenshots when applicable).
- Monitor GitHub Actions with `gh run list --branch <branch> --limit 5` and `gh run watch --exit-status`. If CI fails, inspect `gh run view --log-failed`, fix, re-verify locally, push, and re-watch until green.

## 6. Handoff & Memory Update
- Update `.agents/PHASE_TRACKER.md` with the completed status, PR link, and next-wave readiness notes (append a short entry to the Session Handoff Log).
- Report only the verified result: PR URL, local & CI proof summary, any remaining caveats, and the next recommended phase or lane for human review.
