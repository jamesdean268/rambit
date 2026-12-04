export function renderHomeHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <title>rambit — RAM &amp; Production Availability Simulator</title>
  <link rel="stylesheet" href="/styles.css">
  <script src="/app.js" defer></script>
</head>
<body>
  <header class="site-header">
    <div class="container header-inner">
      <div class="brand">
        <span class="brand-mark" aria-hidden="true">R</span>
        <div>
          <h1>rambit</h1>
          <p class="subtitle">RAM &amp; Production Availability Discrete-Event Simulator</p>
        </div>
      </div>
      <div class="header-meta">
        <span class="badge">In-Process Monte Carlo DES + Analytical RBD</span>
      </div>
    </div>
  </header>

  <main class="container layout-grid">
    <section class="panel config-panel" aria-labelledby="config-heading">
      <div class="panel-header">
        <h2 id="config-heading">Plant Topology &amp; Simulation Parameters</h2>
        <button type="button" id="reset-btn" class="btn btn-secondary">Reset Default Plant</button>
      </div>

      <form id="sim-form" aria-labelledby="config-heading" novalidate>
        <fieldset class="param-fieldset">
          <legend>Simulation Horizon &amp; Sampling</legend>
          <div class="param-grid">
            <div class="field">
              <label for="horizon-hours">Horizon (hours)</label>
              <input id="horizon-hours" name="horizonHours" type="number" min="1" max="87600" step="1" value="8760" required aria-describedby="horizon-hint">
              <span id="horizon-hint" class="hint">1 to 87,600 h (10 yrs)</span>
            </div>
            <div class="field">
              <label for="iterations">Iterations</label>
              <input id="iterations" name="iterations" type="number" min="1" max="10000" step="1" value="1000" required aria-describedby="iterations-hint">
              <span id="iterations-hint" class="hint">1 to 10,000 Monte Carlo runs</span>
            </div>
            <div class="field">
              <label for="seed-input">Seed (optional uint32)</label>
              <input id="seed-input" name="seed" type="number" min="0" max="4294967295" step="1" placeholder="Auto (CSPRNG)" aria-describedby="seed-hint">
              <span id="seed-hint" class="hint">Leave blank for fresh random seed</span>
            </div>
          </div>
        </fieldset>

        <div class="stages-toolbar">
          <h3>Process Stages (Series Chain)</h3>
          <button type="button" id="add-stage-btn" class="btn btn-secondary">+ Add Stage</button>
        </div>

        <div id="stages-container" class="stages-list"></div>

        <div class="form-actions">
          <button type="submit" id="run-btn" class="btn btn-primary">Run Simulation</button>
          <div id="status-message" class="status-text" role="status" aria-live="polite"></div>
        </div>

        <div id="error-banner" class="error-banner" role="alert" hidden></div>
      </form>
    </section>

    <section class="panel results-panel" aria-labelledby="results-heading">
      <div class="panel-header">
        <h2 id="results-heading">Simulation Output &amp; Reliability KPIs</h2>
        <span id="seed-badge" class="badge badge-muted">Awaiting run</span>
      </div>

      <div id="kpi-grid" class="kpi-grid" aria-live="polite">
        <article class="kpi-card">
          <h3>Operational Availability</h3>
          <p id="kpi-op-avail" class="kpi-value">—</p>
          <p class="kpi-sub">Time all stages meet k-of-n</p>
        </article>
        <article class="kpi-card">
          <h3>Production Availability</h3>
          <p id="kpi-prod-avail" class="kpi-value">—</p>
          <p class="kpi-sub">Throughput-weighted uptime</p>
        </article>
        <article class="kpi-card">
          <h3>Analytical RBD</h3>
          <p id="kpi-analytical" class="kpi-value">—</p>
          <p class="kpi-sub">Closed-form steady state</p>
        </article>
        <article class="kpi-card">
          <h3>P10 / P50 / P90</h3>
          <p id="kpi-percentiles" class="kpi-value kpi-value-sm">—</p>
          <p class="kpi-sub">Iteration operational quantiles</p>
        </article>
        <article class="kpi-card">
          <h3>Mean Lost Production</h3>
          <p id="kpi-lost-prod" class="kpi-value">—</p>
          <p class="kpi-sub">Equivalent outage hours</p>
        </article>
        <article class="kpi-card">
          <h3>Downtime &amp; Failures</h3>
          <p id="kpi-downtime" class="kpi-value kpi-value-sm">—</p>
          <p class="kpi-sub">Mean operational downtime / trips</p>
        </article>
      </div>

      <section class="subpanel" aria-labelledby="histogram-heading">
        <h3 id="histogram-heading">Operational Availability Distribution (10 Bins)</h3>
        <div id="histogram-chart" class="histogram-chart" role="img" aria-label="Availability distribution histogram"></div>
      </section>

      <section class="subpanel" aria-labelledby="criticality-heading">
        <h3 id="criticality-heading">Unit Reliability &amp; Criticality Breakdown</h3>
        <div tabindex="0" role="region" aria-labelledby="criticality-heading" class="table-wrapper">
          <table id="unit-table">
            <thead>
              <tr>
                <th scope="col">Unit</th>
                <th scope="col">Stage</th>
                <th scope="col">Mean Availability</th>
                <th scope="col">Mean Downtime (h)</th>
                <th scope="col">Mean Failures</th>
                <th scope="col">Criticality Index</th>
              </tr>
            </thead>
            <tbody id="unit-table-body"></tbody>
          </table>
        </div>
      </section>
    </section>
  </main>

  <footer class="site-footer">
    <div class="container">
      <p>rambit — Deterministic Continuous-Time Discrete-Event Monte Carlo Engine</p>
    </div>
  </footer>
