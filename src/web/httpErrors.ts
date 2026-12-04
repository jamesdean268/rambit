import type { ServerResponse } from 'node:http';
import { ApplicationValidationError } from '../application/index.js';
import { DomainValidationError, SimulationBudgetError } from '../domain/index.js';

export interface HttpErrorDescriptor {
  readonly statusCode: number;
  readonly code: string;
  readonly message: string;
  readonly details?: readonly unknown[];
  readonly headers?: Readonly<Record<string, string>>;
}

export class HttpError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: readonly unknown[];
  public readonly headers?: Readonly<Record<string, string>>;

  public constructor(descriptor: HttpErrorDescriptor) {
    super(descriptor.message);
    this.name = 'HttpError';
    this.statusCode = descriptor.statusCode;
    this.code = descriptor.code;
    if (descriptor.details !== undefined) {
      this.details = descriptor.details;
    }
    if (descriptor.headers !== undefined) {
      this.headers = descriptor.headers;
    }
  }
}

export function payloadTooLargeError(maxBytes: number): HttpError {
  return new HttpError({
    statusCode: 413,
    code: 'PAYLOAD_TOO_LARGE',
    message: `Request body exceeds maximum allowed size of ${String(maxBytes)} bytes.`,
    headers: { Connection: 'close' },
  });
}

export function unsupportedMediaTypeError(): HttpError {
  return new HttpError({
    statusCode: 415,
    code: 'UNSUPPORTED_MEDIA_TYPE',
    message: 'Content-Type header must be application/json.',
  });
}

export function invalidJsonError(): HttpError {
  return new HttpError({
    statusCode: 400,
    code: 'INVALID_JSON',
    message: 'Request body contains malformed JSON.',
  });
}

export function methodNotAllowedError(allowedMethods: readonly string[]): HttpError {
  const allowValue = allowedMethods.join(', ');
  return new HttpError({
    statusCode: 405,
    code: 'METHOD_NOT_ALLOWED',
    message: `HTTP method not allowed. Allowed: ${allowValue}.`,
    headers: { Allow: allowValue },
  });
}

export function notFoundError(pathname: string): HttpError {
  return new HttpError({
    statusCode: 404,
    code: 'NOT_FOUND',
    message: `Resource not found for path "${pathname}".`,
  });
}

export function mapErrorToHttp(err: unknown): HttpErrorDescriptor {
  if (err instanceof HttpError) {
    return {
      statusCode: err.statusCode,
      code: err.code,
      message: err.message,
      ...(err.details !== undefined ? { details: err.details } : {}),
      ...(err.headers !== undefined ? { headers: err.headers } : {}),
    };
  }

  if (err instanceof ApplicationValidationError) {
    return {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: err.message,
      details: err.details,
    };
  }

  if (err instanceof DomainValidationError) {
    return {
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: err.message,
    };
  }

  if (err instanceof SimulationBudgetError) {
    return {
      statusCode: 422,
      code: 'SIMULATION_BUDGET_EXCEEDED',
      message: err.message,
    };
  }

  return {
    statusCode: 500,
    code: 'INTERNAL_SERVER_ERROR',
    message: 'An unexpected internal server error occurred.',
  };
}

export function writeJsonError(
  res: ServerResponse,
  descriptor: HttpErrorDescriptor
): void {
  const envelope = {
    error: {
      code: descriptor.code,
      message: descriptor.message,
      ...(descriptor.details !== undefined ? { details: descriptor.details } : {}),
    },
  };
  const payload = JSON.stringify(envelope);
  const headers: Record<string, string | number> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload, 'utf8'),
    ...(descriptor.headers ?? {}),
  };
  res.writeHead(descriptor.statusCode, headers);
  res.end(payload);
}
