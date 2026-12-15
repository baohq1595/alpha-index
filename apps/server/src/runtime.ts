import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Server } from 'node:http';
import {
  DAY_MS, lastClosedBarClose, newId, NewsBlockSchema, ZERO, splitInstrumentId, type ChartRenderer, type Clock, type Config, type ContextSource, type Decimal, type InstrumentId, type Level, type Logger,
  type Candle, type CommandReply, type InboundCommand, type MarketEvent, type Notifier, type MarketTopic, type Tf, type Unsubscribe, type VenueData, type VenueExecution,
  type AnalysisEngine, type Instrument, barOpen, TF_MS,
} from '@alpha/core';
import { AnnouncementRepo, AttentionRepo, AuditRepo, CollectorRepo, BriefRepo, CardRepo, ChatRepo, InboxRepo, NewsRepo, GuardianRepo, LedgerRepo, MarketRepo, openDb, SignalRepo, TradingRepo, type AttentionEventRow, type FamilyStatus } from '@alpha/db';
import { dailyTrend, LABEL_NAMES, offHigh24hPct, oiStopScale, POTENTIAL_VERSION, RADAR_CONFIG, RadarJob, RadarView, smallCapUniverse, type AttentionLabel } from '@alpha/radar';
import type { AttentionRisk } from '@alpha/risk';
import { Guardian, GuardianAnnotator } from '@alpha/guardian';
import { alphaAlert, CandleSync, FreshnessTracker, perpCoreUniverse, recordListingEvents, runAlphaWatch, type FeedKind } from '@alpha/marketdata';
import { eventFacts, overlay, render, renderBrief, snapshot, snapshotHash, type LevelInput, type Rendered, type Snapshot, type SnapshotSources } from '@alpha/snapshot';
import { ALL_FAMILIES, registerFamilies, SignalScanner, type SignalFamily } from '@alpha/signals';
import { AlertQueue, CommandRouter, escapeHtml, statusCommand, type StatusSnapshot } from '@alpha/notify';
import { BrokerStore, ClockSkewGuard, PaperExecution, Reconciler, restorePaper, TradeBroker } from '@alpha/broker';
import { accountNumbers, journalView, openTradesView, deskCommands, parseCardButton, panic, journalClosedTrades, riskStateTick, stateCommands, type ContextSources, ledgerFamilies, pnlHtml, pnlSummary, pnlWindow, manageExits, ownerStatusChange, PlanDesk, runLedgerJob, scorecardHtml, tradeInstrument, tradeViews, type BacktestReference, type DeskChart } from '@alpha/plan';
import { BinanceAlphaData, BinanceVenueData, type BinanceKind } from '@alpha/adapter-venue-binance';
import { AddressBudgetWatch, HL_RECONCILE_MS, HyperliquidVenueData } from '@alpha/adapter-venue-hyperliquid';
import { createTelegramNotifier } from '@alpha/adapter-notify-telegram';
import { CanvasChartRenderer } from '@alpha/adapter-chart-canvas';
import { ContextSync } from '@alpha/context';
import { contextSources, tokenResolver } from './context.ts';
import { createOnchainSource } from '@alpha/adapter-ctx-onchain';
import { buildLlm } from './llm.ts';
import { chatTools } from './chat.ts';
import { dueSlot, newsInputs, produceBrief, readChart, readNews, runAudit, runChatTurn, TOOL_CALLS_ROW, type AuditIn, type ImageMime, type Llm, type NewsIn } from '@alpha/llm';
import { createApp, type FeedHealth } from './http.ts';
import { testnetRunner } from './testnet-runs.ts';
import { hyperliquidLive, liveExecution, runHyperliquidGuard, runLiveGuard, spotLiveExecution } from './live-desk.ts';
import { deskVenues, isPerpKind, paperCapabilities, syncDeskInstruments, tradable, VENUE_KINDS, type VenueKind } from './desks.ts';
import { RiskStateStore } from '@alpha/risk';
import { SseHub } from './sse.ts';
import { parseCommandText, webCommand, WebInbox } from './inbox.ts';
import { storeDepthSample } from './depth.ts';
import { alphaSnapshots, liquidations } from './collectors.ts';
import { announcementSource, announcementWatcher } from './announcements.ts';
import { BackupJob, type BackupTarget } from './backup.ts';
import { pausedHtml, SuspendWatch } from './suspend-watch.ts';
import { ownerBrief, type BriefMarket, type BriefRadarRow } from './owner-brief.ts';
import { CommandOffsite } from '@alpha/adapter-backup-command';

export const MTF: Tf[] = ['15m', '1h', '4h', '1d'];
const CHART_FILL_RETRY_MS = 30_000;
/** A charted coin off the watch list keeps getting stream prices this long after the web last read it. */
const CHART_VIEW_MS = 3 * 60_000;
/** watched until the first backfill has built perp_core, per venue kind */
const FALLBACK_WATCH: Record<VenueKind, string[]> = { usdm: ['BTCUSDT', 'ETHUSDT'], spot: ['BTCUSDT', 'ETHUSDT'], hyperliquid: ['BTC', 'ETH'] };
/** what the server streams and analyses on a venue; the web picker lists it */
export const watchUniverse = (venue: string): string => `watch@${venue}`;
const DEPTH_SAMPLE_MS = 60_000;
/**
 * Levels in a depth sample's REST book. 1,000 (weight 20 on USDT-M, 50 on spot; 500 levels reached only about 0.1%
 * from mid on BTC, open item 13): about 600 weight a minute for 30 perp_core symbols of the 2,400 budget. A band the
 * book still does not reach is stored as capped.
 */
const DEPTH_SAMPLE_LEVELS = 1000;
/** the radar samples small caps across its whole band: 500 levels reach their bands; a miss is stored as capped */
const RADAR_DEPTH_LEVELS = 500;
const LOOP_MS = 5_000;
const GUARDIAN_MS = 5 * 60_000;
const LEDGER_AT_MS = 10 * 60_000; // design: ledger stats at 00:10 UTC // design: guardian tick every 5 minutes (and after each bar's exits)
const NOTIFIER_RETRY_MS = 30_000;
const NOTIFIER_RETRY_MAX_MS = 15 * 60_000;
/** how often the context sync looks for sources whose own interval has passed */
const CONTEXT_TICK_MS = 60_000;
/** the Alpha token list is CDN-cached for 60 s (S4): polling faster gains nothing */
const ALPHA_WATCH_MS = 60_000;
/** the radar checks for a new 1h / 1d close every minute; the first check waits for mark prices (the band needs them) */
const RADAR_TICK_MS = 60_000;
/** a depth sample older than this does not feed the radar's depth cap */
const RADAR_DEPTH_MAX_AGE_MS = 10 * 60_000;
const RECONCILE_MS = 30_000; // design: reconciliation every 30 s (live)
const TIME_SYNC_MS = 10 * 60_000; // S9
/** the backup job looks for a database whose slot passed without a snapshot every minute */
const BACKUP_TICK_MS = 60_000;
/** while new entries are refused for clock skew, the offset is measured again this often (so the refusal clears soon) */
const SKEW_RECHECK_MS = 60_000;
const HL_BUDGET_POLL_MS = 5 * 60_000; // WP-44/46: the Hyperliquid address budget, read every 5 minutes

/** The analysis side as the runtime sees it; the TA worker wiring implements it. */
export interface AnalysisHook {
  healthy(): boolean;
  onBarClose(instrument: InstrumentId, tf: Tf, t: number): Promise<void>;
  levels(input: LevelInput): Level[];
  close(): Promise<void>;
  /** the engine itself, for the attention radar's features (absent: no radar) */
  engine?: AnalysisEngine;
}
export const noAnalysis: AnalysisHook = { healthy: () => false, onBarClose: async () => {}, levels: () => [], close: async () => {} };

/** CHART_RENDERER picks the adapter that draws card charts; 'none' sends cards as text. */
export function chartRenderer(name: Config['CHART_RENDERER']): ChartRenderer | undefined {
  return name === 'canvas' ? new CanvasChartRenderer() : undefined;
}

/** A live execution venue as the desk sees it (Binance USDT-M, Binance spot or Hyperliquid). */
interface LiveVenue {
  /** perps report their account mode (the risk check's ACCOUNT_MODE); spot has none */
  execution: VenueExecution & { accountMode?(): { margin: 'isolated' | 'cross'; positionMode: 'one_way' | 'hedge'; multiAssets: boolean } | null };
  testnet: boolean;
  reconcileMs: number;
  /** periodic venue upkeep */
  upkeep: { name: string; everyMs: number; run(): Promise<void> };
  /** venues with a server clock (Binance): measure the offset again; throws while the skew still refuses entries */
  skewRecheck?: () => Promise<void>;
  /** set by the desk: a user-stream reconnect runs a reconciliation */
  onReconnect?: () => void;
  /** the protective-price reference when the market-data marks are another network's (Hyperliquid testnet) */
  referencePrice?(i: InstrumentId): Promise<Decimal>;
}

interface Desk {
  venue: string; kind: VenueKind; plan: PlanDesk; broker: TradeBroker; store: BrokerStore; guardian: Guardian; annotator: GuardianAnnotator; sources: ContextSources;
  /** paper only: the simulated venue the mark price and funding feed */
  paper?: PaperExecution;
  /** live only (R3): the reconciliation pass (startup, every 30 s, after a user-stream reconnect) */
  reconcile?: () => Promise<{ mismatches: unknown[] }>;
}

interface VenueRt {
  data: VenueData & { close(): void };
  /** venues that publish no listing time (Hyperliquid): the listing date from the venue's own first candle */
  listedAt?: (i: InstrumentId) => Promise<number | null>;
  sync: CandleSync;
  scanner: SignalScanner;
  watch: InstrumentId[];
  lastEventAt: number | null;
  connected: boolean;
  unsub?: Unsubscribe;
}

export interface Runtime {
  start(): Promise<void>;
  stop(): Promise<void>;
  readonly market: MarketRepo;
  readonly trading: TradingRepo;
  /** the LLM layer (WP-21); features call llm.run from WP-24 on */
  readonly llm: Llm;
}

