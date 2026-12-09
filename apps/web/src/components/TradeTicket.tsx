// The trade ticket: a manual paper trade on the selected perp. Pick long or short, set the stop and 1 or 2 targets
// (type a price, pick a level, or use the % and R buttons), and the risk engine sizes it live. Place shows a final
// check; Confirm is the owner's Approve (the same path as Telegram's button). Signals on the symbol can fill the ticket.
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '../api/client';
import type { Level, SignalItem, TicketQuote } from '../api/types';
import type { LevelLine } from '../chart/types';
import { formatPrice, levelName, tfName } from '../chart/names';
import { age } from './format';
import {
  emptyForm, errorWords, TICKET_SETUPS, fieldPrice, fieldText, geometry, REJECT_WORDS, roundLike, sideLevels, stopAtPct, targetAtR, ticketBody,
  type PriceField, type TicketForm,
} from './ticket';

const PREVIEW_DEBOUNCE_MS = 350;
const PREVIEW_REFRESH_MS = 10_000;

interface Props {
  instrument: string;
  levels: Level[];
  price: number | null;
  /** the venue the desk trades (perps); null while loading or when the server has no desk */
  deskVenue: string | null;
  mode: 'paper' | 'live' | null;
  /** instruments in the universe, to offer the perp of a spot symbol */
  instruments: string[];
  onSwitch: (instrument: string) => void;
  /** the ticket's entry, stop and targets for the chart */
  onLines: (lines: LevelLine[]) => void;
  onPlaced: () => void;
  /** a ticket opened from a radar row: tags the ticket with its origin (and the server caps a Watch ticket at 0.25%) */
  radar?: { instrument: string; origin: string; nonce: number } | null;
}

const fmtUsd = (x: number | string | null | undefined) => (x === null || x === undefined || x === '' ? '—' : `$${Number(x).toLocaleString('en-US', { maximumFractionDigits: 2 })}`);
const r2 = (x: number | null | undefined) => (x === null || x === undefined || !Number.isFinite(x) ? '—' : x.toFixed(2));

function PriceRow({
  label, field, onChange, levels, levelsBelow, price, quick, hint,
}: {
  label: string;
  field: PriceField;
  onChange: (f: PriceField) => void;
  levels: Level[];
  levelsBelow: boolean;
  price: number | null;
  quick: Array<{ label: string; value: () => number | null }>;
  hint: React.ReactNode;
}) {
  const options = sideLevels(levels, price, levelsBelow);
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <span className="w-14 shrink-0 text-xs text-zinc-400">{label}</span>
        <input
          value={fieldText(field, levels)}
          onChange={(e) => onChange({ mode: 'price', text: e.target.value })}
          inputMode="decimal"
          placeholder="price"
          className={`num min-w-0 flex-1 rounded border bg-zinc-950 px-2 py-1 font-mono text-sm outline-none focus:border-sky-600 ${field.mode === 'level' ? 'border-amber-700' : 'border-zinc-700'}`}
        />
        <select
          value={field.mode === 'level' ? field.levelId : ''}
          onChange={(e) => e.target.value && onChange({ mode: 'level', levelId: e.target.value })}
          className="w-28 shrink-0 rounded border border-zinc-700 bg-zinc-900 px-1 py-1 text-xs text-zinc-300"
          title="Put it on a key price level"
        >
          <option value="">at a level…</option>
          {options.map((l) => (
            <option key={l.id} value={l.id}>
              {formatPrice(l.price)} {levelName(l.kind)} {tfName(l.tf)}
            </option>
          ))}
        </select>
      </div>
      <div className="flex items-center gap-1 pl-16 text-[11px]">
        {quick.map((q) => (
          <button
            key={q.label}
            onClick={() => { const v = q.value(); if (v !== null && price !== null) onChange({ mode: 'price', text: roundLike(v, price) }); }}
            className="rounded border border-zinc-800 px-1.5 py-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          >
            {q.label}
          </button>
        ))}
        <span className="ml-auto text-zinc-500">{hint}</span>
      </div>
    </div>
  );
}

