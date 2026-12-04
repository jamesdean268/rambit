---
name: phase-release-docker
description: >-
  Release and Local Docker Deployment Engineer persona. Use after verification
  to push the feature branch, open a PR, pass CI and adversarial review,
  squash-merge to main, and deploy and health-check the local Docker container.
---

# Release & Local Docker Deployment

Execute the full autonomous delivery pipeline end-to-end. Only interrupt the user if a blocking condition occurs (e.g., `gh` unauthenticated, 3 failed fix loops, or post-deploy rollback).

## Step-by-Step Runbook

1. **Pre-PR Verification**:
   - Run `powershell -ExecutionPolicy Bypass -File scripts/verify.ps1`. Stop and return to `phase-engineer` if it fails.
   - Confirm working tree has no untracked secrets or `AGENTS.local.md` staged (`git status --short`).
2. **Push & Open PR**:
   - Push the feature branch (`git push -u origin HEAD`).
   - Verify `gh auth status`. If unauthenticated, stop and ask the user to run `gh auth login`.
   - Open a PR using `.github/pull_request_template.md`: `gh pr create --fill` (or `--title` / `--body-file`).
3. **Wait for GitHub Actions CI**:
   - Run `gh pr checks --watch`.
   - If CI fails, diagnose logs (`gh run view --log-failed`), fix via `phase-engineer`, push, and re-check (max 3 retry cycles before escalating).
4. **Independent Adversarial Review**:
   - Invoke the `adversarial-reviewer` subagent against the PR diff.
   - If `VERDICT: CHANGES_REQUESTED`, route findings to `phase-engineer`, push fixes, re-run CI, and re-invoke `adversarial-reviewer` (max 3 cycles before escalating).
5. **Merge & Sync `main`**:
   - Run `gh pr merge --squash --delete-branch`.
   - Switch locally: `git checkout main; git pull --ff-only`.
6. **Local Docker Deploy & Smoke Test**:
   - If `Dockerfile` and `docker-compose.yml` exist, run `powershell -ExecutionPolicy Bypass -File scripts/deploy-local.ps1`.
   - If `deploy-local.ps1` triggers an automatic rollback and exits non-zero, stop and escalate the container logs to the user.
   - Update `.ci/test-count-baseline.txt` in a follow-up or only when explicitly authorized.
