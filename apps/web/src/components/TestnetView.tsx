import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import type { TestnetRun, TestnetStatus } from '../api/types';

const logName = (path: string) => path.split('/').pop() ?? path;
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

function LogBox({ name, live }: { name: string; live: boolean }) {
  const [text, setText] = useState<string>('');
  const [err, setErr] = useState<string | null>(null);
  const box = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const ac = new AbortController();
    const load = () =>
      api.testnetLog(name, ac.signal).then((r) => { setText(r.text); setErr(null); }).catch((e: unknown) => {
        if (!(e instanceof DOMException && e.name === 'AbortError')) setErr(e instanceof Error ? e.message : String(e));
      });
    void load();
    const t = live ? setInterval(() => void load(), 1500) : undefined;
    return () => { ac.abort(); if (t) clearInterval(t); };
  }, [name, live]);
  useEffect(() => { if (live && box.current) box.current.scrollTop = box.current.scrollHeight; }, [text, live]);
  return (
    <div>
      {err && <div className="text-red-400">{err}</div>}
      <pre ref={box} className="max-h-80 overflow-auto whitespace-pre-wrap rounded bg-zinc-950 p-2 font-mono text-[11px] text-zinc-300">{text || (live ? 'starting…' : '(empty log)')}</pre>
    </div>
  );
}

function RunRow({ r }: { r: TestnetRun }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <tr className="cursor-pointer border-t border-zinc-800 hover:bg-zinc-900/60" onClick={() => setOpen((v) => !v)}>
        <td className="px-3 py-2 text-zinc-300">{when(r.ts)}</td>
        <td className="px-2 py-2">
          {r.green ? <span className="rounded bg-emerald-950 px-1.5 text-emerald-300">green</span> : <span className="rounded bg-red-950 px-1.5 text-red-300">red</span>}
        </td>
        <td className="num px-2 py-2 text-right">{r.passed} passed{r.failed ? `, ${r.failed} failed` : ''}</td>
        <td className={`num px-2 py-2 text-right ${r.panicMs !== null && r.panicMs < 5000 ? 'text-zinc-300' : 'text-red-300'}`}>{r.panicMs === null ? '—' : `${(r.panicMs / 1000).toFixed(2)} s`}</td>
        <td className="num px-2 py-2 text-right text-zinc-400">{r.secs} s</td>
        <td className="px-3 py-2 font-mono text-xs text-zinc-500">{r.commit}</td>
      </tr>
      {open && (
        <tr className="bg-zinc-900/40">
          <td colSpan={6} className="px-6 py-3 text-xs"><LogBox name={logName(r.log)} live={false} /></td>
        </tr>
      )}
    </>
  );
}

/**
 * Binance testnet runs (WP-32). The owner starts the suite here (GitHub's runners are blocked by the venue with HTTP
 * 451); each run places a small bracket on the testnet, moves the stop, reconciles and panics flat, then is recorded.
 */
export function TestnetView() {
  const [s, setS] = useState<TestnetStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const running = s?.running ?? null;

  useEffect(() => {
    const ac = new AbortController();
    const load = () =>
      api.testnet(ac.signal).then((r) => { setS(r); setError(null); }).catch((e: unknown) => {
        if (!(e instanceof DOMException && e.name === 'AbortError')) setError(e instanceof Error ? e.message : String(e));
      });
    void load();
    const t = setInterval(() => void load(), running ? 1500 : 15_000);
    return () => { ac.abort(); clearInterval(t); };
  }, [epoch, running !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async () => {
    setStarting(true);
    try {
      await api.testnetRun();
      setEpoch((e) => e + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStarting(false);
    }
  };

  const last = s?.runs[0];
  return (
    <div className="h-full overflow-auto p-4">
      <h2 className="text-base font-semibold text-zinc-100">Binance testnet runs</h2>
      <p className="mb-3 max-w-3xl text-xs text-zinc-500">
        Each run places a small trade on Binance's testnet (play money, about $60), puts a stop and a target on it, moves
        the stop, checks the account matches, then presses panic and checks everything is flat within 5 seconds. It takes
        about 10 seconds. A run is green only if every step passed. Going live needs {s?.needed ?? 7} green days in a row
        (a day counts by its last run).
      </p>
      <div className="mb-4 flex items-center gap-4">
        <button
          onClick={() => void run()}
          disabled={running !== null || starting}
          className="rounded border border-sky-700 px-3 py-1.5 text-sm text-sky-300 hover:bg-sky-950 disabled:cursor-not-allowed disabled:border-zinc-700 disabled:text-zinc-500"
        >
          {running ? 'Running…' : starting ? 'Starting…' : 'Run testnet check'}
        </button>
        {s && (
          <span className="text-sm text-zinc-300">
            Streak: <span className={s.streak >= s.needed ? 'text-emerald-300' : 'text-zinc-100'}>{s.streak} of {s.needed}</span> green days
          </span>
        )}
        {last && !running && (
          <span className="text-xs text-zinc-500">
            last run {when(last.ts)}: {last.green ? <span className="text-emerald-300">green</span> : <span className="text-red-300">red</span>}
          </span>
        )}
      </div>
      {error && <div className="mb-2 text-xs text-red-400">{error}</div>}
      {running && (
        <div className="mb-4 text-xs">
          <div className="mb-1 text-zinc-400">Running since {new Date(running.startedAt).toLocaleTimeString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh' })}</div>
          {running.log ? <LogBox name={running.log} live /> : <div className="text-zinc-500">starting…</div>}
        </div>
      )}
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-zinc-500">
          <tr>
            <th className="px-3 py-1 font-normal">When (UTC+7)</th>
            <th className="px-2 py-1 font-normal">Result</th>
            <th className="px-2 py-1 text-right font-normal">Checks</th>
            <th className="px-2 py-1 text-right font-normal">Panic to flat</th>
            <th className="px-2 py-1 text-right font-normal">Took</th>
            <th className="px-3 py-1 font-normal">Code version</th>
          </tr>
        </thead>
        <tbody>
          {(s?.runs ?? []).map((r) => <RunRow key={r.ts + r.log} r={r} />)}
          {s?.runs.length === 0 && <tr><td colSpan={6} className="px-3 py-2 text-zinc-500">No runs yet. Press the button to run the first one.</td></tr>}
        </tbody>
      </table>
      <p className="mt-2 text-[11px] text-zinc-600">Click a row for its full log.</p>
    </div>
  );
}
