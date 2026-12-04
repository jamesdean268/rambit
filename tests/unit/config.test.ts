import { describe, expect, it } from 'vitest';
import { loadRuntimeConfig } from '../../src/infrastructure/config.js';

describe('loadRuntimeConfig', () => {
  it('returns default values when environment variables are omitted', () => {
    expect(loadRuntimeConfig({})).toEqual({
      port: 3000,
      host: '0.0.0.0',
      nodeEnv: 'development',
    });
  });

  it('parses valid PORT, HOST, and NODE_ENV overrides', () => {
    expect(
      loadRuntimeConfig({
        PORT: '8080',
        HOST: '127.0.0.1',
        NODE_ENV: 'production',
      })
    ).toEqual({
      port: 8080,
      host: '127.0.0.1',
      nodeEnv: 'production',
    });

    expect(
      loadRuntimeConfig({
        PORT: '1',
        HOST: 'localhost',
        NODE_ENV: 'test',
      })
    ).toEqual({
      port: 1,
      host: 'localhost',
      nodeEnv: 'test',
    });
  });

  it('throws on invalid PORT values', () => {
    for (const invalidPort of ['0', '65536', '', '3000abc', '3.14', '-1', '   ']) {
      expect(() => loadRuntimeConfig({ PORT: invalidPort })).toThrow();
    }
  });

  it('throws on empty or whitespace-only HOST values', () => {
    for (const invalidHost of ['', '   ', '\t\n']) {
      expect(() => loadRuntimeConfig({ HOST: invalidHost })).toThrow();
    }
  });

  it('throws on invalid NODE_ENV values', () => {
    for (const invalidEnv of ['staging', 'prod', '']) {
      expect(() => loadRuntimeConfig({ NODE_ENV: invalidEnv })).toThrow();
    }
  });
});
