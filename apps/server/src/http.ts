import { createHash, timingSafeEqual } from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { AppError, isTf, lastClosedBarClose, TF_MS, toCanonical, type Candle, type Clock, type InstrumentId, type Logger, type Tf } from '@alpha/core';
import type { MarketRepo, RiskConfig, TradingRepo } from '@alpha/db';
import { validateRiskConfig } from '@alpha/risk';
import { canonicalJson, overlay, refMap, render, renderBrief, snapshot, type SnapshotSources, type View } from '@alpha/snapshot';
import type { Ticket, TicketPrice } from '@alpha/plan';
import { IMAGE_MIMES, MAX_IMAGE_BYTES, sniffImage, type ImageMime } from '@alpha/llm';
import type { SseHub } from './sse.ts';
import type { TestnetRunner } from './testnet-runs.ts';

export interface FeedHealth { venue: string; connected: boolean; lastEventAgeMs: number | null; stale: string[] }

export interface ServerDeps {
  mode: 'paper' | 'live';
  adminToken: string;
  clock: Clock;
  log: Logger;
  market: MarketRepo;
  trading: TradingRepo;
  snapshotSources: SnapshotSources;
  hub: SseHub;
  feeds(): FeedHealth[];
  analysisHealthy(): boolean;
  openTrades?(): number;
  /** job rows to show; default every row in the trading DB */
  jobs?(): Array<{ job: string; lastOkAt: number | null; lastError: string | null; lastErrorAt?: number | null }>;
  /** the edge ledger (WP-18): family versions with their latest stats, and owner status changes */
  ledger?: {
    families(): unknown[];
    setStatus(version: string, to: string, reason: string): void;
  };
  /**
   * Fill the stored closed bars of one instrument and timeframe up to the last closed bar, from the venue, before the
   * live chart reads them. Absent in tests without a venue.
   */
  fillCandles?(instrument: InstrumentId, tf: Tf): Promise<void>;
  /** The bar forming now, from the venue, for the live chart. Absent in tests without a venue. */
  formingCandle?(instrument: InstrumentId, tf: Tf): Promise<Candle | null>;
  /** The web chart is showing this instrument: stream its price for a while, even off the watch list. */
  viewing?(instrument: InstrumentId): void;
  /**
   * The chat copilot (WP-25): runs one turn and calls `send` for each event (a tool call, a drafted card, the answer).
   * Absent when the server has no LLM wiring.
   */
  chat?: {
    turn(req: { conversationId: string; symbol: string | null; text: string }, send: (event: string, data: unknown) => void): Promise<void>;
    history(conversationId: string): Array<{ role: 'user' | 'assistant'; content: string; ts: number }>;
  };
  /**
   * Chart vision (WP-36): the owner uploads a chart image of an instrument; the model reads its prices and code checks
   * each against the snapshot's levels. Absent when the server has no LLM wiring.
   */
  vision?: {
    read(instrument: InstrumentId, image: { mime: ImageMime; data: Uint8Array }): Promise<unknown>;
  };
  /** /panic (WP-31): HALTED, then every trade closed at market; absent when the server has no desk */
  panic?(actor: string): Promise<{ state: string; flat: boolean; openTrades: number; ms: number; error?: string }>;
  /** recorded Binance testnet runs (WP-32): the owner starts one from the desk; absent when not wired */
  testnet?: TestnetRunner;
  /**
   * The trade ticket (manual paper trades from the web desk): signals to start from, a live preview with the risk
   * engine's size, Place (= the owner's Approve), open trades and Close. Absent when the server has no desk.
   */
  desk?: {
    summary(): unknown;
    signals(instrument: InstrumentId): unknown[];
    suggest(signalId: string): unknown;
    preview(t: Ticket): unknown;
    place(t: Ticket, seenEntry?: string): Promise<{ ok: boolean; message: string }>;
    /** refresh the book sample of an instrument outside the watch list before a preview or a place (radar coins) */
    freshen?(instrument: InstrumentId): Promise<void>;
    close(tradeId: string): Promise<{ ok: boolean; message: string }>;
  };
  /** the web inbox: every message the desk sends the owner (what Telegram shows), and the replies to its buttons */
  inbox?: {
    list(limit: number, before?: number): unknown[];
    image(id: number): Uint8Array | undefined;
    press(id: number, data: string): Promise<{ ok: boolean; html: string }>;
  };
  /** the attention radar (docs/plans/attention-radar.md): the list at the last 1h close and one coin's facts */
  radar?: {
    list(): unknown;
    coin(instrument: InstrumentId): unknown;
  };
  /** the chat commands (/status, /pnl, /pos …) run from the web as the owner */
  commands?: { list(): Array<{ name: string; description: string }>; run(text: string): Promise<{ html: string } | null> };
  /** closed trades with their journal fields and the /pnl summary; null days = all time */
  journal?(days: number | null): unknown;
  /** built web app (apps/web/dist); served without auth, the API behind it needs the token */
  webDist?: string;
}

