import { watchAuth, login, logout, session, isOwner, canManage, currentBranch } from './auth.js';
import { watchMembers } from './db.js';
import { setMembers, setQuery, openForm, render } from './members.js';
import { initExcel } from './excel.js';
import { startStaff, stopStaff, fillProfile } from './staff-admin.js';
import { writeLog, startLogs, stopLogs, initLogsUI } from './audit.js';
import { initNetStatus } from './network.js';
import { initSettingsUI, startSettings, stopSettings } from './settings.js';
import { $, toast, ROLES, BRANCHES } from './utils.js';

let unsub = null, pendingLoginLog = false;
if (!Object.hasOwn(HTMLElement.prototype, 'popover')) {
  import('https://unpkg.com/@oddbird/popover-polyfill@latest/dist/popover.min.js').catch(() => {});
}
initExcel();
initLogsUI();
initNetStatus();
initSettingsUI();
const logoVideo = $('#logoVideo');
logoVideo.addEventListener('error', () => logoVideo.parentElement.classList.add('no-video'));

function subscribe() {
  if (unsub) unsub();
  setMembers([]);
  unsub = watchMembers(currentBranch(), setMembers, () => toast('Không đọc được dữ liệu. Kiểm tra mạng hoặc quyền.', 'err'));
}
function setMenu(open) {
  $('#appView').classList.toggle('menu-open', open);
  $('#btnMenu').setAttribute('aria-expanded', String(open));
}
function showTab(t) {
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  ['members', 'staff', 'tools', 'logs', 'settings'].forEach(n => { $('#pane-' + n).hidden = n !== t; });
  setMenu(false);
}

watchAuth((s, msg) => {
  if (unsub) { unsub(); unsub = null; }
  stopStaff();
  stopLogs();
  stopSettings();
  $('#loginView').hidden = !!s; $('#appView').hidden = !s;
  if (!s) { pendingLoginLog = false; $('#loginErr').textContent = msg || ''; return; }
  $('#who').textContent = `${s.displayName || s.username} (${ROLES[s.role]})`;
  $('#branchSel').hidden = !isOwner(); $('#branchTag').hidden = isOwner();
  $('#branchSel').value = s.view; $('#branchTag').textContent = BRANCHES[s.branchId] || '';
  $('#tabTools').hidden = !canManage();
  $('#tabLogs').hidden = $('#btnMigrate').hidden = !isOwner();
  fillProfile();
  showTab('members'); subscribe();
  startSettings(render);
  if (canManage()) startStaff();
  if (isOwner()) startLogs();
  if (pendingLoginLog) {
    pendingLoginLog = false;
    writeLog({ action: 'login', branchId: s.branchId, detail: 'Đăng nhập vào hệ thống' });
  }
});

$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target.elements, btn = e.target.querySelector('button'); btn.disabled = true; $('#loginErr').textContent = '';
  pendingLoginLog = true;
  try { await login(f.u.value, f.p.value); }
  catch (x) {
    pendingLoginLog = false;
    $('#loginErr').textContent = ['auth/invalid-credential', 'auth/user-not-found', 'auth/wrong-password', 'auth/invalid-email'].includes(x.code) ? 'Sai tên đăng nhập hoặc mật khẩu.' : 'Không đăng nhập được: ' + (x.code || x.message);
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
$('#branchSel').onchange = e => { session.view = e.target.value; subscribe(); };
$('#search').oninput = e => setQuery(e.target.value);
$('#btnAdd').onclick = () => openForm();
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => showTab(b.dataset.tab));
