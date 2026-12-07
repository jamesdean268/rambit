import { createCloseIcon, createEquipmentIcon, createFlowArrowIcon } from './icons.js';
import { formatNumber, getImpliedMttfHours } from './math.js';
import { EQUIPMENT_CATALOG, EQUIPMENT_TYPES } from './presets.js';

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

function formatRedundancyLabel(stage) {
  if (stage.redundancy === 'series') {
    return `Series (${stage.units.length}-of-${stage.units.length})`;
  }
  if (stage.redundancy === 'parallel') {
    return `Parallel (1-of-${stage.units.length})`;
  }
  return `${stage.requiredUnits}-of-${stage.units.length}`;
}

function createPipeConnector(insertIndex, onOpenPicker, includeArrow = true) {
  const seg = el('div', 'pipe-segment');

  const lineBefore = el('span', 'pipe-line');
  lineBefore.setAttribute('aria-hidden', 'true');
  seg.append(lineBefore);

  const btn = el('button', 'insert-stage-btn', '+');
  btn.type = 'button';
  btn.setAttribute('aria-label', `Insert stage at position ${insertIndex + 1}`);
  btn.addEventListener('click', () => {
    onOpenPicker(insertIndex);
  });
  seg.append(btn);

  if (includeArrow) {
    const arrow = el('span', 'pipe-arrow');
    arrow.setAttribute('aria-hidden', 'true');
    arrow.append(createFlowArrowIcon(16));
    seg.append(arrow);
  } else {
    const lineAfter = el('span', 'pipe-line');
    lineAfter.setAttribute('aria-hidden', 'true');
    seg.append(lineAfter);
  }

  return seg;
}

export function initEquipmentPicker(dialogEl, gridEl, closeBtnEl, onSelectEquipment) {
  let pendingInsertIndex = 0;

  closeBtnEl.replaceChildren(createCloseIcon());
  closeBtnEl.addEventListener('click', () => {
    dialogEl.close();
  });

  // Fallback light-dismiss for browsers without closedby="any"
  let pointerStartedOutside = false;
  const isOutside = (event) => {
    const rect = dialogEl.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  };
  dialogEl.addEventListener('pointerdown', (event) => {
    pointerStartedOutside = isOutside(event);
  });
  dialogEl.addEventListener('pointerup', (event) => {
    if (pointerStartedOutside && isOutside(event)) {
      dialogEl.close();
    }
  });

  const cards = EQUIPMENT_TYPES.map((type) => {
    const meta = EQUIPMENT_CATALOG[type];
    const btn = el('button', 'picker-card');
    btn.type = 'button';
    btn.dataset.equipmentType = type;

    const iconBox = el('span', 'unit-icon-box');
    iconBox.append(createEquipmentIcon(type, 26));

    const textWrap = el('span');
    const title = el('span', 'picker-card-title', meta.label);
    const subtitle = el(
      'span',
      'picker-card-meta',
      `MTTF ${meta.defaultMttfHours}h · MTTR ${meta.defaultMttrHours}h`
    );
    textWrap.append(title, subtitle);
    btn.append(iconBox, textWrap);

    btn.addEventListener('click', () => {
      dialogEl.close();
      onSelectEquipment(type, pendingInsertIndex);
    });

    return btn;
  });

  gridEl.replaceChildren(...cards);

  return {
    open(insertIndex) {
      pendingInsertIndex = insertIndex;
      if (typeof dialogEl.showModal === 'function') {
        dialogEl.showModal();
      } else {
        dialogEl.setAttribute('open', '');
      }
    },
  };
}