const MAX_CANDLES = 1_500;
/** how long the live chart waits for missing bars from the venue before it gets what is stored */
const CANDLE_FILL_WAIT_MS = 8_000;
/**
 * `/api/snapshot` reads at the close of the latest closed bar of this timeframe (the finest the desk analyses; every
 * longer bar closes on one of its closes), so it shows what a scan at that close sees (open item 8).
 */
const SNAPSHOT_BAR_TF = '15m' as const;

class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

const digest = (s: string): Buffer => createHash('sha256').update(s).digest();

/** Bearer ADMIN_TOKEN on every /api and /stream request; compared in constant time. */
function auth(token: string) {
  const want = digest(token);
  return (req: Request, _res: Response, next: NextFunction) => {
    const h = req.get('authorization') ?? '';
    const got = h.startsWith('Bearer ') ? h.slice(7) : '';
    if (!got || !timingSafeEqual(digest(got), want)) return next(new HttpError(401, 'UNAUTHORIZED', 'missing or invalid bearer token'));
    next();
  };
}

const instrumentParam = (req: Request): InstrumentId => {
  const id = String(req.params.instrument ?? '');
  if (!/^[^:\s]+:[^:\s]+$/.test(id)) throw new HttpError(400, 'BAD_INSTRUMENT', 'instrument must look like venue:SYMBOL');
  return id as InstrumentId;
};

const intQuery = (v: unknown, name: string): number | undefined => {
  if (v === undefined || v === '') return undefined;
  const x = Number(v);
  if (!Number.isSafeInteger(x) || x < 0) throw new HttpError(400, 'BAD_QUERY', `${name} must be epoch ms`);
  return x;
};

const PRICE = /^\d{1,12}(\.\d{1,12})?$/;
const LEVEL_ID = /^L[0-9a-f]{10}$/;
function ticketPrice(v: unknown, what: string): TicketPrice {
  const o = (v ?? {}) as { price?: unknown; levelId?: unknown };
  if (typeof o.levelId === 'string' && LEVEL_ID.test(o.levelId)) return { levelId: o.levelId };
  if (typeof o.price === 'string' && PRICE.test(o.price)) return { price: o.price };
  throw new HttpError(400, 'BAD_BODY', `${what} must be { price: "123.45" } or { levelId: "L…" }`);
}

const RADAR_ORIGIN = /^radar:(att_[0-9a-f]{12}|[^:\s]+:[^:\s]+)$/;

