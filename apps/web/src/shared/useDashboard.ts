import { useEffect, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { api, getSurface } from "./api";
import type { DashboardSnapshot } from "./types";

export interface DashboardState {
  snapshot: DashboardSnapshot | null;
  connected: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

/**
 * Live belt state. The socket pushes a whole snapshot on every change, so there
 * is no client-side merging to drift out of sync. An initial fetch covers the
 * gap before the socket connects, and Socket.IO's own reconnection handles the
 * flaky-cabling case — on reconnect the server sends a fresh snapshot anyway.
 */
export function useDashboard(enabled: boolean): DashboardState {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    try {
      setSnapshot(await api.dashboard());
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load belt status.");
    }
  }

  useEffect(() => {
    if (!enabled) {
      setSnapshot(null);
      setConnected(false);
      return;
    }

    let socket: Socket | null = null;
    let cancelled = false;

    void refresh();

    // Browsers cannot attach custom headers to a WebSocket handshake, so the
    // surface travels in the Socket.IO auth payload instead.
    socket = io({ withCredentials: true, auth: { surface: getSurface() } });
    socket.on("connect", () => !cancelled && setConnected(true));
    socket.on("disconnect", () => !cancelled && setConnected(false));
    socket.on("connect_error", () => !cancelled && setConnected(false));
    socket.on("dashboard:snapshot", (next: DashboardSnapshot) => {
      if (!cancelled) {
        setSnapshot(next);
        setError(null);
      }
    });

    return () => {
      cancelled = true;
      socket?.close();
    };
  }, [enabled]);

  return { snapshot, connected, error, refresh };
}

/**
 * Durations are rendered from a timestamp rather than a server-pushed number so
 * the clock keeps ticking between snapshots. The value itself still comes from
 * the API's definition of duration — see apps/api/src/domain/duration.ts.
 */
export function useTicker(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

export function formatElapsed(startedAt: string, now: number): string {
  const ms = Math.max(0, now - new Date(startedAt).getTime());
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours}h ${String(minutes).padStart(2, "0")}m`;
}
