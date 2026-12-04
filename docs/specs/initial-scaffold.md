# Tech Spec: Initial Application Scaffold & RAM Simulator (`rambit`)

- **Status**: Approved for Implementation
- **Branch**: `feat/initial-scaffold`
- **Date**: 2026-12-04
- **Related ADR**: `DECISIONS.md` (`ADR-0002`)

---

## 1. Problem Statement & Non-Goals

### Problem Statement
`rambit` currently holds only the autonomous AI harness (`AGENTS.md`, `ARCHITECTURE.md`, `DECISIONS.md`, `.agents/`, `.ci/`, `scripts/`, `templates/`). We need to scaffold the initial TypeScript/Node.js full-stack application for `rambit` — a web-based **RAM (Reliability, Availability, Maintainability) and Production Availability Simulator** — using the repository templates, enforcing strict layered architecture boundaries, and delivering a tested, containerized web service ready for local Docker deployment.

### Non-Goals
- No database, user authentication, accounts, or multi-tenant persistence.
- No external frontend bundler (Vite/Webpack/React) or external CDN assets.
- No Weibull/lognormal distributions, spares-pool optimization, or turnaround scheduling in the initial milestone.
- No external script execution or delegation of simulation logic outside the Node.js TypeScript runtime.
- No edits to `.github/workflows/*`, `.agents/hooks*`, or `.ci/*`.

---

## 2. Architecture & Affected Layers

All application code lives under `src/` with strict inward dependencies enforced by `eslint.config.mjs`:

1. **Domain (`src/domain/`) — Pure Business Logic (Zero I/O, Zero `node:*`, Zero outer-layer imports)**:
   - `types.ts`: Core types (`UnitConfig`, `StageConfig`, `SimulationConfig`, `SimulationResult`, `SimulationSummary`, `UnitMetricResult`, `AvailabilityBin`) and domain errors (`DomainValidationError`, `SimulationBudgetError`).
   - `prng.ts`: Deterministic 32-bit `Mulberry32` PRNG and `sampleExponential` sampler (normalizing `-0` to `0`).
   - `analytical.ts`: Closed-form steady-state Reliability Block Diagram (RBD) analytical availability for `series`, `parallel`, and `k-out-of-n` stages.
   - `simulator.ts`: Continuous-time discrete-event Monte Carlo simulator over `[0, horizonHours]` (assigning `t = tNext` directly, processing `nextEventTime <= t`), tracking operational availability, production availability (with optional `degradedCredit` for `k-out-of-n` stages), P10/P50/P90 linear-interpolated percentiles, population standard deviation, per-unit criticality index (`0` when system downtime is `0`), and a clamped 10-bin availability histogram (`[0, 1]` fallback when `min === max`), bounded by an explicit `MAX_TOTAL_EVENTS` (`2_000_000`) DoS guard.
2. **Application (`src/application/`) — Use-Cases & Ports (Imports ONLY `src/domain/`)**:
   - `ports.ts`: `SeedProvider` interface.
   - `validation.ts`: Strict payload validation & normalization (horizon `1..87600`, iterations `1..10000`, `seed !== undefined` allowing `0`, stages `1..20`, total units `1..100`, `mttfHours` `1..1_000_000`, `mttrHours` `0..100_000`, rejecting mismatched `requiredUnits` or `degradedCredit: true` on `series`/`parallel`, safe fresh-object construction).
   - `simulateAvailability.ts`: Use-case factory orchestrating validation, seed resolution via `SeedProvider`, and `runMonteCarloSimulation`.
3. **Infrastructure (`src/infrastructure/`) — Config & Runtime Adapters**:
   - `config.ts`: `loadRuntimeConfig(env)` strictly validating `NODE_ENV`, `PORT` (`/^\d+$/` in `1..65535`), and non-empty `HOST`.
   - `cryptoSeedProvider.ts`: `SeedProvider` implementation backed by `node:crypto` `randomInt`.
4. **Web (`src/web/`) — HTTP Server, API & Self-Contained UI**:
   - `httpErrors.ts`: Maps validation, payload-size, media-type, budget, and unexpected errors to structured JSON HTTP error responses.
   - `views/home.ts`: Self-contained HTML/CSS/JS simulator UI served at `/`, `/styles.css`, and `/app.js` using safe DOM APIs (`createElement`, `textContent` — no `innerHTML` with dynamic data) and strict CSP.
   - `app.ts`: Unbound zero-dependency `node:http` server factory (`createApp`) matching on URL `pathname`, exposing `GET /health`, `POST /api/simulate`, `GET /`, `GET /styles.css`, `GET /app.js` with `64 KiB` body limit (writing `413` JSON response before destroying request stream on finish) and security headers.
   - `server.ts`: Production entrypoint compiled to `dist/web/server.js` (matching `Dockerfile.template`) with `SIGINT`/`SIGTERM` graceful shutdown.

