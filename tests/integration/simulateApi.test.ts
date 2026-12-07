import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/web/app.js';
import type { SimulationResult } from '../../src/domain/types.js';
import apiFixture from '../fixtures/api-simulate-response.json' with { type: 'json' };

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

describe('POST /api/simulate integration', () => {
  let server: Server | undefined;
  let baseUrl = '';

  beforeAll(async () => {
    server = createApp({
      seedProvider: {
        nextSeed: () => 42,
      },
    });
    const activeServer = server;
    await new Promise<void>((resolve) => {
      activeServer.listen(0, '127.0.0.1', () => {
        resolve();
      });
    });
    baseUrl = `http://127.0.0.1:${String(getPort(activeServer))}`;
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

  it('returns 200 with full SimulationResult matching golden fixture when seeded', async () => {
    const response = await fetch(`${baseUrl}/api/simulate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(apiFixture.request),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');

    const result = JSON.parse(await response.text()) as SimulationResult;
    const expected = apiFixture.expected;

    expect(result.seed).toBe(expected.seed);
    expect(result.horizonHours).toBe(expected.horizonHours);
    expect(result.iterations).toBe(expected.iterations);
    expect(result.analyticalSystemAvailability).toBeCloseTo(
      expected.analyticalSystemAvailability,
      12
    );
    expect(result.summary.flowUnit).toBe(expected.summary.flowUnit);
    expect(result.summary.plantDesignRate).toBe(expected.summary.plantDesignRate);
    expect(result.summary.targetRate).toBe(expected.summary.targetRate);
    expect(result.summary.meanOperationalAvailability).toBeCloseTo(
      expected.summary.meanOperationalAvailability,
      12
    );
    expect(result.summary.meanProductionAvailability).toBeCloseTo(
      expected.summary.meanProductionAvailability,
      12
    );
    expect(result.summary.meanProductionAvailability).toBeGreaterThan(
      result.summary.meanOperationalAvailability
    );
    expect(result.summary.meanDeliveredCapacity).toBeCloseTo(
      expected.summary.meanDeliveredCapacity,
      10
    );
    expect(result.summary.meanLostCapacity).toBeCloseTo(expected.summary.meanLostCapacity, 10);
    expect(result.summary.p10Availability).toBeCloseTo(expected.summary.p10Availability, 12);
    expect(result.summary.p50Availability).toBeCloseTo(expected.summary.p50Availability, 12);
    expect(result.summary.p90Availability).toBeCloseTo(expected.summary.p90Availability, 12);
    expect(result.summary.p10Availability).toBeLessThan(result.summary.p50Availability);
    expect(result.summary.p50Availability).toBeLessThan(result.summary.p90Availability);
    expect(result.summary.stdDevAvailability).toBeGreaterThan(0);
    expect(result.summary.stdDevAvailability).toBeCloseTo(
      expected.summary.stdDevAvailability,
      12
    );
    expect(result.summary.meanDowntimeHours).toBeCloseTo(expected.summary.meanDowntimeHours, 10);
    expect(result.summary.meanPlannedDowntimeHours).toBe(expected.summary.meanPlannedDowntimeHours);
    expect(result.summary.meanUnplannedDowntimeHours).toBeCloseTo(
      expected.summary.meanUnplannedDowntimeHours,
      10
    );
    expect(result.summary.meanFailureCount).toBeCloseTo(expected.summary.meanFailureCount, 12);
    expect(result.summary.meanFailureCount).toBeGreaterThan(0);
    expect(result.summary.meanLostProductionHours).toBeCloseTo(
      expected.summary.meanLostProductionHours,
      10
    );

    expect(result.stageMetrics).toHaveLength(expected.stageMetrics.length);
    for (let i = 0; i < expected.stageMetrics.length; i += 1) {
      const actualStage = result.stageMetrics[i];
      const expectedStage = expected.stageMetrics[i];
      if (!actualStage || !expectedStage) {
        throw new Error('Expected stage metric entry');
      }
      expect(actualStage.stageId).toBe(expectedStage.stageId);
      expect(actualStage.stageName).toBe(expectedStage.stageName);
      expect(actualStage.redundancy).toBe(expectedStage.redundancy);
      expect(actualStage.requiredUnits).toBe(expectedStage.requiredUnits);
      expect(actualStage.totalUnits).toBe(expectedStage.totalUnits);
      expect(actualStage.nominalCapacity).toBe(expectedStage.nominalCapacity);
      expect(actualStage.meanOperationalAvailability).toBeCloseTo(
        expectedStage.meanOperationalAvailability,
        12
      );
      expect(actualStage.meanDeliveredCapacity).toBeCloseTo(
        expectedStage.meanDeliveredCapacity,
        10
      );
      expect(actualStage.bottleneckShare).toBeCloseTo(expectedStage.bottleneckShare, 12);
    }

    expect(result.unitMetrics).toHaveLength(expected.unitMetrics.length);
    for (let i = 0; i < expected.unitMetrics.length; i += 1) {
      const actualUnit = result.unitMetrics[i];
      const expectedUnit = expected.unitMetrics[i];
      if (!actualUnit || !expectedUnit) {
        throw new Error('Expected unit metric entry');
      }
      expect(actualUnit.stageId).toBe(expectedUnit.stageId);
      expect(actualUnit.stageName).toBe(expectedUnit.stageName);
      expect(actualUnit.unitId).toBe(expectedUnit.unitId);
      expect(actualUnit.unitName).toBe(expectedUnit.unitName);
      expect(actualUnit.equipmentType).toBe(expectedUnit.equipmentType);
      expect(actualUnit.capacity).toBe(expectedUnit.capacity);
      expect(actualUnit.impliedMttfHours).toBeCloseTo(expectedUnit.impliedMttfHours, 12);
      expect(actualUnit.mttrHours).toBe(expectedUnit.mttrHours);
      expect(actualUnit.meanAvailability).toBeCloseTo(expectedUnit.meanAvailability, 12);
      expect(actualUnit.meanDowntimeHours).toBeCloseTo(expectedUnit.meanDowntimeHours, 10);
      expect(actualUnit.meanPlannedDowntimeHours).toBe(expectedUnit.meanPlannedDowntimeHours);
      expect(actualUnit.meanUnplannedDowntimeHours).toBeCloseTo(
        expectedUnit.meanUnplannedDowntimeHours,
        10
      );
      expect(actualUnit.meanFailureCount).toBeCloseTo(expectedUnit.meanFailureCount, 12);
      expect(actualUnit.meanFailureCount).toBeGreaterThan(0);
      expect(actualUnit.meanPlannedMaintenanceCount).toBe(
        expectedUnit.meanPlannedMaintenanceCount
      );
      expect(actualUnit.criticalityIndex).toBeCloseTo(expectedUnit.criticalityIndex, 12);
      expect(actualUnit.criticalityIndex).toBeGreaterThan(0);
    }

    expect(result.histogram).toHaveLength(expected.histogram.length);
    for (let i = 0; i < expected.histogram.length; i += 1) {
      const actualBin = result.histogram[i];
      const expectedBin = expected.histogram[i];
      if (!actualBin || !expectedBin) {
        throw new Error('Expected histogram bin');
      }
      expect(actualBin.rangeStart).toBeCloseTo(expectedBin.rangeStart, 12);
      expect(actualBin.rangeEnd).toBeCloseTo(expectedBin.rangeEnd, 12);
      expect(actualBin.count).toBe(expectedBin.count);
    }
  });

  it('supports Weibull failureDist, Fixed repairDist, staggered PM, flowUnit, and plantDesignRate over HTTP', async () => {
    const response = await fetch(`${baseUrl}/api/simulate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        horizonHours: 4380,
        iterations: 50,
        seed: 2026,
        flowUnit: 'bbl/d',
        plantDesignRate: 100,
        stages: [
          {
            id: 'stage-comp',
            name: 'Compression',
            redundancy: 'k-out-of-n',
            requiredUnits: 2,
            degradedCredit: true,
            units: [
              {
                id: 'comp-1',
                name: 'Compressor A',
                equipmentType: 'compressor',
                capacity: 60,
                failureDist: { type: 'weibull', beta: 2.5, etaHours: 2000 },
                repairDist: { type: 'fixed', mttrHours: 24 },
                pm: { intervalHours: 1460, durationHours: 24, startOffsetHours: 500 },
              },
              {
                id: 'comp-2',
                name: 'Compressor B',
                equipmentType: 'compressor',
                capacity: 60,
                failureDist: { type: 'weibull', beta: 2.5, etaHours: 2000 },
                repairDist: { type: 'fixed', mttrHours: 24 },
                pm: { intervalHours: 1460, durationHours: 24, startOffsetHours: 1000 },
              },
              {
                id: 'comp-3',
                name: 'Compressor C',
                equipmentType: 'driver',
                capacity: 60,
                failureDist: { type: 'exponential', mttfHours: 2400 },
                repairDist: { type: 'exponential', mttrHours: 20 },
                pm: null,
              },
            ],
          },
        ],
      }),
    });

    expect(response.status).toBe(200);
    const result = JSON.parse(await response.text()) as SimulationResult;
    expect(result.summary.flowUnit).toBe('bbl/d');
    expect(result.summary.plantDesignRate).toBe(100);
    expect(result.summary.targetRate).toBe(100);
    expect(result.summary.meanPlannedDowntimeHours).toBeGreaterThanOrEqual(0);
    expect(result.summary.meanPlannedDowntimeHours + result.summary.meanUnplannedDowntimeHours).toBe(
      result.summary.meanDowntimeHours
    );
    expect(result.stageMetrics).toHaveLength(1);
    expect(result.unitMetrics[0]?.meanPlannedMaintenanceCount).toBeGreaterThan(0);
    expect(result.unitMetrics[0]?.impliedMttfHours).toBeLessThan(2000);
  });

  it('uses injected seedProvider when seed is omitted', async () => {
    const unseededRequest = {
      horizonHours: apiFixture.request.horizonHours,
      iterations: apiFixture.request.iterations,
      flowUnit: apiFixture.request.flowUnit,
      plantDesignRate: apiFixture.request.plantDesignRate,
      stages: apiFixture.request.stages,
    };

    const response = await fetch(`${baseUrl}/api/simulate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(unseededRequest),
    });

    expect(response.status).toBe(200);
    const result = JSON.parse(await response.text()) as SimulationResult;
    expect(result.seed).toBe(42);
  });

  it('uses injected seedProvider and returns 200 when seed is explicitly null', async () => {
    const nullSeedRequest = {
      horizonHours: apiFixture.request.horizonHours,
      iterations: apiFixture.request.iterations,
      seed: null,
      flowUnit: apiFixture.request.flowUnit,
      plantDesignRate: apiFixture.request.plantDesignRate,
      stages: apiFixture.request.stages,
    };

    const response = await fetch(`${baseUrl}/api/simulate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(nullSeedRequest),
    });

    expect(response.status).toBe(200);
    const result = JSON.parse(await response.text()) as SimulationResult;
    expect(result.seed).toBe(42);
  });

  it('returns 415 on non-JSON Content-Type', async () => {
    const response = await fetch(`${baseUrl}/api/simulate`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: JSON.stringify(apiFixture.request),
    });

    expect(response.status).toBe(415);
    const parsed = asObject(JSON.parse(await response.text()) as unknown);
    const errorObj = asObject(parsed['error']);
    expect(typeof errorObj['code']).toBe('string');
  });

  it('returns 400 on malformed JSON body', async () => {
    const response = await fetch(`${baseUrl}/api/simulate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{not-valid-json',
    });

    expect(response.status).toBe(400);
    const parsed = asObject(JSON.parse(await response.text()) as unknown);
    const errorObj = asObject(parsed['error']);
    expect(typeof errorObj['code']).toBe('string');
  });

  it('returns 400 VALIDATION_ERROR on invalid simulation payload', async () => {
    const response = await fetch(`${baseUrl}/api/simulate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        horizonHours: 0,
        flowUnit: 'invalid-unit',
        plantDesignRate: -10,
        stages: [],
      }),
    });

    expect(response.status).toBe(400);
    const parsed = asObject(JSON.parse(await response.text()) as unknown);
    const errorObj = asObject(parsed['error']);
    expect(errorObj['code']).toBe('VALIDATION_ERROR');
    expect(typeof errorObj['message']).toBe('string');
    expect(Array.isArray(errorObj['details'])).toBe(true);
  });

  it('returns 413 PAYLOAD_TOO_LARGE with valid JSON error body when body exceeds 65536 bytes', async () => {
    const oversizedPayload = JSON.stringify({
      horizonHours: 100,
      iterations: 10,
      stages: [
        {
          id: 's-1',
          name: 'A'.repeat(70_000),
          redundancy: 'series',
          units: [
            {
              id: 'u-1',
              name: 'U1',
              equipmentType: 'compressor',
              capacity: 60,
              failureDist: { type: 'exponential', mttfHours: 100 },
              repairDist: { type: 'exponential', mttrHours: 1 },
            },
          ],
        },
      ],
    });

    const response = await fetch(`${baseUrl}/api/simulate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: oversizedPayload,
    });

    expect(response.status).toBe(413);
    expect(response.headers.get('content-type')).toContain('application/json');
    const parsed = asObject(JSON.parse(await response.text()) as unknown);
    const errorObj = asObject(parsed['error']);
    expect(errorObj['code']).toBe('PAYLOAD_TOO_LARGE');
    expect(typeof errorObj['message']).toBe('string');
  });

  it('returns 422 SIMULATION_BUDGET_EXCEEDED on simulation event budget overflow', async () => {
    const response = await fetch(`${baseUrl}/api/simulate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        horizonHours: 87600,
        iterations: 100,
        seed: 1,
        stages: [
          {
            id: 's-heavy',
            name: 'Heavy',
            redundancy: 'series',
            units: [
              {
                id: 'u-1',
                name: 'Fast Fail',
                equipmentType: 'compressor',
                capacity: 60,
                failureDist: { type: 'exponential', mttfHours: 1 },
                repairDist: { type: 'exponential', mttrHours: 1 },
              },
            ],
          },
        ],
      }),
    });

    expect(response.status).toBe(422);
    const parsed = asObject(JSON.parse(await response.text()) as unknown);
    const errorObj = asObject(parsed['error']);
    expect(errorObj['code']).toBe('SIMULATION_BUDGET_EXCEEDED');
    expect(typeof errorObj['message']).toBe('string');
  });

  it('returns 404 on unknown routes and 405 on GET /api/simulate', async () => {
    const notFound = await fetch(`${baseUrl}/unknown`);
    expect(notFound.status).toBe(404);
    const nfParsed = asObject(JSON.parse(await notFound.text()) as unknown);
    expect(asObject(nfParsed['error'])['code']).toBeTypeOf('string');

    const methodNotAllowed = await fetch(`${baseUrl}/api/simulate`, { method: 'GET' });
    expect(methodNotAllowed.status).toBe(405);
    expect(methodNotAllowed.headers.get('allow')).toContain('POST');
    const mnaParsed = asObject(JSON.parse(await methodNotAllowed.text()) as unknown);
    expect(asObject(mnaParsed['error'])['code']).toBeTypeOf('string');
  });
});
