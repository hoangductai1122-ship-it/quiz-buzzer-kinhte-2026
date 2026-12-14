import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import {
  Bell,
  Wifi,
  WifiOff,
  Sun,
  LogOut,
  Trophy,
  AlertTriangle,
  Lock,
  Clock,
  Sparkles,
  Star,
  Ban,
  Mic,
} from 'lucide-react';
import { socket, formatShortDelta, formatDeltaSeconds } from '../lib/socket.js';
import { getSavedPlayerSession, savePlayerSession } from '../lib/storage.js';
import {
  unlockAudio,
  playPlayerTapFeedback,
  playPenaltyBuzz,
  playBigPictureAlert,
} from '../lib/audio.js';
import { useSyncedCountdown } from '../lib/useCountdown.js';

export default function PlayerView() {
  const [searchParams] = useSearchParams();
  const urlRoom = (searchParams.get('room') || '').trim().toUpperCase();

  const initialSession = getSavedPlayerSession();
  const [sessionId, setSessionId] = useState(initialSession.sessionId);
  const [roomInput, setRoomInput] = useState(urlRoom || initialSession.roomCode || '');
  const [nameInput, setNameInput] = useState(initialSession.name || '');

  const [joined, setJoined] = useState(false);
  const [joining, setJoining] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [connected, setConnected] = useState(socket.connected);
  const [roomState, setRoomState] = useState(null);
  const [wakeLockActive, setWakeLockActive] = useState(false);

  const [penaltyLeftMs, setPenaltyLeftMs] = useState(0);
  const penaltyDeadlineRef = useRef(0);
  const wakeLockRef = useRef(null);
  const joinedCredentialsRef = useRef(null);
  const prevWinnerStatusRef = useRef(false);

  useEffect(() => {
    if (urlRoom) setRoomInput(urlRoom);
  }, [urlRoom]);

  // Screen Wake Lock API
  const requestWakeLock = useCallback(async () => {
    if (!('wakeLock' in navigator)) return;
    try {
      if (wakeLockRef.current) return;
      const lock = await navigator.wakeLock.request('screen');
      wakeLockRef.current = lock;
      setWakeLockActive(true);
      lock.addEventListener('release', () => {
        wakeLockRef.current = null;
        setWakeLockActive(false);
      });
    } catch {
      setWakeLockActive(false);
    }
  }, []);

  useEffect(() => {
    if (!joined) return;
    requestWakeLock();
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') requestWakeLock();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, [joined, requestWakeLock]);

  useEffect(() => {
    if (penaltyLeftMs <= 0) return;
    const timer = setInterval(() => {
      const rem = Math.max(0, penaltyDeadlineRef.current - performance.now());
      setPenaltyLeftMs(rem);
      if (rem <= 0) clearInterval(timer);
    }, 50);
    return () => clearInterval(timer);
  }, [penaltyLeftMs > 0]);

  const applyServerState = useCallback(
    (state, activeSessionId) => {
      setRoomState(state);
      const me = state?.players?.find((p) => p.sessionId === (activeSessionId || sessionId));
      if (me && me.penaltyRemainingMs > 0) {
        penaltyDeadlineRef.current = performance.now() + me.penaltyRemainingMs;
        setPenaltyLeftMs(me.penaltyRemainingMs);
      } else {
        penaltyDeadlineRef.current = 0;
        setPenaltyLeftMs(0);
      }
    },
    [sessionId]
  );

  const joinRoom = useCallback(
    (codeToJoin, playerName, currentSessionId, isSilentReconnect = false) => {
      const cleanCode = (codeToJoin || '').trim().toUpperCase();
      const cleanName = (playerName || '').trim();
      if (!cleanCode || !cleanName) {
        if (!isSilentReconnect) setErrorMsg('Vui lòng nhập đầy đủ Mã phòng và Tên đội/thí sinh!');
        return;
      }

      if (!isSilentReconnect) {
        setJoining(true);
        setErrorMsg('');
      }

      socket.emit(
        'player:join',
        { roomCode: cleanCode, name: cleanName, sessionId: currentSessionId },
        (res) => {
          setJoining(false);
          if (!res?.ok) {
            setErrorMsg(res?.error || 'Không thể vào phòng. Vui lòng kiểm tra lại Mã phòng!');
            if (isSilentReconnect) {
              setJoined(false);
              joinedCredentialsRef.current = null;
            }
            return;
          }

          const confirmedSessionId = res.sessionId || currentSessionId;
          setSessionId(confirmedSessionId);
          savePlayerSession({ sessionId: confirmedSessionId, roomCode: cleanCode, name: cleanName });
          joinedCredentialsRef.current = {
            roomCode: cleanCode,
            name: cleanName,
            sessionId: confirmedSessionId,
          };
          setJoined(true);
          setErrorMsg('');
          applyServerState(res.room, confirmedSessionId);
        }
      );
    },
    [applyServerState]
  );

  useEffect(() => {
    const onConnect = () => {
      setConnected(true);
      if (joinedCredentialsRef.current) {
        const { roomCode, name, sessionId: sid } = joinedCredentialsRef.current;
        joinRoom(roomCode, name, sid, true);
      }
    };
    const onDisconnect = () => setConnected(false);
    const onRoomState = (state) => {
      applyServerState(state, joinedCredentialsRef.current?.sessionId || sessionId);
    };
    const onKicked = (payload) => {
      joinedCredentialsRef.current = null;
      setJoined(false);
      setRoomState(null);
      setErrorMsg(payload?.message || 'Bạn đã bị Quản trò xóa khỏi phòng.');
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('room:state', onRoomState);
    socket.on('player:kicked', onKicked);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('room:state', onRoomState);
      socket.off('player:kicked', onKicked);
    };
  }, [applyServerState, joinRoom, sessionId]);

  useEffect(() => {
    const saved = getSavedPlayerSession();
    const targetRoom = urlRoom || saved.roomCode;
    if (targetRoom && saved.name && (!urlRoom || urlRoom === saved.roomCode)) {
      joinRoom(targetRoom, saved.name, saved.sessionId, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const comp = roomState?.competition;
  const countdown = useSyncedCountdown(comp?.timer, { playTicks: false });

  const me = roomState?.players?.find((p) => p.sessionId === sessionId) || null;
  const myQueueEntry = roomState?.buzzQueue?.find((q) => q.sessionId === sessionId) || null;
  const firstWinner = roomState?.firstWinner || null;
  const activeWinner = roomState?.activeWinner || null;
  const isMeFirstWinner = Boolean(firstWinner && firstWinner.sessionId === sessionId);
  const isMeActiveTurn = Boolean(activeWinner && activeWinner.sessionId === sessionId);
  const isWinnerView = isMeActiveTurn;

  useEffect(() => {
    if (isWinnerView && !prevWinnerStatusRef.current) {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(200);
        } catch {
          // ignore
        }
      }
      if (activeWinner?.buzzType === 'BIG_PICTURE') {
        playBigPictureAlert();
      } else {
        playPlayerTapFeedback(true);
      }
    }
    prevWinnerStatusRef.current = isWinnerView;
  }, [isWinnerView, activeWinner?.buzzType]);

  const isPart1 = comp?.phase === 'PART1_INSIGHT';
  const isPart2 = comp?.phase === 'PART2_FINISH';
  const isEliminatedPart1 = Boolean(isPart1 && me?.isEliminatedPart1);
  const isLockedOutCurrentQ = Boolean((isPart1 || isPart2) && me?.isLockedOutCurrentQ);
  const isPart2MainTeam = Boolean(isPart2 && me?.isPart2MainTeam);

  let visualState = 'LOCKED';
  if (isEliminatedPart1) {
    visualState = 'ELIMINATED_PART1';
  } else if (isPart2MainTeam) {
    visualState = 'PART2_MAIN_TEAM';
  } else if (isWinnerView) {
    visualState = 'WINNER';
  } else if (isLockedOutCurrentQ) {
    visualState = 'LOCKED_OUT_Q';
  } else if (myQueueEntry) {
    visualState = 'TOO_LATE';
  } else if (firstWinner && roomState?.status === 'LOCKED') {
    visualState = 'TOO_LATE';
  } else if (
    (roomState?.status === 'READY' ||
      (roomState?.status === 'BUZZED' && comp?.phase === 'FREE' && roomState?.settings?.mode === 'QUEUE')) &&
    penaltyLeftMs > 0
  ) {
    visualState = 'PENALIZED';
  } else if (
    roomState?.status === 'READY' ||
    (roomState?.status === 'BUZZED' && comp?.phase === 'FREE' && roomState?.settings?.mode === 'QUEUE')
  ) {
    visualState = 'READY';
  } else {
    visualState = 'LOCKED';
  }

  const sendBuzz = (buzzType = 'QUESTION') => {
    unlockAudio();
    requestWakeLock();
    if (!connected || !roomState) return;

    socket.emit(
      'player:buzz',
      {
        roomCode: roomState.code,
        sessionId,
        buzzType,
      },
      (ack) => {
        if (!ack?.ok) {
          if (ack?.reason === 'false_start' || ack?.reason === 'penalized') {
            playPenaltyBuzz();
            if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
              try {
                navigator.vibrate([70, 50, 70]);
              } catch {
                // ignore
              }
            }
          }
          return;
        }
        if (ack.rank > 1) {
          playPlayerTapFeedback(false);
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            try {
              navigator.vibrate(80);
            } catch {
              // ignore
            }
          }
        }
      }
    );
  };

  const handleBuzzPointerDown = (e) => {
    e.preventDefault();
    const fsMode =
      roomState?.settings?.falseStartMode ||
      (roomState?.settings?.falseStartPenalty ? 'PENALTY_2S' : 'IGNORE');
    const canSendEarlyTap =
      visualState === 'LOCKED' && fsMode !== 'IGNORE' && !firstWinner;

    if (visualState !== 'READY' && !canSendEarlyTap) return;
    sendBuzz('QUESTION');
  };

  const canClaimBigPicture =
    isPart1 &&
    !isEliminatedPart1 &&
    !comp?.part1?.bigPictureSolvedBy &&
    !activeWinner &&
    comp?.part1?.allowBigPictureAnytime;

  const handleBigPicturePointerDown = (e) => {
    e.preventDefault();
    if (!canClaimBigPicture) return;
    sendBuzz('BIG_PICTURE');
  };

  const handleJoinSubmit = (e) => {
    e.preventDefault();
    unlockAudio();
    requestWakeLock();
    joinRoom(roomInput, nameInput, sessionId, false);
  };

  const handleLeaveRoom = () => {
    joinedCredentialsRef.current = null;
    savePlayerSession({ sessionId, roomCode: '', name: nameInput });
    setJoined(false);
    setRoomState(null);
  };

  // ==================== VIEW A: JOIN FORM ====================
  if (!joined) {
    return (
      <div className="min-h-dvh bg-slate-950 text-slate-100 flex flex-col justify-center p-5">
        <div className="w-full max-w-md mx-auto bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl">
          <div className="flex items-center justify-between mb-6">
            <Link to="/" className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-emerald-500 text-slate-950 flex items-center justify-center">
                <Bell className="w-5 h-5 stroke-[2.5]" />
              </div>
              <div>
                <h1 className="font-extrabold text-lg leading-tight text-white">Vào Phòng Thi</h1>
                <p className="text-xs text-slate-400">Nhìn Lại Kinh Tế 2026 • Game On</p>
              </div>
            </Link>
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full ${
                connected ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'
              }`}
            >
              {connected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              {connected ? 'Đã kết nối' : 'Đang kết nối...'}
            </span>
          </div>

          {errorMsg && (
            <div className="mb-5 p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-sm font-medium flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 shrink-0 text-rose-400 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleJoinSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                Mã phòng
              </label>
              <input
                type="text"
                inputMode="text"
                autoCapitalize="characters"
                autoComplete="off"
                maxLength={8}
                placeholder="VD: K8P4X"
                value={roomInput}
                onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
                className="w-full px-4 py-3.5 rounded-2xl bg-slate-950 border border-slate-700 focus:border-emerald-400 focus:outline-none text-2xl font-black tracking-[0.25em] text-center uppercase text-white placeholder:text-slate-600 placeholder:tracking-normal placeholder:font-semibold placeholder:text-base"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                Tên Đội Thi (1 chuông chung cho 2 thành viên)
              </label>
              <input
                type="text"
                maxLength={40}
                placeholder="VD: Đội 1 - BANI Pioneers"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                className="w-full px-4 py-3.5 rounded-2xl bg-slate-950 border border-slate-700 focus:border-emerald-400 focus:outline-none text-lg font-bold text-white placeholder:text-slate-600 placeholder:font-normal"
                required
              />
            </div>

            <button
              type="submit"
              disabled={joining || !connected}
              className="w-full py-4 rounded-2xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.99] disabled:opacity-50 text-slate-950 font-black text-lg tracking-wide shadow-lg shadow-emerald-500/25 transition-all"
            >
              {joining ? 'ĐANG VÀO PHÒNG...' : 'VÀO PHÒNG NGAY'}
            </button>
          </form>

          <p className="mt-5 text-xs text-center text-slate-500 leading-relaxed">
            Phiên đội thi tự động lưu trên trình duyệt. Nếu rớt mạng hoặc tải lại trang, điểm số và trạng thái vẫn được bảo toàn.
          </p>
        </div>
      </div>
    );
  }

  // ==================== VIEW B: ACTIVE COMPETITION BUZZER ====================
  const stateConfig = {
    ELIMINATED_PART1: {
      bg: 'bg-rose-950 border-rose-700 text-rose-200',
      ring: '',
      title: 'DỪNG PHẦN 1',
      subtitle: 'Đội bạn đã đoán sai bức tranh chủ đề. Vui lòng chờ chuyển sang Phần 2: Head to Finish!',
    },
    LOCKED_OUT_Q: {
      bg: 'bg-slate-900 border-rose-500/50 text-slate-300',
      ring: '',
      title: 'MẤT QUYỀN CÂU NÀY',
      subtitle: 'Đội bạn đã trả lời sai mảnh ghép này. Chờ sang câu hỏi tiếp theo!',
    },
    PART2_MAIN_TEAM: {
      bg: comp?.part2?.starActive
        ? 'bg-gradient-to-b from-amber-500 to-sky-700 border-amber-200 text-white'
        : 'bg-sky-900 border-sky-400 text-white',
      ring: '',
      title: 'ĐỘI BẠN ĐANG THI CHÍNH',
      subtitle: `Gói ${comp?.part2?.pack} • Câu ${(comp?.part2?.questionIndex ?? 0) + 1} (${
        comp?.part2?.currentBasePoints
      }đ)${comp?.part2?.starActive ? ' • ⭐ NGÔI SAO HY VỌNG' : ''} — Trả lời trực tiếp bằng micro (15s)`,
    },
    LOCKED: {
      bg: 'bg-slate-800 border-slate-600 text-slate-300',
      ring: '',
      title: 'ĐANG KHÓA',
      subtitle: me?.flaggedEarlyTap
        ? '⚠️ Bạn đã bấm sớm trước hiệu lệnh MC! Sẽ bị phạt khóa 2 giây khi mở chuông'
        : isPart2
        ? 'Chờ MC xác nhận đội chính sai & nói dứt hiệu lệnh để cướp quyền (5s)...'
        : 'Chờ hiệu lệnh mở chuông từ MC...',
    },
    PENALIZED: {
      bg: 'bg-orange-600 border-orange-300 text-white',
      ring: '',
      title: 'PHẠT BẤM SỚM',
      subtitle: `Mở khóa sau ${(penaltyLeftMs / 1000).toFixed(1)}s...`,
    },
    READY: {
      bg: 'bg-emerald-500 active:bg-emerald-400 border-emerald-200 text-slate-950 shadow-[0_0_60px_rgba(16,185,129,0.45)]',
      ring: 'animate-pulse-ring',
      title: isPart2 ? 'CƯỚP QUYỀN!' : 'BẤM CHUÔNG!',
      subtitle: isPart2
        ? `Còn ${countdown.active ? countdown.secondsText + 's' : '5s'} • Đúng +${comp?.part2?.currentBasePoints}đ | Sai -${Math.round(
            (comp?.part2?.currentBasePoints || 20) * 0.5
          )}đ`
        : 'CHẠM NGAY ĐỂ GIÀNH QUYỀN TRẢ LỜI MẢNH GHÉP (+10Đ)!',
    },
    WINNER: {
      bg:
        activeWinner?.buzzType === 'BIG_PICTURE'
          ? 'bg-gradient-to-br from-purple-500 via-amber-400 to-amber-300 border-white text-slate-950 shadow-[0_0_70px_rgba(251,191,36,0.7)]'
          : 'bg-amber-400 border-yellow-100 text-slate-950 shadow-[0_0_70px_rgba(251,191,36,0.6)]',
      ring: 'animate-winner-pop',
      title:
        activeWinner?.buzzType === 'BIG_PICTURE'
          ? 'ĐOÁN BỨC TRANH!'
          : isMeFirstWinner
          ? 'BẠN NHANH NHẤT!'
          : 'ĐẾN LƯỢT ĐỘI BẠN!',
      subtitle:
        activeWinner?.buzzType === 'BIG_PICTURE'
          ? `Bạn có 10 giây đưa ra 1 đáp án duy nhất (+${comp?.part1?.bigPictureBonus}đ)`
          : isMeFirstWinner
          ? `Hạng #1 • Phản xạ ${(myQueueEntry?.reactionMs / 1000 || 0).toFixed(3)}s — Mời đội trả lời!`
          : `Được nhường quyền trả lời (Hạng #${myQueueEntry?.rank} • ${formatDeltaSeconds(myQueueEntry?.deltaMs)})`,
    },
    TOO_LATE: {
      bg: 'bg-rose-600 border-rose-300 text-white shadow-[0_0_45px_rgba(225,29,72,0.35)]',
      ring: '',
      title:
        myQueueEntry?.rank === 1
          ? 'ĐÃ CHUYỂN LƯỢT'
          : myQueueEntry
          ? `Chậm hơn ${formatShortDelta(myQueueEntry.deltaMs)}`
          : 'ĐÃ CÓ ĐỘI BẤM!',
      subtitle: firstWinner
        ? `${
            firstWinner.buzzType === 'BIG_PICTURE'
              ? `${firstWinner.name} đang đoán Bức tranh chủ đề!`
              : `Đội nhanh nhất: ${firstWinner.name}`
          }${
            myQueueEntry && myQueueEntry.rank > 1
              ? ` • Hạng #${myQueueEntry.rank} (${formatDeltaSeconds(myQueueEntry.deltaMs)})`
              : ''
          }`
        : 'Chuông đã khóa',
    },
  }[visualState];

  const phaseLabel = isPart1
    ? `Phần 1: Insight Check (${comp?.part1?.openedCount ?? 0}/9 mảnh)`
    : isPart2
    ? `Phần 2: Head to Finish (Gói ${comp?.part2?.pack})`
    : 'Chế độ Tự do';

  return (
    <div className="h-dvh max-h-dvh bg-slate-950 text-slate-100 flex flex-col justify-between p-3 sm:p-4 overflow-hidden buzzer-surface">
      {/* Top Status & Live Timer Strip */}
      <header className="bg-slate-900/90 border border-slate-800 rounded-2xl px-3.5 py-2.5 shrink-0 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-black tracking-widest px-2 py-0.5 rounded-md bg-slate-800 text-amber-400">
                {roomState?.code || roomInput}
              </span>
              <span className="text-[11px] font-bold text-sky-400 truncate">{phaseLabel}</span>
            </div>
            <p className="font-extrabold text-base text-white truncate mt-0.5">
              {me?.name || nameInput}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="text-right px-2.5 py-1 rounded-xl bg-slate-950 border border-slate-800">
              <span className="block text-[9px] uppercase tracking-wider text-slate-400 font-bold">
                Điểm
              </span>
              <span className="text-base font-black text-amber-400 font-mono">{me?.score ?? 0}</span>
            </div>
            <button
              type="button"
              onClick={handleLeaveRoom}
              title="Rời phòng"
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Synchronized Countdown Progress Bar when timer is running */}
        {countdown.active && (
          <div className="pt-1 border-t border-slate-800/80">
            <div className="flex items-center justify-between text-xs font-extrabold mb-1">
              <span className="text-slate-300 truncate">{countdown.label}</span>
              <span
                className={`font-mono ${
                  countdown.isUrgent ? 'text-rose-400 animate-pulse' : 'text-amber-400'
                }`}
              >
                {countdown.secondsText}s
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-all duration-75 ${
                  countdown.isUrgent ? 'bg-rose-500' : 'bg-emerald-400'
                }`}
                style={{ width: `${Math.round(countdown.progress * 100)}%` }}
              />
            </div>
          </div>
        )}
      </header>

      {/* Main Giant Buzzer Button */}
      <main className="flex-1 flex flex-col gap-2.5 my-2.5 min-h-0">
        <button
          type="button"
          onPointerDown={handleBuzzPointerDown}
          aria-label="Nút bấm chuông giành quyền trả lời"
          className={`buzzer-surface w-full flex-1 rounded-[2rem] border-4 p-5 flex flex-col items-center justify-center text-center transition-transform duration-75 ${
            visualState === 'READY' ? 'active:scale-[0.97] cursor-pointer' : 'cursor-default'
          } ${stateConfig.bg} ${stateConfig.ring}`}
        >
          <div className="mb-3">
            {visualState === 'ELIMINATED_PART1' && <Ban className="w-16 h-16 mx-auto" />}
            {visualState === 'LOCKED_OUT_Q' && <Lock className="w-16 h-16 mx-auto opacity-80" />}
            {visualState === 'PART2_MAIN_TEAM' &&
              (comp?.part2?.starActive ? (
                <Star className="w-16 h-16 mx-auto fill-amber-300 text-amber-200 animate-pulse" />
              ) : (
                <Mic className="w-16 h-16 mx-auto" />
              ))}
            {visualState === 'LOCKED' && <Lock className="w-14 h-14 mx-auto opacity-75" />}
            {visualState === 'PENALIZED' && <Clock className="w-14 h-14 mx-auto animate-spin" />}
            {visualState === 'READY' && <Bell className="w-16 h-16 sm:w-20 sm:h-20 mx-auto stroke-[2.5]" />}
            {visualState === 'WINNER' &&
              (activeWinner?.buzzType === 'BIG_PICTURE' ? (
                <Sparkles className="w-16 h-16 sm:w-20 sm:h-20 mx-auto stroke-[2.5]" />
              ) : (
                <Trophy className="w-16 h-16 sm:w-20 sm:h-20 mx-auto stroke-[2.5]" />
              ))}
            {visualState === 'TOO_LATE' && <AlertTriangle className="w-14 h-14 mx-auto" />}
          </div>

          <span className="text-3xl sm:text-5xl font-black tracking-tight uppercase leading-tight">
            {stateConfig.title}
          </span>

          <span className="mt-2.5 text-sm sm:text-base font-bold max-w-sm opacity-95 leading-snug">
            {stateConfig.subtitle}
          </span>
        </button>

        {/* Dedicated Secondary Button in Part 1: Claim Big Picture anytime! */}
        {isPart1 && !isEliminatedPart1 && !comp?.part1?.bigPictureSolvedBy && (
          <button
            type="button"
            disabled={!canClaimBigPicture}
            onPointerDown={handleBigPicturePointerDown}
            className={`buzzer-surface shrink-0 w-full py-3.5 px-4 rounded-2xl border-2 font-black text-sm sm:text-base flex items-center justify-center gap-2 transition-all ${
              canClaimBigPicture
                ? 'bg-gradient-to-r from-purple-600 to-amber-500 border-amber-300 text-white active:scale-[0.98] shadow-lg shadow-purple-600/30'
                : 'bg-slate-900 border-slate-800 text-slate-600 cursor-not-allowed'
            }`}
          >
            <Sparkles className="w-5 h-5 shrink-0" />
            <span>
              ĐOÁN BỨC TRANH CHỦ ĐỀ (+{comp?.part1?.bigPictureBonus ?? 70}Đ • SAI DỪNG PHẦN 1)
            </span>
          </button>
        )}
      </main>

      {/* Footer Wake Lock & Connection Status */}
      <footer className="flex items-center justify-between text-[11px] text-slate-400 px-1 shrink-0">
        <span className="inline-flex items-center gap-1.5">
          <Sun className={`w-3.5 h-3.5 ${wakeLockActive ? 'text-amber-400' : 'text-slate-600'}`} />
          {wakeLockActive ? 'Giữ sáng màn hình: Bật' : 'Giữ màn hình mở'}
        </span>
        <span className={connected ? 'text-emerald-400' : 'text-rose-400'}>
          {connected ? '● Đã đồng bộ' : '● Đang kết nối lại...'}
        </span>
      </footer>
    </div>
  );
}
