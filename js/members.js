import { saveMember, removeMember, updateMember } from './db.js';
import { currentBranch, can, canDirect, mustRequest, isOwner, myRole } from './auth.js';
import { $, esc, age, ageMonths, isBirthday, toast, genCardCode, fmtDateTime, fmtDate, CASHIER_MAX_ADD } from './utils.js';
import { applyPointChange, submitRequest, redeemReward, activatePendingPoints, getExpiringSoonPoints, processExpiredPoints } from './points.js';
import { writeLog } from './audit.js';
import { shopSettings } from './settings.js';

export let members = [];
let rewardsList = [];
let campaignsList = [];
let txList = [];
let q = '', delId = null, pendingData = null, pendingOld = null;
const expiredChecked = new Set();

const dlg = $('#dlgMember'), cmDlg = $('#dlgConfirmMember'), form = $('#memberForm'), del = $('#dlgDelete');
const detailDlg = $('#dlgMemberDetail'), ptActionDlg = $('#dlgPointAction'), redeemDlg = $('#dlgRedeem');

export function setMembers(l) {
  members = l;
  render();
  // Kiểm tra hạn dùng điểm tự động (BR-08) mỗi thành viên 1 lần
  for (const m of l) {
    if (!expiredChecked.has(m.id) && Array.isArray(m.pointLots) && m.pointLots.some(x => x.status === 'active' && x.remaining > 0 && x.expiresAt && new Date(x.expiresAt).getTime() <= Date.now())) {
      expiredChecked.add(m.id);
      processExpiredPoints(m).catch(() => {});
    }
  }
}
export function setMemberContext({ rewards, campaigns, transactions }) {
  if (rewards) rewardsList = rewards;
  if (campaigns) campaignsList = campaigns;
  if (transactions) txList = transactions;
}
export function setQuery(v) { q = v.trim().toLowerCase(); render(); }

function renderInfoList(el, d, showPoints = false) {
  const rows = [
    ['Mã thẻ / QR', d.cardCode || '—'],
    ['Tên bé', d.kidName || '—'],
    ['Giới tính', d.gender || '—'],
    ['Bố', d.dadName || '—'],
    ['Mẹ', d.momName || '—'],
    ['Số điện thoại', d.phone || '—'],
    ['Ngày sinh', fmtDate(d.dob)],
    ['Trạng thái', d.status === 'locked' ? 'Đã khóa' : 'Đang hoạt động']
  ];
  if (showPoints) {
    rows.push(['Điểm khả dụng', `${d.points || 0} điểm`]);
    if (d.pendingPoints) rows.push(['Điểm chờ kích hoạt', `${d.pendingPoints} điểm`]);
  }
  el.innerHTML = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
}

