// Alpha watch (WP-35, F11): alerts only. Diffs the venue's Alpha token list against the last state seen, and against
// the spot and perp instrument lists the exchange-info sync keeps, and reports:
// - listed: a token not seen before (not on the first run, which only records a baseline);
// - graduated_spot: the venue's own spot flag turns on, or a spot market for the token appears (the flag misses some);
// - graduated_perp: a perp for the token appears (the token list has no perp signal);
// - delisted: a live token stops trading on Alpha without a spot market (graduated tokens close on Alpha too).
// Tokens are keyed by the venue's token id, never by symbol. Matching to spot and perp is by symbol (the venues carry
// no contract address), with the venue's spot coin name first. A match that already exists when a token is first seen
// is recorded silently; a perp whose open is older than `staleMs` is recorded silently too (an old coin with the same
// ticker, not a graduation). Tokenised stocks are tracked but never alerted on.
import type { AlphaToken, Instrument, InstrumentId, OnchainBlock } from '@alpha/core';
import type { AlphaTokenRow, MarketRepo } from '@alpha/db';

export type AlphaEventKind = 'listed' | 'graduated_spot' | 'graduated_perp' | 'delisted';
export interface AlphaEvent {
  kind: AlphaEventKind;
  token: AlphaToken;
  /** the spot or perp market it graduated to */
  market?: { instrument: InstrumentId | null; venueSymbol: string; opensAt: number | null };
  /** what saw it: the token list's own flag, or a spot or perp list */
  witness: 'token_list' | 'spot_list' | 'perp_list';
  at: number;
}

export interface AlphaDiffInput {
  prev: readonly AlphaTokenRow[];
  tokens: readonly AlphaToken[];
  spot: readonly Instrument[];
  perp: readonly Instrument[];
  now: number;
  /** a perp that opened longer ago than this is an old coin, not a graduation (30 days) */
  staleMs?: number;
  /** the list is suspect when it has fewer rows than this share of the last one (0.8) */
  minShare?: number;
}

export interface AlphaDiff {
  /** false: the list looked broken (empty or much shorter than the last); nothing was diffed or stored */
  healthy: boolean;
  /** first run: a baseline was recorded and nothing is reported */
  baseline: boolean;
  rows: AlphaTokenRow[];
  events: AlphaEvent[];
}

const DAY = 86_400_000;

function candidates(t: AlphaToken): string[] {
  return [...new Set([t.cexCoin, t.symbol].filter((x): x is string => !!x).map((x) => x.toUpperCase()))];
}

/** The spot USDT market of a token (by spot coin name, then symbol). */
function spotMatch(t: AlphaToken, spot: readonly Instrument[]): Instrument | undefined {
  for (const c of candidates(t)) {
    const i = spot.find((x) => x.status !== 'delisted' && x.quote === 'USDT' && x.base.toUpperCase() === c);
    if (i) return i;
  }
  return undefined;
}

/** The USDT perp of a token: its base, or a 1000-prefixed contract of it. */
function perpMatch(t: AlphaToken, perp: readonly Instrument[]): Instrument | undefined {
  for (const c of candidates(t)) {
    const i = perp.find((x) => x.status !== 'delisted' && x.quote === 'USDT' && [c, `1000${c}`, `1000000${c}`].includes(x.base.toUpperCase()));
    if (i) return i;
  }
  return undefined;
}

/** Pure diff of one token-list read against the stored state. */
export function diffAlpha(o: AlphaDiffInput): AlphaDiff {
  const prevBy = new Map(o.prev.map((r) => [r.alphaId, r]));
  const baseline = o.prev.length === 0;
  if (!o.tokens.length || (!baseline && o.tokens.length < o.prev.length * (o.minShare ?? 0.8))) {
    return { healthy: false, baseline, rows: [], events: [] };
  }
  const staleMs = o.staleMs ?? 30 * DAY;
  const events: AlphaEvent[] = [];
  const rows: AlphaTokenRow[] = [];
  for (const t of o.tokens) {
    const p = prevBy.get(t.alphaId);
    const sp = spotMatch(t, o.spot);
    const pp = perpMatch(t, o.perp);
    const flagged = t.onCex && t.cexCoin ? `${t.cexCoin.toUpperCase()}USDT` : null;
    const spotSymbol = p?.spotSymbol ?? sp?.venueSymbol ?? flagged;
    const perpSymbol = p?.perpSymbol ?? pp?.venueSymbol ?? null;
    rows.push({
      alphaId: t.alphaId, instrument: t.instrument, symbol: t.symbol, name: t.name, chain: t.chain, contract: t.contract, listedAt: t.listedAt,
      live: t.live, onCex: t.onCex, stock: t.stock, spotSymbol, perpSymbol, liquidityUsd: t.liquidityUsd?.toFixed() ?? null, holders: t.holders,
      firstSeen: p?.firstSeen ?? o.now, updatedAt: o.now,
    });
    if (baseline || t.stock) continue;
    if (!p) {
      if (t.live) events.push({ kind: 'listed', token: t, witness: 'token_list', at: o.now });
      continue;
    }
    if (!p.spotSymbol && spotSymbol) {
      events.push({
        kind: 'graduated_spot', token: t, witness: sp ? 'spot_list' : 'token_list', at: o.now,
        market: { instrument: sp?.id ?? null, venueSymbol: spotSymbol, opensAt: sp?.onboardAt ?? null },
      });
    }
    if (!p.perpSymbol && pp && !(pp.onboardAt !== undefined && pp.onboardAt < o.now - staleMs)) {
      events.push({ kind: 'graduated_perp', token: t, witness: 'perp_list', at: o.now, market: { instrument: pp.id, venueSymbol: pp.venueSymbol, opensAt: pp.onboardAt ?? null } });
    }
    if (p.live && !t.live && !spotSymbol) events.push({ kind: 'delisted', token: t, witness: 'token_list', at: o.now });
  }
  return { healthy: true, baseline, rows, events };
}

