import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  Bell,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Trophy,
  Users,
  Sparkles,
  Clock,
  Star,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { socket, formatDeltaSeconds } from '../lib/socket.js';
import { buildJoinBaseUrl, getSavedHostSession } from '../lib/storage.js';
import {
  unlockAudio,
  isAudioUnlocked,
  playWinnerBell,
  playBigPictureAlert,
  playCorrectChime,
  playWrongBuzzer,
  playStarSound,
  playTimeUpSound,
  playNextTurnChime,
} from '../lib/audio.js';
import { useSyncedCountdown } from '../lib/useCountdown.js';

export default function ProjectorView() {
  const [searchParams, setSearchParams] = useSearchParams();
  const savedHost = getSavedHostSession();
  const initialRoom = (searchParams.get('room') || savedHost.roomCode || '').trim().toUpperCase();

  const [roomInput, setRoomInput] = useState(initialRoom);
  const [joinedRoomCode, setJoinedRoomCode] = useState('');
  const [roomState, setRoomState] = useState(null);
  const [lanIps, setLanIps] = useState([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [audioReady, setAudioReady] = useState(isAudioUnlocked());
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const connectToScreen = useCallback(
    (code) => {
      const clean = (code || '').trim().toUpperCase();
      if (!clean) return;
      socket.emit('screen:join', { roomCode: clean }, (res) => {
        if (!res?.ok) {
          setErrorMsg(res?.error || 'Không tìm thấy mã phòng này!');
          setJoinedRoomCode('');
          return;
        }
        setErrorMsg('');
        setJoinedRoomCode(clean);
        setRoomState(res.room);
        setLanIps(res.lanIps || []);
        setSearchParams({ room: clean }, { replace: true });
      });
    },
    [setSearchParams]
  );

  useEffect(() => {
    if (initialRoom) connectToScreen(initialRoom);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onConnect = () => {
      if (joinedRoomCode) connectToScreen(joinedRoomCode);
    };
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
  }, [joinedRoomCode, connectToScreen, soundEnabled]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const comp = roomState?.competition;
  const countdown = useSyncedCountdown(comp?.timer, { playTicks: soundEnabled && audioReady });

  const handleEnableAudioAndTest = async () => {
    const ok = await unlockAudio();
    setAudioReady(ok);
    setSoundEnabled(true);
    playWinnerBell();
  };

  const toggleSound = async () => {
    if (!audioReady) {
      await handleEnableAudioAndTest();
      return;
    }
    setSoundEnabled((prev) => !prev);
  };

  const toggleFullscreen = () => {
    unlockAudio().then(setAudioReady);
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  if (!joinedRoomCode || !roomState) {
    return (
      <div className="min-h-dvh bg-slate-950 text-white flex items-center justify-center p-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            unlockAudio().then(setAudioReady);
            connectToScreen(roomInput);
          }}
          className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-8 text-center shadow-2xl"
        >
          <div className="w-14 h-14 rounded-2xl bg-sky-500/20 text-sky-400 flex items-center justify-center mx-auto mb-4">
            <Bell className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-black mb-2">Màn Hình Chiếu (Projector)</h1>
          <p className="text-sm text-slate-400 mb-6">
            Nhập Mã phòng từ máy Quản trò để chiếu lên màn hình lớn. (Nếu dùng OBS, hãy mở <code>/obs?room=...</code> để có nền trong suốt!)
          </p>

          {errorMsg && (
            <div className="mb-4 p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-sm font-semibold">
              {errorMsg}
            </div>
          )}

          <input
            type="text"
            maxLength={8}
            placeholder="MÃ PHÒNG"
            value={roomInput}
            onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
            className="w-full px-4 py-4 rounded-2xl bg-slate-950 border border-slate-700 focus:border-sky-400 focus:outline-none text-3xl font-black tracking-[0.25em] text-center uppercase mb-4"
            required
          />

          <button
            type="submit"
            className="w-full py-4 rounded-2xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-black text-lg transition-colors"
          >
            KẾT NỐI MÀN HÌNH LỚN
          </button>
        </form>
      </div>
    );
  }

  const baseForQr = (roomState.settings?.publicBaseUrl || buildJoinBaseUrl(lanIps)).replace(/\/$/, '');
  const joinUrl = `${baseForQr}/play?room=${joinedRoomCode}`;
  const players = roomState.players || [];
  const buzzQueue = roomState.buzzQueue || [];
  const activeWinner = roomState.activeWinner || null;
  const activeIdx = roomState.activeTurnIndex ?? 0;
  const runnerUps = buzzQueue.filter((_, idx) => idx !== activeIdx).slice(0, 3);
  const notice = comp?.lastNotice || null;

  const phaseTitle =
    comp?.phase === 'PART1_INSIGHT'
      ? `PHẦN 1: INSIGHT CHECK (${comp.part1.openedCount}/9 mảnh)`
      : comp?.phase === 'PART2_FINISH'
      ? `PHẦN 2: HEAD TO FINISH • Gói ${comp.part2.pack} • Câu ${comp.part2.questionIndex + 1} (${comp.part2.currentBasePoints}đ)`
      : 'VÒNG 2: GAME ON';

  return (
    <div className="min-h-dvh bg-slate-950 text-white flex flex-col justify-between p-6 md:p-10 overflow-hidden select-none">
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 flex-wrap">
          <Link
            to="/"
            className="px-4 py-2 rounded-2xl bg-slate-900 border border-slate-800 font-mono font-black text-xl tracking-widest text-amber-400"
          >
            PHÒNG: {joinedRoomCode}
          </Link>
          <span className="px-4 py-2 rounded-2xl bg-slate-900/90 border border-slate-800 text-sm md:text-base font-extrabold text-sky-300">
            {phaseTitle}
          </span>
          {comp?.phase === 'PART2_FINISH' && comp.part2.starActive && (
            <span className="px-4 py-2 rounded-2xl bg-amber-400 text-slate-950 font-black text-sm uppercase inline-flex items-center gap-1.5 animate-pulse">
              <Star className="w-4 h-4 fill-slate-950" /> Ngôi sao hy vọng
            </span>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          {countdown.active && (
            <div
              className={`px-5 py-2 rounded-2xl font-mono font-black text-2xl flex items-center gap-2 border-2 ${
                countdown.isUrgent
                  ? 'bg-rose-600 border-rose-300 text-white animate-pulse'
                  : 'bg-slate-900 border-sky-400 text-sky-300'
              }`}
            >
              <Clock className="w-6 h-6" />
              {countdown.secondsText}s
            </div>
          )}

          {!audioReady && (
            <button
              type="button"
              onClick={handleEnableAudioAndTest}
              className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-sm animate-bounce"
            >
              🔔 Kích hoạt loa chuông
            </button>
          )}

          <button
            type="button"
            onClick={toggleSound}
            className={`p-3 rounded-xl border ${
              soundEnabled && audioReady
                ? 'bg-slate-900 border-slate-700 text-emerald-400'
                : 'bg-slate-900 border-slate-800 text-slate-500'
            }`}
          >
            {soundEnabled && audioReady ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200"
          >
            {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
          </button>
        </div>
      </header>

      {/* CENTER STAGE */}
      <main className="flex-1 flex flex-col items-center justify-center my-6">
        {activeWinner ? (
          <div className="w-full max-w-6xl mx-auto text-center animate-winner-pop">
            <div className="inline-flex items-center gap-2.5 px-6 py-2.5 rounded-full bg-amber-400 text-slate-950 font-black text-lg md:text-2xl uppercase tracking-wider mb-6">
              {activeWinner.buzzType === 'BIG_PICTURE' ? (
                <>
                  <Sparkles className="w-7 h-7" />
                  XIN ĐOÁN BỨC TRANH CHỦ ĐỀ (+{comp?.part1?.bigPictureBonus}Đ)
                </>
              ) : (
                <>
                  <Trophy className="w-7 h-7 stroke-[2.5]" />
                  {activeWinner.buzzType === 'STEAL'
                    ? 'ĐỘI GIÀNH QUYỀN TRẢ LỜI!'
                    : 'ĐỘI BẤM CHUÔNG NHANH NHẤT!'}
                </>
              )}
            </div>

            <div className="rounded-[2.75rem] bg-gradient-to-b from-amber-400/20 via-amber-500/10 to-slate-900 border-4 border-amber-400 px-8 py-12 md:py-16 shadow-[0_0_100px_rgba(251,191,36,0.28)]">
              <h1 className="text-5xl sm:text-7xl md:text-8xl lg:text-9xl font-black tracking-tight text-white break-words leading-none">
                {activeWinner.name}
              </h1>
              <div className="mt-6 text-xl md:text-2xl font-bold text-amber-300 font-mono">
                {activeIdx === 0
                  ? `Phản xạ: ${(activeWinner.reactionMs / 1000).toFixed(3)}s`
                  : `Độ trễ: ${formatDeltaSeconds(activeWinner.deltaMs)}`}
              </div>
            </div>

            {runnerUps.length > 0 && (
              <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
                {runnerUps.map((item) => (
                  <div
                    key={item.sessionId}
                    className="px-6 py-3.5 rounded-2xl bg-slate-900/95 border border-slate-700 flex items-center gap-4"
                  >
                    <span className="px-3 py-1 rounded-lg bg-slate-800 text-slate-300 font-black text-lg">
                      #{item.rank}
                    </span>
                    <span className="font-extrabold text-xl md:text-2xl text-white">
                      {item.name}
                    </span>
                    <span className="font-mono font-black text-lg md:text-xl text-rose-400">
                      {formatDeltaSeconds(item.deltaMs)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : roomState.status === 'READY' ? (
          <div className="text-center">
            <div className="w-36 h-36 md:w-44 md:h-44 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center mx-auto mb-8 animate-pulse-ring shadow-[0_0_90px_rgba(16,185,129,0.6)]">
              <Bell className="w-20 h-20 md:w-24 md:h-24 stroke-[2.5]" />
            </div>
            <h1 className="text-5xl sm:text-7xl md:text-8xl font-black text-emerald-400 tracking-tight uppercase">
              MỞ CHUÔNG!
            </h1>
            <p className="mt-4 text-xl md:text-3xl font-bold text-slate-300">
              {countdown.label || 'Các đội bấm chuông giành quyền trả lời ngay bây giờ!'}
            </p>
          </div>
        ) : notice ? (
          <div className="w-full max-w-4xl mx-auto text-center animate-winner-pop">
            <div
              className={`rounded-[2.5rem] border-4 p-10 md:p-14 ${
                notice.type === 'correct'
                  ? 'bg-emerald-950/70 border-emerald-400'
                  : notice.type === 'wrong'
                  ? 'bg-rose-950/70 border-rose-400'
                  : notice.type === 'star'
                  ? 'bg-amber-950/70 border-amber-400'
                  : 'bg-slate-900 border-sky-400'
              }`}
            >
              <div className="mb-4 flex justify-center">
                {notice.type === 'correct' && <CheckCircle2 className="w-20 h-20 text-emerald-400" />}
                {notice.type === 'wrong' && <XCircle className="w-20 h-20 text-rose-400" />}
                {notice.type === 'star' && <Star className="w-20 h-20 text-amber-400 fill-amber-400" />}
                {notice.type === 'info' && <Sparkles className="w-20 h-20 text-sky-400" />}
              </div>
              <h2 className="text-4xl md:text-6xl font-black text-white">{notice.title}</h2>
              {notice.subtitle && (
                <p className="mt-4 text-xl md:text-2xl font-bold text-slate-200">{notice.subtitle}</p>
              )}
            </div>
          </div>
        ) : (
          <div className="w-full max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-5 bg-slate-900 border-2 border-slate-800 rounded-[2.5rem] p-8 text-center shadow-2xl">
              <span className="text-sm font-black uppercase tracking-[0.2em] text-amber-400">
                Quét mã QR để vào phòng
              </span>
              <div className="my-5 bg-white p-5 rounded-3xl inline-block shadow-lg">
                <QRCodeSVG value={joinUrl} size={240} level="M" includeMargin={false} />
              </div>
              <div className="text-slate-400 text-sm font-semibold">Hoặc nhập mã phòng:</div>
              <div className="text-5xl md:text-6xl font-black font-mono tracking-[0.22em] text-white mt-1">
                {joinedRoomCode}
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="flex items-center gap-3 mb-5">
                <Users className="w-7 h-7 text-amber-400" />
                <h2 className="text-3xl md:text-4xl font-black text-white">
                  Các Đội Thi Đấu ({players.length})
                </h2>
              </div>

              {players.length === 0 ? (
                <div className="rounded-3xl border-2 border-dashed border-slate-800 p-12 text-center text-slate-400 text-xl font-semibold">
                  Đang chờ 4 đội quét mã QR kết nối chuông...
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {players.map((p) => (
                    <div
                      key={p.sessionId}
                      className="rounded-2xl bg-slate-900 border border-slate-800 px-5 py-4 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-3.5 h-3.5 rounded-full shrink-0 ${
                            p.online ? 'bg-emerald-400 shadow-[0_0_10px_#34d399]' : 'bg-slate-600'
                          }`}
                        />
                        <span className="font-extrabold text-xl md:text-2xl text-white truncate">
                          {p.name}
                        </span>
                      </div>
                      <span className="font-mono font-black text-2xl text-amber-400 shrink-0">
                        {p.score}đ
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Bottom Scoreboard Strip */}
      {players.length > 0 && (activeWinner || roomState.status === 'READY' || notice) && (
        <footer className="pt-4 border-t border-slate-900 flex flex-wrap items-center justify-center gap-3">
          {players.map((p) => (
            <div
              key={p.sessionId}
              className={`px-4 py-2 rounded-xl border flex items-center gap-2.5 text-sm md:text-base font-bold ${
                activeWinner?.sessionId === p.sessionId
                  ? 'bg-amber-400/15 border-amber-400 text-amber-300'
                  : 'bg-slate-900/80 border-slate-800 text-slate-300'
              }`}
            >
              <span>{p.name}</span>
              <span className="font-mono font-black text-amber-400">{p.score}đ</span>
            </div>
          ))}
        </footer>
      )}
    </div>
  );
}
