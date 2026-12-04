import { randomInt } from 'node:crypto';
import type { SeedProvider } from '../application/index.js';

const UINT32_UPPER_BOUND = 4_294_967_296;

export class CryptoSeedProvider implements SeedProvider {
  public nextSeed(): number {
    return randomInt(0, UINT32_UPPER_BOUND);
  }
}