export function render() {
  const list = members.filter(m =>
    (m.kidName || '').toLowerCase().includes(q)
    || (m.phone || '').toLowerCase().includes(q)
    || (m.cardCode || '').toLowerCase().includes(q)
  );
  $('#empty').hidden = list.length > 0;
  const canEdit = can('P-03', ['S']);
  const canAddPts = can('P-06', ['T', 'YC']);
  const canRedeem = can('P-10', ['T', 'YC']);
  const canAdjust = can('P-12', ['T', 'YC']) || can('P-08', ['T', 'YC']);
  const max = shopSettings.maxPoints || 10;

  $('#grid').innerHTML = list.map(m => {
    const b = isBirthday(m.dob);
    const p = Number(m.points || 0);
    const pending = Number(m.pendingPoints || 0);
    const locked = m.status === 'locked';
    const soon = getExpiringSoonPoints(m);
    const cardCode = m.cardCode || m.id;

    return `<article class="card${b ? ' bday' : ''}${locked ? ' is-locked' : ''}" data-id="${esc(m.id)}">
      <div class="card-head">
        <div>
          <h3>${esc(m.kidName)}${b ? ' 🎂' : ''}${locked ? ' <span class="badge-lock">Đã khóa</span>' : ''}</h3>
          <p class="muted">${b ? 'Sinh nhật hôm nay' : esc(age(m.dob) || 'Chưa có ngày sinh')}${m.gender ? ` · ${esc(m.gender)}` : ''}</p>
        </div>
        <div class="row">
          <button type="button" class="link" data-act="detail">Chi tiết</button>
          ${canEdit ? '<button type="button" class="link" data-act="edit">Sửa</button>' : ''}
          ${isOwner() ? '<button type="button" class="link danger" data-act="del">Xóa</button>' : ''}
        </div>
      </div>
      <p class="muted small card-parents">
        Mã thẻ: <strong>${esc(cardCode)}</strong> · SĐT: ${esc(m.phone || '—')}<br>
        Bố: ${esc(m.dadName || '—')} · Mẹ: ${esc(m.momName || '—')}
      </p>
      <div class="pt-summary">
        <div class="pt-pill"><span>Khả dụng</span><strong>${p}</strong></div>
        ${pending > 0 ? `<div class="pt-pill pending"><span>Chờ kích hoạt</span><strong>+${pending}</strong></div>` : ''}
        ${soon > 0 ? `<div class="pt-pill warn"><span>Sắp hết hạn</span><strong>${soon}</strong></div>` : ''}
      </div>
      <div class="dots" aria-hidden="true">${Array.from({ length: max }, (_, i) => `<span class="dot${i < p ? ' on' : ''}"></span>`).join('')}</div>
      <div class="card-actions">
        ${canAddPts ? `<button type="button" class="btn sm" data-act="add_pt" ${locked ? 'disabled' : ''}>+ Cộng điểm</button>` : ''}
        ${canRedeem ? `<button type="button" class="btn sm ghost" data-act="redeem" ${locked || p <= 0 ? 'disabled' : ''}>Đổi quà/vé</button>` : ''}
        ${canAdjust ? `<button type="button" class="btn sm ghost" data-act="adjust">${myRole() === 'employee' ? 'Trừ điểm' : 'Điều chỉnh / Hoàn'}</button>` : ''}
      </div>
    </article>`;
  }).join('');
}

$('#grid').addEventListener('click', e => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const id = btn.closest('.card').dataset.id;
  const m = members.find(x => x.id === id);
  if (!m) return;
  const act = btn.dataset.act;
  if (act === 'detail') openMemberDetail(m);
  else if (act === 'edit') openForm(id);
  else if (act === 'add_pt') openPointActionModal(m, 'manual_add');
  else if (act === 'adjust') openPointActionModal(m, myRole() === 'employee' ? 'adjust_sub' : 'adjust');
  else if (act === 'redeem') openRedeemModal(m);
  else if (act === 'del') {
    delId = id;
    $('#delName').textContent = m.kidName;
    renderInfoList($('#delInfo'), m, true);
    del.showModal();
  }
});

