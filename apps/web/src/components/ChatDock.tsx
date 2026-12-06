import { useEffect, useRef, useState } from 'react';
import { api, chatHistory, chatStream } from '../api/client';
import { readStored, writeStored } from '../api/storage';

const CONV_KEY = 'alpha.chat.conversation';

type Line =
  | { kind: 'user' | 'assistant'; text: string; template?: boolean }
  | { kind: 'tool'; text: string }
  | { kind: 'card'; text: string }
  | { kind: 'chart'; text: string; flagged: boolean };

/** The server renders a drafted card as Telegram HTML; the dock shows it as plain text (no HTML from the server is injected). */
const cardText = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** The chat copilot (WP-25): questions about the selected instrument; answers, tool calls and drafted cards stream in. */
export function ChatDock({ instrument }: { instrument: string }) {
  const [conv, setConv] = useState<string | null>(() => readStored(CONV_KEY));
  const [lines, setLines] = useState<Line[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);

  /** chart vision (WP-36): the model reads the prices on an uploaded chart; the server checks them against the levels */
  const readChart = async (f: File | undefined) => {
    if (!f || busy || !instrument) return;
    setError(null);
    setBusy(true);
    setLines((l) => [...l, { kind: 'user', text: `[chart image: ${f.name}]` }]);
    try {
      const r = await api.readChart(instrument, f);
      setLines((l) => [...l, { kind: 'chart', text: r.text, flagged: !r.ok || (r.check?.flagged ?? 0) > 0 }]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      if (file.current) file.current.value = '';
    }
  };

  useEffect(() => writeStored(CONV_KEY, conv), [conv]);
  useEffect(() => {
    if (!conv) return;
    const ac = new AbortController();
    chatHistory(conv, ac.signal)
      .then((h) => setLines(h.messages.map((m) => ({ kind: m.role, text: m.content }))))
      .catch(() => undefined);
    return () => ac.abort();
    // load once per conversation; lines added after that come from the stream
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [lines]);

  const send = async () => {
    const q = text.trim();
    if (!q || busy) return;
    setText('');
    setError(null);
    setBusy(true);
    setLines((l) => [...l, { kind: 'user', text: q }]);
    try {
      await chatStream({ ...(conv ? { conversationId: conv } : {}), symbol: instrument || null, text: q }, (event, data) => {
        if (event === 'start' && typeof data.conversationId === 'string') setConv(data.conversationId);
        else if (event === 'tool') setLines((l) => [...l, { kind: 'tool', text: `${String(data.name)}(${JSON.stringify(data.args)})` }]);
        else if (event === 'card') setLines((l) => [...l, { kind: 'card', text: cardText(String(data.html)) }]);
        else if (event === 'answer') setLines((l) => [...l, { kind: 'assistant', text: String(data.text), template: data.source === 'template' }]);
        else if (event === 'error') setError(String(data.message));
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col border-t border-zinc-800">
      <div className="flex items-center gap-2 px-3 py-1 text-xs text-zinc-400">
        <span className="font-semibold text-zinc-300">Copilot</span>
        <span>read-only · cards need your approval</span>
        <button onClick={() => { setConv(null); setLines([]); }} className="ml-auto rounded border border-zinc-700 px-2 py-0.5 hover:bg-zinc-800">New</button>
      </div>
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-1 text-sm">
        {lines.map((l, k) => (
          <div
            key={k}
            className={
              l.kind === 'user' ? 'whitespace-pre-wrap text-sky-300'
              : l.kind === 'tool' ? 'truncate font-mono text-xs text-zinc-500'
              : l.kind === 'card' ? 'num whitespace-pre-wrap rounded border border-amber-700 bg-amber-950/40 p-2 font-mono text-xs text-amber-200'
              : l.kind === 'chart' ? `num whitespace-pre-wrap rounded border p-2 font-mono text-xs ${l.flagged ? 'border-red-800 bg-red-950/30 text-red-200' : 'border-zinc-700 text-zinc-300'}`
              : `whitespace-pre-wrap ${l.template ? 'text-zinc-500 italic' : 'text-zinc-200'}`
            }
          >
            {l.kind === 'tool' ? `→ ${l.text}` : l.text}
          </div>
        ))}
        {busy && <div className="text-xs text-zinc-500">thinking…</div>}
        {error && <div className="text-xs text-red-400">{error}</div>}
        <div ref={end} />
      </div>
      <form className="flex gap-2 p-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={instrument ? `Ask about ${instrument}…` : 'Ask the copilot…'}
          maxLength={2000}
          className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm"
        />
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void readChart(e.target.files?.[0])} />
        <button type="button" title="Read a chart image: prices on it are checked against the desk's levels" disabled={busy || !instrument} onClick={() => file.current?.click()} className="rounded border border-zinc-700 px-2 py-1 text-sm text-zinc-300 hover:bg-zinc-800 disabled:opacity-40">Chart</button>
        <button type="submit" disabled={busy || !text.trim()} className="rounded bg-sky-700 px-3 py-1 text-sm text-white disabled:opacity-40">Send</button>
      </form>
    </div>
  );
}
