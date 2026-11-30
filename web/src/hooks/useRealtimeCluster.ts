import { useCallback, useEffect, useRef, useState } from 'react';

export interface BeamPacket {
  id: string;
  sourceIndex: number;
  step: string;
  byzantine?: boolean;
  expiresAt: number;
}

const DEFAULT_GATEWAY =
  typeof window !== 'undefined'
    ? window.location.port === '3000'
      ? `${window.location.protocol}//${window.location.hostname}:4000`
      : window.location.origin
    : 'http://localhost:4000';

export function useRealtimeCluster(pollIntervalMs = 2500) {
  const [gatewayUrl] = useState(DEFAULT_GATEWAY);
  const [wsConnected, setWsConnected] = useState(false);
  const [tickCount, setTickCount] = useState(0);
  const [snapshot, setSnapshot] = useState<any>(null);
  const [beams, setBeams] = useState<BeamPacket[]>([]);
  const wsRef = useRef<WebSocket | null>(null);

  const fetchSnapshot = useCallback(async () => {
    try {
      const res = await fetch(`${gatewayUrl}/api/snapshot`);
      if (!res.ok) return;
      const data = await res.json();
      setSnapshot(data);
      setTickCount((c) => c + 1);
    } catch {
      // Gateway booting
    }
  }, [gatewayUrl]);

  // WebSocket live sub-50ms stream
  useEffect(() => {
    let alive = true;
    let reconnectTimer: number | undefined;

    const connect = () => {
      if (!alive) return;
      const wsProto = gatewayUrl.startsWith('https') ? 'wss' : 'ws';
      const hostPart = gatewayUrl.replace(/^https?:\/\//, '');
      const ws = new WebSocket(`${wsProto}://${hostPart}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (alive) setWsConnected(true);
      };

      ws.onmessage = (ev) => {
        if (!alive) return;
        try {
          const msg = JSON.parse(ev.data);
          setTickCount((c) => c + 1);
          if (msg.type === 'CLUSTER_TICK' && msg.payload) {
            setSnapshot((prev: any) =>
              prev
                ? {
                    ...prev,
                    nodes: msg.payload.nodes,
                    watchdog: prev.watchdog
                      ? { ...prev.watchdog, audit: msg.payload.watchdog }
                      : { audit: msg.payload.watchdog }
                  }
                : prev
            );
          } else if (msg.type === 'ONCHAIN_TICK' && msg.payload) {
            setSnapshot((prev: any) =>
              prev
                ? {
                    ...prev,
                    onChain: msg.payload.onChain,
                    metrics: msg.payload.metrics ?? prev.metrics
                  }
                : prev
            );
          } else if (msg.type === 'EVENT' && msg.payload) {
            const p = msg.payload;
            setSnapshot((prev: any) =>
              prev
                ? {
                    ...prev,
                    events: [p, ...(prev.events ?? []).filter((e: any) => e.id !== p.id)].slice(0, 60)
                  }
                : prev
            );
            if (p.kind === 'PBFT_PACKET' && typeof p.sourceIndex === 'number') {
              const beam: BeamPacket = {
                id: p.id || `${Date.now()}-${Math.random()}`,
                sourceIndex: p.sourceIndex,
                step: p.step || 'PREPARE',
                byzantine: Boolean(p.byzantine),
                expiresAt: Date.now() + 950
              };
              setBeams((curr) => [...curr.slice(-18), beam]);
            }
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (!alive) return;
        setWsConnected(false);
        reconnectTimer = window.setTimeout(connect, 1000);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();
    return () => {
      alive = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [gatewayUrl]);

  // High-frequency full snapshot poller (keeps all 8 container ledgers & reports synced)
  useEffect(() => {
    void fetchSnapshot();
    const id = window.setInterval(() => {
      void fetchSnapshot();
    }, pollIntervalMs);
    return () => clearInterval(id);
  }, [fetchSnapshot, pollIntervalMs]);

  // Clean expired packet beams
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now();
      setBeams((curr) => (curr.some((b) => b.expiresAt <= now) ? curr.filter((b) => b.expiresAt > now) : curr));
    }, 200);
    return () => clearInterval(id);
  }, []);

  const callApi = useCallback(
    async (path: string, body?: unknown) => {
      const res = await fetch(`${gatewayUrl}${path}`, {
        method: body !== undefined ? 'POST' : 'GET',
        headers: { 'content-type': 'application/json' },
        body: body !== undefined ? JSON.stringify(body) : undefined
      });
      const data = await res.json().catch(() => ({}));
      await fetchSnapshot();
      if (!res.ok || data?.ok === false) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      return data;
    },
    [gatewayUrl, fetchSnapshot]
  );

  return {
    gatewayUrl,
    wsConnected,
    tickCount,
    snapshot,
    beams,
    refresh: fetchSnapshot,
    callApi
  };
}
