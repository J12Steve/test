import { db } from './firebase-config.js';
import { doc, onSnapshot, setDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { isOwner } from './auth.js';
import { $, toast } from './utils.js';
import { writeLog } from './audit.js';

const PREF_KEY = 'sa_device_prefs';
const DEFAULT_ICON = 'assets/icons/logo-removed.png';
const DEFAULT_SHOP = {
  maxPoints: 10,
  freeAgeMonths: 12,
  stampUrl: '',
  faviconUrl: '',
  earnRateAmount: 50000,
  earnRatePoints: 1,
  areaRates: 'Khu vui chơi: 50.000đ = 1 điểm; Khu ăn uống: 100.000đ = 1 điểm',
  pointExpiryDays: 365,
  expiryWarnDays: 14
};
const DEFAULT_PREFS = { fontScale: 100, theme: 'light', sound: true, layout: 'grid' };

export const shopSettings = { ...DEFAULT_SHOP };
export let devicePrefs = loadPrefs();

let unsub = null;
let audioCtx = null;
let draftStamp = '', draftFavicon = '';
const mediaDark = window.matchMedia('(prefers-color-scheme: dark)');

function loadPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
    if (!raw.fontScale && raw.fontSize) raw.fontScale = raw.fontSize === 'large' ? 115 : 100;
    const scale = parseInt(raw.fontScale, 10);
    return {
      ...DEFAULT_PREFS,
      ...raw,
      layout: ['grid', 'list', 'pos'].includes(raw.layout) ? raw.layout : 'grid',
      fontScale: Number.isFinite(scale) && scale >= 85 && scale <= 125 ? scale : 100
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function savePrefs() {
  try { localStorage.setItem(PREF_KEY, JSON.stringify(devicePrefs)); } catch {}
}

export function applyDevicePrefs() {
  const root = document.documentElement;
  const dark = devicePrefs.theme === 'dark' || (devicePrefs.theme === 'auto' && mediaDark.matches);
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.layout = ['grid', 'list', 'pos'].includes(devicePrefs.layout) ? devicePrefs.layout : 'grid';
  root.style.fontSize = `${devicePrefs.fontScale || 100}%`;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#1e202a' : '#e88cc6');
}

function applyShopBranding() {
  const root = document.documentElement;
  if (shopSettings.stampUrl) root.style.setProperty('--stamp-img', `url("${shopSettings.stampUrl}")`);
  else root.style.removeProperty('--stamp-img');

  const iconHref = shopSettings.faviconUrl || DEFAULT_ICON;
  const fav = $('#appFavicon'), touch = $('#appTouchIcon');
  if (fav) fav.href = iconHref;
  if (touch) touch.href = iconHref;
}

export function playSuccessSound() {
  if (!devicePrefs.sound) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime;
    [[880, 0, 0.08], [1174.66, 0.07, 0.14]].forEach(([freq, offset, dur]) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + offset);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.12, now + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + dur + 0.02);
    });
  } catch {}
}

function compressImage(file, size) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      const ratio = Math.min(size / img.width, size / img.height);
      const w = img.width * ratio, h = img.height * ratio;
      ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Không đọc được ảnh.')); };
    img.src = url;
  });
}

function syncShopDirty() {
  const form = $('#shopSettingsForm'), acts = $('#shopActions');
  if (!form || !acts) return;
  const mp = parseInt(form.elements.maxPoints.value, 10);
  const fa = parseInt(form.elements.freeAgeMonths.value, 10);
  const dirty = mp !== shopSettings.maxPoints
    || fa !== shopSettings.freeAgeMonths
    || draftStamp !== (shopSettings.stampUrl || '')
    || draftFavicon !== (shopSettings.faviconUrl || '');
  acts.hidden = !dirty;
}

