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

export const EQUIPMENT_TYPES: readonly EquipmentType[] = [
  'wellhead',
  'separator',
  'compressor',
  'pump',
  'cooler',
  'valve',
  'vessel',
  'driver',
];

export const EQUIPMENT_METADATA: Readonly<Record<EquipmentType, EquipmentMetadata>> = {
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

export function isEquipmentType(value: unknown): value is EquipmentType {
  return typeof value === 'string' && Object.hasOwn(EQUIPMENT_METADATA, value);
}
