// The trade journal: every closed trade with its costs, worst and best point, waiting cost and whether the plan's exits
// ran, the /pnl totals, and review facts (winners given back, stops too tight, costs vs edge, own closes).
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import type { JournalResponse, JournalTrade } from '../api/types';
import { formatPrice } from '../chart/names';
import { age } from './format';
import { EXIT_WORDS, review, stats } from './journalReview';

type Window = 7 | 30 | 90 | 'all';

const usd = (x: number | null) => (x === null ? '—' : `${x < 0 ? '−' : x > 0 ? '+' : ''}$${Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const rr = (x: number | null | undefined) => (x === null || x === undefined ? '—' : `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)}R`);
const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);
const tone = (x: number | null | undefined) => (x === null || x === undefined || x === 0 ? 'text-zinc-300' : x > 0 ? 'text-emerald-300' : 'text-red-300');
const when = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const sourceWords = (s: string) => (s === 'ticket' ? 'your ticket' : s === 'chat' ? 'copilot card' : s === 'owner' ? 'your card' : s);

function Tile({ label, value, sub, cls }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div className="rounded border border-zinc-800 px-3 py-2">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`num font-mono text-lg ${cls ?? 'text-zinc-200'}`}>{value}</div>
      {sub && <div className="text-xs text-zinc-500">{sub}</div>}
    </div>
  );
}

export function JournalView({ onSelect }: { onSelect: (instrument: string) => void }) {
  const [win, setWin] = useState<Window>(30);
  const [source, setSource] = useState<string>('all');
  const [data, setData] = useState<JournalResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focus, setFocus] = useState<Set<string> | null>(null);
  const [epoch, setEpoch] = useState(0);

  useEffect(() => {
    const ac = new AbortController();
    api.journal(win, ac.signal).then((d) => { setData(d); setError(null); }).catch((e: unknown) => { if (!ac.signal.aborted) setError(e instanceof Error ? e.message : String(e)); });
    return () => ac.abort();
  }, [win, epoch]);

  const trades = useMemo(() => (data?.trades ?? []).filter((t) => source === 'all' || t.source === source), [data, source]);
  const s = useMemo(() => stats(trades), [trades]);
  const facts = useMemo(() => review(trades), [trades]);
  const tot = useMemo(() => {
    const sum = (f: (t: JournalTrade) => number | null) => trades.reduce((a, t) => a + (f(t) ?? 0), 0);
    const judged = trades.filter((t) => t.followedPlan !== null);
    const mae = trades.flatMap((t) => (t.maeR === null ? [] : [t.maeR]));
    const mfe = trades.flatMap((t) => (t.mfeR === null ? [] : [t.mfeR]));
    return {
      netUsd: sum((t) => t.netUsd), netR: sum((t) => t.netR), grossR: sum((t) => t.grossR),
      fees: sum((t) => t.feesUsd), slip: sum((t) => t.slippageUsd), funding: sum((t) => t.fundingUsd), delayR: sum((t) => t.delayCostR),
      followed: judged.filter((t) => t.followedPlan).length, judged: judged.length,
      mae: mae.length ? mae.reduce((a, b) => a + b, 0) / mae.length : null, mfe: mfe.length ? mfe.reduce((a, b) => a + b, 0) / mfe.length : null,
    };
  }, [trades]);

  return (
    <div className="h-full overflow-auto p-4 text-sm">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-2 text-base font-semibold text-zinc-200">Journal</h2>
        <div className="flex overflow-hidden rounded border border-zinc-700">
          {([7, 30, 90, 'all'] as const).map((w) => (
            <button key={w} onClick={() => setWin(w)} className={`px-2 py-1 text-xs ${w === win ? 'bg-zinc-700 text-white' : 'bg-zinc-900 text-zinc-400 hover:bg-zinc-800'}`}>{w === 'all' ? 'All' : `${w}d`}</button>
          ))}
        </div>
        <select value={source} onChange={(e) => { setSource(e.target.value); setFocus(null); }} className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs">
          <option value="all">every source</option>
          {(data?.bySource ?? []).map((b) => <option key={b.source} value={b.source}>{sourceWords(b.source)} ({b.trades})</option>)}
        </select>
        <button onClick={() => setEpoch((e) => e + 1)} className="rounded border border-zinc-700 px-2 py-1 text-xs text-zinc-300 hover:bg-zinc-800">Refresh</button>
        <span className="text-xs text-zinc-500">Net results are after fees, slippage and funding. R = what the trade risked at its stop.</span>
      </div>
      {error && <div className="mb-2 text-red-400">{error}</div>}
      {data && trades.length === 0 && <div className="text-zinc-500">No closed trades in this window.</div>}
      {trades.length > 0 && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
            <Tile label={`Net, ${trades.length} trade${trades.length === 1 ? '' : 's'}`} value={usd(tot.netUsd)} sub={rr(tot.netR)} cls={tone(tot.netUsd)} />
            <Tile label="Before costs" value={rr(tot.grossR)} cls={tone(tot.grossR)} />
            <Tile label="Costs" value={usd(-(tot.fees + tot.slip + tot.funding))} sub={`fees ${usd(-tot.fees)} · slip ${usd(-tot.slip)} · funding ${usd(-tot.funding)}`} />
            <Tile label="Win rate" value={pct(s.winRate)} sub={`${s.wins} of ${trades.length}`} />
            <Tile label="Average win / loss" value={`${rr(s.avgWinR)} / ${rr(s.avgLossR)}`} />
            <Tile label="Per trade" value={rr(s.expectancyR)} cls={tone(s.expectancyR)} sub="net expectancy" />
            <Tile label="Plan followed" value={`${tot.followed} of ${tot.judged}`} sub={`waiting cost ${rr(-tot.delayR)}`} />
            <Tile label="Average worst / best" value={`${rr(tot.mae)} / ${rr(tot.mfe)}`} sub="while open" />
          </div>

          {facts.length > 0 && (
            <div className="mb-4">
              <div className="mb-1 font-semibold text-zinc-200">What to look at</div>
              <ul className="space-y-1">
                {facts.map((f) => (
                  <li key={f.title}>
                    <button
                      onClick={() => setFocus(f.ids.length ? new Set(f.ids) : null)}
                      className={`w-full rounded border px-3 py-1.5 text-left ${f.tone === 'bad' ? 'border-red-900/60' : f.tone === 'good' ? 'border-emerald-900/60' : 'border-zinc-800'} hover:bg-zinc-900`}
                    >
                      <span className={`font-semibold ${f.tone === 'bad' ? 'text-red-300' : f.tone === 'good' ? 'text-emerald-300' : 'text-zinc-200'}`}>{f.title}.</span>{' '}
                      <span className="text-zinc-400">{f.detail}</span>
                      {f.ids.length > 0 && <span className="ml-1 text-sky-400">{focus && f.ids.every((id) => focus.has(id)) ? '(highlighted)' : 'show'}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {source === 'all' && (data?.bySource.length ?? 0) > 1 && (
            <div className="mb-4">
              <div className="mb-1 font-semibold text-zinc-200">By source</div>
              <table className="text-xs">
                <thead className="text-zinc-500"><tr><th className="pr-4 text-left font-normal">source</th><th className="pr-4 text-right font-normal">trades</th><th className="pr-4 text-right font-normal">wins</th><th className="pr-4 text-right font-normal">net R</th><th className="text-right font-normal">net $</th></tr></thead>
                <tbody>
                  {data!.bySource.map((b) => (
                    <tr key={b.source} className="cursor-pointer hover:bg-zinc-900" onClick={() => setSource(b.source)}>
                      <td className="pr-4 text-zinc-300">{sourceWords(b.source)}</td>
                      <td className="num pr-4 text-right font-mono">{b.trades}</td>
                      <td className="num pr-4 text-right font-mono">{b.wins}</td>
                      <td className={`num pr-4 text-right font-mono ${tone(b.netR)}`}>{rr(b.netR)}</td>
                      <td className={`num text-right font-mono ${tone(b.netUsd)}`}>{usd(b.netUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="mb-1 flex items-center gap-2">
            <span className="font-semibold text-zinc-200">Trades</span>
            {focus && <button onClick={() => setFocus(null)} className="text-xs text-sky-400">clear highlight</button>}
          </div>
          <table className="w-full text-xs">
            <thead className="text-zinc-500">
              <tr className="[&>th]:px-1.5 [&>th]:py-1 [&>th]:font-normal">
                <th className="text-left">closed</th><th className="text-left">symbol</th><th className="text-left">side</th><th className="text-left">source</th>
                <th className="text-right">held</th><th className="text-right">entry → exit</th><th className="text-right">net R</th><th className="text-right">net $</th>
                <th className="text-right" title="fees, slippage and funding in R">costs</th><th className="text-right" title="worst point while open">worst</th>
                <th className="text-right" title="best point while open">best</th><th className="text-right" title="price moved before you approved">wait</th>
                <th className="text-left">exit</th><th className="text-left">plan</th>
              </tr>
            </thead>
            <tbody>
              {trades.map((t) => (
                <tr key={t.id} className={`border-t border-zinc-900 [&>td]:px-1.5 [&>td]:py-1 ${focus?.has(t.id) ? 'bg-sky-950/50' : focus ? 'opacity-50' : ''}`}>
                  <td className="whitespace-nowrap text-zinc-400">{t.closedAt ? when.format(t.closedAt) : '—'}</td>
                  <td><button onClick={() => onSelect(t.instrument)} className="font-semibold text-zinc-200 hover:text-sky-300" title="Show on the chart">{t.instrument.split(':')[1]}</button></td>
                  <td className={t.side === 'long' ? 'text-emerald-300' : 'text-red-300'}>{t.side}</td>
                  <td className="text-zinc-400">{sourceWords(t.source)}</td>
                  <td className="num text-right font-mono text-zinc-400">{t.openedAt && t.closedAt ? age(t.closedAt - t.openedAt) : '—'}</td>
                  <td className="num whitespace-nowrap text-right font-mono text-zinc-400">{t.entry !== null ? formatPrice(t.entry) : '—'} → {t.exit !== null ? formatPrice(t.exit) : '—'}</td>
                  <td className={`num text-right font-mono ${tone(t.netR)}`}>{rr(t.netR)}</td>
                  <td className={`num text-right font-mono ${tone(t.netUsd)}`}>{usd(t.netUsd)}</td>
                  <td className="num text-right font-mono text-zinc-400">{t.grossR !== null && t.netR !== null ? rr(t.netR - t.grossR) : '—'}</td>
                  <td className="num text-right font-mono text-zinc-400">{rr(t.maeR)}</td>
                  <td className="num text-right font-mono text-zinc-400">{rr(t.mfeR)}</td>
                  <td className="num text-right font-mono text-zinc-400">{t.delayCostR && Math.abs(t.delayCostR) >= 0.005 ? rr(-t.delayCostR) : '—'}</td>
                  <td className="text-zinc-400">{t.exitReason ? EXIT_WORDS[t.exitReason] ?? t.exitReason : '—'}</td>
                  <td>{t.followedPlan === null ? '—' : t.followedPlan ? <span className="text-emerald-400">yes</span> : <span className="text-amber-400">no</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