function fillShopForm() {
  const form = $('#shopSettingsForm');
  if (!form) return;
  form.elements.maxPoints.value = shopSettings.maxPoints;
  form.elements.freeAgeMonths.value = shopSettings.freeAgeMonths;
  draftStamp = shopSettings.stampUrl || '';
  draftFavicon = shopSettings.faviconUrl || '';
  const prevS = $('#prevStampLogo'), prevF = $('#prevFavicon');
  if (prevS) prevS.src = draftStamp || DEFAULT_ICON;
  if (prevF) prevF.src = draftFavicon || DEFAULT_ICON;
  if ($('#ssErr')) $('#ssErr').textContent = '';
  syncShopDirty();
}

export function startSettings(onShopChange) {
  stopSettings();
  const panel = $('#shopSettingsForm');
  if (panel) panel.hidden = !isOwner();
  fillShopForm();
  applyShopBranding();

  unsub = onSnapshot(doc(db, 'settings', 'shop'), snap => {
    const d = snap.exists() ? snap.data() : {};
    const mp = parseInt(d.maxPoints, 10);
    const fa = parseInt(d.freeAgeMonths, 10);
    shopSettings.maxPoints = Number.isFinite(mp) && mp >= 5 && mp <= 20 ? mp : DEFAULT_SHOP.maxPoints;
    shopSettings.freeAgeMonths = Number.isFinite(fa) && fa >= 0 && fa <= 36 ? fa : DEFAULT_SHOP.freeAgeMonths;
    shopSettings.stampUrl = typeof d.stampUrl === 'string' ? d.stampUrl : '';
    shopSettings.faviconUrl = typeof d.faviconUrl === 'string' ? d.faviconUrl : '';
    shopSettings.earnRateAmount = Number.isFinite(Number(d.earnRateAmount)) && Number(d.earnRateAmount) > 0 ? Number(d.earnRateAmount) : DEFAULT_SHOP.earnRateAmount;
    shopSettings.earnRatePoints = Number.isFinite(Number(d.earnRatePoints)) && Number(d.earnRatePoints) > 0 ? Number(d.earnRatePoints) : DEFAULT_SHOP.earnRatePoints;
    shopSettings.areaRates = typeof d.areaRates === 'string' && d.areaRates ? d.areaRates : DEFAULT_SHOP.areaRates;
    shopSettings.pointExpiryDays = Number.isFinite(Number(d.pointExpiryDays)) && Number(d.pointExpiryDays) >= 0 ? Number(d.pointExpiryDays) : DEFAULT_SHOP.pointExpiryDays;
    shopSettings.expiryWarnDays = Number.isFinite(Number(d.expiryWarnDays)) && Number(d.expiryWarnDays) >= 0 ? Number(d.expiryWarnDays) : DEFAULT_SHOP.expiryWarnDays;
    applyShopBranding();
    fillShopForm();
    if (onShopChange) onShopChange();
  }, () => {});
}

export async function saveShopSettingsDirect(patch) {
  await setDoc(doc(db, 'settings', 'shop'), {
    ...patch,
    updatedAt: new Date().toISOString()
  }, { merge: true });
  writeLog({
    action: 'settings_update',
    detail: `Cập nhật quy tắc: ${JSON.stringify(patch).slice(0, 180)}`
  });
}

export function stopSettings() {
  if (unsub) { unsub(); unsub = null; }
  Object.assign(shopSettings, DEFAULT_SHOP);
  applyShopBranding();
  const panel = $('#shopSettingsForm');
  if (panel) panel.hidden = true;
}

