import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/web/app.js';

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

describe('GET /health integration', () => {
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

  it('returns 200 JSON health payload and security headers on GET /health and GET /health?check=1', async () => {
    for (const path of ['/health', '/health?check=1']) {
      const response = await fetch(`${baseUrl}${path}`);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('application/json');
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(response.headers.get('x-frame-options')).toBe('DENY');
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');

      const parsed = asObject(JSON.parse(await response.text()) as unknown);
      expect(parsed['status']).toBe('ok');
      expect(parsed['service']).toBe('rambit');
      expect(typeof parsed['uptimeSeconds']).toBe('number');
      expect(parsed['uptimeSeconds']).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(parsed['uptimeSeconds'])).toBe(true);
    }
  });

  it('returns 405 with Allow header on POST /health', async () => {
    const response = await fetch(`${baseUrl}/health`, { method: 'POST' });
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toContain('GET');
    expect(response.headers.get('content-type')).toContain('application/json');

    const parsed = asObject(JSON.parse(await response.text()) as unknown);
    const errorObj = asObject(parsed['error']);
    expect(typeof errorObj['code']).toBe('string');
    expect(typeof errorObj['message']).toBe('string');
  });
});