</body>
</html>
`;
}

export function renderStylesCss(): string {
  return `:root {
  color-scheme: light dark;
  --bg-page-light: #f4f6f9;
  --bg-page-dark: #0e141b;
  --bg-surface-light: #ffffff;
  --bg-surface-dark: #161f29;
  --bg-subtle-light: #edf1f6;
  --bg-subtle-dark: #1e2936;
  --text-primary-light: #121923;
  --text-primary-dark: #edf2f7;
  --text-muted-light: #4a5568;
  --text-muted-dark: #9fb0c3;
  --border-light: #cdd6e1;
  --border-dark: #2c3a4b;
  --accent-light: #0f5cc0;
  --accent-dark: #58a6ff;
  --accent-contrast-light: #ffffff;
  --accent-contrast-dark: #071320;
  --danger-bg-light: #fef2f2;
  --danger-bg-dark: #3b1518;
  --danger-border-light: #dc2626;
  --danger-border-dark: #f87171;
  --danger-text-light: #991b1b;
  --danger-text-dark: #fecaca;
  --bar-track-light: #e2e8f0;
  --bar-track-dark: #243242;

  --bg-page: var(--bg-page-light);
  --bg-surface: var(--bg-surface-light);
  --bg-subtle: var(--bg-subtle-light);
  --text-primary: var(--text-primary-light);
  --text-muted: var(--text-muted-light);
  --border-color: var(--border-light);
  --accent: var(--accent-light);
  --accent-contrast: var(--accent-contrast-light);
  --danger-bg: var(--danger-bg-light);
  --danger-border: var(--danger-border-light);
  --danger-text: var(--danger-text-light);
  --bar-track: var(--bar-track-light);
}

@media (prefers-color-scheme: dark) {
  :root {
    --bg-page: var(--bg-page-dark);
    --bg-surface: var(--bg-surface-dark);
    --bg-subtle: var(--bg-subtle-dark);
    --text-primary: var(--text-primary-dark);
    --text-muted: var(--text-muted-dark);
    --border-color: var(--border-dark);
    --accent: var(--accent-dark);
    --accent-contrast: var(--accent-contrast-dark);
    --danger-bg: var(--danger-bg-dark);
    --danger-border: var(--danger-border-dark);
    --danger-text: var(--danger-text-dark);
    --bar-track: var(--bar-track-dark);
  }
}

@supports (color: light-dark(white, black)) {
  :root {
    --bg-page: light-dark(var(--bg-page-light), var(--bg-page-dark));
    --bg-surface: light-dark(var(--bg-surface-light), var(--bg-surface-dark));
    --bg-subtle: light-dark(var(--bg-subtle-light), var(--bg-subtle-dark));
    --text-primary: light-dark(var(--text-primary-light), var(--text-primary-dark));
    --text-muted: light-dark(var(--text-muted-light), var(--text-muted-dark));
    --border-color: light-dark(var(--border-light), var(--border-dark));
    --accent: light-dark(var(--accent-light), var(--accent-dark));
    --accent-contrast: light-dark(var(--accent-contrast-light), var(--accent-contrast-dark));
    --danger-bg: light-dark(var(--danger-bg-light), var(--danger-bg-dark));
    --danger-border: light-dark(var(--danger-border-light), var(--danger-border-dark));
    --danger-text: light-dark(var(--danger-text-light), var(--danger-text-dark));
    --bar-track: light-dark(var(--bar-track-light), var(--bar-track-dark));
  }
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

html {
  accent-color: var(--accent);
}

body {
  margin: 0;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  line-height: 1.5;
  background-color: var(--bg-page);
  color: var(--text-primary);
}

.container {
  max-inline-size: 1320px;
  margin-inline: auto;
  padding-inline: 1rem;
}

.site-header {
  background-color: var(--bg-surface);
  border-block-end: 1px solid var(--border-color);
  padding-block: 1rem;
}

.header-inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}

