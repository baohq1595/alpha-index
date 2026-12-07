import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { LedgerFamily } from '../api/types';
import { checkValue, GATE_WORDS, KILL_WORDS, STATUS_WORDS } from './ledgerWords';

const r = (x: number | null, dp = 2) => (x === null ? '—' : `${x >= 0 ? '+' : ''}${x.toFixed(dp)}`);

function FamilyRow({ f, onChanged }: { f: LedgerFamily; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const s = f.stats;
  const checks = s?.detail.gate?.checks ?? [];
  const startPaper = async () => {
    const reason = window.prompt(`Start paper trading ${f.version}? Give a reason for the log:`, 'start paper sample');
    if (!reason) return;
    try {
      await api.setFamilyStatus(f.version, 'paper', reason);
      onChanged();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <>
      <tr className="cursor-pointer border-t border-zinc-800 hover:bg-zinc-900/60" onClick={() => setOpen((v) => !v)}>
        <td className="px-3 py-2">
          <div className="font-medium text-zinc-100">{f.version}</div>
          <div className="text-[11px] text-zinc-500">{f.universe} · {f.nTrials} variant{f.nTrials === 1 ? '' : 's'} tried</div>
        </td>
        <td className="px-2 py-2 text-zinc-300">{STATUS_WORDS[f.status]}</td>
        <td className="num px-2 py-2 text-right">{s?.n ?? 0}</td>
        <td className={`num px-2 py-2 text-right ${s?.meanR == null ? '' : s.meanR >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>{r(s?.meanR ?? null)} R</td>
        <td className="num px-2 py-2 text-right text-zinc-400">{s ? `${r(s.ciLow)} to ${r(s.ciHigh)}` : '—'}</td>
        <td className="px-2 py-2">
          {s ? (
            s.gatePass ? <span className="rounded bg-emerald-950 px-1.5 text-emerald-300">passed</span>
              : <span className="text-zinc-400">{checks.filter((c) => c.pass).length} of {checks.length} checks</span>
          ) : <span className="text-zinc-600">no trades yet</span>}
        </td>
        <td className="px-3 py-2">{s?.killFlag ? <span className="text-amber-300">{KILL_WORDS[s.killFlag]}</span> : <span className="text-zinc-600">—</span>}</td>
      </tr>
      {open && (
        <tr className="bg-zinc-900/40">
          <td colSpan={7} className="px-6 py-3 text-xs">
            {s ? (
              <>
                <div className="mb-2 text-zinc-400">
                  {s.n} closed trades · win rate {s.winRate === null ? '—' : `${Math.round(s.winRate * 100)}%`} · median {r(s.medianR)} R · at double costs {r(s.meanR2xCost)} R · as of {new Date(s.asOfDay).toISOString().slice(0, 10)}
                </div>
                <div className="mb-1 font-semibold text-zinc-300">Promotion gate: every line must pass before real money</div>
                <ul className="space-y-0.5">
                  {checks.map((c) => (
                    <li key={c.name} className="flex gap-2">
                      <span className={c.pass ? 'text-emerald-400' : 'text-red-400'}>{c.pass ? '✓' : '✗'}</span>
                      <span className="text-zinc-300">{GATE_WORDS[c.name]}</span>
                      <span className="num text-zinc-500">({checkValue(c)})</span>
                    </li>
                  ))}
                </ul>
                {s.detail.kill?.reasons.length ? <div className="mt-2 text-amber-300">Why the warning: {s.detail.kill.reasons.join('; ')}</div> : null}
                {f.venues.length > 0 && (
                  <>
                    <div className="mb-1 mt-3 font-semibold text-zinc-300">By venue: a strategy goes live on a venue only when the gate passes on that venue's trades</div>
                    <table className="text-xs">
                      <tbody>
                        {f.venues.map((v) => {
                          const vc = v.detail.gate?.checks ?? [];
                          return (
                            <tr key={v.venue}>
                              <td className="pr-4 text-zinc-300">{v.venue}</td>
                              <td className="num pr-4 text-right">{v.n} trades</td>
                              <td className={`num pr-4 text-right ${v.meanR == null ? '' : v.meanR >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>{r(v.meanR)} R</td>
                              <td className="num pr-4 text-zinc-400">{r(v.ciLow)} to {r(v.ciHigh)}</td>
                              <td>{v.gatePass ? <span className="rounded bg-emerald-950 px-1.5 text-emerald-300">passed</span> : <span className="text-zinc-400">{vc.filter((c) => c.pass).length} of {vc.length} checks</span>}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </>
                )}
              </>
            ) : <div className="text-zinc-500">No closed trades in this database yet. Paper trades appear here after the daily ledger run (07:10 GMT+7).</div>}
            {f.status === 'research' && (
              <button onClick={(e) => { e.stopPropagation(); void startPaper(); }} className="mt-3 rounded border border-sky-700 px-2 py-1 text-sky-300 hover:bg-sky-950">
                Start paper trading
              </button>
            )}
            {err && <div className="mt-2 text-red-400">{err}</div>}
          </td>
        </tr>
      )}
    </>
  );
}

export function LedgerView() {
  const [families, setFamilies] = useState<LedgerFamily[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [epoch, setEpoch] = useState(0);
  useEffect(() => {
    const ac = new AbortController();
    api.ledger(ac.signal).then((r) => { setFamilies(r.families); setError(null); }).catch((e: unknown) => {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setError(e instanceof Error ? e.message : String(e));
    });
    return () => ac.abort();
  }, [epoch]);
  return (
    <div className="h-full overflow-auto p-4">
      <h2 className="text-base font-semibold text-zinc-100">Strategy scorecard</h2>
      <p className="mb-3 max-w-3xl text-xs text-zinc-500">
        Every strategy's closed trades, scored after fees, slippage and funding, in R (1 R = the amount risked on a trade).
        The 95% range is where the true average probably sits. A strategy goes live only when it passes every gate check.
        Click a row for the details.
      </p>
      {error && <div className="mb-2 text-xs text-red-400">{error}</div>}
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-zinc-500">
          <tr>
            <th className="px-3 py-1 font-normal">Strategy</th>
            <th className="px-2 py-1 font-normal">Status</th>
            <th className="px-2 py-1 text-right font-normal">Trades</th>
            <th className="px-2 py-1 text-right font-normal">Average result</th>
            <th className="px-2 py-1 text-right font-normal">95% range</th>
            <th className="px-2 py-1 font-normal">Gate</th>
            <th className="px-3 py-1 font-normal">Warning</th>
          </tr>
        </thead>
        <tbody>
          {(families ?? []).map((f) => <FamilyRow key={f.version} f={f} onChanged={() => setEpoch((e) => e + 1)} />)}
          {families?.length === 0 && <tr><td colSpan={7} className="px-3 py-2 text-zinc-500">No strategies registered.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
