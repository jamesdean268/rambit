import { runMonteCarloSimulation, type SimulationResult } from '../domain/index.js';
import type { SeedProvider } from './ports.js';
import { validateSimulationInput } from './validation.js';

export function simulateAvailability(
  input: unknown,
  seedProvider: SeedProvider
): SimulationResult {
  const config = validateSimulationInput(input, seedProvider);
  return runMonteCarloSimulation(config);
}
