import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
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
import { renderAppJs, renderHomeHtml, renderStylesCss } from './views/home.js';

export interface AppDependencies {
  readonly seedProvider?: SeedProvider;
}

const MAX_BODY_BYTES = 65_536;
const CONTENT_SECURITY_POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

function applySecurityHeaders(res: ServerResponse): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
}

function writeTextResponse(
  res: ServerResponse,
  statusCode: number,
  contentType: string,
  body: string,
  extraHeaders?: Readonly<Record<string, string>>
): void {
  const payload = Buffer.from(body, 'utf8');
  res.writeHead(statusCode, {
    'Content-Type': contentType,
    'Content-Length': payload.byteLength,
    ...(extraHeaders ?? {}),
  });
  res.end(payload);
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
  const homeHtml = renderHomeHtml();
  const stylesCss = renderStylesCss();
  const appJs = renderAppJs();

  return createServer((req, res) => {
    applySecurityHeaders(res);

    const method = (req.method ?? 'GET').toUpperCase();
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

    if (pathname === '/') {
      if (method !== 'GET') {
        writeJsonError(res, mapErrorToHttp(methodNotAllowedError(['GET'])));
        return;
      }
      writeTextResponse(res, 200, 'text/html; charset=utf-8', homeHtml, {
        'Content-Security-Policy': CONTENT_SECURITY_POLICY,
      });
      return;
    }

    if (pathname === '/styles.css') {
      if (method !== 'GET') {
        writeJsonError(res, mapErrorToHttp(methodNotAllowedError(['GET'])));
        return;
      }
      writeTextResponse(res, 200, 'text/css; charset=utf-8', stylesCss);
      return;
    }

    if (pathname === '/app.js') {
      if (method !== 'GET') {
        writeJsonError(res, mapErrorToHttp(methodNotAllowedError(['GET'])));
        return;
      }
      writeTextResponse(res, 200, 'application/javascript; charset=utf-8', appJs);
      return;
    }

    writeJsonError(res, mapErrorToHttp(notFoundError(pathname)));
  });
}
