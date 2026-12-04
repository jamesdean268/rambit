# Architecture — rambit

> **Status**: Harness template ready (application source code intentionally empty until the first `/teamwork` milestone).

## 1. Target Layered Structure (TypeScript / Node.js Full-Stack)

When scaffolding the application, organize source code with explicit inward dependencies (or equivalent `apps/` + `packages/` monorepo modules following the same boundary direction):

```text
src/
├── domain/          # Pure business logic, Monte Carlo / bit / gambit models, domain types (NO I/O, NO framework imports)
├── application/     # Use-cases, orchestration, service interfaces / ports (depends ONLY on domain)
├── infrastructure/  # Persistence, external APIs, filesystem, config adapters (implements application ports)
└── web/             # HTTP routes, API controllers, UI / frontend entrypoints, /health endpoint
tests/
├── unit/            # Fast domain & application unit tests
├── integration/     # API / infrastructure integration tests
├── fixtures/        # Golden JSON fixtures for stable API & serialized outputs
└── e2e/             # Browser / container smoke tests
```

### Dependency & Boundary Rules

- `src/domain/` **MUST NOT** import from `src/application/`, `src/infrastructure/`, or `src/web/`.
- `src/application/` **MUST NOT** import from `src/infrastructure/` or `src/web/`.
- Enforce these boundaries in `eslint.config.mjs` (start from `templates/eslint.config.template.mjs`).

## 2. Testing Pyramid & Invariants

1. **Unit & Characterization Tests (Vitest)**: Every new module or behavior starts with a failing test. Existing behavior gets characterization tests before refactoring.
2. **Golden Fixture Tests**: API payloads and deterministic serialized structures compare against committed fixtures under `tests/fixtures/`.
3. **Test-Count Guard**: `.ci/test-count-baseline.txt` + `.ci/check-test-count.mjs` fail CI if test count drops without explicit justification.
4. **Browser Verification**: UI routes are exercised against the live local container using Antigravity's `browser` subagent, verifying zero console errors and zero failed network requests.

## 3. Local Docker Runtime Contract

Every deployable build of `rambit` must satisfy:

- **Container build**: Multi-stage `Dockerfile` (see `templates/Dockerfile.template`) running as a non-root user (`node`).
- **Compose orchestration**: `docker-compose.yml` (see `templates/docker-compose.template.yml`) exposing `${PORT:-3000}:3000`.
- **Health endpoint**: `GET /health` returns HTTP `200` with JSON (e.g., `{"status":"ok"}`) once ready to serve traffic.
- **Configuration**: Runtime configuration via environment variables (documented in `.env.example`; never commit `.env`).

## 4. Living Document Maintenance

This file is kept accurate by the weekly `garbage-collection` workflow ("Ralph pattern"): whenever modules, entrypoints, or runtime contracts change, update the sections above so `ARCHITECTURE.md` never drifts from the codebase.
