import fs from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import path from 'node:path';
import { simulateAvailability, type SeedProvider } from '../application/index.js';
import { CryptoSeedProvider } from '../infrastructure/cryptoSeedProvider.js';
import {
  invalidJsonError,
  mapErrorToHttp,
  methodNotAllowedError,
  notFoundError,
  payloadTooLargeError,
  unsupportedMediaTypeError,
  writeJsonError,
} from './httpErrors.js';

export interface AppDependencies {
  readonly seedProvider?: SeedProvider;
}

interface StaticRouteSpec {
  readonly relPath: string;
  readonly contentType: string;
  readonly includeCsp?: boolean;
}

interface LoadedStaticAsset {
  readonly body: Buffer;
  readonly contentType: string;
  readonly includeCsp: boolean;
}

const MAX_BODY_BYTES = 65_536;
const CONTENT_SECURITY_POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

const STATIC_ROUTES: Readonly<Record<string, StaticRouteSpec>> = {
  '/': { relPath: 'index.html', contentType: 'text/html; charset=utf-8', includeCsp: true },
  '/styles.css': { relPath: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/app.js': { relPath: 'app.js', contentType: 'application/javascript; charset=utf-8' },
  '/js/icons.js': { relPath: 'js/icons.js', contentType: 'application/javascript; charset=utf-8' },
  '/js/math.js': { relPath: 'js/math.js', contentType: 'application/javascript; charset=utf-8' },
  '/js/presets.js': { relPath: 'js/presets.js', contentType: 'application/javascript; charset=utf-8' },
  '/js/storage.js': { relPath: 'js/storage.js', contentType: 'application/javascript; charset=utf-8' },
  '/js/builder.js': { relPath: 'js/builder.js', contentType: 'application/javascript; charset=utf-8' },
  '/js/inspector.js': {
    relPath: 'js/inspector.js',
    contentType: 'application/javascript; charset=utf-8',
  },
  '/js/results.js': { relPath: 'js/results.js', contentType: 'application/javascript; charset=utf-8' },
};

function loadStaticAssets(): ReadonlyMap<string, LoadedStaticAsset> {
  const publicRoot = path.resolve(import.meta.dirname, 'public');
  const loaded = new Map<string, LoadedStaticAsset>();

  for (const [route, spec] of Object.entries(STATIC_ROUTES)) {
    const resolvedPath = path.resolve(publicRoot, spec.relPath);
    if (!resolvedPath.startsWith(`${publicRoot}${path.sep}`)) {
      throw new Error(`Resolved asset path escaped public root: ${resolvedPath}`);
    }
    const body = fs.readFileSync(resolvedPath);
    loaded.set(route, {
      body,
      contentType: spec.contentType,
      includeCsp: spec.includeCsp === true,
    });
  }

  return loaded;
}

function applySecurityHeaders(res: ServerResponse): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
}

function writeStaticResponse(res: ServerResponse, asset: LoadedStaticAsset): void {
  const headers: Record<string, string | number> = {
    'Content-Type': asset.contentType,
    'Content-Length': asset.body.byteLength,
  };
  if (asset.includeCsp) {
    headers['Content-Security-Policy'] = CONTENT_SECURITY_POLICY;
  }
  res.writeHead(200, headers);
  res.end(asset.body);
}

function writeJsonResponse(res: ServerResponse, statusCode: number, data: unknown): void {
  const payload = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload, 'utf8'),
  });
  res.end(payload);
}

function isJsonContentType(headerValue: string | undefined): boolean {
  if (headerValue === undefined) {
    return false;
  }
  return /^application\/json(?:\s*;|$)/i.test(headerValue.trim());
}

function hasTraversalAttempt(rawUrl: string | undefined): boolean {
  if (rawUrl === undefined) {
    return false;
  }
  const rawPath = rawUrl.split('?')[0] ?? '';
  return rawPath.includes('..') || rawPath.includes('\\') || /%2e/i.test(rawPath);
}

function parsePathname(rawUrl: string | undefined): string {
  try {
    return new URL(rawUrl ?? '/', 'http://localhost').pathname;
  } catch {
    return '/';
  }
}

function handleSimulatePost(
  req: IncomingMessage,
  res: ServerResponse,
  seedProvider: SeedProvider
): void {
  if (!isJsonContentType(req.headers['content-type'])) {
    writeJsonError(res, mapErrorToHttp(unsupportedMediaTypeError()));
    return;
  }

  let totalBytes = 0;
  const chunks: Buffer[] = [];
  let aborted = false;
  let completed = false;

  req.on('data', (chunk: Buffer | string) => {
    if (aborted || completed) {
      return;
    }

    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
    totalBytes += buf.length;

    if (totalBytes > MAX_BODY_BYTES) {
      aborted = true;
      chunks.length = 0;
      const descriptor = mapErrorToHttp(payloadTooLargeError(MAX_BODY_BYTES));
      res.once('finish', () => {
        req.destroy();
      });
      writeJsonError(res, descriptor);
      return;
    }

    chunks.push(buf);
  });

  req.on('end', () => {
    if (aborted || completed) {
      return;
    }
    completed = true;

    let parsed: unknown;
    try {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      parsed = JSON.parse(rawBody) as unknown;
    } catch {
      writeJsonError(res, mapErrorToHttp(invalidJsonError()));
      return;
    }

    try {
      const result = simulateAvailability(parsed, seedProvider);
      writeJsonResponse(res, 200, result);
    } catch (err: unknown) {
      writeJsonError(res, mapErrorToHttp(err));
    }
  });

  req.on('error', () => {
    if (!aborted && !completed && !res.writableEnded) {
      aborted = true;
      writeJsonError(res, mapErrorToHttp(invalidJsonError()));
    }
  });
}

export function createApp(deps?: AppDependencies): Server {
  const seedProvider = deps?.seedProvider ?? new CryptoSeedProvider();
  const staticAssets = loadStaticAssets();

  return createServer((req, res) => {
    applySecurityHeaders(res);

    const method = (req.method ?? 'GET').toUpperCase();
    if (hasTraversalAttempt(req.url)) {
      writeJsonError(res, mapErrorToHttp(notFoundError(req.url ?? '/')));
      return;
    }

    const pathname = parsePathname(req.url);

    if (pathname === '/health') {
      if (method !== 'GET') {
        writeJsonError(res, mapErrorToHttp(methodNotAllowedError(['GET'])));
        return;
      }
      const uptimeSeconds = Math.round(process.uptime() * 1000) / 1000;
      writeJsonResponse(res, 200, {
        status: 'ok',
        service: 'rambit',
        uptimeSeconds,
      });
      return;
    }

    if (pathname === '/api/simulate') {
      if (method !== 'POST') {
        writeJsonError(res, mapErrorToHttp(methodNotAllowedError(['POST'])));
        return;
      }
      handleSimulatePost(req, res, seedProvider);
      return;
    }

    const asset = staticAssets.get(pathname);
    if (asset !== undefined) {
      if (method !== 'GET') {
        writeJsonError(res, mapErrorToHttp(methodNotAllowedError(['GET'])));
        return;
      }
      writeStaticResponse(res, asset);
      return;
    }

    writeJsonError(res, mapErrorToHttp(notFoundError(pathname)));
  });
}
