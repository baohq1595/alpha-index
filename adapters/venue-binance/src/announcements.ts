// Binance announcements, read-only (open items 15 and 28, spike S5: docs/spikes/S5.md). Two public CMS paths, no key,
// checked from this machine on 8 Dec 2026: the catalog list (newest first, with each article's release time) and the
// article detail (the body as a JSON node tree). Catalog 48 is "New Cryptocurrency Listing", 161 is "Delisting".
// The parser reads only patterns seen in recorded notices and never guesses: a symbol or time it cannot read is left
// out, and the status (partial, failed, unrecognised) says so. Margin, loans, earn, stocks, collateral and tag notices
// are `ignored`: they do not list or delist a market.
import {
  AppError, createLogger, systemClock,
  type AnnouncementCatalog, type AnnouncementHeader, type AnnouncementKind, type AnnouncementSource, type AnnouncementTarget,
  type Clock, type Logger, type ParsedAnnouncement,
} from '@alpha/core';
import { VENUE_ID } from './config.ts';
import { ALPHA_VENUE_ID } from './alpha.ts';
import { HttpClient, type FetchFn } from './http.ts';
import { RateLimiter } from './limiter.ts';

export const ANNOUNCEMENT_PATHS = {
  list: '/bapi/composite/v1/public/cms/article/list/query',
  detail: '/bapi/composite/v1/public/cms/article/detail/query',
} as const;
export const ANNOUNCEMENT_CATALOGS: Record<AnnouncementCatalog, number> = { listing: 48, delisting: 161 };
const ARTICLE_URL = 'https://www.binance.com/en/support/announcement/detail/';
const OK = '000000';

interface Envelope<T> { code: string; message: string | null; data: T }
interface RawList { catalogs?: Array<{ catalogId: number; articles?: Array<{ code?: string; title?: string; releaseDate?: number }> }> }
interface RawDetail { code?: string; title?: string; body?: string | null; publishDate?: number }

export interface BinanceAnnouncementsOptions {
  clock?: Clock;
  logger?: Logger;
  fetch?: FetchFn;
  baseUrl?: string;
  sleep?: (ms: number) => Promise<void>;
  retries?: number;
}

// ---- title classification ---------------------------------------------------------------------------------------

const IGNORE: Array<[RegExp, string]> = [
  [/\bmargin\b/i, 'margin'], [/\bloans?\b/i, 'loans'], [/monitoring tag/i, 'monitoring tag'], [/\bbstocks?\b/i, 'tokenised stocks'],
  [/stock (trading|options)/i, 'stocks'], [/\boptions\b/i, 'options'], [/collateral/i, 'collateral'], [/\bon earn\b/i, 'earn, convert, loans'],
  [/copy trading/i, 'copy trading'], [/trading bots?/i, 'trading bots'],
];

/** The kind from the title alone. */
export function classifyAnnouncement(title: string): AnnouncementKind {
  const t = title.replace(/\s+/g, ' ').trim();
  if (/alpha will remove/i.test(t)) return 'alpha_removal';
  if (/futures will launch\b.*perpetual/i.test(t)) return 'perp_listing';
  if (/futures will delist\b.*perpetual/i.test(t)) return 'perp_delist';
  if (/removal of spot trading pairs/i.test(t) || /delist\b.*\b[A-Z0-9]{2,}\/[A-Z0-9]{2,}\b.*spot trading pairs?/i.test(t)) return 'spot_pair_removal';
  if (IGNORE.some(([r]) => r.test(t))) return 'ignored';
  if (/^binance will list\b/i.test(t)) return 'spot_listing';
  if (/^binance will delist\b/i.test(t)) return 'spot_delist';
  if (/^binance will add\b|^binance (exchange )?adds\b|^notice on new stocks/i.test(t)) return 'ignored';
  return 'unrecognised';
}

// ---- body text and fields -----------------------------------------------------------------------------------------

interface Node { node?: string; tag?: string; text?: string; child?: Node[] }
const BLOCK = new Set(['p', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'div', 'br', 'table', 'ul', 'ol']);

