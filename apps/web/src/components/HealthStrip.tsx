import type { Health } from '../api/types';
import type { StreamState } from '../stream/sse';
import { age } from './format';

const Pill = ({ tone, children, title }: { tone: 'ok' | 'warn' | 'bad' | 'muted'; children: React.ReactNode; title?: string }) => {
  const cls = {
    ok: 'border-emerald-800 bg-emerald-950 text-emerald-300',
    warn: 'border-amber-800 bg-amber-950 text-amber-300',
    bad: 'border-red-800 bg-red-950 text-red-300',
    muted: 'border-zinc-700 bg-zinc-900 text-zinc-400',
  }[tone];
  return (
    <span title={title} className={`num inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs ${cls}`}>
      {children}
    </span>
  );
};

function streamPill(s: StreamState) {
  switch (s.status) {
    case 'open':
      return <Pill tone="ok">stream connected</Pill>;
    case 'connecting':
      return <Pill tone="warn">stream connecting{s.attempt ? ` (try ${s.attempt + 1})` : ''}</Pill>;
    case 'reconnecting':
      return (
        <Pill tone="warn" title={s.error}>
          stream reconnecting in {age(s.delayMs)} (try {s.attempt + 1})
        </Pill>
      );
    case 'unauthorized':
      return <Pill tone="bad">stream unauthorized</Pill>;
    case 'closed':
      return <Pill tone="muted">stream closed</Pill>;
  }
}

interface Props {
  health: Health | null;
  healthError: string | null;
  /** Live venue status from the stream, newer than the last /api/health poll. */
  venueLive: Record<string, boolean>;
  stream: StreamState;
}

export function HealthStrip({ health, healthError, venueLive, stream }: Props) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-zinc-800 px-3 py-1.5">
      {streamPill(stream)}
      {healthError && <Pill tone="bad">health: {healthError}</Pill>}
      {health && (
        <>
          <Pill tone={health.mode === 'live' ? 'bad' : 'muted'}>{health.mode.toUpperCase()}</Pill>
          <Pill tone={health.tradingState === 'ACTIVE' ? 'ok' : health.tradingState === 'REDUCING' ? 'warn' : 'bad'}>{health.tradingState}</Pill>
          <Pill tone={health.analysis.healthy ? 'ok' : 'bad'}>analysis {health.analysis.healthy ? 'ok' : 'down'}</Pill>
          <span className="mx-1 h-4 w-px bg-zinc-800" />
          {health.feeds.map((f) => {
            const connected = venueLive[f.venue] ?? f.connected;
            const tone = !connected ? 'bad' : f.stale.length ? 'warn' : 'ok';
            return (
              <Pill key={f.venue} tone={tone} title={f.stale.length ? `stale: ${f.stale.join(', ')}` : undefined}>
                {f.venue} {connected ? '●' : '○'} {age(f.lastEventAgeMs)}
                {f.stale.length > 0 && ` · ${f.stale.length} stale`}
              </Pill>
            );
          })}
          <span className="mx-1 h-4 w-px bg-zinc-800" />
          {health.jobs.map((j) => (
            <Pill key={j.job} tone={j.lastError ? 'bad' : j.lastOkAt === null ? 'muted' : 'ok'} title={j.lastError ?? undefined}>
              {j.job} {j.lastOkAt === null ? 'never' : age(health.now - j.lastOkAt)}
            </Pill>
          ))}
        </>
      )}
    </div>
  );
}