.brand {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.brand-mark {
  display: inline-grid;
  place-items: center;
  inline-size: 2.5rem;
  block-size: 2.5rem;
  border-radius: 0.5rem;
  background-color: var(--accent);
  color: var(--accent-contrast);
  font-weight: 700;
  font-size: 1.25rem;
}

.brand h1 {
  margin: 0;
  font-size: 1.35rem;
  line-height: 1.2;
}

.subtitle {
  margin: 0;
  font-size: 0.875rem;
  color: var(--text-muted);
}

.badge {
  display: inline-block;
  padding: 0.25rem 0.65rem;
  border-radius: 999px;
  border: 1px solid var(--border-color);
  background-color: var(--bg-subtle);
  font-size: 0.78rem;
  font-weight: 600;
}

.badge-muted {
  color: var(--text-muted);
}

.layout-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
  gap: 1.25rem;
  padding-block: 1.25rem;
  align-items: start;
}

@media (max-width: 980px) {
  .layout-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

.panel {
  background-color: var(--bg-surface);
  border: 1px solid var(--border-color);
  border-radius: 0.75rem;
  padding: 1.25rem;
}

.panel-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-block-end: 1rem;
}

.panel-header h2 {
  margin: 0;
  font-size: 1.125rem;
}

.param-fieldset {
  border: 1px solid var(--border-color);
  border-radius: 0.5rem;
  padding: 0.875rem;
  margin: 0 0 1rem 0;
}

.param-fieldset legend {
  padding-inline: 0.4rem;
  font-weight: 600;
  font-size: 0.9rem;
}

.param-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 0.75rem;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.field label {
  font-size: 0.85rem;
  font-weight: 600;
}

.hint {
  font-size: 0.75rem;
  color: var(--text-muted);
}

input[type="text"],
input[type="number"],
select {
  font: inherit;
  font-size: max(1rem, 0.95rem);
  padding: 0.45rem 0.6rem;
  min-block-size: 40px;
  border: 1px solid var(--border-color);
  border-radius: 0.4rem;
  background-color: var(--bg-surface);
  color: var(--text-primary);
  inline-size: 100%;
}

input:focus-visible,
select:focus-visible,
button:focus-visible,
.table-wrapper:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: 2px;
}

input:user-invalid {
  border-color: var(--danger-border);
}

.checkbox-field {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  min-block-size: 40px;
}

.checkbox-field input[type="checkbox"] {
  inline-size: 1.15rem;
  block-size: 1.15rem;
}

.btn {
  font: inherit;
  font-weight: 600;
  font-size: 0.9rem;
  padding: 0.5rem 0.9rem;
  min-block-size: 40px;
  border-radius: 0.45rem;
  border: 1px solid var(--border-color);
  cursor: pointer;
}

.btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.btn-primary {
  background-color: var(--accent);
  border-color: var(--accent);
  color: var(--accent-contrast);
}

.btn-secondary {
  background-color: var(--bg-subtle);
  color: var(--text-primary);
}

.btn-danger {
  background-color: var(--danger-bg);
  border-color: var(--danger-border);
  color: var(--danger-text);
}

.btn-sm {
  min-block-size: 34px;
  padding: 0.3rem 0.65rem;
  font-size: 0.82rem;
}

.stages-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-block-end: 0.75rem;
}

.stages-toolbar h3 {
  margin: 0;
  font-size: 1rem;
}

.stages-list {
  display: flex;
  flex-direction: column;
  gap: 0.875rem;
}

.stage-card {
  border: 1px solid var(--border-color);
  border-radius: 0.6rem;
  padding: 0.875rem;
  background-color: var(--bg-subtle);
}

.stage-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  margin-block-end: 0.75rem;
}

.stage-title {
  margin: 0;
  font-size: 0.95rem;
}

.stage-controls {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 0.65rem;
  margin-block-end: 0.75rem;
}

.units-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-block-end: 0.5rem;
}

.units-title {
  font-size: 0.85rem;
  font-weight: 600;
}

.units-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.unit-row {
  display: grid;
  grid-template-columns: minmax(120px, 1.4fr) repeat(2, minmax(85px, 1fr)) auto;
  gap: 0.5rem;
  align-items: end;
  background-color: var(--bg-surface);
  border: 1px solid var(--border-color);
  border-radius: 0.45rem;
  padding: 0.5rem;
}

@media (max-width: 600px) {
  .unit-row {
    grid-template-columns: minmax(0, 1fr);
  }
}

