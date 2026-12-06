import { useEffect, useRef, useState } from 'react';
import type { Level } from '../api/types';
import { levelColor, levelSide } from '../chart/bars';
import { formatPrice, levelAbout, levelName, priceDecimals, tfName } from '../chart/names';
import { age } from './format';
import { ladder, type Row } from './ladder';

interface Props {
  levels: Level[];
  asOf: number | null;
  stale: boolean;
  pxRef: string | null;
  /** ids the chart draws (the plan view's levels) */
  onChart: Set<string>;
  /** full id -> the short ref the render and the copilot print (render 7) */
  refs?: Record<string, string>;
  now: number;
  error: string | null;
}

function LevelRow({ row, onChart, refs }: { row: Row; onChart: Set<string>; refs?: Record<string, string> }) {
  const lead = row.items[0]!;
  const drawn = row.items.some((l) => onChart.has(l.id));
  const tested = Math.max(...row.items.map((l) => l.touches));
  // a floor the price has fallen through now sits above it (and a broken ceiling below): say so, the colour alone misleads
  const side = levelSide(lead.kind);
  const broken = (side === 'sup' && row.distPct >= 0) || (side === 'res' && row.distPct < 0);
  const tip = row.items.map((l) => `${levelName(l.kind)} (${tfName(l.tf)}): ${levelAbout(l.kind)} [${refs?.[l.id] ?? l.id}]`).join('\n');
  return (
    <tr className="border-t border-zinc-900 hover:bg-zinc-900/60" title={tip}>
      <td className="py-1.5 pl-3 pr-1 align-top">
        <span className={`inline-block h-1.5 w-1.5 rounded-full ${drawn ? '' : 'opacity-0'}`} style={{ background: levelColor(lead.kind) }} />
      </td>
      <td className="py-1.5 pr-2">
        <div style={{ color: levelColor(lead.kind) }}>{row.items.map((l) => levelName(l.kind)).filter((n, k, a) => a.indexOf(n) === k).join(' · ')}</div>
        <div className="text-[11px] text-zinc-500">
          {[...new Set(row.items.map((l) => tfName(l.tf)))].join(', ')}
          {tested > 1 && ` · tested ${tested}×`}
          {broken && ` · broken, now ${row.distPct >= 0 ? 'above' : 'below'}`}
        </div>
      </td>
      <td className="num py-1.5 pr-2 text-right font-mono text-zinc-200">{formatPrice(row.price)}</td>
      <td className={`num py-1.5 pr-3 text-right ${row.distPct >= 0 ? 'text-red-300' : 'text-emerald-300'}`}>
        {row.distPct >= 0 ? '+' : '−'}
        {Math.abs(row.distPct).toFixed(1)}%
      </td>
    </tr>
  );
}

export function LevelsTable({ levels, asOf, stale, pxRef, onChart, refs, now, error }: Props) {
  const [all, setAll] = useState(false);
  const priceRow = useRef<HTMLTableRowElement>(null);
  // expanding adds far levels above the price: keep the price row in view
  useEffect(() => { priceRow.current?.scrollIntoView({ block: 'center' }); }, [all]);
  const { above, below, hidden } = ladder(levels, all);
  const dp = priceDecimals(levels.map((l) => l.price));
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-zinc-800 px-3 py-2">
        <div className="flex items-center gap-2 text-xs text-zinc-400">
          <span className="text-sm font-semibold text-zinc-200">Key price levels</span>
          {asOf !== null && <span className="num">updated {age(now - asOf)} ago</span>}
          {stale && <span className="rounded bg-amber-950 px-1 text-amber-300">out of date</span>}
        </div>
        <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-zinc-500">
          <span><span className="text-red-400">●</span> resistance: sellers above</span>
          <span><span className="text-emerald-400">●</span> support: buyers below</span>
          <span><span className="text-amber-400">●</span> gaps, volume, opens</span>
        </div>
        <div className="mt-0.5 text-[11px] text-zinc-600">Dot = drawn on the chart. Hover a row for what it means.</div>
      </div>
      {error && <div className="px-3 py-2 text-xs text-red-400">{error}</div>}
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full text-xs">
          <tbody>
            {above.length > 0 && (
              <tr><td colSpan={4} className="px-3 pb-1 pt-2 text-[11px] uppercase tracking-wide text-zinc-500">Above the price</td></tr>
            )}
            {above.map((r) => <LevelRow key={r.items[0]!.id} row={r} onChart={onChart} refs={refs} />)}
            {pxRef && (
              <tr ref={priceRow} className="bg-sky-950/60">
                <td colSpan={2} className="px-3 py-1.5 font-semibold text-sky-200">Price now</td>
                <td className="num py-1.5 pr-2 text-right font-mono font-semibold text-sky-100">{formatPrice(pxRef, dp)}</td>
                <td className="pr-3" />
              </tr>
            )}
            {below.length > 0 && (
              <tr><td colSpan={4} className="px-3 pb-1 pt-2 text-[11px] uppercase tracking-wide text-zinc-500">Below the price</td></tr>
            )}
            {below.map((r) => <LevelRow key={r.items[0]!.id} row={r} onChart={onChart} refs={refs} />)}
            {levels.length === 0 && !error && (
              <tr><td colSpan={4} className="px-3 py-2 text-zinc-500">No levels yet.</td></tr>
            )}
          </tbody>
        </table>
        {(hidden > 0 || all) && (
          <button onClick={() => setAll((v) => !v)} className="m-3 text-xs text-sky-400 hover:text-sky-300">
            {all ? 'Show only the nearest levels' : `Show all levels (${hidden} more, further away)`}
          </button>
        )}
      </div>
    </div>
  );
}
