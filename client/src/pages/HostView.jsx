import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  Bell,
  Unlock,
  Lock,
  RotateCcw,
  Users,
  Trash2,
  Plus,
  Minus,
  ExternalLink,
  Copy,
  Check,
  Volume2,
  VolumeX,
  RefreshCw,
  ArrowRight,
  Settings,
  Trophy,
  AlertCircle,
  Star,
  Sparkles,
  Layers,
  Clock,
  CheckCircle2,
  XCircle,
  Dice5,
  Eye,
  Ban,
  Play,
} from 'lucide-react';
import { socket, formatDeltaSeconds } from '../lib/socket.js';
import {
  getSavedHostSession,
  saveHostSession,
  buildJoinBaseUrl,
} from '../lib/storage.js';
import {
  unlockAudio,
  playWinnerBell,
  playBigPictureAlert,
  playCorrectChime,
  playWrongBuzzer,
  playStarSound,
  playTimeUpSound,
  playNextTurnChime,
} from '../lib/audio.js';
import { useSyncedCountdown } from '../lib/useCountdown.js';

export default function HostView() {
  const [connected, setConnected] = useState(socket.connected);
  const [roomCode, setRoomCode] = useState('');
  const [hostToken, setHostToken] = useState('');
  const [roomState, setRoomState] = useState(null);
  const [lanIps, setLanIps] = useState([]);
  const [customBaseUrl, setCustomBaseUrl] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(false); // Default off on Host so OBS/Projector plays audio without echo!
  const [scoreStep, setScoreStep] = useState(10);

  const initOrRejoinRoom = useCallback(() => {
    const saved = getSavedHostSession();
    socket.emit(
      'host:create_or_rejoin',
      {
        roomCode: saved.roomCode,
        hostToken: saved.hostToken,
      },
      (res) => {
        if (res?.ok) {
          setRoomCode(res.roomCode);
          setHostToken(res.hostToken);
          setRoomState(res.room);
          setLanIps(res.lanIps || []);
          saveHostSession({ roomCode: res.roomCode, hostToken: res.hostToken });
          const detectedBase =
            res.room?.settings?.publicBaseUrl || buildJoinBaseUrl(res.lanIps || []);
          setCustomBaseUrl(detectedBase);
        }
      }
    );
  }, []);

  useEffect(() => {
    initOrRejoinRoom();

    const onConnect = () => {
      setConnected(true);
      initOrRejoinRoom();
    };
    const onDisconnect = () => setConnected(false);
    const onRoomState = (state) => setRoomState(state);
    const onFirstBuzz = (payload) => {
      if (!soundEnabled) return;
      if (payload?.buzzType === 'BIG_PICTURE') playBigPictureAlert();
      else playWinnerBell();
    };
    const onJudgeResult = (payload) => {
      if (!soundEnabled) return;
      if (payload?.outcome === 'correct') playCorrectChime();
      else playWrongBuzzer();
    };
    const onStarActivated = () => {
      if (soundEnabled) playStarSound();
    };
    const onTimerExpired = () => {
      if (soundEnabled) playTimeUpSound();
    };
    const onTurnChanged = () => {
      if (soundEnabled) playNextTurnChime();
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('room:state', onRoomState);
    socket.on('room:first_buzz', onFirstBuzz);
    socket.on('room:judge_result', onJudgeResult);
    socket.on('room:star_activated', onStarActivated);
    socket.on('room:timer_expired', onTimerExpired);
    socket.on('room:turn_changed', onTurnChanged);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('room:state', onRoomState);
      socket.off('room:first_buzz', onFirstBuzz);
      socket.off('room:judge_result', onJudgeResult);
      socket.off('room:star_activated', onStarActivated);
      socket.off('room:timer_expired', onTimerExpired);
      socket.off('room:turn_changed', onTurnChanged);
    };
  }, [initOrRejoinRoom, soundEnabled]);

  const emitHost = useCallback(
    (event, payload = {}) => {
      if (!roomCode || !hostToken) return;
      socket.emit(event, { roomCode, hostToken, ...payload });
    },
    [roomCode, hostToken]
  );

  const handleUnlock = useCallback(
    (durationSec = 0, label = '', noTimer = false) => {
      unlockAudio();
      emitHost('host:unlock', { durationSec, label, noTimer });
    },
    [emitHost]
  );

  const handleLock = useCallback(() => {
    unlockAudio();
    emitHost('host:lock');
  }, [emitHost]);

  const handleReset = useCallback(() => {
    unlockAudio();
    emitHost('host:reset');
  }, [emitHost]);

  // Keyboard shortcuts:
  // - Space: Part 1/Free = Unlock buzzer; Part 2 IDLE/MAIN_READING = Start 15s Main Team; Part 2 STEAL_WAIT = Open 5s Steal
  // - V: Part 1 = Open buzzer during Reading/Video (no timer); Part 2 = Lock Star & show Reading/Video state (no timer)
  // - R = Reset, L = Lock
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = document.activeElement?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      const curPhase = roomState?.competition?.phase;
      const p2 = roomState?.competition?.part2;

      if (e.code === 'Space') {
        e.preventDefault();
        if (curPhase === 'PART2_FINISH') {
          if (
            p2?.mainTeamSessionId &&
            (p2.stage === 'IDLE' || p2.stage === 'MAIN_READING') &&
            !roomState?.competition?.timer?.active
          ) {
            unlockAudio();
            emitHost('host:part2_start_main_timer', { durationSec: 15 });
          } else if (
            p2?.stage === 'STEAL_WAIT' &&
            roomState?.status !== 'READY' &&
            !roomState?.activeWinner
          ) {
            handleUnlock(5, `Cướp quyền (${p2.currentBasePoints || 20}đ)`);
          }
          return;
        }

        const isAlreadyOpenWithTimer =
          roomState?.status === 'READY' && Boolean(roomState?.competition?.timer?.active);
        const hasActiveTeam = Boolean(roomState?.activeWinner);
        if (!isAlreadyOpenWithTimer && !hasActiveTeam) {
          handleUnlock();
        }
      } else if (e.key === 'v' || e.key === 'V') {
        if (curPhase === 'PART1_INSIGHT') {
          e.preventDefault();
          const isRebound = (roomState?.competition?.part1?.lockedOutSessionIds?.length || 0) > 0;
          if (!isRebound && roomState?.status !== 'READY' && !roomState?.activeWinner) {
            handleUnlock(0, 'Đang đọc câu hỏi / Chiếu video', true);
          }
        } else if (curPhase === 'PART2_FINISH' && p2?.mainTeamSessionId && p2.stage === 'IDLE') {
          e.preventDefault();
          unlockAudio();
          emitHost('host:part2_open_question');
        }
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        handleReset();
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        handleLock();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUnlock, handleReset, handleLock, emitHost, roomState]);

  const handleNewRoom = () => {
    if (!window.confirm('Tạo phòng mới sẽ ngắt kết nối phòng hiện tại. Bạn chắc chắn chứ?')) return;
    socket.emit('host:new_room', {}, (res) => {
      if (res?.ok) {
        setRoomCode(res.roomCode);
        setHostToken(res.hostToken);
        setRoomState(res.room);
        setLanIps(res.lanIps || []);
        saveHostSession({ roomCode: res.roomCode, hostToken: res.hostToken });
      }
    });
  };

  const handleResetFullCompetition = () => {
    if (
      !window.confirm(
        'ĐẶT LẠI TỪ ĐẦU GIẢI:\n- Giữ nguyên kết nối của 4 điện thoại đội thi\n- Đưa toàn bộ điểm về 0, đóng lại 9 mảnh ghép, khôi phục Ngôi sao hy vọng.\n\nBạn chắc chắn muốn thực hiện (dùng sau khi tổng duyệt xong)?'
      )
    ) {
      return;
    }
    emitHost('host:reset_full_competition');
  };

  const copyText = async (key, text) => {
    if (!text) return;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      // ignore
    }
  };

  const comp = roomState?.competition;
  const countdown = useSyncedCountdown(comp?.timer, { playTicks: soundEnabled });

  const players = roomState?.players || [];
  const onlineCount = players.filter((p) => p.online).length;
  const buzzQueue = roomState?.buzzQueue || [];
  const activeWinner = roomState?.activeWinner || null;
  const phase = comp?.phase || 'PART1_INSIGHT';
  const part1 = comp?.part1;
  const part2 = comp?.part2;
  const obs = comp?.obs || {
    showScoreboard: true,
    showTimer: true,
    showRoundBanner: true,
    showQrOverlay: false,
  };

  const cleanBase = (customBaseUrl || window.location.origin).replace(/\/$/, '');
  const localOrigin = window.location.origin.replace(/\/$/, '');
  const joinUrl = roomCode ? `${cleanBase}/play?room=${roomCode}` : '';
  const obsFullUrl = roomCode ? `${localOrigin}/obs?room=${roomCode}` : '';
  const obsPopupUrl = roomCode ? `${localOrigin}/obs?room=${roomCode}&mode=popup` : '';
  const obsScoreUrl = roomCode ? `${localOrigin}/obs?room=${roomCode}&mode=scoreboard` : '';
  const obsChromaUrl = roomCode ? `${localOrigin}/obs?room=${roomCode}&chroma=green` : '';

  const part1IsRebound = (part1?.lockedOutSessionIds?.length || 0) > 0;
  const part2MainTeam = players.find((p) => p.sessionId === part2?.mainTeamSessionId) || null;
  const part2MainHasUsedStar = Boolean(part2MainTeam?.hasUsedStar);

  return (
    <div className="min-h-dvh bg-slate-950 text-slate-100 p-4 md:p-6">
      {/* HEADER */}
      <header className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
        <div className="flex items-center gap-3">
          <Link
            to="/"
            className="w-10 h-10 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center shadow-lg shadow-amber-400/20"
          >
            <Bell className="w-5 h-5 stroke-[2.5]" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg md:text-xl font-black text-white">
                Điều Khiển BTC — Nhìn Lại Kinh Tế 2026
              </h1>
              <span
                className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                  connected ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'
                }`}
              >
                {connected ? '● Online' : '● Mất kết nối'}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Phím tắt: <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200">Space</kbd> Mở chuông •{' '}
              <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200">L</kbd> Khóa •{' '}
              <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200">R</kbd> Câu mới
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              unlockAudio();
              setSoundEnabled((s) => !s);
            }}
            title="Mặc định tắt loa trên máy Host để OBS/Máy chiếu phát âm thanh tránh bị vang 2 lần"
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold ${
              soundEnabled
                ? 'bg-slate-900 border-amber-400/50 text-amber-400'
                : 'bg-slate-900 border-slate-800 text-slate-400'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            {soundEnabled ? 'Loa Host: Bật' : 'Loa Host: Tắt (OBS phát)'}
          </button>

          {roomCode && (
            <>
              <Link
                to={`/obs?room=${roomCode}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-purple-500 hover:bg-purple-400 text-white font-extrabold text-xs"
              >
                <Layers className="w-4 h-4" />
                Xem thử OBS Overlay
              </Link>
              <Link
                to={`/screen?room=${roomCode}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-xs"
              >
                <ExternalLink className="w-4 h-4" />
                Màn hình chiếu
              </Link>
            </>
          )}

          <button
            type="button"
            onClick={handleResetFullCompetition}
            title="Giữ nguyên kết nối 4 máy điện thoại, đưa điểm & mảnh ghép về đầu giải sau khi tổng duyệt"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-xs font-bold"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset đầu giải
          </button>

          <button
            type="button"
            onClick={handleNewRoom}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-bold"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Phòng mới
          </button>
        </div>
      </header>

      {/* PHASE SWITCHER TABS */}
      <div className="max-w-7xl mx-auto mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-2xl bg-slate-900 border border-slate-800 gap-1">
          {[
            { id: 'PART1_INSIGHT', label: 'Phần 1: Insight Check (Mảnh ghép)' },
            { id: 'PART2_FINISH', label: 'Phần 2: Head to Finish (Về đích)' },
            { id: 'FREE', label: 'Tự do (Câu hỏi phụ)' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => emitHost('host:set_phase', { phase: tab.id })}
              className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all ${
                phase === tab.id
                  ? 'bg-amber-400 text-slate-950 shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Synchronized Countdown Status Pill */}
        {countdown.active && (
          <div
            className={`px-4 py-2 rounded-xl font-mono font-black text-base flex items-center gap-2 border ${
              countdown.isUrgent
                ? 'bg-rose-600 border-rose-400 text-white animate-pulse'
                : 'bg-sky-500/20 border-sky-400/50 text-sky-300'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>{countdown.label}:</span>
            <span className="text-xl">{countdown.secondsText}s</span>
          </div>
        )}
      </div>

      <main className="max-w-7xl mx-auto mt-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* ==================== LEFT COLUMN (8 COLS): COMPETITION CONSOLE ==================== */}
        <div className="lg:col-span-8 space-y-5">
          {/* ---------------- PART 1: INSIGHT CHECK ---------------- */}
          {phase === 'PART1_INSIGHT' && part1 && (
            <section className="rounded-3xl bg-slate-900 border border-slate-800 p-5 space-y-5 shadow-xl">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-black text-white flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-amber-400" />
                    Phần 1: Insight Check — 9 Mảnh Ghép
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Trả lời đúng mảnh ghép: <strong className="text-emerald-400">+10đ</strong> • Đoán bức tranh hiện tại:{' '}
                    <strong className="text-amber-400">+{part1.bigPictureBonus}đ</strong> (Sai dừng Phần 1)
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => emitHost('host:part1_draw_chooser')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-bold border border-slate-700"
                  >
                    <Dice5 className="w-4 h-4" />
                    Bốc thăm chọn mảnh
                  </button>
                  {comp?.lastNotice && (
                    <button
                      type="button"
                      onClick={() => emitHost('host:clear_notice')}
                      className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold"
                    >
                      Ẩn thông báo OBS
                    </button>
                  )}
                </div>
              </div>

              {/* 9-Piece Selector Grid (8 regular + #9 center special) */}
              <div className="bg-slate-950/70 rounded-2xl p-4 border border-slate-800">
                <div className="flex items-center justify-between text-xs mb-2.5">
                  <span className="font-bold text-slate-400">
                    Chọn ô đang thi (Click chọn • Nút nhỏ để lật/đóng thủ công):{' '}
                    <strong className="text-white">Đã mở {part1.openedCount}/9 mảnh</strong>
                  </span>
                  {part1.chooserSessionId && (
                    <span className="text-amber-400 font-bold">
                      Quyền chọn ô:{' '}
                      {players.find((p) => p.sessionId === part1.chooserSessionId)?.name || '—'}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-9 gap-2">
                  {part1.pieces.map((isOpen, idx) => {
                    const isSelected = part1.selectedPieceIndex === idx;
                    const isSpecial = idx === 8;
                    return (
                      <div key={idx} className="flex flex-col gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            if (
                              isSpecial &&
                              !isSelected &&
                              part1.pieces.slice(0, 8).some((opened) => !opened)
                            ) {
                              const ok = window.confirm(
                                'Lưu ý thể lệ: Mảnh ghép đặc biệt (#9) được hé mở cuối cùng.\nBạn vẫn muốn chọn Mảnh #9 ngay bây giờ chứ (ví dụ các mảnh khác đã tạm đóng)?'
                              );
                              if (!ok) return;
                            }
                            emitHost('host:part1_select_piece', { index: idx });
                          }}
                          className={`py-2.5 px-1 rounded-xl border-2 text-center font-black text-xs transition-all ${
                            isSelected
                              ? 'border-amber-400 bg-amber-400/20 text-white'
                              : isOpen
                              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                              : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700'
                          }`}
                        >
                          <div>{isSpecial ? '★ #9' : `#${idx + 1}`}</div>
                          <div className="text-[10px] font-semibold opacity-80">
                            {isOpen ? 'Đã mở' : isSpecial ? 'Đặc biệt' : 'Đóng'}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => emitHost('host:part1_toggle_piece', { index: idx })}
                          className="text-[10px] py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold"
                        >
                          {isOpen ? 'Đóng lại' : 'Đánh dấu mở'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Part 1 Buzzer Action Deck */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                {!part1IsRebound && (
                  <button
                    type="button"
                    onClick={() => handleUnlock(0, 'Đang đọc câu hỏi / Chiếu video', true)}
                    disabled={roomState?.status === 'READY' || Boolean(activeWinner)}
                    className="py-3.5 px-3 rounded-2xl bg-teal-500 hover:bg-teal-400 disabled:opacity-40 text-slate-950 font-black text-sm flex flex-col items-center justify-center gap-0.5 shadow-lg shadow-teal-500/20"
                  >
                    <span className="flex items-center gap-1.5">
                      <Play className="w-4 h-4 fill-slate-950" />
                      1. MỞ ĐỌC ĐỀ / VIDEO
                    </span>
                    <span className="text-[10px] font-bold opacity-85">
                      Cho bấm sớm, chưa đếm 15s [V]
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleUnlock()}
                  disabled={
                    (roomState?.status === 'READY' && Boolean(comp?.timer?.active)) ||
                    Boolean(activeWinner)
                  }
                  className={`py-3.5 px-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-black text-sm flex flex-col items-center justify-center gap-0.5 shadow-lg shadow-emerald-500/20 ${
                    part1IsRebound ? 'sm:col-span-2' : ''
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <Unlock className="w-4 h-4 stroke-[2.5]" />
                    {part1IsRebound
                      ? 'MỞ CƯỚP QUYỀN (10s)'
                      : roomState?.status === 'READY'
                      ? '2. BẮT ĐẦU ĐẾM 15s'
                      : '2. MỞ & ĐẾM NGƯỢC 15s'}
                  </span>
                  <span className="text-[10px] font-bold opacity-85">
                    {part1IsRebound
                      ? 'Chỉ sau khi MC nói dứt hiệu lệnh [Space]'
                      : 'Sau khi MC đọc/chiếu xong [Space]'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleLock}
                  disabled={roomState?.status === 'LOCKED'}
                  className="py-3.5 px-3 rounded-2xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-600 text-white font-black text-sm flex flex-col items-center justify-center gap-0.5"
                >
                  <span className="flex items-center gap-1.5">
                    <Lock className="w-4 h-4" /> KHÓA CHUÔNG
                  </span>
                  <span className="text-[10px] text-slate-400">Phím tắt [L]</span>
                </button>

                <button
                  type="button"
                  onClick={handleReset}
                  className="py-3.5 px-3 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white font-black text-sm flex flex-col items-center justify-center gap-0.5"
                >
                  <span className="flex items-center gap-1.5">
                    <RotateCcw className="w-4 h-4 stroke-[2.5]" /> CÂU MẢNH GHÉP MỚI
                  </span>
                  <span className="text-[10px] text-rose-100">Xóa khóa câu cũ [R]</span>
                </button>
              </div>

              {/* Active Buzz Judge Panel for Part 1 */}
              {activeWinner && (
                <div
                  className={`rounded-2xl p-5 border-2 animate-winner-pop ${
                    activeWinner.buzzType === 'BIG_PICTURE'
                      ? 'bg-gradient-to-r from-purple-950/90 to-amber-950/90 border-amber-400'
                      : 'bg-amber-400/15 border-amber-400'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <span className="inline-block px-2.5 py-0.5 rounded-md bg-amber-400 text-slate-950 font-black text-xs uppercase mb-1.5">
                        {activeWinner.buzzType === 'BIG_PICTURE'
                          ? `🖼️ XIN ĐOÁN BỨC TRANH CHỦ ĐỀ (+${part1.bigPictureBonus}Đ)`
                          : `🔔 BẤM CHUÔNG MẢNH GHÉP #${part1.selectedPieceIndex + 1} (+10Đ)`}
                      </span>
                      <div className="text-2xl sm:text-3xl font-black text-white">
                        {activeWinner.name}
                      </div>
                      <p className="text-xs text-slate-300 mt-0.5">
                        {activeWinner.buzzType === 'BIG_PICTURE'
                          ? 'Thí sinh có 10 giây đưa ra 1 câu trả lời duy nhất cho bức tranh tổng thể.'
                          : 'MC tạm dừng đọc/video ngay. Mời đội đưa ra 1 đáp án duy nhất!'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      {activeWinner.buzzType !== 'BIG_PICTURE' && (
                        <button
                          type="button"
                          onClick={() => emitHost('host:part1_convert_to_big_picture')}
                          title="Dùng khi thí sinh bấm nút chuông chính nhưng xin trả lời Bức tranh tổng thể"
                          className="px-3.5 py-3 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs inline-flex items-center gap-1.5"
                        >
                          <Sparkles className="w-4 h-4" />
                          Đổi sang Đoán Tranh (10s)
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => emitHost('host:part1_judge', { outcome: 'correct' })}
                        className="px-5 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-sm inline-flex items-center gap-2 shadow-lg"
                      >
                        <CheckCircle2 className="w-5 h-5" />
                        {activeWinner.buzzType === 'BIG_PICTURE'
                          ? `ĐÚNG (+${part1.bigPictureBonus}đ)`
                          : 'ĐÚNG (+10đ & Mở ô)'}
                      </button>

                      <button
                        type="button"
                        onClick={() => emitHost('host:part1_judge', { outcome: 'wrong' })}
                        className="px-5 py-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black text-sm inline-flex items-center gap-2 shadow-lg"
                      >
                        <XCircle className="w-5 h-5" />
                        {activeWinner.buzzType === 'BIG_PICTURE'
                          ? 'SAI (Loại Phần 1)'
                          : 'SAI (Khóa đội → Cướp 10s)'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* ---------------- PART 2: HEAD TO FINISH ---------------- */}
          {phase === 'PART2_FINISH' && part2 && (
            <section className="rounded-3xl bg-slate-900 border border-slate-800 p-5 space-y-5 shadow-xl">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-black text-white flex items-center gap-2">
                    <Trophy className="w-5 h-5 text-sky-400" />
                    Phần 2: Head to Finish — Về Đích (40 / 60 / 80)
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    B1: Mở đề / Chiếu video (chưa tính giờ) • B2: Đọc/chiếu xong mới bấm Đếm 15s (hoặc 20s/30s) • Sai → 3 đội cướp quyền 5s
                  </p>
                </div>
                {comp?.lastNotice && (
                  <button
                    type="button"
                    onClick={() => emitHost('host:clear_notice')}
                    className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold"
                  >
                    Ẩn thông báo OBS
                  </button>
                )}
              </div>

              {/* Step 1: Team, Pack & Question Selector */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 bg-slate-950/70 p-4 rounded-2xl border border-slate-800">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    1. Đội đang thi chính
                  </label>
                  <select
                    value={part2.mainTeamSessionId || ''}
                    onChange={(e) =>
                      emitHost('host:part2_setup', { mainTeamSessionId: e.target.value })
                    }
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm font-bold text-white focus:border-sky-400 focus:outline-none"
                  >
                    <option value="">-- Chọn đội thi chính --</option>
                    {players.map((p) => (
                      <option key={p.sessionId} value={p.sessionId}>
                        {p.name} ({p.score}đ){p.hasUsedStar ? ' [Đã dùng Sao]' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    2. Chọn Gói câu hỏi
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { pack: 40, sub: '10-20-10' },
                      { pack: 60, sub: '20-20-20' },
                      { pack: 80, sub: '20-30-30' },
                    ].map((item) => (
                      <button
                        key={item.pack}
                        type="button"
                        onClick={() => emitHost('host:part2_setup', { pack: item.pack })}
                        className={`py-2 px-1 rounded-xl border text-center transition-all ${
                          part2.pack === item.pack
                            ? 'bg-sky-500 text-slate-950 border-sky-300 font-black'
                            : 'bg-slate-900 border-slate-800 text-slate-300 font-bold'
                        }`}
                      >
                        <div className="text-sm">{item.pack}</div>
                        <div className="text-[10px] opacity-80">{item.sub}</div>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    3. Câu hiện tại
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(part2.packQuestions || [20, 20, 20]).map((pts, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => emitHost('host:part2_setup', { questionIndex: idx })}
                        className={`py-2 px-1 rounded-xl border text-center transition-all ${
                          part2.questionIndex === idx
                            ? 'bg-amber-400 text-slate-950 border-amber-200 font-black'
                            : 'bg-slate-900 border-slate-800 text-slate-300 font-bold'
                        }`}
                      >
                        <div className="text-xs">Câu {idx + 1}</div>
                        <div className="text-sm font-mono">{pts}đ</div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Step 2: Star of Hope + Reading/Video Hold + Main Team Countdown & Judging */}
              <div className="space-y-3 p-4 rounded-2xl bg-slate-950/60 border border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <button
                    type="button"
                    disabled={
                      !part2.mainTeamSessionId ||
                      part2.stage !== 'IDLE' ||
                      (!part2.starActive && part2MainHasUsedStar)
                    }
                    onClick={() => emitHost('host:part2_toggle_star')}
                    className={`px-4 py-2.5 rounded-xl border-2 font-black text-xs sm:text-sm inline-flex items-center gap-2 transition-all disabled:opacity-40 ${
                      part2.starActive
                        ? 'bg-amber-400 border-yellow-100 text-slate-950 shadow-[0_0_25px_rgba(251,191,36,0.5)]'
                        : 'bg-slate-900 border-amber-500/40 text-amber-300 hover:bg-amber-500/10'
                    }`}
                  >
                    <Star className={`w-4 h-4 ${part2.starActive ? 'fill-slate-950' : ''}`} />
                    {part2.starActive
                      ? '⭐ ĐANG BẬT NGÔI SAO HY VỌNG'
                      : part2MainHasUsedStar
                      ? 'Đội này đã dùng Ngôi sao hy vọng'
                      : part2.stage !== 'IDLE'
                      ? 'Đã khóa đặt Sao (Đang thi câu này)'
                      : 'Đặt Ngôi sao hy vọng (Trước khi mở đề)'}
                  </button>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!part2.mainTeamSessionId || part2.stage === 'MAIN_READING'}
                      onClick={() => {
                        unlockAudio();
                        emitHost('host:part2_open_question');
                      }}
                      title="Khóa đặt Sao hy vọng và hiện trạng thái ĐỌC ĐỀ / VIDEO trên OBS mà chưa trừ giây"
                      className={`px-3.5 py-2.5 rounded-xl font-black text-xs inline-flex items-center gap-1.5 transition-all disabled:opacity-50 ${
                        part2.stage === 'MAIN_READING'
                          ? 'bg-teal-400 text-slate-950 ring-2 ring-teal-200'
                          : 'bg-teal-500 hover:bg-teal-400 text-slate-950'
                      }`}
                    >
                      <Play className="w-3.5 h-3.5 fill-slate-950" />
                      {part2.stage === 'MAIN_READING'
                        ? 'Đang Đọc đề / Chiếu video...'
                        : '1. Mở đề / Chiếu video [V]'}
                    </button>

                    <button
                      type="button"
                      disabled={!part2.mainTeamSessionId}
                      onClick={() => {
                        unlockAudio();
                        emitHost('host:part2_start_main_timer', { durationSec: 15 });
                      }}
                      className="px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-black text-xs sm:text-sm inline-flex items-center gap-1.5 shadow-lg shadow-sky-500/20"
                    >
                      <Play className="w-4 h-4 fill-slate-950" />
                      2. Đếm 15s [Space]
                    </button>

                    <button
                      type="button"
                      disabled={!part2.mainTeamSessionId}
                      onClick={() => {
                        unlockAudio();
                        emitHost('host:part2_start_main_timer', { durationSec: 20 });
                      }}
                      title="Đếm ngược 20 giây cho câu dài / câu có video"
                      className="px-2.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-sky-400/40 disabled:opacity-40 text-sky-300 font-black text-xs"
                    >
                      20s
                    </button>

                    <button
                      type="button"
                      disabled={!part2.mainTeamSessionId}
                      onClick={() => {
                        unlockAudio();
                        emitHost('host:part2_start_main_timer', { durationSec: 30 });
                      }}
                      title="Đếm ngược 30 giây cho câu dài / xem kèm video"
                      className="px-2.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-sky-400/40 disabled:opacity-40 text-sky-300 font-black text-xs"
                    >
                      30s
                    </button>

                    {countdown.active && (
                      <button
                        type="button"
                        onClick={() => emitHost('host:part2_extend_timer', { addSec: 10 })}
                        title="Cộng thêm 10 giây vào đồng hồ đang chạy"
                        className="px-2.5 py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400 text-amber-300 font-black text-xs"
                      >
                        +10s
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-800/80">
                  <button
                    type="button"
                    disabled={!part2.mainTeamSessionId}
                    onClick={() => emitHost('host:part2_main_judge', { outcome: 'correct' })}
                    className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-black text-sm inline-flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Chính ĐÚNG (+
                    {part2.starActive ? part2.currentBasePoints * 2 : part2.currentBasePoints}đ)
                  </button>

                  <button
                    type="button"
                    disabled={!part2.mainTeamSessionId}
                    onClick={() => emitHost('host:part2_main_judge', { outcome: 'wrong' })}
                    className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white font-black text-sm inline-flex items-center gap-1.5"
                  >
                    <XCircle className="w-4 h-4" />
                    Chính SAI{part2.starActive ? ` (-${part2.currentBasePoints}đ)` : ''} → Cướp 5s
                  </button>
                </div>
              </div>

              {/* Quick Next-Question Prompt when current Part 2 question finishes */}
              {part2.stage === 'QUESTION_DONE' && part2.questionIndex < 2 && (
                <div className="rounded-2xl p-4 bg-emerald-500/15 border border-emerald-400/50 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-sm font-bold text-emerald-200">
                    ✓ Đã hoàn tất Câu {part2.questionIndex + 1}/3. Chuyển sang câu tiếp theo của{' '}
                    {part2MainTeam?.name || 'Đội chính'}?
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      emitHost('host:part2_setup', { questionIndex: part2.questionIndex + 1 })
                    }
                    className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs inline-flex items-center gap-1.5"
                  >
                    <span>
                      Sang Câu {part2.questionIndex + 2} (
                      {(part2.packQuestions || [20, 20, 20])[part2.questionIndex + 1]}đ)
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Step 3: 5-Second Steal Controls for the other 3 teams */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <button
                  type="button"
                  onClick={() => handleUnlock(5, `Cướp quyền (${part2.currentBasePoints}đ)`)}
                  disabled={roomState?.status === 'READY' || Boolean(activeWinner)}
                  className={`py-4 px-4 rounded-2xl font-black text-base flex flex-col items-center justify-center gap-0.5 transition-all disabled:opacity-40 ${
                    part2.stage === 'STEAL_WAIT'
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 ring-4 ring-emerald-400/35 shadow-lg shadow-emerald-500/25'
                      : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <Unlock className="w-5 h-5 stroke-[2.5]" /> MỞ CƯỚP QUYỀN (5s)
                  </span>
                  <span className="text-[11px] font-bold opacity-85">
                    3 đội còn lại • Sau hiệu lệnh MC [Space]
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleLock}
                  disabled={roomState?.status === 'LOCKED'}
                  className="py-4 px-4 rounded-2xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-600 text-white font-black text-base flex flex-col items-center justify-center gap-0.5"
                >
                  <span className="flex items-center gap-1.5">
                    <Lock className="w-5 h-5" /> KHÓA CHUÔNG
                  </span>
                  <span className="text-[11px] text-slate-400">[L]</span>
                </button>

                <button
                  type="button"
                  onClick={handleReset}
                  className="py-4 px-4 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-rose-500/40 text-rose-300 font-black text-base flex flex-col items-center justify-center gap-0.5"
                >
                  <span className="flex items-center gap-1.5">
                    <RotateCcw className="w-5 h-5" /> XÓA TRẠNG THÁI
                  </span>
                  <span className="text-[11px] opacity-80">[R]</span>
                </button>
              </div>

              {/* Active Steal Team Judge Box */}
              {activeWinner && (
                <div className="rounded-2xl p-5 border-2 bg-sky-500/15 border-sky-400 animate-winner-pop">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <span className="inline-block px-2.5 py-0.5 rounded-md bg-sky-400 text-slate-950 font-black text-xs uppercase mb-1">
                        🔔 ĐỘI GIÀNH QUYỀN TRẢ LỜI ({part2.currentBasePoints}Đ)
                      </span>
                      <div className="text-2xl sm:text-3xl font-black text-white">
                        {activeWinner.name}
                      </div>
                      <p className="text-xs text-slate-300">
                        Phản xạ: {(activeWinner.reactionMs / 1000).toFixed(3)}s • Chỉ đưa ra duy nhất 1 đáp án!
                      </p>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => emitHost('host:part2_steal_judge', { outcome: 'correct' })}
                        className="px-5 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-sm inline-flex items-center gap-2"
                      >
                        <CheckCircle2 className="w-5 h-5" />
                        ĐÚNG (+{part2.currentBasePoints}đ)
                      </button>

                      <button
                        type="button"
                        onClick={() => emitHost('host:part2_steal_judge', { outcome: 'wrong' })}
                        className="px-5 py-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black text-sm inline-flex items-center gap-2"
                      >
                        <XCircle className="w-5 h-5" />
                        SAI (-{Math.round(part2.currentBasePoints * 0.5)}đ)
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* ---------------- FREE MODE (Tie-Breaker / Bonus) ---------------- */}
          {phase === 'FREE' && (
            <section className="rounded-3xl bg-slate-900 border border-slate-800 p-5 space-y-4 shadow-xl">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-black text-white">Chế Độ Tự Do (Câu hỏi phụ / Giao lưu)</h2>
                <div className="flex gap-1.5">
                  {['QUEUE', 'SINGLE'].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => emitHost('host:update_settings', { settings: { mode: m } })}
                      className={`px-3 py-1 rounded-lg text-xs font-bold border ${
                        roomState?.settings?.mode === m
                          ? 'bg-amber-400 text-slate-950 border-amber-400'
                          : 'bg-slate-950 text-slate-400 border-slate-800'
                      }`}
                    >
                      {m === 'QUEUE' ? 'Hàng đợi (ms)' : 'Single Winner'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <button
                  type="button"
                  onClick={() => handleUnlock(0, '')}
                  disabled={roomState?.status === 'READY'}
                  className="py-4 px-4 rounded-2xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-black text-base"
                >
                  MỞ CHUÔNG [Space]
                </button>
                <button
                  type="button"
                  onClick={handleLock}
                  disabled={roomState?.status === 'LOCKED'}
                  className="py-4 px-4 rounded-2xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-600 text-white font-black text-base"
                >
                  KHÓA CHUÔNG [L]
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  className="py-4 px-4 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white font-black text-base"
                >
                  LÀM MỚI [R]
                </button>
              </div>

              {buzzQueue.length > 0 && (
                <div className="space-y-2 pt-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-400 uppercase">
                      Hàng đợi bấm chuông ({buzzQueue.length})
                    </span>
                    {buzzQueue.length > 1 && (roomState?.activeTurnIndex ?? 0) + 1 < buzzQueue.length && (
                      <button
                        type="button"
                        onClick={() => emitHost('host:next_turn')}
                        className="px-3 py-1.5 rounded-xl bg-amber-400 text-slate-950 font-black text-xs inline-flex items-center gap-1"
                      >
                        Nhường quyền kế tiếp <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  {buzzQueue.map((entry, idx) => (
                    <div
                      key={entry.sessionId}
                      className={`p-3 rounded-xl border flex items-center justify-between ${
                        idx === (roomState?.activeTurnIndex ?? 0)
                          ? 'bg-amber-400/15 border-amber-400'
                          : 'bg-slate-950 border-slate-800'
                      }`}
                    >
                      <span className="font-bold text-white">
                        #{entry.rank} {entry.name}
                      </span>
                      <span className="font-mono font-bold text-emerald-400">
                        {formatDeltaSeconds(entry.deltaMs)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* ---------------- CONNECTED TEAMS & LIVE SCOREBOARD ---------------- */}
          <section className="rounded-3xl bg-slate-900 border border-slate-800 p-5 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-sky-400" />
                <h2 className="text-base font-extrabold text-white">
                  4 Đội Thi &amp; Bảng Điểm Tổng ({onlineCount}/{players.length} online)
                </h2>
              </div>

              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-slate-400 font-semibold">Chỉnh tay:</span>
                {[5, 10, 15, 20].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setScoreStep(val)}
                    className={`px-2 py-1 rounded-lg font-bold border ${
                      scoreStep === val
                        ? 'bg-amber-400 text-slate-950 border-amber-400'
                        : 'bg-slate-950 text-slate-300 border-slate-800'
                    }`}
                  >
                    ±{val}
                  </button>
                ))}
              </div>
            </div>

            {players.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-800 py-8 px-4 text-center text-slate-500 text-sm">
                Chưa có đội nào vào phòng. Hãy chiếu Mã QR để 4 đội kết nối!
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {players.map((p) => (
                  <div
                    key={p.sessionId}
                    className="py-3 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-3 h-3 rounded-full shrink-0 ${
                          p.online ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'bg-slate-600'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-base text-white truncate">{p.name}</span>
                          {p.isPart2MainTeam && (
                            <span className="text-[10px] font-black px-2 py-0.5 rounded bg-sky-500/20 text-sky-300">
                              Đội chính P2
                            </span>
                          )}
                          {p.hasUsedStar && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-400/15 text-amber-300">
                              ⭐ Đã dùng Sao
                            </span>
                          )}
                          {p.isEliminatedPart1 && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-rose-500/20 text-rose-300">
                              <Ban className="w-3 h-3" /> Loại Phần 1
                              <button
                                type="button"
                                onClick={() =>
                                  emitHost('host:part1_restore_team', { sessionId: p.sessionId })
                                }
                                className="underline ml-1 text-white"
                              >
                                Khôi phục
                              </button>
                            </span>
                          )}
                          {p.isLockedOutCurrentQ && !p.isEliminatedPart1 && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-400">
                              Mất quyền câu này
                            </span>
                          )}
                          {p.flaggedEarlyTap && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-orange-500/20 text-orange-300">
                              <AlertCircle className="w-3 h-3" /> Bấm sớm (2s)
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 ml-auto">
                      <button
                        type="button"
                        onClick={() =>
                          emitHost('host:update_score', {
                            sessionId: p.sessionId,
                            delta: -scoreStep,
                          })
                        }
                        className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center"
                      >
                        <Minus className="w-4 h-4" />
                      </button>

                      <span className="min-w-[3.5rem] text-center font-mono font-black text-lg text-amber-400">
                        {p.score}
                      </span>

                      <button
                        type="button"
                        onClick={() =>
                          emitHost('host:update_score', {
                            sessionId: p.sessionId,
                            delta: scoreStep,
                          })
                        }
                        className="w-8 h-8 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 flex items-center justify-center"
                      >
                        <Plus className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(`Xóa đội "${p.name}" khỏi phòng thi?`)) {
                            emitHost('host:kick_player', { sessionId: p.sessionId });
                          }
                        }}
                        className="ml-1 p-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/25 text-rose-400"
                        title="Xóa (Kick)"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* ==================== RIGHT COLUMN (4 COLS): OBS STUDIO PANEL + QR + SETTINGS ==================== */}
        <div className="lg:col-span-4 space-y-5">
          {/* 1. OBS STUDIO INTEGRATION CARD */}
          <section className="rounded-3xl bg-slate-900 border border-purple-500/40 p-5 shadow-xl space-y-4">
            <div className="flex items-center gap-2">
              <Layers className="w-5 h-5 text-purple-400" />
              <h2 className="text-base font-black text-white">Trình Chiếu OBS Studio (Chuẩn 4K Siêu Nét)</h2>
            </div>

            <p className="text-xs text-slate-400 leading-relaxed">
              Trong OBS chọn <strong>Sources → Browser</strong>, nhập{' '}
              <strong className="text-amber-300">Width: 3840 · Height: 2160</strong> rồi chuột phải vào khung chọn{' '}
              <strong className="text-emerald-300">Transform → Fit to screen</strong> để chữ sắc nét 4K Retina tuyệt đối không bị bể hình.
            </p>

            <div className="space-y-2">
              {[
                { key: 'obs_full', label: 'Thanh đáy Đầy đủ (Đồng hồ + 4 Đội + Đội nhanh nhất)', url: obsFullUrl },
                { key: 'obs_popup', label: 'Chỉ Đồng hồ & Đội bấm nhanh nhất', url: obsPopupUrl },
                { key: 'obs_score', label: 'Chỉ Điểm 4 đội thi', url: obsScoreUrl },
                { key: 'obs_chroma', label: 'Phông Xanh lá (Chroma Key)', url: obsChromaUrl },
              ].map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-950 border border-slate-800"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-200">{item.label}</div>
                    <div className="text-[10px] font-mono text-slate-500 truncate">{item.url}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(item.key, item.url)}
                    className="shrink-0 px-2.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold inline-flex items-center gap-1"
                  >
                    {copiedKey === item.key ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedKey === item.key ? 'Đã chép' : 'Copy'}
                  </button>
                </div>
              ))}
            </div>

            {/* Live OBS Layer Toggles */}
            <div className="pt-3 border-t border-slate-800 space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5" /> Bật/Tắt nhanh lớp hiển thị trên OBS
              </div>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { field: 'showScoreboard', label: 'Điểm 4 đội thi' },
                  { field: 'showTimer', label: 'Ô Đồng hồ đếm ngược' },
                  { field: 'showRoundBanner', label: 'Ô Đội bấm sớm nhất' },
                  { field: 'showQrOverlay', label: 'Popup QR sảnh chờ' },
                ].map((toggle) => (
                  <button
                    key={toggle.field}
                    type="button"
                    onClick={() =>
                      emitHost('host:update_obs', {
                        obs: { [toggle.field]: !obs[toggle.field] },
                      })
                    }
                    className={`px-3 py-2 rounded-xl border text-xs font-bold text-left transition-all ${
                      obs[toggle.field]
                        ? 'bg-purple-500/20 border-purple-400 text-purple-200'
                        : 'bg-slate-950 border-slate-800 text-slate-500'
                    }`}
                  >
                    {obs[toggle.field] ? '● ' : '○ '}
                    {toggle.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* 2. QR & ROOM CODE CARD */}
          <section className="rounded-3xl bg-slate-900 border border-slate-800 p-5 shadow-xl text-center">
            <span className="text-xs font-bold uppercase tracking-widest text-slate-400">
              Mã Phòng Thi Đấu
            </span>
            <div className="mt-1 mb-3 text-4xl font-black tracking-[0.22em] text-amber-400 font-mono">
              {roomCode || '-----'}
            </div>

            <div className="bg-white p-3.5 rounded-2xl inline-block mx-auto">
              {joinUrl ? (
                <QRCodeSVG value={joinUrl} size={175} level="M" includeMargin={false} />
              ) : (
                <div className="w-[175px] h-[175px] flex items-center justify-center text-slate-400 text-xs">
                  Đang tạo QR...
                </div>
              )}
            </div>

            <div className="mt-3 text-left space-y-1.5">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Link máy chủ cho điện thoại thí sinh
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={customBaseUrl}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCustomBaseUrl(val);
                    emitHost('host:update_settings', { settings: { publicBaseUrl: val } });
                  }}
                  placeholder="https://... hoặc http://192.168.1.x:5173"
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-slate-200 focus:border-amber-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => copyText('join', joinUrl)}
                  className="shrink-0 px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white"
                >
                  {copiedKey === 'join' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
              {lanIps.length > 1 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {lanIps.map((ip) => {
                    const candidate = `${window.location.protocol}//${ip}${
                      window.location.port ? `:${window.location.port}` : ''
                    }`;
                    return (
                      <button
                        key={ip}
                        type="button"
                        onClick={() => {
                          setCustomBaseUrl(candidate);
                          emitHost('host:update_settings', { settings: { publicBaseUrl: candidate } });
                        }}
                        className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono"
                      >
                        {ip}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* 3. ANTI-CHEAT SETTINGS */}
          <section className="rounded-3xl bg-slate-900 border border-slate-800 p-5 shadow-xl space-y-3">
            <div>
              <span className="flex items-center gap-1.5 text-sm font-bold text-white">
                <Settings className="w-4 h-4 text-slate-400" />
                Xử lý bấm trước hiệu lệnh MC
              </span>
              <span className="block text-xs text-slate-400 mt-0.5">
                Áp dụng cho quy định “NHƯNG chỉ sau khi MC nói dứt câu hiệu lệnh” (10s P1 &amp; 5s P2)
              </span>
            </div>

            <div className="grid grid-cols-1 gap-1.5">
              {[
                {
                  id: 'PENALTY_2S',
                  title: 'Khóa phạt 2 giây khi mở chuông (Khuyên dùng)',
                  desc: 'Ai chạm sớm trước hiệu lệnh sẽ bị trễ 2.0s đầu',
                },
                {
                  id: 'LOCKOUT_ROUND',
                  title: 'Phạm quy — Mất quyền ở lượt câu đó',
                  desc: 'Ai bấm trước khi MC dứt lời bị khóa hết câu hỏi đó',
                },
                {
                  id: 'IGNORE',
                  title: 'Chỉ bỏ qua cú bấm sớm',
                  desc: 'Không ăn chuông khi đang khóa, mở chuông phải bấm lại',
                },
              ].map((opt) => {
                const currentMode =
                  roomState?.settings?.falseStartMode ||
                  (roomState?.settings?.falseStartPenalty ? 'PENALTY_2S' : 'IGNORE');
                const active = currentMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      emitHost('host:update_settings', {
                        settings: { falseStartMode: opt.id },
                      })
                    }
                    className={`p-2.5 rounded-xl border text-left transition-all ${
                      active
                        ? 'bg-emerald-500/15 border-emerald-400 text-white'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-xs font-bold">{opt.title}</div>
                    <div className="text-[10px] opacity-80">{opt.desc}</div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
