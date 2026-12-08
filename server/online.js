import { spawn, execSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';

const PORT = Number(process.env.PORT || 3001);

function freePortIfBusy(port) {
  try {
    const out = execSync(`netstat -ano | findstr :${port}`, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const pids = new Set();
    for (const line of out.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || !/LISTENING/i.test(trimmed)) continue;
      const parts = trimmed.split(/\s+/);
      const pid = parts[parts.length - 1];
      if (pid && /^\d+$/.test(pid) && Number(pid) !== process.pid) {
        pids.add(pid);
      }
    }
    for (const pid of pids) {
      try {
        execSync(`taskkill /F /PID ${pid}`, { stdio: 'ignore' });
      } catch {
        // ignore
      }
    }
  } catch {
    // Port is free
  }
}

function waitForLocalServer(port, timeoutMs = 8000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = http.get(`http://127.0.0.1:${port}/api/info`, (res) => {
        res.resume();
        if (res.statusCode === 200) {
          resolve();
        } else if (Date.now() - start > timeoutMs) {
          reject(new Error('Server health check failed'));
        } else {
          setTimeout(check, 250);
        }
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error('Local server timeout'));
        } else {
          setTimeout(check, 250);
        }
      });
    };
    check();
  });
}

function ensureTunnelSshKey() {
  const sshDir = path.join(os.homedir(), '.ssh');
  if (!fs.existsSync(sshDir)) {
    fs.mkdirSync(sshDir, { recursive: true });
  }
  const keyPath = path.join(sshDir, 'quiz_buzzer_tunnel_ed25519');
  if (!fs.existsSync(keyPath)) {
    execSync(`ssh-keygen -t ed25519 -f "${keyPath}" -N "" -q`, { stdio: 'ignore' });
    if (process.platform === 'win32' && process.env.USERNAME) {
      try {
        execSync(
          `icacls "${keyPath}" /inheritance:r /grant:r "${process.env.USERNAME}:F"`,
          { stdio: 'ignore' }
        );
      } catch {
        // ignore ACL tweak errors
      }
    }
  }
  return keyPath;
}

function openBrowser(url) {
  try {
    spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  } catch {
    // ignore
  }
}

