# Technical Specification: Oil & Gas Compression Reliability & Throughput Simulator (`rambit`)

- **Target Branch**: `feat/oil-gas-pid-simulator`
- **Repository**: `c:\Users\james\code\rambit`
- **Related ADRs**: `ADR-0001`, `ADR-0002`, `ADR-0003` (to be added in `DECISIONS.md`)
- **Persistent Repo Spec**: `docs/specs/oil-gas-pid-simulator.md` (to be created in Milestone 1)

---

## 1. Problem Statement, Scope & Non-Goals

### 1.1 Problem Statement
Upgrade `rambit` from a basic single-screen RAM form with exponential-only failure/repair sampling into a graphical, interactive **Oil & Gas Compression Reliability & Throughput Simulator** featuring:
1. A **stage-column P&ID schematic builder** (`System Builder` view) with Modern Engineering Schematic styling, dot-grid canvas, parallel manifold pipe rails with directional flow arrows, Light/Dark theme toggle, `+`/`-` stage and parallel train editing, quick equipment picker, and 8 custom P&ID SVG equipment icons.
2. A **slide-over Inspector Drawer** (right panel on desktop, slide-up bottom sheet on mobile) for unit and stage configuration, paired with a **bottom action bar** (`Run Simulation`, plant flow unit, plant design rate, and simulation run settings), a realistic default **Gas Compression Facility**, a **Presets** menu (including `Blank Start`), `localStorage` auto-save, and JSON Export/Import.
3. An **expanded Monte Carlo Discrete-Event Simulation (DES) & Analytical RBD Engine** (`src/domain/`, `src/application/`) supporting per-unit equipment types, numeric nameplate capacities, plant-level flow units, optional `plantDesignRate` bottleneck capping, Exponential and 2-parameter Weibull failure distributions (with Lanczos Gamma implied MTTF), Exponential and Fixed repair distributions, and staggered Planned Maintenance (PM) that resets the unit wear-out clock ("as-good-as-new") and splits Planned vs Unplanned downtime and Delivered vs Lost capacity.
4. A **two-view Results workspace** (`Simulation Results` view) synced via URL hash (`#builder` / `#results`), automatically activated on simulation completion, displaying a color-coded graphical criticality map, KPI cards (including Planned vs Unplanned downtime and Delivered vs Lost capacity), a 10-bin availability histogram, a bad-actor Pareto chart, and a detailed unit table.

### 1.2 Non-Goals
- No database, user authentication, accounts, or server-side multi-user persistence (state is persisted client-side via `localStorage` and JSON Export/Import).
- No third-party runtime npm packages, external frontend frameworks/bundlers (React, Vite, D3, Chart.js), or external CDN scripts/fonts/icons (preserving `ADR-0002` zero-dependency posture).
- No shared repair-crew contention, spare-parts inventory queueing, weather windows, or hydraulic/thermodynamic pressure-drop solvers beyond stage-bottleneck capacity aggregation.
- No external script execution or delegation of simulation math outside the Node.js TypeScript runtime.
- No edits to off-limits harness/CI files (`.github/workflows/*`, `.agents/hooks.json`, `.agents/hooks/*`, `.ci/test-count-baseline.txt`, `.ci/check-test-count.mjs`).

### 1.3 Non-Negotiable Constraints (from `ORIGINAL_REQUEST.md` & Repo Rules)
1. **Strict Layer Boundaries** (`eslint.config.mjs`):
   - `src/domain/` MUST NEVER import from `src/application/`, `src/infrastructure/`, `src/web/`, or `node:*`.
   - `src/application/` MUST NEVER import from `src/infrastructure/` or `src/web/`.
