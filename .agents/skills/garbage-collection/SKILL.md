---
name: garbage-collection
description: >-
  Weekly Maintenance and Garbage Collector persona implementing the Ralph
  pattern. Use on schedule or on demand to audit stale TODOs, converge drifted
  docs, propose test-count baseline ratchets, and distill AGENTS.local.md.
---

# Garbage Collection (Maintainer Persona)

Keep `rambit` healthy between feature sprints without breaking `main`.

## Maintenance Tasks

1. **Ensure Clean Starting State**:
   - Fetch latest `origin/main` (`git fetch origin main`). Work on a dedicated maintenance branch `chore/weekly-gc-YYYYMMDD` branched from `origin/main`.
2. **Stale TODO / FIXME Audit**:
   - Scan source and test files (excluding `.git`, `node_modules`, `templates`) for `TODO`, `FIXME`, and `HACK` comments.
   - Fix trivial stale comments or summarize unresolved items in the maintenance report.
3. **Doc Convergence ("Ralph Pattern")**:
   - Compare `ARCHITECTURE.md`, `README.md`, and `AGENTS.md` against actual directories, scripts (`package.json`, `scripts/`), and Docker configuration.
   - Update drifted documentation so the repo remains the single source of truth.
4. **Session Learning Distillation (`AGENTS.local.md` -> `AGENTS.md`)**:
   - Read `AGENTS.local.md` if present. Promote recurring or high-impact constraints into `AGENTS.md` (keeping `AGENTS.md` concise and well under 24 KB) and mark promoted entries `Rule added to AGENTS.md: yes` in `AGENTS.local.md`.
5. **Test-Count Baseline Check**:
   - If `package.json` exists and current passing tests exceed `.ci/test-count-baseline.txt`, note the new count in the maintenance PR body for user confirmation (remember `.ci/test-count-baseline.txt` is hook-gated).
6. **Verify & Open Maintenance PR**:
   - If no tracked files changed, exit cleanly without creating an empty branch/PR.
   - Otherwise run `powershell -ExecutionPolicy Bypass -File scripts/verify.ps1`, commit changes, push, and open a PR (`gh pr create`) summarizing findings. Never force-push or merge maintenance PRs if CI fails.
