import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  Bell,
  Lock,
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
 * Calibrated specifically to dock inside the bottom safe-zone (y = 6.35" .. 7.40")
 * of the 16:9 "NHÌN LẠI KINH TẾ 2026" PowerPoint presentation:
 * - Zero top/center clutter covering the 9-Piece Puzzle Board, Questions, or Videos.
 * - Combines: [1. Countdown Timer & Buzzer State] + [2. 4-Team Names & Scores] + [3. Fastest Team / Result Spotlight]
 *   into one cohesive Editorial Gala (Velvet Burgundy & Brushed Champagne Gold) horizontal lower-third dock.
 */
export default function ObsOverlayView() {
  const [searchParams] = useSearchParams();
  const savedHost = getSavedHostSession();
  const roomCode = (searchParams.get('room') || savedHost.roomCode || 'KT2026').trim().toUpperCase();
  const layoutMode = (searchParams.get('mode') || 'full').toLowerCase();
  const chroma = (searchParams.get('chroma') || '').toLowerCase();
  const isMuted = searchParams.get('mute') === '1';

  const [roomState, setRoomState] = useState(null);
  const [lanIps, setLanIps] = useState([]);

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

  if (!roomState) {
    return null;
  }

  const players = roomState.players || [];
  const buzzQueue = roomState.buzzQueue || [];
  const activeWinner = roomState.activeWinner || null;
  const firstWinner = roomState.firstWinner || activeWinner || null;
  const activeIdx = roomState.activeTurnIndex ?? 0;
  const runnerUp = buzzQueue.find((_, idx) => idx !== activeIdx) || null;

  const obs = comp?.obs || {
    showScoreboard: true,
    showTimer: true,
    showRoundBanner: true,
    showQrOverlay: false,
  };

  const isBigPictureBuzz = activeWinner?.buzzType === 'BIG_PICTURE';
  const isStealBuzz = activeWinner?.buzzType === 'STEAL';
  const notice = comp?.lastNotice || null;
  const isBuzzerOpen = roomState.status === 'READY';

  const showTimerModule =
    (layoutMode === 'full' || layoutMode === 'timer' || layoutMode === 'popup') && obs.showTimer;
  const showTeamsModule =
    (layoutMode === 'full' || layoutMode === 'scoreboard') && obs.showScoreboard;
  const showWinnerModule =
    (layoutMode === 'full' || layoutMode === 'popup' || layoutMode === 'timer') &&
    (obs.showRoundBanner || Boolean(activeWinner) || Boolean(notice));

  const showBottomDock = showTimerModule || showTeamsModule || showWinnerModule;

  // Pad or slice up to 4 slots so the 4-team grid stays balanced even during check-in
  const teamSlots =
    players.length > 0
      ? players
      : [1, 2, 3, 4].map((n) => ({
          sessionId: `placeholder_${n}`,
          name: `Đội 0${n}`,
          score: 0,
          online: false,
          isPlaceholder: true,
        }));

  const phaseShort =
    comp?.phase === 'PART1_INSIGHT'
      ? `PHẦN I · ${comp.part1.openedCount}/9 MẢNH`
      : comp?.phase === 'PART2_FINISH'
      ? `PHẦN II · GÓI ${comp.part2.pack} · CÂU ${comp.part2.questionIndex + 1} (${comp.part2.currentBasePoints}Đ)`
      : 'VÒNG II · GAME ON';

  const baseForQr = (roomState.settings?.publicBaseUrl || buildJoinBaseUrl(lanIps)).replace(
    /\/$/,
    ''
  );
  const joinUrl = `${baseForQr}/play?room=${roomCode}`;

  return (
    <div className="relative w-screen h-screen overflow-hidden select-none pointer-events-none font-sans">
      {/* OPTIONAL LOBBY QR POPUP (Only shown when Host explicitly toggles "Popup QR sảnh chờ") */}
      {obs.showQrOverlay && (
        <div className="absolute inset-x-0 top-[44%] -translate-y-1/2 flex justify-center px-8">
          <div className="bg-[#180407]/95 backdrop-blur-xl border border-[#D8B47A] px-8 py-6 text-center shadow-2xl">
            <div className="text-xs font-bold uppercase tracking-[0.22em] text-[#D8B47A] mb-3">
              Quét mã QR kết nối chuông đội thi
            </div>
            <div className="bg-white p-3.5 inline-block">
              <QRCodeSVG value={joinUrl} size={200} level="M" includeMargin={false} />
            </div>
            <div className="mt-3 font-mono font-black text-3xl tracking-[0.25em] text-[#FAF6F0]">
              {roomCode}
            </div>
          </div>
        </div>
      )}

      {/* ==================== ALL-IN-ONE BOTTOM BROADCAST DOCK ==================== */}
      {/* Exact fit inside bottom safe-zone of Slide (left/right = 5.625vw = 0.75" on 13.333", height = 12.6vh = 136px on 1080p) */}
      {showBottomDock && (
        <div
          className="absolute flex items-stretch gap-[0.7vw]"
          style={{
            left: '5.625vw',
            right: '5.625vw',
            bottom: '1.35vh',
            height: '12.6vh',
          }}
        >
          {/* ---------------- 1. LEFT MODULE: TIMER & BUZZER STATE ---------------- */}
          {showTimerModule && (
            <div
              className={`relative shrink-0 w-[13.5vw] flex flex-col justify-between px-[1vw] py-[1vh] border transition-all duration-150 overflow-hidden ${
                countdown.active && countdown.isUrgent
                  ? 'bg-[#7F1D1D]/95 border-[#FCA5A5] text-white shadow-[0_0_24px_rgba(239,68,68,0.55)]'
                  : isBuzzerOpen
                  ? 'bg-[#064E3B]/95 border-[#34D399] text-[#ECFDF5] shadow-[0_0_22px_rgba(16,185,129,0.45)]'
                  : countdown.active
                  ? 'bg-[#21070A]/95 border-[#D8B47A] text-[#FAF6F0]'
                  : 'bg-[#190407]/92 border-[#5A3E2B] text-[#FAF6F0]'
              }`}
            >
              {/* Top accent hairline */}
              <div
                className={`absolute top-0 left-0 right-0 h-[2px] ${
                  countdown.isUrgent
                    ? 'bg-[#FCA5A5]'
                    : isBuzzerOpen
                    ? 'bg-[#34D399]'
                    : 'bg-[#D8B47A]'
                }`}
              />

              <div className="flex items-center justify-between gap-1">
                <span className="text-[0.68vw] font-bold uppercase tracking-[0.14em] truncate opacity-90">
                  {countdown.active
                    ? isBuzzerOpen
                      ? 'MỞ CHUÔNG'
                      : 'THỜI GIAN'
                    : isBuzzerOpen
                    ? 'CHUÔNG ĐANG MỞ'
                    : 'TRẠNG THÁI'}
                </span>
                {isBuzzerOpen ? (
                  <Bell className="w-[0.95vw] h-[0.95vw] text-[#34D399] animate-bounce shrink-0" />
                ) : countdown.active ? (
                  <Clock className="w-[0.9vw] h-[0.9vw] text-[#D8B47A] shrink-0" />
                ) : (
                  <Lock className="w-[0.85vw] h-[0.85vw] text-[#B59E98] shrink-0" />
                )}
              </div>

              {countdown.active ? (
                <div className="font-mono font-black text-[2.35vw] leading-none tracking-tight text-center my-auto">
                  {countdown.secondsText}
                  <span className="text-[1.1vw] font-bold opacity-80 ml-0.5">s</span>
                </div>
              ) : isBuzzerOpen ? (
                <div className="font-black text-[1.25vw] leading-tight tracking-wide text-[#6EE7B7] text-center my-auto uppercase">
                  BẤM NGAY!
                </div>
              ) : (
                <div className="text-center my-auto">
                  <div className="font-bold text-[0.95vw] text-[#B59E98] tracking-wider uppercase">
                    CHUÔNG KHÓA
                  </div>
                </div>
              )}

              {/* Bottom progress bar or round micro-caption */}
              {countdown.active ? (
                <div className="h-[0.42vh] w-full bg-white/15 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-75 ${
                      countdown.isUrgent
                        ? 'bg-white'
                        : isBuzzerOpen
                        ? 'bg-[#34D399]'
                        : 'bg-[#D8B47A]'
                    }`}
                    style={{ width: `${Math.round(countdown.progress * 100)}%` }}
                  />
                </div>
              ) : (
                <div className="text-[0.62vw] font-semibold tracking-wider text-[#B59E98] truncate text-center uppercase">
                  {phaseShort}
                </div>
              )}
            </div>
          )}

          {/* ---------------- 2. CENTER MODULE: 4 TEAMS NAME + SCORE ---------------- */}
          {showTeamsModule && (
            <div
              className="flex-1 grid gap-[0.55vw] min-w-0"
              style={{
                gridTemplateColumns: `repeat(${Math.min(4, Math.max(1, teamSlots.length))}, minmax(0, 1fr))`,
              }}
            >
              {teamSlots.map((p) => {
                const isFastestWinner = firstWinner && firstWinner.sessionId === p.sessionId;
                const isActiveTurn = activeWinner && activeWinner.sessionId === p.sessionId;
                const isMainTeam = Boolean(p.isPart2MainTeam);
                const isChooser =
                  comp?.phase === 'PART1_INSIGHT' && comp?.part1?.chooserSessionId === p.sessionId;
                const hasStarNow = isMainTeam && Boolean(comp?.part2?.starActive);
                const isElimP1 =
                  comp?.phase === 'PART1_INSIGHT' && Boolean(p.isEliminatedPart1);
                const isLockedQ =
                  (comp?.phase === 'PART1_INSIGHT' || comp?.phase === 'PART2_FINISH') &&
                  !isElimP1 &&
                  Boolean(p.isLockedOutCurrentQ);

                let boxCls = 'bg-[#1D0609]/92 border-[#5A3E2B] text-[#FAF6F0]';
                let topRuleCls = 'bg-[#6E4F3A]';
                let scoreCls = 'text-[#F0DFC2]';

                if (isActiveTurn) {
                  boxCls =
                    'bg-gradient-to-b from-[#E5C48B] to-[#C89D5C] border-[#FFF8EB] text-[#1A0406] shadow-[0_0_28px_rgba(216,180,122,0.7)]';
                  topRuleCls = 'bg-white';
                  scoreCls = 'text-[#1A0406]';
                } else if (isElimP1) {
                  boxCls = 'bg-[#160305]/80 border-[#4A1C20] text-[#8E6F6B] opacity-65';
                  topRuleCls = 'bg-[#7F1D1D]';
                  scoreCls = 'text-[#9E827E]';
                } else if (isLockedQ) {
                  boxCls = 'bg-[#170407]/85 border-[#3E2A22] text-[#9A8682] opacity-75';
                  topRuleCls = 'bg-[#4A352A]';
                  scoreCls = 'text-[#C4B097]';
                } else if (isMainTeam) {
                  boxCls =
                    'bg-[#2A0B10]/95 border-[#D8B47A] text-[#FAF6F0] shadow-[0_0_18px_rgba(216,180,122,0.3)]';
                  topRuleCls = 'bg-[#D8B47A]';
                  scoreCls = 'text-[#F0DFC2]';
                }

                return (
                  <div
                    key={p.sessionId}
                    className={`relative border px-[0.85vw] py-[0.9vh] flex items-center justify-between gap-[0.5vw] min-w-0 transition-all duration-150 overflow-hidden ${boxCls}`}
                  >
                    <div className={`absolute top-0 left-0 right-0 h-[2px] ${topRuleCls}`} />

                    <div className="min-w-0 flex-1 flex flex-col justify-between h-full">
                      {/* Team Name Row */}
                      <div className="flex items-center gap-[0.35vw] min-w-0">
                        <span
                          className={`w-[0.45vw] h-[0.45vw] rounded-full shrink-0 ${
                            p.online
                              ? isActiveTurn
                                ? 'bg-[#1A0406]'
                                : 'bg-[#34D399]'
                              : 'bg-[#6E524E]'
                          }`}
                        />
                        <span
                          className="font-bold text-[1.02vw] leading-tight truncate"
                          style={{ fontFamily: 'Georgia, "Palatino Linotype", serif' }}
                        >
                          {p.name}
                        </span>
                      </div>

                      {/* Compact Status Micro-Badges */}
                      <div className="flex items-center gap-[0.3vw] min-w-0 mt-auto">
                        {isActiveTurn ? (
                          <span className="px-[0.38vw] py-[0.12vh] bg-[#1A0406] text-[#F0DFC2] text-[0.62vw] font-black uppercase tracking-wider truncate">
                            {isFastestWinner ? 'BẤM SỚM NHẤT' : 'ĐANG TRẢ LỜI'}
                          </span>
                        ) : hasStarNow ? (
                          <span className="px-[0.38vw] py-[0.12vh] bg-[#D8B47A] text-[#1A0406] text-[0.62vw] font-black uppercase tracking-wider inline-flex items-center gap-0.5 truncate">
                            <Star className="w-[0.65vw] h-[0.65vw] fill-[#1A0406]" /> SAO HY VỌNG
                          </span>
                        ) : isMainTeam ? (
                          <span className="px-[0.35vw] py-[0.1vh] border border-[#D8B47A]/60 text-[#F0DFC2] text-[0.6vw] font-bold uppercase tracking-wider truncate">
                            ĐỘI CHÍNH · GÓI {comp.part2.pack}
                          </span>
                        ) : isElimP1 ? (
                          <span className="text-[0.6vw] font-bold uppercase tracking-wider text-[#FCA5A5] inline-flex items-center gap-0.5 truncate">
                            <Ban className="w-[0.6vw] h-[0.6vw]" /> DỪNG PHẦN I
                          </span>
                        ) : isLockedQ ? (
                          <span className="text-[0.6vw] font-semibold uppercase tracking-wider text-[#B59E98] truncate">
                            HẾT LƯỢT CÂU NÀY
                          </span>
                        ) : p.flaggedEarlyTap ? (
                          <span className="text-[0.6vw] font-bold uppercase tracking-wider text-[#FDBA74] inline-flex items-center gap-0.5 truncate">
                            <AlertTriangle className="w-[0.6vw] h-[0.6vw]" /> PHẠT 2S
                          </span>
                        ) : isChooser ? (
                          <span className="text-[0.6vw] font-semibold uppercase tracking-wider text-[#D8B47A] truncate">
                            CHỌN MẢNH GHÉP
                          </span>
                        ) : (
                          <span className="text-[0.58vw] font-medium uppercase tracking-widest opacity-55 truncate">
                            {p.isPlaceholder ? 'CHỜ KẾT NỐI' : 'SẴN SÀNG'}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Team Score */}
                    <div
                      className={`font-mono font-black text-[2.2vw] leading-none tracking-tight shrink-0 ${scoreCls}`}
                    >
                      {p.score}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* ---------------- 3. RIGHT MODULE: FASTEST BUZZER WINNER & LIVE RESULT ---------------- */}
          {showWinnerModule && (
            <div
              className={`relative shrink-0 w-[23.5vw] border px-[1.05vw] py-[0.9vh] flex flex-col justify-between overflow-hidden transition-all duration-150 ${
                activeWinner
                  ? isBigPictureBuzz
                    ? 'bg-gradient-to-r from-[#3B0F2B]/96 to-[#2A0A10]/96 border-[#F0DFC2] shadow-[0_0_30px_rgba(216,180,122,0.55)]'
                    : 'bg-gradient-to-r from-[#350D12]/96 to-[#21070A]/96 border-[#D8B47A] shadow-[0_0_26px_rgba(216,180,122,0.45)]'
                  : notice?.type === 'correct'
                  ? 'bg-[#122B21]/95 border-[#74A88E]'
                  : notice?.type === 'wrong'
                  ? 'bg-[#3B0A10]/95 border-[#F87171]'
                  : notice?.type === 'star'
                  ? 'bg-[#2E1B08]/95 border-[#D8B47A]'
                  : 'bg-[#190407]/92 border-[#5A3E2B]'
              }`}
            >
              <div
                className={`absolute top-0 left-0 right-0 h-[2px] ${
                  activeWinner
                    ? 'bg-[#F0DFC2]'
                    : notice?.type === 'correct'
                    ? 'bg-[#74A88E]'
                    : notice?.type === 'wrong'
                    ? 'bg-[#F87171]'
                    : 'bg-[#D8B47A]'
                }`}
              />

              {activeWinner ? (
                /* STATE A: FASTEST TEAM / ACTIVE BUZZER */
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-[0.3vw] text-[0.66vw] font-black uppercase tracking-[0.12em] text-[#F0DFC2] truncate">
                      {isBigPictureBuzz ? (
                        <>
                          <Sparkles className="w-[0.8vw] h-[0.8vw] text-[#D8B47A] shrink-0" />
                          ĐOÁN BỨC TRANH (+{comp?.part1?.bigPictureBonus || 70}Đ)
                        </>
                      ) : isStealBuzz ? (
                        <>
                          <Trophy className="w-[0.8vw] h-[0.8vw] text-[#D8B47A] shrink-0" />
                          GIÀNH QUYỀN ({comp?.part2?.currentBasePoints || 20}Đ)
                        </>
                      ) : (
                        <>
                          <Trophy className="w-[0.8vw] h-[0.8vw] text-[#D8B47A] shrink-0" />
                          {activeIdx === 0
                            ? 'BẤM CHUÔNG SỚM NHẤT'
                            : `LƯỢT TRẢ LỜI (#${activeWinner.rank})`}
                        </>
                      )}
                    </span>
                    <span className="font-mono text-[0.72vw] font-bold text-[#D8B47A] shrink-0">
                      {activeIdx === 0
                        ? `${(activeWinner.reactionMs / 1000).toFixed(3)}s`
                        : formatDeltaSeconds(activeWinner.deltaMs)}
                    </span>
                  </div>

                  <div
                    className="font-black text-[1.45vw] leading-tight text-white truncate my-auto"
                    style={{ fontFamily: 'Georgia, "Palatino Linotype", serif' }}
                  >
                    {activeWinner.name}
                  </div>

                  <div className="text-[0.64vw] font-semibold text-[#B59E98] truncate">
                    {runnerUp
                      ? `Tiếp theo: #${runnerUp.rank} ${runnerUp.name} (${formatDeltaSeconds(
                          runnerUp.deltaMs
                        )})`
                      : isBigPictureBuzz
                      ? '10 giây đưa ra 01 đáp án duy nhất'
                      : 'Chuông đã khóa · Mời đội đưa ra đáp án'}
                  </div>
                </>
              ) : notice ? (
                /* STATE B: JUDGE OUTCOME / STAR / DRAW NOTICE */
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-[0.3vw] text-[0.66vw] font-bold uppercase tracking-[0.12em] text-[#D8B47A] truncate">
                      {notice.type === 'correct' && (
                        <CheckCircle2 className="w-[0.85vw] h-[0.85vw] text-[#6EE7B7] shrink-0" />
                      )}
                      {notice.type === 'wrong' && (
                        <XCircle className="w-[0.85vw] h-[0.85vw] text-[#FCA5A5] shrink-0" />
                      )}
                      {notice.type === 'star' && (
                        <Star className="w-[0.85vw] h-[0.85vw] text-[#F0DFC2] fill-[#F0DFC2] shrink-0" />
                      )}
                      <span>THÔNG BÁO KẾT QUẢ</span>
                    </span>

                    {typeof notice.pointsDelta === 'number' && notice.pointsDelta !== 0 && (
                      <span
                        className={`font-mono font-black text-[0.85vw] px-[0.4vw] py-[0.05vh] ${
                          notice.pointsDelta > 0
                            ? 'bg-[#74A88E] text-[#0D1F17]'
                            : 'bg-[#EF4444] text-white'
                        }`}
                      >
                        {notice.pointsDelta > 0 ? `+${notice.pointsDelta}Đ` : `${notice.pointsDelta}Đ`}
                      </span>
                    )}
                  </div>

                  <div className="font-bold text-[1.02vw] leading-snug text-[#FAF6F0] truncate my-auto">
                    {notice.title}
                  </div>

                  <div className="text-[0.62vw] text-[#B59E98] truncate">
                    {notice.subtitle || phaseShort}
                  </div>
                </>
              ) : (
                /* STATE C: IDLE ROUND SUMMARY */
                <>
                  <div className="text-[0.64vw] font-bold uppercase tracking-[0.16em] text-[#D8B47A] truncate">
                    NHÌN LẠI KINH TẾ 2026
                  </div>
                  <div
                    className="font-bold text-[1.08vw] text-[#FAF6F0] truncate my-auto"
                    style={{ fontFamily: 'Georgia, "Palatino Linotype", serif' }}
                  >
                    {comp?.phase === 'PART1_INSIGHT'
                      ? `Insight Check · Thưởng tranh +${comp.part1.bigPictureBonus}đ`
                      : comp?.phase === 'PART2_FINISH'
                      ? `Head to Finish · Gói ${comp.part2.pack} điểm`
                      : 'Vòng Chung Kết · Game On'}
                  </div>
                  <div className="text-[0.62vw] font-medium text-[#B59E98] truncate">
                    {isBuzzerOpen
                      ? 'Đang chờ tín hiệu bấm chuông sớm nhất...'
                      : 'Chờ hiệu lệnh mở chuông từ MC'}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
