# rambit

Rambit — Blends RAM (Reliability, Availability, Maintainability) with gambit (Monte Carlo chance) and bit.

`rambit` is a TypeScript / Node.js (`>=22`, ESM) full-stack web application and Production Availability Simulator combining closed-form Reliability Block Diagram (RBD) analytical calculations with a deterministic continuous-time discrete-event Monte Carlo simulator (`series`, `parallel`, and `k-out-of-n` stages).

## Architecture

- [ARCHITECTURE.md](ARCHITECTURE.md) — Layered `src/{domain,application,infrastructure,web}` structure, dependency boundaries, and Docker runtime contract.
- [DECISIONS.md](DECISIONS.md) — Architecture Decision Records (`ADR-0001`, `ADR-0002`).
- [docs/specs/initial-scaffold.md](docs/specs/initial-scaffold.md) — Initial application scaffold specification.

## Requirements

- Node.js `>=22`
- Docker Desktop / Docker Engine (for containerized deployment)

## Local Development

```powershell
npm ci
npm run build
npm start
```

### Scripts

- `npm run build` — Compile `src/` to `dist/` via `tsconfig.build.json` (`dist/web/server.js`)
- `npm run start` — Start the compiled HTTP server (`node dist/web/server.js`)
- `npm run typecheck` — Typecheck `src/`, `tests/`, and `vitest.config.ts` (`tsc --noEmit`)
- `npm run lint` — Run ESLint with strict typechecking and layer-boundary rules (`eslint .`)
- `npm test` — Run the Vitest unit and integration suite (`vitest run`)
- `powershell -ExecutionPolicy Bypass -File scripts/verify.ps1` — Run all local harness, typecheck, lint, test, and test-count guard checks

## Configuration

Runtime configuration is read from environment variables (see `.env.example`):

| Variable | Default | Allowed Values |
| --- | --- | --- |
| `NODE_ENV` | `development` | `development`, `production`, `test` |
| `PORT` | `3000` | Integer `1`–`65535` |
| `HOST` | `0.0.0.0` | Non-empty bind address |

## HTTP Endpoints

- `GET /` — Interactive RAM & Production Availability Simulator UI (served with `/styles.css` and `/app.js`)
- `GET /health` — Health check returning `{"status":"ok","service":"rambit","uptimeSeconds":...}`
- `POST /api/simulate` — Validate simulation config (`application/json`, `64 KiB` max body) and return analytical + Monte Carlo availability metrics, unit criticality, and histogram bins

## Local Docker Deployment

```powershell
powershell -ExecutionPolicy Bypass -File scripts/deploy-local.ps1
```

This tags any existing `rambit:latest` image as `rambit:rollback`, runs `docker compose up -d --build`, and polls `http://127.0.0.1:3000/health` (automatically rolling back if the health check fails).
