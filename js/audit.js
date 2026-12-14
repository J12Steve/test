import { db } from './firebase-config.js';
import {
  collection, addDoc, onSnapshot, query, orderBy, limit, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { session, can, isGlobalViewer } from './auth.js';
import { watchUsers } from './db.js';
import { $, esc, toast, BRANCHES, ROLES } from './utils.js';
import { where } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export const LOG_TYPES = {
  login: { label: 'Đăng nhập', tone: 'blue' },
  logout: { label: 'Đăng xuất', tone: 'muted' },
  point_add: { label: 'Cộng điểm (+)', tone: 'pink' },
  point_sub: { label: 'Trừ điểm (-)', tone: 'red' },
  point_free: { label: 'Đổi quà/vé', tone: 'ok' },
  point_redeem: { label: 'Đổi điểm lấy quà/vé', tone: 'ok' },
  redeem_cancel: { label: 'Hủy lệnh đổi điểm', tone: 'red' },
  point_refund: { label: 'Hoàn điểm', tone: 'blue' },
  point_adjust: { label: 'Điều chỉnh điểm', tone: 'pink' },
  point_request: { label: 'Gửi yêu cầu điểm', tone: 'blue' },
  point_approve: { label: 'Phê duyệt yêu cầu', tone: 'ok' },
  point_reject: { label: 'Từ chối yêu cầu', tone: 'red' },
  point_expire: { label: 'Hết hạn điểm', tone: 'muted' },
  bonus_activate: { label: 'Kích hoạt điểm chờ', tone: 'ok' },
  member_add: { label: 'Thêm thành viên', tone: 'ok' },
  member_edit: { label: 'Sửa thành viên', tone: 'blue' },
  member_lock: { label: 'Khóa / Mở thành viên', tone: 'red' },
  member_delete: { label: 'Xóa thành viên', tone: 'red' },
  data_wipe: { label: 'Xóa toàn bộ dữ liệu', tone: 'red' },
  excel_import: { label: 'Nhập Excel', tone: 'blue' },
  excel_export: { label: 'Xuất Excel / Báo cáo', tone: 'muted' },
  migrate: { label: 'Gắn chi nhánh cũ', tone: 'muted' },
  staff_create: { label: 'Tạo tài khoản', tone: 'ok' },
  staff_status: { label: 'Khóa / Mở tài khoản', tone: 'red' },
  staff_branch: { label: 'Đổi chi nhánh NV', tone: 'blue' },
  staff_role: { label: 'Đổi vai trò NV', tone: 'blue' },
  staff_delete: { label: 'Xóa tài khoản', tone: 'red' },
  profile_update: { label: 'Cập nhật hồ sơ', tone: 'blue' },
  password_change: { label: 'Đổi mật khẩu', tone: 'pink' },
  settings_update: { label: 'Cập nhật quy tắc/cài đặt', tone: 'blue' },
  reward_update: { label: 'Cập nhật quà/vé', tone: 'blue' },
  campaign_create: { label: 'Chiến dịch nhân điểm', tone: 'pink' }
};

let unsubLogs = null, unsubUsers = null;
let allLogs = [], knownUsers = [], logLimit = 200, detailActorUid = '';

/** Ghi một dòng nhật ký hoạt động bất biến lên Firestore. */
export async function writeLog({ action, targetName = '', targetPhone = '', branchId = '', detail = '', before = null, after = null }) {
  if (!session.uid) return;
  try {
    await addDoc(collection(db, 'logs'), {
      actorUid: session.uid,
      actorUsername: session.username || '',
      actorName: session.displayName || session.username || '',
      actorRole: session.role || '',
      actorBranch: session.branchId || '',
      action,
      targetName: String(targetName || ''),
      targetPhone: String(targetPhone || ''),
      branchId: branchId || '',
      detail: String(detail || ''),
      before,
      after,
      createdAt: new Date().toISOString(),
      ts: serverTimestamp()
    });
  } catch {
    // Không làm gián đoạn thao tác chính nếu ghi log gặp lỗi mạng
  }
}

function fmtTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return esc(iso);
  const pad = n => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function localDateKey(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function populateSelects() {
  const actorSel = $('#logActor'), actionSel = $('#logAction');
  if (!actorSel || !actionSel) return;

  const prevActor = actorSel.value;
  const map = new Map();
  knownUsers.forEach(u => map.set(u.uid, {
    uid: u.uid,
    name: u.displayName || u.username || u.uid,
    username: u.username || '',
    role: u.role || ''
  }));
  allLogs.forEach(l => {
    if (l.actorUid && !map.has(l.actorUid)) {
      map.set(l.actorUid, {
        uid: l.actorUid,
        name: l.actorName || l.actorUsername || l.actorUid,
        username: l.actorUsername || '',
        role: l.actorRole || ''
      });
    }
  });

  const actors = [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  actorSel.innerHTML = `<option value="">Tất cả tài khoản</option>` +
    actors.map(a => `<option value="${esc(a.uid)}">${esc(a.name)} (@${esc(a.username)} · ${esc(ROLES[a.role] || a.role)})</option>`).join('');
  if ([...actorSel.options].some(o => o.value === prevActor)) actorSel.value = prevActor;

  if (actionSel.options.length <= 1) {
    actionSel.innerHTML = `<option value="">Tất cả thao tác</option>` +
      Object.entries(LOG_TYPES).map(([k, v]) => `<option value="${esc(k)}">${esc(v.label)}</option>`).join('');
  }
}

function filteredLogs() {
  const actor = $('#logActor')?.value || '';
  const action = $('#logAction')?.value || '';
  const branch = $('#logBranch')?.value || '';
  const from = $('#logFrom')?.value || '';
  const to = $('#logTo')?.value || '';
  const q = ($('#logSearch')?.value || '').trim().toLowerCase();

  return allLogs.filter(l => {
    if (actor && l.actorUid !== actor) return false;
    if (action && l.action !== action) return false;
    if (branch && l.branchId !== branch) return false;
    const dk = localDateKey(l.createdAt);
    if (from && (!dk || dk < from)) return false;
    if (to && (!dk || dk > to)) return false;
    if (q) {
      const hay = `${l.actorName} ${l.actorUsername} ${l.targetName} ${l.targetPhone} ${l.detail}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderDiff(l) {
  if (!l.before || !l.after) return '';
  const labels = { kidName: 'Tên bé', dadName: 'Bố', momName: 'Mẹ', phone: 'SĐT', dob: 'Ngày sinh', points: 'Điểm' };
  const diffs = Object.keys(labels)
    .filter(k => String(l.before[k] ?? '') !== String(l.after[k] ?? ''))
    .map(k => `<span class="diff-chip">${esc(labels[k])}: <s>${esc(l.before[k] ?? '—')}</s> → <strong>${esc(l.after[k] ?? '—')}</strong></span>`);
  return diffs.length ? `<div class="diff-list">${diffs.join('')}</div>` : '';
}

function renderLogs() {
  const body = $('#logBody');
  if (!body) return;
  const rows = filteredLogs();
  $('#logCount').textContent = `Hiển thị ${rows.length} / ${allLogs.length} nhật ký`;
  $('#btnLoadMoreLogs').hidden = allLogs.length < logLimit;

  body.innerHTML = rows.length ? rows.map(l => {
    const meta = LOG_TYPES[l.action] || { label: l.action, tone: 'muted' };
    const targetLine = [l.targetName, l.targetPhone].filter(Boolean).map(esc).join(' · ');
    const [dStr, hStr = ''] = fmtTime(l.createdAt).split(' ');
    return `<tr>
      <td class="nowrap log-time"><span class="t-d">${esc(dStr)}</span> <span class="t-h">${esc(hStr)}</span></td>
      <td><strong>${esc(l.actorName || l.actorUsername || '—')}</strong><br><span class="muted small">@${esc(l.actorUsername || '—')} · ${esc(ROLES[l.actorRole] || l.actorRole || '—')}</span></td>
      <td class="log-hide-m"><span class="badge ${esc(meta.tone)}">${esc(meta.label)}</span></td>
      <td class="log-hide-m">${esc(BRANCHES[l.branchId] || '—')}</td>
      <td class="log-hide-m">${targetLine ? `<div><strong>${targetLine}</strong></div>` : ''}${l.detail ? `<div class="muted small">${esc(l.detail)}</div>` : ''}${renderDiff(l)}</td>
      <td class="log-show-m"><button type="button" class="btn ghost btn-info" data-log-id="${esc(l.id)}">ⓘ Chi tiết</button></td>
    </tr>`;
  }).join('') : '<tr><td colspan="6" class="muted">Không có nhật ký nào khớp bộ lọc.</td></tr>';
}

function subscribeLogs() {
  if (unsubLogs) { unsubLogs(); unsubLogs = null; }
  const q = isGlobalViewer()
    ? query(collection(db, 'logs'), orderBy('createdAt', 'desc'), limit(logLimit))
    : query(collection(db, 'logs'), where('branchId', '==', session.branchId), limit(logLimit));
  unsubLogs = onSnapshot(q, s => {
    allLogs = s.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    populateSelects();
    renderLogs();
  }, () => toast('Không đọc được nhật ký. Kiểm tra quyền Firestore.', 'err'));
}

export function startLogs() {
  if (!can('P-21')) return;
  stopLogs();
  logLimit = 200;
  unsubUsers = watchUsers(isGlobalViewer(), session.branchId, list => {
    knownUsers = list;
    populateSelects();
  }, () => {});
  subscribeLogs();
}

export function stopLogs() {
  if (unsubLogs) { unsubLogs(); unsubLogs = null; }
  if (unsubUsers) { unsubUsers(); unsubUsers = null; }
  allLogs = [];
  knownUsers = [];
}

function openLogDetail(id) {
  const l = allLogs.find(x => x.id === id);
  if (!l) return;
  detailActorUid = l.actorUid || '';
  const meta = LOG_TYPES[l.action] || { label: l.action, tone: 'muted' };
  const rows = [
    ['Thời gian', fmtTime(l.createdAt)],
    ['Tài khoản', `${l.actorName || l.actorUsername || '—'} (@${l.actorUsername || '—'})`],
    ['Vai trò', ROLES[l.actorRole] || l.actorRole || '—'],
    ['Thao tác', meta.label],
    ['Chi nhánh', BRANCHES[l.branchId] || '—'],
    ['Đối tượng', [l.targetName, l.targetPhone].filter(Boolean).join(' · ') || '—'],
    ['Chi tiết', l.detail || '—']
  ];
  $('#ldInfo').innerHTML = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
  $('#ldDiff').innerHTML = renderDiff(l);
  $('#btnLdFilter').hidden = !detailActorUid;
  $('#dlgLogDetail').showModal();
}

export function initLogsUI() {
  const bodyEl = $('#logBody');
  if (bodyEl) {
    bodyEl.addEventListener('click', e => {
      const btn = e.target.closest('[data-log-id]');
      if (btn) openLogDetail(btn.dataset.logId);
    });
  }
  const ldFilterBtn = $('#btnLdFilter');
  if (ldFilterBtn) {
    ldFilterBtn.addEventListener('click', () => {
      if (detailActorUid && $('#logActor')) {
        $('#logActor').value = detailActorUid;
        renderLogs();
      }
      $('#dlgLogDetail').close();
    });
  }
  ['#logActor', '#logAction', '#logBranch', '#logFrom', '#logTo'].forEach(sel => {
    const el = $(sel);
    if (el) el.addEventListener('change', renderLogs);
  });
  const searchEl = $('#logSearch');
  if (searchEl) searchEl.addEventListener('input', renderLogs);

  const resetBtn = $('#btnResetLogs');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      ['#logActor', '#logAction', '#logBranch', '#logFrom', '#logTo', '#logSearch'].forEach(sel => {
        const el = $(sel);
        if (el) el.value = '';
      });
      renderLogs();
    });
  }

  const moreBtn = $('#btnLoadMoreLogs');
  if (moreBtn) {
    moreBtn.addEventListener('click', () => {
      logLimit += 200;
      subscribeLogs();
    });
  }

  const exportBtn = $('#btnExportLogs');
  if (exportBtn) {
    exportBtn.addEventListener('click', () => {
      const rows = filteredLogs();
      if (!rows.length) return toast('Không có nhật ký để xuất.', 'err');
      const data = [
        ['THỜI GIAN', 'TÀI KHOẢN', 'VAI TRÒ', 'THAO TÁC', 'CHI NHÁNH', 'ĐỐI TƯỢNG', 'SĐT', 'CHI TIẾT'],
        ...rows.map(l => [
          fmtTime(l.createdAt),
          `${l.actorName || ''} (@${l.actorUsername || ''})`,
          ROLES[l.actorRole] || l.actorRole || '',
          (LOG_TYPES[l.action] || {}).label || l.action,
          BRANCHES[l.branchId] || '',
          l.targetName || '',
          l.targetPhone || '',
          l.detail || ''
        ])
      ];
      const ws = XLSX.utils.aoa_to_sheet(data);
      ws['!cols'] = [{ wch: 20 }, { wch: 24 }, { wch: 12 }, { wch: 20 }, { wch: 14 }, { wch: 22 }, { wch: 14 }, { wch: 42 }];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Nhật ký');
      XLSX.writeFile(wb, `SongAnh-NhatKy-${new Date().toISOString().slice(0, 10)}.xlsx`);
      toast(`Đã xuất ${rows.length} dòng nhật ký.`);
    });
  }
}
