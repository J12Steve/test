export const $ = (s, r = document) => r.querySelector(s);
export const BRANCHES = { cn1: 'Chi nhánh 1', cn2: 'Chi nhánh 2' };
export const ROLES = { owner: 'Chủ', manager: 'Quản lý', staff: 'Nhân viên' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const emailOf = u => `${String(u).trim().toLowerCase()}@tichdiemsa.local`;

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

let timer;
export function toast(msg, type = 'ok') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = 'toast show ' + type;
  clearTimeout(timer);
  timer = setTimeout(() => el.classList.remove('show'), 3200);
}
