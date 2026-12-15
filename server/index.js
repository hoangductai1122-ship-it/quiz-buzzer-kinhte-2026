import express from 'express';
import http from 'http';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import cors from 'cors';
import { Server } from 'socket.io';
import crypto from 'crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT || 3001;
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || '*';

const app = express();
app.use(cors({ origin: CLIENT_ORIGIN === '*' ? true : CLIENT_ORIGIN.split(',') }));
app.use(express.json());

const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: CLIENT_ORIGIN === '*' ? true : CLIENT_ORIGIN.split(','),
    methods: ['GET', 'POST'],
  },
  pingInterval: 10000,
  pingTimeout: 5000,
});

const rooms = new Map();
const socketRegistry = new Map();

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEFAULT_EVENT_ROOM_CODE = process.env.EVENT_ROOM_CODE || 'KT2026';
const STATE_FILE_PATH = path.join(__dirname, 'event_state.json');
let saveStateTimer = null;

const PART2_PACKS = {
  40: [10, 20, 10],
  60: [20, 20, 20],
  80: [20, 30, 30],
};

function getBigPictureBonus(openedCount) {
  if (openedCount <= 3) return 70; // 1 - 3 mảnh ghép (hoặc sớm hơn)
  if (openedCount <= 6) return 50; // 4 - 6 mảnh ghép
  if (openedCount <= 8) return 30; // 7 - 8 mảnh ghép
  return 15; // Đã mở hết 9 mảnh ghép
}

function createInitialCompetitionState() {
  return {
    phase: 'PART1_INSIGHT', // 'PART1_INSIGHT' | 'PART2_FINISH' | 'FREE'
    part1: {
      pieces: Array(9).fill(false), // 0..7: 8 mảnh thường, 8: mảnh trung tâm đặc biệt
      selectedPieceIndex: 0,
      chooserSessionId: null,
      lockedOutSessionIds: [], // Đội trả lời sai ở câu mảnh ghép hiện tại
      eliminatedSessionIds: [], // Đội đoán sai bức tranh chủ đề -> mất quyền tiếp Phần 1
      allowBigPictureAnytime: true,
      bigPictureSolvedBy: null,
    },
    part2: {
      mainTeamSessionId: null,
      pack: 60, // 40 | 60 | 80
      questionIndex: 0, // 0 | 1 | 2
      starActive: false,
      starUsedBy: [], // Mỗi đội chỉ có duy nhất 1 Ngôi sao hy vọng
      stage: 'IDLE', // 'IDLE' | 'MAIN_READING' | 'MAIN_THINKING' | 'STEAL_WAIT' | 'STEAL_OPEN' | 'STEAL_BUZZED' | 'QUESTION_DONE'
    },
    timer: {
      active: false,
      durationMs: 0,
      endsAtMs: null,
      label: '',
      autoLockOnExpire: true,
    },
    obs: {
      showScoreboard: true,
      showTimer: true,
      showRoundBanner: true,
      showQrOverlay: false,
    },
    lastNotice: null, // { id, type: 'correct'|'wrong'|'info'|'star'|'big_picture', title, subtitle, pointsDelta, createdAtMs }
  };
}

function generateRoomCode(length = 5) {
  let code = '';
  do {
    code = '';
    for (let i = 0; i < length; i++) {
      code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
    }
  } while (rooms.has(code));
  return code;
}

function getLanIpAddresses() {
  const interfaces = os.networkInterfaces();
  const candidates = [];
  const virtualNamePattern =
    /vgate|vpn|tun|tap|wsl|vethernet|hyper-v|vmware|virtualbox|docker|loopback|tailscale|zerotier|hamachi|radmin/i;

  for (const name of Object.keys(interfaces)) {
    if (virtualNamePattern.test(name)) continue;

    for (const iface of interfaces[name] || []) {
      if (iface.family !== 'IPv4' || iface.internal) continue;
      if (iface.netmask === '255.255.255.255') continue;
      if (iface.address.startsWith('169.254.')) continue;

      const isWinHotspot = iface.address === '192.168.137.1';
      const isPhoneHotspot =
        iface.address.startsWith('192.168.43.') || iface.address.startsWith('172.20.10.');
      const isHomeLan = iface.address.startsWith('192.168.');
      const isWifi = /wi-?fi|wlan|wireless/i.test(name);
      const isEthernet = /ethernet|eth|lan/i.test(name);

      let priority = 3;
      if (isWinHotspot) priority = -3;
      else if (isPhoneHotspot) priority = -2;
      else if (isHomeLan && isWifi) priority = -1;
      else if (isHomeLan) priority = 0;
      else if (isWifi) priority = 1;
      else if (isEthernet) priority = 2;

      candidates.push({ address: iface.address, name, priority });
    }
  }

  candidates.sort((a, b) => a.priority - b.priority);
  return candidates.map((c) => c.address);
}

function createRoomObject(code, hostToken, hostSocketId) {
  return {
    code,
    hostToken,
    hostSocketId,
    createdAt: Date.now(),
    lastActivityAt: Date.now(),
    status: 'LOCKED', // 'LOCKED' | 'READY' | 'BUZZED'
    unlockedAtNs: null,
    unlockedAtMs: null,
    settings: {
      mode: 'SINGLE', // Default SINGLE for Game On (strict first buzz lock per rules)
      falseStartPenalty: true,
      falseStartMode: 'PENALTY_2S', // 'PENALTY_2S' | 'LOCKOUT_ROUND' | 'IGNORE'
      penaltyDurationMs: 2000,
      maxQueueSize: 0,
      publicBaseUrl: '',
    },
    players: new Map(),
    buzzQueue: [],
    activeTurnIndex: 0,
    competition: createInitialCompetitionState(),
    _timerHandle: null,
  };
}

function clearRoomTimer(room) {
  if (room._timerHandle) {
    clearTimeout(room._timerHandle);
    room._timerHandle = null;
  }
  room.competition.timer = {
    active: false,
    durationMs: 0,
    endsAtMs: null,
    label: '',
    autoLockOnExpire: true,
  };
}

function startRoomTimer(room, durationSec, label, autoLockOnExpire = true, onExpire = null) {
  clearRoomTimer(room);
  const durationMs = Math.max(1, Math.round(durationSec * 1000));
  const endsAtMs = Date.now() + durationMs;

  room.competition.timer = {
    active: true,
    durationMs,
    endsAtMs,
    label: label || `${durationSec}s`,
    autoLockOnExpire,
  };

  room._timerHandle = setTimeout(() => {
    const currentRoom = rooms.get(room.code);
    if (!currentRoom) return;
    currentRoom._timerHandle = null;
    currentRoom.competition.timer.active = false;
    currentRoom.competition.timer.endsAtMs = null;

    if (autoLockOnExpire && currentRoom.status === 'READY') {
      currentRoom.status = 'LOCKED';
      if (currentRoom.competition.phase === 'PART2_FINISH') {
        currentRoom.competition.part2.stage = 'QUESTION_DONE';
        setNotice(
          currentRoom,
          'info',
          'HẾT 5 GIÂY GIÀNH QUYỀN TRẢ LỜI',
          'Không có đội nào bấm chuông — Mời chuyển sang câu hỏi tiếp theo!'
        );
      } else if (currentRoom.competition.phase === 'PART1_INSIGHT') {
        const hadWrongBefore = currentRoom.competition.part1.lockedOutSessionIds.length > 0;
        if (hadWrongBefore) {
          currentRoom.competition.part1.chooserSessionId = null;
        }
        setNotice(
          currentRoom,
          'info',
          'HẾT THỜI GIAN BẤM CHUÔNG',
          'Không có đội trả lời đúng — Mảnh ghép tạm đóng (Bốc thăm đội chọn mảnh tiếp theo nếu cả 4 đội không trả lời được)'
        );
      }
    }
    if (typeof onExpire === 'function') {
      onExpire(currentRoom);
    }

    io.to(currentRoom.code).emit('room:timer_expired', {
      label: currentRoom.competition.timer.label,
    });
    broadcastRoomState(currentRoom, 'timer_expired');
  }, durationMs);
}