.form-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.875rem;
  margin-block-start: 1rem;
}

.status-text {
  font-size: 0.88rem;
  color: var(--text-muted);
}

.error-banner {
  margin-block-start: 0.875rem;
  padding: 0.75rem 0.9rem;
  border-radius: 0.5rem;
  border: 1px solid var(--danger-border);
  background-color: var(--danger-bg);
  color: var(--danger-text);
  font-size: 0.9rem;
}

.error-banner ul {
  margin: 0.4rem 0 0 1.25rem;
  padding: 0;
}

.kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 0.75rem;
  margin-block-end: 1.25rem;
}

.kpi-card {
  border: 1px solid var(--border-color);
  border-radius: 0.6rem;
  padding: 0.85rem;
  background-color: var(--bg-subtle);
}

.kpi-card h3 {
  margin: 0 0 0.25rem 0;
  font-size: 0.8rem;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--text-muted);
}

.kpi-value {
  margin: 0;
  font-size: 1.4rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.kpi-value-sm {
  font-size: 1.02rem;
}

.kpi-sub {
  margin: 0.2rem 0 0 0;
  font-size: 0.75rem;
  color: var(--text-muted);
}

.subpanel {
  margin-block-start: 1.25rem;
}

.subpanel h3 {
  margin: 0 0 0.65rem 0;
  font-size: 0.98rem;
}

.histogram-chart {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  padding: 0.75rem;
  border: 1px solid var(--border-color);
  border-radius: 0.5rem;
  background-color: var(--bg-subtle);
}

.hist-row {
  display: grid;
  grid-template-columns: 9.5rem minmax(0, 1fr) 4.2rem;
  align-items: center;
  gap: 0.6rem;
  font-size: 0.82rem;
  font-variant-numeric: tabular-nums;
}

.hist-label {
  color: var(--text-muted);
  white-space: nowrap;
}

.hist-track {
  block-size: 0.95rem;
  background-color: var(--bar-track);
  border-radius: 0.25rem;
  overflow: hidden;
}

.hist-fill {
  block-size: 100%;
  background-color: var(--accent);
  border-radius: 0.25rem;
  min-inline-size: 0;
}

.hist-count {
  text-align: end;
  font-weight: 600;
}

.table-wrapper {
  overflow: auto;
  max-inline-size: 100%;
  max-block-size: 420px;
  border: 1px solid var(--border-color);
  border-radius: 0.5rem;
  container-type: inline-size;
}

#unit-table {
  inline-size: 100%;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 0.86rem;
  font-variant-numeric: tabular-nums;
}

#unit-table thead {
  position: sticky;
  inset-block-start: 0;
  z-index: 2;
  background-color: var(--bg-subtle);
}

#unit-table th,
#unit-table td {
  padding: 0.55rem 0.65rem;
  text-align: start;
  border-block-end: 1px solid var(--border-color);
  white-space: nowrap;
}

#unit-table tbody th {
  position: sticky;
  inset-inline-start: 0;
  z-index: 1;
  background-color: var(--bg-surface);
  font-weight: 600;
}

@container (width < 560px) {
  #unit-table,
  #unit-table thead,
  #unit-table tbody,
  #unit-table tr,
  #unit-table th,
  #unit-table td {
    display: block;
  }

  #unit-table thead {
    display: none;
  }

  #unit-table tr {
    margin-block-end: 0.75rem;
    border: 1px solid var(--border-color);
    border-radius: 0.45rem;
    padding: 0.35rem;
    background-color: var(--bg-surface);
  }

  #unit-table tbody th {
    position: sticky;
    inset-block-start: 0;
    background-color: var(--bg-subtle);
    border-radius: 0.3rem;
  }

  #unit-table td {
    border-block-end: none;
    padding-block: 0.25rem;
  }

  #unit-table td::before {
    content: attr(data-label) ": ";
    font-weight: 600;
    color: var(--text-muted);
  }
}

.site-footer {
  padding-block: 1rem 1.5rem;
  color: var(--text-muted);
  font-size: 0.82rem;
  text-align: center;
}
`;
}

export function renderAppJs(): string {
  return `'use strict';

