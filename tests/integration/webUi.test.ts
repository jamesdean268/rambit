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

  it('serves GET / and GET /?demo=1 with strict CSP, security headers, and asset links', async () => {
    for (const path of ['/', '/?demo=1']) {
      const response = await fetch(`${baseUrl}${path}`);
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

      const html = await response.text();
      expect(html).toContain('/styles.css');
      expect(html).toContain('/app.js');
    }
  });

  it('serves GET /styles.css with text/css content type', async () => {
    const response = await fetch(`${baseUrl}/styles.css`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/css');
    const css = await response.text();
    expect(css.trim().length).toBeGreaterThan(0);
  });

  it('serves GET /app.js without innerHTML and referencing /api/simulate', async () => {
    const response = await fetch(`${baseUrl}/app.js`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/javascript');
    const js = await response.text();
    expect(js.trim().length).toBeGreaterThan(0);
    expect(js).not.toContain('innerHTML');
    expect(js).toContain('/api/simulate');
  });
});
