# rambit — Agent Harness & Engineering Rules

**Project**: `rambit` — TypeScript / Node.js full-stack web application, deployed initially as a self-hosted Docker container on the local Windows workstation.
**Repository**: `git@github.com:jamesdean268/rambit.git`

## Core Principles

1. **Failing test before every feature**: Never implement a feature or bug fix without a failing test (or characterization test) first. The test defines "done".
2. **Fix the environment, not the prompt**: When an agent makes a mistake, add an ESLint rule, test, hook, CI gate, or repo doc rule—don't just tweak a prompt.
3. **Constraints are multipliers**: Enforce invariants deterministically in CI, ESLint, and `.agents/hooks.json`.
4. **Repo is the single source of truth**: Specs (`docs/specs/`), architecture (`ARCHITECTURE.md`), and decisions (`DECISIONS.md`) belong in git.
5. **Challenge assumptions**: Push back on gaps, ambiguities, and weak invariants before writing code.

## Using `/teamwork` With This Repository

- **Target workspace**: Always work inside `c:\Users\james\code\rambit` on a dedicated feature branch (`<type>/<short-slug>`, e.g., `feat/monte-carlo-engine`) or Git worktree—never leave finished deliverables stranded in `~/teamwork_projects/`.
- **Phase-persona discipline**: Load the matching Skill from `.agents/skills/` for each phase rather than blending roles in one prompt.
- **Delivery completion**: Every `/teamwork` feature run MUST finish by invoking the `phase-release-docker` skill (`release-deployer` subagent) to verify, open a PR, pass CI + `adversarial-reviewer`, squash-merge to `main`, and deploy & health-check the local Docker container.

## Commands (Windows PowerShell 5.1)

Do not use `&&` or `||` in PowerShell 5.1 commands; use `;` and check `$LASTEXITCODE`.

- **Filtered local verification**: `powershell -ExecutionPolicy Bypass -File scripts/verify.ps1`
- **Local Docker build, deploy & healthcheck**: `powershell -ExecutionPolicy Bypass -File scripts/deploy-local.ps1`
- **Build**: `npm run build`
- **Start**: `npm start`
- **Typecheck**: `npm run typecheck`
- **Lint**: `npm run lint`
- **Tests**: `npm test`
- **PR workflow (`gh` CLI)**:
  - Create PR: `gh pr create --fill`
  - Watch CI checks: `gh pr checks --watch`
  - Merge PR: `gh pr merge --squash --delete-branch`

## Repository Structure & Layer Boundaries

- [ARCHITECTURE.md](ARCHITECTURE.md) — Target TypeScript/Node layered layout, import boundaries, testing pyramid, and Docker runtime contract.
- [DECISIONS.md](DECISIONS.md) — Architecture Decision Records (ADRs).
- `templates/` — Reference templates (`Dockerfile.template`, `docker-compose.template.yml`, `eslint.config.template.mjs`); root `Dockerfile`, `docker-compose.yml`, and `eslint.config.mjs` are active.
- `.agents/skills/` — Role-based persona skills.
- `.agents/agents/` — Scoped custom subagents (`adversarial-reviewer`, `release-deployer`).
- `.agents/hooks.json` & `.agents/hooks/guardrails.py` — Deterministic pre-tool safety and test-count guardrails.
- `.ci/` — Test-count baseline & ratchet checker.

**Strict Layer Rule**: `src/domain/` must never import from `src/application/`, `src/infrastructure/`, `src/web/`, or `node:*`; `src/application/` must never import from `src/infrastructure/` or `src/web/`. Enforced via ESLint `no-restricted-imports`.

## Phase Personas & Skills

| Phase | Persona / Subagent | Skill |
| --- | --- | --- |
| Discovery & Planning | PM + Architect | `.agents/skills/phase-discovery-architect/SKILL.md` |
| Implementation | Engineer | `.agents/skills/phase-engineer/SKILL.md` |
| Verification | Tester | `.agents/skills/phase-tester/SKILL.md` |
| Pre-Merge Review | `adversarial-reviewer` (read-only) | `.agents/skills/phase-adversarial-reviewer/SKILL.md` |
| PR, CI, Merge & Local Docker | `release-deployer` | `.agents/skills/phase-release-docker/SKILL.md` |
| Weekly Maintenance | Garbage Collector | `.agents/skills/garbage-collection/SKILL.md` |

## Autonomous Escalation Policy

Operate autonomously end-to-end without pausing for confirmation **unless** genuinely blocked by:
1. Missing credentials, secrets, or unauthenticated CLIs (e.g., `gh auth status` failing).
2. Genuine product ambiguity with material architectural or UX tradeoffs.
3. A failed post-deploy Docker healthcheck that triggered automatic rollback.
4. A required edit to off-limits harness/CI files gated by `.agents/hooks.json`.

## Off-Limits Files (Require Explicit User Confirmation)

- `.github/workflows/*`
- `.agents/hooks.json` and `.agents/hooks/*`
- `.ci/test-count-baseline.txt` and `.ci/check-test-count.mjs`
- Never commit `.env`, secrets, API keys, `debugger` statements, or `AGENTS.local.md`.

## Self-Improving Memory (`AGENTS.local.md`)

When you hit a dead end, discover an undocumented Windows/Docker/toolchain constraint, or solve a non-obvious error from scratch, append an entry to the git-ignored `AGENTS.local.md`. Weekly Garbage Collection distills recurring learnings into this `AGENTS.md`.