const TICKET_SETUPS: readonly string[] = ['event', 'breakout', 'pullback', 'reversal'];
/** the ticket body: { instrument, side, stop, targets: [1 or 2], fromSignal?, origin?, setup?, because? } */
function ticketBody(body: unknown): Ticket {
  const b = (body ?? {}) as Record<string, unknown>;
  const instrument = typeof b.instrument === 'string' && /^[^:\s]+:[^:\s]+$/.test(b.instrument) ? (b.instrument as InstrumentId) : null;
  if (!instrument) throw new HttpError(400, 'BAD_BODY', 'instrument must look like venue:SYMBOL');
  if (b.side !== 'long' && b.side !== 'short') throw new HttpError(400, 'BAD_BODY', 'side must be long or short');
  if (!Array.isArray(b.targets) || b.targets.length < 1 || b.targets.length > 2) throw new HttpError(400, 'BAD_BODY', 'targets must hold 1 or 2 prices');
  const fromSignal = typeof b.fromSignal === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(b.fromSignal) ? b.fromSignal : undefined;
  if (b.origin !== undefined && (typeof b.origin !== 'string' || !RADAR_ORIGIN.test(b.origin))) throw new HttpError(400, 'BAD_BODY', 'origin must be radar:<event id> or radar:<venue:SYMBOL>');
  const origin = b.origin as string | undefined;
  // the hypothesis: the setup picks the template the guardian checks; the words are the owner's, shown on the trade
  if (b.setup !== undefined && !TICKET_SETUPS.includes(b.setup as string)) throw new HttpError(400, 'BAD_BODY', `setup must be one of ${TICKET_SETUPS.join(', ')}`);
  if (b.because !== undefined && (typeof b.because !== 'string' || b.because.length > 300)) throw new HttpError(400, 'BAD_BODY', 'because must be text up to 300 characters');
  const setup = b.setup as Ticket['setup'];
  const because = typeof b.because === 'string' && b.because.trim() ? b.because.trim() : undefined;
  return { instrument, side: b.side, stop: ticketPrice(b.stop, 'stop'), targets: b.targets.map((t, i) => ticketPrice(t, `target ${i + 1}`)), ...(fromSignal ? { fromSignal } : {}), ...(origin ? { origin } : {}), ...(setup ? { setup } : {}), ...(because ? { because } : {}) };
}

