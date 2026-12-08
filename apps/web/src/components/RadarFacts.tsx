// "Why it's on the radar": one coin's trading facts at the last close, the rules that apply to it now, and its past
// radar events with what happened after. Trading data only. "Open ticket" starts a manual ticket tagged with the radar
// origin (a Watch ticket is capped at 0.25% risk by the server).
import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { RadarCoin } from '../api/types';
import { atr, bp, dayMonth, fundingPct, LABEL_CLASS, LABEL_HELP, pct0, price, runAge, signedPct, statusClass, statusText, timeDhm, usdShort, x1 } from './radarFormat';

interface Props {
  instrument: string;
  /** bumped when the radar processes a close */
  epoch: number;
  onOpenTicket: (origin: string) => void;
}

const H = 3_600_000;

function Row({ k, v, hint }: { k: string; v: string; hint?: string }) {
  return (
    <div className="flex justify-between gap-2 py-0.5" title={hint}>
      <span className="text-zinc-500">{k}</span>
      <span className="num font-mono text-zinc-200">{v}</span>
    </div>
  );
}

/** Answers "is the attention new or old?": when the current run of hot hours started, the price then, since, off the high. */
function Run({ bars, start, chg, offHigh, close }: { bars: number | null; start: number | null; chg: number | null; offHigh: number | null; close: number }) {
  if (bars === null) return null;
  if (bars === 0) return <Row k="Attention started" v="no run now (this hour is not hot)" />;
  const since = close + 1 - bars * H;
  return (
    <>
      <Row
        k="Attention started"
        v={`${runAge(bars) === 'new' ? 'this hour' : `${runAge(bars)} ago`} · ${timeDhm(since)} · at ${price(start)}`}
        hint="the first hour of the current run of hot hours (volume 4x+ its usual for that hour; up to 3 quiet hours allowed inside), at most 10 days back"
      />
      <Row k="Since then · off the run's high" v={`${signedPct(chg, 1)} · ${signedPct(offHigh, 1)}`} hint="last close vs the open of the first hot hour, and vs the highest price since" />
    </>
  );
}

