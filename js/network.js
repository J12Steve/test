import { $ } from './utils.js';

function classify(online, ms) {
  if (!online || ms == null) return { level: 0, text: 'Mất kết nối' };
  if (ms < 120) return { level: 4, text: 'Tín hiệu rất tốt' };
  if (ms < 250) return { level: 3, text: 'Tín hiệu ổn định' };
  if (ms < 600) return { level: 2, text: 'Tín hiệu trung bình' };
  return { level: 1, text: 'Tín hiệu yếu' };
}

async function measurePing() {
  if (!navigator.onLine) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  const t0 = performance.now();
  try {
    const res = await fetch(`manifest.json?p=${Date.now()}`, { cache: 'no-store', signal: ctrl.signal });
    if (!res.ok) return null;
    return Math.max(1, Math.round(performance.now() - t0));
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function initNetStatus() {
  const box = $('#netStatus'), label = $('#netLabel'), pingEl = $('#netPing'), speedEl = $('#netSpeed');
  if (!box) return;

  let busy = false;
  async function update() {
    if (busy || document.hidden) return;
    busy = true;
    const ms = await measurePing();
    const { level, text } = classify(navigator.onLine, ms);
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    const mbps = navigator.onLine && conn && typeof conn.downlink === 'number' && conn.downlink > 0
      ? `${conn.downlink} Mbps`
      : '— Mbps';

    box.dataset.level = String(level);
    label.textContent = text;
    pingEl.textContent = ms == null ? '— ms' : `${ms} ms`;
    speedEl.textContent = mbps;
    busy = false;
  }

  update();
  setInterval(update, 10000);
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) update(); });
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (conn && conn.addEventListener) conn.addEventListener('change', update);
}
