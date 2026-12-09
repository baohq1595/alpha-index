import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '../api/client';
import { readStored, writeStored } from '../api/storage';
import { TIMEFRAMES, type DeskSummary, type Health, type InboxMessage, type RadarResponse, type SnapshotResponse, type Timeframe, type UniverseResponse } from '../api/types';
import { labelGap, TF_MS, toEventMarkers, toLevelLines, toPatternMarkers, withForming } from '../chart/bars';
import { CHART_LIB, ChartView, type ChartTick } from '../chart/ChartView';
import type { ChartBar, LevelLine } from '../chart/types';
import { useStream } from '../stream/useStream';
import { ictClock } from './format';
import { formatPrice, priceDecimals } from '../chart/names';
import { HealthStrip } from './HealthStrip';
import { ChatDock } from './ChatDock';
import { LevelsTable } from './LevelsTable';
import { LedgerView } from './LedgerView';
import { TestnetView } from './TestnetView';
import { InboxView } from './InboxView';
import { JournalView } from './JournalView';
import { OpenTrades } from './OpenTrades';
import { tradeTabLabel } from './fadeFormat';
import { TradeTicket } from './TradeTicket';
import { RadarPanel } from './RadarPanel';
import { RadarFacts } from './RadarFacts';

const HISTORY_BARS = 500;
const HEALTH_POLL_MS = 10_000;
const SNAPSHOT_POLL_MS = 60_000;
/** The chart re-reads its bars this often: new closed bars, and the forming bar as the venue has it. */
const CANDLE_POLL_MS = 60_000;
const DESK_POLL_MS = 5_000;
const RADAR_POLL_MS = 60_000;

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
  const [page, setPage] = useState<'desk' | 'inbox' | 'journal' | 'ledger' | 'testnet'>('desk');
  const [side, setSide] = useState<'trade' | 'levels' | 'radar'>(() => {
    const s = readStored('alpha.aside');
    return s === 'levels' || s === 'radar' ? s : 'trade';
  });
  // the attention radar: a left panel on the chart page; a row loads its chart and the "Why" facts on the right
  const [radar, setRadar] = useState<RadarResponse | null>(null);
  const [radarErr, setRadarErr] = useState<string | null>(null);
  const [radarOpen, setRadarOpen] = useState(() => readStored('alpha.radar') !== 'closed');
  const [radarEpoch, setRadarEpoch] = useState(0);
  const [radarTicket, setRadarTicket] = useState<{ instrument: string; origin: string; nonce: number } | null>(null);
  // the trading desk: open trades and the venue it trades; `none` when the server runs without one
  const [deskSum, setDeskSum] = useState<DeskSummary | 'none' | null>(null);
  const [deskEpoch, setDeskEpoch] = useState(0);
  // the copilot dock folds to a bar so the ticket has room; the choice is remembered
  const [chatOpen, setChatOpen] = useState(() => readStored('alpha.chat') !== 'closed');
  const [ticketLines, setTicketLines] = useState<LevelLine[]>([]);
  const onTicketLines = useCallback((l: LevelLine[]) => setTicketLines(l), []);

  useEffect(() => writeStored('alpha.instrument', instrument || null), [instrument]);
  useEffect(() => writeStored('alpha.tf', tf), [tf]);
  useEffect(() => writeStored('alpha.aside', side), [side]);
  useEffect(() => writeStored('alpha.chat', chatOpen ? 'open' : 'closed'), [chatOpen]);
  useEffect(() => writeStored('alpha.radar', radarOpen ? 'open' : 'closed'), [radarOpen]);

  // the web inbox: every message the desk sends the owner (what Telegram shows); new ones arrive over the stream
  const [inbox, setInbox] = useState<InboxMessage[]>([]);
  const [inboxMore, setInboxMore] = useState(false);
  const [inboxSeen, setInboxSeen] = useState(() => Number(readStored('alpha.inboxSeen') ?? 0));
  const addInbox = useCallback((rows: InboxMessage[]) => setInbox((cur) => {
    const byId = new Map(cur.map((m) => [m.id, m]));
    for (const r of rows) byId.set(r.id, r);
    return [...byId.values()].sort((a, b) => b.id - a.id);
  }), []);
  useEffect(() => {
    const ac = new AbortController();
    api.inbox(50, undefined, ac.signal).then((r) => { addInbox(r.messages); setInboxMore(r.messages.length === 50); }).catch(() => undefined);
    return () => ac.abort();
  }, [addInbox, epoch]);
  const oldestInbox = inbox.at(-1)?.id;
  const loadOlderInbox = useCallback(() => {
    api.inbox(50, oldestInbox).then((r) => { addInbox(r.messages); setInboxMore(r.messages.length === 50); }).catch(() => undefined);
  }, [oldestInbox, addInbox]);
  const onInboxAnswer = useCallback((id: number, html: string) => setInbox((cur) => cur.map((m) => (m.id === id ? { ...m, answeredAt: m.answeredAt ?? Date.now(), answerHtml: html } : m))), []);
  const newestInbox = inbox[0]?.id ?? 0;
  useEffect(() => {
    if (page !== 'inbox' || newestInbox <= inboxSeen) return;
    setInboxSeen(newestInbox);
    writeStored('alpha.inboxSeen', String(newestInbox));
  }, [page, newestInbox, inboxSeen]);
  const inboxUnread = inbox.filter((m) => m.id > inboxSeen).length;
  const inboxWaiting = inbox.filter((m) => m.buttons.length > 0 && m.answeredAt === null).length;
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

  usePoll(
    async (signal) => {
      try {
        setDeskSum(await api.desk(signal));
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) setDeskSum('none');
      }
    },
    DESK_POLL_MS,
    [deskEpoch],
  );

  usePoll(
    async (signal) => {
      try {
        setRadar(await api.radar(signal));
        setRadarErr(null);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) setRadar(null);
        else if (!isAbort(e)) setRadarErr(`radar: ${errMsg(e)}`);
      }
    },
    RADAR_POLL_MS,
    [radarEpoch],
  );

  // Candles for the chart
  usePoll(
    async (signal) => {
      if (!instrument) return;
      try {
        const to = Date.now();
        const res = await api.candles(instrument, tf, { from: to - HISTORY_BARS * TF_MS[tf], to }, signal);
        setSeries({ key: `${instrument}|${tf}`, bars: withForming(res.candles, res.forming) });
        setBarsError(null);
      } catch (e) {
        if (!isAbort(e)) setBarsError(`candles: ${errMsg(e)}`);
      }
    },
    CANDLE_POLL_MS,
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
    inbox: (m) => addInbox([m]),
    inboxAnswer: (a) => onInboxAnswer(a.id, a.html),
    radar: () => setRadarEpoch((e) => e + 1),
  });

  const levelItems = useMemo(() => snap?.levels.items ?? [], [snap]);
  // The chart draws the levels and events the plan view prints (the server's overlay), in plain words; levels close
  // together share one label so nothing prints on top of each other. The table lists every level around the price.
  const overlay = snapState?.instrument === instrument ? snapState.overlay : null;
  const gap = useMemo(() => labelGap(bars), [bars]);
  const desk = deskSum && deskSum !== 'none' ? deskSum : null;
  // the browser tab says when a trade is fading, so it shows from another tab too
  const fadingCount = desk?.trades.filter((t) => t.fade?.status === 'fading').length ?? 0;
  useEffect(() => {
    document.title = fadingCount ? `(${fadingCount} fading) Alpha Index · Desk` : 'Alpha Index · Desk';
  }, [fadingCount]);
  // the chart also draws the ticket being written and the open trade's stop and targets on this symbol
  const levels = useMemo(() => {
    const open = desk?.trades.filter((t) => t.instrument === instrument) ?? [];
    const tradeLines: LevelLine[] = open.flatMap((t) => [
      ...(t.entry !== null ? [{ id: `${t.id}-en`, price: t.entry, label: `Open ${t.side} entry`, color: '#a1a1aa', plan: true }] : []),
      ...(t.stop !== null ? [{ id: `${t.id}-sl`, price: t.stop, label: 'Open stop', color: '#ef4444', plan: true }] : []),
      ...t.targets.map((x, i) => ({ id: `${t.id}-tp${i + 1}`, price: x, label: `Open TP${i + 1}`, color: '#10b981', plan: true })),
    ]);
    return [...toLevelLines(overlay?.levels ?? [], gap), ...tradeLines, ...ticketLines];
  }, [overlay, gap, desk, instrument, ticketLines]);
  const allInstruments = useMemo(() => universe.flatMap((u) => u.members.map((m) => m.instrument)), [universe]);
  // radar coins are not in the watch universe: list them in the picker too (and the one on screen, whatever it is)
  const radarInstruments = useMemo(() => {
    const inUniverse = new Set(allInstruments);
    const rows = (radar?.venues ?? []).flatMap((v) => v.rows.map((r) => r.instrument));
    return [...new Set([...rows, ...(instrument ? [instrument] : [])])].filter((i) => !inUniverse.has(i));
  }, [radar, allInstruments, instrument]);
  const livePrice = lastPrice !== null ? Number(lastPrice) : snap?.pxRef ? Number(snap.pxRef) : null;
  const markers = useMemo(
    () => [...toEventMarkers(overlay?.events ?? [], TF_MS[tf]), ...toPatternMarkers(overlay?.candles ?? [], TF_MS[tf], bars)].sort((a, b) => a.time - b.time),
    [overlay, tf, bars],
  );
  const onChart = useMemo(() => new Set((overlay?.levels ?? []).map((l) => l.id)), [overlay]);

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b border-zinc-800 px-3 py-2">
        <span className="font-semibold">Alpha Index</span>
        <div className="flex overflow-hidden rounded border border-zinc-700">
          {(['desk', 'inbox', 'journal', 'ledger', 'testnet'] as const).map((p) => (
            <button key={p} onClick={() => setPage(p)} className={`px-2 py-1 text-sm ${p === page ? 'bg-zinc-700 text-white' : 'bg-zinc-900 text-zinc-400 hover:bg-zinc-800'}`}>
              {p === 'desk' ? 'Chart' : p === 'inbox' ? 'Inbox' : p === 'journal' ? 'Journal' : p === 'ledger' ? 'Scorecard' : 'Testnet'}
              {p === 'inbox' && inboxWaiting > 0 && <span className="ml-1 rounded bg-amber-600 px-1 text-xs text-white" title="cards waiting for Approve / Reject">{inboxWaiting}</span>}
              {p === 'inbox' && inboxWaiting === 0 && inboxUnread > 0 && <span className="ml-1 rounded bg-sky-700 px-1 text-xs text-white" title="new messages">{inboxUnread}</span>}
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
          {radarInstruments.length > 0 && (
            <optgroup label="radar">
              {radarInstruments.map((i) => <option key={`radar/${i}`} value={i}>{i}</option>)}
            </optgroup>
          )}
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
      {page === 'inbox' && <main className="min-h-0 flex-1"><InboxView messages={inbox} hasMore={inboxMore} onMore={loadOlderInbox} onAnswered={onInboxAnswer} /></main>}
      {page === 'journal' && <main className="min-h-0 flex-1"><JournalView onSelect={(i) => { setInstrument(i); setPage('desk'); }} /></main>}
      {page === 'ledger' && <main className="min-h-0 flex-1"><LedgerView /></main>}
      {page === 'testnet' && <main className="min-h-0 flex-1"><TestnetView /></main>}
      <main className={`min-h-0 flex-1 ${page === 'desk' ? 'flex' : 'hidden'}`}>
        {radar !== null || radarErr ? (
          radarOpen ? (
            <aside className="w-[19rem] shrink-0 border-r border-zinc-800">
              <RadarPanel
                data={radar}
                error={radarErr}
                selected={instrument}
                onHide={() => setRadarOpen(false)}
                onSelect={(r) => { setInstrument(r.instrument); setTf('1h'); setSide('radar'); }}
              />
            </aside>
          ) : (
            <button onClick={() => setRadarOpen(true)} title="Show the radar" className="w-6 shrink-0 border-r border-zinc-800 text-xs text-zinc-400 hover:bg-zinc-900 [writing-mode:vertical-rl]">
              Radar ▸
            </button>
          )
        ) : null}
        <section className="relative min-w-0 flex-1">
          {instrument ? (
            <ChartView instrument={instrument} tfMs={TF_MS[tf]} bars={bars} levels={levels} markers={markers} tick={tick} />
          ) : (
            <div className="p-4 text-sm text-zinc-500">No instrument in the universe.</div>
          )}
          {barsError && <div className="absolute bottom-2 left-2 rounded bg-red-950 px-2 py-1 text-xs text-red-300">{barsError}</div>}
        </section>
        <aside className="flex w-[26rem] shrink-0 flex-col border-l border-zinc-800">
          <div className="flex border-b border-zinc-800 text-sm">
            {(['trade', 'levels', 'radar'] as const).map((p) => (
              <button key={p} onClick={() => setSide(p)} className={`flex-1 py-1.5 ${p === side ? 'border-b-2 border-sky-500 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'}`}>
                {p === 'trade' ? tradeTabLabel(desk?.trades) : p === 'levels' ? 'Key price levels' : 'Radar'}
                {p === 'trade' && desk?.trades.some((t) => t.fade?.status === 'fading') && <span className="ml-1 inline-block h-2 w-2 rounded-full bg-red-500 align-middle" title="A trade is fading before its target" />}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {side === 'trade' ? (
              <>
                <TradeTicket
                  instrument={instrument}
                  levels={levelItems}
                  price={livePrice}
                  deskVenue={deskSum === null ? null : deskSum === 'none' ? null : deskSum.venue}
                  mode={desk?.mode ?? null}
                  instruments={allInstruments}
                  onSwitch={setInstrument}
                  onLines={onTicketLines}
                  onPlaced={() => setDeskEpoch((e) => e + 1)}
                  radar={radarTicket}
                />
                <OpenTrades summary={desk} onSelect={setInstrument} onChanged={() => setDeskEpoch((e) => e + 1)} />
              </>
            ) : side === 'radar' ? (
              <RadarFacts
                instrument={instrument}
                epoch={radarEpoch}
                onOpenTicket={(origin) => { setRadarTicket({ instrument, origin, nonce: Date.now() }); setSide('trade'); }}
              />
            ) : (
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
            )}
          </div>
          {chatOpen ? (
            <div className="relative h-[35%] min-h-0">
              <button onClick={() => setChatOpen(false)} title="Fold the copilot" className="absolute right-14 top-1.5 z-10 rounded border border-zinc-700 px-1.5 py-0.5 text-xs text-zinc-400 hover:bg-zinc-800">▾</button>
              <ChatDock instrument={instrument} />
            </div>
          ) : (
            <button onClick={() => setChatOpen(true)} className="border-t border-zinc-800 px-3 py-2 text-left text-sm text-zinc-400 hover:bg-zinc-900">
              <b className="text-zinc-300">Copilot</b> ▸ ask about {instrument.split(':')[1] ?? 'this symbol'}
            </button>
          )}
        </aside>
      </main>
    </div>
  );
}