export function TradeTicket({ instrument, levels, price, deskVenue, mode, instruments, onSwitch, onLines, onPlaced, radar }: Props) {
  const [form, setForm] = useState<TicketForm>(emptyForm());
  const [quote, setQuote] = useState<TicketQuote | null>(null);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [signals, setSignals] = useState<SignalItem[]>([]);

  const venue = instrument.split(':')[0] ?? '';
  const onDesk = deskVenue !== null && venue === deskVenue;
  const perp = deskVenue ? `${deskVenue}:${instrument.split(':')[1] ?? ''}` : null;
  const perpListed = perp !== null && instruments.includes(perp);

  // a new symbol starts a clean ticket; "Open ticket" on a radar row starts one tagged with the radar origin
  const radarOrigin = radar && radar.instrument === instrument ? radar.origin : undefined;
  useEffect(() => {
    setForm(radarOrigin ? { ...emptyForm(), origin: radarOrigin } : emptyForm());
    setQuote(null);
    setResult(null);
    setConfirming(false);
  }, [instrument, radarOrigin, radar?.nonce]);

  // signals on this symbol (last 7 days)
  useEffect(() => {
    if (!onDesk) { setSignals([]); return; }
    const ac = new AbortController();
    const load = () => api.signals(instrument, ac.signal).then((r) => setSignals(r.signals)).catch(() => undefined);
    void load();
    const t = setInterval(load, 60_000);
    return () => { ac.abort(); clearInterval(t); };
  }, [instrument, onDesk]);

  const geo = useMemo(() => geometry(form, price, levels), [form, price, levels]);
  const body = useMemo(() => (onDesk && geo.problems.length === 0 ? ticketBody(instrument, form) : null), [onDesk, geo.problems.length, instrument, form]);
  const bodyKey = body ? JSON.stringify(body) : '';

  // live preview: the risk engine's size and verdict, after typing settles and every 10 s while the ticket is valid
  const seq = useRef(0);
  useEffect(() => {
    setConfirming(false);
    if (!body) { setQuote(null); setQuoteErr(null); return; }
    const ac = new AbortController();
    const run = async () => {
      const n = ++seq.current;
      try {
        const q = await api.previewTicket(body, ac.signal);
        if (n === seq.current) { setQuote(q); setQuoteErr(null); }
      } catch (e) {
        if (!(e instanceof DOMException && e.name === 'AbortError') && n === seq.current) setQuoteErr(e instanceof Error ? e.message : String(e));
      }
    };
    const t1 = setTimeout(run, PREVIEW_DEBOUNCE_MS);
    const t2 = setInterval(run, PREVIEW_REFRESH_MS);
    return () => { ac.abort(); clearTimeout(t1); clearInterval(t2); };
  }, [bodyKey]);

  // the ticket on the chart: entry, stop and targets (the server's rounded prices once previewed)
  useEffect(() => {
    if (!onDesk) { onLines([]); return; }
    const q = quote && quote.verdict !== 'invalid' && body ? quote : null;
    const entry = q?.entry ? Number(q.entry) : price;
    const stop = q?.stop ? Number(q.stop) : fieldPrice(form.stop, levels);
    const targets = q?.targets ? q.targets.map(Number) : form.targets.map((t) => fieldPrice(t, levels));
    const lines: LevelLine[] = [];
    if (stop !== null) lines.push({ id: 'ticket-stop', price: stop, label: `Ticket stop −1R${q?.riskAmount ? ` (−${fmtUsd(q.riskAmount)})` : ''}`, color: '#f87171', plan: true });
    targets.forEach((t, i) => { if (t !== null) lines.push({ id: `ticket-tp${i + 1}`, price: t, label: `Ticket TP${i + 1} ${geo.rr[i] ? `+${geo.rr[i]!.toFixed(1)}R` : ''}`, color: '#34d399', plan: true }); });
    if (entry !== null && lines.length) lines.push({ id: 'ticket-entry', price: entry, label: `Ticket ${form.side} entry`, color: '#38bdf8', plan: true });
    onLines(lines);
  }, [onDesk, quote, form, price, levels, geo.rr, body, onLines]);

  const setTarget = (i: number, f: PriceField) => setForm((s) => ({ ...s, targets: s.targets.map((t, k) => (k === i ? f : t)) }));

  async function useSignal(s: SignalItem) {
    setResult(null);
    try {
      const sug = await api.suggest(s.id);
      if ('error' in sug) { setResult({ ok: false, text: `Could not start from this signal: ${sug.error}` }); return; }
      const field = (p: (typeof sug.targets)[number]): PriceField => ('levelId' in p ? { mode: 'level', levelId: p.levelId } : { mode: 'price', text: p.price });
      setForm({ side: sug.side, stop: field(sug.stop), targets: sug.targets.length ? sug.targets.map(field) : [{ mode: 'price', text: '' }], fromSignal: s.id });
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  }

  async function place() {
    if (!body || !quote?.entry) return;
    setBusy(true);
    setResult(null);
    try {
      const r = await api.placeTicket(body, quote.entry);
      setResult({ ok: r.ok, text: r.message });
      if (r.ok) { setForm(emptyForm(form.side)); onPlaced(); }
    } catch (e) {
      setResult({ ok: false, text: e instanceof ApiError ? errorWords(e.message) : String(e) });
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  if (deskVenue === null) return <div className="p-3 text-sm text-zinc-500">The server has no trading desk running.</div>;
  if (!onDesk) {
    return (
      <div className="space-y-2 p-3 text-sm">
        <div className="text-zinc-300">Trades run on <b>{deskVenue}</b> perps. This chart is {venue}.</div>
        {perpListed ? (
          <button onClick={() => onSwitch(perp!)} className="rounded bg-sky-700 px-3 py-1 text-white hover:bg-sky-600">Switch to {perp}</button>
        ) : <div className="text-zinc-500">Pick a {deskVenue} symbol to trade.</div>}
      </div>
    );
  }

  const long = form.side === 'long';
  const entryPx = price;
  const stopPx = fieldPrice(form.stop, levels);
  const ok = quote?.verdict === 'ok' && !!body;
  const netRr = (rr: number) => (quote?.expCostR !== null && quote?.expCostR !== undefined ? rr - quote.expCostR : null);
  const base = instrument.split(':')[1]?.replace(/USDT$|USDC$/, '') ?? '';

  return (
    <div className="space-y-3 p-3 text-sm">
      {signals.length > 0 && (
        <div>
          <div className="mb-1 text-xs font-semibold text-zinc-400">Signals on this symbol (7 days)</div>
          <ul className="space-y-1">
            {signals.slice(0, 4).map((s) => (
              <li key={s.id} className={`flex items-center gap-2 rounded border px-2 py-1 text-xs ${form.fromSignal === s.id ? 'border-sky-700 bg-sky-950/40' : 'border-zinc-800'}`}>
                <span className={s.side === 'long' ? 'text-emerald-300' : 'text-red-300'}>{s.side.toUpperCase()}</span>
                <span className="text-zinc-300">{s.familyVersion}</span>
                <span className="text-zinc-500">{s.tf} · {age(Date.now() - s.barCloseTime)} ago{s.status ? ` · ${s.status}` : ''}</span>
                <button onClick={() => void useSignal(s)} className="ml-auto rounded border border-zinc-700 px-1.5 py-0.5 text-zinc-300 hover:bg-zinc-800">Use</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex overflow-hidden rounded border border-zinc-700">
        {(['long', 'short'] as const).map((s) => (
          <button
            key={s}
            onClick={() => setForm((f) => (f.side === s ? f : { ...emptyForm(s) }))}
            className={`flex-1 py-1.5 font-semibold ${form.side === s ? (s === 'long' ? 'bg-emerald-700 text-white' : 'bg-red-700 text-white') : 'bg-zinc-900 text-zinc-400 hover:bg-zinc-800'}`}
          >
            {s === 'long' ? 'Long (buy)' : 'Short (sell)'}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <span className="w-14 shrink-0 text-xs text-zinc-400">Entry</span>
        <span className="num font-mono">market ≈ {quote?.entry ? formatPrice(quote.entry) : entryPx !== null ? formatPrice(roundLike(entryPx, entryPx)) : '—'}</span>
      </div>

      <PriceRow
        label="Stop" field={form.stop} onChange={(f) => setForm((s) => ({ ...s, stop: f }))} levels={levels} levelsBelow={long} price={entryPx}
        quick={[1, 2, 3, 5].map((p) => ({ label: `${p}%`, value: () => (entryPx !== null ? stopAtPct(form.side, entryPx, p) : null) }))}
        hint={geo.stopPct !== null ? `${geo.stopPct.toFixed(2)}% away = 1R` : 'where the idea is wrong'}
      />
      {form.targets.map((t, i) => (
        <PriceRow
          key={i} label={`Target ${i + 1}`} field={t} onChange={(f) => setTarget(i, f)} levels={levels} levelsBelow={!long} price={entryPx}
          quick={[1.5, 2, 3].map((r) => ({ label: `${r}R`, value: () => (entryPx !== null && stopPx !== null ? targetAtR(form.side, entryPx, stopPx, r) : null) }))}
          hint={geo.rr[i] ? <span className="text-zinc-300">R:R {geo.rr[i]!.toFixed(2)}</span> : 'reward ÷ risk'}
        />
      ))}
      <div className="flex gap-2 pl-16 text-xs">
        {form.targets.length < 2 ? (
          <button onClick={() => setForm((s) => ({ ...s, targets: [...s.targets, { mode: 'price', text: '' }] }))} className="text-sky-400 hover:text-sky-300">+ second target</button>
        ) : (
          <button onClick={() => setForm((s) => ({ ...s, targets: s.targets.slice(0, 1) }))} className="text-zinc-500 hover:text-zinc-300">− remove target 2</button>
        )}
        {form.fromSignal && <span className="ml-auto text-zinc-500">from signal · <button onClick={() => setForm((s) => { const { fromSignal: _, ...rest } = s; return rest; })} className="hover:text-zinc-300">clear</button></span>}
        {form.origin && !form.fromSignal && <span className="ml-auto text-amber-400" title={`Tagged ${form.origin} for the journal. Watch-row tickets are capped at 0.25% risk.`}>from radar · 0.25% risk cap</span>}
      </div>

      <div className="space-y-1 text-xs">
        <div className="flex items-center gap-2">
          <span className="w-14 shrink-0 text-zinc-400">Setup</span>
          <select value={form.setup ?? ''} onChange={(e) => setForm((s) => { const { setup: _, ...rest } = s; return e.target.value ? { ...rest, setup: e.target.value as NonNullable<typeof s.setup> } : rest; })}
            className="flex-1 rounded border border-zinc-700 bg-zinc-900 px-1 py-0.5 text-zinc-200" title={TICKET_SETUPS.find((x) => x.id === (form.setup ?? 'event'))!.checks}>
            <option value="">Auto (event run)</option>
            {TICKET_SETUPS.map((x) => <option key={x.id} value={x.id} title={x.checks}>{x.label}</option>)}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-14 shrink-0 text-zinc-400">Why</span>
          <input value={form.because ?? ''} maxLength={300} placeholder="What this trade bets on (optional)"
            onChange={(e) => setForm((s) => ({ ...s, because: e.target.value }))}
            className="flex-1 rounded border border-zinc-700 bg-zinc-900 px-1 py-0.5 text-zinc-200 placeholder:text-zinc-600" />
        </div>
        <div className="pl-16 text-zinc-500">{TICKET_SETUPS.find((x) => x.id === (form.setup ?? 'event'))!.checks}</div>
      </div>

      {geo.problems.length > 0 && !(geo.problems.length === 2 && geo.problems[0] === 'set a stop' && !fieldText(form.targets[0]!, levels)) && (
        <div className="rounded border border-amber-800 bg-amber-950/40 px-2 py-1 text-xs text-amber-200">{geo.problems.join(' · ')}</div>
      )}

      {body && (
        <div className="rounded border border-zinc-800 bg-zinc-900/50 p-2 text-xs">
          {!quote && !quoteErr && <div className="text-zinc-500">Sizing…</div>}
          {quoteErr && <div className="text-red-300">Preview failed: {quoteErr}</div>}
          {quote?.verdict === 'invalid' && <div className="text-amber-200">{errorWords(quote.error ?? '')}</div>}
          {quote && quote.verdict !== 'invalid' && (
            <>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                <span className="text-zinc-400">Size</span>
                <span className="num text-right font-mono text-zinc-100">{quote.qty ?? '—'} {base}</span>
                <span className="text-zinc-400">Notional · leverage</span>
                <span className="num text-right font-mono">{fmtUsd(quote.notional)} · {quote.leverage ?? '—'}x</span>
                <span className="text-zinc-400">Risk if stopped (1R)</span>
                <span className="num text-right font-mono text-red-300">−{fmtUsd(quote.riskAmount)} · {quote.riskPct?.toFixed(2) ?? '—'}%</span>
                {quote.targets?.map((t, i) => (
                  <span key={t} className="contents">
                    <span className="text-zinc-400">TP{i + 1} {formatPrice(t)}</span>
                    <span className="num text-right font-mono text-emerald-300">
                      +{r2(quote.rr?.[i])}R{quote.riskAmount ? ` ≈ +${fmtUsd((quote.rr?.[i] ?? 0) * Number(quote.riskAmount))}` : ''}
                    </span>
                  </span>
                ))}
                <span className="text-zinc-400">Costs (fees, slip, funding)</span>
                <span className="num text-right font-mono">{r2(quote.expCostR)}R</span>
                <span className="text-zinc-400">R:R after costs</span>
                <span className="num text-right font-mono">{(quote.rr ?? []).map((rr) => r2(netRr(rr))).join(' / ')}</span>
                <span className="text-zinc-400">Liquidation</span>
                <span className="num text-right font-mono">{quote.liqDistPct !== null && quote.liqDistPct !== undefined ? `${quote.liqDistPct.toFixed(1)}% away` : '—'}</span>
              </div>
              <div className="mt-1 text-[11px] text-zinc-500">
                Size from the risk engine: {quote.riskPct?.toFixed(2)}% of {fmtUsd(quote.equity)} paper equity
                {quote.multipliers?.length ? ` (× ${quote.multipliers.map((m) => `${m.name} ${m.value}`).join(', ')})` : ''}.
              </div>
              {quote.verdict === 'rejected' && (
                <ul className="mt-2 space-y-0.5 text-red-300">
                  {quote.rejections?.map((r) => <li key={r.code} title={r.detail}>✗ {REJECT_WORDS[r.code] ?? r.code}</li>)}
                </ul>
              )}
            </>
          )}
        </div>
      )}

      {!confirming ? (
        <button
          disabled={!ok || busy}
          onClick={() => setConfirming(true)}
          className={`w-full rounded py-2 font-semibold text-white disabled:opacity-30 ${long ? 'bg-emerald-700 hover:bg-emerald-600' : 'bg-red-700 hover:bg-red-600'}`}
        >
          {ok ? `${long ? 'Buy' : 'Sell'} ${quote!.qty} ${base} at market…` : 'Place trade'}
        </button>
      ) : (
        <div className="space-y-2 rounded border border-zinc-600 bg-zinc-900 p-2 text-xs">
          <div className="text-zinc-200">
            <b>{long ? 'Buy' : 'Sell'} {quote!.qty} {base}</b> at market on <b>{mode === 'live' ? 'LIVE' : 'paper'}</b>. Stop {formatPrice(quote!.stop!)} (−{fmtUsd(quote!.riskAmount)}),{' '}
            {quote!.targets!.map((t, i) => `TP${i + 1} ${formatPrice(t)}`).join(', ')}. Both are placed on the exchange with the entry.
          </div>
          <div className="flex gap-2">
            <button disabled={busy} onClick={() => void place()} className={`flex-1 rounded py-1.5 font-semibold text-white ${long ? 'bg-emerald-700 hover:bg-emerald-600' : 'bg-red-700 hover:bg-red-600'}`}>
              {busy ? 'Placing…' : 'Confirm'}
            </button>
            <button disabled={busy} onClick={() => setConfirming(false)} className="rounded border border-zinc-700 px-3 py-1.5 text-zinc-300 hover:bg-zinc-800">Cancel</button>
          </div>
        </div>
      )}
      {result && <div className={`rounded px-2 py-1 text-xs ${result.ok ? 'bg-emerald-950 text-emerald-300' : 'bg-red-950 text-red-300'}`}>{result.text}</div>}
    </div>
  );
}