2. **Strict Security & CSP**:
   - Serve HTML with `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'` (NO `'unsafe-inline'`).
   - Frontend JS MUST NOT use `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `eval(`, `new Function`, or `document.write`; build all HTML and SVG strictly with `document.createElement`, `document.createElementNS('http://www.w3.org/2000/svg', ...)`, and `textContent`.
   - Preserve `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, prototype-pollution-safe validation, and `MAX_BODY_BYTES = 65_536`.
3. **TDD & Guardrails**:
   - Follow failing-test-first TDD.
   - **Test-count guardrail (`.agents/hooks/guardrails.py`)**: Never reduce the count of `it(`/`test(` calls inside any existing `.test.ts` file (always preserve or increase per-file test count).
4. **Canonical Verification & Deployment Commands** (Windows PowerShell 5.1; use `;`, never `&&`/`||`):
   - `npm run typecheck`
   - `npm run lint`
   - `npm test`
   - `npm run build`
   - `powershell -ExecutionPolicy Bypass -File scripts/verify.ps1`
   - `powershell -ExecutionPolicy Bypass -File scripts/deploy-local.ps1`

---

## 2. Exact Domain & API Contracts (`src/domain/` & `src/application/`)

Breaking changes to the initial scaffold API schema and golden fixtures are explicitly permitted (`ORIGINAL_REQUEST.md` R3).

### 2.1 Equipment Catalog (`src/domain/equipment.ts`)
All 8 oil & gas compression equipment types MUST be defined in `src/domain/equipment.ts`:

```ts
export type EquipmentType =
  | 'wellhead'
  | 'separator'
  | 'compressor'
  | 'pump'
  | 'cooler'
  | 'valve'
  | 'vessel'
  | 'driver';

export interface EquipmentMetadata {
  readonly type: EquipmentType;
  readonly label: string;
  readonly shortTag: string;
  readonly defaultName: string;
  readonly defaultMttfHours: number;
  readonly defaultMttrHours: number;
  readonly defaultCapacity: number;
}
```

Exact default catalog values (`EQUIPMENT_METADATA: Readonly<Record<EquipmentType, EquipmentMetadata>>`):

| `type` | `label` | `shortTag` | `defaultName` | `defaultMttfHours` | `defaultMttrHours` | `defaultCapacity` |
| --- | --- | --- | --- | ---: | ---: | ---: |
| `wellhead` | `Wellhead` | `WH` | `Wellhead` | `8760` | `24` | `60` |
| `separator` | `Separator / Scrubber` | `SEP` | `Separator` | `6000` | `16` | `120` |
| `compressor` | `Compressor` | `COMP` | `Compressor` | `1800` | `24` | `60` |
| `pump` | `Pump` | `PMP` | `Export Pump` | `2200` | `16` | `60` |
| `cooler` | `Cooler / Heat Exchanger` | `CLR` | `Gas Cooler` | `4500` | `12` | `120` |
| `valve` | `Valve / Manifold` | `VLV` | `ESD Valve` | `10000` | `8` | `120` |
| `vessel` | `Plant Equipment / Vessel` | `VSL` | `Process Vessel` | `12000` | `36` | `120` |
| `driver` | `Power / Driver` | `DRV` | `Gas Turbine Driver` | `2400` | `20` | `60` |

Export helper `isEquipmentType(value: unknown): value is EquipmentType` and `EQUIPMENT_TYPES: readonly EquipmentType[]`.

### 2.2 Domain Types (`src/domain/types.ts`)

```ts
export const MAX_TOTAL_EVENTS = 2_000_000;

export type RedundancyMode = 'series' | 'parallel' | 'k-out-of-n';

export type FlowUnit = 'MMscfd' | 'bbl/d' | '%' | 't/d';

export type FailureDistribution =
  | { readonly type: 'exponential'; readonly mttfHours: number }
  | { readonly type: 'weibull'; readonly beta: number; readonly etaHours: number };

export type RepairDistribution =
  | { readonly type: 'exponential'; readonly mttrHours: number }
  | { readonly type: 'fixed'; readonly mttrHours: number };

export interface PlannedMaintenanceConfig {
  readonly intervalHours: number;
  readonly durationHours: number;
  readonly startOffsetHours: number;
}

export interface UnitConfig {
  readonly id: string;
  readonly name: string;
  readonly equipmentType: EquipmentType;
  readonly capacity: number;
  readonly failureDist: FailureDistribution;
  readonly repairDist: RepairDistribution;
  readonly pm: PlannedMaintenanceConfig | null;
}

export interface StageConfig {
  readonly id: string;
  readonly name: string;
  readonly redundancy: RedundancyMode;
  readonly requiredUnits: number;
  readonly degradedCredit: boolean;
  readonly units: readonly UnitConfig[];
}

export interface SimulationConfig {
  readonly horizonHours: number;
  readonly iterations: number;
  readonly seed: number;
  readonly flowUnit: FlowUnit;
  readonly plantDesignRate: number | null;
  readonly stages: readonly StageConfig[];
}

export interface UnitMetricResult {
  readonly stageId: string;
  readonly stageName: string;
  readonly unitId: string;
  readonly unitName: string;
  readonly equipmentType: EquipmentType;
  readonly capacity: number;
  readonly impliedMttfHours: number;
  readonly mttrHours: number;
  readonly meanAvailability: number;
  readonly meanDowntimeHours: number;
  readonly meanPlannedDowntimeHours: number;
  readonly meanUnplannedDowntimeHours: number;
  readonly meanFailureCount: number;
  readonly meanPlannedMaintenanceCount: number;
  readonly criticalityIndex: number;
}

export interface StageMetricResult {
  readonly stageId: string;
  readonly stageName: string;
  readonly redundancy: RedundancyMode;
  readonly requiredUnits: number;
  readonly totalUnits: number;
  readonly nominalCapacity: number;
  readonly meanOperationalAvailability: number;
  readonly meanDeliveredCapacity: number;
  readonly bottleneckShare: number;
}

export interface AvailabilityBin {
  readonly rangeStart: number;
  readonly rangeEnd: number;
  readonly count: number;
}

export interface SimulationSummary {
  readonly flowUnit: FlowUnit;
  readonly plantDesignRate: number | null;
  readonly targetRate: number;
  readonly meanOperationalAvailability: number;
  readonly meanProductionAvailability: number;
  readonly meanDeliveredCapacity: number;
  readonly meanLostCapacity: number;
  readonly p10Availability: number;
  readonly p50Availability: number;
  readonly p90Availability: number;
  readonly stdDevAvailability: number;
  readonly meanDowntimeHours: number;
  readonly meanPlannedDowntimeHours: number;
  readonly meanUnplannedDowntimeHours: number;
  readonly meanFailureCount: number;
  readonly meanLostProductionHours: number;
}

export interface SimulationResult {
  readonly seed: number;
  readonly horizonHours: number;
  readonly iterations: number;
  readonly analyticalSystemAvailability: number;
  readonly summary: SimulationSummary;
  readonly stageMetrics: readonly StageMetricResult[];
  readonly unitMetrics: readonly UnitMetricResult[];
  readonly histogram: readonly AvailabilityBin[];
}
```

### 2.3 Distributions, Gamma Function & PRNG (`src/domain/prng.ts`)
Preserve `createMulberry32(seed: number): () => number` and `sampleExponential(mean: number, rng: () => number): number` (normalizing `-0` to `0`).

Add:
1. **`gamma(z: number): number`** (Lanczos approximation, $g = 7$, 9 coefficients, reflection formula for $z < 0.5$):
   - Used for $z = 1 + 1/\beta > 1$ (and testable directly against $\Gamma(1)=1$, $\Gamma(2)=1$, $\Gamma(3)=2$, $\Gamma(1.5)=\sqrt{\pi}/2$).
   - Throws `DomainValidationError` if `!Number.isFinite(z) || z <= 0`.
2. **`sampleWeibull(beta: number, etaHours: number, rng: () => number): number`**:
   - Formula: `const raw = etaHours * Math.pow(-Math.log(1 - rng()), 1 / beta);`
   - Normalize `-0` to `0`: `return raw === 0 ? 0 : raw;`
   - Note: when `beta === 1`, produces identical output to `sampleExponential(etaHours, rng)`.
3. **`getImpliedMttfHours(dist: FailureDistribution): number`**:
   - If `dist.type === 'exponential'`: return `dist.mttfHours`.
   - If `dist.type === 'weibull'`: return `dist.etaHours * gamma(1 + 1 / dist.beta)`.
4. **`sampleFailureTime(dist: FailureDistribution, rng: () => number): number`**:
   - Dispatches to `sampleExponential` or `sampleWeibull`.
5. **`sampleRepairTime(dist: RepairDistribution, rng: () => number): number`**:
   - If `dist.mttrHours === 0`: return `0` (without consuming `rng`).
   - If `dist.type === 'fixed'`: return `dist.mttrHours` (without consuming `rng`).
   - If `dist.type === 'exponential'`: return `sampleExponential(dist.mttrHours, rng)`.

### 2.4 Analytical RBD Availability (`src/domain/analytical.ts`)
- `calculateUnitAnalyticalAvailability(unit: UnitConfig): number`:
  - Computes `mttf = getImpliedMttfHours(unit.failureDist)` and `mttr = unit.repairDist.mttrHours`.
  - Validates finite `mttf > 0` and finite `mttr >= 0` (throwing `DomainValidationError` otherwise).
  - Returns `1` if `mttr === 0`, else `mttf / (mttf + mttr)`.
  - Represents intrinsic steady-state unit availability (independent of scheduled PM).
- `calculateStageAnalyticalAvailability(stage: StageConfig): number`:
  - Preserves exact `series`, `parallel`, and `k-out-of-n` 1D DP logic.
- `calculateAnalyticalAvailability(stages: readonly StageConfig[]): number`:
  - Product of stage availabilities.

### 2.5 Discrete-Event Monte Carlo Semantics (`src/domain/simulator.ts`)

#### A. Domain Validation (`validateDomainConfig`)
Before entering the simulation loop, `validateDomainConfig(config)` MUST validate every field of `SimulationConfig`, `StageConfig`, and `UnitConfig` and throw `DomainValidationError` on violation (preventing infinite loops, `NaN`, or invalid states for direct domain callers):
- `horizonHours`: finite number `> 0`.
- `iterations`: integer `>= 1`.
- `seed`: uint32 integer (`0 <= seed <= 4_294_967_295`).
- `flowUnit`: one of `'MMscfd' | 'bbl/d' | '%' | 't/d'`.
- `plantDesignRate`: `null` or finite number `> 0`.
- `stages`: non-empty array (`stages.length >= 1`), unique stage `id`s.
- For each stage:
  - `units`: non-empty array (`units.length >= 1`), unique unit `id`s within stage.
  - `redundancy`: `'series' | 'parallel' | 'k-out-of-n'`.
  - `requiredUnits`:
    - `'series'`: must equal `units.length`.
    - `'parallel'`: must equal `1`.
    - `'k-out-of-n'`: integer with `1 <= requiredUnits <= units.length`.
  - `degradedCredit`: must NOT be `true` when `redundancy` is `'series'` or `'parallel'`.
- For each unit:
  - `equipmentType`: valid `EquipmentType` (`isEquipmentType(unit.equipmentType)`).
  - `capacity`: finite number `> 0`.
  - `failureDist`:
    - `type === 'exponential'`: finite `mttfHours > 0`.
    - `type === 'weibull'`: finite `beta > 0` and finite `etaHours > 0`.
  - `repairDist`:
    - `type === 'exponential' | 'fixed'` with finite `mttrHours >= 0`.
  - `pm`: `null` or `{ intervalHours, durationHours, startOffsetHours }` where `intervalHours` is finite `> 0`, `durationHours` is finite with `0 < durationHours < intervalHours`, and `startOffsetHours` is finite `>= 0`.

#### B. Stage Output, System Throughput, Target Rate & Production Availability
At any continuous time $t$:
- Each stage $s$ has $n_s = \text{stage.units.length}$ units, `upCount` ($0 \le \text{upCount} \le n_s$) units in state `'UP'`, and `sumUpCapacity` $= \sum_{u \in s, u.\text{state}=\text{'UP'}} u.\text{capacity}$.
- Effective `requiredUnits` for stage $s$:
  - `'series'`: $n_s$
  - `'parallel'`: $1$
  - `'k-out-of-n'`: `stage.requiredUnits` ($1 \le k \le n_s$)
- **Stage Operational Status**: `stageIsUp = (upCount >= requiredUnits)`.
- **Stage Output (`stageOutput_s(t)`)**:
  - If `upCount >= requiredUnits`: `stageOutput_s(t) = sumUpCapacity`.
  - Else if `stage.redundancy === 'k-out-of-n' && stage.degradedCredit`: `stageOutput_s(t) = sumUpCapacity`.
  - Else: `stageOutput_s(t) = 0`.
- **System Operational Status (`isSystemOperational`)**: `true` iff every stage has `stageIsUp === true`.
- **System Throughput (`throughput(t)`)**:
  - `bottleneck = Math.min(...stageOutputs)`
  - `throughput(t) = config.plantDesignRate !== null ? Math.min(config.plantDesignRate, bottleneck) : bottleneck`
- **Nominal / Target Plant Rate (`targetRate`)**:
  - Let `maxBottleneckCapacity = Math.min(...stages.map(s => sum(u.capacity for u in s.units)))`.
  - `targetRate = config.plantDesignRate !== null ? config.plantDesignRate : maxBottleneckCapacity`.
  - Guaranteed `targetRate > 0` because every unit has `capacity > 0` and `plantDesignRate > 0`.
- **Per-Iteration & Summary Production Metrics**:
  - Over interval `dt = tNext - t > 0`:
    - Accumulate `iterDeliveredCapacityHours += throughput * dt`.
    - Accumulate per-stage `stageDeliveredCapacityHours[s] += stageOutput_s * dt` and `stageUpHours[s] += stageIsUp ? dt : 0`.
    - If `throughput < targetRate`: let `minOut = Math.min(...stageOutputs)`. For every stage `s` where `stageOutputs[s] === minOut && stageOutputs[s] < targetRate`, accumulate `stageBottleneckHours[s] += dt`.
  - `iterDeliveredCapacity = iterDeliveredCapacityHours / horizonHours`.
  - `iterProductionAvailability = Math.min(1, Math.max(0, iterDeliveredCapacity / targetRate))`.
  - Across iterations:
    - `meanDeliveredCapacity = sum(iterDeliveredCapacity) / iterations`.
    - `meanLostCapacity = Math.max(0, targetRate - meanDeliveredCapacity)`.
    - `meanProductionAvailability = Math.min(1, sum(iterProductionAvailabilities) / iterations)`.
    - `meanLostProductionHours = Math.max(0, (1 - meanProductionAvailability) * horizonHours)`.
    - For each stage `s`:
      - `nominalCapacity = sum(u.capacity for u in stage.units)`
      - `meanOperationalAvailability = totalStageUpHours / (iterations * horizonHours)`
      - `meanDeliveredCapacity = totalStageDeliveredCapacityHours / (iterations * horizonHours)`
      - `bottleneckShare = totalStageBottleneckHours / (iterations * horizonHours)` (fraction of horizon during which stage `s` was a binding bottleneck below `targetRate`).

#### C. Unit State Machine & Planned Maintenance (PM)
Each unit runtime holds one of three mutually exclusive states:
`type UnitState = 'UP' | 'UNPLANNED_DOWN' | 'PLANNED_DOWN'`

At the start of each iteration ($t = 0$):
- `state = 'UP'`
- `nextFailureTime = sampleFailureTime(unit.failureDist, rng)`
- `nextRepairEndTime = Infinity`
- `nextPmStartTime = unit.pm !== null ? unit.pm.startOffsetHours : Infinity`
- `nextPmEndTime = Infinity`
- `nextEventTime = Math.min(nextFailureTime, nextPmStartTime)`

Inside `while (t < config.horizonHours)`:
1. `tNext = Math.min(min_u(u.nextEventTime), config.horizonHours)`, `dt = Math.max(0, tNext - t)`.
2. For `dt > 0`:
   - Accumulate unit `totalPlannedDownHours` (when `state === 'PLANNED_DOWN'`) and `totalUnplannedDownHours` (when `state === 'UNPLANNED_DOWN'`).
   - Total unit downtime: `totalDownHours = totalPlannedDownHours + totalUnplannedDownHours`.
   - If `!isSystemOperational`:
     - Accumulate `totalSystemDowntimeHours += dt`.
     - **System Planned vs Unplanned Downtime Partition (Counterfactual Rule)**:
       Check `wouldBeUpWithoutPm`: evaluate operational status using `(upCount + plannedDownCount)` per stage (treating `'PLANNED_DOWN'` units as `'UP'`, keeping `'UNPLANNED_DOWN'` units `'DOWN'`).
       - If `wouldBeUpWithoutPm === true`: PM outages are causally responsible for the system being down -> `totalSystemPlannedDowntimeHours += dt`.
       - Else (unplanned failures alone keep the system down): `totalSystemUnplannedDowntimeHours += dt`.
       - Summary calculation:
         - `meanPlannedDowntimeHours = totalSystemPlannedDowntimeHours / iterations`
         - `meanUnplannedDowntimeHours = totalSystemUnplannedDowntimeHours / iterations`
         - `meanDowntimeHours = meanPlannedDowntimeHours + meanUnplannedDowntimeHours`
         This guarantees exact IEEE-754 identity `meanPlannedDowntimeHours + meanUnplannedDowntimeHours === meanDowntimeHours` (with `totalSystemDowntimeHours / iterations` matching within `<= 1e-12`).
     - For each unit with `state !== 'UP'`: `totalDownWhileSystemDownHours += dt`.
3. Set `t = tNext`; if `t >= config.horizonHours` break.
4. Record `wasSystemUp = isSystemOperational(...)`.
5. Process all units with `unitRuntime.nextEventTime <= t` (incrementing `totalEvents += 1` per event and throwing `SimulationBudgetError` if `totalEvents > MAX_TOTAL_EVENTS`):
   - **If `state === 'UP'`**:
     - If `nextFailureTime <= t` (unplanned failure takes precedence on exact tie):
       - `state = 'UNPLANNED_DOWN'`, decrement stage `upCount`, `totalFailureCount += 1`, `nextFailureTime = Infinity`.
       - If `unit.repairDist.mttrHours === 0`: push to `zeroMttrFailedUnits`.
       - Else: `nextRepairEndTime = t + sampleRepairTime(unit.repairDist, rng)`.
     - Else (`nextPmStartTime <= t`, scheduled PM triggers):
       - `state = 'PLANNED_DOWN'`, decrement stage `upCount`, `totalPmCount += 1`.
       - Cancel pending wear-out clock: `nextFailureTime = Infinity`.
       - `nextPmEndTime = t + unit.pm.durationHours`.
       - Advance `nextPmStartTime` on its calendar schedule (`startOffset + m * interval`) to the first slot strictly `> nextPmEndTime`:
         `while (nextPmStartTime <= nextPmEndTime) { nextPmStartTime += unit.pm.intervalHours; }`.
   - **Else if `state === 'PLANNED_DOWN'` (`nextPmEndTime <= t`)**:
     - `nextPmEndTime = Infinity`.
     - `state = 'UP'`, increment stage `upCount`.
     - **As-good-as-new wear-out reset**: `nextFailureTime = t + sampleFailureTime(unit.failureDist, rng)`.
   - **Else (`state === 'UNPLANNED_DOWN'` and `nextRepairEndTime <= t`)**:
     - `nextRepairEndTime = Infinity`.
     - If `unit.pm !== null && nextPmStartTime <= t` (a calendar PM slot fell due while unit was under corrective repair):
       - Transition directly `'UNPLANNED_DOWN'` -> `'PLANNED_DOWN'` (prevents phantom UP/DOWN flip in `totalSystemFailureCount`).
       - `totalPmCount += 1`.
       - `nextPmEndTime = t + unit.pm.durationHours`.
       - Advance `nextPmStartTime` strictly `> nextPmEndTime`: `while (nextPmStartTime <= nextPmEndTime) { nextPmStartTime += unit.pm.intervalHours; }`.
     - Else:
       - `state = 'UP'`, increment stage `upCount`.
       - `nextFailureTime = t + sampleFailureTime(unit.failureDist, rng)`.
   - Recompute `nextEventTime` for the unit (`min(nextFailureTime, nextPmStartTime)` if `'UP'`, `nextRepairEndTime` if `'UNPLANNED_DOWN'`, `nextPmEndTime` if `'PLANNED_DOWN'`).
6. Check `isSystemUpNow`; if `wasSystemUp && !isSystemUpNow`, `totalSystemFailureCount += 1`.
7. Process `zeroMttrFailedUnits`:
   - For each unit: if `unit.pm !== null && nextPmStartTime <= t`, transition directly to `'PLANNED_DOWN'` (as above); else set `state = 'UP'`, increment `upCount`, sample `nextFailureTime = t + sampleFailureTime(...)`, update `nextEventTime`.

#### D. Floating-Point & Zero Safety
- Normalize all `-0` values to `0` (`v === 0 ? 0 : v`).
- Clamp availabilities to `[0, 1]`.
- `criticalityIndex = totalSystemDowntimeHours === 0 ? 0 : unit.totalDownWhileSystemDownHours / totalSystemDowntimeHours`.
- Preserve 10-bin histogram and P10/P50/P90 linear interpolation over `iterOperationalAvailabilities`.

### 2.6 Validation Rules & Bounds (`src/application/validation.ts`)
`validateSimulationInput(input: unknown, seedProvider: SeedProvider): SimulationConfig` constructs fresh plain objects (immune to `__proto__`/`constructor`/`prototype` pollution):

| Field | Required | Allowed Type / Range | Default |
| --- | --- | --- | --- |
| `horizonHours` | No | Finite number, `1 <= v <= 87_600` | `8760` |
| `iterations` | No | Integer, `1 <= v <= 10_000` | `1000` |
| `seed` | No | Integer, `0 <= v <= 4_294_967_295` | `seedProvider.nextSeed()` |
| `flowUnit` | No | `'MMscfd' \| 'bbl/d' \| '%' \| 't/d'` | `'MMscfd'` |
| `plantDesignRate` | No | `null` or finite number, `0 < v <= 1_000_000_000` | `null` |
| `stages` | Yes | Array, `1 <= length <= 20`, total units `1 <= total <= 100` | — |
| `stage.id` | Yes | Trimmed string `1..100`, unique across stages | — |
| `stage.name` | Yes | Trimmed string `1..100` | — |
| `stage.redundancy` | Yes | `'series' \| 'parallel' \| 'k-out-of-n'` | — |
| `stage.requiredUnits` | Conditional | `series`: `units.length`; `parallel`: `1`; `k-out-of-n`: integer `1..units.length` (required) | `units.length` (`series`), `1` (`parallel`) |
| `stage.degradedCredit` | No | Boolean; must NOT be `true` for `series` or `parallel` | `false` |
| `stage.units` | Yes | Array, `1 <= length <= 50` | — |
| `unit.id` | Yes | Trimmed string `1..100`, unique within stage | — |
| `unit.name` | Yes | Trimmed string `1..100` | — |
| `unit.equipmentType` | Yes | One of the 8 `EquipmentType` values | — |
| `unit.capacity` | Yes | Finite number, `0 < v <= 1_000_000_000` | — |
| `unit.failureDist` | Yes | `{ type: 'exponential', mttfHours: 1..1_000_000 }` OR `{ type: 'weibull', beta: 0.2..20, etaHours: 1..1_000_000 }` | — |
| `unit.repairDist` | Yes | `{ type: 'exponential' \| 'fixed', mttrHours: 0..100_000 }` | — |
| `unit.pm` | No | `null` or `{ intervalHours: 1..87_600, durationHours: > 0 && < intervalHours, startOffsetHours: 0..87_600 }` | `null` |

### 2.7 HTTP API Contract (`src/web/app.ts` & `src/web/httpErrors.ts`)
- `GET /health` -> `200` `{"status":"ok","service":"rambit","uptimeSeconds":<number>}`
- `POST /api/simulate`:
  - `MAX_BODY_BYTES = 65_536` (100 units with full metadata serializes to ~30–45 KiB, safely under 64 KiB).
  - `Content-Type` must match `application/json` (else `415 UNSUPPORTED_MEDIA_TYPE`).
  - Body > `65_536` bytes -> `413 PAYLOAD_TOO_LARGE` (`Connection: close`).
  - Malformed JSON -> `400 INVALID_JSON`.
  - `ApplicationValidationError` / `DomainValidationError` -> `400 VALIDATION_ERROR` (with `details`).
  - `SimulationBudgetError` -> `422 SIMULATION_BUDGET_EXCEEDED`.
  - Unknown route -> `404 NOT_FOUND`; wrong method -> `405 METHOD_NOT_ALLOWED` with `Allow`.
- Static Web UI routes (allowlisted, served from compiled `dist/web/public/` or `src/web/public/` via `import.meta.dirname`, zero path traversal):
  - `GET /` -> `text/html; charset=utf-8` + strict `Content-Security-Policy`
  - `GET /styles.css` -> `text/css; charset=utf-8`
  - `GET /app.js` -> `application/javascript; charset=utf-8`
  - `GET /js/<module>.js` (whitelisted: `icons.js`, `math.js`, `presets.js`, `storage.js`, `builder.js`, `inspector.js`, `results.js`) -> `application/javascript; charset=utf-8`

---

## 3. Frontend Architecture, Packaging & UX Contracts (`src/web/`)

### 3.1 Build & Asset Packaging
- Put modular frontend assets in `src/web/public/`:
  - `src/web/public/index.html`
  - `src/web/public/styles.css`
  - `src/web/public/app.js` (ES module entrypoint + `/api/simulate` runner + tab/hash router + theme toggle + export/import)
  - `src/web/public/js/icons.js` (all 8 P&ID SVG icons via `createElementNS`, plus directional flow arrow SVG helpers)
  - `src/web/public/js/math.js` (client-side Lanczos Gamma + Weibull implied MTTF calculation + number formatting)
  - `src/web/public/js/presets.js` (default Gas Compression Facility, Offshore 2-Train Compression, Single-Train Boost Station, Blank Start, plus equipment default catalog)
  - `src/web/public/js/storage.js` (`localStorage` auto-save/load for `rambit.plantConfig.v1` and `rambit.theme`, wrapping all `localStorage` reads/writes in `try/catch` for `QuotaExceededError`/`SecurityError`/disabled storage, strictly validating loaded and imported JSON schema—rejecting legacy pre-v2 payloads lacking `equipmentType`/`capacity`/`failureDist`/`repairDist`—and falling back gracefully to the default Gas Compression Facility)
  - `src/web/public/js/builder.js` (dot-grid schematic canvas, stage columns, manifold rails, `+`/`-` interactions, quick equipment picker)
  - `src/web/public/js/inspector.js` (slide-over Inspector Drawer / mobile bottom sheet for unit & stage editing)
  - `src/web/public/js/results.js` (color-coded criticality map, KPI cards, 10-bin histogram, bad-actor Pareto chart, unit table)
- Update `package.json`: `"build": "tsc -p tsconfig.build.json && node scripts/copy-assets.mjs"` (using new `scripts/copy-assets.mjs` to recursively copy `src/web/public` -> `dist/web/public` so `Dockerfile`'s `COPY --from=builder /app/dist ./dist` works seamlessly).
- Update `eslint.config.mjs`: add `disableTypeChecked` + `globals.browser` override for `src/web/public/**/*.js` so ESLint lints all browser JS without `projectService` errors.
- Remove obsolete `src/web/views/home.ts` once `src/web/app.ts` serves `src/web/public/`.

### 3.2 UI & UX Requirements Checklist
1. **Top Navigation & Hash Sync**:
   - Tabs: `"System Builder"` (`#builder`) and `"Simulation Results"` (`#results`).
   - Clicking a tab updates `window.location.hash`; `hashchange` and initial load respect the hash.
   - Clicking `"Run Simulation"` posts to `/api/simulate` and upon `200 OK` stores `lastResult`, renders Results, and switches hash/tab to `#results`.
   - Top bar includes Presets selector, Export JSON button, Import JSON button (with hidden file input), and Light/Dark Theme toggle.
2. **Stage-Column P&ID Builder (`#builder`)**:
   - Dot-grid background canvas (`radial-gradient`), horizontal left-to-right stage columns.
   - `+` insert-stage buttons between stages and at the right end (plus centered "+ Add First Stage" when stages array is empty in `Blank Start`); clicking opens the Quick Equipment Picker with all 8 equipment icons and defaults.
   - Parallel manifold pipe rails (vertical inlet/outlet rails + branch lines + directional SVG arrowheads) connecting stacked unit cards inside each stage.
   - Unit card shows: P&ID SVG icon, unit name, capacity (`MMscfd`, etc.) + MTTF (or implied Weibull MTTF), PM badge (`PM <interval>h`) when enabled, and `-` remove button.
   - Clicking `-` removes the unit; if last unit in stage, removes the stage (and clamps `requiredUnits` when other units remain). If the deleted unit or stage is currently selected in the Inspector Drawer, immediately clear the selection and close/reset the drawer cleanly without dereferencing `undefined`.
   - `+` button below each stage clones the last unit in parallel; if stage had 1 unit in `series`, automatically switches redundancy to `'parallel'` (`1-of-n`).
3. **Inspector Drawer & Bottom Action Bar**:
   - Clicking a unit card or stage header opens/updates the Inspector Drawer (`right` slide-over on desktop keeping canvas visible; `bottom sheet` on `<= 768px` mobile).
   - Drawer edits stage properties (`name`, `redundancy`, `requiredUnits`, `degradedCredit`) and unit properties (`name`, `equipmentType`, `capacity`, `failureDist` Exponential/Weibull with live Implied MTTF, `repairDist` Exponential/Fixed, `pm` toggle + `intervalHours`, `durationHours`, `startOffsetHours`).
   - Bottom action bar provides `flowUnit`, optional `plantDesignRate`, simulation parameters (`horizonHours`, `iterations`, optional `seed`), status/error region, and prominent `"Run Simulation"` button. Clicking `"Run Simulation"` when `stages.length === 0` (e.g., `Blank Start` or all stages removed) displays a clear inline validation error in the status/error banner and does not send an invalid `/api/simulate` request.
4. **Default Gas Compression Facility**:
   - 5 stages (`flowUnit: 'MMscfd'`, `plantDesignRate: 120`, `horizonHours: 8760`, `iterations: 1000`):
     1. `Wellhead Gathering` (`k-out-of-n`, 2-of-3, `degradedCredit: true`, 3x `wellhead` @ 60 MMscfd)
     2. `Inlet Separation` (`parallel`, 1-of-2, 2x `separator` @ 120 MMscfd, staggered PM)
     3. `Gas Compression` (`k-out-of-n`, 2-of-3, `degradedCredit: true`, 3x `compressor` @ 60 MMscfd, Weibull wear-out + staggered PM)
     4. `Discharge Cooling` (`parallel`, 1-of-2, 2x `cooler` @ 120 MMscfd, Fixed repair)
     5. `Export Pumping` (`k-out-of-n`, 2-of-3, `degradedCredit: true`, 3x `pump` @ 60 MMscfd, Weibull + staggered PM)
5. **Results Summary View (`#results`)**:
   - **Color-coded graphical criticality map**: stage-column P&ID view coloring units (`< 5%` low/green, `5%–25%` moderate/amber, `>= 25%` critical/red) and showing stage availability & bottleneck share.
   - **KPI cards**: Operational Availability (with P10/P50/P90), Production Availability (with Analytical RBD Intrinsic), Delivered vs Lost Capacity (`flowUnit` vs Target Rate), Planned vs Unplanned Downtime (plus total downtime & trips), Mean Lost Production (outage hours), Std Dev & Seed.
   - **10-bin Availability Histogram**.
   - **Bad-Actor Pareto Chart**: units sorted descending by `criticalityIndex` with bar + cumulative contribution percentage. Because multiple units in parallel or series can share outage intervals (so raw `sum(criticalityIndex)` can exceed `1.0`), normalize each unit's Pareto share by `sum(criticalityIndex)` when `sum > 0` (so cumulative contribution spans `0%–100%`), and render `0%` when `sum === 0`.
   - **Unit Reliability & Criticality Table**: Unit, Stage, Capacity, Availability, Planned Down (h), Unplanned Down (h), Failures, Criticality Index.

---

## 4. Milestone Breakdown & Disjoint File Ownership

### Milestone 1: Domain Engine Expansion, Tech Spec & ADR
- **Owned Files**:
  - `docs/specs/oil-gas-pid-simulator.md` (new)
  - `DECISIONS.md` (append `ADR-0003`)
  - `src/domain/equipment.ts` (new)
  - `src/domain/types.ts`
  - `src/domain/prng.ts`
  - `src/domain/analytical.ts`
  - `src/domain/simulator.ts`
  - `src/domain/index.ts`
  - `tests/unit/prng.test.ts`
  - `tests/unit/analytical.test.ts`
  - `tests/unit/simulator.test.ts`
  - `tests/unit/challenger.test.ts` (pure-domain challenger probes only; relocate `simulateAvailability`/`ApplicationValidationError` challenger probes to `tests/unit/simulateAvailability.test.ts` in Milestone 2 while preserving/increasing `it(` count in `challenger.test.ts`)
  - `tests/fixtures/simulation-baseline.json`
  - `tests/fixtures/simulation-non-zero-mttr.json`
  - `tests/fixtures/simulation-weibull-pm.json` (new)
- **Verification**: Run targeted domain Vitest suites (`npx vitest run tests/unit/prng.test.ts tests/unit/analytical.test.ts tests/unit/simulator.test.ts tests/unit/challenger.test.ts`). Full-repo `scripts/verify.ps1` (`typecheck` + `lint` + all tests) completes after Milestone 2 aligns `src/application/` with the expanded domain types.

### Milestone 2: Application Validation & HTTP Simulation API
- **Owned Files**:
  - `src/application/validation.ts`
  - `src/application/simulateAvailability.ts`
  - `src/application/index.ts`
  - `tests/unit/simulateAvailability.test.ts` (includes relocated application validation & prototype-pollution challenger probes)
  - `tests/integration/simulateApi.test.ts`
  - `tests/integration/challengerApi.test.ts` (API concurrency, payload limit, method/header, and prototype-pollution probes; preserve/increase `it(` count when moving `/app.js` sink check to `webUi.test.ts` in Milestone 3)
  - `tests/fixtures/api-simulate-response.json`

### Milestone 3: Graphical P&ID Frontend, Packaging & Asset Serving
- **Owned Files**:
  - `eslint.config.mjs`
  - `package.json`
  - `scripts/copy-assets.mjs` (new)
  - `src/web/app.ts`
  - `src/web/views/home.ts` (delete once replaced by `src/web/public/`)
  - `src/web/public/index.html` (new)
  - `src/web/public/styles.css` (new)
  - `src/web/public/app.js` (new)
  - `src/web/public/js/icons.js` (new)
  - `src/web/public/js/math.js` (new)
  - `src/web/public/js/presets.js` (new)
  - `src/web/public/js/storage.js` (new)
  - `src/web/public/js/builder.js` (new)
  - `src/web/public/js/inspector.js` (new)
  - `src/web/public/js/results.js` (new)
  - `tests/integration/webUi.test.ts` (owns all `/`, `/styles.css`, `/app.js`, and `/js/*.js` route, CSP, and forbidden-DOM-sink assertions)

### Milestone 4: Adversarial Testing, Pre-Merge Review & Local Docker Release
- `phase-tester`: Expand edge/characterization tests if gaps found, verify `scripts/verify.ps1`, Docker build, and live browser UI/API checks (zero console errors, zero failed network requests).
- `phase-adversarial-reviewer`: Read-only audit against `SPEC.md`, layer boundaries, CSP, XSS, and test integrity.
- `phase-release-docker` (`release-deployer`): Push `feat/oil-gas-pid-simulator`, open PR, pass CI + adversarial review, squash-merge to `main`, run `scripts/deploy-local.ps1`, and verify live `http://localhost:3000/health` and UI.

---

## 5. Initial Failing Test Plan (TDD)

Write and observe failing tests *before* implementing production code in each milestone:

1. **Milestone 1 Failing Tests**:
   - `tests/unit/prng.test.ts`: `gamma()` accuracy at `1, 1.5, 2, 3`, `sampleWeibull()` determinism & `beta=1` equivalence to exponential, `getImpliedMttfHours()`, `sampleRepairTime()` fixed vs exponential vs zero.
   - `tests/unit/analytical.test.ts`: Weibull unit analytical availability using implied MTTF.
   - `tests/unit/simulator.test.ts`: Capacity bottleneck + `plantDesignRate` capping, heterogeneous unit capacities with `degradedCredit`, Weibull wear-out + staggered PM resetting wear-out clock ("as-good-as-new"), Planned vs Unplanned downtime partition (`meanPlanned + meanUnplanned === meanDowntime`), `stageMetrics` bottleneck share, and new golden fixture `tests/fixtures/simulation-weibull-pm.json` + updated `simulation-baseline.json`.
   - `tests/unit/challenger.test.ts`: Pure-domain challenger probes (no `src/application/` imports): `validateDomainConfig` guards (invalid `beta`, `durationHours >= intervalHours`, negative `capacity`, mismatched `requiredUnits`), PM deferral during `UNPLANNED_DOWN`, `startOffsetHours = 0` boundary, zero-MTTR + PM interaction, `plantDesignRate > maxBottleneck` shortfall invariants, no `-0` across all new fields, and updated `simulation-non-zero-mttr.json`.
2. **Milestone 2 Failing Tests**:
   - `tests/unit/simulateAvailability.test.ts`: Validation for `flowUnit`, `plantDesignRate`, all 8 `equipmentType` values, `capacity > 0`, Weibull `beta`/`etaHours` bounds, `repairDist` (`exponential`/`fixed`), `pm` (`durationHours < intervalHours`, `startOffsetHours` bounds), plus relocated application prototype-pollution & edge-value challenger probes.
   - `tests/integration/simulateApi.test.ts` & `tests/integration/challengerApi.test.ts`: Updated `api-simulate-response.json` fixture, `400`/`413`/`415`/`422` error checks with expanded payload schema, concurrency, and `65_536`-byte boundary probes.
3. **Milestone 3 Failing Tests**:
   - `tests/integration/webUi.test.ts`: `GET /` strict CSP (no `unsafe-inline`), `GET /styles.css`, `GET /app.js`, and all `GET /js/*.js` routes return `200`, contain zero `innerHTML`/`outerHTML`/`insertAdjacentHTML`/`eval(`/`new Function`/`document.write`, include all 8 equipment types, and `npm run build` outputs runnable `dist/web/server.js` + `dist/web/public/`.

---

## 6. Acceptance Criteria & Verification Gates

- [ ] `npm run typecheck`, `npm run lint`, `npm run build`, and `npm test` pass with zero errors/warnings.
- [ ] `powershell -ExecutionPolicy Bypass -File scripts/verify.ps1` passes (`guardrails.py --self-test` + typecheck + lint + Vitest + test-count guard).
- [ ] `src/domain/` has zero imports from `application`, `infrastructure`, `web`, or `node:*`.
- [ ] Zero runtime dependencies in `package.json`; `npm audit --audit-level=high` clean.
- [ ] Strict CSP enforced with zero `unsafe-inline` and zero unsafe DOM/SVG sinks across all served JS modules.
- [ ] `docker build` succeeds as non-root `node`; `scripts/deploy-local.ps1` deploys cleanly and passes `GET /health`.
- [ ] Live browser verification against `http://localhost:3000` confirms Builder (dot-grid canvas, 8 P&ID icons, manifold rails, `+`/`-`, Inspector Drawer, Presets, `localStorage`, Export/Import, Dark/Light toggle) and Results (`#results` hash sync, criticality map, KPI cards, histogram, Pareto chart, unit table) work with zero console errors and zero failed network requests.
