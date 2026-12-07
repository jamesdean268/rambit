import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/web/app.js';
import type { SimulationResult } from '../../src/domain/types.js';

function getPort(server: Server): number {
  const address: string | AddressInfo | null = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('Expected AddressInfo from listening server');
  }
  return address.port;
}

function asObject(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Expected JSON object');
  }
  return value as Record<string, unknown>;
}

function makeUnitPayload(
  id: string,
  name: string,
  mttfHours: number,
  mttrHours: number,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    id,
    name,
    equipmentType: 'compressor',
    capacity: 60,
    failureDist: { type: 'exponential', mttfHours },
    repairDist: { type: 'exponential', mttrHours },
    pm: null,
    ...overrides,
  };
}

function buildSizedValidPayload(targetByteLength: number): string {
  const baseObj = {
    horizonHours: 100,
    iterations: 5,
    seed: 123,
    flowUnit: 'MMscfd',
    plantDesignRate: null,
    stages: [
      {
        id: 's-1',
        name: 'Stage 1',
        redundancy: 'series',
        units: [makeUnitPayload('u-1', 'Unit 1', 100, 2)],
      },
    ],
    padding: '',
  };
  const overhead = Buffer.byteLength(JSON.stringify(baseObj), 'utf8');
  const padLen = targetByteLength - overhead;
  if (padLen < 0) {
    throw new Error(
      `Target length ${String(targetByteLength)} smaller than base overhead ${String(overhead)}`
    );
  }
  baseObj.padding = 'a'.repeat(padLen);
  const serialized = JSON.stringify(baseObj);
  if (Buffer.byteLength(serialized, 'utf8') !== targetByteLength) {
    throw new Error('Failed to build exact byte-length payload');
  }
  return serialized;
}

