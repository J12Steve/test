import { saveMember, removeMember } from './db.js';
import { currentBranch, isOwner } from './auth.js';
import { $, esc, age, ageMonths, isBirthday, toast } from './utils.js';
import { tichdiem, trudiem } from './points.js';
import { writeLog } from './audit.js';
import { shopSettings } from './settings.js';

export let members = [];
let q = '', delId = null, pendingData = null, pendingOld = null;
const dlg = $('#dlgMember'), cmDlg = $('#dlgConfirmMember'), form = $('#memberForm'), del = $('#dlgDelete');

function renderInfoList(el, d, showPoints = false) {
  const rows = [
    ['Tên bé', d.kidName || '—'],
    ['Bố', d.dadName || '—'],
    ['Mẹ', d.momName || '—'],
    ['Số điện thoại', d.phone || '—'],
    ['Ngày sinh', d.dob ? d.dob.split('-').reverse().join('/') : '—']
  ];
  if (showPoints) rows.push(['Điểm hiện tại', `${d.points || 0}/${shopSettings.maxPoints || 10}`]);
  el.innerHTML = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
}

export function setMembers(l) { members = l; render(); }
export function setQuery(v) { q = v.trim().toLowerCase(); render(); }

export function render() {
  const list = members.filter(m => (m.kidName || '').toLowerCase().includes(q) || (m.phone || '').includes(q));
  $('#empty').hidden = list.length > 0;
  $('#grid').innerHTML = list.map(m => {
    const b = isBirthday(m.dob), p = m.points || 0, max = shopSettings.maxPoints || 10;
    return `<article class="card${b ? ' bday' : ''}" data-id="${esc(m.id)}">
      <div class="card-head">
        <div><h3>${esc(m.kidName)}${b ? ' 🎂' : ''}</h3><p class="muted">${b ? 'Sinh nhật hôm nay' : esc(age(m.dob) || 'Chưa có ngày sinh')}</p></div>
        <div class="row"><button class="link" data-act="edit">Sửa</button>${isOwner() ? '<button class="link danger" data-act="del">Xóa</button>' : ''}</div>
      </div>
      <p class="muted small card-parents">Bố: ${esc(m.dadName || '—')}<br>Mẹ: ${esc(m.momName || '—')}</p>
      <div class="dots">${Array.from({ length: max }, (_, i) => `<button class="dot${i < p ? ' on' : ''}" data-act="pt" aria-label="Tích điểm cho ${esc(m.kidName)}"></button>`).join('')}</div>
      <div class="card-foot"><span>${esc(m.phone || '—')}</span><strong class="${p >= max ? 'full' : ''}">${p}/${max}</strong></div>
    </article>`;
  }).join('');
}

$('#grid').addEventListener('click', e => {
  const btn = e.target.closest('[data-act]'); if (!btn) return;
  const id = btn.closest('.card').dataset.id, m = members.find(x => x.id === id); if (!m) return;
  if (btn.dataset.act === 'pt') e.shiftKey ? trudiem(id, m.kidName) : tichdiem(id, m.kidName);
  if (btn.dataset.act === 'edit') openForm(id);
  if (btn.dataset.act === 'del') {
    delId = id;
    $('#delName').textContent = m.kidName;
    renderInfoList($('#delInfo'), m, true);
    del.showModal();
  }
});

function syncPt(val) {
  const max = shopSettings.maxPoints || 10;
  const n = Math.min(max, Math.max(0, parseInt(val, 10) || 0));
  form.elements.points.max = max;
  form.elements.points.value = n;
  $('#ptVal').textContent = `${n}/${max}`;
}
form.elements.points.addEventListener('input', e => syncPt(e.target.value));
$('#btnPtMinus').addEventListener('click', () => syncPt(Number(form.elements.points.value) - 1));
$('#btnPtPlus').addEventListener('click', () => syncPt(Number(form.elements.points.value) + 1));

