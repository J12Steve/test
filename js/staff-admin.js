import { watchUsers, updateUser, removeUser } from './db.js';
import { createAccount, changePassword, session, isOwner, isGlobalViewer, can } from './auth.js';
import { $, esc, toast, BRANCHES, ROLES, normalizeRole } from './utils.js';
import { writeLog } from './audit.js';

let unsub = null, staffMap = new Map(), delUid = null;
const form = $('#staffForm');
const profForm = $('#profileForm');
const pwForm = $('#pwForm');
const profDlg = $('#dlgProfile');
const pwDlg = $('#dlgPassword');
const createDlg = $('#dlgCreateUser');
const editDlg = $('#dlgEditUser');
const editForm = $('#editUserForm');
const delUserDlg = $('#dlgDeleteUser');

function validateProfile(phone, dob) {
  if (phone && !/^0\d{9}$/.test(phone)) return 'Số điện thoại cần đúng 10 số và bắt đầu bằng 0.';
  if (dob && new Date(dob) > new Date()) return 'Ngày sinh không thể ở tương lai.';
  return '';
}

export function fillProfile() {
  if (!session.uid) return;
  const branchText = session.role === 'owner' ? 'Tất cả chi nhánh' : (BRANCHES[session.branchId] || '—');
  $('#profMeta').textContent = `@${session.username || ''} · ${ROLES[session.role] || ''} · ${branchText}`;
  const rows = [
    ['Tên hiển thị', session.displayName || session.username || '—'],
    ['Số điện thoại', session.phone || '—'],
    ['Ngày sinh', session.dob ? session.dob.split('-').reverse().join('/') : '—'],
    ['Ghi chú', session.note || '—']
  ];
  $('#profSummary').innerHTML = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
}

$('#btnOpenProfile').addEventListener('click', () => {
  const f = profForm.elements;
  f.displayName.value = session.displayName || '';
  f.phone.value = session.phone || '';
  f.dob.value = session.dob || '';
  f.note.value = session.note || '';
  $('#pErr').textContent = '';
  profDlg.showModal();
});

$('#btnOpenPw').addEventListener('click', () => {
  pwForm.reset();
  $('#pwErr').textContent = '';
  pwDlg.showModal();
});

$('#btnOpenCreateUser').addEventListener('click', () => {
  form.reset();
  $('#sErr').textContent = '';
  createDlg.showModal();
});

export function startStaff() {
  stopStaff();
  if (!can('P-20', ['S', 'D'])) return;
  $('#staffListPanel').hidden = false;
  $('#fRoleWrap').hidden = !isOwner();
  $('#fBranchWrap').hidden = !isOwner();
  unsub = watchUsers(isGlobalViewer(), session.branchId, list => draw(list), () => toast('Không đọc được danh sách tài khoản.', 'err'));
}

export function stopStaff() {
  if (unsub) { unsub(); unsub = null; }
  $('#staffListPanel').hidden = true;
}

function draw(list) {
  staffMap = new Map(list.map(u => [u.uid, u]));
  const rows = list.filter(u => u.uid !== session.uid);
  const roleOpts = [
    ['admin', 'Quản trị hệ thống'],
    ['general_manager', 'Chủ / Quản lý tổng'],
    ['branch_manager', 'Quản lý chi nhánh'],
    ['cashier', 'Thu ngân'],
    ['employee', 'Nhân viên'],
    ['cskh', 'CSKH / Marketing'],
    ['accountant', 'Kế toán / Kiểm soát']
  ];
  $('#staffBody').innerHTML = rows.length ? rows.map(u => {
    const extra = [u.phone, u.dob ? u.dob.split('-').reverse().join('/') : ''].filter(Boolean).join(' · ');
    const nr = normalizeRole(u.role);
    const isProtected = u.role === 'owner' || nr === 'admin';
    const canEdit = isOwner();
    const canToggle = !isProtected || can('P-20', ['S']);
    const canDel = can('P-20', ['S']) && !isProtected;
    const actions = [
      canEdit ? { attr: 'data-edit-user', label: 'Sửa', cls: 'btn ghost', mCls: '' } : null,
      canToggle ? { attr: 'data-toggle', label: u.active === false ? 'Mở khóa' : 'Khóa', cls: 'btn ghost', mCls: '' } : null,
      canDel ? { attr: 'data-del-user', label: 'Xóa', cls: 'link danger', mCls: 'danger' } : null
    ].filter(Boolean);
    const inlineHtml = actions.map(a => `<button type="button" class="${a.cls}" ${a.attr}>${a.label}</button>`).join('');
    const menuHtml = actions.map(a => `<button type="button" class="act-item ${a.mCls}" ${a.attr}>${a.label}</button>`).join('');
    const mobileMenu = actions.length ? `<button type="button" id="act-trig-${esc(u.uid)}" class="btn ghost act-more" aria-haspopup="menu" aria-expanded="false" popovertarget="act-menu-${esc(u.uid)}">Tùy chỉnh ▾</button><div id="act-menu-${esc(u.uid)}" class="act-menu" popover="auto"><div focusgroup="menu nomemory" aria-labelledby="act-trig-${esc(u.uid)}">${menuHtml}</div></div>` : '';
    return `<tr data-uid="${u.uid}">
      <td><strong>${esc(u.displayName || u.username)}</strong><br><span class="muted small">@${esc(u.username)}${extra ? ` · ${esc(extra)}` : ''}</span></td>
      <td>${isOwner() && u.role !== 'owner'
        ? `<select data-role>${roleOpts.map(([k, n]) => `<option value="${k}"${nr === k ? ' selected' : ''}>${n}</option>`).join('')}</select>`
        : esc(ROLES[u.role] || u.role)}</td>
      <td>${isOwner() && u.role !== 'owner'
        ? `<select data-branch>${Object.entries(BRANCHES).map(([k, n]) => `<option value="${k}"${u.branchId === k ? ' selected' : ''}>${n}</option>`).join('')}</select>`
        : esc(BRANCHES[u.branchId] || '—')}</td>
      <td><div class="row act-inline">${inlineHtml}</div>${mobileMenu}</td></tr>`;
  }).join('')
    : '<tr><td colspan="4" class="muted">Chưa có tài khoản nào.</td></tr>';
  $('#staffBody').dataset.list = JSON.stringify(rows.map(u => [u.uid, u.active !== false]));
}

