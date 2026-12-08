const PLAYER_STORAGE_KEY = 'quiz_buzzer_player_v1';
const HOST_STORAGE_KEY = 'quiz_buzzer_host_v1';

function randomSessionId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'sess_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function getSavedPlayerSession() {
  try {
    const raw = localStorage.getItem(PLAYER_STORAGE_KEY);
    if (!raw) {
      const fresh = { sessionId: randomSessionId(), roomCode: '', name: '' };
      localStorage.setItem(PLAYER_STORAGE_KEY, JSON.stringify(fresh));
      return fresh;
    }
    const parsed = JSON.parse(raw);
    if (!parsed.sessionId) parsed.sessionId = randomSessionId();
    return {
      sessionId: parsed.sessionId,
      roomCode: parsed.roomCode || '',
      name: parsed.name || '',
    };
  } catch {
    return { sessionId: randomSessionId(), roomCode: '', name: '' };
  }
}

export function savePlayerSession({ sessionId, roomCode, name }) {
  try {
    const current = getSavedPlayerSession();
    const updated = {
      sessionId: sessionId || current.sessionId,
      roomCode: typeof roomCode === 'string' ? roomCode.toUpperCase() : current.roomCode,
      name: typeof name === 'string' ? name : current.name,
    };
    localStorage.setItem(PLAYER_STORAGE_KEY, JSON.stringify(updated));
    return updated;
  } catch {
    return { sessionId, roomCode, name };
  }
}

export function getSavedHostSession() {
  try {
    const raw = localStorage.getItem(HOST_STORAGE_KEY);
    if (!raw) return { roomCode: '', hostToken: '' };
    const parsed = JSON.parse(raw);
    return {
      roomCode: parsed.roomCode || '',
      hostToken: parsed.hostToken || '',
    };
  } catch {
    return { roomCode: '', hostToken: '' };
  }
}

export function saveHostSession({ roomCode, hostToken }) {
  try {
    localStorage.setItem(
      HOST_STORAGE_KEY,
      JSON.stringify({
        roomCode: roomCode || '',
        hostToken: hostToken || '',
      })
    );
  } catch {
    // ignore private mode errors
  }
}

/**
 * Build smart join URL so when Host opens http://localhost:5173/host on Laptop,
 * the QR code automatically substitutes the detected LAN IP (e.g. http://192.168.1.15:5173)
 * so mobile phones on the same Wi-Fi can scan & open immediately!
 */
export function buildJoinBaseUrl(lanIps = []) {
  if (typeof window === 'undefined') return '';
  const { protocol, hostname, port } = window.location;
  const isLocalhost = hostname === 'localhost' || hostname === '127.0.0.1';
  if (isLocalhost && Array.isArray(lanIps) && lanIps.length > 0) {
    const portSuffix = port ? `:${port}` : '';
    return `${protocol}//${lanIps[0]}${portSuffix}`;
  }
  return window.location.origin;
}
