// Server se live updates (fetch-based SSE stream taaki ngrok-skip-browser-warning header ja sake).
import { useEffect, useRef, useState } from 'react';
import { BASE_URL } from './api';
import { getToken, Role } from './auth';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type LiveHandler = (event: string, data: any) => void;

interface Connection {
  abort: AbortController;
  handlers: Set<LiveHandler>;
  isOnline: boolean;
}
const connections = new Map<Role, Connection>();

function open(role: Role): Connection | null {
  const existing = connections.get(role);
  if (existing) return existing;
  const token = getToken(role);
  if (!token) return null;

  const abort = new AbortController();
  const conn: Connection = { abort, handlers: new Set(), isOnline: false };
  const emit: LiveHandler = (ev, data) => conn.handlers.forEach((h) => h(ev, data));

  let first = true;
  const connect = async () => {
    while (!abort.signal.aborted) {
      try {
        const res = await fetch(`${BASE_URL}/api/events?token=${encodeURIComponent(token)}`, {
          headers: {
            Accept: 'text/event-stream',
            'ngrok-skip-browser-warning': 'true',
          },
          signal: abort.signal,
        });
        if (!res.ok || !res.body) throw new Error('Stream failed');

        conn.isOnline = true;
        emit(first ? 'online' : 'reconnected', null);
        first = false;

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!abort.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';
          for (const frame of frames) {
            let evName = 'message';
            let dataStr = '';
            for (const line of frame.split('\n')) {
              if (line.startsWith('event:')) evName = line.slice(6).trim();
              else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
            }
            if (dataStr) {
              try {
                emit(evName, JSON.parse(dataStr));
              } catch {
                // ignore malformed json
              }
            }
          }
        }
      } catch {
        // reconnect after 3s
      }
      if (!abort.signal.aborted) {
        conn.isOnline = false;
        emit('offline', null);
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  };

  connect();
  connections.set(role, conn);
  return conn;
}

export function useLiveEvents(role: Role, enabled: boolean, handler: LiveHandler): boolean {
  const ref = useRef(handler);
  ref.current = handler;
  const [online, setOnline] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    const conn = open(role);
    if (!conn) return;
    const h: LiveHandler = (ev, data) => {
      if (ev === 'online' || ev === 'reconnected') setOnline(true);
      if (ev === 'offline') setOnline(false);
      ref.current(ev, data);
    };
    conn.handlers.add(h);
    if (conn.isOnline) setOnline(true);
    return () => {
      conn.handlers.delete(h);
      if (conn.handlers.size === 0) {
        conn.abort.abort();
        connections.delete(role);
      }
      setOnline(false);
    };
  }, [role, enabled]);

  return online;
}