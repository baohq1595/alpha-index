import { useEffect, useRef, useState } from 'react';
import { authHeaders, notifyUnauthorized } from '../api/client';
import type { HelloEvent, InboxMessage, PriceEvent, StatusEvent } from '../api/types';
import { connectSse, type SseEvent, type StreamState } from './sse';

export interface StreamHandlers {
  price?: (data: PriceEvent) => void;
  status?: (data: StatusEvent) => void;
  hello?: (data: HelloEvent) => void;
  /** a message the desk sent the owner (the web inbox) */
  inbox?: (data: InboxMessage) => void;
  /** the reply to an inbox button pressed on the web */
  inboxAnswer?: (data: { id: number; html: string }) => void;
  /** the radar processed a close (new frames or events) */
  radar?: (data: { venue: string; tf: string; closeTime: number; events: number }) => void;
}

/** Keeps /stream connected while `enabled`; dispatches events by name to the latest handlers. */
export function useStream(enabled: boolean, handlers: StreamHandlers): StreamState {
  const [state, setState] = useState<StreamState>({ status: 'closed' });
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    if (!enabled) return;
    const dispatch = (ev: SseEvent) => {
      const h = ref.current;
      const fn = ev.event === 'price' ? h.price : ev.event === 'status' ? h.status : ev.event === 'hello' ? h.hello
        : ev.event === 'inbox' ? h.inbox : ev.event === 'inbox-answer' ? h.inboxAnswer : ev.event === 'radar' ? h.radar : undefined;
      if (!fn) return;
      (fn as (d: unknown) => void)(JSON.parse(ev.data));
    };
    const handle = connectSse({
      url: '/stream',
      headers: authHeaders,
      onEvent: dispatch,
      onState: (s) => {
        setState(s);
        if (s.status === 'unauthorized') notifyUnauthorized();
      },
    });
    return () => handle.close();
  }, [enabled]);

  return state;
}
