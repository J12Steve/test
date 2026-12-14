import { watchRequests, watchTransactions } from './db.js';
import { session, currentBranch, isGlobalViewer, can, canApprove, canDirect, mustRequest } from './auth.js';
import { $, esc, toast, fmtDateTime, BRANCHES } from './utils.js';
import { reviewPointRequest, submitRequest, applyPointChange } from './points.js';

let unsubReq = null, unsubTx = null;
let reqs = [], txs = [];

const REQ_LABELS = {
  manual_add: 'Cộng điểm thủ công',
  refund: 'Hoàn điểm',
  adjust: 'Điều chỉnh điểm',
  cancel_redeem: 'Hủy lệnh đổi quà/vé',
  redeem: 'Đổi quà/vé',
  member_lock: 'Khóa / Mở khóa thẻ',
  rule_change: 'Sửa quy tắc điểm',
  campaign_create: 'Tạo chiến dịch nhân điểm'
};

const REQ_PERM_APPROVE = {
  manual_add: 'P-07',
  refund: 'P-09',
  adjust: 'P-13',
  cancel_redeem: 'P-09',
  redeem: 'P-13',
  member_lock: 'P-04',
  rule_change: 'P-15',
  campaign_create: 'P-16'
};

const STATUS_BADGE = {
  pending: '<span class="badge warn">Chờ duyệt</span>',
  approved: '<span class="badge ok">Đã duyệt</span>',
  rejected: '<span class="badge danger">Từ chối</span>'
};

export function startRequests(onTxUpdate) {
  stopRequests();
  const branch = isGlobalViewer() ? (session.view || 'all') : currentBranch();
  unsubReq = watchRequests(branch, list => {
    reqs = list;
    renderRequests();
  }, () => {});
  unsubTx = watchTransactions(branch, list => {
    txs = list;
    renderRedemptions();
    if (onTxUpdate) onTxUpdate(list);
  }, () => {});
}

export function stopRequests() {
  if (unsubReq) { unsubReq(); unsubReq = null; }
  if (unsubTx) { unsubTx(); unsubTx = null; }
  reqs = [];
  txs = [];
}

function renderRequests() {
  const body = $('#reqBody');
  if (!body) return;
  const statusFilter = $('#reqStatusFilter')?.value || 'pending';
  const list = reqs.filter(r => statusFilter === 'all' || r.status === statusFilter);
  const pendingCount = reqs.filter(r => r.status === 'pending').length;
  const badge = $('#reqPendingBadge');
  if (badge) {
    badge.textContent = pendingCount;
    badge.hidden = pendingCount === 0;
  }

  body.innerHTML = list.length ? list.map(r => {
    const pCode = REQ_PERM_APPROVE[r.type] || 'P-13';
    const hasApprovePerm = canApprove(pCode);
    const isSelf = r.createdByUid === session.uid;
    const ptsText = r.delta ? `${r.delta > 0 ? '+' : ''}${r.delta} đ` : (r.pendingDelta ? `+${r.pendingDelta} đ (chờ)` : '—');
    const target = r.memberName ? `${r.memberName}${r.memberPhone ? ` (${r.memberPhone})` : ''}` : 'Hệ thống';

    let actions = '—';
    if (r.status === 'pending' && hasApprovePerm) {
      if (isSelf) {
        actions = '<span class="muted small">Không tự duyệt</span>';
      } else {
        actions = `<div class="row">
          <button type="button" class="btn sm" data-req-ok="${esc(r.id)}">Duyệt</button>
          <button type="button" class="btn sm ghost danger" data-req-no="${esc(r.id)}">Từ chối</button>
        </div>`;
      }
    } else if (r.reviewedByName) {
      actions = `<span class="muted small">${esc(r.reviewedByName)}</span>`;
    }

    return `<tr>
      <td>${esc(fmtDateTime(r.createdAt))}</td>
      <td>${esc(REQ_LABELS[r.type] || r.type)}</td>
      <td>${esc(target)}<div class="muted small">${esc(BRANCHES[r.branchId] || '')}</div></td>
      <td><strong>${esc(ptsText)}</strong></td>
      <td><div>${esc(r.reason)}</div>${r.evidence ? `<div class="muted small">Bằng chứng: ${esc(r.evidence)}</div>` : ''}</td>
      <td>${esc(r.createdByName || '—')}</td>
      <td>${STATUS_BADGE[r.status] || esc(r.status)}</td>
      <td>${actions}</td>
    </tr>`;
  }).join('') : '<tr><td colspan="8" class="muted">Không có yêu cầu nào.</td></tr>';
}

