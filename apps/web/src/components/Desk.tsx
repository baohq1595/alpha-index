import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/client';
import { readStored, writeStored } from '../api/storage';
import { TIMEFRAMES, type Health, type SnapshotResponse, type Timeframe, type UniverseResponse } from '../api/types';
import { labelGap, TF_MS, toChartBar, toEventMarkers, toLevelLines } from '../chart/bars';
import { CHART_LIB, ChartView, type ChartTick } from '../chart/ChartView';
import type { ChartBar } from '../chart/types';
import { useStream } from '../stream/useStream';
import { ictClock } from './format';
import { formatPrice, priceDecimals } from '../chart/names';
import { HealthStrip } from './HealthStrip';
import { ChatDock } from './ChatDock';
import { LevelsTable } from './LevelsTable';
import { LedgerView } from './LedgerView';
import { TestnetView } from './TestnetView';

const HISTORY_BARS = 500;
const HEALTH_POLL_MS = 10_000;
const SNAPSHOT_POLL_MS = 60_000;

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

/** Run `fn` now and every `ms` while mounted; aborts the in-flight call on change/unmount. */
function usePoll(fn: (signal: AbortSignal) => Promise<void>, ms: number, deps: unknown[]) {
  useEffect(() => {
    const ac = new AbortController();
    void fn(ac.signal);
    const t = ms > 0 ? setInterval(() => void fn(ac.signal), ms) : undefined;
    return () => {
      ac.abort();
      clearInterval(t);
    };
  }, deps);
}