// Chi tiết thành viên + QR + Lịch sử giao dịch + Khóa/Mở khóa (FR-02, FR-03, P-04, BR-02)
function openMemberDetail(m) {
  const locked = m.status === 'locked';
  const code = m.cardCode || m.id;
  $('#mdTitle').textContent = `${m.kidName} (${code})`;
  renderInfoList($('#mdInfo'), m, true);

  const qrBox = $('#mdQrBox');
  qrBox.innerHTML = '';
  if (window.QRCode) {
    new window.QRCode(qrBox, { text: code, width: 112, height: 112, colorDark: '#1f2328', colorLight: '#ffffff' });
  } else {
    qrBox.textContent = code;
  }

  const pending = Number(m.pendingPoints || 0);
  const actBtn = $('#btnActivatePending');
  if (actBtn) {
    actBtn.hidden = !(pending > 0 && canDirect('P-07'));
    actBtn.onclick = async () => {
      try {
        await activatePendingPoints(m.id, pending, 'Quản lý kích hoạt điểm chờ khuyến mãi');
        toast(`Đã kích hoạt ${pending} điểm cho ${m.kidName}.`);
        detailDlg.close();
      } catch (err) {
        toast(err.message || 'Không kích hoạt được.', 'err');
      }
    };
  }

  const lockBtn = $('#btnToggleMemberLock');
  if (lockBtn) {
    const canLock = can('P-04', ['S', 'D', 'YC']);
    lockBtn.hidden = !canLock;
    lockBtn.textContent = locked ? (mustRequest('P-04') ? 'Yêu cầu mở khóa thẻ' : 'Mở khóa thẻ') : (mustRequest('P-04') ? 'Yêu cầu khóa thẻ' : 'Khóa thẻ');
    lockBtn.onclick = async () => {
      const nextStatus = locked ? 'active' : 'locked';
      const reason = prompt(`Nhập lý do ${locked ? 'mở khóa' : 'khóa'} thẻ thành viên ${m.kidName}:`);
      if (!reason || !reason.trim()) return toast('Cần nhập lý do.', 'err');
      try {
        if (canDirect('P-04')) {
          await updateMember(m.id, { status: nextStatus, updatedAt: new Date().toISOString() });
          await writeLog({
            action: 'member_lock',
            targetName: m.kidName,
            targetPhone: m.phone,
            branchId: m.branchId,
            detail: `${nextStatus === 'locked' ? 'Khóa' : 'Mở khóa'} thẻ: ${reason.trim()}`
          });
          toast(`Đã ${nextStatus === 'locked' ? 'khóa' : 'mở khóa'} thẻ thành viên.`);
        } else {
          await submitRequest({
            type: 'member_lock',
            member: m,
            reason: reason.trim(),
            payload: { nextStatus }
          });
          toast('Đã gửi yêu cầu khóa/mở khóa thẻ để Quản lý duyệt.');
        }
        detailDlg.close();
      } catch (err) {
        toast(err.message || 'Thao tác thất bại.', 'err');
      }
    };
  }

  // Lịch sử giao dịch của thành viên (FR-02)
  const mTxs = txList.filter(t => t.memberId === m.id).slice(0, 30);
  $('#mdTxBody').innerHTML = mTxs.length ? mTxs.map(t => `<tr>
    <td>${esc(fmtDateTime(t.createdAt))}</td>
    <td>${esc(t.type)}</td>
    <td><strong class="${t.delta >= 0 ? 'tx-pos' : 'tx-neg'}">${t.delta > 0 ? '+' : ''}${t.delta}</strong></td>
    <td>${esc(t.afterPoints)}</td>
    <td>${esc(t.reason || t.rewardName || '—')}</td>
  </tr>`).join('') : '<tr><td colspan="5" class="muted">Chưa có giao dịch nào.</td></tr>';

  detailDlg.showModal();
}

// Chia số điểm cộng thành phần dùng ngay và phần chờ kích hoạt theo chiến dịch
function splitByCampaign(qty, campaignId) {
  const camp = campaignsList.find(c => c.id === campaignId);
  const bonus = camp && camp.multiplier > 1 ? qty * (camp.multiplier - 1) : 0;
  return camp?.pendingActivation ? { delta: qty, pendingDelta: bonus } : { delta: qty + bonus, pendingDelta: 0 };
}

// Thu ngân cộng quá mức cho phép (hoặc có điểm chờ) thì phải gửi duyệt
const overCashierLimit = (delta, pendingDelta) => myRole() === 'cashier' && (delta > CASHIER_MAX_ADD || pendingDelta !== 0);