profForm.addEventListener('submit', async e => {
  e.preventDefault();
  const f = profForm.elements, err = m => { $('#pErr').textContent = m; };
  const displayName = f.displayName.value.trim() || session.username;
  const phone = f.phone.value.trim(), dob = f.dob.value, note = f.note.value.trim();
  const msg = validateProfile(phone, dob);
  if (msg) return err(msg);
  err('');
  const btn = profForm.querySelector('button[type=submit]'); btn.disabled = true;
  const patch = { displayName, phone, dob, note, updatedAt: new Date().toISOString() };
  try {
    await updateUser(session.uid, patch);
    Object.assign(session, patch);
    $('#who').textContent = `${session.displayName || session.username} (${ROLES[session.role]})`;
    fillProfile();
    profDlg.close();
    toast('Đã cập nhật thông tin tài khoản.');
    writeLog({ action: 'profile_update', targetName: displayName, targetPhone: phone, branchId: session.branchId, detail: 'Tự cập nhật thông tin cá nhân' });
  } catch { err('Không lưu được thông tin. Kiểm tra mạng hoặc quyền Firestore.'); }
  btn.disabled = false;
});

pwForm.addEventListener('submit', async e => {
  e.preventDefault();
  const f = pwForm.elements, err = m => { $('#pwErr').textContent = m; };
  const curPw = f.curPw.value, newPw = f.newPw.value, confirmPw = f.confirmPw.value;
  if (newPw.length < 6) return err('Mật khẩu mới cần ít nhất 6 ký tự.');
  if (newPw !== confirmPw) return err('Mật khẩu mới nhập lại không khớp.');
  if (curPw === newPw) return err('Mật khẩu mới phải khác mật khẩu hiện tại.');
  err('');
  const btn = pwForm.querySelector('button[type=submit]'); btn.disabled = true;
  try {
    await changePassword(curPw, newPw);
    pwForm.reset();
    pwDlg.close();
    toast('Đã đổi mật khẩu thành công.');
    writeLog({ action: 'password_change', targetName: session.displayName || session.username, branchId: session.branchId, detail: 'Đổi mật khẩu đăng nhập' });
  } catch (x) {
    if (['auth/wrong-password', 'auth/invalid-credential'].includes(x.code)) err('Mật khẩu hiện tại không đúng.');
    else if (x.code === 'auth/too-many-requests') err('Thử sai quá nhiều lần. Vui lòng đợi ít phút.');
    else err('Không đổi được mật khẩu: ' + (x.code || x.message));
  }
  btn.disabled = false;
});

$('#staffBody').addEventListener('toggle', e => {
  const pop = e.target;
  if (!pop.matches('.act-menu')) return;
  const trig = pop.previousElementSibling;
  if (trig) trig.setAttribute('aria-expanded', String(e.newState === 'open'));
}, true);

