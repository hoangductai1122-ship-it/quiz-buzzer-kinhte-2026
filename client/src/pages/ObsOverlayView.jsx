import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  Bell,
  Trophy,
  Star,
  Sparkles,
  Clock,
  CheckCircle2,
  XCircle,
  Ban,
  AlertTriangle,
} from 'lucide-react';
import { socket, formatDeltaSeconds } from '../lib/socket.js';
import { buildJoinBaseUrl, getSavedHostSession } from '../lib/storage.js';
import {
  playWinnerBell,
  playBigPictureAlert,
  playCorrectChime,
  playWrongBuzzer,
  playStarSound,
  playTimeUpSound,
  playNextTurnChime,
} from '../lib/audio.js';
import { useSyncedCountdown } from '../lib/useCountdown.js';

/**
 * Dedicated Transparent OBS Studio Browser Source Overlay (/obs)
 *
 * URL Parameters:
 * - ?room=XXXXX             (required; falls back to saved host room)
 * - ?mode=full|popup|scoreboard|timer (default: full)
 * - ?chroma=green           (optional chroma-key green screen instead of alpha transparency)
 * - ?mute=1                 (optional mute if OBS gets audio from another scene)
 */
export default function ObsOverlayView() {
  const [searchParams] = useSearchParams();
  const savedHost = getSavedHostSession();
  const roomCode = (searchParams.get('room') || savedHost.roomCode || '').trim().toUpperCase();
  const layoutMode = (searchParams.get('mode') || 'full').toLowerCase();
  const chroma = (searchParams.get('chroma') || '').toLowerCase();
  const isMuted = searchParams.get('mute') === '1';

  const [roomState, setRoomState] = useState(null);
  const [lanIps, setLanIps] = useState([]);

  // Apply transparent (or chroma green) background class to <html> so OBS composites cleanly
  useEffect(() => {
    const html = document.documentElement;
    const cls = chroma === 'green' ? 'obs-chroma-green' : 'obs-transparent';
    html.classList.add(cls);
    return () => {
      html.classList.remove('obs-transparent', 'obs-chroma-green');
    };
  }, [chroma]);

  const joinObsChannel = useCallback(() => {
    if (!roomCode) return;
    socket.emit('screen:join', { roomCode }, (res) => {
      if (res?.ok) {
        setRoomState(res.room);
        setLanIps(res.lanIps || []);
      }
    });
  }, [roomCode]);

  useEffect(() => {
    joinObsChannel();

    const onConnect = () => joinObsChannel();
    const onRoomState = (state) => setRoomState(state);

    const onFirstBuzz = (payload) => {
      if (isMuted) return;
      if (payload?.buzzType === 'BIG_PICTURE') {
        playBigPictureAlert();
      } else {
        playWinnerBell();
      }
    };
    const onJudgeResult = (payload) => {
      if (isMuted) return;
      if (payload?.outcome === 'correct') playCorrectChime();
      else playWrongBuzzer();
    };
    const onStarActivated = () => {
      if (!isMuted) playStarSound();
    };
    const onTimerExpired = () => {
      if (!isMuted) playTimeUpSound();
    };
    const onTurnChanged = () => {
      if (!isMuted) playNextTurnChime();
    };

    socket.on('connect', onConnect);
    socket.on('room:state', onRoomState);
    socket.on('room:first_buzz', onFirstBuzz);
    socket.on('room:judge_result', onJudgeResult);
    socket.on('room:star_activated', onStarActivated);
    socket.on('room:timer_expired', onTimerExpired);
    socket.on('room:turn_changed', onTurnChanged);

    return () => {
      socket.off('connect', onConnect);
      socket.off('room:state', onRoomState);
      socket.off('room:first_buzz', onFirstBuzz);
      socket.off('room:judge_result', onJudgeResult);
      socket.off('room:star_activated', onStarActivated);
      socket.off('room:timer_expired', onTimerExpired);
      socket.off('room:turn_changed', onTurnChanged);
    };
  }, [joinObsChannel, isMuted]);

  const comp = roomState?.competition;
  const countdown = useSyncedCountdown(comp?.timer, { playTicks: !isMuted });

  if (!roomCode) {
    return (
      <div className="w-screen h-screen flex items-center justify-center p-8">
        <div className="bg-slate-950/90 border border-amber-400/50 rounded-2xl px-6 py-4 text-center text-white shadow-2xl">
          <p className="font-bold text-amber-400 text-lg">OBS Overlay — Thiếu mã phòng</p>
          <p className="text-sm text-slate-300 mt-1">
            Hãy thêm <code className="text-emerald-400">?room=MÃ_PHÒNG</code> vào URL Browser Source trong OBS.
          </p>
        </div>
      </div>
    );
  }

  if (!roomState) {
    return null;
  }

  const players = roomState.players || [];
  const buzzQueue = roomState.buzzQueue || [];
  const activeWinner = roomState.activeWinner || null;
  const activeIdx = roomState.activeTurnIndex ?? 0;
  const runnerUps = buzzQueue.filter((_, idx) => idx !== activeIdx).slice(0, 2);

  const obs = comp?.obs || {
    showScoreboard: true,
    showTimer: true,
    showRoundBanner: true,
    showQrOverlay: false,
  };

  const showTopHud =
    (layoutMode === 'full' || layoutMode === 'timer' || layoutMode === 'popup') &&
    (obs.showRoundBanner || obs.showTimer);
  const showCenterPopup = layoutMode === 'full' || layoutMode === 'popup';
  const showScoreboardBar =
    (layoutMode === 'full' || layoutMode === 'scoreboard') && obs.showScoreboard && players.length > 0;

  const isBigPictureBuzz = activeWinner?.buzzType === 'BIG_PICTURE';
  const isStealBuzz = activeWinner?.buzzType === 'STEAL';
  const notice = comp?.lastNotice || null;

  const phaseTitle =
    comp?.phase === 'PART1_INSIGHT'
      ? `PHẦN 1: INSIGHT CHECK • Đã mở ${comp.part1.openedCount}/9 mảnh`
      : comp?.phase === 'PART2_FINISH'
      ? `PHẦN 2: HEAD TO FINISH • Gói ${comp.part2.pack} • Câu ${comp.part2.questionIndex + 1} (${comp.part2.currentBasePoints}đ)`
      : 'VÒNG 2: GAME ON — NHÌN LẠI KINH TẾ 2026';

  const baseForQr = (roomState.settings?.publicBaseUrl || buildJoinBaseUrl(lanIps)).replace(/\/$/, '');
  const joinUrl = `${baseForQr}/play?room=${roomCode}`;

  return (
    <div className="relative w-screen h-screen overflow-hidden select-none pointer-events-none font-sans">
      {/* ==================== 1. TOP-LEFT ROUND BADGE & TOP-RIGHT TIMER HUD ==================== */}
      {showTopHud && (
        <div className="absolute top-6 left-8 right-8 flex items-start justify-between gap-4">
          {/* Top-Left Competition Badge */}
          {obs.showRoundBanner && layoutMode !== 'timer' ? (
            <div className="bg-slate-950/85 backdrop-blur-md border border-white/15 rounded-2xl px-5 py-3 shadow-2xl flex items-center gap-3.5">
              <div className="w-3 h-3 rounded-full bg-amber-400 shadow-[0_0_12px_#fbbf24]" />
              <div>
                <div className="text-[11px] font-black uppercase tracking-[0.22em] text-amber-400">
                  NHÌN LẠI KINH TẾ 2026
                </div>
                <div className="text-base font-extrabold text-white tracking-tight">
                  {phaseTitle}
                </div>
              </div>
              {comp?.phase === 'PART2_FINISH' && comp.part2.starActive && (
                <div className="ml-2 px-3 py-1 rounded-xl bg-amber-400 text-slate-950 font-black text-xs uppercase flex items-center gap-1.5 animate-pulse shadow-[0_0_20px_rgba(251,191,36,0.7)]">
                  <Star className="w-4 h-4 fill-slate-950" />
                  Ngôi sao hy vọng
                </div>
              )}
            </div>
          ) : (
            <div />
          )}

          {/* Top-Right Synchronized Countdown Timer & Buzzer Ready Indicator */}
          {obs.showTimer && (
            <div className="flex items-center gap-3">
              {roomState.status === 'READY' && !activeWinner && (
                <div className="px-5 py-3 rounded-2xl bg-emerald-500 text-slate-950 font-black text-lg uppercase tracking-wider shadow-[0_0_35px_rgba(16,185,129,0.75)] flex items-center gap-2.5 animate-pulse">
                  <Bell className="w-6 h-6 stroke-[2.5]" />
                  <span>CHUÔNG ĐANG MỞ!</span>
                </div>
              )}

              {countdown.active && (
                <div
                  className={`min-w-[170px] rounded-2xl px-5 py-3 backdrop-blur-md border-2 shadow-2xl transition-colors ${
                    countdown.isUrgent
                      ? 'bg-rose-600/95 border-rose-300 text-white animate-pulse shadow-[0_0_35px_rgba(225,29,72,0.8)]'
                      : 'bg-slate-950/90 border-sky-400/70 text-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[11px] font-bold uppercase tracking-wider opacity-85 truncate max-w-[150px]">
                      {countdown.label || 'Thời gian'}
                    </span>
                    <Clock className="w-4 h-4 shrink-0" />
                  </div>
                  <div className="mt-0.5 text-4xl font-mono font-black tracking-tight leading-none">
                    {countdown.secondsText}s
                  </div>
                  <div className="mt-2 h-1.5 w-full rounded-full bg-white/20 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-75 ${
                        countdown.isUrgent ? 'bg-white' : 'bg-sky-400'
                      }`}
                      style={{ width: `${Math.round(countdown.progress * 100)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ==================== 2. CENTER BROADCAST POPUPS (BUZZ WINNER / NOTICE / OPTIONAL QR) ==================== */}
      {showCenterPopup && (
        <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 flex flex-col items-center justify-center px-8">
          {/* A. ACTIVE BUZZ WINNER SPOTLIGHT */}
          {activeWinner ? (
            <div className="w-full max-w-4xl animate-winner-pop">
              <div
                className={`rounded-[2rem] border-4 px-10 py-8 text-center backdrop-blur-xl shadow-[0_20px_80px_rgba(0,0,0,0.75)] ${
                  isBigPictureBuzz
                    ? 'bg-gradient-to-br from-purple-950/95 via-slate-950/95 to-amber-950/95 border-amber-400 shadow-[0_0_90px_rgba(251,191,36,0.5)]'
                    : isStealBuzz
                    ? 'bg-gradient-to-br from-sky-950/95 via-slate-950/95 to-slate-900/95 border-sky-400 shadow-[0_0_80px_rgba(56,189,248,0.45)]'
                    : 'bg-gradient-to-br from-amber-950/90 via-slate-950/95 to-slate-900/95 border-amber-400 shadow-[0_0_80px_rgba(251,191,36,0.45)]'
                }`}
              >
                <div className="inline-flex items-center gap-2 px-5 py-1.5 rounded-full bg-amber-400 text-slate-950 font-black text-base uppercase tracking-wider mb-4">
                  {isBigPictureBuzz ? (
                    <>
                      <Sparkles className="w-5 h-5" />
                      XIN ĐOÁN BỨC TRANH CHỦ ĐỀ (+{comp?.part1?.bigPictureBonus || 70}Đ)
                    </>
                  ) : isStealBuzz ? (
                    <>
                      <Bell className="w-5 h-5" />
                      GIÀNH QUYỀN TRẢ LỜI ({comp?.part2?.currentBasePoints || 20}Đ)
                    </>
                  ) : (
                    <>
                      <Trophy className="w-5 h-5" />
                      {activeIdx === 0
                        ? 'ĐỘI BẤM CHUÔNG NHANH NHẤT!'
                        : `QUYỀN TRẢ LỜI (#${activeWinner.rank})`}
                    </>
                  )}
                </div>

                <h1 className="text-6xl md:text-7xl font-black text-white tracking-tight drop-shadow-lg break-words">
                  {activeWinner.name}
                </h1>

                <div className="mt-4 flex items-center justify-center gap-4 text-lg font-bold text-amber-300 font-mono">
                  {activeIdx === 0 ? (
                    <span>Phản xạ: {(activeWinner.reactionMs / 1000).toFixed(3)}s</span>
                  ) : (
                    <span>Độ trễ: {formatDeltaSeconds(activeWinner.deltaMs)}</span>
                  )}
                </div>

                {runnerUps.length > 0 && (
                  <div className="mt-5 pt-4 border-t border-white/15 flex flex-wrap items-center justify-center gap-3">
                    {runnerUps.map((r) => (
                      <div
                        key={r.sessionId}
                        className="px-4 py-1.5 rounded-xl bg-white/10 text-sm font-bold text-slate-200 flex items-center gap-2"
                      >
                        <span className="text-slate-400">#{r.rank}</span>
                        <span>{r.name}</span>
                        <span className="font-mono text-rose-300">
                          {formatDeltaSeconds(r.deltaMs)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : notice ? (
            /* B. RESULT / STAR / DRAW NOTICE BANNER */
            <div className="w-full max-w-3xl animate-winner-pop">
              <div
                className={`rounded-3xl border-2 px-8 py-6 backdrop-blur-xl shadow-2xl flex items-center gap-5 ${
                  notice.type === 'correct'
                    ? 'bg-emerald-950/92 border-emerald-400 text-white'
                    : notice.type === 'wrong'
                    ? 'bg-rose-950/92 border-rose-400 text-white'
                    : notice.type === 'star'
                    ? 'bg-amber-950/92 border-amber-400 text-white'
                    : 'bg-slate-950/92 border-sky-400 text-white'
                }`}
              >
                <div className="shrink-0">
                  {notice.type === 'correct' && (
                    <CheckCircle2 className="w-14 h-14 text-emerald-400" />
                  )}
                  {notice.type === 'wrong' && <XCircle className="w-14 h-14 text-rose-400" />}
                  {notice.type === 'star' && (
                    <Star className="w-14 h-14 text-amber-400 fill-amber-400" />
                  )}
                  {(notice.type === 'info' || notice.type === 'big_picture') && (
                    <Sparkles className="w-14 h-14 text-sky-400" />
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="text-2xl md:text-3xl font-black tracking-tight">
                    {notice.title}
                  </div>
                  {notice.subtitle && (
                    <div className="text-base font-semibold text-white/85 mt-1">
                      {notice.subtitle}
                    </div>
                  )}
                </div>

                {typeof notice.pointsDelta === 'number' && notice.pointsDelta !== 0 && (
                  <div
                    className={`shrink-0 px-4 py-2 rounded-2xl font-mono font-black text-3xl ${
                      notice.pointsDelta > 0
                        ? 'bg-emerald-400 text-slate-950'
                        : 'bg-rose-500 text-white'
                    }`}
                  >
                    {notice.pointsDelta > 0 ? `+${notice.pointsDelta}` : notice.pointsDelta}
                  </div>
                )}
              </div>
            </div>
          ) : obs.showQrOverlay ? (
            /* C. OPTIONAL QR OVERLAY (Toggleable live from Host for lobby check-in) */
            <div className="bg-slate-950/92 backdrop-blur-xl border-2 border-amber-400/70 rounded-[2rem] p-8 text-center shadow-2xl animate-winner-pop">
              <div className="text-sm font-black uppercase tracking-[0.2em] text-amber-400 mb-3">
                Quét mã QR kết nối chuông đội thi
              </div>
              <div className="bg-white p-4 rounded-2xl inline-block">
                <QRCodeSVG value={joinUrl} size={220} level="M" includeMargin={false} />
              </div>
              <div className="mt-3 font-mono font-black text-4xl tracking-[0.22em] text-white">
                {roomCode}
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* ==================== 3. BOTTOM TV LOWER-THIRD SCOREBOARD (4 TEAMS) ==================== */}
      {showScoreboardBar && (
        <div className="absolute bottom-6 left-8 right-8">
          <div
            className="grid gap-4"
            style={{
              gridTemplateColumns: `repeat(${Math.min(4, Math.max(1, players.length))}, minmax(0, 1fr))`,
            }}
          >
            {players.map((p) => {
              const isBuzzWinner = activeWinner?.sessionId === p.sessionId;
              const isMainTeam = p.isPart2MainTeam;
              const isChooser =
                comp?.phase === 'PART1_INSIGHT' && comp.part1.chooserSessionId === p.sessionId;
              const hasStarNow = isMainTeam && comp?.part2?.starActive;

              let cardClasses =
                'bg-slate-950/88 border-white/15 text-white';
              if (isBuzzWinner) {
                cardClasses =
                  'bg-amber-400 border-yellow-100 text-slate-950 -translate-y-2 shadow-[0_0_40px_rgba(251,191,36,0.75)]';
              } else if (p.isEliminatedPart1 && comp?.phase === 'PART1_INSIGHT') {
                cardClasses = 'bg-rose-950/80 border-rose-500/40 text-rose-200/75 opacity-70';
              } else if (p.isLockedOutCurrentQ && comp?.phase === 'PART1_INSIGHT') {
                cardClasses = 'bg-slate-900/75 border-slate-700 text-slate-400 opacity-65';
              } else if (isMainTeam) {
                cardClasses =
                  'bg-sky-950/92 border-sky-400 text-white -translate-y-1 shadow-[0_0_30px_rgba(56,189,248,0.45)]';
              }

              return (
                <div
                  key={p.sessionId}
                  className={`rounded-2xl border-2 backdrop-blur-md px-5 py-3.5 transition-all duration-200 shadow-2xl flex items-center justify-between gap-3 ${cardClasses}`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                          p.online
                            ? isBuzzWinner
                              ? 'bg-slate-950'
                              : 'bg-emerald-400'
                            : 'bg-slate-500'
                        }`}
                      />
                      <span className="font-black text-xl truncate">{p.name}</span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider">
                      {isBuzzWinner && (
                        <span className="px-2 py-0.5 rounded bg-slate-950 text-amber-400">
                          🔔 Đang trả lời
                        </span>
                      )}
                      {hasStarNow && (
                        <span className="px-2 py-0.5 rounded bg-amber-400 text-slate-950 inline-flex items-center gap-1">
                          <Star className="w-3 h-3 fill-slate-950" /> Sao hy vọng
                        </span>
                      )}
                      {isMainTeam && !hasStarNow && (
                        <span className="px-2 py-0.5 rounded bg-sky-400/20 text-sky-300">
                          Đội thi chính • Gói {comp.part2.pack}
                        </span>
                      )}
                      {isChooser && !isBuzzWinner && !p.isEliminatedPart1 && (
                        <span className="px-2 py-0.5 rounded bg-amber-400/20 text-amber-300">
                          Chọn mảnh ghép
                        </span>
                      )}
                      {p.isEliminatedPart1 && comp?.phase === 'PART1_INSIGHT' && (
                        <span className="inline-flex items-center gap-1 text-rose-300">
                          <Ban className="w-3 h-3" /> Dừng Phần 1
                        </span>
                      )}
                      {p.isLockedOutCurrentQ &&
                        !p.isEliminatedPart1 &&
                        comp?.phase === 'PART1_INSIGHT' && (
                          <span className="text-slate-400">✗ Hết lượt câu này</span>
                        )}
                      {p.flaggedEarlyTap && (
                        <span className="inline-flex items-center gap-1 text-orange-300">
                          <AlertTriangle className="w-3 h-3" /> Phạt 2s
                        </span>
                      )}
                    </div>
                  </div>

                  <div
                    className={`font-mono font-black text-4xl tracking-tight shrink-0 ${
                      isBuzzWinner ? 'text-slate-950' : 'text-amber-400'
                    }`}
                  >
                    {p.score}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
