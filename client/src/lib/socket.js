import { io } from 'socket.io-client';

// If VITE_SOCKET_URL is defined (e.g. Vercel frontend -> Render/Railway backend), connect to it;
// otherwise connect to same origin (works automatically for Vite dev proxy on LAN & single-server prod).
const SOCKET_URL = import.meta.env.VITE_SOCKET_URL?.trim() || undefined;

export const socket = io(SOCKET_URL, {
  autoConnect: true,
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 300,
  reconnectionDelayMax: 1500,
  transports: ['websocket', 'polling'],
});

export function formatDeltaSeconds(deltaMs = 0) {
  const sec = (Math.max(0, Number(deltaMs) || 0) / 1000).toFixed(3);
  return deltaMs === 0 ? '0.000s' : `+${sec}s`;
}

export function formatShortDelta(deltaMs = 0) {
  const sec = (Math.max(0, Number(deltaMs) || 0) / 1000).toFixed(2);
  return `+${sec}s`;
}