export function openForm(id = null) {
  form.reset(); $('#mErr').textContent = '';
  const m = id ? members.find(x => x.id === id) : null;
  $('#mTitle').textContent = m ? 'Sửa thông tin' : 'Thêm thành viên';
  $('#fPointsWrap').hidden = !m;
  const f = form.elements;
  f.mid.value = m ? m.id : '';
  if (m) { f.kid.value = m.kidName === m.phone ? '' : m.kidName; f.dad.value = m.dadName || ''; f.mom.value = m.momName || ''; f.phone.value = m.phone || ''; f.dob.value = m.dob || ''; }
  syncPt(m ? m.points || 0 : 0);
  dlg.showModal();
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  const fd = new FormData(form), v = k => (fd.get(k) || '').toString().trim(), err = m => { $('#mErr').textContent = m; };
  const mid = v('mid'), kid = v('kid'), dad = v('dad'), mom = v('mom'), phone = v('phone'), dob = v('dob');
  if (!(kid || dad || mom || phone || dob)) return err('Nhập ít nhất một thông tin của bé.');
  if (kid && kid.length < 2) return err('Tên bé cần ít nhất 2 ký tự.');
  if (phone && !/^0\d{9}$/.test(phone)) return err('Số điện thoại cần đúng 10 số và bắt đầu bằng 0.');
  if (dob && new Date(dob) > new Date()) return err('Ngày sinh không thể ở tương lai.');
  if (phone && members.some(m => m.phone === phone && m.id !== mid)) return err('Số điện thoại này đã có thẻ ở chi nhánh này.');
  const name = kid || phone;
  if (!name) return err('Cần tên bé hoặc số điện thoại.');
  const freeMonths = shopSettings.freeAgeMonths ?? 12;
  if (!mid && dob && freeMonths > 0 && ageMonths(dob) < freeMonths) { dlg.close(); return toast(`Bé ${name} dưới ${freeMonths} tháng: miễn phí vé, chưa cần tạo thẻ.`); }
  const old = members.find(m => m.id === mid);
  const max = shopSettings.maxPoints || 10;
  const pts = old ? Math.min(max, Math.max(0, parseInt(v('points'), 10) || 0)) : 0;
  pendingOld = old ? { kidName: old.kidName || '', dadName: old.dadName || '', momName: old.momName || '', phone: old.phone || '', dob: old.dob || '', points: old.points || 0 } : null;
  pendingData = { id: mid || String(Date.now()), kidName: name, dadName: dad, momName: mom, phone, dob,
    points: pts, branchId: old ? old.branchId : currentBranch(), updatedAt: new Date().toISOString() };
  $('#cmTitle').textContent = mid ? 'Xác nhận cập nhật thành viên' : 'Xác nhận thêm thành viên';
  $('#cmErr').textContent = '';
  renderInfoList($('#cmInfo'), pendingData, !!old);
  dlg.close();
  cmDlg.showModal();
});

$('#btnCmBack').addEventListener('click', () => {
  cmDlg.close();
  dlg.showModal();
});

$('#btnCmOk').addEventListener('click', async () => {
  if (!pendingData) return;
  const btn = $('#btnCmOk');
  btn.disabled = true;
  $('#cmErr').textContent = '';
  try {
    const saved = { ...pendingData, updatedAt: new Date().toISOString() };
    await saveMember(saved);
    if (pendingOld) {
      const after = { kidName: saved.kidName || '', dadName: saved.dadName || '', momName: saved.momName || '', phone: saved.phone || '', dob: saved.dob || '', points: saved.points || 0 };
      writeLog({ action: 'member_edit', targetName: saved.kidName, targetPhone: saved.phone, branchId: saved.branchId, detail: 'Cập nhật thông tin thẻ thành viên', before: pendingOld, after });
    } else {
      writeLog({ action: 'member_add', targetName: saved.kidName, targetPhone: saved.phone, branchId: saved.branchId, detail: `Thêm thẻ mới (${saved.points || 0}/${shopSettings.maxPoints || 10} điểm)` });
    }
    pendingData = null;
    pendingOld = null;
    cmDlg.close();
    toast('Đã lưu thành viên.');
  } catch {
    $('#cmErr').textContent = 'Không lưu được. Kiểm tra mạng hoặc quyền.';
  }
  btn.disabled = false;
});

$('#btnDelOk').addEventListener('click', async () => {
  const target = members.find(m => m.id === delId);
  try {
    await removeMember(delId);
    del.close();
    toast('Đã xóa thành viên.');
    if (target) {
      writeLog({ action: 'member_delete', targetName: target.kidName, targetPhone: target.phone, branchId: target.branchId, detail: `Xóa thẻ (${target.points || 0}/${shopSettings.maxPoints || 10} điểm)` });
    }
  }
  catch { toast('Không xóa được thành viên.', 'err'); }
});
document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
