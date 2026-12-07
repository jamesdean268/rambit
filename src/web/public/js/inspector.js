import { createCloseIcon } from './icons.js';
import { getImpliedMttfHours } from './math.js';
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

function makeField(id, labelText, inputEl) {
  const wrap = el('div', 'form-field');
  const label = el('label', '', labelText);
  label.htmlFor = id;
  inputEl.id = id;
  wrap.append(label, inputEl);
  return wrap;
}

function makeNumberInput(value, { min, max, step = 'any' }) {
  const input = document.createElement('input');
  input.type = 'number';
  input.value = String(value);
  if (min !== undefined) {
    input.min = String(min);
  }
  if (max !== undefined) {
    input.max = String(max);
  }
  input.step = String(step);
  return input;
}

function makeTextInput(value, maxLength = 100) {
  const input = document.createElement('input');
  input.type = 'text';
  input.value = value;
  input.maxLength = maxLength;
  input.setAttribute('maxlength', String(maxLength));
  return input;
}

export function initInspectorDrawer(drawerEl, closeBtnEl, onClose) {
  closeBtnEl.replaceChildren(createCloseIcon());
  closeBtnEl.addEventListener('click', onClose);

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !drawerEl.hidden) {
      const pickerDialog = document.getElementById('equipment-picker-dialog');
      if (pickerDialog && pickerDialog.open) {
        return;
      }
      onClose();
    }
  });
}

