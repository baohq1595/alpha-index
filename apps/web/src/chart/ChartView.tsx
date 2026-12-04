import { useEffect, useRef, useState } from 'react';
import type { ChartAdapter, ChartAdapterFactory, ChartBar, ChartLib, EventMarker, LevelLine } from './types';

// The chart library is picked at build time with VITE_CHART ('vela' | 'lightweight').
// Each adapter is a lazy chunk, so only the chosen library is downloaded.
export const CHART_LIB: ChartLib = import.meta.env.VITE_CHART === 'lightweight' ? 'lightweight' : 'vela';

const loaders: Record<ChartLib, () => Promise<ChartAdapterFactory>> = {
  vela: async () => {
    const { VelaAdapter } = await import('./velaAdapter');
    return (el) => new VelaAdapter(el);
  },
  lightweight: async () => {
    const { LightweightAdapter } = await import('./lightweightAdapter');
    return (el) => new LightweightAdapter(el);
  },
};

export interface ChartTick {
  price: number;
  ts: number;
}

interface Props {
  instrument: string;
  tfMs: number;
  bars: ChartBar[] | null;
  levels: LevelLine[];
  markers: EventMarker[];
  tick: ChartTick | null;
}

export function ChartView({ instrument, tfMs, bars, levels, markers, tick }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [adapter, setAdapter] = useState<ChartAdapter | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    let made: ChartAdapter | null = null;
    loaders[CHART_LIB]()
      .then((factory) => {
        if (!live || !box.current) return;
        made = factory(box.current);
        setAdapter(made);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
      made?.destroy();
      setAdapter(null);
    };
  }, []);

  useEffect(() => {
    if (!adapter || !bars) return;
    adapter.setCandles(instrument, tfMs, bars).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [adapter, instrument, tfMs, bars]);

  useEffect(() => {
    adapter?.setLevels(levels);
  }, [adapter, levels]);

  useEffect(() => {
    adapter?.setMarkers(markers);
  }, [adapter, markers]);

  useEffect(() => {
    if (adapter && tick) adapter.updatePrice(tick.price, tick.ts);
  }, [adapter, tick]);

  return (
    <div className="relative h-full w-full">
      <div ref={box} className="absolute inset-0" data-chart-lib={CHART_LIB} />
      {error && <div className="absolute left-2 top-2 rounded bg-red-950 px-2 py-1 text-xs text-red-300">chart: {error}</div>}
    </div>
  );
}