export function RadarFacts({ instrument, epoch, onOpenTicket }: Props) {
  const [coin, setCoin] = useState<RadarCoin | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!instrument) return;
    const ac = new AbortController();
    setCoin(null);
    api.radarCoin(instrument, ac.signal).then((c) => { setCoin(c); setErr(null); }).catch((e: unknown) => {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setErr(e instanceof Error ? e.message : String(e));
    });
    return () => ac.abort();
  }, [instrument, epoch]);

  if (err) return <div className="m-3 rounded bg-red-950 px-2 py-1 text-xs text-red-300">{err}</div>;
  if (!coin) return <div className="p-3 text-xs text-zinc-500">Loading…</div>;
  const f = coin.frame?.features ?? {};
  const n = (k: string) => (typeof f[k] === 'number' ? (f[k] as number) : null);
  const last = coin.events?.[0];
  const p = coin.protection;
  const depthCap = p?.depth2PctUsd !== null && p?.depth2PctUsd !== undefined ? p.depth2PctUsd * p.depth2MaxShare : null;
  return (
    <div className="space-y-3 p-3 text-xs">
      <div>
        <div className="flex items-center gap-2">
          <b className="text-sm text-zinc-100">Why it's on the radar</b>
          {last && <span title={LABEL_HELP[last.label]} className={`rounded border px-1 text-[10px] ${LABEL_CLASS[last.label] ?? LABEL_CLASS.unusual_volume}`}>{last.labelName}</span>}
        </div>
        <div className={`mt-1 ${statusClass(coin.status)}`}>{statusText(coin.status)}</div>
        {!coin.inBand && !coin.events?.length && <div className="mt-1 text-zinc-500">Not in the small-cap band and no radar event: no radar rule applies to this coin.</div>}
      </div>

      {coin.frame && (
        <div>
          <div className="mb-1 text-zinc-400">Last 1h close {timeDhm(coin.frame.closeTime + 1)}</div>
          <Run bars={n('run_bars')} start={n('run_start_open')} chg={n('run_chg_pct')} offHigh={n('run_off_high_pct')} close={coin.frame.closeTime} />
          <Row k="Volume vs same hour (20 d)" v={x1(n('rvol_tod'))} hint="this bar's quote volume / median of the same hour of the day over the previous 20 days" />
          <Row k="Volume vs last 20 bars" v={x1(n('rvol'))} />
          <Row k="Trades vs usual" v={x1(n('trades_x'))} hint="many traders (high) or a few big prints (low, with a high trade size)" />
          <Row k="Average trade size vs usual" v={x1(n('avg_trade_x'))} />
          <Row k="Taker buy share" v={pct0(n('taker_share'))} hint="aggressive buyers as a share of the bar's volume" />
          <Row k="Price move" v={`${signedPct(n('chg_pct'), 1)} · ${atr(n('move_atr'))}`} />
          <Row k="Coin open interest, 24 h" v={signedPct(n('oi_chg_24h_pct'), 1)} hint="in coins, not USD: new positions, not price" />
          <Row k="Funding per 8 h" v={fundingPct(n('funding_8h'))} />
          <Row
            k="Liquidations, last hour (long · short)"
            v={n('liq_long_1h_usd') === null ? 'unknown' : `${usdShort(n('liq_long_1h_usd'))} · ${usdShort(n('liq_short_1h_usd'))}`}
            hint="forced closes from the venue's live stream, a lower bound (one print per coin per second); unknown when the collector missed part of the hour"
          />
          <Row k="Market cap · 24h volume" v={`${usdShort(n('mcap_usd'))} · ${usdShort(n('qv_24h'))}`} />
          <Row k="Turnover (24h vol / cap)" v={n('turnover_mcap') === null ? '—' : `${(n('turnover_mcap')! * 100).toFixed(0)}%`} />
          <Row k="Spread · ±2% depth" v={`${n('spread_bps') === null ? '—' : `${n('spread_bps')!.toFixed(1)} bp`} · ${usdShort(n('depth2_usd'))}`} />
          <Row k="Cost, $1k round trip" v={bp(n('cost_bps'))} hint="fees both ways + spread + book impact, from the depth sample" />
          {n('floors_ok') === 0 && <div className="mt-1 text-amber-300">Below a trading floor (volume, spread, depth or OI): it cannot fire an event.</div>}
        </div>
      )}

      {p && (
        <div>
          <div className="mb-1 text-zinc-400">Rules on this coin now</div>
          {p.chase && <div className="text-red-300">No new long until {timeDhm(p.chase.until)} ({p.chase.label}; hard block).</div>}
          {p.unshortable && <div className="text-red-300">Cannot be shorted: no new long until {timeDhm(p.unshortable.until)}.</div>}
          {depthCap !== null && <div className="text-zinc-300">Size cap: notional ≤ {usdShort(depthCap)} (5% of the ±2% book).</div>}
          {p.shortStopMin && <div className="text-zinc-300">Shorts: stop at or above {p.shortStopMin} (spike high + 0.5 ATR).</div>}
          {n('funding_8h') !== null && n('funding_8h')! <= p.squeezeFunding8h && (
            <div className="text-red-300">Shorts refused now: funding {fundingPct(n('funding_8h'))}/8h is at or below {fundingPct(p.squeezeFunding8h)} (shorts are crowded, squeeze risk).</div>
          )}
          {coin.oiStopScale !== undefined && coin.oiStopScale > 1 && <div className="text-zinc-300">Open interest is building: consider a stop {coin.oiStopScale.toFixed(2)}× wider (the size shrinks to keep the risk).</div>}
        </div>
      )}

      <div className="flex items-center gap-2">
        <button
          onClick={() => onOpenTicket(coin.origin ?? `radar:${instrument}`)}
          disabled={coin.status?.kind === 'blocked' && !coin.status.longsOnly}
          className="rounded bg-sky-700 px-2 py-1 text-white hover:bg-sky-600 disabled:opacity-40"
        >
          Open ticket
        </button>
        <span className="text-zinc-500">
          {coin.status?.kind === 'candidate' ? 'Use the family\'s signal on the ticket for its exits.' : 'Manual ticket, tagged for the journal, 0.25% risk cap.'}
        </span>
      </div>

      <div>
        <div className="mb-1 text-zinc-400">Past radar events (90 days)</div>
        {!coin.events?.length && <div className="text-zinc-500">None yet.</div>}
        {coin.events?.map((e) => (
          <div key={e.id} className="flex items-center gap-2 border-b border-zinc-900 py-0.5">
            <span className="w-24 shrink-0 text-zinc-500">{dayMonth(e.closeTime + 1)} {e.tf}</span>
            <span className={`rounded border px-1 text-[10px] ${LABEL_CLASS[e.label] ?? LABEL_CLASS.unusual_volume}`}>{e.labelName}</span>
            <span className="ml-auto num font-mono" title="close 1 day and 3 days after the event's close">
              +1d {signedPct(e.after1dPct, 1)} · +3d {signedPct(e.after3dPct, 1)}
            </span>
          </div>
        ))}
      </div>
      <div className="text-[10px] text-zinc-600">Attention flags risk. No published attention signal makes money after costs on Binance perps; only a family that passed paper suggests a trade.</div>
    </div>
  );
}