### Toolchain & Container Configuration
- `package.json`: `"type": "module"`, scripts `build` (`tsc -p tsconfig.build.json`), `typecheck` (`tsc --noEmit`), `lint` (`eslint .`), `test` (`vitest run`), `start` (`node dist/web/server.js`).
- `tsconfig.json` & `tsconfig.build.json`: Separate build config (`"noEmit": true` in `tsconfig.json`, `"noEmit": false` + `rootDir: "src"` + `outDir: "dist"` in `tsconfig.build.json`) ensures `dist/web/server.js` lands at the exact path expected by `Dockerfile` while `typecheck` and ESLint typecheck both `src/` and `tests/`.
- `eslint.config.mjs`: Adapted from `templates/eslint.config.template.mjs` with `projectService: true`, `.mjs` type-check exclusion + Node globals (`console`, `process`), and `no-restricted-imports` layer boundary rules.
- `Dockerfile`, `docker-compose.yml`, & `.dockerignore`: Adapted from `templates/`, running as non-root `node` on port `3000` with `/health` healthcheck; `.dockerignore` excludes `node_modules`, `dist`, `.git`, `.env`, `.env.*`, `.ci/test-report.json`, and `AGENTS.local.md` while preserving `package-lock.json` for `npm ci`.

---

## 3. Initial Failing Test Plan

Write and observe failing tests *before* implementing production code:

1. `tests/unit/prng.test.ts` — Seed determinism, range `[0, 1)`, exponential distribution mean & zero-mean behavior.
2. `tests/unit/analytical.test.ts` — Closed-form steady-state RBD verification for single unit, series, parallel, and k-out-of-n topologies.
3. `tests/unit/simulator.test.ts` — Golden fixture replay (`tests/fixtures/simulation-baseline.json`), zero-MTTR boundary, Monte Carlo convergence to analytical baseline, `degradedCredit` production availability, and `SimulationBudgetError` DoS guard.
4. `tests/unit/simulateAvailability.test.ts` — Strict boundary/type/uniqueness validation, `requiredUnits`/`degradedCredit` mismatch rejection, `seed: 0` preservation, defaults, and `SeedProvider` resolution.
5. `tests/unit/config.test.ts` — Runtime env parsing defaults and invalid-config rejection.
6. `tests/integration/health.test.ts` — `GET /health` returns HTTP `200` JSON `{"status":"ok","service":"rambit",...}` and security headers; `POST /health` returns `405`.
7. `tests/integration/simulateApi.test.ts` — `POST /api/simulate` matches `tests/fixtures/api-simulate-response.json`; verifies `400`, `413`, `415`, `422`, `404`, and `405` error contracts.
8. `tests/integration/webUi.test.ts` — `GET /`, `GET /styles.css`, and `GET /app.js` return `200` with strict CSP and valid assets.

---

## 4. Acceptance Criteria

- [ ] **Scaffold & Layer Boundaries**: `src/{domain,application,infrastructure,web}` exists; `npm run typecheck`, `npm run lint`, and `npm run build` pass with zero errors/warnings.
- [ ] **Failing-Test-First Vitest Suite**: All tests under `tests/unit/` and `tests/integration/` (including golden fixtures in `tests/fixtures/`) pass; `powershell -ExecutionPolicy Bypass -File scripts/verify.ps1` exits `0`.
- [ ] **Health & API Contracts**: `GET /health` returns HTTP `200` JSON `{"status":"ok",...}`; `POST /api/simulate` validates input and returns deterministic seeded `SimulationResult` JSON; `GET /` serves a working interactive RAM & Production Availability Simulator UI.
- [ ] **Docker & Live Verification**: `docker build` succeeds as non-root `node`; `scripts/deploy-local.ps1` deploys and passes the live `/health` check; live browser verification against `http://localhost:3000` (using `browser` subagent if registered, else `chrome-devtools` MCP skill or live HTTP/asset verification with runtime constraint noted) shows zero console errors and zero failed network requests.
- [ ] **Release Gate**: `adversarial-reviewer` returns `VERDICT: PASS`; PR passes GitHub Actions CI (`harness-and-secrets`, `node-quality-gates`, `docker-build-check`), merges to `main`, and local Docker deploy is verified.
