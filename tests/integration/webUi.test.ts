import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EQUIPMENT_TYPES } from '../../src/domain/equipment.js';
import type { SimulationResult } from '../../src/domain/types.js';
import { createApp } from '../../src/web/app.js';

interface PresetDef {
  readonly id: string;
  readonly label: string;
  readonly build: () => Record<string, unknown>;
}

interface PresetsModule {
  readonly PRESET_DEFINITIONS: readonly PresetDef[];
}

interface StorageModule {
  readonly validatePlantConfig: (raw: unknown) => {
    readonly valid: boolean;
    readonly error?: string;
    readonly config?: Record<string, unknown>;
  };
}

async function loadFrontendModule<T>(relPath: string): Promise<T> {
  const fileUrl = pathToFileURL(path.resolve(process.cwd(), 'src', 'web', 'public', relPath)).href;
  return (await import(fileUrl)) as T;
}

function getPort(server: Server): number {
  const address: string | AddressInfo | null = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('Expected AddressInfo from listening server');
  }
  return address.port;
}

const JS_MODULE_ROUTES = [
  '/app.js',
  '/js/icons.js',
  '/js/math.js',
  '/js/presets.js',
  '/js/storage.js',
  '/js/builder.js',
  '/js/inspector.js',
  '/js/results.js',
] as const;

const FORBIDDEN_SINKS = [
  'innerHTML',
  'outerHTML',
  'insertAdjacentHTML',
  'eval(',
  'new Function',
  'document.write',
] as const;

