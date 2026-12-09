// Open trades on the desk: size, entry, result now, the working stop and targets, the trade's hypothesis (why, when it
// counts as working, which candle proves it wrong, what fired) and Close (at market, by the owner).
import { useState } from 'react';
import { api } from '../api/client';
import type { DeskSummary } from '../api/types';
import { formatPrice } from '../chart/names';
import { thesisChip, thesisLines } from './thesisFormat';

const usd = (x: number | null) => (x === null ? '—' : `${x >= 0 ? '+' : '−'}$${Math.abs(x).toLocaleString('en-US', { maximumFractionDigits: 2 })}`);

export function OpenTrades({ summary, onSelect, onChanged }: { summary: DeskSummary | null; onSelect: (instrument: string) => void; onChanged: () => void }) {
  const [closing, setClosing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  if (!summary) return null;

  async function close(id: string) {
    setBusy(true);
    try {
      const r = await api.closeTrade(id);
      setMsg(r.message);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setClosing(null);
      onChanged();
    }
  }

  return (
    <div className="border-t border-zinc-800 p-3 text-xs">
      <div className="mb-1">
        <div className="text-sm font-semibold text-zinc-200">Open trades</div>
        <div className="text-zinc-500">
          {summary.mode} · equity ${summary.equity.toLocaleString('en-US', { maximumFractionDigits: 0 })} · open risk {summary.heatPct.toFixed(1)}% · today {summary.lossTodayR > 0 ? '−' : ''}{Math.abs(summary.lossTodayR).toFixed(2)}R
        </div>
      </div>
      {summary.trades.length === 0 && <div className="text-zinc-500">None.</div>}
      <ul className="space-y-1.5">
        {summary.trades.map((t) => {
          const chip = thesisChip(t.thesis);
          const lines = t.thesis ? thesisLines(t.thesis) : null;
          const broken = t.thesis?.status === 'invalidated';
          return (
          <li key={t.id} className={`rounded border p-2 ${broken ? 'border-red-800' : t.thesis?.status === 'at_risk' ? 'border-amber-800' : 'border-zinc-800'}`}>
            <div className="flex items-center gap-2">
              <button onClick={() => onSelect(t.instrument)} className="font-semibold text-zinc-200 hover:text-sky-300" title="Show on the chart">{t.instrument.split(':')[1]}</button>
              <span className={t.side === 'long' ? 'text-emerald-300' : 'text-red-300'}>{t.side.toUpperCase()}</span>
              <span className="num font-mono text-zinc-400">{t.qty} @ {t.entry !== null ? formatPrice(t.entry) : '—'}</span>
              <span className={`num ml-auto font-mono ${(t.rNow ?? 0) >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>
                {t.rNow !== null ? `${t.rNow >= 0 ? '+' : '−'}${Math.abs(t.rNow).toFixed(2)}R` : '—'} {usd(t.pnlNow)}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-2 text-zinc-500">
              <span>stop {t.stop !== null ? formatPrice(t.stop) : <b className="text-red-400">none working</b>}</span>
              {t.targets.map((x, i) => <span key={i}>TP{i + 1} {formatPrice(x)}</span>)}
              <span>· {t.source}{t.state !== 'open' ? ` · ${t.state}` : ''}</span>
              {closing === t.id ? (
                <span className="ml-auto flex gap-1">
                  <button disabled={busy} onClick={() => void close(t.id)} className="rounded bg-red-700 px-2 py-0.5 text-white hover:bg-red-600">{busy ? 'Closing…' : 'Close at market'}</button>
                  <button disabled={busy} onClick={() => setClosing(null)} className="rounded border border-zinc-700 px-2 py-0.5 text-zinc-300">Keep</button>
                </span>
              ) : (
                <button onClick={() => setClosing(t.id)} className={`ml-auto rounded border px-2 py-0.5 hover:bg-zinc-800 ${broken ? 'border-red-700 text-red-200' : 'border-zinc-700 text-zinc-300'}`}>Close</button>
              )}
            </div>
            {chip && lines && (
              <div className="mt-1.5 space-y-0.5 border-t border-zinc-800/70 pt-1.5" title={`${t.thesis!.template} · ${t.thesis!.version}`}>
                <div className="flex items-center gap-2">
                  <span className={`shrink-0 rounded px-1.5 py-0.5 ${chip.className}`}>{chip.label}</span>
                  <span className="text-zinc-500">{lines.setup}</span>
                </div>
                <div className="text-zinc-300">{lines.because}</div>
                <div className="text-zinc-400">{lines.working}</div>
                {lines.fired.map((x, i) => <div key={`f${i}`} className={broken ? 'text-red-300' : 'text-amber-300'}>● {x}</div>)}
                {lines.wrong.map((x, i) => <div key={`w${i}`} className="text-zinc-500">Wrong if: {x}</div>)}
                {lines.recorded.length > 0 && (
                  <div className="text-zinc-600" title="Shown, not acted on: on this setup's history, leaving on these did not beat holding to the plan">
                    Recorded only: {lines.recorded.join(' · ')}
                  </div>
                )}
              </div>
            )}
          </li>
          );
        })}
      </ul>
      {msg && <div className="mt-1 text-zinc-400">{msg}</div>}
    </div>
  );
}