// Modal Cộng điểm thủ công / Hoàn điểm / Điều chỉnh điểm (FR-05, FR-06, FR-09, BR-03, BR-04)
function openPointActionModal(m, defaultType = 'manual_add') {
  const f = $('#pointActionForm');
  f.reset();
  $('#paErr').textContent = '';
  f.elements.memberId.value = m.id;
  $('#paMemberInfo').textContent = `${m.kidName} (${m.cardCode || m.id}) · Khả dụng: ${m.points || 0} điểm`;

  const typeSel = f.elements.actionType;
  typeSel.innerHTML = '';
  if (can('P-06', ['T', 'YC'])) typeSel.add(new Option('Cộng điểm thủ công', 'manual_add'));
  if (can('P-08', ['T', 'YC'])) typeSel.add(new Option('Hoàn điểm hủy vé / sai sót', 'refund'));
  if (can('P-12', ['T', 'YC'])) {
    if (myRole() !== 'employee') typeSel.add(new Option('Điều chỉnh cộng điểm', 'adjust_add'));
    typeSel.add(new Option('Điều chỉnh trừ điểm', 'adjust_sub'));
  }
  if ([...typeSel.options].some(o => o.value === defaultType)) typeSel.value = defaultType;

  // Chiến dịch nhân điểm đang hoạt động (FR-14)
  const nowStr = new Date().toISOString().slice(0, 10);
  const activeCamps = campaignsList.filter(c =>
    c.active && (c.branchId === 'all' || c.branchId === m.branchId)
    && (!c.startDate || c.startDate <= nowStr) && (!c.endDate || c.endDate >= nowStr)
  );
  const campSel = f.elements.campaignId;
  campSel.innerHTML = '<option value="">Không áp dụng chiến dịch</option>' +
    activeCamps.map(c => `<option value="${esc(c.id)}">${esc(c.name)} (x${c.multiplier}${c.pendingActivation ? ' · Chờ kích hoạt' : ''})</option>`).join('');

  const updateModeHint = () => {
    const val = typeSel.value;
    const permCode = val === 'manual_add' ? 'P-06' : val === 'refund' ? 'P-08' : 'P-12';
    const { delta, pendingDelta } = splitByCampaign(parseInt(f.elements.delta.value, 10) || 0, campSel.value);
    const isReq = mustRequest(permCode) || (val === 'manual_add' && overCashierLimit(delta, pendingDelta));
    const needsReason = val === 'refund' || val === 'adjust_sub';
    f.reason.required = needsReason;
    $('#paReasonLabel').textContent = needsReason ? 'Lý do (bắt buộc khi trừ / hoàn điểm)' : 'Lý do (không bắt buộc khi cộng điểm)';
    $('#paCampWrap').hidden = val !== 'manual_add' || activeCamps.length === 0;
    $('#paSubmitBtn').textContent = isReq ? 'Gửi yêu cầu duyệt' : 'Thực hiện ngay';
  };
  typeSel.onchange = updateModeHint;
  campSel.onchange = updateModeHint;
  f.elements.delta.oninput = updateModeHint;
  updateModeHint();

  ptActionDlg.showModal();
}

$('#pointActionForm').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target.elements;
  const errEl = $('#paErr');
  errEl.textContent = '';
  const m = members.find(x => x.id === f.memberId.value);
  if (!m) return;

  const actionType = f.actionType.value;
  const qty = parseInt(f.delta.value, 10);
  const rawReason = f.reason.value.trim();
  const evidence = f.evidence.value.trim();
  const needsReason = actionType === 'refund' || actionType === 'adjust_sub';
  if (!qty || qty <= 0) return (errEl.textContent = 'Số điểm phải lớn hơn 0.');
  if (needsReason && !rawReason) return (errEl.textContent = 'Bắt buộc nhập lý do khi trừ hoặc hoàn điểm.');
  const reason = rawReason || (actionType === 'manual_add' ? 'Cộng điểm thủ công' : 'Điều chỉnh cộng điểm');

  let delta = qty;
  let pendingDelta = 0;
  let reqType = actionType;
  let permCode = 'P-06';

  if (actionType === 'manual_add') {
    permCode = 'P-06';
    ({ delta, pendingDelta } = splitByCampaign(qty, f.campaignId.value));
  } else if (actionType === 'refund') {
    permCode = 'P-08';
  } else if (actionType === 'adjust_add') {
    permCode = 'P-12';
    reqType = 'adjust';
  } else if (actionType === 'adjust_sub') {
    permCode = 'P-12';
    reqType = 'adjust';
    delta = -qty;
  }

  const btn = $('#paSubmitBtn');
  btn.disabled = true;
  try {
    if (mustRequest(permCode) || (actionType === 'manual_add' && overCashierLimit(delta, pendingDelta))) {
      await submitRequest({
        type: reqType,
        member: m,
        delta,
        pendingDelta,
        reason,
        evidence
      });
      toast('Đã gửi yêu cầu điểm để Quản lý phê duyệt.');
    } else {
      const txType = actionType === 'manual_add' ? 'earn_manual' : actionType === 'refund' ? 'refund' : (delta >= 0 ? 'adjust_add' : 'adjust_sub');
      const logAction = actionType === 'manual_add' ? 'point_add' : actionType === 'refund' ? 'point_refund' : 'point_adjust';
      await applyPointChange({
        memberId: m.id,
        delta,
        pendingDelta,
        txType,
        reason,
        evidence,
        logAction
      });
      toast('Đã cập nhật điểm thành công.');
    }
    ptActionDlg.close();
  } catch (err) {
    errEl.textContent = err.message || 'Không thể thực hiện.';
  }
  btn.disabled = false;
});