export function renderInspectorDrawer(
  refs,
  config,
  selection,
  callbacks
) {
  const { drawerEl, kickerEl, titleEl, bodyEl } = refs;

  if (!selection) {
    drawerEl.hidden = true;
    bodyEl.replaceChildren();
    return;
  }

  const stage = config.stages.find((s) => s.id === selection.stageId);
  if (!stage) {
    drawerEl.hidden = true;
    bodyEl.replaceChildren();
    return;
  }

  const unit =
    selection.unitId !== null
      ? stage.units.find((u) => u.id === selection.unitId) ?? null
      : null;

  if (selection.unitId !== null && unit === null) {
    drawerEl.hidden = true;
    bodyEl.replaceChildren();
    return;
  }

  drawerEl.hidden = false;
  kickerEl.textContent = unit ? 'Unit & Stage Inspector' : 'Stage Inspector';
  titleEl.textContent = unit ? unit.name : stage.name;

  const sections = [];

  // Stage Configuration Section
  const stageSec = el('section', 'inspector-section');
  stageSec.append(el('h3', '', 'Stage Configuration'));

  const stageNameInput = makeTextInput(stage.name, 100);
  stageNameInput.addEventListener('input', () => {
    const trimmed = stageNameInput.value.trim();
    if (trimmed.length > 0 && trimmed.length <= 100) {
      stage.name = trimmed;
      if (!unit) {
        titleEl.textContent = trimmed;
      }
      callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
    }
  });
  stageSec.append(makeField('insp-stage-name', 'Stage Name', stageNameInput));

  const redundancySelect = document.createElement('select');
  for (const [val, label] of [
    ['series', 'Series (all units required)'],
    ['parallel', 'Parallel (1-of-n active)'],
    ['k-out-of-n', 'k-out-of-n Voting'],
  ]) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = label;
    redundancySelect.append(opt);
  }
  redundancySelect.value = stage.redundancy;

  const reqInput = makeNumberInput(stage.requiredUnits, {
    min: 1,
    max: Math.max(1, stage.units.length),
    step: 1,
  });
  reqInput.disabled = stage.redundancy !== 'k-out-of-n';

  const degradedCheckbox = document.createElement('input');
  degradedCheckbox.type = 'checkbox';
  degradedCheckbox.id = 'insp-degraded-credit';
  degradedCheckbox.checked = stage.degradedCredit;
  degradedCheckbox.disabled = stage.redundancy !== 'k-out-of-n';

  redundancySelect.addEventListener('change', () => {
    stage.redundancy = redundancySelect.value;
    if (stage.redundancy === 'series') {
      stage.requiredUnits = stage.units.length;
      stage.degradedCredit = false;
    } else if (stage.redundancy === 'parallel') {
      stage.requiredUnits = 1;
      stage.degradedCredit = false;
    } else {
      stage.requiredUnits = Math.min(Math.max(1, stage.requiredUnits), stage.units.length);
    }
    callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: true });
  });

  reqInput.addEventListener('input', () => {
    const parsed = Number.parseInt(reqInput.value, 10);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= stage.units.length) {
      stage.requiredUnits = parsed;
      callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
    }
  });

  degradedCheckbox.addEventListener('change', () => {
    if (stage.redundancy === 'k-out-of-n') {
      stage.degradedCredit = degradedCheckbox.checked;
      callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
    }
  });

  const stageRow = el('div', 'form-row-2');
  stageRow.append(
    makeField('insp-stage-redundancy', 'Redundancy', redundancySelect),
    makeField('insp-stage-required', `Required (k of ${stage.units.length})`, reqInput)
  );
  stageSec.append(stageRow);

  const degradedRow = el('label', 'checkbox-row');
  degradedRow.htmlFor = 'insp-degraded-credit';
  degradedRow.append(degradedCheckbox, el('span', '', 'Allow degraded capacity below k-of-n'));
  stageSec.append(degradedRow);

  sections.push(stageSec);

  if (unit) {
    // Unit Identity & Capacity
    const unitSec = el('section', 'inspector-section');
    unitSec.append(el('h3', '', 'Unit Identity & Capacity'));

    const unitNameInput = makeTextInput(unit.name, 100);
    unitNameInput.addEventListener('input', () => {
      const trimmed = unitNameInput.value.trim();
      if (trimmed.length > 0 && trimmed.length <= 100) {
        unit.name = trimmed;
        titleEl.textContent = trimmed;
        callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
      }
    });
    unitSec.append(makeField('insp-unit-name', 'Unit Name', unitNameInput));

    const eqSelect = document.createElement('select');
    for (const type of EQUIPMENT_TYPES) {
      const opt = document.createElement('option');
      opt.value = type;
      opt.textContent = EQUIPMENT_CATALOG[type].label;
      eqSelect.append(opt);
    }
    eqSelect.value = unit.equipmentType;
    eqSelect.addEventListener('change', () => {
      unit.equipmentType = eqSelect.value;
      callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
    });

    const capInput = makeNumberInput(unit.capacity, { min: 0.0001, max: 1000000000 });
    capInput.addEventListener('input', () => {
      const val = Number(capInput.value);
      if (Number.isFinite(val) && val > 0 && val <= 1000000000) {
        unit.capacity = val;
        callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
      }
    });

    const unitRow = el('div', 'form-row-2');
    unitRow.append(
      makeField('insp-unit-type', 'Equipment Type', eqSelect),
      makeField('insp-unit-cap', `Capacity (${config.flowUnit})`, capInput)
    );
    unitSec.append(unitRow);
    sections.push(unitSec);

    // Failure & Repair Distributions
    const distSec = el('section', 'inspector-section');
    distSec.append(el('h3', '', 'Failure & Repair Distributions'));

    const failTypeSelect = document.createElement('select');
    for (const [val, label] of [
      ['exponential', 'Exponential (Constant λ)'],
      ['weibull', 'Weibull (Wear-out β, η)'],
    ]) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = label;
      failTypeSelect.append(opt);
    }
    failTypeSelect.value = unit.failureDist.type;
    distSec.append(makeField('insp-fail-type', 'Failure Distribution', failTypeSelect));

    const impliedReadout = el('div', 'implied-readout');
    const refreshImplied = () => {
      const mttf = getImpliedMttfHours(unit.failureDist);
      impliedReadout.textContent = Number.isFinite(mttf)
        ? `Implied MTTF: ${mttf.toFixed(1)} h`
        : 'Implied MTTF: —';
    };

    failTypeSelect.addEventListener('change', () => {
      if (failTypeSelect.value === 'weibull') {
        const currentMttf = getImpliedMttfHours(unit.failureDist);
        unit.failureDist = {
          type: 'weibull',
          beta: 1.8,
          etaHours: Number.isFinite(currentMttf) && currentMttf >= 1 ? Math.round(currentMttf) : 2000,
        };
      } else {
        const currentMttf = getImpliedMttfHours(unit.failureDist);
        unit.failureDist = {
          type: 'exponential',
          mttfHours: Number.isFinite(currentMttf) && currentMttf >= 1 ? Math.round(currentMttf) : 2000,
        };
      }
      callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: true });
    });

    if (unit.failureDist.type === 'exponential') {
      const mttfInput = makeNumberInput(unit.failureDist.mttfHours, { min: 1, max: 1000000 });
      mttfInput.addEventListener('input', () => {
        const val = Number(mttfInput.value);
        if (Number.isFinite(val) && val >= 1 && val <= 1000000) {
          unit.failureDist = { type: 'exponential', mttfHours: val };
          refreshImplied();
          callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
        }
      });
      distSec.append(makeField('insp-mttf', 'MTTF (hours)', mttfInput));
    } else {
      const betaInput = makeNumberInput(unit.failureDist.beta, { min: 0.2, max: 20, step: 0.1 });
      const etaInput = makeNumberInput(unit.failureDist.etaHours, { min: 1, max: 1000000 });

      betaInput.addEventListener('input', () => {
        const val = Number(betaInput.value);
        if (Number.isFinite(val) && val >= 0.2 && val <= 20) {
          unit.failureDist = {
            type: 'weibull',
            beta: val,
            etaHours: unit.failureDist.etaHours,
          };
          refreshImplied();
          callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
        }
      });
      etaInput.addEventListener('input', () => {
        const val = Number(etaInput.value);
        if (Number.isFinite(val) && val >= 1 && val <= 1000000) {
          unit.failureDist = {
            type: 'weibull',
            beta: unit.failureDist.beta,
            etaHours: val,
          };
          refreshImplied();
          callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
        }
      });

      const weibullRow = el('div', 'form-row-2');
      weibullRow.append(
        makeField('insp-beta', 'Shape (β)', betaInput),
        makeField('insp-eta', 'Scale η (hours)', etaInput)
      );
      distSec.append(weibullRow);
    }

    refreshImplied();
    distSec.append(impliedReadout);

    const repairTypeSelect = document.createElement('select');
    for (const [val, label] of [
      ['exponential', 'Exponential'],
      ['fixed', 'Fixed Duration'],
    ]) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = label;
      repairTypeSelect.append(opt);
    }
    repairTypeSelect.value = unit.repairDist.type;

    const mttrInput = makeNumberInput(unit.repairDist.mttrHours, { min: 0, max: 100000 });

    repairTypeSelect.addEventListener('change', () => {
      unit.repairDist = {
        type: repairTypeSelect.value,
        mttrHours: unit.repairDist.mttrHours,
      };
      callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
    });

    mttrInput.addEventListener('input', () => {
      const val = Number(mttrInput.value);
      if (Number.isFinite(val) && val >= 0 && val <= 100000) {
        unit.repairDist = {
          type: unit.repairDist.type,
          mttrHours: val,
        };
        callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
      }
    });

    const repairRow = el('div', 'form-row-2');
    repairRow.append(
      makeField('insp-repair-type', 'Repair Distribution', repairTypeSelect),
      makeField('insp-mttr', 'MTTR (hours)', mttrInput)
    );
    distSec.append(repairRow);
    sections.push(distSec);

    // Planned Maintenance (PM)
    const pmSec = el('section', 'inspector-section');
    pmSec.append(el('h3', '', 'Planned Maintenance (PM)'));

    const pmEnabledCheckbox = document.createElement('input');
    pmEnabledCheckbox.type = 'checkbox';
    pmEnabledCheckbox.id = 'insp-pm-enabled';
    pmEnabledCheckbox.checked = unit.pm !== null;

    pmEnabledCheckbox.addEventListener('change', () => {
      unit.pm = pmEnabledCheckbox.checked
        ? { intervalHours: 4380, durationHours: 24, startOffsetHours: 500 }
        : null;
      callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: true });
    });

    const pmToggleRow = el('label', 'checkbox-row');
    pmToggleRow.htmlFor = 'insp-pm-enabled';
    pmToggleRow.append(pmEnabledCheckbox, el('span', '', 'Enable Scheduled PM (wear-out reset)'));
    pmSec.append(pmToggleRow);

    if (unit.pm !== null) {
      const intervalInput = makeNumberInput(unit.pm.intervalHours, { min: 1, max: 87600 });
      const durationInput = makeNumberInput(unit.pm.durationHours, { min: 0.1, max: 87599 });
      const offsetInput = makeNumberInput(unit.pm.startOffsetHours, { min: 0, max: 87600 });

      intervalInput.addEventListener('input', () => {
        const val = Number(intervalInput.value);
        if (
          unit.pm &&
          Number.isFinite(val) &&
          val >= 1 &&
          val <= 87600 &&
          val > unit.pm.durationHours
        ) {
          unit.pm = { ...unit.pm, intervalHours: val };
          callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
        }
      });

      durationInput.addEventListener('input', () => {
        const val = Number(durationInput.value);
        if (unit.pm && Number.isFinite(val) && val > 0 && val < unit.pm.intervalHours) {
          unit.pm = { ...unit.pm, durationHours: val };
          callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
        }
      });

      offsetInput.addEventListener('input', () => {
        const val = Number(offsetInput.value);
        if (unit.pm && Number.isFinite(val) && val >= 0 && val <= 87600) {
          unit.pm = { ...unit.pm, startOffsetHours: val };
          callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
        }
      });

      const pmRow = el('div', 'form-row-2');
      pmRow.append(
        makeField('insp-pm-interval', 'Interval (h)', intervalInput),
        makeField('insp-pm-duration', 'Duration (h)', durationInput)
      );
      pmSec.append(pmRow);
      pmSec.append(makeField('insp-pm-offset', 'Start Offset (h)', offsetInput));
    }

    sections.push(pmSec);
  }

  bodyEl.replaceChildren(...sections);
}
