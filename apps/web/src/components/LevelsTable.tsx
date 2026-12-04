import type { Level } from '../api/types';
import { levelColor } from '../chart/bars';
import { age } from './format';

interface Props {
  levels: Level[];
  asOf: number | null;
  stale: boolean;
  pxRef: string | null;
  now: number;
  error: string | null;
}

export function LevelsTable({ levels, asOf, stale, pxRef, now, error }: Props) {
  const rows = [...levels].sort((a, b) => Number(b.price) - Number(a.price)); // top of book at the top
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-zinc-800 px-3 py-1.5 text-xs text-zinc-400">
        <span className="font-semibold text-zinc-200">Levels</span>
        {pxRef && <span className="num">px_ref {pxRef}</span>}
        {asOf !== null && <span className="num">as of {age(now - asOf)} ago</span>}
        {stale && <span className="rounded bg-amber-950 px-1 text-amber-300">STALE</span>}
      </div>
      {error && <div className="px-3 py-2 text-xs text-red-400">{error}</div>}
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="num w-full text-xs">
          <thead className="sticky top-0 bg-zinc-950 text-zinc-500">
            <tr className="text-left">
              <th className="px-3 py-1 font-normal">id</th>
              <th className="px-2 py-1 font-normal">kind</th>
              <th className="px-2 py-1 text-right font-normal">price</th>
              <th className="px-2 py-1 text-right font-normal">dist</th>
              <th className="px-2 py-1 font-normal">tf</th>
              <th className="px-3 py-1 text-right font-normal">touches</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.id} className="border-t border-zinc-900">
                <td className="px-3 py-1 font-mono">{l.id}</td>
                <td className="px-2 py-1" style={{ color: levelColor(l.kind) }}>
                  {l.kind}
                </td>
                <td className="px-2 py-1 text-right font-mono">{l.price}</td>
                <td className={`px-2 py-1 text-right ${l.distPct >= 0 ? 'text-red-300' : 'text-emerald-300'}`}>
                  {l.distPct >= 0 ? '+' : ''}
                  {l.distPct.toFixed(2)}%
                </td>
                <td className="px-2 py-1">{l.tf}</td>
                <td className="px-3 py-1 text-right">{l.touches}</td>
              </tr>
            ))}
            {rows.length === 0 && !error && (
              <tr>
                <td colSpan={6} className="px-3 py-2 text-zinc-500">
                  no levels
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
