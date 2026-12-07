import { watchUsers, updateUser } from './db.js';
import { createAccount, session, isOwner } from './auth.js';
import { $, esc, toast, BRANCHES, ROLES } from './utils.js';
import { writeLog } from './audit.js';

let unsub = null, staffMap = new Map();
const form = $('#staffForm');

export function startStaff() {
  stopStaff();
  $('#fRoleWrap').hidden = !isOwner();
  $('#fBranchWrap').hidden = !isOwner();
  unsub = watchUsers(session.role, session.branchId, list => draw(list), () => toast('Không đọc được danh sách tài khoản.', 'err'));
}
export function stopStaff() { if (unsub) { unsub(); unsub = null; } }

function draw(list) {
  staffMap = new Map(list.map(u => [u.uid, u]));
  const rows = list.filter(u => u.uid !== session.uid && (isOwner() || u.role === 'staff'));
  $('#staffBody').innerHTML = rows.length ? rows.map(u => `<tr data-uid="${u.uid}">
    <td><strong>${esc(u.displayName || u.username)}</strong><br><span class="muted small">${esc(u.username)}</span></td>
    <td>${esc(ROLES[u.role])}</td>
    <td>${isOwner() && u.role !== 'owner'
      ? `<select data-branch>${Object.entries(BRANCHES).map(([k, n]) => `<option value="${k}"${u.branchId === k ? ' selected' : ''}>${n}</option>`).join('')}</select>`
      : esc(BRANCHES[u.branchId] || '—')}</td>
    <td>${u.role === 'owner' ? '' : `<button class="btn ghost" data-toggle>${u.active === false ? 'Mở khóa' : 'Khóa'}</button>`}</td></tr>`).join('')
    : '<tr><td colspan="4" class="muted">Chưa có tài khoản nào.</td></tr>';
  $('#staffBody').dataset.list = JSON.stringify(rows.map(u => [u.uid, u.active !== false]));
}

$('#staffBody').addEventListener('click', async e => {
  const b = e.target.closest('[data-toggle]'); if (!b) return;
  const uid = b.closest('tr').dataset.uid, on = JSON.parse($('#staffBody').dataset.list).find(x => x[0] === uid)[1];
  const u = staffMap.get(uid);
  try {
    await updateUser(uid, { active: !on });
    writeLog({ action: 'staff_status', targetName: u?.displayName || u?.username || uid, branchId: u?.branchId || '', detail: `${!on ? 'Mở khóa' : 'Khóa'} tài khoản @${u?.username || uid}` });
  } catch { toast('Không đổi được trạng thái.', 'err'); }
});
$('#staffBody').addEventListener('change', async e => {
  if (!e.target.matches('[data-branch]')) return;
  const uid = e.target.closest('tr').dataset.uid, u = staffMap.get(uid), nextBranch = e.target.value;
  try {
    await updateUser(uid, { branchId: nextBranch });
    toast('Đã đổi chi nhánh.');
    writeLog({ action: 'staff_branch', targetName: u?.displayName || u?.username || uid, branchId: nextBranch, detail: `Đổi chi nhánh tài khoản @${u?.username || uid} sang ${BRANCHES[nextBranch]}` });
  }
  catch { toast('Không đổi được chi nhánh.', 'err'); }
});

form.addEventListener('submit', async e => {
  e.preventDefault();
  const f = form.elements, err = m => { $('#sErr').textContent = m; };
  const username = f.su.value.trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,}$/.test(username)) return err('Tên đăng nhập gồm chữ thường, số, dấu . _ - và ít nhất 3 ký tự.');
  if (f.sp.value.length < 6) return err('Mật khẩu cần ít nhất 6 ký tự.');
  err('');
  const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
  try {
    const role = isOwner() ? f.sr.value : 'staff', branchId = isOwner() ? f.sb.value : session.branchId;
    const displayName = f.sn.value.trim() || username;
    await createAccount({ username, password: f.sp.value, displayName, role, branchId });
    form.reset(); toast('Đã tạo tài khoản.');
    writeLog({ action: 'staff_create', targetName: displayName, branchId, detail: `Tạo tài khoản @${username} (${ROLES[role]})` });
  } catch (x) { err(x.code === 'auth/email-already-in-use' ? 'Tên đăng nhập đã tồn tại.' : 'Không tạo được tài khoản: ' + (x.code || x.message)); }
  btn.disabled = false;
});
