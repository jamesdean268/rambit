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

function makeErrorHint(id) {
  const hint = el('p', 'field-error-hint');
  hint.id = id;
  hint.setAttribute('role', 'alert');
  hint.hidden = true;
  return hint;
}

function showHint(hintEl, message) {
  hintEl.textContent = message;
  hintEl.hidden = false;
}

function clearHint(hintEl) {
  hintEl.textContent = '';
  hintEl.hidden = true;
}

function bindValidatedNumber(input, { validate, getCommitted, onValid, hintEl, getErrorMessage }) {
  const parseValue = () => {
    if (input.value.trim() === '') {
      return NaN;
    }
    return Number(input.value);
  };

  input.addEventListener('input', () => {
    const val = parseValue();
    if (Number.isFinite(val) && validate(val)) {
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
      clearHint(hintEl);
      onValid(val);
    } else {
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', hintEl.id);
      showHint(hintEl, getErrorMessage());
    }
  });

  const revertIfInvalid = () => {
    const val = parseValue();
    if (!Number.isFinite(val) || !validate(val)) {
      input.value = String(getCommitted());
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
      showHint(hintEl, `Reverted: ${getErrorMessage()}`);
    }
  };

  input.addEventListener('change', revertIfInvalid);
  input.addEventListener('blur', revertIfInvalid);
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

export function renderInspectorDrawer(refs, config, selection, callbacks) {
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
  const stageHint = makeErrorHint('insp-stage-error');

  const stageNameInput = makeTextInput(stage.name, 100);
  stageNameInput.addEventListener('input', () => {
    const trimmed = stageNameInput.value.trim();
    if (trimmed.length > 0 && trimmed.length <= 100) {
      stageNameInput.removeAttribute('aria-invalid');
      clearHint(stageHint);
      stage.name = trimmed;
      if (!unit) {
        titleEl.textContent = trimmed;
      }
      callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
    } else {
      stageNameInput.setAttribute('aria-invalid', 'true');
      showHint(stageHint, 'Stage Name must be 1 to 100 characters.');
    }
  });
  stageNameInput.addEventListener('blur', () => {
    const trimmed = stageNameInput.value.trim();
    if (trimmed.length === 0 || trimmed.length > 100) {
      stageNameInput.value = stage.name;
      stageNameInput.removeAttribute('aria-invalid');
      showHint(stageHint, 'Reverted: Stage Name must be 1 to 100 characters.');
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

  bindValidatedNumber(reqInput, {
    validate: (val) => Number.isInteger(val) && val >= 1 && val <= stage.units.length,
    getCommitted: () => stage.requiredUnits,
    onValid: (val) => {
      stage.requiredUnits = val;
      callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
    },
    hintEl: stageHint,
    getErrorMessage: () =>
      `Required units (k) must be an integer between 1 and ${stage.units.length}.`,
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
  stageSec.append(degradedRow, stageHint);

  sections.push(stageSec);

  if (unit) {
    // Unit Identity & Capacity
    const unitSec = el('section', 'inspector-section');
    unitSec.append(el('h3', '', 'Unit Identity & Capacity'));
    const unitHint = makeErrorHint('insp-unit-error');

    const unitNameInput = makeTextInput(unit.name, 100);
    unitNameInput.addEventListener('input', () => {
      const trimmed = unitNameInput.value.trim();
      if (trimmed.length > 0 && trimmed.length <= 100) {
        unitNameInput.removeAttribute('aria-invalid');
        clearHint(unitHint);
        unit.name = trimmed;
        titleEl.textContent = trimmed;
        callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
      } else {
        unitNameInput.setAttribute('aria-invalid', 'true');
        showHint(unitHint, 'Unit Name must be 1 to 100 characters.');
      }
    });
    unitNameInput.addEventListener('blur', () => {
      const trimmed = unitNameInput.value.trim();
      if (trimmed.length === 0 || trimmed.length > 100) {
        unitNameInput.value = unit.name;
        unitNameInput.removeAttribute('aria-invalid');
        showHint(unitHint, 'Reverted: Unit Name must be 1 to 100 characters.');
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
    bindValidatedNumber(capInput, {
      validate: (val) => val > 0 && val <= 1000000000,
      getCommitted: () => unit.capacity,
      onValid: (val) => {
        unit.capacity = val;
        callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
      },
      hintEl: unitHint,
      getErrorMessage: () => 'Capacity must be > 0 and <= 1,000,000,000.',
    });

    const unitRow = el('div', 'form-row-2');
    unitRow.append(
      makeField('insp-unit-type', 'Equipment Type', eqSelect),
      makeField('insp-unit-cap', `Capacity (${config.flowUnit})`, capInput)
    );
    unitSec.append(unitRow, unitHint);
    sections.push(unitSec);

    // Failure & Repair Distributions
    const distSec = el('section', 'inspector-section');
    distSec.append(el('h3', '', 'Failure & Repair Distributions'));
    const distHint = makeErrorHint('insp-dist-error');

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
          etaHours:
            Number.isFinite(currentMttf) && currentMttf >= 1 ? Math.round(currentMttf) : 2000,
        };
      } else {
        const currentMttf = getImpliedMttfHours(unit.failureDist);
        unit.failureDist = {
          type: 'exponential',
          mttfHours:
            Number.isFinite(currentMttf) && currentMttf >= 1 ? Math.round(currentMttf) : 2000,
        };
      }
      callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: true });
    });

    if (unit.failureDist.type === 'exponential') {
      const mttfInput = makeNumberInput(unit.failureDist.mttfHours, { min: 1, max: 1000000 });
      bindValidatedNumber(mttfInput, {
        validate: (val) => val >= 1 && val <= 1000000,
        getCommitted: () => unit.failureDist.mttfHours,
        onValid: (val) => {
          unit.failureDist = { type: 'exponential', mttfHours: val };
          refreshImplied();
          callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
        },
        hintEl: distHint,
        getErrorMessage: () => 'MTTF must be between 1 and 1,000,000 hours.',
      });
      distSec.append(makeField('insp-mttf', 'MTTF (hours)', mttfInput));
    } else {
      const betaInput = makeNumberInput(unit.failureDist.beta, { min: 0.2, max: 20, step: 0.1 });
      const etaInput = makeNumberInput(unit.failureDist.etaHours, { min: 1, max: 1000000 });

      bindValidatedNumber(betaInput, {
        validate: (val) => val >= 0.2 && val <= 20,
        getCommitted: () => unit.failureDist.beta,
        onValid: (val) => {
          unit.failureDist = {
            type: 'weibull',
            beta: val,
            etaHours: unit.failureDist.etaHours,
          };
          refreshImplied();
          callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
        },
        hintEl: distHint,
        getErrorMessage: () => 'Weibull shape β must be between 0.2 and 20.',
      });

      bindValidatedNumber(etaInput, {
        validate: (val) => val >= 1 && val <= 1000000,
        getCommitted: () => unit.failureDist.etaHours,
        onValid: (val) => {
          unit.failureDist = {
            type: 'weibull',
            beta: unit.failureDist.beta,
            etaHours: val,
          };
          refreshImplied();
          callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
        },
        hintEl: distHint,
        getErrorMessage: () => 'Weibull scale η must be between 1 and 1,000,000 hours.',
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

    bindValidatedNumber(mttrInput, {
      validate: (val) => val >= 0 && val <= 100000,
      getCommitted: () => unit.repairDist.mttrHours,
      onValid: (val) => {
        unit.repairDist = {
          type: unit.repairDist.type,
          mttrHours: val,
        };
        callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
      },
      hintEl: distHint,
      getErrorMessage: () => 'MTTR must be between 0 and 100,000 hours.',
    });

    const repairRow = el('div', 'form-row-2');
    repairRow.append(
      makeField('insp-repair-type', 'Repair Distribution', repairTypeSelect),
      makeField('insp-mttr', 'MTTR (hours)', mttrInput)
    );
    distSec.append(repairRow, distHint);
    sections.push(distSec);

    // Planned Maintenance (PM)
    const pmSec = el('section', 'inspector-section');
    pmSec.append(el('h3', '', 'Planned Maintenance (PM)'));
    const pmHint = makeErrorHint('insp-pm-error');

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

      bindValidatedNumber(intervalInput, {
        validate: (val) =>
          unit.pm !== null && val >= 1 && val <= 87600 && val > unit.pm.durationHours,
        getCommitted: () => (unit.pm ? unit.pm.intervalHours : 4380),
        onValid: (val) => {
          if (unit.pm) {
            unit.pm = { ...unit.pm, intervalHours: val };
            callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
          }
        },
        hintEl: pmHint,
        getErrorMessage: () =>
          'Interval must be 1–87,600 h and strictly greater than Duration.',
      });

      bindValidatedNumber(durationInput, {
        validate: (val) =>
          unit.pm !== null &&
          val > 0 &&
          val < unit.pm.intervalHours &&
          config.horizonHours + val > config.horizonHours,
        getCommitted: () => (unit.pm ? unit.pm.durationHours : 24),
        onValid: (val) => {
          if (unit.pm) {
            unit.pm = { ...unit.pm, durationHours: val };
            callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
          }
        },
        hintEl: pmHint,
        getErrorMessage: () => 'Duration must be > 0 and strictly less than Interval.',
      });

      bindValidatedNumber(offsetInput, {
        validate: (val) => unit.pm !== null && val >= 0 && val <= 87600,
        getCommitted: () => (unit.pm ? unit.pm.startOffsetHours : 0),
        onValid: (val) => {
          if (unit.pm) {
            unit.pm = { ...unit.pm, startOffsetHours: val };
            callbacks.onConfigChanged({ rerenderCanvas: true, rerenderInspector: false });
          }
        },
        hintEl: pmHint,
        getErrorMessage: () => 'Start Offset must be between 0 and 87,600 hours.',
      });

      const pmRow = el('div', 'form-row-2');
      pmRow.append(
        makeField('insp-pm-interval', 'Interval (h)', intervalInput),
        makeField('insp-pm-duration', 'Duration (h)', durationInput)
      );
      pmSec.append(pmRow, makeField('insp-pm-offset', 'Start Offset (h)', offsetInput), pmHint);
    }

    sections.push(pmSec);
  }

  bodyEl.replaceChildren(...sections);
}