export function initSettingsUI() {
  applyDevicePrefs();
  mediaDark.addEventListener('change', () => {
    if (devicePrefs.theme === 'auto') applyDevicePrefs();
  });

  const devForm = $('#deviceForm');
  if (devForm) {
    const scaleEl = devForm.elements.fontScale;
    const scaleVal = $('#fontScaleVal');
    scaleEl.value = devicePrefs.fontScale;
    if (scaleVal) scaleVal.textContent = `${devicePrefs.fontScale}%`;
    devForm.elements.theme.value = devicePrefs.theme;
    devForm.elements.sound.checked = !!devicePrefs.sound;
    devForm.querySelectorAll('input[name="layout"]').forEach(r => { r.checked = r.value === devicePrefs.layout; });

    scaleEl.addEventListener('input', () => {
      devicePrefs.fontScale = parseInt(scaleEl.value, 10) || 100;
      if (scaleVal) scaleVal.textContent = `${devicePrefs.fontScale}%`;
      applyDevicePrefs();
    });

    devForm.addEventListener('change', () => {
      devicePrefs.fontScale = parseInt(scaleEl.value, 10) || 100;
      devicePrefs.theme = devForm.elements.theme.value;
      devicePrefs.sound = devForm.elements.sound.checked;
      const checkedLayout = devForm.querySelector('input[name="layout"]:checked');
      if (checkedLayout) devicePrefs.layout = checkedLayout.value;
      savePrefs();
      applyDevicePrefs();
      if (devicePrefs.sound) playSuccessSound();
      toast('Đã áp dụng cài đặt hiển thị.');
    });
  }

  const bindUpload = (dropSel, inputSel, resetSel, prevSel, size, setDraft) => {
    const drop = $(dropSel), inp = $(inputSel), rst = $(resetSel), prev = $(prevSel);
    async function handleFile(f) {
      if (!f) return;
      if (!f.type.startsWith('image/')) return toast('Vui lòng chọn đúng tệp hình ảnh.', 'err');
      try {
        const dataUrl = await compressImage(f, size);
        setDraft(dataUrl);
        if (prev) prev.src = dataUrl;
        syncShopDirty();
      } catch (err) { toast(err.message, 'err'); }
    }
    if (inp) {
      inp.addEventListener('change', e => {
        handleFile(e.target.files[0]);
        e.target.value = '';
      });
    }
    if (drop) {
      ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => {
        e.preventDefault();
        drop.classList.add('drag');
      }));
      ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => {
        e.preventDefault();
        drop.classList.remove('drag');
      }));
      drop.addEventListener('drop', e => handleFile(e.dataTransfer?.files?.[0]));
    }
    if (rst) {
      rst.addEventListener('click', () => {
        setDraft('');
        if (prev) prev.src = DEFAULT_ICON;
        syncShopDirty();
      });
    }
  };
  bindUpload('#dropStampLogo', '#inpStampLogo', '#btnResetStamp', '#prevStampLogo', 128, v => { draftStamp = v; });
  bindUpload('#dropFavicon', '#inpFavicon', '#btnResetFavicon', '#prevFavicon', 64, v => { draftFavicon = v; });

  const shopForm = $('#shopSettingsForm');
  if (shopForm) {
    ['maxPoints', 'freeAgeMonths'].forEach(k => {
      shopForm.elements[k].addEventListener('input', syncShopDirty);
    });
    const cancelBtn = $('#btnCancelShop');
    if (cancelBtn) cancelBtn.addEventListener('click', fillShopForm);
    shopForm.addEventListener('submit', async e => {
      e.preventDefault();
      const f = shopForm.elements;
      const err = m => { $('#ssErr').textContent = m; };
      const maxPoints = parseInt(f.maxPoints.value, 10);
      const freeAgeMonths = parseInt(f.freeAgeMonths.value, 10);
      if (!Number.isFinite(maxPoints) || maxPoints < 5 || maxPoints > 20) return err('Số điểm đổi vé cần từ 5 đến 20.');
      if (!Number.isFinite(freeAgeMonths) || freeAgeMonths < 0 || freeAgeMonths > 36) return err('Ngưỡng tuổi miễn phí cần từ 0 đến 36 tháng.');
      err('');
      const btn = shopForm.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        await setDoc(doc(db, 'settings', 'shop'), {
          maxPoints,
          freeAgeMonths,
          stampUrl: draftStamp,
          faviconUrl: draftFavicon,
          updatedAt: new Date().toISOString()
        }, { merge: true });
        toast('Đã lưu cài đặt chung của quán.');
        writeLog({
          action: 'settings_update',
          detail: `Điểm đổi vé: ${maxPoints} · Miễn phí vé: dưới ${freeAgeMonths} tháng`
        });
      } catch {
        err('Không lưu được cài đặt. Kiểm tra quyền Firestore.');
      }
      btn.disabled = false;
    });
  }
}
