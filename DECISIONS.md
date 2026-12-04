# Architecture Decision Records (ADRs)

Record significant technical, architectural, and workflow decisions here in reverse or sequential order (`ADR-0001`, `ADR-0002`, ...).

---

## ADR-0001: Autonomous AI Development & Delivery Harness

- **Date**: 2026-12-04
- **Status**: Accepted
- **Context**: `rambit` is a greenfield TypeScript/Node.js full-stack application designed to be developed, verified, reviewed, merged, and deployed autonomously by Google Antigravity agents following the GitLab AI-Assisted Development Playbook.
- **Decision**:
  1. **Orchestration**: Use Antigravity's built-in `/teamwork` multi-agent system paired with repo-local phase Skills (`.agents/skills/phase-*/SKILL.md`) and scoped custom subagents (`.agents/agents/`), including a strictly read-only `adversarial-reviewer`.
  2. **Operating Model & Autonomy**: Hybrid model — on-demand `/teamwork` delivery runs operating autonomously end-to-end (interrupting only when blocked or materially ambiguous), plus scheduled weekly maintenance.
  3. **Safety & Constraints**: Layer Antigravity's `Auto` project permission preset with deterministic local `PreToolUse` hooks (`.agents/hooks/guardrails.py`), ESLint boundary rules, and GitHub Actions CI gates (secret scanning, typecheck, lint, tests, test-count guard, Docker build).
  4. **GitHub Integration**: Use `gh` CLI inside focused Skills (minimal context token footprint) for PR creation, CI status watching, review commenting, and squash-merging to `main`.
  5. **Deployment**: Self-hosted Docker on the local Windows workstation via `scripts/deploy-local.ps1` with image rollback tagging (`rambit:rollback`) and `/health` polling.
  6. **Garbage Collection**: Split weekly maintenance — deterministic checks in GitHub Actions + Dependabot, plus a Monday 9:00 AM (`Australia/Sydney`) Antigravity automation (`Rambit Weekly Garbage Collection`) for AI doc convergence and `AGENTS.local.md` distillation.
- **Consequences**:
  - Agents can deliver features end-to-end without human babysitting while remaining bounded by deterministic CI and hook gates.
  - Cloud hosting can be layered later on top of the standard `Dockerfile` and GitHub Actions pipeline without changing the local developer workflow.

---

## Template: ADR-XXXX: `<Short Title>`

- **Date**: YYYY-MM-DD
- **Status**: Proposed | Accepted | Superseded by ADR-YYYY
- **Context**: What problem or tradeoff prompted this decision?
- **Decision**: What did we choose and why?
- **Consequences**: What becomes easier, harder, or constrained as a result?