describe('Challenger HTTP / Concurrency / Security Probes', () => {
  let server: Server | undefined;
  let port = 0;
  let baseUrl = '';

  beforeAll(async () => {
    server = createApp({
      seedProvider: {
        nextSeed: () => 777_777,
      },
    });
    const activeServer = server;
    await new Promise<void>((resolve) => {
      activeServer.listen(0, '127.0.0.1', () => {
        resolve();
      });
    });
    port = getPort(activeServer);
    baseUrl = `http://127.0.0.1:${String(port)}`;
  });

  afterAll(async () => {
    const activeServer = server;
    if (activeServer === undefined) {
      return;
    }
    await new Promise<void>((resolve, reject) => {
      activeServer.close((err) => {
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      });
    });
  });

  it('isolates 10 concurrent POST /api/simulate requests cleanly via Promise.all with zero state leakage', async () => {
    const makeBody = (seed: number) =>
      JSON.stringify({
        horizonHours: 2000,
        iterations: 50,
        seed,
        flowUnit: 'MMscfd',
        plantDesignRate: 120,
        stages: [
          {
            id: 's-1',
            name: 'Compression',
            redundancy: 'series',
            units: [makeUnitPayload('u-1', 'C1', 400, 10, { capacity: 120 })],
          },
          {
            id: 's-2',
            name: 'Export',
            redundancy: 'k-out-of-n',
            requiredUnits: 2,
            degradedCredit: true,
            units: [
              makeUnitPayload('p-1', 'P1', 300, 15, { equipmentType: 'pump' }),
              makeUnitPayload('p-2', 'P2', 300, 15, { equipmentType: 'pump' }),
              makeUnitPayload('p-3', 'P3', 300, 15, { equipmentType: 'pump' }),
            ],
          },
        ],
      });

    const seeds = [101, 202, 101, 303, 404, 202, 505, 101, 606, 707];
    const responses = await Promise.all(
      seeds.map(async (seed) => {
        const res = await fetch(`${baseUrl}/api/simulate`, {
          method: 'POST',
          headers: { 'content-type': 'application/json; charset=utf-8' },
          body: makeBody(seed),
        });
        expect(res.status).toBe(200);
        return JSON.parse(await res.text()) as SimulationResult;
      })
    );

    expect(responses).toHaveLength(10);
    for (let i = 0; i < seeds.length; i += 1) {
      expect(responses[i]?.seed).toBe(seeds[i]);
    }

    // Identical seeds produced identical outputs
    expect(responses[0]).toEqual(responses[2]);
    expect(responses[0]).toEqual(responses[7]);
    expect(responses[1]).toEqual(responses[5]);

    // Distinct seeds produced distinct summary outputs
    expect(responses[0]?.summary).not.toEqual(responses[1]?.summary);
    expect(responses[1]?.summary).not.toEqual(responses[3]?.summary);
  });

  it('enforces exact 65536-byte boundary (65536 accepted, 65537 returns 413 JSON)', async () => {
    const exactLimitValid = buildSizedValidPayload(65_536);
    const okRes = await fetch(`${baseUrl}/api/simulate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: exactLimitValid,
    });
    expect(okRes.status).toBe(200);
    const okBody = JSON.parse(await okRes.text()) as SimulationResult;
    expect(okBody.seed).toBe(123);

    const exactLimitInvalid = '{' + ' '.repeat(65_535);
    expect(Buffer.byteLength(exactLimitInvalid, 'utf8')).toBe(65_536);
    const badRes = await fetch(`${baseUrl}/api/simulate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: exactLimitInvalid,
    });
    expect(badRes.status).toBe(400);

    const oneByteOver = buildSizedValidPayload(65_537);
    const overRes = await fetch(`${baseUrl}/api/simulate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: oneByteOver,
    });
    expect(overRes.status).toBe(413);
    expect(overRes.headers.get('content-type')).toContain('application/json');
    const parsed = asObject(JSON.parse(await overRes.text()) as unknown);
    expect(asObject(parsed['error'])['code']).toBe('PAYLOAD_TOO_LARGE');
  });

  it('accepts chunked/slow-split POST /api/simulate body and Content-Type: application/json; charset=utf-8', async () => {
    const payload = JSON.stringify({
      horizonHours: 500,
      iterations: 10,
      seed: 99,
      stages: [
        {
          id: 's-1',
          name: 'Stage 1',
          redundancy: 'series',
          units: [makeUnitPayload('u-1', 'Unit 1', 200, 5)],
        },
      ],
    });

    const result = await new Promise<{ statusCode: number; body: string }>((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path: '/api/simulate',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Transfer-Encoding': 'chunked',
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => {
            resolve({
              statusCode: res.statusCode ?? 0,
              body: Buffer.concat(chunks).toString('utf8'),
            });
          });
        }
      );
      req.on('error', reject);

      const mid = Math.floor(payload.length / 2);
      req.write(payload.slice(0, mid));
      setTimeout(() => {
        req.write(payload.slice(mid));
        req.end();
      }, 15);
    });

    expect(result.statusCode).toBe(200);
    const parsed = JSON.parse(result.body) as SimulationResult;
    expect(parsed.seed).toBe(99);
  });

  it('returns 405 with Allow header on POST /health, DELETE /api/simulate, and HEAD /api/simulate', async () => {
    const postHealth = await fetch(`${baseUrl}/health`, { method: 'POST' });
    expect(postHealth.status).toBe(405);
    expect(postHealth.headers.get('allow')).toContain('GET');

    for (const method of ['DELETE', 'PUT', 'HEAD']) {
      const res = await fetch(`${baseUrl}/api/simulate`, { method });
      expect(res.status).toBe(405);
      expect(res.headers.get('allow')).toContain('POST');
    }
  });

  it('handles nested prototype pollution JSON payloads over HTTP safely without polluting server Object.prototype', async () => {
    const maliciousJson =
      '{"__proto__":{"httpPolluted":true},"constructor":{"prototype":{"httpPolluted2":true}},"seed":5,"horizonHours":200,"iterations":5,"stages":[{"__proto__":{"stagePolluted":true},"id":"s1","name":"S1","redundancy":"series","units":[{"__proto__":{"unitPolluted":true},"id":"u1","name":"U1","equipmentType":"compressor","capacity":60,"failureDist":{"__proto__":{"distPolluted":true},"type":"weibull","beta":2,"etaHours":500},"repairDist":{"type":"fixed","mttrHours":5},"pm":{"__proto__":{"pmPolluted":true},"intervalHours":100,"durationHours":5,"startOffsetHours":10}}]}]}';

    const res = await fetch(`${baseUrl}/api/simulate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: maliciousJson,
    });
    expect(res.status).toBe(200);
    const result = JSON.parse(await res.text()) as SimulationResult;
    expect(result.seed).toBe(5);
    expect(({} as Record<string, unknown>)['httpPolluted']).toBeUndefined();
    expect(({} as Record<string, unknown>)['httpPolluted2']).toBeUndefined();
    expect(({} as Record<string, unknown>)['stagePolluted']).toBeUndefined();
    expect(({} as Record<string, unknown>)['unitPolluted']).toBeUndefined();
    expect(({} as Record<string, unknown>)['distPolluted']).toBeUndefined();
    expect(({} as Record<string, unknown>)['pmPolluted']).toBeUndefined();
  });

  it('enforces byte-length 65536 limit on multi-byte UTF-8 payloads and rejects empty/primitive JSON bodies with 400', async () => {
    // 22,000 3-byte UTF-8 chars = 66,000 bytes > 65,536 even though string.length < 65,536
    const utf8Over = JSON.stringify({ note: '\u4e2d'.repeat(22_000) });
    expect(utf8Over.length).toBeLessThan(65_536);
    expect(Buffer.byteLength(utf8Over, 'utf8')).toBeGreaterThan(65_536);

    const utf8Res = await fetch(`${baseUrl}/api/simulate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: utf8Over,
    });
    expect(utf8Res.status).toBe(413);
    const utf8Err = asObject(JSON.parse(await utf8Res.text()) as unknown);
    expect(asObject(utf8Err['error'])['code']).toBe('PAYLOAD_TOO_LARGE');

    const emptyRes = await fetch(`${baseUrl}/api/simulate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '',
    });
    expect(emptyRes.status).toBe(400);

    for (const primitive of ['null', '[]', '42', '"hello"']) {
      const primRes = await fetch(`${baseUrl}/api/simulate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: primitive,
      });
      expect(primRes.status).toBe(400);
      const primErr = asObject(JSON.parse(await primRes.text()) as unknown);
      expect(asObject(primErr['error'])['code']).toBe('VALIDATION_ERROR');
    }
  });

  it('rejects expanded §2.6 validation boundary violations (beta, PM duration >= interval, invalid equipmentType, legacy v1 unit) with 400 VALIDATION_ERROR', async () => {
    const invalidPayloads: unknown[] = [
      // Weibull beta < 0.2
      {
        horizonHours: 500,
        iterations: 10,
        stages: [
          {
            id: 's-1',
            name: 'S1',
            redundancy: 'series',
            units: [
              makeUnitPayload('u-1', 'U1', 100, 5, {
                failureDist: { type: 'weibull', beta: 0.1, etaHours: 500 },
              }),
            ],
          },
        ],
      },
      // PM durationHours >= intervalHours
      {
        horizonHours: 500,
        iterations: 10,
        stages: [
          {
            id: 's-1',
            name: 'S1',
            redundancy: 'series',
            units: [
              makeUnitPayload('u-1', 'U1', 100, 5, {
                pm: { intervalHours: 100, durationHours: 100, startOffsetHours: 0 },
              }),
            ],
          },
        ],
      },
      // Unknown equipmentType
      {
        horizonHours: 500,
        iterations: 10,
        stages: [
          {
            id: 's-1',
            name: 'S1',
            redundancy: 'series',
            units: [
              makeUnitPayload('u-1', 'U1', 100, 5, {
                equipmentType: 'boiler',
              }),
            ],
          },
        ],
      },
      // Legacy pre-v2 unit payload
      {
        horizonHours: 500,
        iterations: 10,
        stages: [
          {
            id: 's-1',
            name: 'S1',
            redundancy: 'series',
            units: [{ id: 'u-1', name: 'Legacy', mttfHours: 100, mttrHours: 5 }],
          },
        ],
      },
    ];

    for (const payload of invalidPayloads) {
      const res = await fetch(`${baseUrl}/api/simulate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      expect(res.status).toBe(400);
      const parsed = asObject(JSON.parse(await res.text()) as unknown);
      const errObj = asObject(parsed['error']);
      expect(errObj['code']).toBe('VALIDATION_ERROR');
      expect(Array.isArray(errObj['details'])).toBe(true);
    }
  });

  it('accepts maximum 100-unit facility payload within 65536-byte limit and completes cleanly', async () => {
    const stages = Array.from({ length: 10 }, (_, sIdx) => ({
      id: `s-${String(sIdx)}`,
      name: `Stage ${String(sIdx)}`,
      redundancy: 'parallel',
      units: Array.from({ length: 10 }, (_, uIdx) =>
        makeUnitPayload(`u-${String(uIdx)}`, `U${String(uIdx)}`, 1000, 10, {
          equipmentType: 'compressor',
          capacity: 60,
        })
      ),
    }));

    const body = JSON.stringify({
      horizonHours: 1000,
      iterations: 5,
      seed: 12,
      flowUnit: 'MMscfd',
      plantDesignRate: 600,
      stages,
    });
    expect(Buffer.byteLength(body, 'utf8')).toBeLessThan(65_536);

    const res = await fetch(`${baseUrl}/api/simulate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    });
    expect(res.status).toBe(200);
    const result = JSON.parse(await res.text()) as SimulationResult;
    expect(result.unitMetrics).toHaveLength(100);
    expect(result.stageMetrics).toHaveLength(10);
  });
});
