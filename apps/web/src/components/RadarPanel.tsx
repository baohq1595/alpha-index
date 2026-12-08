// The radar list (left panel of the desk): coins in the market-cap band with unusual trading activity at the last 1h
// close, sorted by long potential (most first; the chip's tooltip lists every point). A row is attention, not a trade
// idea: Status says whether a paper or promoted family has a setup (Candidate), a rule
// blocks it, or it is only on the Watch list. Click a row to load its chart and the "Why it's on the radar" facts.
import type { RadarResponse, RadarRow } from '../api/types';
import { LABEL_CLASS, LABEL_HELP, potentialTitle, runAge, signedPct, statusClass, statusText, symbolOf, TIER, timeHm, usdShort, x1 } from './radarFormat';

interface Props {
  data: RadarResponse | null;
  error: string | null;
  selected: string;
  onSelect: (row: RadarRow) => void;
  onHide: () => void;
}


export function RadarPanel({ data, error, selected, onSelect, onHide }: Props) {
  const v = data?.venues[0];
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-zinc-800 px-2 py-1.5 text-sm">
        <b className="text-zinc-200">Radar</b>
        <span className="text-xs text-zinc-500" title="Market cap from Binance's own circulating supply x price. Trading data only, no social media.">
          market cap {usdShort(data?.band.enterLo)}–{usdShort(data?.band.enterHi)}
          {v ? ` · ${v.band} in band` : ''}
          {v?.closeTime ? ` · close ${timeHm(v.closeTime + 1)}` : ''}
        </span>
        <button onClick={onHide} title="Hide the radar" className="ml-auto rounded border border-zinc-700 px-1.5 text-xs text-zinc-400 hover:bg-zinc-800">◂</button>
      </div>
      {error && <div className="m-2 rounded bg-red-950 px-2 py-1 text-xs text-red-300">{error}</div>}
      {data && !data.enabled && <div className="p-3 text-xs text-zinc-500">The radar is off on this server (RADAR=false or no analysis worker).</div>}
      {data?.enabled && !v?.closeTime && (
        <div className="p-3 text-xs text-zinc-500">
          No radar close yet. The band is built from today's market caps, then each 1h close adds a row per coin. The first run starts about a minute after the server starts and takes a few minutes.
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {v?.rows.map((r) => (
          <button
            key={r.instrument}
            onClick={() => onSelect(r)}
            className={`block w-full border-b border-zinc-900 px-2 py-1.5 text-left text-xs hover:bg-zinc-900 ${r.instrument === selected ? 'bg-zinc-800/80' : ''}`}
          >
            <div className="flex items-center gap-1.5">
              <span className="w-5 shrink-0 text-right text-zinc-500">{r.rank ?? ''}</span>
              <span className="font-mono text-zinc-100">{symbolOf(r.instrument)}</span>
              {r.label && (
                <span title={LABEL_HELP[r.label]} className={`rounded border px-1 text-[10px] ${LABEL_CLASS[r.label] ?? LABEL_CLASS.unusual_volume}`}>
                  {r.labelName}
                </span>
              )}
              <span className="ml-auto num font-mono text-zinc-400" title="Volume of the last 1h bar vs the median of the same hour over 20 days">{x1(r.rvolTod)}</span>
              {r.potential && (
                <span title={potentialTitle(r.potential)} className={`num w-[4.5rem] shrink-0 rounded border px-1 text-center font-mono text-[10px] ${TIER[r.potential.tier].cls}`}>
                  {TIER[r.potential.tier].name} {r.potential.score > 0 ? '+' : ''}{r.potential.score}
                </span>
              )}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 whitespace-nowrap pl-6 text-[11px] text-zinc-500">
              <span
                title="how long the attention has lasted (hot hours, short quiet gaps allowed) and the price change since it started"
                className={r.runBars !== null && r.runBars > 0 && r.runBars <= 2 ? 'text-emerald-300' : r.runBars !== null && r.runBars >= 12 ? 'text-amber-300' : ''}
              >
                {runAge(r.runBars)}{r.runBars ? ` ${signedPct(r.runChgPct)}` : ''}
              </span>
              <span title="trades vs usual">tr {x1(r.tradesX)}</span>
              <span title="coin open interest change, 24 h">OI {signedPct(r.oiChgPct24h)}</span>
              <span title="price change of the bar">{signedPct(r.chgPct, 1)}</span>
              <span title="market cap · 24h volume">{usdShort(r.mcapUsd)}·{usdShort(r.vol24hUsd)}</span>
            </div>
            <div className={`pl-6 text-[11px] ${statusClass(r.status)}`}>{statusText(r.status)}</div>
            {r.potential && r.potential.reasons.length > 0 && (
              <div className="truncate pl-6 text-[11px] text-zinc-500" title={potentialTitle(r.potential)}>
                {r.potential.reasons.slice(0, 2).map((x) => `${x.pts > 0 ? '+' : ''}${x.pts} ${x.text}`).join(' · ')}
              </div>
            )}
          </button>
        ))}
        {v && v.rows.length === 0 && v.closeTime && <div className="p-3 text-xs text-zinc-500">Nothing unusual at this close.</div>}
      </div>
      <div className="border-t border-zinc-800 px-2 py-1 text-[10px] text-zinc-600">
        {data ? `${data.featuresVersion} · ${data.labelsVersion}${data.potentialVersion ? ` · ${data.potentialVersion} (untested)` : ''}` : ''} · sorted by long potential · attention is risk, not an edge
      </div>
    </div>
  );
}