(function () {
  var nextUid = 1;

  function makeId(prefix) {
    var current = nextUid;
    nextUid += 1;
    return prefix + '-' + String(current);
  }

  function createDefaultPlant() {
    nextUid = 1;
    return {
      horizonHours: 8760,
      iterations: 1000,
      seedText: '',
      stages: [
        {
          id: makeId('stage'),
          name: 'Feed Compression',
          redundancy: 'series',
          requiredUnits: 1,
          degradedCredit: false,
          units: [
            { id: makeId('unit'), name: 'Compressor A', mttfHours: 1200, mttrHours: 16 }
          ]
        },
        {
          id: makeId('stage'),
          name: 'Gas Separation',
          redundancy: 'parallel',
          requiredUnits: 1,
          degradedCredit: false,
          units: [
            { id: makeId('unit'), name: 'Separator A', mttfHours: 1500, mttrHours: 12 },
            { id: makeId('unit'), name: 'Separator B', mttfHours: 1500, mttrHours: 12 }
          ]
        },
        {
          id: makeId('stage'),
          name: 'Export Pumping',
          redundancy: 'k-out-of-n',
          requiredUnits: 2,
          degradedCredit: true,
          units: [
            { id: makeId('unit'), name: 'Pump A', mttfHours: 900, mttrHours: 14 },
            { id: makeId('unit'), name: 'Pump B', mttfHours: 900, mttrHours: 14 },
            { id: makeId('unit'), name: 'Pump C', mttfHours: 900, mttrHours: 14 }
          ]
        }
      ]
    };
  }

  var state = createDefaultPlant();

  var form = document.getElementById('sim-form');
  var horizonInput = document.getElementById('horizon-hours');
  var iterationsInput = document.getElementById('iterations');
  var seedInput = document.getElementById('seed-input');
  var stagesContainer = document.getElementById('stages-container');
  var addStageBtn = document.getElementById('add-stage-btn');
  var resetBtn = document.getElementById('reset-btn');
  var runBtn = document.getElementById('run-btn');
  var statusEl = document.getElementById('status-message');
  var errorBanner = document.getElementById('error-banner');
  var seedBadge = document.getElementById('seed-badge');

  var kpiOpAvail = document.getElementById('kpi-op-avail');
  var kpiProdAvail = document.getElementById('kpi-prod-avail');
  var kpiAnalytical = document.getElementById('kpi-analytical');
  var kpiPercentiles = document.getElementById('kpi-percentiles');
  var kpiLostProd = document.getElementById('kpi-lost-prod');
  var kpiDowntime = document.getElementById('kpi-downtime');
  var histogramChart = document.getElementById('histogram-chart');
  var unitTableBody = document.getElementById('unit-table-body');

  function formatPct(value) {
    return (value * 100).toFixed(3) + '%';
  }

  function formatHours(value) {
    return value.toFixed(2) + ' h';
  }

  function clearError() {
    errorBanner.hidden = true;
    errorBanner.replaceChildren();
  }

  function showError(message, details) {
    errorBanner.replaceChildren();
    var title = document.createElement('strong');
    title.textContent = message;
    errorBanner.appendChild(title);

    if (Array.isArray(details) && details.length > 0) {
      var list = document.createElement('ul');
      for (var i = 0; i < details.length; i += 1) {
        var li = document.createElement('li');
        li.textContent = String(details[i]);
        list.appendChild(li);
      }
      errorBanner.appendChild(list);
    }

    errorBanner.hidden = false;
  }

  function normalizeStageDefaults(stage) {
    if (stage.redundancy === 'series') {
      stage.requiredUnits = stage.units.length;
      stage.degradedCredit = false;
    } else if (stage.redundancy === 'parallel') {
      stage.requiredUnits = 1;
      stage.degradedCredit = false;
    } else {
      if (!Number.isInteger(stage.requiredUnits) || stage.requiredUnits < 1) {
        stage.requiredUnits = 1;
      }
      if (stage.requiredUnits > stage.units.length) {
        stage.requiredUnits = stage.units.length;
      }
    }
  }

  function renderStages() {
    stagesContainer.replaceChildren();

    for (var sIdx = 0; sIdx < state.stages.length; sIdx += 1) {
      (function (stageIndex) {
        var stage = state.stages[stageIndex];
        normalizeStageDefaults(stage);

        var card = document.createElement('article');
        card.className = 'stage-card';

        var header = document.createElement('div');
        header.className = 'stage-header';

        var title = document.createElement('h4');
        title.className = 'stage-title';
        title.textContent = 'Stage ' + String(stageIndex + 1) + ': ' + stage.name;
        header.appendChild(title);

        var removeStageBtn = document.createElement('button');
        removeStageBtn.type = 'button';
        removeStageBtn.className = 'btn btn-danger btn-sm';
        removeStageBtn.textContent = 'Remove Stage';
        removeStageBtn.disabled = state.stages.length <= 1;
        removeStageBtn.addEventListener('click', function () {
          if (state.stages.length > 1) {
            state.stages.splice(stageIndex, 1);
            renderStages();
          }
        });
        header.appendChild(removeStageBtn);
        card.appendChild(header);

        var controls = document.createElement('div');
        controls.className = 'stage-controls';

        // Stage Name
        var nameField = document.createElement('div');
        nameField.className = 'field';
        var nameId = 'stage-name-' + String(stageIndex);
        var nameLabel = document.createElement('label');
        nameLabel.setAttribute('for', nameId);
        nameLabel.textContent = 'Stage Name';
        var nameInput = document.createElement('input');
        nameInput.type = 'text';
        nameInput.id = nameId;
        nameInput.required = true;
        nameInput.maxLength = 100;
        nameInput.value = stage.name;
        nameInput.addEventListener('input', function () {
          stage.name = nameInput.value;
          title.textContent = 'Stage ' + String(stageIndex + 1) + ': ' + (stage.name || 'Unnamed');
        });
        nameField.appendChild(nameLabel);
        nameField.appendChild(nameInput);
        controls.appendChild(nameField);

        // Redundancy Mode
        var redField = document.createElement('div');
        redField.className = 'field';
        var redId = 'stage-red-' + String(stageIndex);
        var redLabel = document.createElement('label');
        redLabel.setAttribute('for', redId);
        redLabel.textContent = 'Redundancy Mode';
        var redSelect = document.createElement('select');
        redSelect.id = redId;
        var modes = [
          { value: 'series', text: 'Series (all units)' },
          { value: 'parallel', text: 'Parallel (1-of-n)' },
          { value: 'k-out-of-n', text: 'k-out-of-n' }
        ];
        for (var m = 0; m < modes.length; m += 1) {
          var opt = document.createElement('option');
          opt.value = modes[m].value;
          opt.textContent = modes[m].text;
          if (stage.redundancy === modes[m].value) {
            opt.selected = true;
          }
          redSelect.appendChild(opt);
        }
        redSelect.addEventListener('change', function () {
          stage.redundancy = redSelect.value;
          normalizeStageDefaults(stage);
          renderStages();
        });
        redField.appendChild(redLabel);
        redField.appendChild(redSelect);
        controls.appendChild(redField);

        // Required Units (k)
        var reqField = document.createElement('div');
        reqField.className = 'field';
        var reqId = 'stage-req-' + String(stageIndex);
        var reqLabel = document.createElement('label');
        reqLabel.setAttribute('for', reqId);
        reqLabel.textContent = 'Required Units (k)';
        var reqInput = document.createElement('input');
        reqInput.type = 'number';
        reqInput.id = reqId;
        reqInput.min = '1';
        reqInput.max = String(stage.units.length);
        reqInput.step = '1';
        reqInput.value = String(stage.requiredUnits);
        reqInput.disabled = stage.redundancy !== 'k-out-of-n';
        reqInput.addEventListener('input', function () {
          var parsed = Number(reqInput.value);
          if (Number.isFinite(parsed)) {
            stage.requiredUnits = parsed;
          }
        });
        reqField.appendChild(reqLabel);
        reqField.appendChild(reqInput);
        controls.appendChild(reqField);

        // Degraded Credit
        var degField = document.createElement('div');
        degField.className = 'field';
        var degLabelTitle = document.createElement('span');
        degLabelTitle.className = 'units-title';
        degLabelTitle.textContent = 'Partial Throughput';
        var degWrap = document.createElement('div');
        degWrap.className = 'checkbox-field';
        var degId = 'stage-deg-' + String(stageIndex);
        var degInput = document.createElement('input');
        degInput.type = 'checkbox';
        degInput.id = degId;
        degInput.checked = Boolean(stage.degradedCredit);
        degInput.disabled = stage.redundancy !== 'k-out-of-n';
        degInput.addEventListener('change', function () {
          stage.degradedCredit = degInput.checked;
        });
        var degLabel = document.createElement('label');
        degLabel.setAttribute('for', degId);
        degLabel.textContent = 'Degraded credit';
        degWrap.appendChild(degInput);
        degWrap.appendChild(degLabel);
        degField.appendChild(degLabelTitle);
        degField.appendChild(degWrap);
        controls.appendChild(degField);

        card.appendChild(controls);

        // Units section
        var unitsHeader = document.createElement('div');
        unitsHeader.className = 'units-header';
        var unitsTitle = document.createElement('span');
        unitsTitle.className = 'units-title';
        unitsTitle.textContent = 'Equipment Units (' + String(stage.units.length) + ')';
        var addUnitBtn = document.createElement('button');
        addUnitBtn.type = 'button';
        addUnitBtn.className = 'btn btn-secondary btn-sm';
        addUnitBtn.textContent = '+ Add Unit';
        addUnitBtn.addEventListener('click', function () {
          stage.units.push({
            id: makeId('unit'),
            name: 'Unit ' + String(stage.units.length + 1),
            mttfHours: 1000,
            mttrHours: 12
          });
          normalizeStageDefaults(stage);
          renderStages();
        });
        unitsHeader.appendChild(unitsTitle);
        unitsHeader.appendChild(addUnitBtn);
        card.appendChild(unitsHeader);

        var unitsList = document.createElement('div');
        unitsList.className = 'units-list';

        for (var uIdx = 0; uIdx < stage.units.length; uIdx += 1) {
          (function (unitIndex) {
            var unit = stage.units[unitIndex];
            var row = document.createElement('div');
            row.className = 'unit-row';

            // Unit Name
            var uNameField = document.createElement('div');
            uNameField.className = 'field';
            var uNameId = 'unit-name-' + String(stageIndex) + '-' + String(unitIndex);
            var uNameLabel = document.createElement('label');
            uNameLabel.setAttribute('for', uNameId);
            uNameLabel.textContent = 'Unit Name';
            var uNameInput = document.createElement('input');
            uNameInput.type = 'text';
            uNameInput.id = uNameId;
            uNameInput.required = true;
            uNameInput.maxLength = 100;
            uNameInput.value = unit.name;
            uNameInput.addEventListener('input', function () {
              unit.name = uNameInput.value;
            });
            uNameField.appendChild(uNameLabel);
            uNameField.appendChild(uNameInput);
            row.appendChild(uNameField);

            // MTTF
            var mttfField = document.createElement('div');
            mttfField.className = 'field';
            var mttfId = 'unit-mttf-' + String(stageIndex) + '-' + String(unitIndex);
            var mttfLabel = document.createElement('label');
            mttfLabel.setAttribute('for', mttfId);
            mttfLabel.textContent = 'MTTF (h)';
            var mttfInput = document.createElement('input');
            mttfInput.type = 'number';
            mttfInput.id = mttfId;
            mttfInput.min = '1';
            mttfInput.max = '1000000';
            mttfInput.step = 'any';
            mttfInput.required = true;
            mttfInput.value = String(unit.mttfHours);
            mttfInput.addEventListener('input', function () {
              unit.mttfHours = Number(mttfInput.value);
            });
            mttfField.appendChild(mttfLabel);
            mttfField.appendChild(mttfInput);
            row.appendChild(mttfField);

            // MTTR
            var mttrField = document.createElement('div');
            mttrField.className = 'field';
            var mttrId = 'unit-mttr-' + String(stageIndex) + '-' + String(unitIndex);
            var mttrLabel = document.createElement('label');
            mttrLabel.setAttribute('for', mttrId);
            mttrLabel.textContent = 'MTTR (h)';
            var mttrInput = document.createElement('input');
            mttrInput.type = 'number';
            mttrInput.id = mttrId;
            mttrInput.min = '0';
            mttrInput.max = '100000';
            mttrInput.step = 'any';
            mttrInput.required = true;
            mttrInput.value = String(unit.mttrHours);
            mttrInput.addEventListener('input', function () {
              unit.mttrHours = Number(mttrInput.value);
            });
            mttrField.appendChild(mttrLabel);
            mttrField.appendChild(mttrInput);
            row.appendChild(mttrField);

            // Remove Unit
            var removeUnitBtn = document.createElement('button');
            removeUnitBtn.type = 'button';
            removeUnitBtn.className = 'btn btn-danger btn-sm';
            removeUnitBtn.textContent = 'Remove';
            removeUnitBtn.disabled = stage.units.length <= 1;
            removeUnitBtn.addEventListener('click', function () {
              if (stage.units.length > 1) {
                stage.units.splice(unitIndex, 1);
                normalizeStageDefaults(stage);
                renderStages();
              }
            });
            row.appendChild(removeUnitBtn);

            unitsList.appendChild(row);
          })(uIdx);
        }

        card.appendChild(unitsList);
        stagesContainer.appendChild(card);
      })(sIdx);
    }
  }

  function renderResults(result) {
    seedBadge.textContent = 'Seed: ' + String(result.seed);
    kpiOpAvail.textContent = formatPct(result.summary.meanOperationalAvailability);
    kpiProdAvail.textContent = formatPct(result.summary.meanProductionAvailability);
    kpiAnalytical.textContent = formatPct(result.analyticalSystemAvailability);
    kpiPercentiles.textContent =
      formatPct(result.summary.p10Availability) +
      ' / ' +
      formatPct(result.summary.p50Availability) +
      ' / ' +
      formatPct(result.summary.p90Availability);
    kpiLostProd.textContent = formatHours(result.summary.meanLostProductionHours);
    kpiDowntime.textContent =
      formatHours(result.summary.meanDowntimeHours) +
      ' / ' +
      result.summary.meanFailureCount.toFixed(2) +
      ' trips';

    // Histogram
    histogramChart.replaceChildren();
    var maxCount = 1;
    for (var i = 0; i < result.histogram.length; i += 1) {
      if (result.histogram[i].count > maxCount) {
        maxCount = result.histogram[i].count;
      }
    }

    for (var b = 0; b < result.histogram.length; b += 1) {
      var bin = result.histogram[b];
      var row = document.createElement('div');
      row.className = 'hist-row';

      var label = document.createElement('span');
      label.className = 'hist-label';
      label.textContent =
        (bin.rangeStart * 100).toFixed(2) + '% – ' + (bin.rangeEnd * 100).toFixed(2) + '%';

      var track = document.createElement('div');
      track.className = 'hist-track';
      var fill = document.createElement('div');
      fill.className = 'hist-fill';
      fill.style.width = ((bin.count / maxCount) * 100).toFixed(1) + '%';
      track.appendChild(fill);

      var countEl = document.createElement('span');
      countEl.className = 'hist-count';
      countEl.textContent = String(bin.count);

      row.appendChild(label);
      row.appendChild(track);
      row.appendChild(countEl);
      histogramChart.appendChild(row);
    }

    // Unit table
    unitTableBody.replaceChildren();
    for (var u = 0; u < result.unitMetrics.length; u += 1) {
      var metric = result.unitMetrics[u];
      var tr = document.createElement('tr');

      var unitHeader = document.createElement('th');
      unitHeader.scope = 'row';
      unitHeader.textContent = metric.unitName;
      tr.appendChild(unitHeader);

      var cells = [
        { label: 'Stage', text: metric.stageName },
        { label: 'Mean Availability', text: formatPct(metric.meanAvailability) },
        { label: 'Mean Downtime (h)', text: metric.meanDowntimeHours.toFixed(2) },
        { label: 'Mean Failures', text: metric.meanFailureCount.toFixed(2) },
        { label: 'Criticality Index', text: formatPct(metric.criticalityIndex) }
      ];

      for (var c = 0; c < cells.length; c += 1) {
        var td = document.createElement('td');
        td.setAttribute('data-label', cells[c].label);
        td.textContent = cells[c].text;
        tr.appendChild(td);
      }

      unitTableBody.appendChild(tr);
    }
  }

  function buildPayload() {
    var payload = {
      horizonHours: Number(horizonInput.value),
      iterations: Number(iterationsInput.value),
      stages: state.stages.map(function (stage) {
        var stageObj = {
          id: stage.id,
          name: stage.name,
          redundancy: stage.redundancy,
          units: stage.units.map(function (unit) {
            return {
              id: unit.id,
              name: unit.name,
              mttfHours: Number(unit.mttfHours),
              mttrHours: Number(unit.mttrHours)
            };
          })
        };
        if (stage.redundancy === 'k-out-of-n') {
          stageObj.requiredUnits = Number(stage.requiredUnits);
          stageObj.degradedCredit = Boolean(stage.degradedCredit);
        }
        return stageObj;
      })
    };

    var trimmedSeed = seedInput.value.trim();
    if (trimmedSeed.length > 0) {
      payload.seed = Number(trimmedSeed);
    }

    return payload;
  }

  async function runSimulation() {
    clearError();
    runBtn.disabled = true;
    statusEl.textContent = 'Running Monte Carlo simulation...';

    try {
      var response = await fetch('/api/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildPayload())
      });

      var data = await response.json();
      if (!response.ok) {
        var errInfo = data && data.error ? data.error : { message: 'Simulation request failed.' };
        showError(errInfo.message || 'Simulation failed.', errInfo.details);
        statusEl.textContent = 'Simulation failed.';
        return;
      }

      renderResults(data);
      statusEl.textContent =
        'Completed ' + String(data.iterations) + ' iterations over ' + String(data.horizonHours) + ' h.';
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Network error while calling /api/simulate.');
      statusEl.textContent = 'Request failed.';
    } finally {
      runBtn.disabled = false;
    }
  }

  addStageBtn.addEventListener('click', function () {
    state.stages.push({
      id: makeId('stage'),
      name: 'Stage ' + String(state.stages.length + 1),
      redundancy: 'series',
      requiredUnits: 1,
      degradedCredit: false,
      units: [
        { id: makeId('unit'), name: 'Unit 1', mttfHours: 1000, mttrHours: 12 }
      ]
    });
    renderStages();
  });

  resetBtn.addEventListener('click', function () {
    state = createDefaultPlant();
    horizonInput.value = String(state.horizonHours);
    iterationsInput.value = String(state.iterations);
    seedInput.value = '';
    clearError();
    renderStages();
    void runSimulation();
  });

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    void runSimulation();
  });

  renderStages();
  void runSimulation();
})();
`;
}