/** The article body (a JSON node tree) as plain lines; table cells are joined with ` | `. */
export function bodyLines(body: string | null | undefined): string[] {
  if (!body) return [];
  let root: Node;
  try { root = JSON.parse(body) as Node; } catch { return []; }
  const out: string[] = [];
  const walk = (n: Node) => {
    if (n.node === 'text' && typeof n.text === 'string') out.push(n.text);
    for (const c of n.child ?? []) walk(c);
    if (n.tag === 'td' || n.tag === 'th') out.push(' | ');
    if (n.tag && BLOCK.has(n.tag)) out.push('\n');
  };
  walk(root);
  return out.join('').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

const DT = /(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})\s*\(UTC\s*([+-]\d{1,2})?\)/g;

/** Every `YYYY-MM-DD HH:MM (UTC[+-N])` in a line, as UTC ms. */
export function times(line: string): number[] {
  const out: number[] = [];
  for (const m of line.matchAll(DT)) {
    const [y, mo, d, h, mi] = [m[1], m[2], m[3], m[4], m[5]].map(Number) as [number, number, number, number, number];
    const off = m[6] ? Number(m[6]) : 0;
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) continue;
    out.push(Date.UTC(y, mo - 1, d, h, mi) - off * 3_600_000);
  }
  return out;
}

/** The one time in the whole body, when there is exactly one distinct; otherwise null (never pick one of several). */
function onlyTime(lines: readonly string[]): number | null {
  const all = new Set(lines.flatMap(times));
  return all.size === 1 ? [...all][0]! : null;
}

const PERP_SYM = /\b([A-Z0-9]{1,24}?)(USDT|USDC)\b/g;
function perpSymbols(s: string): Array<{ symbol: string; base: string; quote: string }> {
  const out: Array<{ symbol: string; base: string; quote: string }> = [];
  for (const m of s.matchAll(PERP_SYM)) if (m[1]) out.push({ symbol: `${m[1]}${m[2]}`, base: m[1], quote: m[2]! });
  return out;
}

const PAIR = /\b([A-Z0-9]{1,20})\/([A-Z0-9]{2,10})\b/g;
const pairsIn = (s: string) => [...s.matchAll(PAIR)].map((m) => ({ base: m[1]!, quote: m[2]! }));

/** `A, B, C & D` / `A and B` -> symbols (A-Z, 0-9, 2-15 chars); anything else is dropped. */
function symbolList(s: string): string[] {
  return s.split(/,|&|\band\b/).map((x) => x.trim()).filter((x) => /^[A-Z0-9]{2,15}$/.test(x));
}

// ---- per-kind parsers ------------------------------------------------------------------------------------------------

function parsePerp(kind: 'perp_listing' | 'perp_delist', title: string, lines: string[]): AnnouncementTarget[] {
  // `2026-10-01 07:45 (UTC): CTUSDT Perpetual Contract ...` / `2026-10-05 09:00 (UTC): USDⓈ-M A, B and C Perpetual Contracts`
  const at = new Map<string, { base: string; quote: string; ts: number[] }>();
  for (const l of lines) {
    const m = /^(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}\s*\(UTC[^)]*\))\s*:\s*(.+)$/.exec(l);
    if (!m || !/perpetual/i.test(m[2]!)) continue;
    const ts = times(m[1]!);
    for (const s of perpSymbols(m[2]!)) {
      const e = at.get(s.symbol) ?? { base: s.base, quote: s.quote, ts: [] };
      e.ts.push(...ts);
      at.set(s.symbol, e);
    }
  }
  // pre-market and pre-IPO notices name the contract in the title and give one start time in the text
  for (const s of perpSymbols(title)) if (!at.has(s.symbol)) at.set(s.symbol, { base: s.base, quote: s.quote, ts: [] });
  const single = onlyTime(lines);
  return [...at].map(([symbol, e]) => ({
    venue: VENUE_ID.usdm, market: 'perp' as const, base: e.base, quote: e.quote, venueSymbol: symbol,
    // a listing opens at its first time; a delisting settles at its last (the earlier one is the reduce-only cut-off)
    at: e.ts.length ? (kind === 'perp_listing' ? Math.min(...e.ts) : Math.max(...e.ts)) : single,
  }));
}