describe('Web UI routes integration', () => {
  let server: Server;
  let baseUrl = '';

  beforeAll(async () => {
    server = createApp();
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        resolve();
      });
    });
    baseUrl = `http://127.0.0.1:${String(getPort(server))}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      });
    });
  });

  it('serves GET / and GET /?demo=1 with strict CSP, security headers, and modular shell markup', async () => {
    for (const reqPath of ['/', '/?demo=1']) {
      const response = await fetch(`${baseUrl}${reqPath}`);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(response.headers.get('x-frame-options')).toBe('DENY');
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');

      const csp = response.headers.get('content-security-policy');
      expect(csp).toBeTruthy();
      expect(csp).not.toContain('unsafe-inline');
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("script-src 'self'");
      expect(csp).toContain("style-src 'self'");
      expect(csp).toContain("object-src 'none'");
      expect(csp).toContain("base-uri 'none'");
      expect(csp).toContain("frame-ancestors 'none'");

      const html = await response.text();
      expect(html).toContain('/styles.css');
      expect(html).toContain('/app.js');
      expect(html).toContain('type="module"');
      expect(html).not.toMatch(/<style[\s>]/i);
      expect(html).not.toMatch(/\sonclick=/i);
      expect(html).not.toMatch(/\sstyle=/i);
      expect(html).toContain('id="builder-view"');
      expect(html).toContain('id="results-view"');
      expect(html).toContain('id="inspector-drawer"');
      expect(html).toContain('id="theme-toggle"');
      expect(html).toContain('id="preset-select"');
    }
  });

  it('serves GET /styles.css with text/css content type and light/dark theme tokens', async () => {
    const response = await fetch(`${baseUrl}/styles.css`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/css; charset=utf-8');
    const css = await response.text();
    expect(css.trim().length).toBeGreaterThan(0);
    expect(css).toContain('data-theme="dark"');
    expect(css).toContain('radial-gradient');
  });

  it('serves GET /app.js and all /js/*.js modules without forbidden DOM or eval sinks', async () => {
    for (const route of JS_MODULE_ROUTES) {
      const response = await fetch(`${baseUrl}${route}`);
      expect(response.status, `${route} should return 200`).toBe(200);
      expect(response.headers.get('content-type')).toBe('application/javascript; charset=utf-8');
      const js = await response.text();
      expect(js.trim().length, `${route} should be non-empty`).toBeGreaterThan(0);

      for (const sink of FORBIDDEN_SINKS) {
        expect(js, `${route} must not contain ${sink}`).not.toContain(sink);
      }
    }

    const appJs = await (await fetch(`${baseUrl}/app.js`)).text();
    expect(appJs).toContain('/api/simulate');
  });

  it('includes all 8 equipment types and Gas Compression Facility / Blank Start presets in served frontend modules', async () => {
    const iconsJs = await (await fetch(`${baseUrl}/js/icons.js`)).text();
    const presetsJs = await (await fetch(`${baseUrl}/js/presets.js`)).text();

    for (const eqType of EQUIPMENT_TYPES) {
      expect(iconsJs, `icons.js should handle ${eqType}`).toContain(eqType);
      expect(presetsJs, `presets.js should define catalog metadata for ${eqType}`).toContain(eqType);
    }

    expect(iconsJs).toContain('createElementNS');
    expect(presetsJs).toContain('Gas Compression Facility');
    expect(presetsJs).toContain('Blank Start');
    expect(presetsJs).toContain('Wellhead Gathering');
    expect(presetsJs).toContain('Gas Compression');
  });

  it('rejects path traversal and non-allowlisted static paths with 404 JSON', async () => {
    const blockedPaths = [
      '/js/unknown.js',
      '/public/index.html',
      '/views/home.ts',
    ];

    for (const reqPath of blockedPaths) {
      const response = await fetch(`${baseUrl}${reqPath}`);
      expect(response.status, `${reqPath} should return 404`).toBe(404);
      expect(response.headers.get('content-type')).toContain('application/json');
    }

    const rawPort = getPort(server);
    for (const rawPath of ['/js/../app.js', '/js/%2e%2e/app.js', '/js/..%2fapp.js']) {
      const result = await new Promise<{ statusCode: number; contentType: string | undefined }>(
        (resolve, reject) => {
          const req = http.request(
            { hostname: '127.0.0.1', port: rawPort, path: rawPath, method: 'GET' },
            (res) => {
              res.resume();
              res.on('end', () => {
                resolve({
                  statusCode: res.statusCode ?? 0,
                  contentType: res.headers['content-type'],
                });
              });
            }
          );
          req.on('error', reject);
          req.end();
        }
      );
      expect(result.statusCode, `${rawPath} should return 404`).toBe(404);
      expect(result.contentType).toContain('application/json');
    }
  });

  it('returns 405 with Allow: GET for non-GET methods on static UI routes', async () => {
    for (const route of ['/', '/styles.css', '/app.js', '/js/icons.js']) {
      const response = await fetch(`${baseUrl}${route}`, { method: 'POST' });
      expect(response.status, `POST ${route} should return 405`).toBe(405);
      expect(response.headers.get('allow')).toBe('GET');
    }
  });

  it('packages all frontend assets via scripts/copy-assets.mjs and src/web/public', async () => {
    const publicDir = path.resolve(process.cwd(), 'src', 'web', 'public');
    const copyScript = path.resolve(process.cwd(), 'scripts', 'copy-assets.mjs');
    const pkgJsonRaw = await fs.readFile(path.resolve(process.cwd(), 'package.json'), 'utf8');
    const pkgJson = JSON.parse(pkgJsonRaw) as { scripts?: Record<string, string> };

    expect(pkgJson.scripts?.['build']).toContain('copy-assets.mjs');
    await expect(fs.access(copyScript)).resolves.toBeUndefined();
    await expect(fs.access(path.join(publicDir, 'index.html'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(publicDir, 'styles.css'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(publicDir, 'app.js'))).resolves.toBeUndefined();
    for (const route of JS_MODULE_ROUTES.slice(1)) {
      const rel = route.replace(/^\//, '');
      await expect(fs.access(path.join(publicDir, rel))).resolves.toBeUndefined();
    }
  });

  it('POSTs all non-blank frontend presets cleanly to /api/simulate returning 200', async () => {
    const { PRESET_DEFINITIONS } = await loadFrontendModule<PresetsModule>('js/presets.js');
    const { validatePlantConfig } = await loadFrontendModule<StorageModule>('js/storage.js');

    for (const presetDef of PRESET_DEFINITIONS) {
      const config = presetDef.build();
      const validation = validatePlantConfig(config);
      expect(validation.valid, `Preset ${presetDef.id} should pass validatePlantConfig`).toBe(true);

      const stages = config['stages'] as unknown[];
      if (presetDef.id === 'blank') {
        expect(stages).toHaveLength(0);
        continue;
      }

      const payload: Record<string, unknown> = { ...config };
      if (payload['seed'] === null) {
        delete payload['seed'];
      }

      const response = await fetch(`${baseUrl}/api/simulate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      expect(response.status, `Preset ${presetDef.id} should simulate with 200`).toBe(200);
      const result = (await response.json()) as SimulationResult;
      expect(result.stageMetrics.length).toBe(stages.length);
    }
  });

  it('rejects out-of-range backend bounds and invalid stage invariants in storage.validatePlantConfig', async () => {
    const { PRESET_DEFINITIONS } = await loadFrontendModule<PresetsModule>('js/presets.js');
    const { validatePlantConfig } = await loadFrontendModule<StorageModule>('js/storage.js');

    const baseBuilder = PRESET_DEFINITIONS.find((p) => p.id === 'single-train-boost');
    if (!baseBuilder) {
      throw new Error('Expected single-train-boost preset to exist');
    }
    const makeBase = () =>
      structuredClone(baseBuilder.build()) as {
        horizonHours: number;
        iterations: number;
        seed: number | null;
        flowUnit: string;
        plantDesignRate: number | null;
        stages: Array<{
          id: string;
          name: string;
          redundancy: string;
          requiredUnits: number;
          degradedCredit: boolean;
          units: Array<{
            id: string;
            name: string;
            equipmentType: string;
            capacity: number;
            failureDist: Record<string, unknown>;
            repairDist: Record<string, unknown>;
            pm: Record<string, unknown> | null;
          }>;
        }>;
      };

    expect(validatePlantConfig(makeBase()).valid).toBe(true);

    const firstUnit = (cfg: ReturnType<typeof makeBase>) => {
      const stage = cfg.stages[0];
      const unit = stage?.units[0];
      if (!stage || !unit) {
        throw new Error('Expected first stage and unit');
      }
      return { stage, unit };
    };

    const invalidCases: Array<[string, (cfg: ReturnType<typeof makeBase>) => void]> = [
      ['mttfHours > 1_000_000', (c) => { firstUnit(c).unit.failureDist = { type: 'exponential', mttfHours: 2_000_000 }; }],
      ['weibull beta > 20', (c) => { firstUnit(c).unit.failureDist = { type: 'weibull', beta: 25, etaHours: 2000 }; }],
      ['weibull etaHours > 1_000_000', (c) => { firstUnit(c).unit.failureDist = { type: 'weibull', beta: 1.5, etaHours: 2_000_000 }; }],
      ['mttrHours > 100_000', (c) => { firstUnit(c).unit.repairDist = { type: 'exponential', mttrHours: 200_000 }; }],
      ['capacity > 1_000_000_000', (c) => { firstUnit(c).unit.capacity = 2_000_000_000; }],
      ['plantDesignRate > 1_000_000_000', (c) => { c.plantDesignRate = 2_000_000_000; }],
      ['series with degradedCredit: true', (c) => { firstUnit(c).stage.degradedCredit = true; }],
      ['series with mismatched requiredUnits', (c) => { firstUnit(c).stage.requiredUnits = 2; }],
      ['parallel with requiredUnits != 1', (c) => { firstUnit(c).stage.redundancy = 'parallel'; firstUnit(c).stage.requiredUnits = 2; }],
      ['unit name > 100 chars', (c) => { firstUnit(c).unit.name = 'X'.repeat(101); }],
      ['pm durationHours >= intervalHours', (c) => { firstUnit(c).unit.pm = { intervalHours: 100, durationHours: 100, startOffsetHours: 0 }; }],
    ];

    for (const [label, mutate] of invalidCases) {
      const cfg = makeBase();
      mutate(cfg);
      const res = validatePlantConfig(cfg);
      expect(res.valid, `Expected validatePlantConfig to reject: ${label}`).toBe(false);
    }
  });
});
