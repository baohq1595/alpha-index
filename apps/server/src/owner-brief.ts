/**
 * The owner's brief (Telegram HTML): what needs a look this morning or evening, not the model's input block.
 * The desk line, trades closed since the last brief, open trades nearest their stop first, the radar's early longs
 * (and any open long the radar now calls late or avoid), BTC and ETH in one line each, and data trouble only when
 * there is some. Pure: the runtime gathers the numbers.
 */
export interface BriefDesk {
  mode: string;
  state: string;
  equity: number;
  heatPct: number;
  heatCapPct: number;
  lossTodayR: number;
}

export interface BriefOpenTrade {
  symbol: string;
  side: 'long' | 'short';
  rNow: number | null;
  mark: number | null;
  stop: number | null;
  openedAt: number | null;
}

export interface BriefClosedTrade {
  symbol: string;
  side: 'long' | 'short';
  netR: number | null;
  netUsd: number;
  exitReason: string | null;
}

export interface BriefRadarRow {
  symbol: string;
  score: number;
  tier: 'early' | 'building' | 'neutral' | 'late' | 'avoid';
  reason: string | null;
  mcapUsd: number | null;
  chgPct: number | null;
}

export interface BriefMarket {
  symbol: string;
  price: string;
  chg1dPct: number | null;
  chg4hPct: number | null;
  trend: string;
  funding8hPct: number | null;
}

export interface OwnerBriefIn {
  title: string;
  now: number;
  desk: BriefDesk;
  closed: BriefClosedTrade[];
  open: BriefOpenTrade[];
  radar: BriefRadarRow[];
  market: BriefMarket[];
  /** stale feeds right now */
  stale: Array<{ symbol: string; feed: string }>;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const sgn = (x: number, d: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(d)}`;
const R = (x: number | null) => (x === null ? 'R n/a' : `${sgn(x, 2)} R`);
const usd = (x: number) => `${x < 0 ? '−' : ''}$${Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (x: number | null, d = 1) => (x === null ? 'n/a' : `${sgn(x, d)}%`);
/** six significant digits: 47359.2823913 → 47359.3, 0.00370238 → 0.00370238 */
const px = (s: string) => { const x = Number(s); return Number.isFinite(x) ? String(Number(x.toPrecision(6))) : s; };
const short = (s: string) => s.replace(/^[a-z-]+:/, '').replace(/USDT$/, '');

const EXIT: Record<string, string> = {
  stop: 'stopped out', tp: 'target hit', target: 'target hit', owner: 'you closed it', delisting: 'delisting', time: 'time exit', level: 'level exit',
};

function held(openedAt: number | null, now: number): string {
  if (!openedAt) return '';
  const h = Math.max(0, Math.round((now - openedAt) / 3_600_000));
  return h < 48 ? `${h}h` : `${Math.round(h / 24)}d`;
}

/** % the price must move against the trade to hit the stop (negative: already through it) */
export function stopRoomPct(t: Pick<BriefOpenTrade, 'side' | 'mark' | 'stop'>): number | null {
  if (t.mark === null || t.stop === null || t.mark <= 0) return null;
  return t.side === 'long' ? ((t.mark - t.stop) / t.mark) * 100 : ((t.stop - t.mark) / t.mark) * 100;
}

function mcap(x: number | null): string {
  if (x === null) return '';
  return x >= 1e9 ? `$${(x / 1e9).toFixed(1)}B` : `$${Math.round(x / 1e6)}M`;
}

export function ownerBrief(b: OwnerBriefIn): string {
  const d = b.desk;
  const out: string[] = [`<b>Brief · ${esc(b.title)}</b> (${esc(d.mode)})`];
  out.push(`Equity ${usd(d.equity)} · heat ${d.heatPct.toFixed(1)}% of ${d.heatCapPct.toFixed(0)}% · loss today ${d.lossTodayR.toFixed(2)} R${d.state === 'ACTIVE' ? '' : ` · <b>${esc(d.state)}</b>`}`);

  // closed since the last brief
  if (b.closed.length) {
    const net = b.closed.reduce((a, t) => a + t.netUsd, 0);
    const netR = b.closed.reduce((a, t) => a + (t.netR ?? 0), 0);
    out.push('', `<b>Closed since the last brief</b>: ${b.closed.length}, net ${usd(net)} (${R(netR)})`);
    for (const t of b.closed) out.push(`${esc(short(t.symbol))} ${t.side} ${R(t.netR)} · ${esc(EXIT[t.exitReason ?? ''] ?? t.exitReason ?? 'closed')}`);
  } else {
    out.push('', 'No trades closed since the last brief.');
  }

  // open trades, the one nearest its stop first
  out.push('', `<b>Open trades (${b.open.length})</b>`);
  if (!b.open.length) out.push('None.');
  const rows = b.open.map((t) => ({ t, room: stopRoomPct(t) })).sort((a, c) => (a.room ?? Infinity) - (c.room ?? Infinity));
  const tiers = new Map(b.radar.map((r) => [r.symbol, r]));
  for (const { t, room } of rows) {
    const bits = [`${esc(short(t.symbol))} ${t.side} ${R(t.rNow)}`];
    bits.push(room === null ? 'no stop' : room <= 0 ? '<b>through its stop</b>' : `stop ${room.toFixed(1)}% away`);
    const h = held(t.openedAt, b.now);
    if (h) bits.push(h);
    const rr = tiers.get(t.symbol);
    if (t.side === 'long' && rr && (rr.tier === 'late' || rr.tier === 'avoid')) bits.push(`radar: <b>${rr.tier}</b>${rr.reason ? ` (${esc(rr.reason)})` : ''}`);
    out.push(bits.join(' · '));
  }

  // radar: early longs
  const early = b.radar.filter((r) => r.tier === 'early' || r.tier === 'building').slice(0, 3);
  out.push('', '<b>Radar, best long setups</b>');
  if (!early.length) out.push('Nothing early or building right now.');
  for (const r of early) {
    out.push([`${esc(short(r.symbol))} ${r.tier} (${r.score >= 0 ? '+' : ''}${r.score})`, r.reason ? esc(r.reason) : '', r.chgPct === null ? '' : `${pct(r.chgPct)} 24h`, mcap(r.mcapUsd)].filter(Boolean).join(' · '));
  }

  // market
  if (b.market.length) {
    out.push('', '<b>Market</b>');
    for (const m of b.market) {
      out.push(`${esc(short(m.symbol))} ${esc(px(m.price))} · ${pct(m.chg1dPct)} 1d, ${pct(m.chg4hPct)} 4h · trend ${esc(m.trend)}${m.funding8hPct === null ? '' : ` · funding ${sgn(m.funding8hPct, 4)}%`}`);
    }
  }

  // data: only when something is wrong
  if (b.stale.length) {
    const coins = [...new Set(b.stale.map((s) => short(s.symbol)))];
    out.push('', `Data: ${b.stale.length} feed${b.stale.length === 1 ? '' : 's'} stale on ${coins.slice(0, 6).map(esc).join(', ')}${coins.length > 6 ? ` and ${coins.length - 6} more` : ''}; new entries there are blocked.`);
  }
  return out.join('\n');
}
