import { can, session } from './auth.js';
import { $, esc, toast, BRANCHES, fmtDateTime } from './utils.js';
import { writeLog } from './audit.js';

let reportMembers = [];
let reportTxs = [];

export function updateReportData({ members, transactions }) {
  if (members) reportMembers = members;
  if (transactions) reportTxs = transactions;
  renderReports();
}

function getFilteredTxs() {
  const from = $('#repFrom')?.value || '';
  const to = $('#repTo')?.value || '';
  const canGlobal = can('P-18', ['X']);
  const branch = canGlobal ? ($('#repBranch')?.value || '') : (session.branchId || 'cn1');

  return reportTxs.filter(t => {
    if (branch && t.branchId !== branch) return false;
    const dk = (t.createdAt || '').slice(0, 10);
    if (from && dk < from) return false;
    if (to && dk > to) return false;
    return true;
  });
}

function getFilteredMembers() {
  const canGlobal = can('P-18', ['X']);
  const branch = canGlobal ? ($('#repBranch')?.value || '') : (session.branchId || 'cn1');
  return reportMembers.filter(m => !branch || m.branchId === branch);
}

export function renderReports() {
  const statsEl = $('#repStats');
  if (!statsEl) return;

  const canGlobal = can('P-18', ['X']);
  const brSel = $('#repBranch');
  if (brSel) {
    brSel.hidden = !canGlobal;
    if (!canGlobal) brSel.value = session.branchId || 'cn1';
  }
  const expBtn = $('#btnRepExportXlsx'), csvBtn = $('#btnRepExportCsv');
  const canExport = can('P-19', ['T']);
  if (expBtn) expBtn.hidden = !canExport;
  if (csvBtn) csvBtn.hidden = !canExport;

  const txs = getFilteredTxs();
  const mems = getFilteredMembers();

  let earned = 0, redeemed = 0, refunded = 0, adjusted = 0, expired = 0;
  for (const t of txs) {
    if (t.type === 'earn_manual' || t.type === 'bonus_activate') earned += Math.max(0, t.delta);
    else if (t.type === 'redeem' && t.status !== 'cancelled') redeemed += Math.abs(t.delta);
    else if (t.type === 'refund' || t.type === 'cancel_redeem') refunded += Math.max(0, t.delta);
    else if (t.type === 'adjust_add' || t.type === 'adjust_sub') adjusted += t.delta;
    else if (t.type === 'expire') expired += Math.abs(t.delta);
  }
  const totalAvail = mems.reduce((s, m) => s + Number(m.points || 0), 0);
  const totalPending = mems.reduce((s, m) => s + Number(m.pendingPoints || 0), 0);
  const lockedCount = mems.filter(m => m.status === 'locked').length;

  const cards = [
    ['Thành viên', `${mems.length} (${lockedCount} khóa)`],
    ['Điểm khả dụng tồn', totalAvail],
    ['Điểm chờ kích hoạt', totalPending],
    ['Điểm tích lũy', `+${earned}`],
    ['Điểm đã đổi quà/vé', `-${redeemed}`],
    ['Điểm hoàn / hủy đổi', `+${refunded}`],
    ['Điểm điều chỉnh ròng', `${adjusted >= 0 ? '+' : ''}${adjusted}`],
    ['Điểm hết hạn', `-${expired}`]
  ];
  statsEl.innerHTML = cards.map(([k, v]) => `<div class="stat-card"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join('');

  const body = $('#repTxBody');
  if (body) {
    body.innerHTML = txs.slice(0, 100).map(t => `<tr>
      <td>${esc(fmtDateTime(t.createdAt))}</td>
      <td>${esc(BRANCHES[t.branchId] || t.branchId)}</td>
      <td>${esc(t.memberName || '—')}</td>
      <td>${esc(t.type)}</td>
      <td><strong class="${t.delta >= 0 ? 'tx-pos' : 'tx-neg'}">${t.delta > 0 ? '+' : ''}${t.delta}</strong></td>
      <td>${esc(t.afterPoints)}</td>
      <td>${esc(t.reason || t.rewardName || '—')}</td>
      <td>${esc(t.actorName || '—')}</td>
    </tr>`).join('') || '<tr><td colspan="8" class="muted">Không có giao dịch trong khoảng thời gian này.</td></tr>';
  }
}

export function initReportsUI() {
  ['#repFrom', '#repTo', '#repBranch'].forEach(sel => {
    const el = $(sel);
    if (el) el.addEventListener('change', renderReports);
  });

  const exportData = (format) => {
    if (!can('P-19', ['T'])) return toast('Bạn không có quyền xuất báo cáo.', 'err');
    const txs = getFilteredTxs();
    if (!txs.length) return toast('Không có dữ liệu giao dịch để xuất.', 'err');
    const rows = [
      ['THỜI GIAN', 'CHI NHÁNH', 'THÀNH VIÊN', 'SĐT', 'LOẠI GD', 'BIẾN ĐỘNG', 'SAU GD', 'LÝ DO / QUÀ', 'NGƯỜI THỰC HIỆN'],
      ...txs.map(t => [
        fmtDateTime(t.createdAt),
        BRANCHES[t.branchId] || t.branchId || '',
        t.memberName || '',
        t.memberPhone || '',
        t.type || '',
        t.delta || 0,
        t.afterPoints || 0,
        t.reason || t.rewardName || '',
        t.actorName || ''
      ])
    ];
    const ws = XLSX.utils.aoa_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'BaoCaoDiem');
    const fname = `SongAnh-BaoCaoDiem-${new Date().toISOString().slice(0, 10)}.${format}`;
    XLSX.writeFile(wb, fname, { bookType: format === 'csv' ? 'csv' : 'xlsx' });
    writeLog({ action: 'excel_export', detail: `Xuất báo cáo điểm (${format.toUpperCase()}, ${txs.length} dòng)` });
    toast(`Đã xuất ${txs.length} dòng báo cáo (${format.toUpperCase()}).`);
  };

  const btnXlsx = $('#btnRepExportXlsx');
  if (btnXlsx) btnXlsx.addEventListener('click', () => exportData('xlsx'));
  const btnCsv = $('#btnRepExportCsv');
  if (btnCsv) btnCsv.addEventListener('click', () => exportData('csv'));
}