function parseSpotListing(title: string, lines: string[]): AnnouncementTarget[] {
  const bases = new Set([...title.matchAll(/\(([A-Z0-9]{1,20})\)/g)].map((m) => m[1]!));
  // `Binance Will List RWUSD and ...`: a bare ticker straight after "List" when no (TICKER) is given
  if (!bases.size) for (const m of title.matchAll(/\bwill list ([A-Z0-9]{2,15})\b/g)) bases.add(m[1]!);
  const open = lines.find((l) => /open trading/i.test(l) && times(l).length);
  const at = open ? times(open)[0]! : null;
  const out: AnnouncementTarget[] = [];
  const seen = new Set<string>();
  for (const l of lines.filter((x) => /trading pairs?/i.test(x))) {
    for (const p of pairsIn(l)) {
      const sym = `${p.base}${p.quote}`;
      if (!bases.has(p.base) || seen.has(sym)) continue;
      seen.add(sym);
      out.push({ venue: VENUE_ID.spot, market: 'spot', base: p.base, quote: p.quote, venueSymbol: sym, at });
    }
  }
  return out;
}

function parseSpotDelist(title: string, lines: string[]): AnnouncementTarget[] {
  const m = /delist\s+(.+?)\s+on\s+\d{4}-\d{2}-\d{2}/i.exec(title) ?? /delist\s+(.+)$/i.exec(title);
  const syms = m ? symbolList(m[1]!) : [];
  const cease = lines.find((l) => /cease trading/i.test(l) && times(l).length);
  const at = cease ? times(cease)[0]! : onlyTime(lines);
  return syms.map((base) => ({ venue: VENUE_ID.spot, market: 'spot' as const, base, quote: null, venueSymbol: null, at }));
}

function parsePairRemoval(title: string, lines: string[]): AnnouncementTarget[] {
  const out: AnnouncementTarget[] = [];
  const seen = new Set<string>();
  for (const l of [title, ...lines]) {
    const ts = times(l);
    if (ts.length !== 1) continue;
    for (const p of pairsIn(l)) {
      const sym = `${p.base}${p.quote}`;
      if (seen.has(sym)) continue;
      seen.add(sym);
      out.push({ venue: VENUE_ID.spot, market: 'spot', base: p.base, quote: p.quote, venueSymbol: sym, at: ts[0]! });
    }
  }
  // a pair named in the title whose time is not on its own line
  for (const p of pairsIn(title)) {
    const sym = `${p.base}${p.quote}`;
    if (!seen.has(sym)) out.push({ venue: VENUE_ID.spot, market: 'spot', base: p.base, quote: p.quote, venueSymbol: sym, at: null });
  }
  return out;
}

function parseAlphaRemoval(title: string, lines: string[]): AnnouncementTarget[] {
  const m = /alpha will remove\s+(.+?)\s*(\(\d{4}-\d{2}-\d{2}\))?\s*$/i.exec(title);
  // keep the venue's own symbols as written (some are not Latin); a symbol may carry a name in brackets: SLX (SLIMEX)
  const syms = m ? m[1]!.replace(/\([^)]*\)/g, '').split(',').map((x) => x.trim()).filter((x) => x && !/\s/.test(x)) : [];
  const when = lines.find((l) => /removed/i.test(l) && times(l).length);
  const at = when ? times(when)[0]! : onlyTime(lines);
  return syms.map((base) => ({ venue: ALPHA_VENUE_ID, market: 'alpha' as const, base, quote: null, venueSymbol: null, at }));
}

