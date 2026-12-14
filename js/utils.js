export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

export const BRANCHES = { cn1: 'Chi nhánh 1', cn2: 'Chi nhánh 2' };

export const ROLE_LABELS = {
  admin: 'Quản trị hệ thống',
  general_manager: 'Chủ / Quản lý tổng',
  branch_manager: 'Quản lý chi nhánh',
  cashier: 'Thu ngân',
  employee: 'Nhân viên',
  cskh: 'CSKH / Marketing',
  accountant: 'Kế toán / Kiểm soát',
  // Tương thích ngược với dữ liệu cũ
  owner: 'Quản trị hệ thống (Chủ)',
  manager: 'Quản lý chi nhánh',
  staff: 'Thu ngân'
};

export const ROLES = ROLE_LABELS;

// Số điểm tối đa thu ngân được cộng trực tiếp mỗi lần (phải khớp với firestore.rules)
export const CASHIER_MAX_ADD = 3;

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

export const emailOf = u => `${String(u).trim().toLowerCase()}@tichdiemsa.local`;

export function normalizeRole(role) {
  if (role === 'owner') return 'general_manager';
  if (role === 'manager') return 'branch_manager';
  if (role === 'staff') return 'cashier';
  return role || 'cashier';
}

export function age(dob) {
  if (!dob) return '';
  const b = new Date(dob), t = new Date();
  let a = t.getFullYear() - b.getFullYear();
  if (t.getMonth() < b.getMonth() || (t.getMonth() === b.getMonth() && t.getDate() < b.getDate())) a--;
  return a < 1 ? 'Dưới 1 tuổi' : a + ' tuổi';
}

export function ageMonths(dob) {
  const b = new Date(dob), t = new Date();
  let m = (t.getFullYear() - b.getFullYear()) * 12 + t.getMonth() - b.getMonth();
  if (t.getDate() < b.getDate()) m--;
  return m;
}

export function isBirthday(dob) {
  if (!dob) return false;
  const b = new Date(dob), t = new Date();
  return b.getDate() === t.getDate() && b.getMonth() === t.getMonth();
}

export function genCardCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'SA-';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

export function fmtDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('vi-VN', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });
}

export function fmtDate(iso) {
  if (!iso) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso.split('-').reverse().join('/');
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('vi-VN');
}

let timer;
export function toast(msg, type = 'ok') {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.className = 'toast show ' + type;
  clearTimeout(timer);
  timer = setTimeout(() => el.classList.remove('show'), 3600);
}
