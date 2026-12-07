import { initEquipmentPicker, renderBuilderCanvas } from './js/builder.js';
import { createThemeIcon } from './js/icons.js';
import { initInspectorDrawer, renderInspectorDrawer } from './js/inspector.js';
import { generateId, getPresetConfig, createStageFromType } from './js/presets.js';
import { renderResultsView } from './js/results.js';
import {
  loadPlantConfig,
  loadThemePreference,
  parseImportedPlantJson,
  savePlantConfig,
  saveThemePreference,
} from './js/storage.js';

const refs = {
  metaColorScheme: document.querySelector('meta[name="color-scheme"]'),
  tabBuilder: document.getElementById('tab-builder'),
  tabResults: document.getElementById('tab-results'),
  builderView: document.getElementById('builder-view'),
  resultsView: document.getElementById('results-view'),
  resultsRoot: document.getElementById('results-root'),
  presetSelect: document.getElementById('preset-select'),
  exportBtn: document.getElementById('export-btn'),
  importBtn: document.getElementById('import-btn'),
  importFileInput: document.getElementById('import-file-input'),
  themeToggle: document.getElementById('theme-toggle'),
  themeToggleIcon: document.getElementById('theme-toggle-icon'),
  themeToggleLabel: document.getElementById('theme-toggle-label'),
  topologySummary: document.getElementById('topology-summary'),
  pidCanvas: document.getElementById('pid-canvas'),
  inspectorDrawer: document.getElementById('inspector-drawer'),
  inspectorKicker: document.getElementById('inspector-kicker'),
  inspectorTitle: document.getElementById('inspector-title'),
  inspectorBody: document.getElementById('inspector-body'),
  inspectorCloseBtn: document.getElementById('inspector-close-btn'),
  pickerDialog: document.getElementById('equipment-picker-dialog'),
  pickerGrid: document.getElementById('picker-grid'),
  pickerCloseBtn: document.getElementById('picker-close-btn'),
  simForm: document.getElementById('sim-settings-form'),
  flowUnitSelect: document.getElementById('flow-unit-select'),
  plantDesignRateInput: document.getElementById('plant-design-rate'),
  horizonHoursInput: document.getElementById('horizon-hours'),
  iterationsInput: document.getElementById('iterations-input'),
  seedInput: document.getElementById('seed-input'),
  runSimBtn: document.getElementById('run-sim-btn'),
  statusBanner: document.getElementById('status-banner'),
  errorBanner: document.getElementById('error-banner'),
};

let plantConfig = loadPlantConfig();
let selection = null;
let lastResult = null;
let currentTheme = loadThemePreference();
let activeView = 'builder';

function applyTheme(theme) {
  currentTheme = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = currentTheme;
  if (refs.metaColorScheme) {
    refs.metaColorScheme.setAttribute('content', currentTheme);
  }
  const isDark = currentTheme === 'dark';
  refs.themeToggle.setAttribute('aria-pressed', String(isDark));
  refs.themeToggle.setAttribute(
    'aria-label',
    isDark ? 'Switch to light theme' : 'Switch to dark theme'
  );
  refs.themeToggleLabel.textContent = isDark ? 'Light' : 'Dark';
  refs.themeToggleIcon.replaceChildren(createThemeIcon(currentTheme));
}

function showError(message) {
  refs.errorBanner.textContent = message;
  refs.errorBanner.hidden = false;
}

function clearError() {
  refs.errorBanner.textContent = '';
  refs.errorBanner.hidden = true;
}

function setStatus(message) {
  refs.statusBanner.textContent = message;
}

function syncBottomBarInputs() {
  refs.flowUnitSelect.value = plantConfig.flowUnit;
  refs.plantDesignRateInput.value =
    plantConfig.plantDesignRate !== null ? String(plantConfig.plantDesignRate) : '';
  refs.horizonHoursInput.value = String(plantConfig.horizonHours);
  refs.iterationsInput.value = String(plantConfig.iterations);
  refs.seedInput.value = plantConfig.seed !== null ? String(plantConfig.seed) : '';
}

