import pino, { type Logger, type DestinationStream } from 'pino';

export type { Logger };
const SECRET_KEY = /key|secret|token|signature|password/i;
const secrets = new Set<string>();

/** Register secret values so they are scrubbed even when they appear inside strings. */
export function registerSecrets(values: Iterable<string>): void {
  for (const v of values) if (v && v.length >= 8) secrets.add(v);
}

function scrubString(s: string): string {
  let out = s;
  for (const v of secrets) if (out.includes(v)) out = out.split(v).join('[REDACTED]');
  return out;
}

/** Deep copy with any field whose name matches /key|secret|token/i redacted, and known secret values scrubbed. */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[DEPTH]';
  if (typeof value === 'string') return scrubString(value);
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (value instanceof Error) return { name: value.name, message: scrubString(value.message), stack: value.stack && scrubString(value.stack) };
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SECRET_KEY.test(k) && v !== undefined && v !== null ? '[REDACTED]' : redact(v, depth + 1);
    }
    return out;
  }
  return value;
}

export function createLogger(opts: { level?: string; name?: string } = {}, dest?: DestinationStream): Logger {
  return pino(
    {
      level: opts.level ?? 'info',
      name: opts.name ?? 'alpha',
      base: undefined,
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: { log: (obj) => redact(obj) as Record<string, unknown> },
      hooks: {
        logMethod(args, method) {
          // scrub the message string too: log.info({..}, 'msg with secret')
          // an Error as the first argument becomes { err } plus its scrubbed message, so pino cannot copy it raw
          const first = args[0] as unknown;
          const norm = first instanceof Error ? [{ err: first }, first.message, ...args.slice(1)] : args;
          const scrubbed = norm.map((a) => (typeof a === 'string' ? scrubString(a) : a)) as typeof args;
          method.apply(this, scrubbed);
        },
      },
    },
    dest,
  );
}
