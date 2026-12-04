export type NodeEnv = 'development' | 'production' | 'test';

export interface RuntimeConfig {
  readonly nodeEnv: NodeEnv;
  readonly port: number;
  readonly host: string;
}

const VALID_NODE_ENVS: ReadonlySet<string> = new Set<NodeEnv>([
  'development',
  'production',
  'test',
]);

function parseNodeEnv(raw: string | undefined): NodeEnv {
  const value = raw === undefined ? 'development' : raw;
  if (!VALID_NODE_ENVS.has(value)) {
    throw new Error(
      `Invalid NODE_ENV "${value}". Expected one of: development, production, test.`
    );
  }
  return value as NodeEnv;
}

function parsePort(raw: string | undefined): number {
  const value = raw === undefined ? '3000' : raw;
  if (!/^\d+$/.test(value)) {
    throw new Error(
      `Invalid PORT "${value}". Expected an integer between 1 and 65535.`
    );
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(
      `Invalid PORT "${value}". Port must be between 1 and 65535.`
    );
  }
  return port;
}

function parseHost(raw: string | undefined): string {
  const value = raw === undefined ? '0.0.0.0' : raw;
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new Error('Invalid HOST. Host must be a non-empty string.');
  }
  return trimmed;
}

export function loadRuntimeConfig(
  env: Record<string, string | undefined> = process.env
): RuntimeConfig {
  return {
    nodeEnv: parseNodeEnv(env['NODE_ENV']),
    port: parsePort(env['PORT']),
    host: parseHost(env['HOST']),
  };
}