$('#staffBody').addEventListener('click', async e => {
  const pop = e.target.closest('.act-menu');
  if (pop && e.target.closest('[data-edit-user],[data-toggle],[data-del-user]')) pop.hidePopover?.();

  const editBtn = e.target.closest('[data-edit-user]');
  if (editBtn) {
    const uid = editBtn.closest('tr').dataset.uid, u = staffMap.get(uid);
    if (!u) return;
    const f = editForm.elements;
    f.uid.value = uid;
    f.displayName.value = u.displayName || '';
    f.phone.value = u.phone || '';
    f.dob.value = u.dob || '';
    f.note.value = u.note || '';
    $('#euMeta').textContent = `@${u.username} · ${ROLES[u.role] || ''} · ${BRANCHES[u.branchId] || '—'}`;
    $('#euErr').textContent = '';
    editDlg.showModal();
    return;
  }

  const delBtn = e.target.closest('[data-del-user]');
  if (delBtn) {
    const uid = delBtn.closest('tr').dataset.uid, u = staffMap.get(uid);
    if (!u || u.role === 'owner') return;
    delUid = uid;
    $('#delUserName').textContent = u.displayName || `@${u.username}`;
    const rows = [
      ['Tên đăng nhập', `@${u.username || ''}`],
      ['Vai trò', ROLES[u.role] || u.role || '—'],
      ['Chi nhánh', BRANCHES[u.branchId] || '—'],
      ['Số điện thoại', u.phone || '—']
    ];
    $('#delUserInfo').innerHTML = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
    delUserDlg.showModal();
    return;
  }

  const b = e.target.closest('[data-toggle]'); if (!b) return;
  const uid = b.closest('tr').dataset.uid, on = JSON.parse($('#staffBody').dataset.list).find(x => x[0] === uid)[1];
  const u = staffMap.get(uid);
  try {
    await updateUser(uid, { active: !on });
    writeLog({ action: 'staff_status', targetName: u?.displayName || u?.username || uid, branchId: u?.branchId || '', detail: `${!on ? 'Mở khóa' : 'Khóa'} tài khoản @${u?.username || uid}` });
  } catch { toast('Không đổi được trạng thái.', 'err'); }
});

editForm.addEventListener('submit', async e => {
  e.preventDefault();
  const f = editForm.elements, err = m => { $('#euErr').textContent = m; };
  const uid = f.uid.value, u = staffMap.get(uid);
  const displayName = f.displayName.value.trim() || u?.username || '';
  const phone = f.phone.value.trim(), dob = f.dob.value, note = f.note.value.trim();
  const msg = validateProfile(phone, dob);
  if (msg) return err(msg);
  err('');
  const btn = editForm.querySelector('button[type=submit]'); btn.disabled = true;
  try {
    await updateUser(uid, { displayName, phone, dob, note, updatedAt: new Date().toISOString() });
    editDlg.close();
    toast('Đã cập nhật thông tin tài khoản.');
    writeLog({ action: 'profile_update', targetName: displayName, targetPhone: phone, branchId: u?.branchId || '', detail: `Chủ cập nhật thông tin cho @${u?.username || uid}` });
  } catch { err('Không cập nhật được. Kiểm tra mạng hoặc quyền.'); }
  btn.disabled = false;
});

$('#btnDelUserOk').addEventListener('click', async () => {
  if (!delUid) return;
  const u = staffMap.get(delUid);
  const btn = $('#btnDelUserOk'); btn.disabled = true;
  try {
    await removeUser(delUid);
    delUserDlg.close();
    toast('Đã xóa tài khoản.');
    writeLog({ action: 'staff_delete', targetName: u?.displayName || u?.username || delUid, targetPhone: u?.phone || '', branchId: u?.branchId || '', detail: `Xóa tài khoản @${u?.username || delUid} (${ROLES[u?.role] || u?.role || ''})` });
    delUid = null;
  } catch { toast('Không xóa được tài khoản. Kiểm tra quyền Firestore.', 'err'); }
  btn.disabled = false;
});

$('#staffBody').addEventListener('change', async e => {
  const uid = e.target.closest('tr')?.dataset.uid;
  const u = staffMap.get(uid);
  if (!uid || !u) return;
  if (e.target.matches('[data-branch]')) {
    const nextBranch = e.target.value;
    try {
      await updateUser(uid, { branchId: nextBranch });
      toast('Đã đổi chi nhánh.');
      writeLog({ action: 'staff_branch', targetName: u?.displayName || u?.username || uid, branchId: nextBranch, detail: `Đổi chi nhánh tài khoản @${u?.username || uid} sang ${BRANCHES[nextBranch]}` });
    } catch { toast('Không đổi được chi nhánh.', 'err'); }
  } else if (e.target.matches('[data-role]')) {
    const nextRole = e.target.value;
    try {
      await updateUser(uid, { role: nextRole });
      toast('Đã đổi vai trò.');
      writeLog({ action: 'staff_role', targetName: u?.displayName || u?.username || uid, branchId: u?.branchId || '', detail: `Đổi vai trò tài khoản @${u?.username || uid} sang ${ROLES[nextRole] || nextRole}` });
    } catch { toast('Không đổi được vai trò.', 'err'); }
  }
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
    form.reset(); createDlg.close(); toast('Đã tạo tài khoản.');
    writeLog({ action: 'staff_create', targetName: displayName, branchId, detail: `Tạo tài khoản @${username} (${ROLES[role]})` });
  } catch (x) { err(x.code === 'auth/email-already-in-use' ? 'Tên đăng nhập đã tồn tại.' : 'Không tạo được tài khoản: ' + (x.code || x.message)); }
  btn.disabled = false;
});
