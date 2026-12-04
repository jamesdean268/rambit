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

## ADR-0002: Initial Runtime, Layered Architecture, Simulation Engine & Web Surface

- **Date**: 2026-12-04
- **Status**: Accepted
- **Context**: `rambit` requires an initial TypeScript/Node.js full-stack application scaffold implementing a web-based RAM (Reliability, Availability, Maintainability) and Production Availability Simulator while keeping zero external script delegation, strict layer boundaries, clean `npm audit` posture, and compliance with `templates/Dockerfile.template` (`CMD ["node", "dist/web/server.js"]`, `GET /health` on port `3000`).
- **Decision**:
  1. **Module System & TypeScript Build**: Use native Node.js ESM (`"type": "module"`, `"module": "NodeNext"`, `"moduleResolution": "NodeNext"`, `"target": "ES2023"`). Split `tsconfig.json` (covering `src/`, `tests/`, and `vitest.config.ts` for `typecheck` and ESLint `strictTypeChecked`) from `tsconfig.build.json` (`rootDir: "src"`, `outDir: "dist"`) so `npm run build` emits `dist/web/server.js` directly.
  2. **Zero-Dependency HTTP Server (`node:http`)**: Implement the web server using Node's built-in `node:http` instead of Express/Fastify. This eliminates production third-party runtime dependencies, keeps Docker runtime images minimal, avoids `npm audit` supply-chain noise, and supports fast ephemeral-port integration tests.
  3. **In-Process Monte Carlo & RBD Engine (`src/domain/`)**: Implement a pure continuous-time discrete-event Monte Carlo simulator using a deterministic `Mulberry32` PRNG and exponential TTF/TTR sampling over `series`, `parallel`, and `k-out-of-n` (with optional `degradedCredit`) stages, bounded by an explicit `MAX_TOTAL_EVENTS` (`2_000_000`) DoS guard and paired with closed-form steady-state RBD analytical availability.
  4. **Self-Contained Web Surface (`src/web/`)**: Expose `GET /health`, `POST /api/simulate`, `GET /`, `GET /styles.css`, and `GET /app.js` directly from TypeScript modules compiled into `dist/web/`. Enforce strict `Content-Security-Policy` (no `'unsafe-inline'`), `64 KiB` JSON body limits, and safe DOM APIs (`createElement`/`textContent`).
- **Consequences**:
  - `src/domain/` remains 100% pure, deterministic, and unit-testable with golden fixtures.
  - Zero production npm dependencies keep `npm ci --omit=dev` and `npm audit --audit-level=high` clean and fast.
  - Future persistence, auth, or extra failure distributions (e.g., Weibull) can plug into `src/application/` ports without modifying `src/domain/` core invariants or the `Dockerfile` entrypoint.

---

## Template: ADR-XXXX: `<Short Title>`

- **Date**: YYYY-MM-DD
- **Status**: Proposed | Accepted | Superseded by ADR-YYYY
- **Context**: What problem or tradeoff prompted this decision?
- **Decision**: What did we choose and why?
- **Consequences**: What becomes easier, harder, or constrained as a result?