function setActiveView(view, updateHash = true) {
  activeView = view === 'results' ? 'results' : 'builder';
  const showResults = activeView === 'results';

  refs.tabBuilder.setAttribute('aria-selected', String(!showResults));
  refs.tabBuilder.tabIndex = showResults ? -1 : 0;
  refs.tabResults.setAttribute('aria-selected', String(showResults));
  refs.tabResults.tabIndex = showResults ? 0 : -1;

  refs.builderView.hidden = showResults;
  refs.resultsView.hidden = !showResults;

  if (showResults) {
    refs.inspectorDrawer.hidden = true;
    renderResultsView(refs.resultsRoot, lastResult, () => {
      setActiveView('builder', true);
    });
  } else {
    renderInspector();
  }

  if (updateHash) {
    const targetHash = `#${activeView}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  }
}

function renderCanvas() {
  renderBuilderCanvas(refs.pidCanvas, refs.topologySummary, plantConfig, selection, {
    onOpenPicker: (insertIndex) => {
      picker.open(insertIndex);
    },
    onSelectStage: (stageId) => {
      selection = { stageId, unitId: null };
      renderCanvas();
      renderInspector();
    },
    onSelectUnit: (stageId, unitId) => {
      selection = { stageId, unitId };
      renderCanvas();
      renderInspector();
    },
    onCloneParallelUnit: (stageId) => {
      const stage = plantConfig.stages.find((s) => s.id === stageId);
      if (!stage || stage.units.length === 0) {
        return;
      }
      if (stage.units.length >= 50) {
        showError('A stage cannot contain more than 50 parallel units.');
        return;
      }
      const totalUnits = plantConfig.stages.reduce((acc, s) => acc + s.units.length, 0);
      if (totalUnits >= 100) {
        showError('Plant total cannot exceed 100 units.');
        return;
      }

      clearError();
      const template = stage.units[stage.units.length - 1];
      const clone = structuredClone(template);
      clone.id = generateId('unit');
      const suffix = ` (${stage.units.length + 1})`;
      const maxBaseLen = Math.max(1, 100 - suffix.length);
      const baseName = template.name.slice(0, maxBaseLen).trimEnd() || template.name.slice(0, maxBaseLen);
      clone.name = `${baseName}${suffix}`;
      stage.units.push(clone);

      if (stage.redundancy === 'series' && stage.units.length === 2) {
        stage.redundancy = 'parallel';
        stage.requiredUnits = 1;
        stage.degradedCredit = false;
      } else if (stage.redundancy === 'series') {
        stage.requiredUnits = stage.units.length;
      }

      savePlantConfig(plantConfig);
      renderCanvas();
      renderInspector();
    },
    onRemoveUnit: (stageId, unitId) => {
      const stageIdx = plantConfig.stages.findIndex((s) => s.id === stageId);
      if (stageIdx === -1) {
        return;
      }
      const stage = plantConfig.stages[stageIdx];
      stage.units = stage.units.filter((u) => u.id !== unitId);

      if (stage.units.length === 0) {
        plantConfig.stages.splice(stageIdx, 1);
        if (selection && selection.stageId === stageId) {
          selection = null;
        }
      } else {
        if (stage.redundancy === 'series') {
          stage.requiredUnits = stage.units.length;
        } else if (stage.redundancy === 'parallel') {
          stage.requiredUnits = 1;
        } else {
          stage.requiredUnits = Math.min(stage.requiredUnits, stage.units.length);
        }
        if (selection && selection.stageId === stageId && selection.unitId === unitId) {
          selection = null;
        }
      }

      clearError();
      savePlantConfig(plantConfig);
      renderCanvas();
      renderInspector();
    },
  });
}

function renderInspector() {
  if (activeView !== 'builder') {
    refs.inspectorDrawer.hidden = true;
    return;
  }
  renderInspectorDrawer(
    {
      drawerEl: refs.inspectorDrawer,
      kickerEl: refs.inspectorKicker,
      titleEl: refs.inspectorTitle,
      bodyEl: refs.inspectorBody,
    },
    plantConfig,
    selection,
    {
      onConfigChanged: ({ rerenderCanvas, rerenderInspector }) => {
        savePlantConfig(plantConfig);
        if (rerenderCanvas) {
          renderCanvas();
        }
        if (rerenderInspector) {
          renderInspector();
        }
      },
    }
  );
}

const picker = initEquipmentPicker(
  refs.pickerDialog,
  refs.pickerGrid,
  refs.pickerCloseBtn,
  (equipmentType, insertIndex) => {
    if (plantConfig.stages.length >= 20) {
      showError('Plant cannot exceed 20 process stages.');
      return;
    }
    const totalUnits = plantConfig.stages.reduce((acc, s) => acc + s.units.length, 0);
    if (totalUnits >= 100) {
      showError('Plant total cannot exceed 100 units.');
      return;
    }

    clearError();
    const newStage = createStageFromType(equipmentType);
    const boundedIndex = Math.max(0, Math.min(insertIndex, plantConfig.stages.length));
    plantConfig.stages.splice(boundedIndex, 0, newStage);
    selection = { stageId: newStage.id, unitId: newStage.units[0].id };
    savePlantConfig(plantConfig);
    renderCanvas();
    renderInspector();
  }
);

initInspectorDrawer(refs.inspectorDrawer, refs.inspectorCloseBtn, () => {
  selection = null;
  renderCanvas();
  renderInspector();
});

// Topbar theme toggle
refs.themeToggle.addEventListener('click', () => {
  const next = currentTheme === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  saveThemePreference(next);
});

// Tab navigation & hash sync
for (const tab of [refs.tabBuilder, refs.tabResults]) {
  tab.addEventListener('click', () => {
    setActiveView(tab.dataset.view, true);
  });
  tab.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      const nextTab = tab === refs.tabBuilder ? refs.tabResults : refs.tabBuilder;
      nextTab.focus();
      setActiveView(nextTab.dataset.view, true);
    }
  });
}

window.addEventListener('hashchange', () => {
  const view = window.location.hash === '#results' ? 'results' : 'builder';
  setActiveView(view, false);
});

// Presets selector
refs.presetSelect.addEventListener('change', () => {
  plantConfig = getPresetConfig(refs.presetSelect.value);
  selection = null;
  clearError();
  savePlantConfig(plantConfig);
  syncBottomBarInputs();
  renderCanvas();
  renderInspector();
  setStatus(`Loaded preset: ${refs.presetSelect.selectedOptions[0]?.textContent ?? 'Preset'}`);
});

// Export JSON
refs.exportBtn.addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(plantConfig, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'rambit-plant-config.json';
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  setStatus('Exported plant configuration JSON.');
});

// Import JSON
refs.importBtn.addEventListener('click', () => {
  refs.importFileInput.value = '';
  refs.importFileInput.click();
});

refs.importFileInput.addEventListener('change', async () => {
  const file = refs.importFileInput.files?.[0];
  if (!file) {
    return;
  }
  try {
    const text = await file.text();
    const parsed = parseImportedPlantJson(text);
    if (!parsed.valid) {
      showError(`Import failed: ${parsed.error}`);
      return;
    }
    plantConfig = parsed.config;
    selection = null;
    clearError();
    savePlantConfig(plantConfig);
    syncBottomBarInputs();
    renderCanvas();
    renderInspector();
    setStatus(`Imported "${file.name}" successfully.`);
  } catch {
    showError('Failed to read the selected JSON file.');
  }
});

// Bottom Bar Inputs
refs.flowUnitSelect.addEventListener('change', () => {
  plantConfig.flowUnit = refs.flowUnitSelect.value;
  savePlantConfig(plantConfig);
  renderCanvas();
  renderInspector();
});

refs.plantDesignRateInput.addEventListener('input', () => {
  const raw = refs.plantDesignRateInput.value.trim();
  if (raw === '') {
    plantConfig.plantDesignRate = null;
    savePlantConfig(plantConfig);
    return;
  }
  const val = Number(raw);
  if (Number.isFinite(val) && val > 0 && val <= 1000000000) {
    plantConfig.plantDesignRate = val;
    savePlantConfig(plantConfig);
  }
});

refs.horizonHoursInput.addEventListener('input', () => {
  const val = Number(refs.horizonHoursInput.value);
  if (Number.isFinite(val) && val >= 1 && val <= 87600) {
    plantConfig.horizonHours = val;
    savePlantConfig(plantConfig);
  }
});

refs.iterationsInput.addEventListener('input', () => {
  const val = Number.parseInt(refs.iterationsInput.value, 10);
  if (Number.isInteger(val) && val >= 1 && val <= 10000) {
    plantConfig.iterations = val;
    savePlantConfig(plantConfig);
  }
});

refs.seedInput.addEventListener('input', () => {
  const raw = refs.seedInput.value.trim();
  if (raw === '') {
    plantConfig.seed = null;
    savePlantConfig(plantConfig);
    return;
  }
  const val = Number.parseInt(raw, 10);
  if (Number.isInteger(val) && val >= 0 && val <= 4294967295) {
    plantConfig.seed = val;
    savePlantConfig(plantConfig);
  }
});

// Simulation Runner
refs.simForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearError();

  if (plantConfig.stages.length === 0) {
    showError('Cannot run simulation: add at least one process stage first.');
    return;
  }

  const horizon = Number(refs.horizonHoursInput.value);
  if (!Number.isFinite(horizon) || horizon < 1 || horizon > 87600) {
    showError('Horizon must be between 1 and 87,600 hours.');
    return;
  }

  const iterations = Number(refs.iterationsInput.value);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > 10000) {
    showError('Iterations must be an integer between 1 and 10,000.');
    return;
  }

  const rawRate = refs.plantDesignRateInput.value.trim();
  let plantDesignRate = null;
  if (rawRate !== '') {
    const parsedRate = Number(rawRate);
    if (!Number.isFinite(parsedRate) || parsedRate <= 0 || parsedRate > 1000000000) {
      showError('Plant Design Rate must be blank or a positive number.');
      return;
    }
    plantDesignRate = parsedRate;
  }

  const rawSeed = refs.seedInput.value.trim();
  let seedValue;
  if (rawSeed !== '') {
    const parsedSeed = Number(rawSeed);
    if (!Number.isInteger(parsedSeed) || parsedSeed < 0 || parsedSeed > 4294967295) {
      showError('Seed must be blank or an integer between 0 and 4,294,967,295.');
      return;
    }
    seedValue = parsedSeed;
  }

  plantConfig.horizonHours = horizon;
  plantConfig.iterations = iterations;
  plantConfig.plantDesignRate = plantDesignRate;
  plantConfig.seed = seedValue ?? null;
  savePlantConfig(plantConfig);

  const payload = {
    horizonHours: horizon,
    iterations,
    flowUnit: plantConfig.flowUnit,
    plantDesignRate,
    stages: plantConfig.stages,
    ...(seedValue !== undefined ? { seed: seedValue } : {}),
  };

  refs.runSimBtn.disabled = true;
  setStatus('Running Monte Carlo simulation...');

  try {
    const response = await fetch('/api/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const data = await response.json();
    if (!response.ok) {
      const baseMsg = data?.error?.message ?? `Simulation request failed (HTTP ${response.status}).`;
      const details = Array.isArray(data?.error?.details) ? data.error.details.join(' ') : '';
      showError(details ? `${baseMsg} ${details}` : baseMsg);
      setStatus('Simulation failed.');
      return;
    }

    lastResult = data;
    setStatus(`Simulation complete (seed ${data.seed}, ${data.iterations} iterations).`);
    setActiveView('results', true);
  } catch {
    showError('Network error while contacting /api/simulate.');
    setStatus('Simulation failed.');
  } finally {
    refs.runSimBtn.disabled = false;
  }
});

// Initial hydration
applyTheme(currentTheme);
syncBottomBarInputs();
renderCanvas();
renderInspector();
const initialView = window.location.hash === '#results' ? 'results' : 'builder';
setActiveView(initialView, false);
setStatus('Ready. Edit topology or click Run Simulation.');
