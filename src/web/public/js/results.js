import { createEquipmentIcon } from './icons.js';
import { formatHours, formatNumber, formatPercent } from './math.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function svgEl(tag, attrs = {}, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    node.setAttribute(key, String(value));
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function criticalityClass(criticalityIndex) {
  if (criticalityIndex >= 0.25) {
    return 'crit-high';
  }
  if (criticalityIndex >= 0.05) {
    return 'crit-med';
  }
  return 'crit-low';
}

function renderKpiCard(title, value, subtext) {
  const card = el('article', 'kpi-card');
  card.append(el('h3', '', title), el('p', 'kpi-value', value), el('p', 'kpi-sub', subtext));
  return card;
}

function renderHistogramSvg(bins) {
  const width = 560;
  const height = 250;
  const padLeft = 44;
  const padRight = 16;
  const padTop = 22;
  const padBottom = 42;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'chart-svg',
    role: 'img',
    'aria-label': 'Operational Availability 10-bin Histogram',
  });

  const maxCount = Math.max(1, ...bins.map((b) => b.count));

  // Baseline axes
  svg.append(
    svgEl('line', {
      x1: padLeft,
      y1: padTop,
      x2: padLeft,
      y2: padTop + plotH,
      class: 'svg-axis-line',
    }),
    svgEl('line', {
      x1: padLeft,
      y1: padTop + plotH,
      x2: padLeft + plotW,
      y2: padTop + plotH,
      class: 'svg-axis-line',
    })
  );

  // Horizontal grid lines at 50% and 100%
  for (const frac of [0.5, 1]) {
    const y = padTop + plotH * (1 - frac);
    svg.append(
      svgEl('line', {
        x1: padLeft,
        y1: y,
        x2: padLeft + plotW,
        y2: y,
        class: 'svg-grid-line',
      }),
      svgEl(
        'text',
        { x: padLeft - 6, y: y + 3, 'text-anchor': 'end', class: 'svg-label' },
        String(Math.round(maxCount * frac))
      )
    );
  }

  const count = Math.max(1, bins.length);
  const slotW = plotW / count;
  const barW = Math.max(10, slotW - 8);

  bins.forEach((bin, idx) => {
    const barH = (bin.count / maxCount) * plotH;
    const x = padLeft + idx * slotW + (slotW - barW) / 2;
    const y = padTop + plotH - barH;

    svg.append(
      svgEl('rect', {
        x: x.toFixed(1),
        y: y.toFixed(1),
        width: barW.toFixed(1),
        height: Math.max(0, barH).toFixed(1),
        rx: 3,
        class: 'svg-bar',
      })
    );

    if (bin.count > 0) {
      svg.append(
        svgEl(
          'text',
          {
            x: (x + barW / 2).toFixed(1),
            y: Math.max(12, y - 5).toFixed(1),
            'text-anchor': 'middle',
            class: 'svg-value-label',
          },
          String(bin.count)
        )
      );
    }

    const label = `${Math.round(bin.rangeStart * 100)}–${Math.round(bin.rangeEnd * 100)}%`;
    svg.append(
      svgEl(
        'text',
        {
          x: (x + barW / 2).toFixed(1),
          y: padTop + plotH + 16,
          'text-anchor': 'middle',
          class: 'svg-label',
        },
        label
      )
    );
  });

  return svg;
}

