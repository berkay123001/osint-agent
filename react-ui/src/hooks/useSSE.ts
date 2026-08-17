import { useEffect, useRef, useCallback } from 'react';
import type { SSEEvent } from '../types';

type SSEHandler = (event: SSEEvent) => void;

function tokenParam(): string {
  const params = new URLSearchParams(window.location.search);
  const t = params.get('token') || sessionStorage.getItem('osint_token') || '';
  return t ? `?token=${encodeURIComponent(t)}` : '';
}

export function useSSE(onEvent: SSEHandler) {
  const handlerRef = useRef<SSEHandler>(onEvent);
  handlerRef.current = onEvent;

  const reconnectTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const esRef = useRef<EventSource | null>(null);
  const mountedRef = useRef(true);

  const connect = useCallback(() => {
    if (!mountedRef.current) return;

    const es = new EventSource(`/api/events${tokenParam()}`);
    esRef.current = es;

    es.onmessage = (e) => {
      try {
        const parsed: SSEEvent = JSON.parse(e.data);
        handlerRef.current(parsed);
      } catch {
        /* ignore */
      }
    };

    es.onerror = () => {
      es.close();
      esRef.current = null;
      if (mountedRef.current) {
        handlerRef.current({ type: 'error', message: 'Bağlantı koptu, yeniden bağlanılıyor…' });
        reconnectTimeout.current = setTimeout(connect, 3000);
      }
    };
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    connect();
    return () => {
      mountedRef.current = false;
      esRef.current?.close();
      if (reconnectTimeout.current) clearTimeout(reconnectTimeout.current);
    };
  }, [connect]);
}

export function apiUrl(path: string): string {
  const params = new URLSearchParams(window.location.search);
  const t = params.get('token') || sessionStorage.getItem('osint_token') || '';
  if (!t) return path;
  const sep = path.includes('?') ? '&' : '?';
  return `${path}${sep}token=${encodeURIComponent(t)}`;
}