function startTunnelProvider(provider, keyPath) {
  return new Promise((resolve) => {
    console.log(`\n⏳ Đang tạo đường truyền Internet qua ${provider.name}...`);

    let resolvedUrl = null;
    let settled = false;

    const child = spawn(provider.cmd, provider.args(keyPath), {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const timeout = setTimeout(() => {
      if (!settled && !resolvedUrl) {
        settled = true;
        try {
          child.kill();
        } catch {
          // ignore
        }
        resolve({ ok: false, reason: 'timeout' });
      }
    }, provider.timeoutMs || 14000);

    let outputBuffer = '';

    const handleChunk = (chunk) => {
      const clean = chunk.toString('utf8').replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');
      outputBuffer += clean;

      if (!resolvedUrl) {
        const match = outputBuffer.match(provider.urlRegex);
        if (match && match[1]) {
          resolvedUrl = match[1].replace(/\/$/, '');
          settled = true;
          clearTimeout(timeout);
          resolve({ ok: true, url: resolvedUrl, child, providerName: provider.name });
        }
      }
      if (
        /status 429|Tunnelstore request failed|Permission denied|Connection timed out/i.test(
          outputBuffer
        )
      ) {
        if (!settled && !resolvedUrl) {
          settled = true;
          clearTimeout(timeout);
          try {
            child.kill();
          } catch {
            // ignore
          }
          resolve({ ok: false, reason: clean.trim().slice(0, 120) });
        }
      }
    };

    child.stdout.on('data', handleChunk);
    child.stderr.on('data', handleChunk);

    child.on('exit', (code) => {
      if (!settled && !resolvedUrl) {
        settled = true;
        clearTimeout(timeout);
        resolve({ ok: false, reason: `exit_${code}` });
      }
    });

    child.on('error', (err) => {
      if (!settled && !resolvedUrl) {
        settled = true;
        clearTimeout(timeout);
        resolve({ ok: false, reason: err.message });
      }
    });
  });
}

async function main() {
  console.log('🔄 Đang dọn cổng cũ và khởi động máy chủ Chuông Thi Đấu (cổng 3001)...');
  freePortIfBusy(PORT);

  // Boot the Express + Socket.IO server directly inside this process
  await import('./index.js');
  await waitForLocalServer(PORT);

  let keyPath = '';
  try {
    keyPath = ensureTunnelSshKey();
  } catch (err) {
    console.warn('⚠️ Không tạo được SSH key tự động:', err.message);
  }

  const providers = [
    {
      name: 'Localhost.run (HTTPS + WebSocket trực tiếp, không giới hạn 429)',
      cmd: 'ssh',
      timeoutMs: 14000,
      urlRegex: /(https:\/\/[a-z0-9-]+\.lhr\.life)(?=[\s\r\n,]|$)/i,
      args: (kp) => [
        '-T',
        ...(kp ? ['-i', kp] : []),
        '-o',
        'StrictHostKeyChecking=no',
        '-o',
        'ServerAliveInterval=30',
        '-o',
        'ConnectTimeout=10',
        '-R',
        `80:127.0.0.1:${PORT}`,
        'nokey@localhost.run',
      ],
    },
    {
      name: 'Pinggy.io qua cổng 443 (Vượt tường lửa mạng trường học/cơ quan)',
      cmd: 'ssh',
      timeoutMs: 15000,
      urlRegex: /(https:\/\/[a-z0-9-]+\.[a-z0-9.-]*pinggy\.link)(?=[\s\r\n,]|$)/i,
      args: (kp) => [
        '-p',
        '443',
        '-T',
        ...(kp ? ['-i', kp] : []),
        '-o',
        'StrictHostKeyChecking=no',
        '-o',
        'ServerAliveInterval=30',
        '-o',
        'ConnectTimeout=10',
        `-R0:127.0.0.1:${PORT}`,
        'a.pinggy.io',
      ],
    },
    {
      name: 'Cloudflare Quick Tunnel (Dự phòng HTTP/2)',
      cmd: 'cloudflared',
      timeoutMs: 15000,
      urlRegex: /(https:\/\/[a-z0-9-]+\.trycloudflare\.com)(?=[\s\r\n,|]|$)/i,
      args: () => ['tunnel', '--protocol', 'http2', '--url', `http://127.0.0.1:${PORT}`],
    },
  ];

  for (const provider of providers) {
    const result = await startTunnelProvider(provider, keyPath);
    if (result.ok) {
      const hostUrl = `${result.url}/host`;
      const screenUrl = `${result.url}/screen`;

      console.log('\n======================================================================');
      console.log('🎉 ĐÃ KẾT NỐI INTERNET THÀNH CÔNG! (HỖ TRỢ MỌI MẠNG 4G / 5G / WI-FI)');
      console.log('======================================================================');
      console.log(`👉 Bảng điều khiển Host : ${hostUrl}`);
      console.log(`👉 Màn hình Máy chiếu   : ${screenUrl}`);
      console.log('----------------------------------------------------------------------');
      console.log('📱 Trình duyệt trên Laptop đang tự động mở trang Host cho bạn...');
      console.log('   Chỉ cần đưa điện thoại (bật 4G hoặc Wi-Fi bất kỳ) quét Mã QR trên');
      console.log('   trang Host / Màn chiếu là vào thẳng phòng thi ngay lập tức!');
      console.log('⚠️ LƯU Ý: KHÔNG TẮT cửa sổ đen này trong suốt buổi thi.');
      console.log('======================================================================\n');

      openBrowser(hostUrl);

      // Keep waiting until tunnel exits
      await new Promise((resolve) => {
        result.child.on('exit', resolve);
      });
      console.log('\n⚠️ Đường truyền vừa ngắt kết nối. Vui lòng chạy lại CHAY_ONLINE_4G.bat!');
      return;
    } else {
      console.log(`   ↳ Không kết nối được (${result.reason}), đang tự động chuyển sang kênh dự phòng...`);
    }
  }

  console.error(
    '\n❌ Cả 3 kênh Tunnel miễn phí đều bị mạng hiện tại chặn. Bạn hãy deploy lên Render.com theo hướng dẫn trong README.md nhé!'
  );
}

main().catch((err) => {
  console.error('Lỗi khởi động:', err);
  process.exit(1);
});
