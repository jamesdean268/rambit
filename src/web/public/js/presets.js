export const FLOW_UNITS = ['MMscfd', 'bbl/d', '%', 't/d'];

export const EQUIPMENT_TYPES = [
  'wellhead',
  'separator',
  'compressor',
  'pump',
  'cooler',
  'valve',
  'vessel',
  'driver',
];

export const EQUIPMENT_CATALOG = {
  wellhead: {
    type: 'wellhead',
    label: 'Wellhead',
    shortTag: 'WH',
    defaultName: 'Wellhead',
    defaultMttfHours: 8760,
    defaultMttrHours: 24,
    defaultCapacity: 60,
  },
  separator: {
    type: 'separator',
    label: 'Separator / Scrubber',
    shortTag: 'SEP',
    defaultName: 'Separator',
    defaultMttfHours: 6000,
    defaultMttrHours: 16,
    defaultCapacity: 120,
  },
  compressor: {
    type: 'compressor',
    label: 'Compressor',
    shortTag: 'COMP',
    defaultName: 'Compressor',
    defaultMttfHours: 1800,
    defaultMttrHours: 24,
    defaultCapacity: 60,
  },
  pump: {
    type: 'pump',
    label: 'Pump',
    shortTag: 'PMP',
    defaultName: 'Export Pump',
    defaultMttfHours: 2200,
    defaultMttrHours: 16,
    defaultCapacity: 60,
  },
  cooler: {
    type: 'cooler',
    label: 'Cooler / Heat Exchanger',
    shortTag: 'CLR',
    defaultName: 'Gas Cooler',
    defaultMttfHours: 4500,
    defaultMttrHours: 12,
    defaultCapacity: 120,
  },
  valve: {
    type: 'valve',
    label: 'Valve / Manifold',
    shortTag: 'VLV',
    defaultName: 'ESD Valve',
    defaultMttfHours: 10000,
    defaultMttrHours: 8,
    defaultCapacity: 120,
  },
  vessel: {
    type: 'vessel',
    label: 'Plant Equipment / Vessel',
    shortTag: 'VSL',
    defaultName: 'Process Vessel',
    defaultMttfHours: 12000,
    defaultMttrHours: 36,
    defaultCapacity: 120,
  },
  driver: {
    type: 'driver',
    label: 'Power / Driver',
    shortTag: 'DRV',
    defaultName: 'Gas Turbine Driver',
    defaultMttfHours: 2400,
    defaultMttrHours: 20,
    defaultCapacity: 60,
  },
};

let idCounter = 0;