function renderRedemptions() {
  const body = $('#redeemBody');
  if (!body) return;
  const list = txs.filter(t => t.type === 'redeem').slice(0, 60);
  const canCancel = can('P-11', ['T', 'YC']);

  body.innerHTML = list.length ? list.map(t => {
    const cancelled = t.status === 'cancelled';
    const act = (!cancelled && canCancel)
      ? `<button type="button" class="btn sm ghost danger" data-cancel-tx="${esc(t.id)}">${mustRequest('P-11') ? 'Yêu cầu hủy' : 'Hủy lệnh'}</button>`
      : (cancelled ? '<span class="badge danger">Đã hủy</span>' : '<span class="badge ok">Hoàn tất</span>');
    return `<tr>
      <td>${esc(fmtDateTime(t.createdAt))}</td>
      <td>${esc(t.memberName || '—')}<div class="muted small">${esc(t.memberPhone || t.cardCode || '')}</div></td>
      <td>${esc(t.rewardName || t.reason || '—')}</td>
      <td><strong>${Math.abs(t.delta)} điểm</strong></td>
      <td>${esc(t.actorName || '—')}</td>
      <td>${act}</td>
    </tr>`;
  }).join('') : '<tr><td colspan="6" class="muted">Chưa có giao dịch đổi quà/vé nào.</td></tr>';
}

export function initRequestsUI() {
  const filter = $('#reqStatusFilter');
  if (filter) filter.addEventListener('change', renderRequests);

  const reqBody = $('#reqBody');
  if (reqBody) {
    reqBody.addEventListener('click', async e => {
      const okBtn = e.target.closest('[data-req-ok]');
      const noBtn = e.target.closest('[data-req-no]');
      const id = okBtn?.dataset.reqOk || noBtn?.dataset.reqNo;
      if (!id) return;
      const req = reqs.find(x => x.id === id);
      if (!req) return;

      const approve = !!okBtn;
      const note = approve ? '' : (prompt('Nhập lý do từ chối yêu cầu:') || '');
      if (!approve && !note.trim()) return toast('Cần nhập lý do từ chối.', 'err');

      const row = (okBtn || noBtn).closest('tr');
      const rowBtns = row ? [...row.querySelectorAll('button')] : [];
      rowBtns.forEach(b => { b.disabled = true; });
      try {
        await reviewPointRequest(req, approve, note);
        toast(approve ? 'Đã phê duyệt yêu cầu.' : 'Đã từ chối yêu cầu.');
      } catch (err) {
        toast(err.message || 'Không thể xử lý yêu cầu.', 'err');
        rowBtns.forEach(b => { b.disabled = false; });
      }
    });
  }

  const redeemBody = $('#redeemBody');
  if (redeemBody) {
    redeemBody.addEventListener('click', async e => {
      const btn = e.target.closest('[data-cancel-tx]');
      if (!btn || btn.disabled) return;
      const tx = txs.find(x => x.id === btn.dataset.cancelTx);
      if (!tx) return;
      const reason = prompt(`Nhập lý do hủy lệnh đổi "${tx.rewardName || 'quà/vé'}" cho ${tx.memberName}:`);
      if (!reason || !reason.trim()) return toast('Bắt buộc nhập lý do.', 'err');

      btn.disabled = true;
      try {
        if (canDirect('P-11')) {
          await applyPointChange({
            memberId: tx.memberId,
            delta: Math.abs(tx.delta),
            txType: 'cancel_redeem',
            reason: reason.trim(),
            rewardName: tx.rewardName || '',
            logAction: 'redeem_cancel',
            cancelTxId: tx.id
          });
          toast('Đã hủy lệnh đổi điểm và hoàn điểm cho khách.');
        } else {
          await submitRequest({
            type: 'cancel_redeem',
            branchId: tx.branchId,
            member: { id: tx.memberId, kidName: tx.memberName, phone: tx.memberPhone, cardCode: tx.cardCode, branchId: tx.branchId },
            delta: Math.abs(tx.delta),
            reason: reason.trim(),
            payload: { txId: tx.id, rewardName: tx.rewardName || '' }
          });
          toast('Đã gửi yêu cầu hủy lệnh đổi điểm để Quản lý duyệt.');
        }
      } catch (err) {
        toast(err.message || 'Không thể hủy lệnh đổi điểm.', 'err');
        btn.disabled = false;
      }
    });
  }
}