export function createApp(d: ServerDeps): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));
  const guard = auth(d.adminToken);

  app.get('/api/health', guard, (_req, res) => {
    const feeds = d.feeds();
    const analysis = { healthy: d.analysisHealthy() };
    const tradingState = d.trading.tradingState();
    res.json({
      ok: analysis.healthy && feeds.every((f) => f.connected && f.stale.length === 0),
      mode: d.mode, tradingState, now: d.clock.now(), feeds,
      jobs: (d.jobs?.() ?? d.trading.jobs()).map(({ job, lastOkAt, lastError, lastErrorAt }) => ({ job, lastOkAt, lastError, lastErrorAt: lastErrorAt ?? null })),
      analysis,
    });
  });

  app.get('/api/universe', guard, (_req, res) => {
    res.json({ universes: d.market.universesAt(d.clock.now()) });
  });

  app.get('/api/candles/:instrument', guard, async (req, res) => {
    const id = instrumentParam(req);
    const tf = String(req.query.tf ?? '1h');
    if (!isTf(tf)) throw new HttpError(400, 'BAD_QUERY', `unknown tf ${tf}`);
    if (!d.market.instrument(id)) throw new HttpError(404, 'NOT_FOUND', `unknown instrument ${id}`);
    const from = intQuery(req.query.from, 'from');
    const toQuery = intQuery(req.query.to, 'to');
    // a read that reaches the present (no `to`, or `to` within the last bar: the web chart sends `to` = now) is the
    // live chart: bring the stored bars up to the last closed bar first. The bar loop syncs only the watch list, so a
    // coin opened from the radar or a ticket would otherwise show stale 4h bars and no 15m at all. A slow or failed
    // fetch never blocks the chart: it gets what is stored. A read of the past (`to` older than one bar) never fetches.
    const liveRead = toQuery === undefined || toQuery >= d.clock.now() - TF_MS[tf];
    if (liveRead) d.viewing?.(id);
    // ...and the bar forming now, from the venue, so the last 4h or 1d bar matches the 1h bars inside it (without it
    // the chart started that bar at the first stream price after the page opened)
    let forming: Candle | null = null;
    if (liveRead && (d.fillCandles || d.formingCandle)) {
      const warn = (what: string) => (err: unknown) => void d.log.warn({ instrument: id, tf, err: (err as Error).message }, what);
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        Promise.all([
          d.fillCandles?.(id, tf).catch(warn('chart candle fill failed')),
          d.formingCandle?.(id, tf).then((c) => { forming = c; }, warn('chart forming bar failed')),
        ]),
        new Promise((r) => { timer = setTimeout(r, CANDLE_FILL_WAIT_MS); }),
      ]);
      clearTimeout(timer);
    }
    const now = d.clock.now();
    const to = toQuery ?? now;
    const rows = from === undefined ? d.market.lastCandles(id, tf, 500, to) : d.market.candles(id, tf, from, to).slice(-MAX_CANDLES);
    const wire = (c: Candle) => ({ t: c.openTime, o: toCanonical(c.open), h: toCanonical(c.high), l: toCanonical(c.low), c: toCanonical(c.close), v: toCanonical(c.volume) });
    const f = forming as Candle | null; // set inside the race
    res.json({
      instrument: id, tf,
      candles: rows.map(wire),
      // only when it follows the stored bars: never a bar the store already holds closed
      forming: f && f.openTime > (rows.at(-1)?.openTime ?? -Infinity) ? wire(f) : null,
    });
  });

  app.get('/api/snapshot/:instrument', guard, (req, res) => {
    const id = instrumentParam(req);
    const view = String(req.query.view ?? 'plan') as View;
    if (!['plan', 'triage', 'brief'].includes(view)) throw new HttpError(400, 'BAD_QUERY', 'view must be plan, triage or brief');
    const at = String(req.query.at ?? 'close');
    if (at !== 'close' && at !== 'now') throw new HttpError(400, 'BAD_QUERY', 'at must be close or now');
    if (!d.market.instrument(id)) throw new HttpError(404, 'NOT_FOUND', `unknown instrument ${id}`);
    d.viewing?.(id);
    // at=close (default): t = the latest closed bar's close and asOf = now, so rows ingested after the close (the bar
    // itself, its frame) are seen, as a scan at that close sees them; the reference price is that bar's close, not the
    // live mark. at=now: t = now with the live mark, the view a guardian check or the chat reads.
    const now = d.clock.now();
    const { pxRef: _liveMark, ...atClose } = d.snapshotSources;
    const t = at === 'now' ? now : lastClosedBarClose(SNAPSHOT_BAR_TF, now);
    const s = at === 'now' ? snapshot(d.snapshotSources, id, t) : snapshot(atClose, id, t, now);
    const r = view === 'brief' ? renderBrief({ t, risk: s.risk, openTrades: d.openTrades?.() ?? 0, snapshots: [s] }) : render(s, view);
    // the chart draws exactly what the view prints (the plan view's for brief, which prints no levels)
    const o = overlay(s, view === 'triage' ? 'triage' : 'plan');
    res.json({
      snapshot: JSON.parse(canonicalJson(s)), rendered: r.text, hash: r.hash, renderVersion: r.renderVersion,
      overlay: JSON.parse(canonicalJson({ levels: o.levels, events: o.events, candles: o.candles })),
      refs: Object.fromEntries([...refMap(s)].sort(([a], [b]) => a.localeCompare(b))),
    });
  });

  app.get('/api/ledger/families', guard, (_req, res) => {
    if (!d.ledger) throw new HttpError(404, 'NOT_FOUND', 'no ledger in this mode');
    res.json({ families: d.ledger.families() });
  });

  app.post('/api/ledger/families/:id/status', guard, (req, res) => {
    if (!d.ledger) throw new HttpError(404, 'NOT_FOUND', 'no ledger in this mode');
    const body = (req.body ?? {}) as { to?: unknown; reason?: unknown };
    if (typeof body.to !== 'string' || typeof body.reason !== 'string' || !body.reason.trim()) throw new HttpError(400, 'BAD_BODY', 'body must be { to, reason }');
    try {
      d.ledger.setStatus(String(req.params.id), body.to, body.reason.trim());
    } catch (err) {
      // a refused move (gate not passed, a move the lifecycle does not allow, an unknown version) is the caller's problem
      const code = (err as { code?: unknown }).code;
      if (err instanceof Error && (typeof code === 'string' || /unknown family version/.test(err.message))) {
        throw new HttpError(409, typeof code === 'string' ? code : 'UNKNOWN_FAMILY', err instanceof AppError ? err.message.replace(`${code}: `, '') : err.message);
      }
      throw err;
    }
    res.json({ ok: true });
  });

  // risk config (owner): the version in force, and a new version from a partial change. The whole merged config is
  // validated (hard caps included) before it is stored; every version is audited with the owner's reason
  app.get('/api/risk/config', guard, (_req, res) => {
    const { version, config } = d.trading.riskConfig();
    res.json({ version, config, meta: d.trading.riskConfigMeta() ?? null });
  });

  app.post('/api/risk/config', guard, (req, res) => {
    const body = (req.body ?? {}) as { change?: unknown; reason?: unknown };
    const change = body.change;
    if (!change || typeof change !== 'object' || Array.isArray(change) || !Object.keys(change).length || typeof body.reason !== 'string' || !body.reason.trim()) {
      throw new HttpError(400, 'BAD_BODY', 'body must be { change: { field: value, ... }, reason }');
    }
    let next: RiskConfig;
    try {
      next = validateRiskConfig({ ...d.trading.riskConfig().config, ...change });
    } catch (err) {
      throw new HttpError(400, 'BAD_CONFIG', (err as Error).message);
    }
    const version = d.trading.putRiskConfig(next, 'owner', d.clock.now(), { reason: body.reason.trim(), change });
    d.log.info({ version, change, reason: body.reason.trim() }, 'risk config: new version');
    res.json({ ok: true, version, config: next });
  });

  // panic (WP-31): same as the owner's /panic; 200 when flat, 500 when a trade is still open
  app.post('/api/panic', guard, async (_req, res) => {
    if (!d.panic) throw new HttpError(404, 'NOT_FOUND', 'no desk in this server');
    const r = await d.panic('owner:api');
    res.status(r.flat ? 200 : 500).json(r);
  });

  // testnet runs (WP-32): GitHub-hosted runners get HTTP 451 from Binance, so the owner runs the suite from here
  app.get('/api/testnet', guard, (_req, res) => {
    if (!d.testnet) throw new HttpError(404, 'NOT_FOUND', 'testnet runs are not wired in this server');
    res.json(d.testnet.status());
  });
  app.post('/api/testnet/run', guard, (_req, res) => {
    if (!d.testnet) throw new HttpError(404, 'NOT_FOUND', 'testnet runs are not wired in this server');
    try {
      res.status(202).json(d.testnet.start());
    } catch (err) {
      if (err instanceof AppError && err.code === 'TESTNET_RUNNING') throw new HttpError(409, err.code, 'a testnet run is already in progress');
      throw err;
    }
  });
  app.get('/api/testnet/logs/:name', guard, (req, res) => {
    if (!d.testnet) throw new HttpError(404, 'NOT_FOUND', 'testnet runs are not wired in this server');
    const name = String(req.params.name ?? '');
    const text = d.testnet.logText(name);
    if (text === null) throw new HttpError(404, 'NOT_FOUND', 'no such log');
    res.json({ name, text });
  });

  // chart vision (WP-36): the body is the image itself (image/png, image/jpeg or image/webp, at most 4 MB)
  app.post('/api/vision/:instrument', guard, express.raw({ type: [...IMAGE_MIMES], limit: MAX_IMAGE_BYTES }), async (req, res) => {
    if (!d.vision) throw new HttpError(404, 'NOT_FOUND', 'chart vision is not wired in this server');
    const id = instrumentParam(req);
    if (!d.market.instrument(id)) throw new HttpError(404, 'NOT_FOUND', `unknown instrument ${id}`);
    const data = Buffer.isBuffer(req.body) ? new Uint8Array(req.body) : new Uint8Array();
    const mime = sniffImage(data);
    if (!mime) throw new HttpError(400, 'BAD_IMAGE', 'send a PNG, JPEG or WebP image as the body');
    res.json(await d.vision.read(id, { mime, data }));
  });

  // chat (WP-25): POST a question, the answer streams back as server-sent events on the same response
  const CONV = /^[A-Za-z0-9_-]{1,64}$/;
  app.post('/api/chat', guard, async (req, res) => {
    if (!d.chat) throw new HttpError(404, 'NOT_FOUND', 'chat is not wired in this server');
    const body = (req.body ?? {}) as { conversationId?: unknown; symbol?: unknown; text?: unknown };
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text || text.length > 2000) throw new HttpError(400, 'BAD_BODY', 'text must be 1 to 2000 characters');
    const conversationId = typeof body.conversationId === 'string' && CONV.test(body.conversationId) ? body.conversationId : `c${d.clock.now().toString(36)}`;
    const symbol = typeof body.symbol === 'string' && /^[A-Za-z0-9:_-]{2,40}$/.test(body.symbol) ? body.symbol : null;
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    const send = (event: string, data: unknown) => { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
    send('start', { conversationId });
    try {
      await d.chat.turn({ conversationId, symbol, text }, send);
    } catch (err) {
      d.log.warn({ err: (err as Error).message }, 'chat turn failed');
      send('error', { message: 'the chat turn failed' });
    }
    send('done', {});
    res.end();
  });
  app.get('/api/chat/:conversationId', guard, (req, res) => {
    if (!d.chat) throw new HttpError(404, 'NOT_FOUND', 'chat is not wired in this server');
    const id = String(req.params.conversationId ?? '');
    if (!CONV.test(id)) throw new HttpError(400, 'BAD_CONVERSATION', 'bad conversation id');
    res.json({ conversationId: id, messages: d.chat.history(id) });
  });

  // the trade ticket: manual paper trades from the web desk
  const desk = () => {
    if (!d.desk) throw new HttpError(404, 'NOT_FOUND', 'no desk in this server');
    return d.desk;
  };
  app.get('/api/desk', guard, (_req, res) => { res.json(desk().summary()); });
  // the attention radar: trading data only; it suggests a trade only through a paper or promoted family
  const radar = () => {
    if (!d.radar) throw new HttpError(404, 'NOT_FOUND', 'no radar in this server');
    return d.radar;
  };
  app.get('/api/radar', guard, (_req, res) => { res.json(radar().list()); });
  app.get('/api/radar/:instrument', guard, (req, res) => { res.json(radar().coin(instrumentParam(req))); });
  app.get('/api/signals/:instrument', guard, (req, res) => { res.json({ signals: desk().signals(instrumentParam(req)) }); });
  app.get('/api/ticket/suggest/:signalId', guard, (req, res) => {
    const id = String(req.params.signalId ?? '');
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new HttpError(400, 'BAD_SIGNAL', 'bad signal id');
    res.json(desk().suggest(id));
  });
  app.post('/api/ticket/preview', guard, async (req, res) => {
    const t = ticketBody(req.body);
    await desk().freshen?.(t.instrument);
    res.json(desk().preview(t));
  });
  app.post('/api/ticket', guard, async (req, res) => {
    const seen = (req.body as { seenEntry?: unknown } | undefined)?.seenEntry;
    if (seen !== undefined && (typeof seen !== 'string' || !PRICE.test(seen))) throw new HttpError(400, 'BAD_BODY', 'seenEntry must be a price string');
    const t = ticketBody(req.body);
    await desk().freshen?.(t.instrument);
    const r = await desk().place(t, seen as string | undefined);
    res.status(r.ok ? 200 : 409).json(r);
  });
  app.post('/api/trades/:id/close', guard, async (req, res) => {
    const id = String(req.params.id ?? '');
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new HttpError(400, 'BAD_TRADE', 'bad trade id');
    const r = await desk().close(id);
    res.status(r.ok ? 200 : 409).json(r);
  });

  // the web inbox and commands: what Telegram shows and does, from the web desk
  const inbox = () => {
    if (!d.inbox) throw new HttpError(404, 'NOT_FOUND', 'no inbox in this server');
    return d.inbox;
  };
  const idParam = (req: Request): number => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, 'BAD_ID', 'bad message id');
    return id;
  };
  app.get('/api/inbox', guard, (req, res) => {
    const limit = Math.min(200, Math.max(1, intQuery(req.query.limit, 'limit') ?? 50));
    const before = intQuery(req.query.before, 'before');
    res.json({ messages: inbox().list(limit, before) });
  });
  app.get('/api/inbox/:id/image', guard, (req, res) => {
    const img = inbox().image(idParam(req));
    const mime = img ? sniffImage(img) : null;
    if (!img || !mime) throw new HttpError(404, 'NOT_FOUND', 'no image');
    res.set('Cache-Control', 'private, max-age=86400').type(mime).send(Buffer.from(img));
  });
  app.post('/api/inbox/:id/press', guard, async (req, res) => {
    const data = (req.body as { data?: unknown } | undefined)?.data;
    if (typeof data !== 'string' || data.length < 1 || data.length > 64) throw new HttpError(400, 'BAD_BODY', 'data must be the button data');
    const r = await inbox().press(idParam(req), data);
    res.status(r.ok ? 200 : 409).json(r);
  });
  app.get('/api/commands', guard, (_req, res) => {
    if (!d.commands) throw new HttpError(404, 'NOT_FOUND', 'no commands in this server');
    res.json({ commands: d.commands.list() });
  });
  app.post('/api/command', guard, async (req, res) => {
    if (!d.commands) throw new HttpError(404, 'NOT_FOUND', 'no commands in this server');
    const text = (req.body as { text?: unknown } | undefined)?.text;
    if (typeof text !== 'string' || !text.trim() || text.length > 500) throw new HttpError(400, 'BAD_BODY', 'text must be a command such as /pnl 30d');
    const r = await d.commands.run(text);
    res.json({ html: r?.html ?? null });
  });
  app.get('/api/journal', guard, (req, res) => {
    if (!d.journal) throw new HttpError(404, 'NOT_FOUND', 'no journal in this server');
    const q = String(req.query.days ?? '7');
    const days = q === 'all' ? null : Number(q);
    if (days !== null && (!Number.isSafeInteger(days) || days < 1 || days > 3650)) throw new HttpError(400, 'BAD_QUERY', 'days must be 1-3650 or all');
    res.json(d.journal(days));
  });

  app.get('/stream', guard, (_req, res) => d.hub.attach(res));

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'NOT_FOUND', 'no such endpoint')));

  if (d.webDist) {
    // hashed assets are immutable; index.html must never be cached or a rebuild does not reach the browser
    const noCache = (res: Response) => res.set('Cache-Control', 'no-cache');
    app.use(express.static(d.webDist, {
      index: 'index.html', maxAge: '1h',
      setHeaders: (res, path) => { if (path.endsWith('index.html')) noCache(res); },
    }));
    app.get(/^\/(?!api\/|stream|assets\/).*/, (_req, res) => { noCache(res); res.sendFile('index.html', { root: d.webDist }); });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return res.status(err.status).json({ code: err.code, message: err.message });
    if ((err as { status?: number }).status === 413) return res.status(413).json({ code: 'TOO_LARGE', message: 'the body is too large' });
    d.log.error({ err }, 'http handler failed');
    res.status(500).json({ code: 'INTERNAL', message: 'internal error' });
  });
  return app;
}
