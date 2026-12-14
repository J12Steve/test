import { watchAuth, login, logout, session, isOwner, isGlobalViewer, can, currentBranch, myRole } from './auth.js';
import { watchMembers } from './db.js';
import { setMembers, setMemberContext, setQuery, openForm, render } from './members.js';
import { initExcel } from './excel.js';
import { initWipe } from './wipe.js';
import { startStaff, stopStaff, fillProfile } from './staff-admin.js';
import { writeLog, startLogs, stopLogs, initLogsUI } from './audit.js';
import { initNetStatus } from './network.js';
import { initSettingsUI, startSettings, stopSettings } from './settings.js';
import { initRequestsUI, startRequests, stopRequests } from './requests.js';
import { initRulesUI, startRulesAndCampaigns, stopRulesAndCampaigns, fillRulesForm } from './rules-campaigns.js';
import { initReportsUI, updateReportData } from './reports.js';
import { $, toast, ROLES, BRANCHES } from './utils.js';

let unsub = null, pendingLoginLog = false;
let deferredInstallPrompt = null;

if (!Object.hasOwn(HTMLElement.prototype, 'popover')) {
  import('https://unpkg.com/@oddbird/popover-polyfill@latest/dist/popover.min.js').catch(() => {});
}

// PWA Desktop Shortcut support (Tổng quan B3)
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredInstallPrompt = e;
  const btn = $('#btnInstallShortcut');
  if (btn) btn.hidden = false;
});
const installBtn = $('#btnInstallShortcut');
if (installBtn) {
  installBtn.addEventListener('click', async () => {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      const res = await deferredInstallPrompt.userChoice;
      if (res?.outcome === 'accepted') toast('Đã cài đặt shortcut ứng dụng lên Desktop.');
      deferredInstallPrompt = null;
      installBtn.hidden = true;
    } else {
      toast('Trình duyệt hỗ trợ tạo shortcut qua menu ⋮ → "Cài đặt ứng dụng" hoặc chạy file Tao-Shortcut-Desktop.bat.');
    }
  });
}

initExcel();
initWipe();
initLogsUI();
initNetStatus();
initSettingsUI();
initRequestsUI();
initRulesUI();
initReportsUI();

const logoVideo = $('#logoVideo');
if (logoVideo) logoVideo.addEventListener('error', () => logoVideo.parentElement.classList.add('no-video'));

function subscribe() {
  if (unsub) unsub();
  setMembers([]);
  const branch = isGlobalViewer() ? (session.view || 'cn1') : currentBranch();
  unsub = watchMembers(branch, list => {
    setMembers(list);
    updateReportData({ members: list });
  }, () => toast('Không đọc được dữ liệu. Kiểm tra mạng hoặc quyền.', 'err'));
}

function setMenu(open) {
  $('#appView').classList.toggle('menu-open', open);
  $('#btnMenu').setAttribute('aria-expanded', String(open));
}

function showTab(t) {
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  ['members', 'requests', 'rules', 'reports', 'staff', 'tools', 'logs', 'settings'].forEach(n => {
    const pane = $('#pane-' + n);
    if (pane) pane.hidden = n !== t;
  });
  setMenu(false);
}

watchAuth((s, msg) => {
  if (unsub) { unsub(); unsub = null; }
  stopStaff();
  stopLogs();
  stopSettings();
  stopRequests();
  stopRulesAndCampaigns();

  $('#loginView').hidden = !!s;
  $('#appView').hidden = !s;
  if (!s) { pendingLoginLog = false; $('#loginErr').textContent = msg || ''; return; }

  $('#who').textContent = `${s.displayName || s.username} (${ROLES[s.role] || s.role})`;
  const globalView = isGlobalViewer();
  $('#branchSel').hidden = !globalView;
  $('#branchTag').hidden = globalView;
  $('#branchSel').value = s.view || 'cn1';
  $('#branchTag').textContent = BRANCHES[s.branchId] || '';

  // Phân quyền hiển thị tab theo Ma trận phân quyền (P-01..P-21)
  $('#btnAdd').hidden = !can('P-02', ['T']);
  const showRequests = can('P-06', ['T', 'YC']) || can('P-07', ['D', 'X']) || can('P-10', ['T']) || can('P-11', ['T', 'YC']) || can('P-12', ['T', 'YC']) || can('P-13', ['D', 'X']);
  $('#tabRequests').hidden = !showRequests;
  $('#tabRules').hidden = !can('P-14', ['X']);
  $('#tabReports').hidden = !(can('P-17', ['X']) || can('P-18', ['X']));
  $('#tabTools').hidden = !isOwner();
  $('#tabLogs').hidden = !can('P-21', ['X']);
  $('#btnMigrate').hidden = !isOwner();
  $('#wipeBox').hidden = myRole() !== 'admin';

  fillProfile();
  showTab('members');
  subscribe();

  startSettings(() => {
    render();
    fillRulesForm();
  });
  startRequests(txs => {
    setMemberContext({ transactions: txs });
    updateReportData({ transactions: txs });
  });
  startRulesAndCampaigns(ctx => setMemberContext(ctx));

  if (can('P-20', ['S', 'D'])) startStaff();
  if (can('P-21', ['X'])) startLogs();

  if (pendingLoginLog) {
    pendingLoginLog = false;
    writeLog({ action: 'login', branchId: s.branchId, detail: 'Đăng nhập vào hệ thống' });
  }
});

$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target.elements, btn = e.target.querySelector('button');
  btn.disabled = true;
  $('#loginErr').textContent = '';
  pendingLoginLog = true;
  try { await login(f.u.value, f.p.value); }
  catch (x) {
    pendingLoginLog = false;
    $('#loginErr').textContent = ['auth/invalid-credential', 'auth/user-not-found', 'auth/wrong-password', 'auth/invalid-email'].includes(x.code)
      ? 'Sai tên đăng nhập hoặc mật khẩu.'
      : 'Không đăng nhập được: ' + (x.code || x.message);
  }
  btn.disabled = false;
});

$('#btnMenu').onclick = () => setMenu(true);
$('#btnMenuClose').onclick = () => setMenu(false);
$('#sbBackdrop').onclick = () => setMenu(false);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#appView').classList.contains('menu-open')) setMenu(false); });
$('#btnLogout').onclick = () => { setMenu(false); $('#dlgLogout').showModal(); };
$('#btnLogoutOk').onclick = async () => {
  $('#dlgLogout').close();
  await writeLog({ action: 'logout', branchId: session.branchId, detail: 'Đăng xuất khỏi hệ thống' });
  logout();
};
$('#branchSel').onchange = e => {
  session.view = e.target.value;
  subscribe();
  startRequests(txs => {
    setMemberContext({ transactions: txs });
    updateReportData({ transactions: txs });
  });
};
$('#search').oninput = e => setQuery(e.target.value);
$('#btnAdd').onclick = () => openForm();
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => showTab(b.dataset.tab));