// Modal Đổi điểm lấy quà / vé (FR-07, P-10)
function openRedeemModal(m) {
  const f = $('#redeemForm');
  f.reset();
  $('#rdErr').textContent = '';
  f.elements.memberId.value = m.id;
  $('#rdMemberInfo').textContent = `${m.kidName} · Điểm khả dụng: ${m.points || 0}`;

  const availRewards = rewardsList.filter(r => r.active !== false && (r.branchId === 'all' || !r.branchId || r.branchId === m.branchId));
  const defaultTicket = { id: 'default_ticket', name: '1 Vé vui chơi miễn phí', pointsCost: shopSettings.maxPoints || 10 };
  const list = availRewards.length ? availRewards : [defaultTicket];

  const sel = f.elements.rewardId;
  sel.innerHTML = list.map(r => `<option value="${esc(r.id)}" data-cost="${esc(r.pointsCost)}" data-name="${esc(r.name)}">${esc(r.name)} (${r.pointsCost} điểm)</option>`).join('');
  $('#rdSubmitBtn').textContent = mustRequest('P-10') ? 'Gửi yêu cầu duyệt' : 'Xác nhận đổi';
  redeemDlg.showModal();
}

$('#redeemForm').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target.elements;
  const errEl = $('#rdErr');
  errEl.textContent = '';
  const m = members.find(x => x.id === f.memberId.value);
  if (!m) return;
  const opt = f.rewardId.selectedOptions[0];
  if (!opt) return (errEl.textContent = 'Chọn quà hoặc vé cần đổi.');
  const reward = { id: opt.value, name: opt.dataset.name, pointsCost: Number(opt.dataset.cost) };
  if ((m.points || 0) < reward.pointsCost) {
    return (errEl.textContent = `Không đủ điểm (cần ${reward.pointsCost}, hiện có ${m.points || 0}).`);
  }
  const btn = $('#rdSubmitBtn');
  btn.disabled = true;
  try {
    if (mustRequest('P-10')) {
      await submitRequest({
        type: 'redeem',
        member: m,
        delta: -reward.pointsCost,
        reason: f.note.value.trim() || `Đổi ${reward.name} (-${reward.pointsCost} điểm)`,
        payload: { rewardId: reward.id, rewardName: reward.name }
      });
      toast('Đã gửi yêu cầu đổi quà, chờ quản lý duyệt.');
    } else {
      await redeemReward(m.id, reward, f.note.value.trim());
      toast(`Đã đổi ${reward.name} cho ${m.kidName}.`);
    }
    redeemDlg.close();
  } catch (err) {
    errEl.textContent = err.message || 'Không thể đổi điểm.';
  }
  btn.disabled = false;
});