export function renderBuilderCanvas(containerEl, summaryBadgeEl, config, selection, callbacks) {
  const totalUnits = config.stages.reduce((acc, s) => acc + s.units.length, 0);
  summaryBadgeEl.textContent = `${config.stages.length} stage${config.stages.length === 1 ? '' : 's'} · ${totalUnits} unit${totalUnits === 1 ? '' : 's'}`;

  if (config.stages.length === 0) {
    const empty = el('div', 'pid-empty-state');
    const heading = el('h3', '', 'Start Building Your P&ID Facility');
    const copy = el(
      'p',
      '',
      'No process stages configured yet. Insert your first equipment stage or choose a plant preset above.'
    );
    const startBtn = el('button', 'btn btn-primary', '+ Add First Stage');
    startBtn.type = 'button';
    startBtn.id = 'add-first-stage-btn';
    startBtn.addEventListener('click', () => {
      callbacks.onOpenPicker(0);
    });
    empty.append(heading, copy, startBtn);
    containerEl.replaceChildren(empty);
    return;
  }

  const fragment = document.createDocumentFragment();
  fragment.append(createPipeConnector(0, callbacks.onOpenPicker, true));

  config.stages.forEach((stage, stageIndex) => {
    const isStageSelected =
      selection !== null && selection.stageId === stage.id && selection.unitId === null;
    const stageCol = el('section', `stage-column${isStageSelected ? ' is-selected' : ''}`);
    stageCol.setAttribute('aria-label', `Stage: ${stage.name}`);
    stageCol.dataset.stageId = stage.id;

    // Stage header button
    const headerBtn = el('button', 'stage-header-btn');
    headerBtn.type = 'button';
    headerBtn.setAttribute('aria-label', `Inspect stage ${stage.name}`);
    headerBtn.addEventListener('click', () => {
      callbacks.onSelectStage(stage.id);
    });

    const headerTop = el('div', 'stage-header-top');
    headerTop.append(el('span', 'stage-name', stage.name));
    headerBtn.append(headerTop);

    const badges = el('div', 'stage-badges');
    badges.append(el('span', 'badge', formatRedundancyLabel(stage)));
    if (stage.degradedCredit) {
      badges.append(el('span', 'badge badge-degraded', 'Degraded'));
    }
    headerBtn.append(badges);
    stageCol.append(headerBtn);

    // Parallel manifold & unit cards
    const manifold = el(
      'div',
      `manifold-body${stage.units.length <= 1 ? ' manifold-single' : ''}`
    );
    const leftRail = el('div', 'manifold-rail manifold-rail-left');
    leftRail.setAttribute('aria-hidden', 'true');
    const rightRail = el('div', 'manifold-rail manifold-rail-right');
    rightRail.setAttribute('aria-hidden', 'true');
    const stack = el('div', 'units-stack');

    for (const unit of stage.units) {
      const row = el('div', 'unit-branch-row');
      const isUnitSelected =
        selection !== null && selection.stageId === stage.id && selection.unitId === unit.id;
      const card = el('div', `unit-card${isUnitSelected ? ' is-selected' : ''}`);
      card.dataset.unitId = unit.id;

      const cardMain = el('button', 'unit-card-main');
      cardMain.type = 'button';
      cardMain.setAttribute('aria-label', `Inspect unit ${unit.name}`);
      cardMain.addEventListener('click', () => {
        callbacks.onSelectUnit(stage.id, unit.id);
      });

      const iconBox = el('span', 'unit-icon-box');
      iconBox.append(createEquipmentIcon(unit.equipmentType, 26));

      const meta = el('div', 'unit-meta');
      meta.append(el('span', 'unit-name', unit.name));
      const impliedMttf = getImpliedMttfHours(unit.failureDist);
      const mttfLabel = Number.isFinite(impliedMttf) ? `${Math.round(impliedMttf)}h` : '—';
      meta.append(
        el(
          'span',
          'unit-stats',
          `${formatNumber(unit.capacity, 1)} ${config.flowUnit} · MTTF ${mttfLabel}`
        )
      );

      if (unit.pm !== null || unit.failureDist.type === 'weibull') {
        const unitBadges = el('div', 'unit-badges');
        if (unit.pm !== null) {
          unitBadges.append(el('span', 'badge badge-pm', `PM ${unit.pm.intervalHours}h`));
        }
        if (unit.failureDist.type === 'weibull') {
          unitBadges.append(
            el('span', 'badge badge-muted', `Weibull β=${unit.failureDist.beta}`)
          );
        }
        meta.append(unitBadges);
      }

      cardMain.append(iconBox, meta);
      card.append(cardMain);

      const removeBtn = el('button', 'unit-remove-btn', '−');
      removeBtn.type = 'button';
      removeBtn.setAttribute('aria-label', `Remove ${unit.name} from ${stage.name}`);
      removeBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        callbacks.onRemoveUnit(stage.id, unit.id);
      });
      card.append(removeBtn);

      row.append(card);
      stack.append(row);
    }

    manifold.append(leftRail, stack, rightRail);
    stageCol.append(manifold);

    const cloneBtn = el('button', 'btn btn-secondary btn-sm stage-add-parallel-btn', '+ Parallel Unit');
    cloneBtn.type = 'button';
    cloneBtn.setAttribute('aria-label', `Clone last unit in parallel for ${stage.name}`);
    cloneBtn.addEventListener('click', () => {
      callbacks.onCloneParallelUnit(stage.id);
    });
    stageCol.append(cloneBtn);

    fragment.append(stageCol);
    fragment.append(createPipeConnector(stageIndex + 1, callbacks.onOpenPicker, true));
  });

  containerEl.replaceChildren(fragment);
}