function setNotice(room, type, title, subtitle = '', pointsDelta = null) {
  room.competition.lastNotice = {
    id: crypto.randomUUID(),
    type,
    title,
    subtitle,
    pointsDelta,
    createdAtMs: Date.now(),
  };
}

function getCurrentPart2Points(part2) {
  const packPoints = PART2_PACKS[part2.pack] || PART2_PACKS[60];
  return packPoints[part2.questionIndex] ?? 20;
}

function serializeRoom(room) {
  const nowMs = Date.now();
  const comp = room.competition;
  const openedCount = comp.part1.pieces.filter(Boolean).length;
  const part2BasePoints = getCurrentPart2Points(comp.part2);

  const players = Array.from(room.players.values())
    .sort((a, b) => a.joinedAt - b.joinedAt)
    .map((p) => {
      const isEliminatedPart1 = comp.part1.eliminatedSessionIds.includes(p.sessionId);
      const isLockedOutCurrentQ = comp.part1.lockedOutSessionIds.includes(p.sessionId);
      const isPart2MainTeam =
        comp.phase === 'PART2_FINISH' && comp.part2.mainTeamSessionId === p.sessionId;
      const hasUsedStar = comp.part2.starUsedBy.includes(p.sessionId);

      return {
        sessionId: p.sessionId,
        name: p.name,
        score: p.score,
        online: p.online,
        flaggedEarlyTap: p.flaggedEarlyTap,
        penaltyRemainingMs: Math.max(0, p.penaltyUntilMs - nowMs),
        isEliminatedPart1,
        isLockedOutCurrentQ,
        isPart2MainTeam,
        hasUsedStar,
      };
    });

  const buzzQueue = room.buzzQueue.map((entry, idx) => ({
    sessionId: entry.sessionId,
    name: entry.name,
    rank: idx + 1,
    buzzedAtMs: entry.buzzedAtMs,
    deltaMs: entry.deltaMs,
    reactionMs: entry.reactionMs,
    buzzType: entry.buzzType || 'QUESTION', // 'QUESTION' | 'BIG_PICTURE' | 'STEAL'
  }));

  const timerRemainingMs =
    comp.timer.active && comp.timer.endsAtMs
      ? Math.max(0, comp.timer.endsAtMs - nowMs)
      : 0;

  return {
    code: room.code,
    status: room.status,
    serverNowMs: nowMs,
    settings: room.settings,
    players,
    buzzQueue,
    activeTurnIndex: room.activeTurnIndex,
    activeWinner: buzzQueue[room.activeTurnIndex] || null,
    firstWinner: buzzQueue[0] || null,
    competition: {
      phase: comp.phase,
      part1: {
        ...comp.part1,
        openedCount,
        bigPictureBonus: getBigPictureBonus(openedCount),
      },
      part2: {
        ...comp.part2,
        packQuestions: PART2_PACKS[comp.part2.pack] || PART2_PACKS[60],
        currentBasePoints: part2BasePoints,
      },
      timer: {
        ...comp.timer,
        remainingMs: timerRemainingMs,
      },
      obs: comp.obs,
      lastNotice: comp.lastNotice,
    },
  };
}

