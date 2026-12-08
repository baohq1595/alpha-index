// The inbox: every message the desk sends the owner (what Telegram shows: alerts, cards with Approve / Reject, briefs,
// audits, loss-limit and risk-state changes), newest first, with the cards' buttons working here; and a command bar
// that runs the same commands as Telegram (/status, /pos, /pnl, /scorecard, /brief, /plan …).
import { useEffect, useState } from 'react';
import { api, ApiError } from '../api/client';
import type { CommandInfo, InboxMessage } from '../api/types';
import { telegramHtml } from './telegramHtml';

const when = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });
/** one-tap commands (no argument needed) */
const QUICK = ['status', 'pos', 'pnl', 'scorecard', 'brief', 'memory'];
/** commands that change the desk: confirm first */
const CONFIRM: Record<string, string> = {
  panic: 'Close every trade at market and halt trading?',
  halt: 'Stop new entries (exits and stops keep working)?',
  resume: 'Resume trading (back to ACTIVE)?',
};

function Html({ html, className }: { html: string; className?: string }) {
  return <div className={`whitespace-pre-wrap break-words [&_a]:text-sky-400 [&_a]:underline [&_code]:text-amber-200 [&_pre]:overflow-x-auto [&_pre]:text-xs ${className ?? ''}`} dangerouslySetInnerHTML={{ __html: telegramHtml(html) }} />;
}

function InboxImage({ id }: { id: number }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const ac = new AbortController();
    let made: string | null = null;
    api.imageUrl(`/api/inbox/${id}/image`, ac.signal).then((u) => { made = u; setUrl(u); }).catch(() => { if (!ac.signal.aborted) setFailed(true); });
    return () => { ac.abort(); if (made) URL.revokeObjectURL(made); };
  }, [id]);
  if (failed) return <div className="text-xs text-zinc-500">(chart image could not load)</div>;
  return url ? <img src={url} alt="card chart" className="mt-2 max-w-full rounded border border-zinc-800 md:max-w-xl" /> : <div className="mt-2 h-24 w-64 animate-pulse rounded bg-zinc-900" />;
}

interface ConsoleEntry { id: number; text: string; html: string | null; error?: string }

