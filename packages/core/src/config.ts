import { z } from 'zod';
import { ConfigError } from './errors.ts';

const csv = (def = '') =>
  z
    .string()
    .default(def)
    .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean));
const bool = z
  .enum(['true', 'false', '1', '0'])
  .default('true')
  .transform((s) => s === 'true' || s === '1');

/**
 * Env-built config (design: Configuration, secrets and security). Tunable trading
 * limits live in risk_config, not here. Adapter-specific keys are required only when
 * that adapter is selected, so each adapter reads its own key variable.
 */
export const ConfigSchema = z
  .object({
    MODE: z.enum(['paper', 'live']).default('paper'),
    LIVE_CONFIRM: z.string().optional(),
    DATA_DIR: z.string().default('./data'),
    BINANCE_TESTNET: bool,
    BINANCE_TRADE_KEY: z.string().optional(),
    BINANCE_TRADE_SECRET: z.string().optional(),
    BINANCE_READ_KEY: z.string().optional(),
    BINANCE_READ_SECRET: z.string().optional(),
    // Hyperliquid (R5). Orders go to testnet unless HYPERLIQUID_TESTNET=false; market data is always mainnet.
    HYPERLIQUID_TESTNET: bool,
    // the account (master or sub-account) address: every query and position read uses it
    HYPERLIQUID_ACCOUNT_ADDRESS: z.preprocess((v) => (v === '' ? undefined : v), z.string().regex(/^0x[0-9a-fA-F]{40}$/, 'must be a 0x address').optional()),
    // the private key of an agent (API) wallet the account approved: it signs orders and cannot withdraw.
    // Never the account's own key (startup refuses it, WP-46).
    HYPERLIQUID_AGENT_KEY: z.preprocess((v) => (v === '' ? undefined : v), z.string().regex(/^0x[0-9a-fA-F]{64}$/, 'must be a 0x-prefixed 32-byte hex key').optional()),
    VENUES: csv('binance-usdm,binance-spot'),
    EXECUTION_VENUES: csv('binance-usdm'),
    // Alpha watch (WP-35, F11): token-list poll every minute, alerts on new listings, graduations to spot or perp and
    // removals. Alerts only: no execution venue may be an Alpha market.
    ALPHA_WATCH: bool,
    // Attention radar (docs/plans/attention-radar.md): the small-cap band of USDT-M perps, its hourly bars, OI,
    // funding and depth, the worker's attention features and events. It never trades; default on.
    RADAR: bool,
    // AR-5 collectors (attention radar §7). Live-only data nothing archives, so they record from when the server runs:
    // the USDT-M all-market liquidation stream, summed per instrument per 5 minutes (the radar's Flush label reads it);
    LIQUIDATIONS: bool,
    // and an Alpha token list snapshot every N minutes (0 = off), taken from the Alpha watch's own poll (needs ALPHA_WATCH).
    ALPHA_SNAPSHOT_MIN: z.coerce.number().int().min(0).max(1440).default(15),
    // Announcements witness (S5): the venue's public listing and delisting notices, read-only and keyless, polled every
    // N minutes (at least 2). Delisting notices block entries (EVENT_DELIST_NOTICE); listings date new markets early.
    ANNOUNCEMENTS: bool,
    ANNOUNCEMENTS_POLL_MIN: z.coerce.number().int().min(2).max(1440).default(5),
    ANALYSIS_VERSION: z.string().regex(/^analysis@\d+\.\d+\.\d+$/).default('analysis@1.0.0'),
    ANALYSIS_WORKER_CMD: z.string().default('uv run --frozen --project apps/analysis-worker worker'),
    LLM_MODEL_MAP: z.string().default('config/llm.models.json'),
    GEMINI_API_KEY: z.string().optional(),
    // 'api-key' (GEMINI_API_KEY, the Gemini Developer API) or 'vertex' (Vertex AI with a service-account key file;
    // the project id is read from that file). Neither set: the LLM layer is off and every feature uses its template.
    GEMINI_BACKEND: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['api-key', 'vertex']).optional()),
    GEMINI_VERTEX_KEY_FILE: z.string().optional(),
    GEMINI_VERTEX_LOCATION: z.string().default('global'),
    // OpenAI-compatible provider profiles (WP-41): Fireworks, Z.ai, DeepSeek, Qwen. Each names its own key variable;
    // a profile whose key is unset is off.
    OPENAI_COMPAT_PROVIDERS: z.string().default('config/llm.providers.json'),
    // per-call timeout; the fallback model gets the same again
    LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
    // ContextSource adapters to load, by name (WP-39). Only public, keyless sources by default.
    CONTEXT_SOURCES: csv('fear-greed,onchain'),
    // card charts for Telegram: 'canvas' draws them in-process (no network); 'none' (or empty) sends cards as text
    CHART_RENDERER: z.preprocess((v) => (v === '' ? 'none' : v), z.enum(['canvas', 'none']).default('canvas')),
    NOTIFIERS: csv('telegram'),
    TELEGRAM_BOT_TOKEN: z.string().optional(),
    // an empty value (as in .env.example) means unset, not 0
    OWNER_TELEGRAM_USER_ID: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.number().int().positive().optional()),
    TELEGRAM_ALLOWED_CHAT_IDS: csv().transform((ids) => ids.map(Number)),
    ADMIN_TOKEN: z.string().min(32, 'ADMIN_TOKEN must be at least 32 characters'),
    HTTP_BIND: z
      .string()
      .default('127.0.0.1:8790')
      .refine((s) => /^(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(s), 'HTTP_BIND must be a loopback address'),
    TZ_DISPLAY: z.string().default('Asia/Ho_Chi_Minh'),
    LLM_GLOBAL_DAILY_CAP_USD: z.coerce.number().positive().default(2),
    LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
    // Backups (design: Observability and operations): VACUUM INTO snapshots of the trading DB every hour (kept: the
    // newest BACKUP_HOURLY_KEEP plus the first of each of BACKUP_DAILY_KEEP days) and of market.db once a day (the
    // newest BACKUP_MARKET_KEEP; 0 = none). Each snapshot passes a read-only integrity check before it counts.
    BACKUP: bool,
    // empty = DATA_DIR/backups
    BACKUP_DIR: z.string().default(''),
    BACKUP_HOURLY_KEEP: z.coerce.number().int().min(1).default(48),
    BACKUP_DAILY_KEEP: z.coerce.number().int().min(0).default(30),
    BACKUP_MARKET_KEEP: z.coerce.number().int().min(0).default(1),
    // Off-machine copy, off unless both commands are set: argv templates run without a shell. The encrypt command
    // reads its key or recipients from a file ({in} snapshot, {out} encrypted file); the upload command copies {in}
    // (named {name}) away. Never put a key or password in these values.
    BACKUP_OFFSITE_ENCRYPT_CMD: z.string().default(''),
    BACKUP_OFFSITE_UPLOAD_CMD: z.string().default(''),
    // the UTC hour after which the day's off-machine copy runs
    BACKUP_OFFSITE_HOUR_UTC: z.coerce.number().int().min(0).max(23).default(1),
    // also ship the newest market.db snapshot, on Sundays (UTC); it can be rebuilt from the venues, so off by default
    BACKUP_OFFSITE_MARKET: z.enum(['true', 'false', '1', '0']).default('false').transform((s) => s === 'true' || s === '1'),
  })
  .superRefine((c, ctx) => {
    const need = (key: keyof typeof c, why: string) => {
      if (c[key] === undefined || c[key] === '') ctx.addIssue({ code: 'custom', path: [key], message: `required ${why}` });
    };
    if (c.MODE === 'live') {
      if (c.LIVE_CONFIRM !== 'I_UNDERSTAND') ctx.addIssue({ code: 'custom', path: ['LIVE_CONFIRM'], message: 'MODE=live requires LIVE_CONFIRM=I_UNDERSTAND' });
      // the Binance keys only when a Binance market executes: a Hyperliquid-only live desk needs none (open item 30)
      if (c.EXECUTION_VENUES.some(isBinanceVenue)) {
        const why = 'when MODE=live with a Binance execution venue';
        need('BINANCE_TRADE_KEY', why);
        need('BINANCE_TRADE_SECRET', why);
        need('BINANCE_READ_KEY', why);
        need('BINANCE_READ_SECRET', why);
      }
    }
    if (c.NOTIFIERS.includes('telegram')) {
      need('TELEGRAM_BOT_TOKEN', 'when NOTIFIERS includes telegram');
      need('OWNER_TELEGRAM_USER_ID', 'when NOTIFIERS includes telegram');
    }
    if (!c.BACKUP_OFFSITE_ENCRYPT_CMD.trim() !== !c.BACKUP_OFFSITE_UPLOAD_CMD.trim()) {
      ctx.addIssue({ code: 'custom', path: ['BACKUP_OFFSITE_ENCRYPT_CMD'], message: 'set both BACKUP_OFFSITE_ENCRYPT_CMD and BACKUP_OFFSITE_UPLOAD_CMD, or neither' });
    }
    if (c.GEMINI_BACKEND === 'api-key') need('GEMINI_API_KEY', 'when GEMINI_BACKEND=api-key');
    if (c.GEMINI_BACKEND === 'vertex') need('GEMINI_VERTEX_KEY_FILE', 'when GEMINI_BACKEND=vertex');
    if (c.MODE === 'live' && c.EXECUTION_VENUES.includes('hyperliquid')) {
      need('HYPERLIQUID_ACCOUNT_ADDRESS', 'when EXECUTION_VENUES includes hyperliquid');
      need('HYPERLIQUID_AGENT_KEY', 'when EXECUTION_VENUES includes hyperliquid');
    }
    for (const v of c.EXECUTION_VENUES) {
      if (!c.VENUES.includes(v)) ctx.addIssue({ code: 'custom', path: ['EXECUTION_VENUES'], message: `${v} is not in VENUES` });
      if (/alpha/i.test(v)) ctx.addIssue({ code: 'custom', path: ['EXECUTION_VENUES'], message: `${v}: Alpha is alerts only (F11), never an execution venue` });
    }
  });

export type Config = z.infer<typeof ConfigSchema>;

/** A venue id of a Binance market (USDT-M, spot): the Binance keys and the Binance live guard apply to it. */
export function isBinanceVenue(venue: string): boolean {
  return venue.startsWith('binance-');
}

/** Build the config from env. Any invalid or missing required value stops startup. */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const r = ConfigSchema.safeParse(env);
  if (!r.success) {
    throw new ConfigError(r.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`));
  }
  return r.data;
}

/** The secret values in a config, for the logger's string scrubber. */
export function secretValues(c: Config): string[] {
  return Object.entries(c)
    .filter(([k, v]) => /key|secret|token/i.test(k) && typeof v === 'string' && v.length >= 8)
    .map(([, v]) => v as string);
}
