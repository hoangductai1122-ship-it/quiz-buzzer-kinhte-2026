import React, { useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Bell, ShieldCheck, Tv, Smartphone, Zap, Layers } from 'lucide-react';

export default function HomePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  useEffect(() => {
    const room = searchParams.get('room');
    if (room) {
      navigate(`/play?room=${encodeURIComponent(room.toUpperCase())}`, { replace: true });
    }
  }, [searchParams, navigate]);

  return (
    <div className="min-h-dvh bg-slate-950 text-slate-100 flex flex-col justify-between p-6 md:p-10">
      <header className="max-w-6xl w-full mx-auto flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-amber-400 text-slate-950 flex items-center justify-center shadow-lg shadow-amber-400/20">
            <Bell className="w-6 h-6 stroke-[2.5]" />
          </div>
          <div>
            <h1 className="text-lg md:text-xl font-extrabold tracking-tight">
              NHÌN LẠI KINH TẾ 2026 • GAME ON
            </h1>
            <p className="text-xs text-slate-400">
              Hệ thống chuông thi đấu thời gian thực &amp; Overlay OBS Studio
            </p>
          </div>
        </div>
        <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
          <Zap className="w-3.5 h-3.5" /> Server Timestamp • OBS Ready
        </span>
      </header>

      <main className="max-w-6xl w-full mx-auto my-10">
        <div className="text-center max-w-2xl mx-auto mb-10">
          <h2 className="text-3xl md:text-5xl font-black tracking-tight text-white mb-4">
            Vòng 2: Game On — Rung Chuông Thi Đấu
          </h2>
          <p className="text-slate-400 text-base md:text-lg">
            Tối ưu chuẩn thể lệ Phần 1 (Insight Check) &amp; Phần 2 (Head to Finish) cho 4 đội thi.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {/* 1. Player View */}
          <Link
            to="/play"
            className="group relative rounded-3xl bg-slate-900/90 border border-slate-800 hover:border-emerald-400/70 p-6 transition-all hover:-translate-y-1 hover:shadow-2xl hover:shadow-emerald-500/10 flex flex-col justify-between"
          >
            <div>
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center mb-4">
                <Smartphone className="w-6 h-6" />
              </div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                Điện thoại đội thi
              </span>
              <h3 className="text-xl font-extrabold text-white mt-1 mb-2">Chuông Thí sinh</h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                Nút bấm mảnh ghép, cướp quyền 5s/10s và nút riêng Đoán Bức Tranh Chủ Đề.
              </p>
            </div>
            <div className="mt-5 pt-3 border-t border-slate-800 text-sm font-bold text-emerald-400 flex items-center justify-between">
              <span>Vào phòng thi</span>
              <span>→</span>
            </div>
          </Link>

          {/* 2. Host View */}
          <Link
            to="/host"
            className="group relative rounded-3xl bg-slate-900/90 border border-slate-800 hover:border-amber-400/70 p-6 transition-all hover:-translate-y-1 hover:shadow-2xl hover:shadow-amber-500/10 flex flex-col justify-between"
          >
            <div>
              <div className="w-12 h-12 rounded-2xl bg-amber-400/15 text-amber-400 flex items-center justify-center mb-4">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                Laptop BTC / Kỹ thuật
              </span>
              <h3 className="text-xl font-extrabold text-white mt-1 mb-2">Điều khiển (Host)</h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                Quản lý 9 mảnh ghép, Gói 40/60/80, Ngôi sao hy vọng, đồng hồ 15s/10s/5s &amp; OBS.
              </p>
            </div>
            <div className="mt-5 pt-3 border-t border-slate-800 text-sm font-bold text-amber-400 flex items-center justify-between">
              <span>Mở bảng điều khiển</span>
              <span>→</span>
            </div>
          </Link>

          {/* 3. OBS Overlay View */}
          <Link
            to="/obs"
            className="group relative rounded-3xl bg-slate-900/90 border border-slate-800 hover:border-purple-400/70 p-6 transition-all hover:-translate-y-1 hover:shadow-2xl hover:shadow-purple-500/10 flex flex-col justify-between"
          >
            <div>
              <div className="w-12 h-12 rounded-2xl bg-purple-500/15 text-purple-400 flex items-center justify-center mb-4">
                <Layers className="w-6 h-6" />
              </div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-purple-400">
                OBS Browser Source
              </span>
              <h3 className="text-xl font-extrabold text-white mt-1 mb-2">OBS Overlay</h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                Nền trong suốt 1920×1080 đè trực tiếp lên Slide/Video trong OBS Studio.
              </p>
            </div>
            <div className="mt-5 pt-3 border-t border-slate-800 text-sm font-bold text-purple-400 flex items-center justify-between">
              <span>Mở Overlay OBS</span>
              <span>→</span>
            </div>
          </Link>

          {/* 4. Projector View */}
          <Link
            to="/screen"
            className="group relative rounded-3xl bg-slate-900/90 border border-slate-800 hover:border-sky-400/70 p-6 transition-all hover:-translate-y-1 hover:shadow-2xl hover:shadow-sky-500/10 flex flex-col justify-between"
          >
            <div>
              <div className="w-12 h-12 rounded-2xl bg-sky-500/15 text-sky-400 flex items-center justify-center mb-4">
                <Tv className="w-6 h-6" />
              </div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-sky-400">
                Màn chiếu toàn màn hình
              </span>
              <h3 className="text-xl font-extrabold text-white mt-1 mb-2">Màn hình chiếu</h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                Nền tối tương phản cao, hiển thị QR sảnh chờ lớn và vinh danh đội bấm chuông.
              </p>
            </div>
            <div className="mt-5 pt-3 border-t border-slate-800 text-sm font-bold text-sky-400 flex items-center justify-between">
              <span>Mở màn chiếu</span>
              <span>→</span>
            </div>
          </Link>
        </div>
      </main>

      <footer className="max-w-6xl w-full mx-auto text-center text-xs text-slate-500">
        Cuộc thi Học thuật &ldquo;Nhìn Lại Kinh Tế 2026&rdquo; — Chuông bấm Server-side Timestamp &amp; OBS Broadcast Overlay.
      </footer>
    </div>
  );
}