/** Parse one article (title + body). Pure: the recorded fixtures go through exactly this. */
export function parseAnnouncement(h: AnnouncementHeader, body: string | null | undefined): ParsedAnnouncement {
  const kind = classifyAnnouncement(h.title);
  if (kind === 'ignored' || kind === 'unrecognised') {
    return { ...h, kind, status: kind, note: kind === 'ignored' ? `not a market listing or delisting (${IGNORE.find(([r]) => r.test(h.title))?.[1] ?? 'product notice'})` : 'title pattern not known', targets: [] };
  }
  const lines = bodyLines(body);
  const targets = {
    perp_listing: () => parsePerp('perp_listing', h.title, lines),
    perp_delist: () => parsePerp('perp_delist', h.title, lines),
    spot_listing: () => parseSpotListing(h.title, lines),
    spot_delist: () => parseSpotDelist(h.title, lines),
    spot_pair_removal: () => parsePairRemoval(h.title, lines),
    alpha_removal: () => parseAlphaRemoval(h.title, lines),
  }[kind]();
  if (!targets.length) return { ...h, kind, status: 'failed', note: lines.length ? 'no symbol could be read' : 'empty or unreadable body', targets };
  const untimed = targets.filter((t) => t.at === null).map((t) => t.venueSymbol ?? t.base);
  return { ...h, kind, status: untimed.length ? 'partial' : 'parsed', note: untimed.length ? `no time read for ${untimed.join(', ')}` : null, targets };
}

// ---- the source -------------------------------------------------------------------------------------------------------

export class BinanceAnnouncements implements AnnouncementSource {
  readonly id = 'binance.announcements';
  private readonly http: HttpClient;

  constructor(o: BinanceAnnouncementsOptions = {}) {
    const clock = o.clock ?? systemClock;
    const logger = o.logger ?? createLogger({ name: this.id });
    // limits are not published; these are a few calls every few minutes, kept well under a low ceiling
    const limiter = new RateLimiter({ venue: this.id, clock, weightLimit: 60, logger, ...(o.sleep ? { sleep: o.sleep } : {}) });
    this.http = new HttpClient({
      venue: this.id, baseUrl: o.baseUrl ?? 'https://www.binance.com', limiter, logger,
      ...(o.fetch ? { fetch: o.fetch } : {}), ...(o.sleep ? { sleep: o.sleep } : {}), ...(o.retries !== undefined ? { retries: o.retries } : {}),
    });
  }

  private async get<T>(path: string, params: Record<string, string | number>): Promise<T> {
    const r = await this.http.get<Envelope<T>>(path, params, { weight: 1 });
    if (r?.code !== OK || r.data === undefined || r.data === null) throw new AppError('ANNOUNCEMENTS_BAD_RESPONSE', `${path}: code ${String(r?.code)} ${r?.message ?? ''}`.trim());
    return r.data;
  }

  async list(catalog: AnnouncementCatalog, limit: number): Promise<AnnouncementHeader[]> {
    const catalogId = ANNOUNCEMENT_CATALOGS[catalog];
    const d = await this.get<RawList>(ANNOUNCEMENT_PATHS.list, { type: 1, catalogId, pageNo: 1, pageSize: Math.min(50, Math.max(1, limit)) });
    const c = d.catalogs?.find((x) => x.catalogId === catalogId);
    if (!c || !Array.isArray(c.articles)) throw new AppError('ANNOUNCEMENTS_BAD_RESPONSE', `catalog ${catalogId} missing`);
    return c.articles
      .filter((a) => typeof a.code === 'string' && a.code && typeof a.title === 'string' && Number.isFinite(a.releaseDate))
      .map((a) => ({ id: a.code!, catalog, title: a.title!, publishedAt: a.releaseDate!, url: `${ARTICLE_URL}${a.code}` }));
  }

  classify(h: AnnouncementHeader): AnnouncementKind {
    return classifyAnnouncement(h.title);
  }

  async parse(h: AnnouncementHeader): Promise<ParsedAnnouncement> {
    const kind = classifyAnnouncement(h.title);
    if (kind === 'ignored' || kind === 'unrecognised') return parseAnnouncement(h, null);
    const d = await this.get<RawDetail>(ANNOUNCEMENT_PATHS.detail, { articleCode: h.id });
    return parseAnnouncement(h, d.body);
  }
}