const LISTING_EVENT = { listed: 'listed', graduated_spot: 'alpha_to_spot', graduated_perp: 'alpha_to_perp', delisted: 'delisted' } as const;

/**
 * One Alpha watch pass: diff, store the state, write each event to `listings` (one per token and kind; the event
 * time is the market's open when known). Returns the events to alert on. A broken list changes nothing.
 */
export function runAlphaWatch(repo: MarketRepo, o: Omit<AlphaDiffInput, 'prev'> & { source: string }): AlphaDiff {
  const d = diffAlpha({ ...o, prev: repo.alphaTokens() });
  if (!d.healthy) return d;
  repo.putAlphaTokens(d.rows);
  const fresh: AlphaEvent[] = [];
  for (const e of d.events) {
    const ev = LISTING_EVENT[e.kind];
    // one per token and kind, across restarts
    if (repo.listingEvents(e.token.instrument, Number.MAX_SAFE_INTEGER).some((x) => x.event === ev)) continue;
    const at = e.kind === 'listed' ? (e.token.listedAt ?? e.at) : (e.market?.opensAt ?? e.at);
    repo.addListing(e.token.instrument, ev, at, o.source, e.at);
    fresh.push(e);
  }
  return { ...d, events: fresh };
}

const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const usd = (x: AlphaToken['liquidityUsd']) => {
  if (!x) return 'n/a';
  if (x.gte(1e6)) return `$${x.div(1e6).toFixed(2)}M`;
  if (x.gte(1e3)) return `$${x.div(1e3).toFixed(1)}k`;
  return `$${x.toFixed(0)}`;
};
const utc = (t: number) => `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

/** The holder line of an alert (WP-37): the warnings first, then the adjusted shares; `failed` when the check could not run. */
export function holderLine(b: Pick<OnchainBlock, 'warnings' | 'top10AdjPct' | 'topHolderAdjPct' | 'excludedHolders'> | null | 'failed'): string {
  if (b === 'failed') return 'holders: check failed (no data)';
  if (!b) return '';
  const pct = (x: number | null) => (x === null ? 'n/a' : `${x}%`);
  const shares = `top 10 hold ${pct(b.top10AdjPct)} · top wallet ${pct(b.topHolderAdjPct)} (${b.excludedHolders}/10 contracts, locks and burns left out)`;
  return b.warnings.length ? `⚠️ <b>${b.warnings.map(esc).join(', ')}</b>: ${shares}` : `holders: no warning · ${shares}`;
}

/**
 * The owner's alert for one event: HTML for the notifier, and a dedupe key. Information only; never a trade.
 * `onchain`: the holder and liquidity check for the token (WP-37), when one ran.
 */
export function alphaAlert(e: AlphaEvent, onchain?: Parameters<typeof holderLine>[0]): { html: string; key: string } {
  const t = e.token;
  const id = `${esc(t.symbol)} <i>(${esc(t.name)}, ${esc(t.alphaId)}, chain ${esc(t.chain)})</i>`;
  const facts = `liquidity ${usd(t.liquidityUsd)} · holders ${t.holders ?? 'n/a'} · mcap ${usd(t.marketCapUsd)}`;
  const m = e.market;
  const opens = m?.opensAt ? (m.opensAt > e.at ? ` · opens ${utc(m.opensAt)}` : ` · open since ${utc(m.opensAt)}`) : '';
  const seen = e.witness === 'token_list' ? 'the token list flag' : 'the spot list';
  const html = {
    listed: `<b>New on Alpha</b> ${id}\n${facts}`,
    graduated_spot: `<b>Alpha → spot</b> ${id}: ${esc(m?.venueSymbol ?? '')}${opens} (seen on ${seen})\n${facts}`,
    graduated_perp: `<b>Alpha → perp</b> ${id}: ${esc(m?.venueSymbol ?? '')}${opens}\n${facts}`,
    delisted: `<b>Removed from Alpha</b> ${id} (no spot market)\n${facts}`,
  }[e.kind];
  const holders = onchain ? `\n${holderLine(onchain)}` : '';
  return { html: `${html}${holders}\n<i>Alert only: the desk does not trade Alpha tokens.</i>`, key: `alpha:${e.kind}:${t.alphaId}` };
}