function renderParetoSvg(unitMetrics) {
  const sorted = [...unitMetrics].sort((a, b) => b.criticalityIndex - a.criticalityIndex).slice(0, 10);
  const totalCrit = unitMetrics.reduce((acc, u) => acc + u.criticalityIndex, 0);

  const width = 560;
  const height = 250;
  const padLeft = 44;
  const padRight = 42;
  const padTop = 22;
  const padBottom = 56;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'chart-svg',
    role: 'img',
    'aria-label': 'Bad-Actor Pareto Chart by Criticality Index',
  });

  svg.append(
    svgEl('line', {
      x1: padLeft,
      y1: padTop,
      x2: padLeft,
      y2: padTop + plotH,
      class: 'svg-axis-line',
    }),
    svgEl('line', {
      x1: padLeft,
      y1: padTop + plotH,
      x2: padLeft + plotW,
      y2: padTop + plotH,
      class: 'svg-axis-line',
    }),
    svgEl('line', {
      x1: padLeft + plotW,
      y1: padTop,
      x2: padLeft + plotW,
      y2: padTop + plotH,
      class: 'svg-axis-line',
    })
  );

  const maxCrit = Math.max(0.01, ...sorted.map((u) => u.criticalityIndex));

  for (const frac of [0.5, 1]) {
    const y = padTop + plotH * (1 - frac);
    svg.append(
      svgEl('line', {
        x1: padLeft,
        y1: y,
        x2: padLeft + plotW,
        y2: y,
        class: 'svg-grid-line',
      }),
      svgEl(
        'text',
        { x: padLeft - 6, y: y + 3, 'text-anchor': 'end', class: 'svg-label' },
        `${Math.round(maxCrit * frac * 100)}%`
      ),
      svgEl(
        'text',
        { x: padLeft + plotW + 6, y: y + 3, 'text-anchor': 'start', class: 'svg-label' },
        `${Math.round(frac * 100)}%`
      )
    );
  }

  if (sorted.length === 0) {
    return svg;
  }

  const slotW = plotW / sorted.length;
  const barW = Math.max(12, Math.min(36, slotW - 10));
  let cumShare = 0;
  const points = [];

  sorted.forEach((unit, idx) => {
    const share = totalCrit > 0 ? unit.criticalityIndex / totalCrit : 0;
    cumShare = Math.min(1, cumShare + share);

    const barH = (unit.criticalityIndex / maxCrit) * plotH;
    const x = padLeft + idx * slotW + (slotW - barW) / 2;
    const y = padTop + plotH - barH;
    const cx = x + barW / 2;
    const cy = padTop + plotH * (1 - cumShare);
    points.push({ cx, cy, cumShare });

    svg.append(
      svgEl('rect', {
        x: x.toFixed(1),
        y: y.toFixed(1),
        width: barW.toFixed(1),
        height: Math.max(0, barH).toFixed(1),
        rx: 3,
        class: 'svg-pareto-bar',
      })
    );

    const shortName = unit.unitName.length > 10 ? `${unit.unitName.slice(0, 9)}…` : unit.unitName;
    svg.append(
      svgEl(
        'text',
        {
          x: cx.toFixed(1),
          y: padTop + plotH + 15,
          'text-anchor': 'middle',
          class: 'svg-label',
        },
        shortName
      ),
      svgEl(
        'text',
        {
          x: cx.toFixed(1),
          y: padTop + plotH + 28,
          'text-anchor': 'middle',
          class: 'svg-label',
        },
        `${(unit.criticalityIndex * 100).toFixed(1)}%`
      )
    );
  });

  if (points.length > 0) {
    const pathD = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.cx.toFixed(1)} ${p.cy.toFixed(1)}`)
      .join(' ');
    svg.append(svgEl('path', { d: pathD, class: 'svg-pareto-line' }));
    for (const p of points) {
      svg.append(
        svgEl('circle', {
          cx: p.cx.toFixed(1),
          cy: p.cy.toFixed(1),
          r: 3.2,
          class: 'svg-pareto-dot',
        })
      );
    }
  }

  return svg;
}

function renderCriticalityMap(result) {
  const card = el('section', 'results-panel-card');
  card.append(el('h3', '', 'Graphical Criticality Map'));

  const legend = el('div', 'crit-legend');
  for (const [cls, text] of [
    ['crit-low', 'Low (< 5% criticality)'],
    ['crit-med', 'Moderate (5%–25%)'],
    ['crit-high', 'Critical (≥ 25%)'],
  ]) {
    const item = el('span', 'crit-legend-item');
    item.append(el('span', `crit-swatch ${cls}`), el('span', '', text));
    legend.append(item);
  }
  card.append(legend);

  const unitsByStage = new Map();
  for (const unit of result.unitMetrics) {
    const list = unitsByStage.get(unit.stageId) ?? [];
    list.push(unit);
    unitsByStage.set(unit.stageId, list);
  }

  const scroll = el('div', 'crit-map-scroll');
  const row = el('div', 'crit-map-row');

  for (const stage of result.stageMetrics) {
    const col = el('div', 'crit-stage-col');
    col.append(
      el('div', 'crit-stage-title', stage.stageName),
      el(
        'div',
        'crit-stage-meta',
        `Avail ${formatPercent(stage.meanOperationalAvailability)} · Bottleneck ${formatPercent(stage.bottleneckShare, 1)}`
      )
    );

    const stageUnits = unitsByStage.get(stage.stageId) ?? [];
    for (const unit of stageUnits) {
      const pill = el('div', `crit-unit-pill ${criticalityClass(unit.criticalityIndex)}`);
      const left = el('span', 'crit-unit-left');
      left.append(createEquipmentIcon(unit.equipmentType, 20), el('span', 'crit-unit-name', unit.unitName));
      const pct = el('span', 'crit-unit-pct', formatPercent(unit.criticalityIndex, 1));
      pill.append(left, pct);
      col.append(pill);
    }

    row.append(col);
  }

  scroll.append(row);
  card.append(scroll);
  return card;
}

function renderUnitTable(result) {
  const card = el('section', 'results-panel-card');
  const heading = el('h3', '', 'Unit Reliability & Criticality Breakdown');
  heading.id = 'unit-breakdown-heading';
  card.append(heading);

  const wrapper = el('div', 'table-wrapper');
  wrapper.tabIndex = 0;
  wrapper.setAttribute('role', 'region');
  wrapper.setAttribute('aria-labelledby', 'unit-breakdown-heading');

  const table = el('table', 'data-table');
  const caption = el('caption', 'visually-hidden', 'Simulated unit availability, downtime, failures, and criticality index');
  table.append(caption);

  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  const headers = [
    ['Unit', false],
    ['Stage', false],
    [`Capacity (${result.summary.flowUnit})`, true],
    ['Availability', true],
    ['Planned Down (h)', true],
    ['Unplanned Down (h)', true],
    ['Failures', true],
    ['Criticality Index', true],
  ];
  for (const [label, isNum] of headers) {
    const th = el('th', isNum ? 'num' : '', label);
    th.scope = 'col';
    headRow.append(th);
  }
  thead.append(headRow);
  table.append(thead);

  const tbody = document.createElement('tbody');
  const sortedUnits = [...result.unitMetrics].sort((a, b) => b.criticalityIndex - a.criticalityIndex);

  for (const unit of sortedUnits) {
    const tr = document.createElement('tr');
    const unitTh = el('th', '', unit.unitName);
    unitTh.scope = 'row';
    tr.append(
      unitTh,
      el('td', '', unit.stageName),
      el('td', 'num', formatNumber(unit.capacity, 1)),
      el('td', 'num', formatPercent(unit.meanAvailability)),
      el('td', 'num', unit.meanPlannedDowntimeHours.toFixed(1)),
      el('td', 'num', unit.meanUnplannedDowntimeHours.toFixed(1)),
      el('td', 'num', unit.meanFailureCount.toFixed(2)),
      el('td', 'num', formatPercent(unit.criticalityIndex, 1))
    );
    tbody.append(tr);
  }

  table.append(tbody);
  wrapper.append(table);
  card.append(wrapper);
  return card;
}

export function renderResultsView(rootEl, result, onBackToBuilder) {
  if (!result) {
    const empty = el('div', 'results-empty');
    empty.append(
      el('h2', '', 'No Simulation Results Yet'),
      el(
        'p',
        '',
        'Configure your P&ID stages in System Builder and click "Run Simulation" to compute Monte Carlo availability, throughput, and unit criticality.'
      )
    );
    const backBtn = el('button', 'btn btn-primary', 'Go to System Builder');
    backBtn.type = 'button';
    backBtn.addEventListener('click', onBackToBuilder);
    empty.append(backBtn);
    rootEl.replaceChildren(empty);
    return;
  }

  const { summary } = result;
  const fragment = document.createDocumentFragment();

  const headerBar = el('div', 'results-header-bar');
  headerBar.append(
    el(
      'h2',
      '',
      `Simulation Summary · ${result.iterations} iterations · ${result.horizonHours}h horizon`
    )
  );
  const backBtn = el('button', 'btn btn-secondary btn-sm', '← Back to System Builder');
  backBtn.type = 'button';
  backBtn.addEventListener('click', onBackToBuilder);
  headerBar.append(backBtn);
  fragment.append(headerBar);

  // KPI Grid
  const kpiGrid = el('div', 'kpi-grid');
  kpiGrid.append(
    renderKpiCard(
      'Operational Availability',
      formatPercent(summary.meanOperationalAvailability),
      `P10 ${formatPercent(summary.p10Availability)} · P50 ${formatPercent(summary.p50Availability)} · P90 ${formatPercent(summary.p90Availability)}`
    ),
    renderKpiCard(
      'Production Availability',
      formatPercent(summary.meanProductionAvailability),
      `Analytical RBD Intrinsic: ${formatPercent(result.analyticalSystemAvailability)}`
    ),
    renderKpiCard(
      'Delivered Capacity',
      `${formatNumber(summary.meanDeliveredCapacity, 2)} ${summary.flowUnit}`,
      `Lost ${formatNumber(summary.meanLostCapacity, 2)} ${summary.flowUnit} vs Target ${formatNumber(summary.targetRate, 1)} ${summary.flowUnit}`
    ),
    renderKpiCard(
      'Planned vs Unplanned Down',
      formatHours(summary.meanDowntimeHours),
      `Planned ${formatHours(summary.meanPlannedDowntimeHours)} · Unplanned ${formatHours(summary.meanUnplannedDowntimeHours)} · ${summary.meanFailureCount.toFixed(2)} system outages`
    ),
    renderKpiCard(
      'Mean Lost Production',
      formatHours(summary.meanLostProductionHours),
      `Equivalent outage hours over ${result.horizonHours}h`
    ),
    renderKpiCard(
      'Availability Std Dev',
      `±${formatPercent(summary.stdDevAvailability)}`,
      `Seed ${result.seed} · ${result.iterations} Monte Carlo runs`
    )
  );
  fragment.append(kpiGrid);

  // Criticality Map
  fragment.append(renderCriticalityMap(result));

  // Charts Grid
  const chartsGrid = el('div', 'charts-grid');
  const histCard = el('section', 'results-panel-card');
  histCard.append(el('h3', '', 'Operational Availability Distribution (10 Bins)'), renderHistogramSvg(result.histogram));

  const paretoCard = el('section', 'results-panel-card');
  paretoCard.append(el('h3', '', 'Bad-Actor Pareto (Criticality Share)'), renderParetoSvg(result.unitMetrics));

  chartsGrid.append(histCard, paretoCard);
  fragment.append(chartsGrid);

  // Unit Table
  fragment.append(renderUnitTable(result));

  rootEl.replaceChildren(fragment);
}
