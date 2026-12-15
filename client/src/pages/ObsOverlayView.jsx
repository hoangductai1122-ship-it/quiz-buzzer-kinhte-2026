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
  Play,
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

const OBS_SANS_STACK =
  '"Segoe UI", -apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", Arial, sans-serif';

/**
 * Dedicated Transparent OBS Studio Browser Source Overlay (/obs)
 * - Built 100% with pure viewport units (vw / vh) so setting Width=3840, Height=2160 in OBS
 *   renders true 4K Retina vector-sharp text on MacBook Retina, Full HD projectors, and LED walls.
 * - Uses 100% solid opaque surfaces inside each dock card (while keeping outer canvas transparent)
 *   so OBS CEF / Chromium applies full-contrast opaque glyph rasterization with zero alpha fringing.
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
  const isPart2Reading =
    comp?.phase === 'PART2_FINISH' && comp?.part2?.stage === 'MAIN_READING' && !countdown.active;

  const showTimerModule =
    (layoutMode === 'full' || layoutMode === 'timer' || layoutMode === 'popup') && obs.showTimer;
  const showTeamsModule =
    (layoutMode === 'full' || layoutMode === 'scoreboard') && obs.showScoreboard;
  const showWinnerModule =
    (layoutMode === 'full' || layoutMode === 'popup' || layoutMode === 'timer') &&
    (obs.showRoundBanner || Boolean(activeWinner) || Boolean(notice));

  const showBottomDock = showTimerModule || showTeamsModule || showWinnerModule;

  const teamSlots =
    players.length > 0
      ? players
      : [1, 2, 3, 4].map((n) => ({
          sessionId: `placeholder_${n}`,
          name: `Đội ${n}`,
          score: 0,
          online: false,
          isPlaceholder: true,
        }));

  const phaseShort =
    comp?.phase === 'PART1_INSIGHT'
      ? `PHẦN 1 | ${comp.part1.openedCount}/9 MẢNH`
      : comp?.phase === 'PART2_FINISH'
      ? `PHẦN 2 | GÓI ${comp.part2.pack} | CÂU ${comp.part2.questionIndex + 1}`
      : 'VÒNG 2 | GAME ON';

  const baseForQr = (roomState.settings?.publicBaseUrl || buildJoinBaseUrl(lanIps)).replace(
    /\/$/,
    ''
  );
  const joinUrl = `${baseForQr}/play?room=${roomCode}`;

  const cardBorderStyle = { borderWidth: '0.13vh', borderStyle: 'solid' };

  return (
    <div
      className="relative w-screen h-screen overflow-hidden select-none pointer-events-none"
      style={{ fontFamily: OBS_SANS_STACK }}
    >
      {/* OPTIONAL LOBBY QR POPUP */}
      {obs.showQrOverlay && (
        <div className="absolute inset-x-0 top-[44%] -translate-y-1/2 flex justify-center px-[3vw]">
          <div
            className="obs-crisp-card bg-[#180407] border-[#D8B47A] px-[2.4vw] py-[2.4vh] text-center shadow-2xl"
            style={{ borderWidth: '0.18vh', borderStyle: 'solid' }}
          >
            <div className="text-[0.85vw] font-extrabold uppercase tracking-[0.18em] text-[#D8B47A] mb-[1.2vh]">
              Quét mã QR kết nối chuông đội thi
            </div>
            <div className="bg-white p-[0.9vw] inline-block">
              <QRCodeSVG
                value={joinUrl}
                style={{ width: '11vw', height: '11vw' }}
                level="M"
                includeMargin={false}
              />
            </div>
            <div className="mt-[1.2vh] font-mono font-black text-[1.9vw] tracking-[0.22em] text-white">
              {roomCode}
            </div>
          </div>
        </div>
      )}

      {/* ==================== ALL-IN-ONE BOTTOM BROADCAST DOCK ==================== */}
      {showBottomDock && (
        <div
          className="absolute flex items-stretch gap-[0.65vw]"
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
              style={cardBorderStyle}
              className={`obs-crisp-card relative shrink-0 w-[13.8vw] flex flex-col justify-between px-[0.95vw] py-[0.95vh] overflow-hidden ${
                countdown.active && countdown.isUrgent
                  ? 'bg-[#7F1D1D] border-[#FCA5A5] text-white'
                  : isBuzzerOpen
                  ? 'bg-[#064E3B] border-[#34D399] text-white'
                  : isPart2Reading
                  ? 'bg-[#2C0E14] border-[#D8B47A] text-white'
                  : countdown.active
                  ? 'bg-[#23070B] border-[#D8B47A] text-white'
                  : 'bg-[#1A0407] border-[#6E4D36] text-white'
              }`}
            >
              <div
                className={`absolute top-0 left-0 right-0 h-[0.28vh] ${
                  countdown.isUrgent
                    ? 'bg-[#FCA5A5]'
                    : isBuzzerOpen
                    ? 'bg-[#34D399]'
                    : 'bg-[#D8B47A]'
                }`}
              />

              <div className="flex items-center justify-between gap-[0.3vw]">
                <span className="text-[0.76vw] font-extrabold uppercase tracking-[0.08em] truncate text-[#F5E6CC]">
                  {countdown.active
                    ? isBuzzerOpen
                      ? 'MỞ CHUÔNG'
                      : 'THỜI GIAN'
                    : isBuzzerOpen
                    ? 'ĐỌC ĐỀ / VIDEO'
                    : isPart2Reading
                    ? 'ĐỘI CHÍNH'
                    : 'TRẠNG THÁI'}
                </span>
                {isBuzzerOpen ? (
                  <Bell className="w-[1.0vw] h-[1.0vw] text-[#34D399] shrink-0" />
                ) : countdown.active ? (
                  <Clock className="w-[0.95vw] h-[0.95vw] text-[#D8B47A] shrink-0" />
                ) : isPart2Reading ? (
                  <Play className="w-[0.95vw] h-[0.95vw] text-[#D8B47A] fill-[#D8B47A] shrink-0" />
                ) : (
                  <Lock className="w-[0.9vw] h-[0.9vw] text-[#D1BEB8] shrink-0" />
                )}
              </div>

              {countdown.active ? (
                <div className="font-black text-[2.65vw] leading-none tracking-tight text-center my-auto tabular-nums text-white">
                  {countdown.secondsText}
                  <span className="text-[1.2vw] font-extrabold text-[#F5E6CC] ml-[0.12vw]">s</span>
                </div>
              ) : isBuzzerOpen ? (
                <div className="font-black text-[1.32vw] leading-tight tracking-wide text-[#6EE7B7] text-center my-auto uppercase">
                  BẤM CHUÔNG
                </div>
              ) : isPart2Reading ? (
                <div className="font-black text-[1.15vw] leading-tight tracking-wide text-[#F5E6CC] text-center my-auto uppercase">
                  ĐỌC ĐỀ / VIDEO
                </div>
              ) : (
                <div className="text-center my-auto">
                  <div className="font-extrabold text-[1.06vw] text-[#E2D4CE] tracking-wide uppercase">
                    CHUÔNG KHÓA
                  </div>
                </div>
              )}

              {countdown.active ? (
                <div className="h-[0.5vh] w-full bg-black/40 overflow-hidden">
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
                <div className="text-[0.72vw] font-bold tracking-wide text-[#D8C7C0] truncate text-center uppercase">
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

                let boxCls = 'bg-[#1D0508] border-[#6E4D36] text-white';
                let topRuleCls = 'bg-[#8C6D46]';
                let scoreCls = 'text-[#F5E6CC]';

                if (isActiveTurn) {
                  boxCls = 'bg-[#D8B47A] border-white text-[#180305]';
                  topRuleCls = 'bg-white';
                  scoreCls = 'text-[#180305]';
                } else if (isElimP1) {
                  boxCls = 'bg-[#140305] border-[#4A1C20] text-[#9E8580]';
                  topRuleCls = 'bg-[#7F1D1D]';
                  scoreCls = 'text-[#A8908B]';
                } else if (isLockedQ) {
                  boxCls = 'bg-[#160406] border-[#4A3429] text-[#B8A49E]';
                  topRuleCls = 'bg-[#5A4032]';
                  scoreCls = 'text-[#CCB8B0]';
                } else if (isMainTeam) {
                  boxCls = 'bg-[#2D0A10] border-[#D8B47A] text-white';
                  topRuleCls = 'bg-[#D8B47A]';
                  scoreCls = 'text-[#F5E6CC]';
                }

                return (
                  <div
                    key={p.sessionId}
                    style={cardBorderStyle}
                    className={`obs-crisp-card relative px-[0.85vw] py-[0.9vh] flex items-center justify-between gap-[0.45vw] min-w-0 overflow-hidden ${boxCls}`}
                  >
                    <div className={`absolute top-0 left-0 right-0 h-[0.28vh] ${topRuleCls}`} />

                    <div className="min-w-0 flex-1 flex flex-col justify-between h-full">
                      {/* Team Name Row — Crisp Bold Sans-Serif */}
                      <div className="flex items-center gap-[0.35vw] min-w-0">
                        <span
                          className={`w-[0.48vw] h-[0.48vw] rounded-full shrink-0 ${
                            p.online
                              ? isActiveTurn
                                ? 'bg-[#180305]'
                                : 'bg-[#34D399]'
                              : 'bg-[#7A5E58]'
                          }`}
                        />
                        <span className="font-extrabold text-[1.16vw] leading-tight truncate">
                          {p.name}
                        </span>
                      </div>

                      {/* Status Badge — Larger & High-Contrast */}
                      <div className="flex items-center gap-[0.3vw] min-w-0 mt-auto">
                        {isActiveTurn ? (
                          <span className="px-[0.42vw] py-[0.14vh] bg-[#180305] text-[#F5E6CC] text-[0.72vw] font-black uppercase tracking-wide truncate">
                            {isFastestWinner ? 'BẤM SỚM NHẤT' : 'ĐANG TRẢ LỜI'}
                          </span>
                        ) : hasStarNow ? (
                          <span className="px-[0.42vw] py-[0.14vh] bg-[#D8B47A] text-[#180305] text-[0.72vw] font-black uppercase tracking-wide inline-flex items-center gap-[0.2vw] truncate">
                            <Star className="w-[0.72vw] h-[0.72vw] fill-[#180305]" /> SAO HY VỌNG
                          </span>
                        ) : isMainTeam ? (
                          <span className="px-[0.4vw] py-[0.12vh] bg-[#42121A] border border-[#D8B47A] text-[#F5E6CC] text-[0.7vw] font-extrabold uppercase tracking-wide truncate">
                            ĐỘI CHÍNH | GÓI {comp.part2.pack}
                          </span>
                        ) : isElimP1 ? (
                          <span className="text-[0.7vw] font-extrabold uppercase tracking-wide text-[#FCA5A5] inline-flex items-center gap-[0.2vw] truncate">
                            <Ban className="w-[0.7vw] h-[0.7vw]" /> DỪNG PHẦN 1
                          </span>
                        ) : isLockedQ ? (
                          <span className="text-[0.7vw] font-bold uppercase tracking-wide text-[#CCB8B0] truncate">
                            HẾT LƯỢT CÂU NÀY
                          </span>
                        ) : p.flaggedEarlyTap ? (
                          <span className="text-[0.7vw] font-extrabold uppercase tracking-wide text-[#FDBA74] inline-flex items-center gap-[0.2vw] truncate">
                            <AlertTriangle className="w-[0.7vw] h-[0.7vw]" /> PHẠT 2S
                          </span>
                        ) : isChooser ? (
                          <span className="text-[0.72vw] font-extrabold uppercase tracking-wide text-[#D8B47A] truncate">
                            CHỌN MẢNH GHÉP
                          </span>
                        ) : (
                          <span className="text-[0.68vw] font-bold uppercase tracking-wider text-[#CCB8B0] truncate">
                            {p.isPlaceholder ? 'CHỜ KẾT NỐI' : 'SẴN SÀNG'}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Team Score */}
                    <div
                      className={`font-black text-[2.42vw] leading-none tracking-tight tabular-nums shrink-0 ${scoreCls}`}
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
              style={cardBorderStyle}
              className={`obs-crisp-card relative shrink-0 w-[23.2vw] px-[1.0vw] py-[0.9vh] flex flex-col justify-between overflow-hidden ${
                activeWinner
                  ? isBigPictureBuzz
                    ? 'bg-[#360E27] border-[#F5E6CC]'
                    : 'bg-[#330B10] border-[#D8B47A]'
                  : notice?.type === 'correct'
                  ? 'bg-[#122B21] border-[#74A88E]'
                  : notice?.type === 'wrong'
                  ? 'bg-[#3B0A10] border-[#F87171]'
                  : notice?.type === 'star'
                  ? 'bg-[#2E1B08] border-[#D8B47A]'
                  : 'bg-[#1A0407] border-[#6E4D36]'
              }`}
            >
              <div
                className={`absolute top-0 left-0 right-0 h-[0.28vh] ${
                  activeWinner
                    ? 'bg-[#F5E6CC]'
                    : notice?.type === 'correct'
                    ? 'bg-[#74A88E]'
                    : notice?.type === 'wrong'
                    ? 'bg-[#F87171]'
                    : 'bg-[#D8B47A]'
                }`}
              />

              {activeWinner ? (
                <>
                  <div className="flex items-center justify-between gap-[0.4vw]">
                    <span className="inline-flex items-center gap-[0.3vw] text-[0.76vw] font-extrabold uppercase tracking-[0.06em] text-[#F5E6CC] truncate">
                      {isBigPictureBuzz ? (
                        <>
                          <Sparkles className="w-[0.88vw] h-[0.88vw] text-[#D8B47A] shrink-0" />
                          ĐOÁN BỨC TRANH (+{comp?.part1?.bigPictureBonus || 70}Đ)
                        </>
                      ) : isStealBuzz ? (
                        <>
                          <Trophy className="w-[0.88vw] h-[0.88vw] text-[#D8B47A] shrink-0" />
                          GIÀNH QUYỀN ({comp?.part2?.currentBasePoints || 20}Đ)
                        </>
                      ) : (
                        <>
                          <Trophy className="w-[0.88vw] h-[0.88vw] text-[#D8B47A] shrink-0" />
                          {activeIdx === 0
                            ? 'BẤM CHUÔNG SỚM NHẤT'
                            : `LƯỢT TRẢ LỜI (#${activeWinner.rank})`}
                        </>
                      )}
                    </span>
                    <span className="font-mono text-[0.82vw] font-extrabold text-[#D8B47A] tabular-nums shrink-0">
                      {activeIdx === 0
                        ? `${(activeWinner.reactionMs / 1000).toFixed(3)}s`
                        : formatDeltaSeconds(activeWinner.deltaMs)}
                    </span>
                  </div>

                  <div className="font-black text-[1.52vw] leading-tight text-white truncate my-auto">
                    {activeWinner.name}
                  </div>

                  <div className="text-[0.74vw] font-bold text-[#E2D4CE] truncate">
                    {runnerUp
                      ? `Tiếp theo: #${runnerUp.rank} ${runnerUp.name} (${formatDeltaSeconds(
                          runnerUp.deltaMs
                        )})`
                      : isBigPictureBuzz
                      ? '10 giây đưa ra 1 đáp án duy nhất'
                      : 'Chuông đã khóa | Mời đội trả lời'}
                  </div>
                </>
              ) : notice ? (
                <>
                  <div className="flex items-center justify-between gap-[0.4vw]">
                    <span className="inline-flex items-center gap-[0.3vw] text-[0.76vw] font-extrabold uppercase tracking-[0.08em] text-[#D8B47A] truncate">
                      {notice.type === 'correct' && (
                        <CheckCircle2 className="w-[0.92vw] h-[0.92vw] text-[#6EE7B7] shrink-0" />
                      )}
                      {notice.type === 'wrong' && (
                        <XCircle className="w-[0.92vw] h-[0.92vw] text-[#FCA5A5] shrink-0" />
                      )}
                      {notice.type === 'star' && (
                        <Star className="w-[0.92vw] h-[0.92vw] text-[#F5E6CC] fill-[#F5E6CC] shrink-0" />
                      )}
                      <span>KẾT QUẢ</span>
                    </span>

                    {typeof notice.pointsDelta === 'number' && notice.pointsDelta !== 0 && (
                      <span
                        className={`font-black text-[0.9vw] px-[0.45vw] py-[0.08vh] tabular-nums ${
                          notice.pointsDelta > 0
                            ? 'bg-[#74A88E] text-[#0D1F17]'
                            : 'bg-[#EF4444] text-white'
                        }`}
                      >
                        {notice.pointsDelta > 0 ? `+${notice.pointsDelta}Đ` : `${notice.pointsDelta}Đ`}
                      </span>
                    )}
                  </div>

                  <div className="font-extrabold text-[1.14vw] leading-snug text-white truncate my-auto">
                    {notice.title}
                  </div>

                  <div className="text-[0.72vw] font-semibold text-[#E2D4CE] truncate">
                    {notice.subtitle || phaseShort}
                  </div>
                </>
              ) : (
                <>
                  <div className="text-[0.74vw] font-extrabold uppercase tracking-[0.12em] text-[#D8B47A] truncate">
                    NHÌN LẠI KINH TẾ 2026
                  </div>
                  <div className="font-extrabold text-[1.18vw] text-white truncate my-auto">
                    {comp?.phase === 'PART1_INSIGHT'
                      ? `Insight Check | Thưởng tranh +${comp.part1.bigPictureBonus}đ`
                      : comp?.phase === 'PART2_FINISH'
                      ? `Head to Finish | Gói ${comp.part2.pack} điểm (${comp.part2.currentBasePoints}đ)`
                      : 'Vòng Chung Kết | Game On'}
                  </div>
                  <div className="text-[0.72vw] font-semibold text-[#D8C7C0] truncate">
                    {isBuzzerOpen
                      ? 'Đang mở chuông chờ đội bấm sớm nhất'
                      : isPart2Reading
                      ? 'Đang đọc câu hỏi / Chiếu video dữ kiện'
                      : 'Chờ hiệu lệnh từ MC'}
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