export function InboxView({ messages, hasMore, onMore, onAnswered }: {
  messages: InboxMessage[];
  hasMore: boolean;
  onMore: () => void;
  onAnswered: (id: number, html: string) => void;
}) {
  const [commands, setCommands] = useState<CommandInfo[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<ConsoleEntry[]>([]);
  const [pressing, setPressing] = useState<number | null>(null);
  const [pressError, setPressError] = useState<{ id: number; text: string } | null>(null);
  const [filter, setFilter] = useState<'all' | 'action'>('all');

  useEffect(() => {
    const ac = new AbortController();
    api.commands(ac.signal).then((r) => setCommands(r.commands)).catch(() => undefined);
    return () => ac.abort();
  }, []);

  async function run(raw: string) {
    const t = raw.trim();
    if (!t) return;
    const name = t.replace(/^\//, '').split(/\s+/)[0]!.toLowerCase();
    if (CONFIRM[name] && !window.confirm(CONFIRM[name])) return;
    setBusy(true);
    const entry: ConsoleEntry = { id: Date.now(), text: t.startsWith('/') ? t : `/${t}`, html: null };
    try {
      entry.html = (await api.command(t)).html;
    } catch (e) {
      entry.error = e instanceof Error ? e.message : String(e);
    } finally {
      setLog((l) => [entry, ...l].slice(0, 20));
      setBusy(false);
      setText('');
    }
  }

  async function press(m: InboxMessage, data: string) {
    setPressing(m.id);
    setPressError(null);
    try {
      const r = await api.inboxPress(m.id, data);
      onAnswered(m.id, r.html);
    } catch (e) {
      // 409: already answered (here or on Telegram) or not this card's button; the card stays as it is
      setPressError({ id: m.id, text: e instanceof ApiError && e.status === 409 ? 'This card was already answered (here or on Telegram).' : e instanceof Error ? e.message : String(e) });
    } finally {
      setPressing(null);
    }
  }

  const needsAction = (m: InboxMessage) => m.buttons.length > 0 && m.answeredAt === null;
  const shown = filter === 'action' ? messages.filter(needsAction) : messages;
  const waiting = messages.filter(needsAction).length;

  return (
    <div className="h-full overflow-auto p-4 text-sm">
      <div className="mb-3">
        <div className="mb-1 flex items-center gap-2">
          <h2 className="text-base font-semibold text-zinc-200">Commands</h2>
          <span className="text-xs text-zinc-500">the same as the Telegram bot</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {QUICK.filter((q) => commands.some((c) => c.name === q)).map((q) => (
            <button key={q} disabled={busy} onClick={() => void run(`/${q}`)} title={commands.find((c) => c.name === q)?.description} className="rounded border border-zinc-700 px-2 py-1 text-xs text-zinc-200 hover:bg-zinc-800">/{q}</button>
          ))}
          <form className="flex min-w-[18rem] flex-1 gap-1.5" onSubmit={(e) => { e.preventDefault(); void run(text); }}>
            <input
              value={text} onChange={(e) => setText(e.target.value)} list="alpha-commands" placeholder="/pnl 30d · /plan BTCUSDT · /audit ETHUSDT · /help"
              className="flex-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-xs"
            />
            <datalist id="alpha-commands">{commands.map((c) => <option key={c.name} value={`/${c.name} `}>{c.description}</option>)}</datalist>
            <button disabled={busy || !text.trim()} className="rounded bg-sky-700 px-3 py-1 text-xs text-white hover:bg-sky-600 disabled:opacity-50">{busy ? 'Running…' : 'Run'}</button>
          </form>
        </div>
        {log.length > 0 && (
          <ul className="mt-2 space-y-1.5">
            {log.map((e) => (
              <li key={e.id} className="rounded border border-zinc-800 bg-zinc-950 p-2">
                <div className="mb-1 flex items-center gap-2 font-mono text-xs text-sky-300">
                  {e.text}
                  <button onClick={() => setLog((l) => l.filter((x) => x.id !== e.id))} className="ml-auto text-zinc-500 hover:text-zinc-300" title="Dismiss">×</button>
                </div>
                {e.error ? <div className="text-red-400">{e.error}</div> : e.html ? <Html html={e.html} className="text-zinc-300" /> : <div className="text-zinc-500">Done; the answer is in the inbox below.</div>}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mb-2 flex items-center gap-2">
        <h2 className="text-base font-semibold text-zinc-200">Inbox</h2>
        <div className="flex overflow-hidden rounded border border-zinc-700">
          <button onClick={() => setFilter('all')} className={`px-2 py-0.5 text-xs ${filter === 'all' ? 'bg-zinc-700 text-white' : 'bg-zinc-900 text-zinc-400'}`}>All</button>
          <button onClick={() => setFilter('action')} className={`px-2 py-0.5 text-xs ${filter === 'action' ? 'bg-zinc-700 text-white' : 'bg-zinc-900 text-zinc-400'}`}>Needs you ({waiting})</button>
        </div>
        <span className="text-xs text-zinc-500">alerts, cards, briefs and audits the desk sends (to Telegram too, when it is on)</span>
      </div>
      {shown.length === 0 && <div className="text-zinc-500">{filter === 'action' ? 'Nothing waiting for you.' : 'No messages yet.'}</div>}
      <ul className="space-y-2">
        {shown.map((m) => (
          <li key={m.id} className={`rounded border-l-4 border-y border-r border-zinc-800 bg-zinc-950 p-3 ${m.severity === 'urgent' ? 'border-l-red-500' : m.severity === 'high' ? 'border-l-amber-500' : 'border-l-zinc-600'}`}>
            <div className="mb-1 flex items-center gap-2 text-xs text-zinc-500">
              <span>{when.format(m.ts)} ICT</span>
              {m.severity !== 'info' && <span className={m.severity === 'urgent' ? 'text-red-400' : 'text-amber-400'}>{m.severity}</span>}
              {m.replyTo && <span>· follows an earlier alert</span>}
            </div>
            <Html html={m.html} className="text-zinc-200" />
            {m.hasImage && <InboxImage id={m.id} />}
            {m.buttons.length > 0 && (
              m.answeredAt !== null ? (
                // a card the desk resolved (tapped in Telegram, expired) carries its outcome in its own text: no reply box
                m.answerHtml !== null && <div className="mt-2 rounded bg-zinc-900 px-2 py-1 text-xs text-zinc-300"><Html html={m.answerHtml} /></div>
              ) : (
                <div className="mt-2 flex gap-1.5">
                  {m.buttons.map((b) => (
                    <button
                      key={b.data} disabled={pressing === m.id} onClick={() => void press(m, b.data)}
                      className={`rounded px-3 py-1 text-xs text-white ${/^approve/i.test(b.label) ? 'bg-emerald-700 hover:bg-emerald-600' : /^reject/i.test(b.label) ? 'bg-zinc-700 hover:bg-zinc-600' : 'bg-sky-700 hover:bg-sky-600'}`}
                    >
                      {pressing === m.id ? '…' : b.label}
                    </button>
                  ))}
                  {pressError?.id === m.id && <span className="self-center text-xs text-red-400">{pressError.text}</span>}
                </div>
              )
            )}
          </li>
        ))}
      </ul>
      {hasMore && filter === 'all' && <button onClick={onMore} className="mt-3 rounded border border-zinc-700 px-3 py-1 text-xs text-zinc-300 hover:bg-zinc-800">Older messages</button>}
    </div>
  );
}
