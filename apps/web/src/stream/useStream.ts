import { useEffect, useRef, useState } from 'react';
import { authHeaders, notifyUnauthorized } from '../api/client';
import type { HelloEvent, PriceEvent, StatusEvent } from '../api/types';
import { connectSse, type SseEvent, type StreamState } from './sse';

export interface StreamHandlers {
  price?: (data: PriceEvent) => void;
  status?: (data: StatusEvent) => void;
  hello?: (data: HelloEvent) => void;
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
      const fn = ev.event === 'price' ? h.price : ev.event === 'status' ? h.status : ev.event === 'hello' ? h.hello : undefined;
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