export function createRuntime(cfg: Config, deps: {
  clock: Clock; log: Logger; analysis?: (market: MarketRepo) => AnalysisHook; webDist?: string; repoRoot?: string; families?: readonly SignalFamily<unknown>[];
  /** overrides the sources built from CONTEXT_SOURCES (tests) */
  context?: ContextSource[];
}): Runtime {
  const { clock, log } = deps;
  mkdirSync(cfg.DATA_DIR, { recursive: true });
  const market = new MarketRepo(openDb(join(cfg.DATA_DIR, 'market.db'), 'market'));
  const trading = new TradingRepo(openDb(join(cfg.DATA_DIR, `${cfg.MODE}.db`), 'trading'));
  trading.seedDefaults(clock.now());
  const signals = new SignalRepo(trading.db);
  const ledger = new LedgerRepo(trading.db);
  const cardRepo = new CardRepo(trading.db);
  const families = deps.families ?? ALL_FAMILIES;
  registerFamilies(signals, families, clock.now());
  const analysis = deps.analysis?.(market) ?? noAnalysis;
  // the attention radar (docs/plans/attention-radar.md): its own band, bars and job over market.db; it never trades
  const attentionRepo = new AttentionRepo(market.db);
  const radarView = new RadarView(attentionRepo);
  const radarEngine = analysis.engine?.attention ? analysis.engine : undefined;
  // AR-5 live-only collectors (liquidations, Alpha snapshots): collectors.ts (job is defined below, called only later)
  const collectorRepo = new CollectorRepo(market.db);
  const liq = cfg.LIQUIDATIONS ? liquidations({ venues: cfg.VENUES, repo: collectorRepo, clock, log, job: (n, f) => job(n, f) }) : undefined;
  const alphaSnapshot = alphaSnapshots({ repo: collectorRepo, clock, minutes: cfg.ALPHA_SNAPSHOT_MIN, job: (n, f) => job(n, f) });
  const radarJob = cfg.RADAR && radarEngine ? new RadarJob({
    market, repo: attentionRepo, engine: radarEngine, clock, logger: log,
    priceOf: (i) => marks.get(i)?.price.toNumber() ?? null,
    listing: (inst, t) => {
      const e = eventFacts(market, inst, t);
      return { listingAgeDays: e.listingAgeDays, delistNotice: e.delistNotice };
    },
    sampleDepth: async (v, i) => {
      storeDepthSample(market, i, await v.book(i, RADAR_DEPTH_LEVELS));
    },
    feeRate: (venue, t) => trading.feeRate(venue, 'taker', t)?.rate.toNumber() ?? 0.0005,
    ...(liq ? { liquidations: liq.window } : {}),
  }) : undefined;
  // context sources from CONTEXT_SOURCES (WP-39): the sync job stores their blocks, every snapshot reads them
  // WP-37: on-chain sources find a coin's contract through the Alpha token list the Alpha watch keeps
  const context = deps.context ?? contextSources(cfg, { clock, log, tokenOf: tokenResolver(() => market.alphaTokens()) });
  // the LLM layer (WP-21): a cap block tells the owner once a UTC day per budget
  const llm = buildLlm(cfg, {
    trading, clock, log,
    onCap: (n) => void alerts?.push({ html: `<b>LLM cap reached</b>: ${n.budget} (${n.reason.replace('_', ' ')}). ${n.feature} uses its template until 00:00 UTC.`, severity: 'info', key: `llmcap:${n.budget}:${n.day}`, audience: 'owner' }),
  });
  const contextSync = new ContextSync({
    sources: context, repo: market, clock, log,
    canonicals: () => [...new Set([...venues.values()].flatMap((v) => v.watch.map((i) => market.instrument(i)?.canonical ?? '')).filter(Boolean))],
  });
  let contextBusy = false;
  const freshness = new FreshnessTracker({ logger: log });
  const hub = new SseHub(clock);
  const marks = new Map<InstrumentId, { price: Decimal; ts: number }>();
  const timers: NodeJS.Timeout[] = [];
  const venues = new Map<string, VenueRt>();
  // every message to the owner goes to the web inbox; Telegram joins the queue once it connects (startNotifier)
  const inboxRepo = new InboxRepo(trading.db);
  const notifiers: Notifier[] = [new WebInbox(inboxRepo, clock, (row) => hub.emit('inbox', row))];
  const alerts: AlertQueue | undefined = new AlertQueue({ notifiers, clock, log });
  // a sleeping computer pauses the whole process; briefs and stale-data alerts wait until it has run a while, and a
  // night of dark wakes ends in one note (suspend-watch.ts)
  const suspend = new SuspendWatch({
    now: () => clock.now(),
    onResumed: (p) => void alerts.push({ html: pausedHtml(p, { tz: cfg.TZ_DISPLAY, mode: cfg.MODE }), severity: 'high', key: `paused:${p.from}`, audience: 'owner' }),
  });
  let notifierStop: (() => Promise<void>) | undefined;
  let notifierRetry: NodeJS.Timeout | undefined;
  let server: Server | undefined;
  let busy = false;
  /**
   * One desk per perp venue (R5): its own broker, plan desk and guardian over one trading DB, so heat, loss limits and
   * equity count every venue. Paper: every perp venue in VENUES; live: the execution venues. Created at start.
   */
  const desks = new Map<string, Desk>();
  /** the first desk: account-wide reads (equity, heat, open trades) go through it; its store holds every venue */
  const primary = (): Desk | undefined => desks.values().next().value;
  /** jobs this process runs: health shows only these, not rows left by an earlier run with another config */
  const activeJobs = new Set<string>();
  const currentJobs = () => trading.jobs().filter((j) => activeJobs.has(j.job));
  /**
   * Live only: the design's clock-skew rule. A venue with a server clock is gated from startLive on: no new entries
   * until its offset is measured under 500 ms, and none while it is over. Exits, stops and /panic are never gated.
   */
  const skew = new ClockSkewGuard({
    clock,
    onChange: (c) => {
      if (c.blocked) {
        log.error({ venue: c.venue, offsetMs: c.offsetMs, rttMs: c.rttMs, limitMs: c.limitMs }, 'clock skew: new entries refused');
        void alerts?.push({
          html: `<b>Clock skew</b> on ${escapeHtml(c.venue)}: ${escapeHtml(c.reason ?? '')}. New entries are refused (CLOCK_SKEW); exits, stops and /panic still work. Check the time sync (chronyc tracking).`,
          severity: 'high', key: `clock-skew:${c.venue}`, audience: 'owner',
        });
      } else {
        log.info({ venue: c.venue, offsetMs: c.offsetMs, rttMs: c.rttMs }, 'clock skew cleared: new entries allowed');
        void alerts?.push({ html: `<b>Clock skew cleared</b> on ${escapeHtml(c.venue)}: offset ${c.offsetMs} ms. New entries are allowed again.`, severity: 'info', key: `clock-skew-ok:${c.venue}`, audience: 'owner' });
      }
    },
  });

  for (const id of cfg.VENUES) {
    const kind = VENUE_KINDS[id];
    if (!kind) throw new Error(`no adapter for venue ${id}`);
    // Market data always comes from the live public endpoints: testnet prices are not real. BINANCE_TESTNET and
    // HYPERLIQUID_TESTNET apply to execution.
    const data = kind === 'hyperliquid'
      ? new HyperliquidVenueData({ clock, logger: log })
      : new BinanceVenueData({
        kind, testnet: false, clock, logger: log,
        onBanned: (e) => void alerts?.push({ html: `<b>Rate-limit ban</b> on ${id} until ${new Date(e.until).toISOString()}`, severity: 'high', key: `ban:${id}`, audience: 'owner' }),
      });
    // Scan snapshots take no live mark price: a signal's snapshot is rebuilt identically in replays and backtests.
    const scanner = new SignalScanner({ sources: { market, levels: (i) => analysis.levels(i), risk: () => riskView(), context }, signals, families, venues: [id], clock, logger: log });
    // venues without listing times (Hyperliquid, Binance spot): the first daily candle stands for the listing
    const listedAt = data instanceof HyperliquidVenueData || kind === 'spot' ? (i: InstrumentId) => data.listedAt(i) : undefined;
    venues.set(id, { data, sync: new CandleSync({ venue: data, repo: market, clock, freshness, logger: log }), scanner, watch: [], lastEventAt: null, connected: false, ...(listedAt ? { listedAt } : {}) });
  }

  /**
   * Chart fill: bring one instrument's stored bars up to the last closed bar on demand (GET /api/candles). The bar
   * loop syncs only the watch list, so a radar or ticket coin had stale 4h bars and no 15m bars. A separate
   * CandleSync without the freshness tracker, so a charted coin never becomes a tracked (and later stale) feed.
   * One fetch at a time per instrument and timeframe; a fetch that failed or wrote nothing waits 30 s.
   */
  const chartViews = new Map<string, number>(); // instrument -> last chart or snapshot read (the web polls every 60 s)
  const viewing = (instrument: InstrumentId): void => void chartViews.set(instrument, clock.now());
  const formingCandle = async (instrument: InstrumentId, tf: Tf): Promise<Candle | null> =>
    (await venues.get(splitInstrumentId(instrument).venue)?.data.formingCandle?.(instrument, tf)) ?? null;
  const chartSyncs = new Map<string, CandleSync>();
  const chartFills = new Map<string, Promise<void>>();
  const chartTried = new Map<string, number>();
  function fillCandles(instrument: InstrumentId, tf: Tf): Promise<void> {
    const venueId = splitInstrumentId(instrument).venue;
    const v = venues.get(venueId);
    if (!v) return Promise.resolve();
    const key = `${instrument}|${tf}`;
    const running = chartFills.get(key);
    if (running) return running;
    const range = market.candleRange(instrument, tf);
    if (range && range.last >= barOpen(tf, clock.now()) - TF_MS[tf]) return Promise.resolve(); // up to date: no call
    // a fetch that failed or brought nothing (a halted or delisted coin) is not repeated for 30 s
    if (clock.now() - (chartTried.get(key) ?? -Infinity) < CHART_FILL_RETRY_MS) return Promise.resolve();
    let sync = chartSyncs.get(venueId);
    if (!sync) chartSyncs.set(venueId, (sync = new CandleSync({ venue: v.data, repo: market, clock, logger: log })));
    const p = sync.syncOne(instrument, tf)
      .then((r) => {
        if (r.written) log.info({ instrument, tf, fetched: r.fetched, written: r.written }, 'chart candle fill');
        else chartTried.set(key, clock.now());
      }, (err: unknown) => { chartTried.set(key, clock.now()); throw err; })
      .finally(() => chartFills.delete(key));
    chartFills.set(key, p);
    return p;
  }

  const job = async (name: string, fn: () => Promise<void>) => {
    activeJobs.add(name);
    try {
      await fn();
      trading.jobOk(name, clock.now());
    } catch (err) {
      trading.jobError(name, (err as Error).message, clock.now());
      log.warn({ job: name, err: (err as Error).message }, 'job failed');
    }
  };

  // S5 announcements witness (announcements.ts): delisting and listing notices into `listings`, read-only
  const announcements = cfg.ANNOUNCEMENTS ? announcementWatcher({
    source: announcementSource(clock, log), repo: new AnnouncementRepo(market.db), market, clock, log, pollMs: cfg.ANNOUNCEMENTS_POLL_MIN * 60_000, job,
    alert: (m) => void alerts?.push(m),
    interest: (i) => ({
      watched: [...venues.values()].some((v) => v.watch.includes(i)),
      held: desks.size > 0 && [...desks.values()].some((d) => d.store.activeTrades().some((t) => tradeInstrument(t) === i)),
    }),
  }) : undefined;

  /**
   * Backups (design: hourly VACUUM INTO, 48 hourly and 30 daily kept, a nightly encrypted copy off the machine): the
   * trading DB this process writes every hour, market.db once a day (it is rebuilt from the venues if lost, and is
   * gigabytes). The off-machine step runs only when both of its commands are configured.
   */
  const backupDir = cfg.BACKUP_DIR || join(cfg.DATA_DIR, 'backups');
  const backupTargets: BackupTarget[] = [
    { name: cfg.MODE, path: join(cfg.DATA_DIR, `${cfg.MODE}.db`), every: 'hour', policy: { hourly: cfg.BACKUP_HOURLY_KEEP, daily: cfg.BACKUP_DAILY_KEEP }, check: 'full', offsite: 'nightly' },
    ...(cfg.BACKUP_MARKET_KEEP > 0 ? [{ name: 'market', path: join(cfg.DATA_DIR, 'market.db'), every: 'day' as const, policy: { hourly: 0, daily: cfg.BACKUP_MARKET_KEEP }, check: 'quick' as const, offsite: cfg.BACKUP_OFFSITE_MARKET ? 'weekly' as const : false as const }] : []),
  ];
  const offsiteOn = !!(cfg.BACKUP_OFFSITE_ENCRYPT_CMD.trim() && cfg.BACKUP_OFFSITE_UPLOAD_CMD.trim());
  const backups = cfg.BACKUP ? new BackupJob({
    dir: backupDir, targets: backupTargets, clock, log, job,
    lastOk: (name) => trading.jobs().find((j) => j.job === name)?.lastOkAt ?? null,
    alert: (html, key) => void alerts?.push({ html, severity: 'high', key, audience: 'owner' }),
    ...(offsiteOn ? {
      offsite: {
        step: new CommandOffsite({ encryptCmd: cfg.BACKUP_OFFSITE_ENCRYPT_CMD, uploadCmd: cfg.BACKUP_OFFSITE_UPLOAD_CMD, workDir: join(backupDir, 'offsite-tmp') }),
        hourUtc: cfg.BACKUP_OFFSITE_HOUR_UTC,
      },
    } : {}),
  }) : undefined;

  async function loadInstruments(id: string, v: VenueRt): Promise<void> {
    const items = await v.data.instruments();
    market.upsertVenue(id, VENUE_KINDS[id] === 'hyperliquid' ? 'hyperliquid' : 'binance', {}, clock.now());
    const { added, statusChanged } = market.upsertInstruments(items, clock.now());
    if (added.length || statusChanged.length) log.info({ venue: id, added: added.length, statusChanged: statusChanged.length }, 'instruments updated');
    // a running desk gets coins listed since startup (and status changes) without a restart (open item 12)
    const desk = desks.get(id);
    if (desk && (added.length || statusChanged.length)) {
      const n = syncDeskInstruments(desk, items);
      if (n) log.info({ venue: id, added: n }, 'desk instruments added');
    }
    // the listing calendar the event-risk checks read (WP-15): listing dates and delisting notices
    const listings = recordListingEvents(market, { instruments: items, changed: statusChanged, now: clock.now(), source: `${id}.exchangeInfo` });
    if (listings.added) log.info({ venue: id, added: listings.added, delistNotices: listings.newDelistNotices.length }, 'listing events');
    const held = new Set(primary()?.store.activeTrades().map((t) => tradeInstrument(t)) ?? []);
    const bySym = new Map(items.map((i) => [i.id, i.venueSymbol]));
    for (const n of listings.newDelistNotices) {
      if (!v.watch.includes(n.id) && !held.has(n.id)) continue;
      void alerts?.push({
        html: `<b>Delisting notice</b> ${bySym.get(n.id) ?? n.id}: delists ${new Date(n.delistAt).toISOString().slice(0, 16)}Z${held.has(n.id) ? ' · <b>an open trade is on it</b>' : ''}. New entries are blocked.`,
        severity: 'high', key: `delist:${n.id}`, audience: 'owner',
      });
    }
  }

  /**
   * R5: a venue without listing times gets one for each watched instrument that has none yet (its first daily candle
   * on the venue), so the listing-age check can pass; until then the check refuses longs (listing date unknown).
   */
  async function listingDates(id: string, v: VenueRt): Promise<void> {
    let added = 0;
    for (const i of v.watch) if (await listingDate(id, v, i)) added++;
    if (added) log.info({ venue: id, added }, 'listing dates from first candles');
  }

  /** One instrument's listing date from its first daily candle, when the venue has no listing time and none is stored. */
  async function listingDate(id: string, v: VenueRt, i: InstrumentId): Promise<boolean> {
    if (!v.listedAt || market.listingEvents(i, Number.MAX_SAFE_INTEGER).some((e) => e.event === 'listed')) return false;
    const at = await v.listedAt(i);
    if (at === null) return false;
    market.addListing(i, 'listed', at, `${id}.firstCandle`);
    return true;
  }

  /**
   * Alpha watch (WP-35, F11): the token list against the stored state and the spot and perp instruments the
   * exchange-info sync keeps. Alerts only. A list that looks broken changes nothing and fails the job (one alert).
   */
  async function alphaTick(alpha: BinanceAlphaData): Promise<void> {
    const tokens = await alpha.tokens();
    const ofKind = (k: BinanceKind) => cfg.VENUES.filter((v) => VENUE_KINDS[v] === k).flatMap((v) => market.instruments(v));
    const d = runAlphaWatch(market, { tokens, spot: ofKind('spot'), perp: ofKind('usdm'), now: clock.now(), source: `${alpha.venue}.tokenList` });
    if (!d.healthy) {
      void alerts?.push({ html: `<b>Alpha watch</b>: the token list looks broken (${tokens.length} rows); last state kept`, severity: 'high', key: 'alpha:health', audience: 'owner' });
      throw new Error(`alpha token list looks broken: ${tokens.length} rows`);
    }
    if (d.baseline) log.info({ tokens: d.rows.length }, 'alpha watch: baseline recorded');
    void alphaSnapshot?.(tokens);
    // WP-37: a holder and liquidity check for a new or graduated token, when the onchain source is configured
    const holderCheck = cfg.CONTEXT_SOURCES.includes('onchain');
    for (const e of d.events) {
      let onchain: Parameters<typeof alphaAlert>[1];
      if (holderCheck && e.kind !== 'delisted' && e.token.contract) {
        const ref = { chain: e.token.chain, contract: e.token.contract, venueLiquidityUsd: e.token.liquidityUsd?.toFixed() ?? null, venueHolders: e.token.holders };
        try {
          onchain = (await createOnchainSource({ clock, logger: log, tokenOf: () => ref }).fetch(e.token.symbol, clock.now())) ?? undefined;
        } catch (err) {
          log.warn({ alphaId: e.token.alphaId, err: (err as Error).message }, 'alpha holder check failed');
          onchain = 'failed';
        }
      }
      const a = alphaAlert(e, onchain);
      log.info({ kind: e.kind, alphaId: e.token.alphaId, symbol: e.token.symbol }, 'alpha event');
      void alerts?.push({ html: a.html, severity: e.kind.startsWith('graduated') ? 'high' : 'info', key: a.key, audience: 'owner' });
    }
  }

  /**
   * perp_core from the backfill, only pairs still trading (delisted perps stay in the database for backtests but are
   * never monitored); a small fallback until the first backfill has run.
   */
  function watchList(id: string): InstrumentId[] {
    const trading = new Set(market.instruments(id).filter((i) => i.status === 'trading').map((i) => i.id));
    const core = market.universeAt(perpCoreUniverse(id), clock.now()).filter((i) => trading.has(i));
    if (core.length) return core;
    return (FALLBACK_WATCH[VENUE_KINDS[id]!] ?? []).map((s) => `${id}:${s}` as InstrumentId).filter((i) => trading.has(i));
  }

  function onMarket(id: string, v: VenueRt, e: MarketEvent): void {
    const now = clock.now();
    if (e.kind === 'status') {
      v.connected = e.connected;
      hub.emit('status', { venue: id, connected: e.connected, ts: e.ts });
    } else {
      v.lastEventAt = now;
    }
    if (e.kind !== 'markPrice' || v.watch.includes(e.instrument)) freshness.ingest(e);
    if (e.kind === 'markPrice') {
      marks.set(e.instrument, { price: e.price, ts: e.ts });
      // paper stops trigger on the mark, as the venue's MARK_PRICE working type does; spot has no mark: its stream
      // price is the last trade (miniTicker), which triggers spot's last-price stops and fills resting limits it crosses
      const d = desks.get(id);
      const paperDesk = d?.paper;
      if (paperDesk) {
        const fed = d.kind === 'spot' ? paperDesk.onTrade(e.instrument, e.price) : paperDesk.onMarkPrice(e.instrument, e.price);
        void fed.catch((err) => log.warn({ err: (err as Error).message }, 'paper: market price'));
      }
      // order-list venues (live spot): a stop-limit the price gapped through is closed at market at once (open item 27)
      d?.broker.onPrice(e.instrument, e.price);
      // the web gets prices for the watch list and for a coin its chart is showing (a radar or ticket coin)
      if (v.watch.includes(e.instrument) || now - (chartViews.get(e.instrument) ?? -Infinity) < CHART_VIEW_MS) {
        hub.price({ instrument: e.instrument, price: e.price.toFixed(), ts: e.ts });
      }
    } else if (e.kind === 'kline' && e.closed) {
      v.sync.ingest(e);
    }
  }

  function subscribe(id: string, v: VenueRt): void {
    v.unsub?.();
    const topics: MarketTopic[] = [{ kind: 'markPrice' }, ...v.watch.flatMap((instrument): MarketTopic[] => [{ kind: 'depth', instrument }])];
    for (const i of v.watch) for (const f of ['mark', 'book'] as FeedKind[]) freshness.track(i, f);
    v.unsub = v.data.subscribe(topics, (e) => onMarket(id, v, e));
  }

  /** Every LOOP_MS: sync closed bars that are due, then run analysis on them. Skips a tick while one is running. */
  async function loop(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      for (const [id, v] of venues) {
        const due = v.sync.dueTimeframes(MTF);
        if (!due.length) continue;
        await job(`candle-sync:${id}`, async () => {
          const r = await v.sync.tick(v.watch, MTF);
          if (r?.failed.length) throw new Error(`${r.failed.length} candle fetches failed`);
        });
        const t = clock.now();
        for (const i of v.watch) for (const tf of due) await analysis.onBarClose(i, tf, t).catch((err) => log.warn({ instrument: i, tf, err: (err as Error).message }, 'analysis failed'));
        if (due.some((tf) => v.scanner.active(tf).length)) {
          await job(`signal-scan:${id}`, async () => {
            for (const tf of due) {
              const r = v.scanner.scan(tf, lastClosedBarClose(tf, t));
              if (r.signals.length || Object.keys(r.skipped).length) log.info({ venue: id, tf, families: r.families.length, signals: r.signals.length, inserted: r.inserted, skipped: r.skipped }, 'signal scan');
              const sd = desks.get(id);
              if (sd) for (const sig of r.signals) await sd.plan.onSignal(sig);
            }
          });
        }
        const d = desks.get(id);
        if (d) {
          await job(`exits:${id}`, async () => { for (const tf of due) await manageExits({ market, store: d.store, broker: d.broker, families, log }, tf, lastClosedBarClose(tf, t)); });
          // the guardian looks again after exits (a bar close is when structure events and trails change)
          if (due.length) await job(`guardian:${id}`, () => guardianTick(d));
        }
      }
      freshness.check(clock.now());
      // a signal whose card was rejected for a stale feed (scanned right after a wake) trades once the feeds are fresh
      for (const d of desks.values()) await d.plan.retryStale().catch((err) => log.warn({ err: (err as Error).message }, 'plan: stale-feed retry failed'));
      for (const d of desks.values()) d.plan.expire();
    } finally {
      busy = false;
    }
  }

  async function derivSync(): Promise<void> {
    const now = clock.now();
    for (const [id, v] of venues) {
      if (!isPerpKind(VENUE_KINDS[id])) continue;
      await job(`deriv-sync:${id}`, async () => {
        for (const i of v.watch) {
          const oi = await v.data.openInterest(i);
          if (oi) market.insertOi([oi]);
          const last = market.funding(i, now - 3 * DAY_MS, now).at(-1)?.fundingTime ?? now - 31 * DAY_MS;
          const rows = await v.data.funding(i, last + 1, now);
          market.insertFunding(rows, now);
          // paper positions pay or receive each settlement they were open for (idempotent per trade and settlement time)
          const fd = desks.get(id);
          const openedAt = fd?.store.activeTrades(id).find((t) => tradeInstrument(t) === i)?.openedAt;
          if (fd?.paper && openedAt) for (const f of rows) if (f.fundingTime >= openedAt) fd.paper.applyFunding(i, f.rate, f.markPrice ?? marks.get(i)?.price ?? ZERO, f.fundingTime);
          freshness.record(i, 'oi', now);
          // retail_ls@1.0.0: the global long/short account ratio since the newest stored sample (the venue keeps 30 days)
          if (v.data.longShortRatio) {
            const from = (market.lastLongShortTs(i) ?? now - 30 * DAY_MS) + 1;
            await v.data.longShortRatio(i, from, now).then((ls) => market.insertLongShort(ls))
              .catch((err) => log.warn({ instrument: i, err: (err as Error).message }, 'deriv-sync: long/short ratio'));
          }
        }
      });
    }
  }

  /** The stream book is 20 levels (a few ticks on majors), so the 1% and 2% bands come from a deep REST book. */
  async function depthSync(): Promise<void> {
    for (const [id, v] of venues) {
      await job(`depth-sample:${id}`, async () => {
        for (const i of v.watch) {
          storeDepthSample(market, i, await v.data.book(i, DEPTH_SAMPLE_LEVELS));
        }
      });
    }
  }

  /** Each configured context source on its own interval (job `context-sync:<id>`); skips a tick while one runs. */
  async function contextTick(): Promise<void> {
    if (contextBusy) return;
    contextBusy = true;
    try {
      for (const s of contextSync.due()) await job(`context-sync:${s.id}`, async () => { await contextSync.run(s); });
      if (context.some((c) => c.block === 'news')) await job('news-reader', newsTick);
    } finally {
      contextBusy = false;
    }
  }

  // the quarantined news reader (WP-23): raw items from `news` blocks ingested in the last 6 h, published in the last
  // 24 h, not read yet, at most 20 a tick. An item the model could not classify is not retried until a restart.
  const newsRepo = new NewsRepo(trading.db);
  const newsFailed = new Set<string>();
  async function newsTick(): Promise<void> {
    const now = clock.now();
    const universe = new Set([...venues.values()].flatMap((v) => v.watch.map((i) => market.instrument(i)?.canonical ?? '')).filter(Boolean).map((c) => c.toUpperCase()));
    const seen = new Set<string>();
    const todo: NewsIn[] = [];
    for (const b of market.contextBlocksIngested('news', now - 6 * 3_600_000, now + 1)) {
      const p = NewsBlockSchema.safeParse(b.payload);
      if (!p.success) continue;
      for (const n of newsInputs(b.source, b.asOf, p.data.items.filter((i) => now - i.publishedAt <= DAY_MS), universe)) {
        if (seen.has(n.id) || newsFailed.has(n.id) || newsRepo.has(n.id)) continue;
        seen.add(n.id);
        todo.push(n);
      }
    }
    if (!todo.length) return;
    const r = await readNews({ llm, repo: newsRepo, items: todo.slice(0, 20), log });
    for (const id of r.failed) newsFailed.add(id);
  }

  function feeds(): FeedHealth[] {
    const now = clock.now();
    const stale = freshness.staleFeeds(now);
    return [...venues].map(([id, v]) => ({
      venue: id, connected: v.connected,
      lastEventAgeMs: v.lastEventAt === null ? null : now - v.lastEventAt,
      stale: stale.filter((s) => splitInstrumentId(s.instrument).venue === id).map((s) => `${splitInstrumentId(s.instrument).symbol}:${s.feed}`),
    }));
  }

  const snapshotSources: SnapshotSources = {
    market, analysisVersion: cfg.ANALYSIS_VERSION, levels: (i) => analysis.levels(i), risk: () => riskView(), context,
    pxRef: (i) => { const m = marks.get(i); return m && { price: m.price, ts: m.ts, src: `${splitInstrumentId(i).venue}.mark` }; },
  };

  const riskView = () => {
    const state = trading.tradingState();
    const d = primary();
    const heatPct = d ? accountNumbers(d.sources, clock.now()).heatPct : 0;
    return { state, heatPct, heatCapPct: trading.riskConfig().config.heatCapPct, newEntry: state === 'ACTIVE' ? ('ALLOWED' as const) : { blocked: [`state=${state}`] } };
  };

  /** One guardian pass; its annotation runs after it and is not awaited, so the next tick never waits on the LLM. */
  async function guardianTick(d: Desk): Promise<void> {
    const r = await d.guardian.tick();
    if (r.fired.length) void d.annotator.annotate(r).catch((err: unknown) => log.warn({ err: (err as Error).message }, 'guardian annotation failed'));
  }

  /** the web trade ticket over the desk (paper or live): signals, preview, place, open trades, close */
  /**
   * The web trade ticket over the desks (paper or live): a ticket goes to the desk of its instrument's venue (an
   * instrument without a desk gets the first desk's WRONG_VENUE answer); the summary is the whole account.
   */
  function ticketDesk(d: Desk) {
    const deskFor = (i: InstrumentId) => desks.get(splitInstrumentId(i).venue) ?? d;
    return {
      summary: () => {
        const n = accountNumbers(d.sources, clock.now());
        const now = clock.now();
        // each trade with its hypothesis (the guardian of its venue): working, at risk, or broken?
        const trades = openTradesView(d.sources, d.store, cardRepo).map((t) => {
          const tr = d.store.trade(t.id);
          return { ...t, thesis: tr ? (desks.get(tr.venue) ?? d).guardian.thesis(tr, now) : null };
        });
        return { venue: d.venue, venues: [...desks.keys()], mode: cfg.MODE, equity: n.equity, heatPct: n.heatPct, lossTodayR: n.lossTodayR, trades };
      },
      signals: (instrument: InstrumentId) => {
        const now = clock.now();
        return signals.signals({ from: now - 7 * 86_400_000, to: now, limit: 2000 }).filter((s) => s.instrument === instrument).slice(0, 20).map((s) => ({
          id: s.id, familyVersion: s.familyVersionId, status: signals.version(s.familyVersionId)?.status ?? null, side: s.side, tf: s.tf, barCloseTime: s.barCloseTime,
          card: cardRepo.bySignal(s.id)?.status ?? null,
        }));
      },
      suggest: (signalId: string) => {
        const sig = signals.signal(signalId);
        return (sig ? deskFor(sig.instrument as InstrumentId) : d).plan.suggestFromSignal(signalId);
      },
      preview: (t: Parameters<PlanDesk['previewTicket']>[0]) => deskFor(t.instrument as InstrumentId).plan.previewTicket(t),
      freshen: (i: InstrumentId) => freshenBook(i),
      place: (t: Parameters<PlanDesk['placeTicket']>[0], seen?: string) => deskFor(t.instrument as InstrumentId).plan.placeTicket(t, seen),
      close: async (tradeId: string) => {
        const t = d.store.activeTrades().find((x) => x.id === tradeId);
        if (!t) return { ok: false, message: `no open trade ${tradeId}` };
        const td = desks.get(t.venue);
        if (!td) return { ok: false, message: `no desk for ${t.venue} in this process` };
        await td.broker.closeTrade(tradeId, 'owner');
        await td.broker.idle();
        const after = d.store.trade(tradeId);
        return { ok: after?.state === 'closed', message: `Trade ${tradeId} is ${after?.state ?? 'unknown'}.` };
      },
    };
  }

  /** Radar protection facts for any instrument (null: not a radar coin). The depth cap reads a fresh sample only. */
  function attentionRisk(inst: Instrument, now: number): AttentionRisk | null {
    const depth = market.depthAt(inst.id, now);
    const depth2PctUsd = depth && now - depth.ts <= RADAR_DEPTH_MAX_AGE_MS ? Number(depth.depth2PctUsd) : null;
    return radarView.protection(inst.id, now, { shortable: inst.market === 'perp', depth2PctUsd });
  }

  const radarDone = new Map<string, number>();
  const radarBandDay = new Map<string, number>();
  let radarBusy = false;
  /**
   * Every minute: the daily band (first run of a UTC day), then any 1h or 1d close not processed yet. First build:
   * Binance USDT-M perps only (spot-only and Alpha rows are a follow-up). Its own busy flag: a slow radar run never
   * holds up the desk's loop (bars, signals, exits, guardian).
   */
  async function radarTick(): Promise<void> {
    if (!radarJob || radarBusy) return;
    radarBusy = true;
    try {
      for (const [id, v] of venues) {
        if (VENUE_KINDS[id] !== 'usdm') continue;
        const now = clock.now();
        const day = barOpen('1d', now);
        if ((radarBandDay.get(id) ?? -Infinity) < day) {
          await job(`radar-band:${id}`, async () => {
            const r = await radarJob.refreshBand(v.data);
            log.info({ venue: id, ...r }, 'radar band');
            if (!r.members) throw new Error(`empty band (${r.caps} caps, ${r.failed} failed)`);
          });
          radarBandDay.set(id, day);
        }
        for (const tf of ['1h', '1d'] as const) {
          const close = lastClosedBarClose(tf, clock.now() - v.data.schedule.candleSyncDelayMs);
          const key = `${id}|${tf}`;
          if ((radarDone.get(key) ?? -Infinity) >= close) continue;
          radarDone.set(key, close); // also on failure: the next try is the next close, not a retry storm
          await job(`radar:${id}:${tf}`, async () => {
            const r = await radarJob.onClose(v.data, tf, close);
            log.info({ venue: id, tf, closeTime: close, members: r.members, frames: r.frames, events: r.newEvents.length, failed: r.failed.length }, 'radar close');
            if (r.frames || r.newEvents.length) hub.emit('radar', { venue: id, tf, closeTime: close, events: r.newEvents.length });
            radarAlerts(r.newEvents);
            if (r.members && r.failed.length > r.members / 2) throw new Error(`${r.failed.length} of ${r.members} members failed (first: ${r.failed[0]!.step} ${r.failed[0]!.error})`);
          });
        }
      }
    } finally {
      radarBusy = false;
    }
  }

  /**
   * Radar alerts (plan section 3): only for a coin the owner holds that gets a Blow-off, Flush or Pump-risk label.
   * Watch rows send nothing. A new Candidate comes as the family's own card, so the radar adds no second message.
   */
  function radarAlerts(evs: AttentionEventRow[]): void {
    const held = new Set((primary()?.store.activeTrades() ?? []).map((t) => tradeInstrument(t)));
    for (const e of evs) {
      if (!held.has(e.instrument) || !['blow_off', 'flush', 'pump_risk'].includes(e.label)) continue;
      const f = e.facts;
      const x = (k: string, dp = 1) => (typeof f[k] === 'number' ? (f[k] as number).toFixed(dp) : '?');
      void alerts?.push({
        html: `<b>Radar</b>: ${LABEL_NAMES[e.label as AttentionLabel] ?? e.label} on ${escapeHtml(e.instrument)}, which you hold. Volume ${x('rvol_trigger')}× usual, trades ${x('trades_x')}×, taker buy ${x('taker_share', 2)}, coin OI ${x('oi_chg_24h_pct')}% in 24 h.`,
        severity: 'info', key: `radar:${e.id}`, audience: 'owner',
      });
    }
  }

  // the radar's tier per coin for the trade hypothesis, from the list (rebuilt at most every 5 minutes)
  let radarTiers: { at: number; map: Map<string, { tier: string; reason: string | null }> } = { at: 0, map: new Map() };
  function radarTier(i: InstrumentId): { tier: string; reason: string | null } | null {
    const now = clock.now();
    if (now - radarTiers.at > 5 * 60_000) {
      const map = new Map<string, { tier: string; reason: string | null }>();
      try {
        for (const r of radarApi().list().venues.flatMap((v) => v.rows)) map.set(r.instrument, { tier: r.potential.tier, reason: r.potential.reasons[0]?.text ?? null });
      } catch (err) {
        log.warn({ err: (err as Error).message }, 'thesis: radar list failed');
      }
      radarTiers = { at: now, map };
    }
    return radarTiers.map.get(i) ?? null;
  }

  /** a paper or promoted family's signal on the instrument since `since`: the radar's Candidate status */
  function radarCandidate(i: InstrumentId, since: number): { familyVersion: string; familyStatus: string; signalId: string } | null {
    const s = signals.signals({ from: since, to: clock.now(), limit: 2000 }).find((x) => x.instrument === i && ['paper', 'live_half', 'live'].includes(signals.version(x.familyVersionId)?.status ?? ''));
    return s ? { familyVersion: s.familyVersionId, familyStatus: signals.version(s.familyVersionId)!.status, signalId: s.id } : null;
  }

  /** /api/radar and /api/radar/:instrument */
  function radarApi() {
    const delisting = (i: InstrumentId) => {
      const inst = market.instrument(i);
      return inst ? eventFacts(market, inst, clock.now()).delistNotice : false;
    };
    return {
      list: () => {
        const now = clock.now();
        const venuesOn = [...venues.keys()].filter((id) => VENUE_KINDS[id] === 'usdm');
        const lists = venuesOn.map((venue) => {
          const band = new Set(market.universeAt(smallCapUniverse(venue), now));
          // the daily trend for the long-potential score: the coin's last 40 closed 1d bars (the radar syncs 1d for members)
          const daily = (i: InstrumentId) => dailyTrend(market.lastCandles(i, '1d', 40, now));
          // how far under its 24h high: a pop that faded once the attention run is over (potential 1.1.0)
          const offHigh24h = (i: InstrumentId) => offHigh24hPct(market.lastCandles(i, '1h', 24, now));
          return { venue, band: band.size, ...radarView.list(now, { venue, candidate: radarCandidate, delisting, inBand: (i) => band.has(i), daily, offHigh24h }) };
        });
        return {
          enabled: !!radarJob, featuresVersion: 'radar@1.0.0', labelsVersion: 'attention@1.0.0', potentialVersion: POTENTIAL_VERSION, now,
          band: { enterLo: RADAR_CONFIG.band.enterLo, enterHi: RADAR_CONFIG.band.enterHi }, watchRiskCapPct: RADAR_CONFIG.protection.watchRiskCapPct,
          venues: lists,
        };
      },
      coin: (i: InstrumentId) => {
        const now = clock.now();
        const inst = market.instrument(i);
        if (!inst) return { instrument: i, known: false };
        const close = attentionRepo.lastFrameClose('1h', 'radar@1.0.0', now);
        const frame = close !== null ? attentionRepo.frame(i, '1h', close, 'radar@1.0.0') : undefined;
        // past events and what happened after (close +1d and +3d from the stored 1h bars)
        const closeAt = (t: number) => market.candles(i, '1h', t, t, now)[0]?.close.toNumber() ?? null;
        const past = attentionRepo.events({ from: now - 90 * DAY_MS, to: now, instrument: i, limit: 50 }).map((e) => {
          const c0 = closeAt(e.closeTime);
          const after = (d: number) => {
            const c = e.closeTime + d * DAY_MS <= now ? closeAt(e.closeTime + d * DAY_MS) : null;
            return c0 && c ? (c / c0 - 1) * 100 : null;
          };
          return { id: e.id, tf: e.tf, closeTime: e.closeTime, label: e.label, labelName: LABEL_NAMES[e.label as AttentionLabel] ?? e.label, trigger: e.trigger, facts: e.facts, after1dPct: after(1), after3dPct: after(3) };
        });
        const prot = attentionRisk(inst, now);
        const oiChg = frame && typeof frame.features.oi_chg_24h_pct === 'number' ? frame.features.oi_chg_24h_pct : null;
        return {
          instrument: i, known: true, closeTime: close, frame: frame ? { closeTime: frame.closeTime, finalAt: frame.finalAt, features: frame.features } : null,
          inBand: market.universeAt(smallCapUniverse(inst.venue), now).includes(i),
          status: radarView.status(i, now, inst.market === 'perp', { candidate: radarCandidate, delisting }),
          // shown rounded up to the tick: a stop at the shown price always passes ATTN_SHORT_STOP
          protection: prot && { ...prot, shortStopMin: prot.shortStopMin?.div(inst.tickSize).ceil().mul(inst.tickSize).toFixed() ?? null },
          oiStopScale: oiStopScale(oiChg), origin: past[0] ? `radar:${past[0].id}` : `radar:${i}`, events: past,
        };
      },
    };
  }

  /**
   * Before a ticket on a coin outside every watch list (a radar coin, a spot coin): its listing date if the venue
   * publishes none (spot), and a fresh book sample if the last is old.
   */
  async function freshenBook(i: InstrumentId): Promise<void> {
    const venue = splitInstrumentId(i).venue;
    const v = venues.get(venue);
    if (!v || v.watch.includes(i)) return;
    if (market.instrument(i)) await listingDate(venue, v, i);
    const now = clock.now();
    const d = market.depthAt(i, now);
    if (d && now - d.ts < 60_000) return;
    storeDepthSample(market, i, await v.data.book(i, DEPTH_SAMPLE_LEVELS));
  }

  /**
   * The desks (WP-16, R5, open item 26): paper families' signals become cards that execute on a venue's broker; /plan
   * cards wait for Approve. Paper: one desk per perp and spot venue in VENUES, each on its own paper venue with that
   * venue's fees, funding interval and order types (spot: long only, no funding). Live: one desk per execution venue
   * (Binance USDT-M, Binance spot, Hyperliquid), each with its reconciler. Perp desks first. All desks share one
   * trading DB, so equity, heat and the loss limits count every desk.
   */
  async function startDesks(): Promise<void> {
    const store = new BrokerStore(trading.db);
    // MODE=live: the live guard runs once, before any desk (confirm, live.db, the owner's risk_config, the Binance keys)
    if (cfg.MODE === 'live') guardOrStop('live guard', await runLiveGuard(cfg, { trading, clock, log }));
    for (const { venue: id, kind } of deskVenues(cfg)) {
      const v = venues.get(id);
      if (v) await startDesk(id, kind, v, store);
    }
  }

  async function startDesk(id: string, kind: VenueKind, v: VenueRt, store: BrokerStore): Promise<void> {
    const instruments = tradable(market.instruments(id));
    const live = cfg.MODE === 'live'
      ? await (kind === 'hyperliquid' ? startHyperliquidLive(id, store) : kind === 'spot' ? startSpotLive(id, store) : startLive(id, store))
      : undefined;
    const capabilities = paperCapabilities(kind);
    const paper = live ? undefined : new PaperExecution({ venue: id, capabilities, instruments, fees: trading, clock, books: v.data });
    // venues without market orders: entries and closes go as IOC limits at a protective price from the mark
    const referencePrice = live?.referencePrice ?? (async (i: InstrumentId): Promise<Decimal> => {
      const m = marks.get(i);
      if (!m) throw new Error(`no mark price for ${i}`);
      return m.price;
    });
    const brokerAlert = (code: string, detail: Record<string, unknown>) => {
      log.warn({ code, ...detail }, 'broker alert');
      void alerts?.push({ html: `<b>${code}</b> ${escapeHtml(JSON.stringify(detail)).slice(0, 600)}`, severity: 'high', key: `broker:${code}:${String(detail.tradeId ?? detail.clientId ?? detail.key ?? '')}`, audience: 'owner' });
    };
    const entryGuard = () => skew.entryBlock(id);
    const broker = new TradeBroker({ mode: cfg.MODE, execution: live?.execution ?? paper!, store, clock, instruments, referencePrice, ...(live ? { onAlert: brokerAlert, entryGuard } : {}) });
    // paper restart: the simulated venue starts empty; put the open trades' positions and working orders back first
    if (paper) {
      const r = await restorePaper({ paper, broker, store, venue: id });
      if (r.trades) log.info({ venue: id, ...r }, 'paper venue restored from the trade store');
    }
    // a card's chart draws the levels the plan view prints (the same ids the render and the web chart show)
    const renderer = chartRenderer(cfg.CHART_RENDERER);
    const chart: DeskChart | undefined = renderer && { renderer, levels: (i, t) => overlay(snapshot(snapshotSources, i, t), 'plan').levels };
    const sources: ContextSources = {
      market, trading, store, mark: (i) => marks.get(i),
      // live: the venue's account mode for the risk engine's ACCOUNT_MODE check, and the CLOCK_SKEW check
      ...(live ? { accountMode: () => live.execution.accountMode?.() ?? null, clockSkew: entryGuard } : {}),
      // WP-46: size for a stop that fills past its trigger (Hyperliquid 10%), on paper as in live
      stopFillGapPct: () => capabilities.stopFillGapPct ?? 0,
      // WP-46: live on Hyperliquid needs the family's Hyperliquid ledger row to pass the promotion gate
      venueGate: (versionId, venue) => (VENUE_KINDS[venue] === 'hyperliquid' ? ledger.latest(versionId, venue)[0]?.gatePass ?? false : undefined),
      staleFeeds: (i, now) => freshness.staleFeeds(now).filter((s) => s.instrument === i).map((s) => s.feed),
      // attention radar protection (ATTN_CHASE and friends) for every draft on this desk
      attention: (inst, now) => attentionRisk(inst, now),
      // level exits read the same levels the snapshot (and so the render and the chart) shows
      levels: (i, t) => snapshot(snapshotSources, i, t).levels.items,
    };
    const plan = new PlanDesk({
      sources,
      cards: cardRepo, signals, families, broker, clock, log, mode: cfg.MODE,
      notify: async (m) => { await alerts?.push(m); },
      // a card that got its answer shows it on Telegram and in the web inbox, and loses its buttons (open item 5)
      edit: async (k, e) => { await alerts?.edit(k, e); },
      ...(chart ? { chart } : {}),
    });
    // the setup guardian (WP-17): typed events on open trades, protective actions by rule, alerts with cooldowns
    const guardianEvents = new GuardianRepo(trading.db);
    const guardian = new Guardian({
      market, trading, events: guardianEvents, store, broker, families, clock, log, analysisVersion: cfg.ANALYSIS_VERSION,
      mark: (i) => marks.get(i),
      // quiet while the process is catching up after a pause: every feed is old then, and the pause note says so
      staleFeeds: (i) => (suspend.settling(clock.now()) ? [] : freshness.staleFeeds(clock.now()).filter((s) => s.instrument === i).map((s) => s.feed)),
      notify: async (m) => { await alerts?.push(m); },
      stopsOnVenue: cfg.MODE !== 'paper',
      radarTier: (i) => radarTier(i),
      card: (id) => cardRepo.get(id),
    });
    // guardian annotations (WP-24): after a tick, one LLM call for every trade with a new event, each from its triage
    // view with its position and invalidation lines; the verdict replies to the rule alert, which never waits for it
    const annotator = new GuardianAnnotator({
      llm, events: guardianEvents, store, log,
      notify: async (m) => { await alerts?.push(m); },
      view: (tr) => {
        const i = tradeInstrument(tr);
        const v = tradeViews(store, tr, tr.cardId ? cardRepo.get(tr.cardId) : undefined, marks.get(i)?.price);
        if (!v) return undefined;
        const s = snapshot({ ...snapshotSources, position: () => ({ position: v.position, ...(v.plan ? { plan: v.plan } : {}) }) }, i, clock.now());
        const initialStop = store.orders(tr.id).find((o) => o.role === 'sl' && o.triggerPrice)?.triggerPrice;
        return {
          snapshot: s, triage: render(s, 'triage').text, ...(v.stopLevelId ? { invalidationLevelId: v.stopLevelId } : {}),
          ...(v.stopPrice ? { stopPrice: v.stopPrice } : {}), ...(initialStop ? { initialStop } : {}),
        };
      },
    });
    const desk: Desk = { venue: id, kind, plan, broker, store, guardian, annotator, sources, ...(paper ? { paper } : {}) };
    desks.set(id, desk);
    if (live) {
      const rec = new Reconciler({
        broker, execution: live.execution, store, clock, instrumentOf: (s) => market.instrument(`${id}:${s}` as InstrumentId)?.id,
        // spot reports coin balances, which include the owner's own coins: nothing is adopted (WP-34)
        holdings: kind === 'spot' ? 'balance' : 'position',
        mismatchHaltMs: trading.riskConfig().config.reconMismatchHaltMs, onAlert: brokerAlert,
        onHalt: (reason, detail) => {
          const t = new RiskStateStore(trading).apply({ kind: 'recon_mismatch', unresolvedMs: Number(detail.sinceMs ?? 0) }, 'reconciler', clock.now(), trading.riskConfig().config, `${reason}: ${String(detail.key ?? '')}`);
          if (t.changed) brokerAlert('HALTED_RECON_MISMATCH', { key: detail.key, sinceMs: detail.sinceMs });
        },
      });
      const reconcile = () => rec.run();
      desk.reconcile = reconcile;
      live.onReconnect = () => void job('reconcile', async () => void (await reconcile()));
      // protection first: a reconciliation pass before any card can execute
      await job('reconcile', async () => void (await reconcile()));
      timers.push(setInterval(() => void job('reconcile', async () => void (await reconcile())), live.reconcileMs));
      // venue upkeep: Binance's clock offset and account mode (S9); Hyperliquid's address budget (WP-44)
      timers.push(setInterval(() => void job(live.upkeep.name, live.upkeep.run), live.upkeep.everyMs));
      const recheck = live.skewRecheck;
      if (recheck) timers.push(setInterval(() => { if (skew.entryBlock(id)) void job(`clock-skew:${id}`, recheck); }, SKEW_RECHECK_MS));
    }
    log.info({ venue: id, mode: cfg.MODE, testnet: live?.testnet, instruments: instruments.length, chartRenderer: renderer?.id ?? 'none' }, `${cfg.MODE} desk ready`);
  }

  /**
   * MODE=live (R3): the live guard first (any failure stops the process), then the Binance execution. A 418 ban
   * halts trading; a user-stream reconnect runs a reconciliation (events may have been missed).
   */
  function guardOrStop(name: string, g: { ok: boolean; failures: string[]; warnings: string[] }): void {
    for (const w of g.warnings) log.warn({ guard: w }, name);
    if (!g.ok) {
      log.error({ failures: g.failures }, `${name} failed: not starting the live desk`);
      throw new Error(`${name} failed:\n- ${g.failures.join('\n- ')}`);
    }
  }

  async function startLive(id: string, store: BrokerStore): Promise<LiveVenue> {
    let wasDown = false;
    // gated from here: entries wait for the first offset under the limit (startup refusal while the clock is off)
    skew.watch(id);
    const out: ReturnType<typeof liveExecution> & { onReconnect?: () => void } = liveExecution(cfg, {
      venue: id, clock, log, store,
      onOffset: (m) => void skew.record(id, m.offsetMs, m.rttMs),
      onBanned: (e) => {
        new RiskStateStore(trading).apply({ kind: 'ban_418' }, 'limiter', clock.now(), trading.riskConfig().config);
        void alerts?.push({ html: `<b>IP banned</b> by ${id} until ${new Date(e.until).toISOString()}: trading HALTED`, severity: 'high', key: `ban418:${id}`, audience: 'owner' });
      },
      onStreamStatus: (connected) => {
        if (!connected) { wasDown = true; return; }
        if (wasDown) { wasDown = false; out.onReconnect?.(); }
      },
    });
    await out.client.syncTime();
    await out.execution.refreshAccountMode();
    log.info({ venue: id, testnet: cfg.BINANCE_TESTNET, offsetMs: out.client.offsetMs, entriesRefused: skew.entryBlock(id) }, 'live execution ready');
    const stillSkewed = () => { const b = skew.entryBlock(id); if (b) throw new Error(b); };
    const live: LiveVenue = {
      execution: out.execution, testnet: cfg.BINANCE_TESTNET, reconcileMs: RECONCILE_MS,
      upkeep: { name: 'time-sync', everyMs: TIME_SYNC_MS, run: async () => { await out.client.syncTime(); await out.execution.refreshAccountMode(); stillSkewed(); } },
      skewRecheck: async () => { await out.client.syncTime(); stillSkewed(); },
    };
    out.onReconnect = () => live.onReconnect?.();
    return live;
  }

  /**
   * MODE=live on Binance spot (WP-34, open item 26): the execution signed with the trade key, its user stream on the
   * WebSocket API. Reconciliation every 30 s on balances (`holdings: 'balance'`); the clock offset every 10 minutes.
   */
  async function startSpotLive(id: string, store: BrokerStore): Promise<LiveVenue> {
    let wasDown = false;
    const out = spotLiveExecution(cfg, {
      venue: id, clock, log, store, instruments: () => tradable(market.instruments(id)),
      onBanned: (e) => {
        new RiskStateStore(trading).apply({ kind: 'ban_418' }, 'limiter', clock.now(), trading.riskConfig().config);
        void alerts?.push({ html: `<b>IP banned</b> by ${id} until ${new Date(e.until).toISOString()}: trading HALTED`, severity: 'high', key: `ban418:${id}`, audience: 'owner' });
      },
      onStreamStatus: (connected) => {
        if (!connected) { wasDown = true; return; }
        if (wasDown) { wasDown = false; live.onReconnect?.(); } // the stream starts with the broker, after `live` exists
      },
    });
    await out.client.syncTime();
    log.info({ venue: id, testnet: cfg.BINANCE_TESTNET, offsetMs: out.client.offsetMs }, 'live execution ready');
    const live: LiveVenue = {
      execution: out.execution, testnet: cfg.BINANCE_TESTNET, reconcileMs: RECONCILE_MS,
      upkeep: { name: `time-sync:${id}`, everyMs: TIME_SYNC_MS, run: async () => { await out.client.syncTime(); } },
    };
    return live;
  }

  /**
   * MODE=live on Hyperliquid (WP-46): the Hyperliquid guard first (master key, approved agent, network), then the
   * execution signed by the agent wallet. Reconciliation every 60 s (WebSocket first); the address budget is read every
   * 5 minutes and the owner is told once when less than 20% is left.
   */
  async function startHyperliquidLive(id: string, store: BrokerStore): Promise<LiveVenue> {
    let wasDown = false;
    const x = hyperliquidLive(cfg, {
      clock, log, store,
      onStreamStatus: (connected) => {
        if (!connected) { wasDown = true; return; }
        if (wasDown) { wasDown = false; live.onReconnect?.(); } // the stream connects after `live` exists
      },
    });
    guardOrStop('hyperliquid guard', await runHyperliquidGuard(cfg, x, clock.now()));
    const budget = new AddressBudgetWatch({
      clock, read: () => x.execution.rateLimit(),
      onLow: (b) => void alerts?.push({ html: `<b>Hyperliquid address budget low</b>: ${b.left} of ${b.cap} actions left (${(b.leftShare * 100).toFixed(1)}%). Below the cap a stop can move once every 10 s.`, severity: 'high', key: `hl-budget:${id}`, audience: 'owner' }),
      onRecovered: (b) => log.info({ venue: id, left: b.left, cap: b.cap }, 'hyperliquid address budget recovered'),
    });
    const b = await budget.poll();
    log.info({ venue: id, testnet: cfg.HYPERLIQUID_TESTNET, budgetLeft: b.left, budgetCap: b.cap }, 'live execution ready');
    const live: LiveVenue = {
      execution: x.execution, testnet: cfg.HYPERLIQUID_TESTNET, reconcileMs: HL_RECONCILE_MS,
      upkeep: { name: 'hl-budget', everyMs: HL_BUDGET_POLL_MS, run: async () => void (await budget.poll()) },
      // market data is mainnet; on testnet the IOC protective prices come from the testnet mark
      ...(cfg.HYPERLIQUID_TESTNET ? { referencePrice: (i: InstrumentId) => x.execution.markPrice(i) } : {}),
    };
    return live;
  }

  /**
   * The latest backtest of a family version under DATA_DIR/backtests (folders `<family>_<version>_<from>_<to>_<run time>`):
   * its daily Sharpe, its trades' net R and mean gross R, the reference for the Sharpe, drawdown and shortfall kill rules. Runs without a
   * summary (stopped runs) are skipped.
   */
  function backtestReference(version: string): BacktestReference | undefined {
    const dir = join(cfg.DATA_DIR, 'backtests');
    if (!existsSync(dir)) return undefined;
    const runs = readdirSync(dir).filter((n) => n.startsWith(`${version.replace('@', '_')}_`) && existsSync(join(dir, n, 'summary.json'))).sort().reverse();
    for (const run of runs) {
      try {
        const sum = JSON.parse(readFileSync(join(dir, run, 'summary.json'), 'utf8')) as { stats?: { daily?: { sharpe?: number } } };
        const csv = readFileSync(join(dir, run, 'trades.csv'), 'utf8').trim().split('\n');
        const head = csv[0]!.split(',');
        const column = (name: string) => { const c = head.indexOf(name); return c < 0 ? [] : csv.slice(1).map((l) => Number(l.split(',')[c])).filter(Number.isFinite); };
        const tradeR = column('net_r');
        const gross = column('gross_r'); // the implementation-shortfall rule's gross edge
        const sharpeDaily = sum.stats?.daily?.sharpe;
        if (typeof sharpeDaily === 'number' && tradeR.length) {
          return { sharpeDaily, tradeR, ...(gross.length ? { grossEdgeR: gross.reduce((a, b) => a + b, 0) / gross.length } : {}), source: run };
        }
      } catch (err) {
        log.warn({ run, err: (err as Error).message }, 'ledger: unreadable backtest run');
      }
    }
    return undefined;
  }

  // briefs (WP-27): 00:05 and 12:05 UTC (07:05 and 19:05 ICT); the LLM writes them, the rendered brief is the template
  const briefs = new BriefRepo(trading.db);
  let briefBusy = false;
  /** The rendered brief now: the risk line, open trades, and one line per watched instrument that has a price. */
  function briefRendered(now: number): Rendered {
    const watched = [...new Set([...venues.values()].flatMap((v) => v.watch))];
    const snaps: Snapshot[] = [];
    for (const i of watched) {
      try {
        snaps.push(snapshot(snapshotSources, i, now));
      } catch {
        // no price or no data yet: the brief leaves the instrument out
      }
    }
    const desk = primary();
    const equity = desk ? accountNumbers(desk.sources, now).equity.toFixed(2) : undefined;
    return renderBrief({ t: now, risk: riskView(), openTrades: desk?.store.activeTrades().length ?? 0, snapshots: snaps, ...(equity ? { equity } : {}) });
  }
  const briefTitle = (t: number, slot: string) =>
    `${new Date(t).toLocaleString('en-GB', { timeZone: cfg.TZ_DISPLAY, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })}${slot === 'adhoc' ? '' : ` (${slot})`}`;
  /** The owner's brief now (owner-brief.ts): desk, trades closed since the last brief, open trades, radar, BTC and ETH. */
  function ownerBriefNow(now: number, title: string): string {
    const d = primary();
    const n = d ? accountNumbers(d.sources, now) : undefined;
    const since = briefs.latest()?.t ?? now - 12 * 3_600_000;
    const closed = (d?.store.closedTrades(since, now) ?? []).map((t) => ({
      symbol: t.symbol, side: t.side, netR: t.netR, netUsd: t.netPnl?.toNumber() ?? 0, exitReason: t.exitReason,
    }));
    const open = d ? openTradesView(d.sources, d.store, cardRepo).map((t) => ({ symbol: t.instrument, side: t.side, rNow: t.rNow, mark: t.mark, stop: t.stop, openedAt: t.openedAt })) : [];
    let radar: BriefRadarRow[] = [];
    try {
      radar = radarApi().list().venues.flatMap((v) => v.rows).map((r) => ({
        symbol: r.instrument, score: r.potential.score, tier: r.potential.tier, reason: r.potential.reasons[0]?.text ?? null, mcapUsd: r.mcapUsd, chgPct: r.chgPct,
      })).sort((a, b) => b.score - a.score);
    } catch (err) {
      log.warn({ err: (err as Error).message }, 'brief: radar list failed');
    }
    const market: BriefMarket[] = [];
    for (const sym of ['BTCUSDT', 'ETHUSDT']) {
      const venue = [...venues.keys()].find((id) => VENUE_KINDS[id] === 'usdm') ?? [...venues.keys()][0];
      if (!venue) break;
      try {
        const s = snapshot(snapshotSources, `${venue}:${sym}` as InstrumentId, now);
        const row = (tf: string) => s.mtf.rows.find((x) => x.tf === tf);
        market.push({
          symbol: sym, price: s.pxRef.toString(), chg1dPct: row('1d')?.chgPct ?? null, chg4hPct: row('4h')?.chgPct ?? null,
          trend: `${row('1d')?.structure ?? '?'} 1d, ${row('4h')?.structure ?? '?'} 4h`, funding8hPct: s.deriv ? s.deriv.funding8h.mul(100).toNumber() : null,
        });
      } catch {
        // no price yet: left out
      }
    }
    const stale = freshness.staleFeeds(now).map((s) => ({ symbol: s.instrument, feed: s.feed }));
    return ownerBrief({
      title, now, closed, open, radar, market, stale,
      desk: { mode: cfg.MODE, state: trading.tradingState(), equity: n ? Number(n.equity) : 0, heatPct: n?.heatPct ?? 0, heatCapPct: trading.riskConfig().config.heatCapPct, lossTodayR: n?.lossTodayR ?? 0 },
    });
  }
  async function briefTick(): Promise<void> {
    const now = clock.now();
    // after a pause (the computer slept) the data is hours old: wait until the desk has caught up
    if (suspend.settling(now)) return;
    const slot = dueSlot(briefs, now);
    if (!slot || briefBusy) return;
    briefBusy = true;
    try {
      await job('brief', async () => void (await produceBrief({
        llm, repo: briefs, slot, rendered: briefRendered(now), owner: ownerBriefNow(now, briefTitle(now, slot)), t: now, now, title: briefTitle(now, slot), log,
        notify: async (m) => { await alerts?.push(m); },
      })));
    } finally {
      briefBusy = false;
    }
  }

  // audits (WP-26): /audit SYM runs a bull and a bear on the plan view, then a judge on another model. When the audit
  // budget has no room for all three calls the audit is stored as queued and reruns the next UTC day on a fresh snapshot.
  const audits = new AuditRepo(trading.db);
  let auditBusy = false;
  /** An instrument's snapshot now, with the open trade's position and plan lines when there is one; throws without data. */
  function positionSnapshot(instrument: InstrumentId, now: number): Snapshot {
    const d = primary();
    const tr = d?.store.activeTrades().find((t) => tradeInstrument(t) === instrument);
    const v = d && tr ? tradeViews(d.store, tr, tr.cardId ? cardRepo.get(tr.cardId) : undefined, marks.get(instrument)?.price) : undefined;
    return snapshot(v ? { ...snapshotSources, position: () => ({ position: v.position, ...(v.plan ? { plan: v.plan } : {}) }) } : snapshotSources, instrument, now);
  }
  /** The plan view of an instrument now, for an audit. */
  function auditInput(id: string, instrument: InstrumentId, now: number): { input: AuditIn; hash: string } | undefined {
    try {
      const s = positionSnapshot(instrument, now);
      return { input: { id, symbol: instrument, snapshot: s, view: render(s, 'plan').text }, hash: snapshotHash(s) };
    } catch {
      return undefined; // no price or no data
    }
  }

  // chat (WP-25): the web dock's copilot; the six read-only tools are implemented in ./chat.ts and injected
  const chatRepo = new ChatRepo(trading.db);
  const chat = {
    async turn(req: { conversationId: string; symbol: string | null; text: string }, send: (event: string, data: unknown) => void): Promise<void> {
      const desk = primary();
      const venue = desk?.venue ?? venues.keys().next().value ?? '';
      const tools = chatTools({
        market, news: newsRepo, cards: cardRepo, now: () => clock.now(), venue, snapshot: positionSnapshot,
        ...(desk ? { desk: { plan: desk.plan, store: desk.store, sources: desk.sources } } : {}),
      });
      await runChatTurn({ llm, repo: chatRepo, tools, ...req, now: clock.now(), log, onEvent: (e) => send(e.type, e) });
    },
    history: (id: string) => chatRepo.open(id)
      .filter((m) => m.role === 'user' || (m.role === 'assistant' && m.toolName !== TOOL_CALLS_ROW))
      .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content, ts: m.ts })),
  };
  // chart vision (WP-36): the plan view of the same snapshot the check runs against
  const vision = {
    async read(instrument: InstrumentId, image: { mime: ImageMime; data: Uint8Array }) {
      const now = clock.now();
      const s = positionSnapshot(instrument, now);
      return readChart({ llm, input: { id: newId('vis', now), snapshot: s, view: render(s, 'plan'), image }, log });
    },
  };
  async function audit(id: string, instrument: InstrumentId): Promise<void> {
    const now = clock.now();
    const a = auditInput(id, instrument, now);
    if (!a) {
      await alerts?.push({ html: `Audit of ${instrument}: no data.`, severity: 'info', audience: 'owner', key: `audit:${id}` });
      return;
    }
    await runAudit({ llm, repo: audits, input: a.input, hash: a.hash, now, log, notify: async (m) => { await alerts?.push(m); } });
  }
  /** Every minute: rerun audits queued on an earlier UTC day, oldest first; stop when one is queued again. */
  async function auditTick(): Promise<void> {
    if (auditBusy) return;
    const now = clock.now();
    const queued = audits.queuedBefore(Math.floor(now / DAY_MS) * DAY_MS);
    if (!queued.length) return;
    auditBusy = true;
    try {
      await job('audit-queue', async () => {
        for (const q of queued) {
          await audit(q.id, q.symbol as InstrumentId);
          if (audits.get(q.id)?.status === 'queued') break;
        }
      });
    } finally {
      auditBusy = false;
    }
  }

  /** BTC on a venue: the benchmark of its ledger rows */
  const benchmarkOf = (venue: string): InstrumentId => (VENUE_KINDS[venue] === 'hyperliquid' ? `${venue}:BTC` : `${venue}:BTCUSDT`) as InstrumentId;
  /** /panic and /halt over every desk; one reconciliation pass per live desk */
  const allBrokers = { flattenAll: async (reason: 'panic' | 'halt') => { for (const d of desks.values()) await d.broker.flattenAll(reason); } };
  const reconcileAll = async () => {
    const mismatches: unknown[] = [];
    for (const d of desks.values()) if (d.reconcile) mismatches.push(...(await d.reconcile()).mismatches);
    return { mismatches };
  };

  let ledgerDay = -1;
  /** once a day after 00:10 UTC (and once at startup when that time has passed): stats, gate and kill rules */
  async function ledgerJob(): Promise<void> {
    const d = primary();
    if (!d) return;
    // the journal (WP-20) runs every minute: closed trades get delay cost, MAE/MFE and plan adherence
    await job('journal', async () => void journalClosedTrades({ store: d.store, cards: cardRepo, market, log }));
    // trading states (drawdown, daily and weekly loss stops) every minute; protective, so it never waits on anything else
    await job('risk-state', async () => void (await riskStateTick({ sources: d.sources, now: clock.now(), notify: async (m) => { await alerts?.push(m); } })));
    const now = clock.now();
    const day = Math.floor((now - LEDGER_AT_MS) / DAY_MS);
    if (day === ledgerDay) return;
    await job('ledger-stats', async () => {
      runLedgerJob({
        market, store: d.store, ledger, signals, families, now, riskPct: trading.riskConfig().config.baseRiskPct,
        benchmark: benchmarkOf(d.venue), benchmarkOf, reference: backtestReference, log,
        notify: (m) => void alerts?.push(m),
      });
    });
    ledgerDay = day;
  }

  /**
   * /plan and the card buttons over the desks: `/plan SYMBOL` goes to the first desk, `/plan venue:SYMBOL` (e.g.
   * `/plan hyperliquid:ETH`) to that venue's desk; a button goes to the desk of its card's venue.
   */
  function chatDeskCommands(first: Desk, channel: 'telegram' | 'web') {
    const byVenue = new Map([...desks].map(([v, d]) => [v, deskCommands(d.plan, v, channel, (i) => market.instrument(i as InstrumentId))]));
    const fallback = byVenue.get(first.venue)!;
    return {
      plan: async (cmd: InboundCommand): Promise<CommandReply | null> => {
        const sym = cmd.args.trim().split(/\s+/)[0] ?? '';
        const i = sym.indexOf(':');
        if (i < 0) return fallback.plan(cmd);
        const c = byVenue.get(sym.slice(0, i));
        if (!c) return { html: `No desk for ${escapeHtml(sym.slice(0, i))}; desks: ${[...byVenue.keys()].join(', ')}` };
        return c.plan({ ...cmd, args: sym.slice(i + 1) });
      },
      callback: async (cmd: InboundCommand): Promise<CommandReply> => {
        const b = parseCardButton(cmd.args);
        const card = b ? cardRepo.get(b.cardId) : undefined;
        const c = card ? byVenue.get(splitInstrumentId(card.instrument as InstrumentId).venue) : undefined;
        return (c ?? fallback).callback(cmd);
      },
    };
  }

  /**
   * The owner's commands (/status, /pnl, /pos, /plan, the card buttons …) for one chat channel: Telegram, and the web
   * desk's command bar and inbox buttons (POST /api/command, /api/inbox/:id/press). Same handlers, so the web shows
   * what Telegram shows; `channel` is what the approvals table records for a card button.
   */
  function buildRouter(channel: 'telegram' | 'web', ownerUserId: number): CommandRouter {
    const router = new CommandRouter({ ownerUserId, log });
    const provider = {
      status: async (): Promise<StatusSnapshot> => {
        const desk = primary();
        const n = desk ? accountNumbers(desk.sources, clock.now()) : undefined;
        return {
          tradingState: trading.tradingState(), mode: cfg.MODE, openTrades: desk?.store.activeTrades().length ?? 0,
          ...(n ? { equity: n.equity.toFixed(2), equityCurrency: 'USDT', heatPct: n.heatPct } : {}),
          feeds: feeds().map((f) => ({ venue: f.venue, connected: f.connected, staleFeeds: f.stale })),
          jobs: currentJobs(),
        };
      },
    };
    router.on('status', statusCommand(provider, { tz: cfg.TZ_DISPLAY, clock }), 'trading state, feeds, jobs');
    router.on('scorecard', async () => ({ html: scorecardHtml(ledger, signals) }), 'family results, gate and kill rules');
    router.on('brief', async () => {
      // the owner's brief as of now (never calls the LLM); "since the last brief" counts from the last scheduled one
      const now = clock.now();
      return { html: ownerBriefNow(now, briefTitle(now, 'adhoc')) };
    }, 'the brief as of now (sent on its own at 07:05 and 19:05 ICT)');
    router.on('remember', async (cmd) => {
      const rule = cmd.args.trim();
      if (!rule) return { html: 'Usage: /remember RULE (e.g. /remember never suggest longs on coins listed under 30 days)' };
      if (rule.length > 300) return { html: 'A rule must be under 300 characters.' };
      const id = chatRepo.addRule(rule, clock.now());
      return { html: `Rule ${id} saved; the chat copilot follows it from the next question.` };
    }, 'add a standing rule for the chat copilot');
    router.on('memory', async (cmd) => {
      const forget = /^forget\s+(\d+)$/.exec(cmd.args.trim());
      if (forget) return { html: chatRepo.forgetRule(Number(forget[1])) ? `Rule ${forget[1]} removed.` : `No active rule ${forget[1]}.` };
      const rules = chatRepo.rules();
      return { html: rules.length ? `<b>Standing rules</b>\n${rules.map((r) => `${r.id}. ${escapeHtml(r.rule)}`).join('\n')}\n(/memory forget N removes one)` : 'No standing rules. Add one with /remember RULE.' };
    }, 'list the standing rules (/memory forget N removes one)');
    router.on('audit', async (cmd) => {
      const sym = cmd.args.trim().split(/\s+/)[0];
      if (!sym) return { html: 'Usage: /audit SYMBOL (e.g. /audit BTCUSDT)' };
      const venue = primary()?.venue ?? venues.keys().next().value;
      if (!venue) return { html: 'No venue.' };
      const instrument = (sym.includes(':') ? sym : `${venue}:${sym.toUpperCase()}`) as InstrumentId;
      const id = newId('aud', clock.now());
      void job('audit', () => audit(id, instrument));
      return { html: `Audit of ${instrument} started: a bull, a bear and a judge (3 LLM calls).` };
    }, 'bull, bear and judge on a symbol\'s plan view');
    const desk = primary();
    if (desk) {
      const c = chatDeskCommands(desk, channel);
      const s = desk.store;
      const live = [...desks.values()].some((d) => d.reconcile);
      const sc = stateCommands({ sources: desk.sources, store: s, now: () => clock.now(), mode: cfg.MODE, broker: allBrokers, ...(live ? { reconcile: reconcileAll } : {}) });
      router.on('halt', sc.halt, 'stop new entries (REDUCING); exits and stops keep working').on('resume', sc.resume, 'back to ACTIVE after /halt or a drawdown stop')
        .on('panic', sc.panic, 'close every trade at market, then HALTED')
        .on('pos', sc.pos, 'open trades: result now, stop and target distances in R');
      router.on('pnl', async (cmd) => ({ html: pnlHtml(pnlSummary(s, clock.now(), pnlWindow(cmd.args)), cfg.MODE) }), 'net PnL in R and USD with fees, slippage, funding [7d|30d|all]');
      router.on('plan', c.plan, 'plan card for a symbol, sent with Approve / Reject (paper)').on('callback', c.callback);
    }
    return router;
  }

  async function startNotifier(): Promise<void> {
    if (!cfg.NOTIFIERS.includes('telegram') || !cfg.TELEGRAM_BOT_TOKEN || !cfg.OWNER_TELEGRAM_USER_ID) return;
    const notifier = createTelegramNotifier({ token: cfg.TELEGRAM_BOT_TOKEN, ownerUserId: cfg.OWNER_TELEGRAM_USER_ID, allowedChatIds: cfg.TELEGRAM_ALLOWED_CHAT_IDS, clock, log });
    const router = buildRouter('telegram', cfg.OWNER_TELEGRAM_USER_ID);
    notifier.onCommand(router.handle);
    notifierStop = async () => { if (notifierRetry) clearTimeout(notifierRetry); await notifier.stop(); };
    // A chat service that cannot be reached (blocked network, outage) must never stop the desk: log, show it in
    // /api/health jobs, and retry with backoff. Only the message is logged; the nested error carries the request URL.
    const tryStart = async (attempt: number): Promise<void> => {
      activeJobs.add('notifier');
      try {
        await notifier.start();
        notifiers.push(notifier);
        trading.jobOk('notifier', clock.now());
      } catch (err) {
        const delay = Math.min(NOTIFIER_RETRY_MAX_MS, NOTIFIER_RETRY_MS * 2 ** attempt);
        trading.jobError('notifier', (err as Error).message, clock.now());
        log.warn({ err: (err as Error).message, retryInMs: delay }, 'notifier: cannot reach the chat service; server keeps running');
        notifierRetry = setTimeout(() => void tryStart(attempt + 1), delay);
        notifierRetry.unref();
      }
    };
    await tryStart(0);
  }

  return {
    market, trading, llm,
    async start() {
      for (const [id, v] of venues) {
        await loadInstruments(id, v);
        v.watch = watchList(id);
        market.setUniverse(watchUniverse(id), v.watch, clock.now());
        log.info({ venue: id, watch: v.watch.length }, 'watch list');
        subscribe(id, v);
        timers.push(setInterval(() => void job(`instruments:${id}`, async () => { await loadInstruments(id, v); await listingDates(id, v); }), v.data.schedule.exchangeInfoSyncMs));
        if (v.listedAt) void job(`listing-dates:${id}`, () => listingDates(id, v));
      }
      await startDesks();
      if (cfg.ALPHA_WATCH) {
        const alpha = new BinanceAlphaData({ clock, logger: log });
        const tick = () => job('alpha-watch', () => alphaTick(alpha));
        void tick();
        timers.push(setInterval(() => void tick(), ALPHA_WATCH_MS));
      }
      hub.start();
      await loop();
      void derivSync();
      void depthSync();
      for (const d of desks.values()) timers.push(setInterval(() => void job(`guardian:${d.venue}`, () => guardianTick(d)), GUARDIAN_MS));
      void ledgerJob();
      timers.push(setInterval(() => void ledgerJob(), 60_000));
      suspend.begin();
      timers.push(setInterval(() => suspend.tick(), 5_000));
      void briefTick();
      timers.push(setInterval(() => void briefTick(), 60_000));
      void auditTick();
      timers.push(setInterval(() => void auditTick(), 60_000));
      if (radarJob) timers.push(setInterval(() => void radarTick(), RADAR_TICK_MS));
      liq?.start();
      announcements?.start();
      if (backups) {
        log.info({ dir: backupDir, dbs: backupTargets.map((t) => `${t.name}:${t.every}`), offsite: offsiteOn }, 'backups on');
        void backups.tick();
        timers.push(setInterval(() => void backups.tick(), BACKUP_TICK_MS));
      }
      if (context.length) {
        log.info({ sources: context.map((c) => c.id) }, 'context sources');
        void contextTick();
        timers.push(setInterval(() => void contextTick(), CONTEXT_TICK_MS));
      }
      timers.push(setInterval(() => void loop(), LOOP_MS), setInterval(() => void depthSync(), DEPTH_SAMPLE_MS), setInterval(() => void derivSync(), venues.values().next().value?.data.schedule.oiSyncMs ?? 300_000));
      await startNotifier();
      const first = primary();
      // the web desk runs the same commands as Telegram, as the owner
      const webOwner = cfg.OWNER_TELEGRAM_USER_ID ?? 0;
      const webRouter = buildRouter('web', webOwner);
      const runWeb = (command: string, args: string) => webRouter.handle(webCommand(webOwner, command, args, clock.now()));
      const app = createApp({
        mode: cfg.MODE, adminToken: cfg.ADMIN_TOKEN, clock, log, market, trading, hub, feeds, chat, vision, fillCandles, formingCandle, viewing,
        analysisHealthy: () => analysis.healthy(), jobs: currentJobs,
        snapshotSources,
        ledger: { families: () => ledgerFamilies(signals, ledger), setStatus: (v, to, reason) => ownerStatusChange(signals, ledger, v, to as FamilyStatus, reason, clock.now()) },
        ...(deps.webDist ? { webDist: deps.webDist } : {}),
        inbox: {
          list: (limit, before) => inboxRepo.list(limit, before),
          image: (id) => inboxRepo.image(id),
          press: async (id, data) => {
            const row = inboxRepo.get(id);
            if (!row || !row.buttons.some((b) => b.data === data)) return { ok: false, html: 'Unknown button.' };
            if (row.answeredAt !== null) return { ok: false, html: row.answerHtml ?? 'Already answered.' };
            const html = (await runWeb('callback', data))?.html ?? 'Done.';
            inboxRepo.answer(id, clock.now(), html);
            hub.emit('inbox-answer', { id, html });
            return { ok: true, html };
          },
        },
        commands: {
          list: () => webRouter.commands(),
          run: async (text) => {
            const c = parseCommandText(text);
            if (!c || c.command === 'callback') return { html: 'Not a command. Try /help.' };
            return runWeb(c.command, c.args);
          },
        },
        ...(deps.repoRoot ? { testnet: testnetRunner({ repoRoot: deps.repoRoot, log, now: () => clock.now() }) } : {}),
        radar: radarApi(),
        ...(first ? {
          panic: (actor: string) => panic({ sources: first.sources, store: first.store, broker: allBrokers, now: () => clock.now() }, actor),
          desk: ticketDesk(first),
          journal: (days: number | null) => journalView(first.store, cardRepo, clock.now(), days),
        } : {}),
      });
      const [host, port] = [cfg.HTTP_BIND.slice(0, cfg.HTTP_BIND.lastIndexOf(':')).replace(/^\[|\]$/g, ''), Number(cfg.HTTP_BIND.slice(cfg.HTTP_BIND.lastIndexOf(':') + 1))];
      server = app.listen(port, host);
      await new Promise<void>((res, rej) => { server!.once('listening', res).once('error', rej); });
      log.info({ bind: cfg.HTTP_BIND, mode: cfg.MODE }, 'server listening');
    },
    async stop() {
      for (const t of timers) clearInterval(t);
      liq?.stop();
      announcements?.stop();
      for (const d of desks.values()) d.broker.close();
      for (const v of venues.values()) { v.unsub?.(); v.data.close(); }
      hub.stop();
      await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
      await notifierStop?.();
      await analysis.close();
    },
  };
}