export function generateId(prefix = 'item') {
  idCounter += 1;
  const rand = Math.floor(Math.random() * 100_000).toString(36);
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}-${rand}`;
}

export function createUnitFromType(equipmentType, customName = null) {
  const meta = EQUIPMENT_CATALOG[equipmentType] ?? EQUIPMENT_CATALOG.compressor;
  return {
    id: generateId('unit'),
    name: customName ?? meta.defaultName,
    equipmentType: meta.type,
    capacity: meta.defaultCapacity,
    failureDist: {
      type: 'exponential',
      mttfHours: meta.defaultMttfHours,
    },
    repairDist: {
      type: 'exponential',
      mttrHours: meta.defaultMttrHours,
    },
    pm: null,
  };
}

export function createStageFromType(equipmentType) {
  const meta = EQUIPMENT_CATALOG[equipmentType] ?? EQUIPMENT_CATALOG.compressor;
  return {
    id: generateId('stage'),
    name: meta.label,
    redundancy: 'series',
    requiredUnits: 1,
    degradedCredit: false,
    units: [createUnitFromType(meta.type, `${meta.defaultName} A`)],
  };
}

export function buildGasCompressionFacilityPreset() {
  return {
    horizonHours: 8760,
    iterations: 1000,
    seed: null,
    flowUnit: 'MMscfd',
    plantDesignRate: 120,
    stages: [
      {
        id: 'stage-wellhead',
        name: 'Wellhead Gathering',
        redundancy: 'k-out-of-n',
        requiredUnits: 2,
        degradedCredit: true,
        units: [
          {
            id: 'wh-1',
            name: 'Wellhead A',
            equipmentType: 'wellhead',
            capacity: 60,
            failureDist: { type: 'exponential', mttfHours: 8760 },
            repairDist: { type: 'exponential', mttrHours: 24 },
            pm: null,
          },
          {
            id: 'wh-2',
            name: 'Wellhead B',
            equipmentType: 'wellhead',
            capacity: 60,
            failureDist: { type: 'exponential', mttfHours: 8760 },
            repairDist: { type: 'exponential', mttrHours: 24 },
            pm: null,
          },
          {
            id: 'wh-3',
            name: 'Wellhead C',
            equipmentType: 'wellhead',
            capacity: 60,
            failureDist: { type: 'exponential', mttfHours: 8760 },
            repairDist: { type: 'exponential', mttrHours: 24 },
            pm: null,
          },
        ],
      },
      {
        id: 'stage-separation',
        name: 'Inlet Separation',
        redundancy: 'parallel',
        requiredUnits: 1,
        degradedCredit: false,
        units: [
          {
            id: 'sep-1',
            name: 'HP Separator A',
            equipmentType: 'separator',
            capacity: 120,
            failureDist: { type: 'exponential', mttfHours: 6000 },
            repairDist: { type: 'exponential', mttrHours: 16 },
            pm: { intervalHours: 4380, durationHours: 24, startOffsetHours: 1000 },
          },
          {
            id: 'sep-2',
            name: 'HP Separator B',
            equipmentType: 'separator',
            capacity: 120,
            failureDist: { type: 'exponential', mttfHours: 6000 },
            repairDist: { type: 'exponential', mttrHours: 16 },
            pm: { intervalHours: 4380, durationHours: 24, startOffsetHours: 3190 },
          },
        ],
      },
      {
        id: 'stage-compression',
        name: 'Gas Compression',
        redundancy: 'k-out-of-n',
        requiredUnits: 2,
        degradedCredit: true,
        units: [
          {
            id: 'comp-1',
            name: 'Compressor K-101A',
            equipmentType: 'compressor',
            capacity: 60,
            failureDist: { type: 'weibull', beta: 1.8, etaHours: 2100 },
            repairDist: { type: 'exponential', mttrHours: 24 },
            pm: { intervalHours: 2190, durationHours: 36, startOffsetHours: 700 },
          },
          {
            id: 'comp-2',
            name: 'Compressor K-101B',
            equipmentType: 'compressor',
            capacity: 60,
            failureDist: { type: 'weibull', beta: 1.8, etaHours: 2100 },
            repairDist: { type: 'exponential', mttrHours: 24 },
            pm: { intervalHours: 2190, durationHours: 36, startOffsetHours: 1430 },
          },
          {
            id: 'comp-3',
            name: 'Compressor K-101C',
            equipmentType: 'compressor',
            capacity: 60,
            failureDist: { type: 'weibull', beta: 1.8, etaHours: 2100 },
            repairDist: { type: 'exponential', mttrHours: 24 },
            pm: { intervalHours: 2190, durationHours: 36, startOffsetHours: 2160 },
          },
        ],
      },
      {
        id: 'stage-cooling',
        name: 'Discharge Cooling',
        redundancy: 'parallel',
        requiredUnits: 1,
        degradedCredit: false,
        units: [
          {
            id: 'clr-1',
            name: 'Gas Cooler E-201A',
            equipmentType: 'cooler',
            capacity: 120,
            failureDist: { type: 'exponential', mttfHours: 4500 },
            repairDist: { type: 'fixed', mttrHours: 12 },
            pm: null,
          },
          {
            id: 'clr-2',
            name: 'Gas Cooler E-201B',
            equipmentType: 'cooler',
            capacity: 120,
            failureDist: { type: 'exponential', mttfHours: 4500 },
            repairDist: { type: 'fixed', mttrHours: 12 },
            pm: null,
          },
        ],
      },
      {
        id: 'stage-export',
        name: 'Export Pumping',
        redundancy: 'k-out-of-n',
        requiredUnits: 2,
        degradedCredit: true,
        units: [
          {
            id: 'pmp-1',
            name: 'Export Pump P-301A',
            equipmentType: 'pump',
            capacity: 60,
            failureDist: { type: 'weibull', beta: 1.5, etaHours: 2600 },
            repairDist: { type: 'exponential', mttrHours: 16 },
            pm: { intervalHours: 4380, durationHours: 20, startOffsetHours: 1200 },
          },
          {
            id: 'pmp-2',
            name: 'Export Pump P-301B',
            equipmentType: 'pump',
            capacity: 60,
            failureDist: { type: 'weibull', beta: 1.5, etaHours: 2600 },
            repairDist: { type: 'exponential', mttrHours: 16 },
            pm: { intervalHours: 4380, durationHours: 20, startOffsetHours: 2600 },
          },
          {
            id: 'pmp-3',
            name: 'Export Pump P-301C',
            equipmentType: 'pump',
            capacity: 60,
            failureDist: { type: 'weibull', beta: 1.5, etaHours: 2600 },
            repairDist: { type: 'exponential', mttrHours: 16 },
            pm: { intervalHours: 4380, durationHours: 20, startOffsetHours: 4000 },
          },
        ],
      },
    ],
  };
}

export function buildOffshoreTwoTrainPreset() {
  return {
    horizonHours: 8760,
    iterations: 1000,
    seed: null,
    flowUnit: 'MMscfd',
    plantDesignRate: 180,
    stages: [
      {
        id: 'off-esd',
        name: 'Subsea Riser ESD',
        redundancy: 'series',
        requiredUnits: 1,
        degradedCredit: false,
        units: [
          {
            id: 'esd-1',
            name: 'Riser ESDV-101',
            equipmentType: 'valve',
            capacity: 200,
            failureDist: { type: 'exponential', mttfHours: 12000 },
            repairDist: { type: 'fixed', mttrHours: 8 },
            pm: null,
          },
        ],
      },
      {
        id: 'off-sep',
        name: 'Slug Catcher Vessel',
        redundancy: 'series',
        requiredUnits: 1,
        degradedCredit: false,
        units: [
          {
            id: 'vsl-1',
            name: 'HP Slug Catcher',
            equipmentType: 'vessel',
            capacity: 200,
            failureDist: { type: 'exponential', mttfHours: 15000 },
            repairDist: { type: 'exponential', mttrHours: 36 },
            pm: null,
          },
        ],
      },
      {
        id: 'off-drv',
        name: 'Turbine Power Generation',
        redundancy: 'k-out-of-n',
        requiredUnits: 2,
        degradedCredit: true,
        units: [
          {
            id: 'drv-1',
            name: 'Gas Turbine GTG-A',
            equipmentType: 'driver',
            capacity: 90,
            failureDist: { type: 'weibull', beta: 1.6, etaHours: 2800 },
            repairDist: { type: 'exponential', mttrHours: 20 },
            pm: { intervalHours: 4380, durationHours: 36, startOffsetHours: 900 },
          },
          {
            id: 'drv-2',
            name: 'Gas Turbine GTG-B',
            equipmentType: 'driver',
            capacity: 90,
            failureDist: { type: 'weibull', beta: 1.6, etaHours: 2800 },
            repairDist: { type: 'exponential', mttrHours: 20 },
            pm: { intervalHours: 4380, durationHours: 36, startOffsetHours: 2900 },
          },
          {
            id: 'drv-3',
            name: 'Gas Turbine GTG-C',
            equipmentType: 'driver',
            capacity: 90,
            failureDist: { type: 'weibull', beta: 1.6, etaHours: 2800 },
            repairDist: { type: 'exponential', mttrHours: 20 },
            pm: { intervalHours: 4380, durationHours: 36, startOffsetHours: 4100 },
          },
        ],
      },
      {
        id: 'off-comp',
        name: '2-Train Export Compression',
        redundancy: 'parallel',
        requiredUnits: 1,
        degradedCredit: false,
        units: [
          {
            id: 'off-c1',
            name: 'Train A Compressor',
            equipmentType: 'compressor',
            capacity: 180,
            failureDist: { type: 'weibull', beta: 1.9, etaHours: 2400 },
            repairDist: { type: 'exponential', mttrHours: 24 },
            pm: { intervalHours: 2920, durationHours: 32, startOffsetHours: 600 },
          },
          {
            id: 'off-c2',
            name: 'Train B Compressor',
            equipmentType: 'compressor',
            capacity: 180,
            failureDist: { type: 'weibull', beta: 1.9, etaHours: 2400 },
            repairDist: { type: 'exponential', mttrHours: 24 },
            pm: { intervalHours: 2920, durationHours: 32, startOffsetHours: 2060 },
          },
        ],
      },
    ],
  };
}

export function buildSingleTrainBoostPreset() {
  return {
    horizonHours: 8760,
    iterations: 1000,
    seed: null,
    flowUnit: 'MMscfd',
    plantDesignRate: 60,
    stages: [
      {
        id: 'stb-sep',
        name: 'Suction Scrubber',
        redundancy: 'series',
        requiredUnits: 1,
        degradedCredit: false,
        units: [
          {
            id: 'stb-s1',
            name: 'Suction Scrubber V-101',
            equipmentType: 'separator',
            capacity: 60,
            failureDist: { type: 'exponential', mttfHours: 7000 },
            repairDist: { type: 'exponential', mttrHours: 16 },
            pm: null,
          },
        ],
      },
      {
        id: 'stb-comp',
        name: 'Booster Compressor',
        redundancy: 'series',
        requiredUnits: 1,
        degradedCredit: false,
        units: [
          {
            id: 'stb-c1',
            name: 'Booster K-101',
            equipmentType: 'compressor',
            capacity: 60,
            failureDist: { type: 'weibull', beta: 1.7, etaHours: 2200 },
            repairDist: { type: 'exponential', mttrHours: 24 },
            pm: { intervalHours: 2190, durationHours: 24, startOffsetHours: 1000 },
          },
        ],
      },
      {
        id: 'stb-cool',
        name: 'Aftercooler',
        redundancy: 'series',
        requiredUnits: 1,
        degradedCredit: false,
        units: [
          {
            id: 'stb-e1',
            name: 'Fin-Fan Cooler E-101',
            equipmentType: 'cooler',
            capacity: 60,
            failureDist: { type: 'exponential', mttfHours: 4800 },
            repairDist: { type: 'fixed', mttrHours: 12 },
            pm: null,
          },
        ],
      },
    ],
  };
}

export function buildBlankStartPreset() {
  return {
    horizonHours: 8760,
    iterations: 1000,
    seed: null,
    flowUnit: 'MMscfd',
    plantDesignRate: null,
    stages: [],
  };
}

export const PRESET_DEFINITIONS = [
  { id: 'gas-compression', label: 'Gas Compression Facility (Default)', build: buildGasCompressionFacilityPreset },
  { id: 'offshore-two-train', label: 'Offshore 2-Train Compression', build: buildOffshoreTwoTrainPreset },
  { id: 'single-train-boost', label: 'Single-Train Boost Station', build: buildSingleTrainBoostPreset },
  { id: 'blank', label: 'Blank Start', build: buildBlankStartPreset },
];

export function getPresetConfig(presetId) {
  const found = PRESET_DEFINITIONS.find((p) => p.id === presetId);
  return found ? found.build() : buildGasCompressionFacilityPreset();
}