// Form Thêm / Sửa thành viên (FR-01, FR-03)
export function openForm(id = null) {
  form.reset();
  $('#mErr').textContent = '';
  const m = id ? members.find(x => x.id === id) : null;
  $('#mTitle').textContent = m ? 'Sửa thông tin thành viên' : 'Đăng ký thành viên mới';
  const f = form.elements;
  f.mid.value = m ? m.id : '';
  if (m) {
    f.kid.value = m.kidName === m.phone ? '' : (m.kidName || '');
    f.gender.value = m.gender || 'Nam';
    f.cardCode.value = m.cardCode || '';
    f.dad.value = m.dadName || '';
    f.mom.value = m.momName || '';
    f.phone.value = m.phone || '';
    f.dob.value = m.dob || '';
  } else {
    f.gender.value = 'Nam';
    f.cardCode.value = genCardCode();
  }
  dlg.showModal();
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  const fd = new FormData(form), v = k => (fd.get(k) || '').toString().trim(), err = m => { $('#mErr').textContent = m; };
  const mid = v('mid'), kid = v('kid'), gender = v('gender'), cardCode = v('cardCode') || genCardCode(), dad = v('dad'), mom = v('mom'), phone = v('phone'), dob = v('dob');
  if (!(kid || phone)) return err('Nhập tên bé hoặc số điện thoại.');
  if (kid && kid.length < 2) return err('Tên bé cần ít nhất 2 ký tự.');
  if (phone && !/^0\d{9}$/.test(phone)) return err('Số điện thoại cần đúng 10 số và bắt đầu bằng 0.');
  if (dob && new Date(dob) > new Date()) return err('Ngày sinh không thể ở tương lai.');
  if (phone && members.some(m => m.phone === phone && m.id !== mid)) return err('Số điện thoại này đã có thẻ ở chi nhánh này.');
  if (members.some(m => (m.cardCode || '').toLowerCase() === cardCode.toLowerCase() && m.id !== mid)) return err('Mã thẻ / QR này đã tồn tại.');

  const name = kid || phone;
  const freeMonths = shopSettings.freeAgeMonths ?? 12;
  if (!mid && dob && freeMonths > 0 && ageMonths(dob) < freeMonths) {
    dlg.close();
    return toast(`Bé ${name} dưới ${freeMonths} tháng: miễn phí vé, chưa cần tạo thẻ.`);
  }
  const old = members.find(m => m.id === mid);
  pendingOld = old ? { kidName: old.kidName || '', gender: old.gender || '', cardCode: old.cardCode || '', dadName: old.dadName || '', momName: old.momName || '', phone: old.phone || '', dob: old.dob || '' } : null;
  pendingData = {
    ...(old || {}),
    id: mid || String(Date.now()),
    kidName: name,
    gender,
    cardCode,
    dadName: dad,
    momName: mom,
    phone,
    dob,
    status: old?.status || 'active',
    points: old ? Number(old.points || 0) : 0,
    availablePoints: old ? Number(old.points || 0) : 0,
    pendingPoints: old ? Number(old.pendingPoints || 0) : 0,
    branchId: old ? old.branchId : currentBranch(),
    createdAt: old?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  $('#cmTitle').textContent = mid ? 'Xác nhận cập nhật thành viên' : 'Xác nhận đăng ký thành viên';
  $('#cmErr').textContent = '';
  renderInfoList($('#cmInfo'), pendingData, !!old);
  dlg.close();
  cmDlg.showModal();
});

$('#btnCmBack').addEventListener('click', () => { cmDlg.close(); dlg.showModal(); });

$('#btnCmOk').addEventListener('click', async () => {
  if (!pendingData) return;
  const btn = $('#btnCmOk');
  btn.disabled = true;
  $('#cmErr').textContent = '';
  try {
    const nowIso = new Date().toISOString();
    if (pendingOld) {
      const profilePatch = {
        kidName: pendingData.kidName,
        gender: pendingData.gender,
        cardCode: pendingData.cardCode,
        dadName: pendingData.dadName,
        momName: pendingData.momName,
        phone: pendingData.phone,
        dob: pendingData.dob,
        updatedAt: nowIso
      };
      await updateMember(pendingData.id, profilePatch);
      const after = { kidName: profilePatch.kidName, gender: profilePatch.gender, cardCode: profilePatch.cardCode, dadName: profilePatch.dadName, momName: profilePatch.momName, phone: profilePatch.phone, dob: profilePatch.dob };
      writeLog({ action: 'member_edit', targetName: profilePatch.kidName, targetPhone: profilePatch.phone, branchId: pendingData.branchId, detail: 'Cập nhật thông tin thành viên', before: pendingOld, after });
    } else {
      const created = { ...pendingData, points: 0, availablePoints: 0, pendingPoints: 0, updatedAt: nowIso };
      await saveMember(created);
      writeLog({ action: 'member_add', targetName: created.kidName, targetPhone: created.phone, branchId: created.branchId, detail: `Đăng ký thành viên mới (${created.cardCode})` });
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
      writeLog({ action: 'member_delete', targetName: target.kidName, targetPhone: target.phone, branchId: target.branchId, detail: `Xóa thẻ (${target.points || 0} điểm)` });
    }
  } catch { toast('Không xóa được thành viên.', 'err'); }
});

document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
