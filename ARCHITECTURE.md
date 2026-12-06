# Architecture — rambit

> **Status**: Active TypeScript / Node.js (`>=22`, ESM) RAM & Production Availability Simulator (`ADR-0002`).

## 1. Layered Structure (TypeScript / Node.js Full-Stack)

Source code is organized under `src/` with strict inward dependencies enforced by `eslint.config.mjs`:

```text
src/
├── domain/          # Pure Monte Carlo discrete-event simulator, Mulberry32 PRNG, RBD analytical model, domain types & errors (NO I/O, NO node:*, NO outer-layer imports)
├── application/     # Use-cases (simulateAvailability), strict payload validation, service ports (depends ONLY on domain)
├── infrastructure/  # Runtime env config (loadRuntimeConfig) and node:crypto SeedProvider adapter
└── web/             # Zero-dependency node:http server (app.ts, httpErrors.ts, server.ts) and self-contained UI (views/home.ts)
tests/
├── unit/            # Domain & application unit tests (prng, analytical, simulator, simulateAvailability, config, challenger)
├── integration/     # Ephemeral-port HTTP API & UI integration tests (/health, /api/simulate, /, /styles.css, /app.js)
└── fixtures/        # Golden JSON fixtures for deterministic simulation & API outputs
```

### Dependency & Boundary Rules

- `src/domain/` **MUST NOT** import from `src/application/`, `src/infrastructure/`, `src/web/`, or `node:*`.
- `src/application/` **MUST NOT** import from `src/infrastructure/` or `src/web/`.
- Enforced via `no-restricted-imports` in `eslint.config.mjs`.

## 2. Testing Pyramid & Invariants

1. **Unit & Characterization Tests (Vitest)**: Every new module or behavior starts with a failing test. Existing behavior gets characterization tests before refactoring.
2. **Golden Fixture Tests**: API payloads and deterministic serialized structures compare against committed fixtures under `tests/fixtures/`.
3. **Test-Count Guard**: `.ci/test-count-baseline.txt` + `.ci/check-test-count.mjs` fail CI if test count drops without explicit justification.
4. **Browser Verification**: UI routes are exercised against the live local container using Antigravity's `browser` subagent, verifying zero console errors and zero failed network requests.

## 3. Local Docker Runtime Contract

Every deployable build of `rambit` satisfies:

- **Container build**: Multi-stage `Dockerfile` (`node:22-alpine`) building `dist/web/server.js` via `npm run build` (`tsconfig.build.json`) and running as non-root user `node` (`CMD ["node", "dist/web/server.js"]`).
- **Compose orchestration**: `docker-compose.yml` (`rambit-app`) exposing `${PORT:-3000}:3000` with `NODE_ENV=production` and `PORT="3000"`.
- **Health endpoint**: `GET /health` returns HTTP `200` with JSON `{"status":"ok","service":"rambit","uptimeSeconds":...}` once ready to serve traffic.
- **Configuration**: Runtime configuration via environment variables (`NODE_ENV`, `PORT`, `HOST`, documented in `.env.example`; never commit `.env`).

## 4. Living Document Maintenance

This file is kept accurate by the weekly `garbage-collection` workflow ("Ralph pattern"): whenever modules, entrypoints, or runtime contracts change, update the sections above so `ARCHITECTURE.md` never drifts from the codebase.