function scheduleSaveStateToDisk() {
  if (saveStateTimer) clearTimeout(saveStateTimer);
  saveStateTimer = setTimeout(() => {
    try {
      const dump = {};
      for (const [code, room] of rooms.entries()) {
        dump[code] = {
          code: room.code,
          hostToken: room.hostToken,
          createdAt: room.createdAt,
          lastActivityAt: room.lastActivityAt,
          settings: room.settings,
          players: Array.from(room.players.values()).map((p) => ({
            sessionId: p.sessionId,
            name: p.name,
            score: p.score,
            joinedAt: p.joinedAt,
          })),
          competition: {
            phase: room.competition.phase,
            part1: room.competition.part1,
            part2: {
              ...room.competition.part2,
              stage: 'IDLE',
            },
            obs: room.competition.obs,
          },
        };
      }
      const tmpPath = `${STATE_FILE_PATH}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(dump, null, 2), 'utf8');
      fs.renameSync(tmpPath, STATE_FILE_PATH);
    } catch (err) {
      console.warn('⚠️ Không thể lưu trạng thái dự phòng:', err.message);
    }
  }, 150);
}

function loadStateFromDisk() {
  try {
    if (fs.existsSync(STATE_FILE_PATH)) {
      const raw = JSON.parse(fs.readFileSync(STATE_FILE_PATH, 'utf8'));
      for (const code of Object.keys(raw)) {
        const saved = raw[code];
        if (!saved?.code || !saved?.hostToken) continue;
        const room = createRoomObject(saved.code, saved.hostToken, null);
        room.createdAt = saved.createdAt || Date.now();
        room.lastActivityAt = Date.now();
        if (saved.settings) {
          room.settings = { ...room.settings, ...saved.settings };
        }
        if (Array.isArray(saved.players)) {
          for (const p of saved.players) {
            room.players.set(p.sessionId, {
              sessionId: p.sessionId,
              name: p.name,
              score: Number(p.score) || 0,
              online: false,
              socketId: null,
              joinedAt: p.joinedAt || Date.now(),
              flaggedEarlyTap: false,
              penaltyUntilMs: 0,
            });
          }
        }
        if (saved.competition) {
          if (saved.competition.phase) room.competition.phase = saved.competition.phase;
          if (saved.competition.part1) {
            room.competition.part1 = { ...room.competition.part1, ...saved.competition.part1 };
          }
          if (saved.competition.part2) {
            room.competition.part2 = { ...room.competition.part2, ...saved.competition.part2 };
          }
          if (saved.competition.obs) {
            room.competition.obs = { ...room.competition.obs, ...saved.competition.obs };
          }
        }
        rooms.set(room.code, room);
      }
    }
  } catch (err) {
    console.warn('⚠️ Bỏ qua file trạng thái cũ bị lỗi:', err.message);
  }

  // Always guarantee the fixed official event room exists on startup
  if (!rooms.has(DEFAULT_EVENT_ROOM_CODE)) {
    const fixedToken = crypto.randomBytes(16).toString('hex');
    const eventRoom = createRoomObject(DEFAULT_EVENT_ROOM_CODE, fixedToken, null);
    rooms.set(DEFAULT_EVENT_ROOM_CODE, eventRoom);
    scheduleSaveStateToDisk();
  }
}

loadStateFromDisk();

function broadcastRoomState(room, eventReason = 'sync') {
  room.lastActivityAt = Date.now();
  const payload = {
    ...serializeRoom(room),
    reason: eventReason,
  };
  io.to(room.code).emit('room:state', payload);
  scheduleSaveStateToDisk();
}

app.get('/api/info', (_req, res) => {
  res.json({
    ok: true,
    serverTimeMs: Date.now(),
    lanIps: getLanIpAddresses(),
    port: Number(PORT),
  });
});

io.on('connection', (socket) => {
  // 1. HOST: Create or Reclaim Room
  socket.on('host:create_or_rejoin', (data = {}, ack) => {
    const requestedCode = typeof data.roomCode === 'string' ? data.roomCode.trim().toUpperCase() : '';
    const requestedToken = typeof data.hostToken === 'string' ? data.hostToken : '';

    let room = requestedCode ? rooms.get(requestedCode) : null;

    if (room && room.hostToken === requestedToken) {
      room.hostSocketId = socket.id;
      room.lastActivityAt = Date.now();
    } else if (rooms.has(DEFAULT_EVENT_ROOM_CODE)) {
      // Automatically attach Host on the BTC machine to the fixed official event room KT2026
      room = rooms.get(DEFAULT_EVENT_ROOM_CODE);
      room.hostSocketId = socket.id;
      room.lastActivityAt = Date.now();
    } else {
      const code = DEFAULT_EVENT_ROOM_CODE || generateRoomCode(5);
      const hostToken = crypto.randomBytes(16).toString('hex');
      room = createRoomObject(code, hostToken, socket.id);
      rooms.set(code, room);
      scheduleSaveStateToDisk();
    }

    socket.join(room.code);
    socketRegistry.set(socket.id, { roomCode: room.code, role: 'host', sessionId: null });

    if (typeof ack === 'function') {
      ack({
        ok: true,
        roomCode: room.code,
        hostToken: room.hostToken,
        lanIps: getLanIpAddresses(),
        room: serializeRoom(room),
      });
    }
  });

  // 2. HOST: Force create brand new room
  socket.on('host:new_room', (_data, ack) => {
    const prev = socketRegistry.get(socket.id);
    if (prev?.roomCode) {
      socket.leave(prev.roomCode);
    }

    const code = generateRoomCode(5);
    const hostToken = crypto.randomBytes(16).toString('hex');
    const room = createRoomObject(code, hostToken, socket.id);
    rooms.set(code, room);
    socket.join(code);
    socketRegistry.set(socket.id, { roomCode: code, role: 'host', sessionId: null });

    if (typeof ack === 'function') {
      ack({
        ok: true,
        roomCode: room.code,
        hostToken: room.hostToken,
        lanIps: getLanIpAddresses(),
        room: serializeRoom(room),
      });
    }
  });

  function verifyHost(roomCode, hostToken) {
    const code = typeof roomCode === 'string' ? roomCode.trim().toUpperCase() : '';
    const room = rooms.get(code);
    if (!room || room.hostToken !== hostToken) return null;
    return room;
  }

  // 3. PROJECTOR / OBS SCREEN: Join room in read-only display mode
  socket.on('screen:join', (data = {}, ack) => {
    const code = typeof data.roomCode === 'string' ? data.roomCode.trim().toUpperCase() : '';
    const room = rooms.get(code);
    if (!room) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Không tìm thấy phòng thi này!' });
      return;
    }

    socket.join(code);
    socketRegistry.set(socket.id, { roomCode: code, role: 'screen', sessionId: null });

    if (typeof ack === 'function') {
      ack({
        ok: true,
        lanIps: getLanIpAddresses(),
        room: serializeRoom(room),
      });
    }
  });

  // 4. PLAYER: Join or Reconnect with persistent sessionId
  socket.on('player:join', (data = {}, ack) => {
    const code = typeof data.roomCode === 'string' ? data.roomCode.trim().toUpperCase() : '';
    const rawName = typeof data.name === 'string' ? data.name.trim() : '';
    let sessionId = typeof data.sessionId === 'string' && data.sessionId.trim() ? data.sessionId.trim() : '';

    const room = rooms.get(code);
    if (!room) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Mã phòng không tồn tại hoặc đã đóng!' });
      return;
    }

    if (!sessionId) {
      sessionId = crypto.randomUUID();
    }

    const existingPlayer = room.players.get(sessionId);
    const cleanName = rawName.slice(0, 40) || existingPlayer?.name || '';

    if (!cleanName) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Vui lòng nhập Tên đội / Tên thí sinh!' });
      return;
    }

    for (const [otherSessionId, otherPlayer] of room.players.entries()) {
      if (otherSessionId !== sessionId && otherPlayer.name.toLowerCase() === cleanName.toLowerCase()) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: `Tên "${cleanName}" đã có đội sử dụng trong phòng này!` });
        }
        return;
      }
    }

    if (existingPlayer) {
      if (existingPlayer.socketId && existingPlayer.socketId !== socket.id) {
        socketRegistry.delete(existingPlayer.socketId);
      }
      existingPlayer.name = cleanName;
      existingPlayer.online = true;
      existingPlayer.socketId = socket.id;
      for (const q of room.buzzQueue) {
        if (q.sessionId === sessionId) q.name = cleanName;
      }
    } else {
      room.players.set(sessionId, {
        sessionId,
        name: cleanName,
        score: 0,
        online: true,
        socketId: socket.id,
        joinedAt: Date.now(),
        flaggedEarlyTap: false,
        penaltyUntilMs: 0,
      });
    }

    socket.join(code);
    socketRegistry.set(socket.id, { roomCode: code, role: 'player', sessionId });

    broadcastRoomState(room, 'player_joined');

    if (typeof ack === 'function') {
      ack({
        ok: true,
        sessionId,
        room: serializeRoom(room),
      });
    }
  });

  // 5. PLAYER: Buzz! (Supports QUESTION, BIG_PICTURE in Part 1, and STEAL in Part 2)
  socket.on('player:buzz', (data = {}, ack) => {
    const arrivalNs = process.hrtime.bigint();
    const arrivalMs = Date.now();

    const reg = socketRegistry.get(socket.id);
    const code = reg?.roomCode || (typeof data.roomCode === 'string' ? data.roomCode.trim().toUpperCase() : '');
    const sessionId = reg?.sessionId || data.sessionId;
    const requestedType = data.buzzType === 'BIG_PICTURE' ? 'BIG_PICTURE' : 'QUESTION';

    const room = rooms.get(code);
    if (!room || !sessionId) {
      if (typeof ack === 'function') ack({ ok: false, reason: 'invalid_session' });
      return;
    }

    const player = room.players.get(sessionId);
    if (!player) {
      if (typeof ack === 'function') ack({ ok: false, reason: 'kicked_or_missing' });
      return;
    }

    const comp = room.competition;

    // --- RULE CHECK 1: Part 1 Eliminated (guessed Big Picture wrong) ---
    if (comp.phase === 'PART1_INSIGHT' && comp.part1.eliminatedSessionIds.includes(sessionId)) {
      if (typeof ack === 'function') {
        ack({
          ok: false,
          reason: 'eliminated_part1',
          message: 'Đội bạn đã mất quyền tham gia tiếp Phần 1 do đoán sai bức tranh chủ đề.',
        });
      }
      return;
    }

    // --- RULE CHECK 2: Part 1 Big Picture Claim (Allowed anytime in Part 1 if nobody is currently answering!) ---
    if (requestedType === 'BIG_PICTURE') {
      if (comp.phase !== 'PART1_INSIGHT' || !comp.part1.allowBigPictureAnytime) {
        if (typeof ack === 'function') ack({ ok: false, reason: 'big_picture_disabled' });
        return;
      }
      if (comp.part1.bigPictureSolvedBy) {
        if (typeof ack === 'function') ack({ ok: false, reason: 'big_picture_already_solved' });
        return;
      }
      // Cannot interrupt if another team already holds the buzz lock
      if (room.buzzQueue.length > 0) {
        if (typeof ack === 'function') ack({ ok: false, reason: 'already_locked' });
        return;
      }

      const entry = {
        sessionId: player.sessionId,
        name: player.name,
        rank: 1,
        buzzedAtNs: arrivalNs,
        buzzedAtMs: arrivalMs,
        deltaMs: 0,
        reactionMs: room.unlockedAtNs ? Math.max(0, Math.round(Number(arrivalNs - room.unlockedAtNs) / 1e6)) : 0,
        buzzType: 'BIG_PICTURE',
      };

      room.buzzQueue = [entry];
      room.activeTurnIndex = 0;
      room.status = 'LOCKED';

      const openedCount = comp.part1.pieces.filter(Boolean).length;
      const bonus = getBigPictureBonus(openedCount);

      // Rules: 10 seconds to give a single Big Picture answer
      startRoomTimer(room, 10, `Đoán Bức Tranh (+${bonus}đ)`, false);
      setNotice(
        room,
        'big_picture',
        `${player.name} XIN ĐOÁN BỨC TRANH CHỦ ĐỀ!`,
        `10 giây đưa ra 1 đáp án duy nhất • Thưởng +${bonus} điểm`
      );

      io.to(room.code).emit('room:first_buzz', {
        buzzType: 'BIG_PICTURE',
        winner: {
          sessionId: entry.sessionId,
          name: entry.name,
          reactionMs: entry.reactionMs,
          buzzType: 'BIG_PICTURE',
        },
      });
      broadcastRoomState(room, 'big_picture_buzz');

      if (typeof ack === 'function') {
        ack({ ok: true, rank: 1, deltaMs: 0, buzzType: 'BIG_PICTURE' });
      }
      return;
    }

    // --- RULE CHECK 3: Locked out on current question (answered wrong or false-start disqualified) ---
    if (
      (comp.phase === 'PART1_INSIGHT' || comp.phase === 'PART2_FINISH') &&
      comp.part1.lockedOutSessionIds.includes(sessionId)
    ) {
      if (typeof ack === 'function') {
        ack({
          ok: false,
          reason: 'locked_out_question',
          message: 'Đội bạn đã mất quyền bấm chuông ở câu hỏi hiện tại.',
        });
      }
      return;
    }

    // --- RULE CHECK 4: Part 2 Main Team cannot steal their own question ---
    if (comp.phase === 'PART2_FINISH' && comp.part2.mainTeamSessionId === sessionId) {
      if (typeof ack === 'function') {
        ack({
          ok: false,
          reason: 'main_team_no_buzz',
          message: 'Đội bạn đang là đội thi chính — chỉ 3 đội còn lại được bấm chuông giành quyền.',
        });
      }
      return;
    }

    // --- STANDARD BUZZ VALIDATION (False Start / Locked / Penalty / Anti-Spam) ---
    if (room.status === 'LOCKED') {
      const fsMode = room.settings.falseStartMode || (room.settings.falseStartPenalty ? 'PENALTY_2S' : 'IGNORE');
      if (fsMode === 'LOCKOUT_ROUND') {
        if (!comp.part1.lockedOutSessionIds.includes(sessionId)) {
          comp.part1.lockedOutSessionIds.push(sessionId);
          setNotice(
            room,
            'wrong',
            `${player.name} BẤM TRƯỚC HIỆU LỆNH MC`,
            'Phạm quy bấm trước khi MC nói dứt câu hiệu lệnh — Mất quyền bấm ở lượt này!'
          );
          broadcastRoomState(room, 'false_start_lockout');
        }
        if (typeof ack === 'function') {
          ack({
            ok: false,
            reason: 'false_start',
            message: 'Phạm quy bấm trước khi MC dứt hiệu lệnh! Bạn mất quyền ở câu này.',
          });
        }
        return;
      }
      if (fsMode === 'PENALTY_2S' && room.settings.falseStartPenalty) {
        if (!player.flaggedEarlyTap) {
          player.flaggedEarlyTap = true;
          broadcastRoomState(room, 'false_start_flagged');
        }
        if (typeof ack === 'function') {
          ack({
            ok: false,
            reason: 'false_start',
            message: 'Bấm sớm trước hiệu lệnh MC! Đội bạn sẽ bị khóa phạt 2 giây khi mở chuông.',
          });
        }
        return;
      }
      if (typeof ack === 'function') ack({ ok: false, reason: 'locked' });
      return;
    }

    const effectiveMode = comp.phase === 'FREE' ? room.settings.mode : 'SINGLE';

    if (room.status !== 'READY' && !(room.status === 'BUZZED' && effectiveMode === 'QUEUE')) {
      if (typeof ack === 'function') ack({ ok: false, reason: 'already_locked' });
      return;
    }

    if (player.penaltyUntilMs > arrivalMs) {
      const remainingMs = player.penaltyUntilMs - arrivalMs;
      if (typeof ack === 'function') {
        ack({ ok: false, reason: 'penalized', penaltyRemainingMs: remainingMs });
      }
      return;
    }

    if (room.buzzQueue.some((entry) => entry.sessionId === sessionId)) {
      if (typeof ack === 'function') ack({ ok: false, reason: 'already_buzzed' });
      return;
    }

    if (
      effectiveMode === 'QUEUE' &&
      room.settings.maxQueueSize > 0 &&
      room.buzzQueue.length >= room.settings.maxQueueSize
    ) {
      if (typeof ack === 'function') ack({ ok: false, reason: 'queue_full' });
      return;
    }

    // VALID BUZZ!
    const isFirst = room.buzzQueue.length === 0;
    const firstBuzzNs = isFirst ? arrivalNs : room.buzzQueue[0].buzzedAtNs;
    const deltaMs = isFirst ? 0 : Number(arrivalNs - firstBuzzNs) / 1e6;
    const reactionMs = room.unlockedAtNs ? Number(arrivalNs - room.unlockedAtNs) / 1e6 : 0;

    const buzzType = comp.phase === 'PART2_FINISH' ? 'STEAL' : 'QUESTION';

    const entry = {
      sessionId: player.sessionId,
      name: player.name,
      rank: room.buzzQueue.length + 1,
      buzzedAtNs: arrivalNs,
      buzzedAtMs: arrivalMs,
      deltaMs: isFirst ? 0 : Math.max(1, Math.round(deltaMs)),
      reactionMs: Math.max(0, Math.round(reactionMs)),
      buzzType,
    };

    room.buzzQueue.push(entry);

    if (isFirst) {
      room.activeTurnIndex = 0;
      if (effectiveMode === 'SINGLE') {
        room.status = 'LOCKED';
        // Stop countdown timer immediately when someone claims the buzzer (MC pauses reading/video!)
        clearRoomTimer(room);
      } else {
        room.status = 'BUZZED';
      }

      if (comp.phase === 'PART2_FINISH') {
        comp.part2.stage = 'STEAL_BUZZED';
      }
    }

    if (room.status === 'BUZZED' && effectiveMode === 'QUEUE') {
      const onlineCount = Array.from(room.players.values()).filter((p) => p.online).length;
      const hitMax = room.settings.maxQueueSize > 0 && room.buzzQueue.length >= room.settings.maxQueueSize;
      const allOnlineBuzzed = onlineCount > 0 && room.buzzQueue.length >= onlineCount;
      if (hitMax || allOnlineBuzzed) {
        room.status = 'LOCKED';
      }
    }

    if (isFirst) {
      io.to(room.code).emit('room:first_buzz', {
        buzzType,
        winner: {
          sessionId: entry.sessionId,
          name: entry.name,
          reactionMs: entry.reactionMs,
          buzzType,
        },
      });
    }

    broadcastRoomState(room, isFirst ? 'first_buzz' : 'queue_buzz');

    if (typeof ack === 'function') {
      ack({
        ok: true,
        rank: entry.rank,
        deltaMs: entry.deltaMs,
        reactionMs: entry.reactionMs,
        buzzType,
      });
    }
  });

  // Helper to unlock buzzer with optional countdown timer & false-start penalty
  function unlockRoomBuzzer(room, timerSec = 0, timerLabel = '') {
    const nowMs = Date.now();
    const nowNs = process.hrtime.bigint();

    room.status = 'READY';
    room.buzzQueue = [];
    room.activeTurnIndex = 0;
    room.unlockedAtNs = nowNs;
    room.unlockedAtMs = nowMs;
    room.competition.lastNotice = null;

    const penaltyMs = room.settings.penaltyDurationMs || 2000;
    let maxPenaltyApplied = 0;

    for (const player of room.players.values()) {
      if (room.settings.falseStartPenalty && player.flaggedEarlyTap) {
        player.penaltyUntilMs = nowMs + penaltyMs;
        player.flaggedEarlyTap = false;
        maxPenaltyApplied = Math.max(maxPenaltyApplied, penaltyMs);
      } else {
        player.flaggedEarlyTap = false;
      }
    }

    if (timerSec > 0) {
      startRoomTimer(room, timerSec, timerLabel || `${timerSec} giây bấm chuông`, true);
    } else {
      clearRoomTimer(room);
    }

    broadcastRoomState(room, 'unlocked');

    if (maxPenaltyApplied > 0) {
      setTimeout(() => {
        const currentRoom = rooms.get(room.code);
        if (currentRoom && (currentRoom.status === 'READY' || currentRoom.status === 'BUZZED')) {
          broadcastRoomState(currentRoom, 'penalty_expired');
        }
      }, maxPenaltyApplied + 30);
    }
  }

  // 6. STANDARD HOST CONTROLS: Unlock / Open Reading-Video / Lock / Reset / Next Turn
  socket.on('host:unlock', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;

    const comp = room.competition;
    const noTimer = Boolean(data.noTimer); // Used in Part 1 while MC is reading / video is playing!
    let durationSec = noTimer ? 0 : Number(data.durationSec) || 0;
    let label = typeof data.label === 'string' ? data.label : '';

    if (comp.phase === 'PART2_FINISH') {
      comp.part2.stage = 'STEAL_OPEN';
    }

    if (!noTimer && durationSec === 0) {
      if (comp.phase === 'PART1_INSIGHT') {
        const isRebound = comp.part1.lockedOutSessionIds.length > 0;
        durationSec = isRebound ? 10 : 15;
        label = isRebound ? 'Cơ hội cho các đội còn lại (10s)' : 'Suy nghĩ & bấm chuông (15s)';
      } else if (comp.phase === 'PART2_FINISH') {
        durationSec = 5;
        label = 'Giành quyền trả lời (5s)';
      }
    }

    // If buzzer was ALREADY open in Part 1 reading/video mode and Host hits Space to start the 15s countdown,
    // seamlessly attach the 15s timer without wiping any existing unlocked timestamp!
    if (!noTimer && durationSec > 0 && room.status === 'READY' && room.buzzQueue.length === 0) {
      startRoomTimer(room, durationSec, label || `${durationSec} giây bấm chuông`, true);
      broadcastRoomState(room, 'timer_started_on_open_buzzer');
      return;
    }

    unlockRoomBuzzer(room, durationSec, label);
  });

  // Convert a normal buzz in Part 1 into a Big Picture 10s attempt (if contestant pressed main button & declared Big Picture)
  socket.on('host:part1_convert_to_big_picture', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room || room.competition.phase !== 'PART1_INSIGHT') return;
    const active = room.buzzQueue[room.activeTurnIndex];
    if (!active || active.buzzType === 'BIG_PICTURE') return;

    active.buzzType = 'BIG_PICTURE';
    const openedCount = room.competition.part1.pieces.filter(Boolean).length;
    const bonus = getBigPictureBonus(openedCount);

    startRoomTimer(room, 10, `Đoán Bức Tranh (+${bonus}đ)`, false);
    setNotice(
      room,
      'big_picture',
      `${active.name} XIN ĐOÁN BỨC TRANH CHỦ ĐỀ!`,
      `10 giây đưa ra 1 đáp án duy nhất • Thưởng +${bonus} điểm`
    );
    io.to(room.code).emit('room:first_buzz', {
      buzzType: 'BIG_PICTURE',
      winner: {
        sessionId: active.sessionId,
        name: active.name,
        reactionMs: active.reactionMs,
        buzzType: 'BIG_PICTURE',
      },
    });
    broadcastRoomState(room, 'converted_to_big_picture');
  });

  socket.on('host:lock', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;

    room.status = 'LOCKED';
    clearRoomTimer(room);
    for (const player of room.players.values()) {
      player.flaggedEarlyTap = false;
      player.penaltyUntilMs = 0;
    }

    broadcastRoomState(room, 'locked');
  });

  socket.on('host:reset', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;

    room.status = 'LOCKED';
    room.unlockedAtNs = null;
    room.unlockedAtMs = null;
    room.buzzQueue = [];
    room.activeTurnIndex = 0;
    clearRoomTimer(room);
    room.competition.lastNotice = null;
    room.competition.part1.lockedOutSessionIds = [];

    if (room.competition.phase === 'PART2_FINISH') {
      room.competition.part2.stage = 'IDLE';
    }

    for (const player of room.players.values()) {
      player.flaggedEarlyTap = false;
      player.penaltyUntilMs = 0;
    }

    broadcastRoomState(room, 'reset');
  });

  socket.on('host:next_turn', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;

    if (room.buzzQueue.length > 0 && room.activeTurnIndex + 1 < room.buzzQueue.length) {
      room.activeTurnIndex += 1;
      const nextTeam = room.buzzQueue[room.activeTurnIndex];
      io.to(room.code).emit('room:turn_changed', {
        activeTurnIndex: room.activeTurnIndex,
        activeWinner: {
          sessionId: nextTeam.sessionId,
          name: nextTeam.name,
          rank: room.activeTurnIndex + 1,
          deltaMs: nextTeam.deltaMs,
        },
      });
      broadcastRoomState(room, 'turn_changed');
    }
  });

  socket.on('host:select_turn', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;
    const index = Number(data.index);
    if (Number.isInteger(index) && index >= 0 && index < room.buzzQueue.length) {
      room.activeTurnIndex = index;
      broadcastRoomState(room, 'turn_changed');
    }
  });

  // 7. COMPETITION PHASE & OBS CONTROLS ("NHÌN LẠI KINH TẾ 2026")
  socket.on('host:set_phase', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;
    const { phase } = data;
    if (!['PART1_INSIGHT', 'PART2_FINISH', 'FREE'].includes(phase)) return;

    room.competition.phase = phase;
    room.status = 'LOCKED';
    room.buzzQueue = [];
    room.activeTurnIndex = 0;
    room.competition.part1.lockedOutSessionIds = [];
    room.competition.part2.stage = 'IDLE';
    room.competition.lastNotice = null;
    clearRoomTimer(room);

    if (phase === 'FREE') {
      room.settings.mode = 'QUEUE';
    } else {
      room.settings.mode = 'SINGLE';
    }

    broadcastRoomState(room, 'phase_changed');
  });

  socket.on('host:update_obs', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;
    const obs = data.obs || {};
    if (typeof obs.showScoreboard === 'boolean') room.competition.obs.showScoreboard = obs.showScoreboard;
    if (typeof obs.showTimer === 'boolean') room.competition.obs.showTimer = obs.showTimer;
    if (typeof obs.showRoundBanner === 'boolean') room.competition.obs.showRoundBanner = obs.showRoundBanner;
    if (typeof obs.showQrOverlay === 'boolean') room.competition.obs.showQrOverlay = obs.showQrOverlay;

    broadcastRoomState(room, 'obs_updated');
  });

  socket.on('host:clear_notice', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;
    room.competition.lastNotice = null;
    broadcastRoomState(room, 'notice_cleared');
  });

  // --- PART 1: INSIGHT CHECK ACTIONS ---
  socket.on('host:part1_select_piece', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;
    const idx = Number(data.index);
    if (Number.isInteger(idx) && idx >= 0 && idx < 9) {
      room.competition.part1.selectedPieceIndex = idx;
      broadcastRoomState(room, 'piece_selected');
    }
  });

  socket.on('host:part1_toggle_piece', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;
    const idx = Number(data.index);
    if (Number.isInteger(idx) && idx >= 0 && idx < 9) {
      room.competition.part1.pieces[idx] = !room.competition.part1.pieces[idx];
      broadcastRoomState(room, 'piece_toggled');
    }
  });

  socket.on('host:part1_draw_chooser', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;
    const eligible = Array.from(room.players.values()).filter(
      (p) => !room.competition.part1.eliminatedSessionIds.includes(p.sessionId)
    );
    if (eligible.length === 0) return;
    const picked = eligible[Math.floor(Math.random() * eligible.length)];
    room.competition.part1.chooserSessionId = picked.sessionId;
    setNotice(room, 'info', `Bốc thăm chọn mảnh ghép: ${picked.name}`, 'Mời đội chọn 1 ô mảnh ghép muốn lật!');
    broadcastRoomState(room, 'chooser_drawn');
  });

  socket.on('host:part1_judge', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;
    const active = room.buzzQueue[room.activeTurnIndex];
    if (!active) return;

    const player = room.players.get(active.sessionId);
    if (!player) return;

    const outcome = data.outcome; // 'correct' | 'wrong'
    clearRoomTimer(room);

    if (active.buzzType === 'BIG_PICTURE') {
      const openedCount = room.competition.part1.pieces.filter(Boolean).length;
      const bonus = getBigPictureBonus(openedCount);

      if (outcome === 'correct') {
        player.score += bonus;
        room.competition.part1.bigPictureSolvedBy = player.sessionId;
        room.competition.part1.pieces = Array(9).fill(true);
        room.buzzQueue = [];
        room.status = 'LOCKED';
        setNotice(
          room,
          'correct',
          `${player.name} ĐOÁN ĐÚNG BỨC TRANH CHỦ ĐỀ!`,
          `Nhận trọn vẹn +${bonus} điểm thưởng`,
          bonus
        );
        io.to(room.code).emit('room:judge_result', { outcome: 'correct', points: bonus, isBigPicture: true });
      } else {
        if (!room.competition.part1.eliminatedSessionIds.includes(player.sessionId)) {
          room.competition.part1.eliminatedSessionIds.push(player.sessionId);
        }
        room.buzzQueue = [];
        room.status = 'LOCKED';
        setNotice(
          room,
          'wrong',
          `${player.name} ĐOÁN SAI BỨC TRANH CHỦ ĐỀ`,
          'Đội mất quyền tham gia tiếp Phần 1 — Các đội còn lại tiếp tục!'
        );
        io.to(room.code).emit('room:judge_result', { outcome: 'wrong', points: 0, isBigPicture: true });
      }
      broadcastRoomState(room, 'part1_big_picture_judged');
      return;
    }

    // Normal Piece Question (+10 or lock out for current question & prepare 10s rebound)
    if (outcome === 'correct') {
      player.score += 10;
      const pieceIdx =
        typeof data.pieceIndex === 'number'
          ? data.pieceIndex
          : room.competition.part1.selectedPieceIndex;
      if (pieceIdx >= 0 && pieceIdx < 9) {
        room.competition.part1.pieces[pieceIdx] = true;
      }
      room.competition.part1.chooserSessionId = player.sessionId;
      room.competition.part1.lockedOutSessionIds = [];
      room.buzzQueue = [];
      room.status = 'LOCKED';

      setNotice(
        room,
        'correct',
        `${player.name} TRẢ LỜI CHÍNH XÁC!`,
        `+10 điểm • Mảnh ghép #${pieceIdx + 1} được lật mở & giữ quyền chọn ô tiếp theo`,
        10
      );
      io.to(room.code).emit('room:judge_result', { outcome: 'correct', points: 10 });
    } else {
      if (!room.competition.part1.lockedOutSessionIds.includes(player.sessionId)) {
        room.competition.part1.lockedOutSessionIds.push(player.sessionId);
      }
      room.buzzQueue = [];
      room.status = 'LOCKED';

      const remainingTeams = Array.from(room.players.values()).filter(
        (p) =>
          !room.competition.part1.lockedOutSessionIds.includes(p.sessionId) &&
          !room.competition.part1.eliminatedSessionIds.includes(p.sessionId)
      );

      if (remainingTeams.length === 0) {
        room.competition.part1.chooserSessionId = null;
      }

      setNotice(
        room,
        'wrong',
        `${player.name} TRẢ LỜI CHƯA CHÍNH XÁC`,
        remainingTeams.length > 0
          ? 'Đội mất quyền câu này • Chờ MC dứt hiệu lệnh rồi nhấn [Space] mở 10s cho các đội còn lại!'
          : 'Cả 4 đội chưa có đáp án đúng — Mảnh ghép tạm đóng • BTC bấm [Bốc thăm chọn mảnh] cho lượt kế tiếp!'
      );
      io.to(room.code).emit('room:judge_result', { outcome: 'wrong', points: 0 });
    }

    broadcastRoomState(room, 'part1_judged');
  });

  socket.on('host:part1_restore_team', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;
    const sid = data.sessionId;
    room.competition.part1.eliminatedSessionIds =
      room.competition.part1.eliminatedSessionIds.filter((id) => id !== sid);
    room.competition.part1.lockedOutSessionIds =
      room.competition.part1.lockedOutSessionIds.filter((id) => id !== sid);
    broadcastRoomState(room, 'part1_team_restored');
  });

  // --- PART 2: HEAD TO FINISH ACTIONS ---
  socket.on('host:part2_setup', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;

    const p2 = room.competition.part2;
    if (data.mainTeamSessionId !== undefined) {
      p2.mainTeamSessionId = data.mainTeamSessionId || null;
      p2.starActive = false;
      p2.stage = 'IDLE';
    }
    if ([40, 60, 80].includes(Number(data.pack))) {
      p2.pack = Number(data.pack);
    }
    if ([0, 1, 2].includes(Number(data.questionIndex))) {
      p2.questionIndex = Number(data.questionIndex);
      p2.starActive = false;
      p2.stage = 'IDLE';
    }

    room.status = 'LOCKED';
    room.buzzQueue = [];
    room.competition.part1.lockedOutSessionIds = [];
    clearRoomTimer(room);
    room.competition.lastNotice = null;
    broadcastRoomState(room, 'part2_updated');
  });

  socket.on('host:part2_toggle_star', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;

    const p2 = room.competition.part2;
    if (!p2.mainTeamSessionId) return;
    // Per rules: Star of Hope MUST be placed BEFORE MC reads/opens the question
    if (p2.stage !== 'IDLE') return;

    // Enforce max 1 Star of Hope per team (unless toggling off before judging)
    if (!p2.starActive && p2.starUsedBy.includes(p2.mainTeamSessionId)) {
      return;
    }

    p2.starActive = !p2.starActive;
    if (p2.starActive) {
      const team = room.players.get(p2.mainTeamSessionId);
      setNotice(
        room,
        'star',
        `⭐ NGÔI SAO HY VỌNG — ${team?.name || ''}`,
        `Đúng: +${getCurrentPart2Points(p2) * 2}đ • Sai: -${getCurrentPart2Points(p2)}đ`
      );
      io.to(room.code).emit('room:star_activated', { teamName: team?.name || '' });
    } else {
      room.competition.lastNotice = null;
    }

    broadcastRoomState(room, 'part2_star_toggled');
  });

  socket.on('host:part2_open_question', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;

    const p2 = room.competition.part2;
    if (!p2.mainTeamSessionId) return;

    clearRoomTimer(room);
    room.status = 'LOCKED';
    room.buzzQueue = [];
    p2.stage = 'MAIN_READING';
    room.competition.lastNotice = null;

    broadcastRoomState(room, 'part2_question_opened');
  });

  socket.on('host:part2_start_main_timer', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;

    const p2 = room.competition.part2;
    if (!p2.mainTeamSessionId) return;

    const requestedSec = Number(data.durationSec);
    const durationSec =
      Number.isFinite(requestedSec) && requestedSec >= 5 && requestedSec <= 180
        ? requestedSec
        : 15;

    room.status = 'LOCKED';
    room.buzzQueue = [];
    p2.stage = 'MAIN_THINKING';
    room.competition.lastNotice = null;

    const team = room.players.get(p2.mainTeamSessionId);
    const pts = getCurrentPart2Points(p2);
    startRoomTimer(
      room,
      durationSec,
      `${team?.name || 'Đội chính'} trả lời (${pts}đ${p2.starActive ? ' ⭐' : ''})`,
      false
    );

    broadcastRoomState(room, 'part2_main_started');
  });

  socket.on('host:part2_extend_timer', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;

    const addSec = Number(data.addSec) || 10;
    const t = room.competition.timer;
    const now = Date.now();
    const currentRemSec =
      t.active && t.endsAtMs ? Math.max(0, (t.endsAtMs - now) / 1000) : 0;
    const nextSec = Math.min(180, Math.round((currentRemSec + addSec) * 10) / 10);
    if (nextSec <= 0) return;

    const p2 = room.competition.part2;
    if (p2.stage === 'IDLE' || p2.stage === 'MAIN_READING') {
      p2.stage = 'MAIN_THINKING';
    }
    const team = room.players.get(p2.mainTeamSessionId);
    const pts = getCurrentPart2Points(p2);
    startRoomTimer(
      room,
      nextSec,
      t.label || `${team?.name || 'Đội chính'} trả lời (${pts}đ)`,
      Boolean(t.autoLockOnExpire)
    );

    broadcastRoomState(room, 'part2_timer_extended');
  });

  socket.on('host:part2_main_judge', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;

    const p2 = room.competition.part2;
    const mainTeam = room.players.get(p2.mainTeamSessionId);
    if (!mainTeam) return;

    const basePts = getCurrentPart2Points(p2);
    const usedStar = p2.starActive;
    clearRoomTimer(room);

    if (usedStar && !p2.starUsedBy.includes(mainTeam.sessionId)) {
      p2.starUsedBy.push(mainTeam.sessionId);
    }

    if (data.outcome === 'correct') {
      const gained = usedStar ? basePts * 2 : basePts;
      mainTeam.score += gained;
      p2.starActive = false;
      p2.stage = 'QUESTION_DONE';

      setNotice(
        room,
        'correct',
        `${mainTeam.name} TRẢ LỜI CHÍNH XÁC!`,
        usedStar ? `⭐ Nhân đôi Ngôi sao hy vọng: +${gained} điểm!` : `Nhận trọn vẹn +${gained} điểm`,
        gained
      );
      io.to(room.code).emit('room:judge_result', { outcome: 'correct', points: gained });
    } else {
      const penalty = usedStar ? -basePts : 0;
      if (penalty !== 0) {
        mainTeam.score += penalty;
      }
      p2.starActive = false;
      p2.stage = 'STEAL_WAIT';
      room.status = 'LOCKED';
      room.buzzQueue = [];
      room.competition.part1.lockedOutSessionIds = [];

      setNotice(
        room,
        'wrong',
        `${mainTeam.name} TRẢ LỜI SAI / HẾT GIỜ`,
        usedStar
          ? `⭐ Trừ ${basePts}đ Ngôi sao hy vọng • Chờ MC dứt hiệu lệnh để 3 đội còn lại bấm chuông trong 5s!`
          : `Chờ MC dứt hiệu lệnh rồi nhấn [Space] mở chuông cướp quyền (5s) cho 3 đội còn lại!`,
        penalty !== 0 ? penalty : null
      );
      io.to(room.code).emit('room:judge_result', { outcome: 'wrong', points: penalty });
    }

    broadcastRoomState(room, 'part2_main_judged');
  });

  socket.on('host:part2_steal_judge', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;

    const active = room.buzzQueue[room.activeTurnIndex];
    if (!active) return;
    const stealer = room.players.get(active.sessionId);
    if (!stealer) return;

    const basePts = getCurrentPart2Points(room.competition.part2);
    clearRoomTimer(room);

    if (data.outcome === 'correct') {
      stealer.score += basePts;
      setNotice(
        room,
        'correct',
        `${stealer.name} GIÀNH ĐIỂM THÀNH CÔNG!`,
        `Cộng đúng điểm gốc câu hỏi: +${basePts} điểm`,
        basePts
      );
      io.to(room.code).emit('room:judge_result', { outcome: 'correct', points: basePts });
    } else {
      const halfLoss = Math.round(basePts * 0.5);
      stealer.score -= halfLoss;
      setNotice(
        room,
        'wrong',
        `${stealer.name} TRẢ LỜI CHƯA CHÍNH XÁC`,
        `Bị trừ 50% số điểm gốc câu hỏi: -${halfLoss} điểm`,
        -halfLoss
      );
      io.to(room.code).emit('room:judge_result', { outcome: 'wrong', points: -halfLoss });
    }

    room.buzzQueue = [];
    room.status = 'LOCKED';
    room.competition.part2.stage = 'QUESTION_DONE';

    broadcastRoomState(room, 'part2_steal_judged');
  });

  // 8. SETTINGS / SCORE / KICK
  socket.on('host:update_settings', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;

    const {
      mode,
      falseStartPenalty,
      falseStartMode,
      penaltyDurationMs,
      maxQueueSize,
      publicBaseUrl,
    } = data.settings || {};
    if (mode === 'QUEUE' || mode === 'SINGLE') {
      room.settings.mode = mode;
    }
    if (['PENALTY_2S', 'LOCKOUT_ROUND', 'IGNORE'].includes(falseStartMode)) {
      room.settings.falseStartMode = falseStartMode;
      room.settings.falseStartPenalty = falseStartMode === 'PENALTY_2S';
      if (falseStartMode !== 'PENALTY_2S') {
        for (const p of room.players.values()) {
          p.flaggedEarlyTap = false;
          p.penaltyUntilMs = 0;
        }
      }
    }
    if (typeof publicBaseUrl === 'string') {
      room.settings.publicBaseUrl = publicBaseUrl.trim().replace(/\/$/, '');
    }
    if (typeof falseStartPenalty === 'boolean') {
      room.settings.falseStartPenalty = falseStartPenalty;
      if (!falseStartPenalty) {
        for (const p of room.players.values()) {
          p.flaggedEarlyTap = false;
          p.penaltyUntilMs = 0;
        }
      }
    }
    if (typeof penaltyDurationMs === 'number' && penaltyDurationMs >= 500 && penaltyDurationMs <= 10000) {
      room.settings.penaltyDurationMs = penaltyDurationMs;
    }
    if (typeof maxQueueSize === 'number' && maxQueueSize >= 0 && maxQueueSize <= 50) {
      room.settings.maxQueueSize = maxQueueSize;
    }

    broadcastRoomState(room, 'settings_updated');
  });

  socket.on('host:update_score', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;

    const player = room.players.get(data.sessionId);
    if (!player) return;

    if (typeof data.delta === 'number') {
      player.score += data.delta;
    } else if (typeof data.score === 'number') {
      player.score = data.score;
    }

    broadcastRoomState(room, 'score_updated');
  });

  socket.on('host:reset_scores', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;

    for (const p of room.players.values()) {
      p.score = 0;
      p.flaggedEarlyTap = false;
      p.penaltyUntilMs = 0;
    }
    broadcastRoomState(room, 'score_reset');
  });

  // Full rehearsal reset: keeps connected 4 teams, resets all scores, 9 puzzle pieces, eliminations & Stars of Hope
  socket.on('host:reset_full_competition', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;

    clearRoomTimer(room);
    room.status = 'LOCKED';
    room.buzzQueue = [];
    room.activeTurnIndex = 0;

    const currentObs = room.competition.obs;
    room.competition = createInitialCompetitionState();
    room.competition.obs = currentObs;

    for (const p of room.players.values()) {
      p.score = 0;
      p.flaggedEarlyTap = false;
      p.penaltyUntilMs = 0;
    }

    setNotice(room, 'info', 'ĐÃ ĐẶT LẠI TOÀN BỘ CUỘC THI VỀ VẠCH XUẤT PHÁT', 'Sẵn sàng bắt đầu Vòng 2: Game On!');
    broadcastRoomState(room, 'full_competition_reset');
  });

  socket.on('host:kick_player', (data = {}) => {
    const room = verifyHost(data.roomCode, data.hostToken);
    if (!room) return;

    const targetSessionId = data.sessionId;
    const player = room.players.get(targetSessionId);
    if (!player) return;

    if (player.socketId) {
      io.to(player.socketId).emit('player:kicked', {
        message: 'Bạn đã bị Quản trò (Host) mời ra khỏi phòng.',
      });
      const targetSocket = io.sockets.sockets.get(player.socketId);
      if (targetSocket) {
        targetSocket.leave(room.code);
      }
      socketRegistry.delete(player.socketId);
    }

    room.players.delete(targetSessionId);
    room.buzzQueue = room.buzzQueue
      .filter((entry) => entry.sessionId !== targetSessionId)
      .map((entry, idx, arr) => ({
        ...entry,
        rank: idx + 1,
        deltaMs: idx === 0 ? 0 : Math.max(1, Math.round(Number(entry.buzzedAtNs - arr[0].buzzedAtNs) / 1e6)),
      }));

    if (room.activeTurnIndex >= room.buzzQueue.length) {
      room.activeTurnIndex = Math.max(0, room.buzzQueue.length - 1);
    }

    broadcastRoomState(room, 'player_kicked');
  });

  // 9. Disconnect handling
  socket.on('disconnect', () => {
    const reg = socketRegistry.get(socket.id);
    if (!reg) return;
    socketRegistry.delete(socket.id);

    const room = rooms.get(reg.roomCode);
    if (!room) return;

    if (reg.role === 'player' && reg.sessionId) {
      const player = room.players.get(reg.sessionId);
      if (player && player.socketId === socket.id) {
        player.online = false;
        player.socketId = null;
        broadcastRoomState(room, 'player_offline');
      }
    } else if (reg.role === 'host' && room.hostSocketId === socket.id) {
      room.hostSocketId = null;
    }
  });
});

// Cleanup inactive rooms older than 12 hours (never delete the fixed official event room)
setInterval(() => {
  const cutoff = Date.now() - 12 * 60 * 60 * 1000;
  for (const [code, room] of rooms.entries()) {
    if (code === DEFAULT_EVENT_ROOM_CODE) continue;
    if (room.lastActivityAt < cutoff) {
      clearRoomTimer(room);
      rooms.delete(code);
    }
  }
}, 30 * 60 * 1000);

// Serve built React frontend in production
const clientDistPath = path.resolve(__dirname, '../client/dist');
if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
      return next();
    }
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

httpServer.listen(PORT, '0.0.0.0', () => {
  const lanIps = getLanIpAddresses();
  console.log(`\n🔔 Quiz Buzzer Pro (Nhìn Lại Kinh Tế 2026) đang chạy tại cổng ${PORT}`);
  console.log(`   ➜ Local:    http://localhost:${PORT}`);
  lanIps.forEach((ip) => {
    console.log(`   ➜ Mạng LAN: http://${ip}:${PORT}`);
  });
});