export function Desk({ onLogout }: { onLogout: () => void }) {
  const [universe, setUniverse] = useState<UniverseResponse['universes']>([]);
  const [instrument, setInstrument] = useState<string>(() => readStored('alpha.instrument') ?? '');
  const [tf, setTf] = useState<Timeframe>(() => {
    const s = readStored('alpha.tf');
    return (TIMEFRAMES as readonly string[]).includes(s ?? '') ? (s as Timeframe) : '1h';
  });
  const [health, setHealth] = useState<Health | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [venueLive, setVenueLive] = useState<Record<string, boolean>>({});
  // Fetched data is tagged with the market it belongs to, so a switch never shows old data under the new name.
  const [series, setSeries] = useState<{ key: string; bars: ChartBar[] } | null>(null);
  const [barsError, setBarsError] = useState<string | null>(null);
  const [snapState, setSnapState] = useState<{ instrument: string; snapshot: SnapshotResponse['snapshot']; overlay: SnapshotResponse['overlay']; refs?: SnapshotResponse['refs'] } | null>(null);
  const [snapError, setSnapError] = useState<string | null>(null);
  const [tick, setTick] = useState<ChartTick | null>(null);
  const [lastPrice, setLastPrice] = useState<string | null>(null);
  const [epoch, setEpoch] = useState(0); // bumped on stream re-hello: refetch to fill the gap
  const [now, setNow] = useState(() => Date.now());
  const [page, setPage] = useState<'desk' | 'ledger' | 'testnet'>('desk');

  useEffect(() => writeStored('alpha.instrument', instrument || null), [instrument]);
  useEffect(() => writeStored('alpha.tf', tf), [tf]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Universe -> instrument picker
  usePoll(
    async (signal) => {
      try {
        const u = await api.universe(signal);
        setUniverse(u.universes);
        const all = u.universes.flatMap((x) => x.members.map((m) => m.instrument));
        setInstrument((cur) => (cur && all.includes(cur) ? cur : (all[0] ?? '')));
      } catch (e) {
        if (!isAbort(e)) setBarsError(`universe: ${errMsg(e)}`);
      }
    },
    0,
    [],
  );

  usePoll(
    async (signal) => {
      try {
        setHealth(await api.health(signal));
        setVenueLive({}); // the poll is authoritative at this moment; stream status layers on top
        setHealthError(null);
      } catch (e) {
        if (!isAbort(e)) setHealthError(errMsg(e));
      }
    },
    HEALTH_POLL_MS,
    [],
  );

  // Candles for the chart
  usePoll(
    async (signal) => {
      if (!instrument) return;
      try {
        const to = Date.now();
        const res = await api.candles(instrument, tf, { from: to - HISTORY_BARS * TF_MS[tf], to }, signal);
        setSeries({ key: `${instrument}|${tf}`, bars: res.candles.map(toChartBar).sort((a, b) => a.time - b.time) });
        setBarsError(null);
      } catch (e) {
        if (!isAbort(e)) setBarsError(`candles: ${errMsg(e)}`);
      }
    },
    0,
    [instrument, tf, epoch],
  );

  // Snapshot (levels)
  usePoll(
    async (signal) => {
      if (!instrument) return;
      try {
        const res = await api.snapshot(instrument, signal);
        setSnapState({ instrument, snapshot: res.snapshot, overlay: res.overlay, refs: res.refs });
        setSnapError(null);
      } catch (e) {
        if (!isAbort(e)) setSnapError(`snapshot: ${errMsg(e)}`);
      }
    },
    SNAPSHOT_POLL_MS,
    [instrument, epoch],
  );

  useEffect(() => {
    setTick(null);
    setLastPrice(null);
  }, [instrument]);
  const bars = series?.key === `${instrument}|${tf}` ? series.bars : null;
  const snap = snapState?.instrument === instrument ? snapState.snapshot : null;

  const instrumentRef = useRef(instrument);
  instrumentRef.current = instrument;
  const hellos = useRef(0);
  const stream = useStream(true, {
    price: (batch) => {
      for (const p of batch) {
        if (p.instrument !== instrumentRef.current) continue;
        setLastPrice(p.price);
        setTick({ price: Number(p.price), ts: p.ts });
      }
    },
    status: (s) => setVenueLive((v) => ({ ...v, [s.venue]: s.connected })),
    hello: () => {
      if (hellos.current++ > 0) setEpoch((e) => e + 1);
    },
  });

  const levelItems = useMemo(() => snap?.levels.items ?? [], [snap]);
  // The chart draws the levels and events the plan view prints (the server's overlay), in plain words; levels close
  // together share one label so nothing prints on top of each other. The table lists every level around the price.
  const overlay = snapState?.instrument === instrument ? snapState.overlay : null;
  const gap = useMemo(() => labelGap(bars), [bars]);
  const levels = useMemo(() => toLevelLines(overlay?.levels ?? [], gap), [overlay, gap]);
  const markers = useMemo(() => toEventMarkers(overlay?.events ?? [], TF_MS[tf]), [overlay, tf]);
  const onChart = useMemo(() => new Set((overlay?.levels ?? []).map((l) => l.id)), [overlay]);

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b border-zinc-800 px-3 py-2">
        <span className="font-semibold">Alpha Index</span>
        <div className="flex overflow-hidden rounded border border-zinc-700">
          {(['desk', 'ledger', 'testnet'] as const).map((p) => (
            <button key={p} onClick={() => setPage(p)} className={`px-2 py-1 text-sm ${p === page ? 'bg-zinc-700 text-white' : 'bg-zinc-900 text-zinc-400 hover:bg-zinc-800'}`}>
              {p === 'desk' ? 'Chart' : p === 'ledger' ? 'Scorecard' : 'Testnet'}
            </button>
          ))}
        </div>
        <select
          value={instrument}
          onChange={(e) => setInstrument(e.target.value)}
          className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm"
        >
          {universe.map((u) => (
            <optgroup key={u.name} label={u.name}>
              {u.members.map((m) => (
                <option key={`${u.name}/${m.instrument}`} value={m.instrument}>
                  {m.instrument}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <div className="flex overflow-hidden rounded border border-zinc-700">
          {TIMEFRAMES.map((t) => (
            <button
              key={t}
              onClick={() => setTf(t)}
              className={`px-2 py-1 text-sm ${t === tf ? 'bg-sky-700 text-white' : 'bg-zinc-900 text-zinc-400 hover:bg-zinc-800'}`}
            >
              {t}
            </button>
          ))}
        </div>
        <span className="num font-mono text-sm">{lastPrice ?? snap?.pxRef ? formatPrice((lastPrice ?? snap?.pxRef)!, priceDecimals(levelItems.map((l) => l.price))) : ''}</span>
        <span className="ml-auto text-xs text-zinc-500">
          {ictClock(now)} · chart: {CHART_LIB}
        </span>
        <button onClick={onLogout} className="rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-400 hover:bg-zinc-800">
          Log out
        </button>
      </header>
      <HealthStrip health={health} healthError={healthError} venueLive={venueLive} stream={stream} />
      {page === 'ledger' && <main className="min-h-0 flex-1"><LedgerView /></main>}
      {page === 'testnet' && <main className="min-h-0 flex-1"><TestnetView /></main>}
      <main className={`min-h-0 flex-1 ${page === 'desk' ? 'flex' : 'hidden'}`}>
        <section className="relative min-w-0 flex-1">
          {instrument ? (
            <ChartView instrument={instrument} tfMs={TF_MS[tf]} bars={bars} levels={levels} markers={markers} tick={tick} />
          ) : (
            <div className="p-4 text-sm text-zinc-500">No instrument in the universe.</div>
          )}
          {barsError && <div className="absolute bottom-2 left-2 rounded bg-red-950 px-2 py-1 text-xs text-red-300">{barsError}</div>}
        </section>
        <aside className="flex w-96 shrink-0 flex-col border-l border-zinc-800">
          <div className="min-h-0 flex-1 overflow-y-auto">
          <LevelsTable
            levels={levelItems}
            asOf={snap?.levels.asOf ?? null}
            stale={snap?.levels.stale ?? false}
            pxRef={snap?.pxRef ?? null}
            onChart={onChart}
            refs={snapState?.instrument === instrument ? snapState.refs : undefined}
            now={now}
            error={snapError}
          />
          </div>
          <div className="h-1/2 min-h-0">
            <ChatDock instrument={instrument} />
          </div>
        </aside>
      </main>
    </div>
  );
}
