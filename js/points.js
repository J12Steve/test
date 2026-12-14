import { db } from './firebase-config.js';
import { doc, runTransaction } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { session } from './auth.js';
import { saveRequest, saveTransaction, updateMember } from './db.js';
import { toast } from './utils.js';
import { writeLog } from './audit.js';
import { shopSettings, playSuccessSound } from './settings.js';

function makeId(prefix = 'tx') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function calcExpiresAt() {
  const days = Number(shopSettings.pointExpiryDays || 0);
  if (!days || days <= 0) return '';
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

export function getExpiringSoonPoints(member) {
  const lots = Array.isArray(member?.pointLots) ? member.pointLots : [];
  const warnDays = Number(shopSettings.expiryWarnDays || 7);
  const now = Date.now();
  const warnLimit = now + warnDays * 86400000;
  let soon = 0;
  for (const lot of lots) {
    if (lot.status === 'active' && lot.remaining > 0 && lot.expiresAt) {
      const exp = new Date(lot.expiresAt).getTime();
      if (exp > now && exp <= warnLimit) soon += lot.remaining;
    }
  }
  return soon;
}

function computeUpdatedLots(rawLots, delta, pendingDelta, txType, nowIso) {
  const lots = Array.isArray(rawLots) ? rawLots.map(x => ({ ...x })) : [];
  if (delta > 0) {
    lots.push({
      id: makeId('lot'),
      amount: delta,
      remaining: delta,
      earnedAt: nowIso,
      expiresAt: calcExpiresAt(),
      status: 'active',
      source: txType
    });
  } else if (delta < 0) {
    let toDeduct = Math.abs(delta);
    for (const lot of lots) {
      if (lot.status === 'active' && lot.remaining > 0 && toDeduct > 0) {
        const take = Math.min(lot.remaining, toDeduct);
        lot.remaining -= take;
        toDeduct -= take;
      }
    }
  }
  if (pendingDelta > 0) {
    lots.push({
      id: makeId('lot'),
      amount: pendingDelta,
      remaining: pendingDelta,
      earnedAt: nowIso,
      expiresAt: calcExpiresAt(),
      status: 'pending',
      source: txType
    });
  } else if (pendingDelta < 0) {
    let toAct = Math.abs(pendingDelta);
    for (const lot of lots) {
      if (lot.status === 'pending' && lot.remaining > 0 && toAct > 0) {
        const take = Math.min(lot.remaining, toAct);
        lot.remaining -= take;
        toAct -= take;
        if (lot.remaining === 0) lot.status = 'activated';
      }
    }
  }
  return lots.slice(-100);
}

/** Thực thi thay đổi điểm nguyên tử qua Firestore Transaction (BR-02, BR-05, BR-06) */
export async function applyPointChange({
  memberId,
  delta = 0,
  pendingDelta = 0,
  txType,
  reason = '',
  evidence = '',
  rewardId = '',
  rewardName = '',
  requestId = '',
  logAction = 'point_adjust',
  txIdOverride = '',
  cancelTxId = ''
}) {
  const nowIso = new Date().toISOString();
  const txId = txIdOverride || makeId('tx');

  const out = await runTransaction(db, async t => {
    const ref = doc(db, 'members', memberId);
    const snap = await t.get(ref);
    const origTxRef = cancelTxId ? doc(db, 'point_transactions', cancelTxId) : null;
    const origTxSnap = origTxRef ? await t.get(origTxRef) : null;

    if (!snap.exists()) throw new Error('Không tìm thấy thành viên.');
    const d = snap.data();
    if (d.status === 'locked' && txType !== 'refund' && txType !== 'cancel_redeem') {
      throw new Error('Thẻ thành viên đang bị khóa, không thể giao dịch điểm.');
    }
    if (origTxRef) {
      if (!origTxSnap.exists()) throw new Error('Không tìm thấy giao dịch đổi quà gốc.');
      if (origTxSnap.data().status === 'cancelled') throw new Error('Lệnh đổi quà này đã được hủy trước đó.');
    }

    const beforePts = Number(d.points || 0);
    const beforePending = Number(d.pendingPoints || 0);
    const afterPts = beforePts + Number(delta || 0);
    const afterPending = beforePending + Number(pendingDelta || 0);

    if (afterPts < 0 || afterPending < 0) {
      throw new Error('Điểm khả dụng không đủ (không cho phép điểm âm).');
    }

    const nextLots = computeUpdatedLots(d.pointLots, Number(delta || 0), Number(pendingDelta || 0), txType, nowIso);

    t.update(ref, {
      points: afterPts,
      availablePoints: afterPts,
      pendingPoints: afterPending,
      pointLots: nextLots,
      lastTxId: txId,
      updatedAt: nowIso
    });

    t.set(doc(db, 'point_transactions', txId), {
      id: txId,
      memberId,
      memberName: d.kidName || '',
      memberPhone: d.phone || '',
      cardCode: d.cardCode || '',
      branchId: d.branchId || '',
      type: txType,
      delta: Number(delta || 0),
      pendingDelta: Number(pendingDelta || 0),
      beforePoints: beforePts,
      afterPoints: afterPts,
      rewardId,
      rewardName,
      reason,
      evidence,
      requestId,
      status: 'completed',
      actorUid: session.uid || '',
      actorName: session.displayName || session.username || '',
      createdAt: nowIso
    });

    if (origTxRef) {
      t.update(origTxRef, { status: 'cancelled' });
    }

    return {
      memberName: d.kidName || '',
      memberPhone: d.phone || '',
      cardCode: d.cardCode || '',
      branchId: d.branchId || '',
      beforePts,
      afterPts,
      beforePending,
      afterPending
    };
  });

  writeLog({
    action: logAction,
    targetName: out.memberName,
    targetPhone: out.memberPhone,
    branchId: out.branchId,
    detail: `${reason || txType}${evidence ? ` (Bằng chứng: ${evidence})` : ''}`,
    before: { points: out.beforePts, pendingPoints: out.beforePending },
    after: { points: out.afterPts, pendingPoints: out.afterPending }
  });

  playSuccessSound();
  return { ...out, txId };
}

/** Gửi yêu cầu phê duyệt (YC) - BR-03, BR-04 */
export async function submitRequest({
  type,
  branchId,
  member = null,
  delta = 0,
  pendingDelta = 0,
  reason = '',
  evidence = '',
  payload = null
}) {
  const needsReason = Number(delta || 0) < 0 || ['refund', 'cancel_redeem', 'member_lock'].includes(type);
  if (needsReason && !reason.trim()) throw new Error('Vui lòng nhập lý do khi trừ hoặc hoàn điểm.');
  const finalReason = reason.trim() || 'Cộng điểm thủ công';
  const id = makeId('req');
  const req = {
    id,
    type,
    branchId: branchId || member?.branchId || session.branchId || 'cn1',
    memberId: member?.id || '',
    memberName: member?.kidName || '',
    memberPhone: member?.phone || '',
    cardCode: member?.cardCode || '',
    delta: Number(delta || 0),
    pendingDelta: Number(pendingDelta || 0),
    reason: finalReason,
    evidence: evidence.trim(),
    payload,
    status: 'pending',
    createdByUid: session.uid,
    createdByName: session.displayName || session.username || '',
    createdByRole: session.role || '',
    createdAt: new Date().toISOString()
  };
  await saveRequest(req);
  await writeLog({
    action: 'point_request',
    targetName: req.memberName || type,
    targetPhone: req.memberPhone,
    branchId: req.branchId,
    detail: `Gửi yêu cầu [${type}]${delta ? ` (${delta > 0 ? '+' : ''}${delta} điểm)` : ''}: ${req.reason}`
  });
  return req;
}

/** Duyệt hoặc từ chối yêu cầu (D) nguyên tử trong 1 transaction - BR-04 */
export async function reviewPointRequest(req, approve, reviewNote = '') {
  if (!req || !req.id) throw new Error('Yêu cầu không hợp lệ.');
  if (req.createdByUid === session.uid) {
    throw new Error('Người tạo yêu cầu không được tự duyệt.');
  }
  const nowIso = new Date().toISOString();
  const reviewerName = session.displayName || session.username || '';

  const logPayload = await runTransaction(db, async t => {
    const reqRef = doc(db, 'point_requests', req.id);
    const reqSnap = await t.get(reqRef);
    if (!reqSnap.exists()) throw new Error('Không tìm thấy yêu cầu.');
    const live = reqSnap.data();
    if (live.status !== 'pending') throw new Error('Yêu cầu đã được xử lý trước đó.');
    if (live.createdByUid === session.uid) {
      throw new Error('Người tạo yêu cầu không được tự duyệt.');
    }

    if (!approve) {
      t.update(reqRef, {
        status: 'rejected',
        reviewedByUid: session.uid,
        reviewedByName: reviewerName,
        reviewedAt: nowIso,
        reviewNote: reviewNote.trim()
      });
      return {
        approved: false,
        live,
        extraLog: null
      };
    }

    const isPointType = ['manual_add', 'refund', 'adjust', 'cancel_redeem', 'redeem'].includes(live.type);
    const memberRef = (isPointType || live.type === 'member_lock') && live.memberId
      ? doc(db, 'members', live.memberId) : null;
    const memberSnap = memberRef ? await t.get(memberRef) : null;

    const origTxId = live.type === 'cancel_redeem' ? live.payload?.txId : '';
    const origTxRef = origTxId ? doc(db, 'point_transactions', origTxId) : null;
    const origTxSnap = origTxRef ? await t.get(origTxRef) : null;

    const campRef = live.type === 'campaign_create' ? doc(db, 'settings', 'campaigns') : null;
    const campSnap = campRef ? await t.get(campRef) : null;

    let extraLog = null;

    if (isPointType) {
      if (!memberSnap || !memberSnap.exists()) throw new Error('Không tìm thấy thành viên.');
      const d = memberSnap.data();
      if (d.status === 'locked' && live.type !== 'refund' && live.type !== 'cancel_redeem') {
        throw new Error('Thẻ thành viên đang bị khóa, không thể giao dịch điểm.');
      }
      if (origTxRef) {
        if (!origTxSnap.exists()) throw new Error('Không tìm thấy giao dịch đổi quà gốc.');
        if (origTxSnap.data().status === 'cancelled') throw new Error('Lệnh đổi quà này đã được hủy trước đó.');
      }

      const delta = live.type === 'refund' || live.type === 'cancel_redeem'
        ? Math.abs(Number(live.delta || 0))
        : live.type === 'redeem'
          ? -Math.abs(Number(live.delta || 0))
          : Number(live.delta || 0);
      const pendingDelta = live.type === 'manual_add' ? Number(live.pendingDelta || 0) : 0;
      const txType = live.type === 'manual_add'
        ? 'earn_manual'
        : live.type === 'refund'
          ? 'refund'
          : live.type === 'cancel_redeem'
            ? 'cancel_redeem'
            : live.type === 'redeem'
            ? 'redeem'
            : (delta >= 0 ? 'adjust_add' : 'adjust_sub');

      const beforePts = Number(d.points || 0);
      const beforePending = Number(d.pendingPoints || 0);
      const afterPts = beforePts + delta;
      const afterPending = beforePending + pendingDelta;
      if (afterPts < 0 || afterPending < 0) {
        throw new Error('Điểm khả dụng không đủ (không cho phép điểm âm).');
      }

      const nextLots = computeUpdatedLots(d.pointLots, delta, pendingDelta, txType, nowIso);
      t.update(memberRef, {
        points: afterPts,
        availablePoints: afterPts,
        pendingPoints: afterPending,
        pointLots: nextLots,
        updatedAt: nowIso
      });

      const detTxId = `tx_${live.id}`;
      t.set(doc(db, 'point_transactions', detTxId), {
        id: detTxId,
        memberId: live.memberId,
        memberName: d.kidName || '',
        memberPhone: d.phone || '',
        cardCode: d.cardCode || '',
        branchId: d.branchId || '',
        type: txType,
        delta,
        pendingDelta,
        beforePoints: beforePts,
        afterPoints: afterPts,
        rewardId: live.payload?.rewardId || '',
        rewardName: live.payload?.rewardName || '',
        reason: live.reason || '',
        evidence: live.evidence || '',
        requestId: live.id,
        status: 'completed',
        actorUid: session.uid || '',
        actorName: reviewerName,
        createdAt: nowIso
      });

      if (origTxRef) {
        t.update(origTxRef, { status: 'cancelled' });
      }

      extraLog = {
        action: live.type === 'manual_add' ? 'point_add' : live.type === 'refund' ? 'point_refund' : live.type === 'cancel_redeem' ? 'redeem_cancel' : live.type === 'redeem' ? 'point_redeem' : 'point_adjust',
        targetName: d.kidName || live.memberName,
        targetPhone: d.phone || live.memberPhone,
        branchId: d.branchId || live.branchId,
        detail: `${live.reason || txType}${live.evidence ? ` (Bằng chứng: ${live.evidence})` : ''}`,
        before: { points: beforePts, pendingPoints: beforePending },
        after: { points: afterPts, pendingPoints: afterPending },
        sound: true
      };
    } else if (live.type === 'member_lock') {
      if (!memberSnap || !memberSnap.exists()) throw new Error('Không tìm thấy thành viên.');
      const nextStatus = live.payload?.nextStatus || 'locked';
      t.update(memberRef, { status: nextStatus, updatedAt: nowIso });
      extraLog = {
        action: 'member_lock',
        targetName: live.memberName,
        targetPhone: live.memberPhone,
        branchId: live.branchId,
        detail: `${nextStatus === 'locked' ? 'Khóa' : 'Mở khóa'} thẻ thành viên: ${live.reason}`
      };
    } else if (live.type === 'campaign_create' && live.payload?.campaign) {
      const items = campSnap && campSnap.exists() && Array.isArray(campSnap.data().items)
        ? [...campSnap.data().items] : [];
      const cp = { ...live.payload.campaign, active: true, approvedByUid: session.uid };
      const idx = items.findIndex(x => x.id === cp.id);
      if (idx >= 0) items[idx] = cp;
      else items.push(cp);
      t.set(campRef, { items, updatedAt: nowIso });
      extraLog = {
        action: 'campaign_create',
        targetName: cp.name,
        branchId: live.branchId,
        detail: `Duyệt chiến dịch x${cp.multiplier} điểm: ${live.reason}`
      };
    } else if (live.type === 'rule_change' && live.payload?.settings) {
      t.set(doc(db, 'settings', 'shop'), {
        ...live.payload.settings,
        updatedAt: nowIso
      }, { merge: true });
      extraLog = {
        action: 'settings_update',
        branchId: live.branchId,
        detail: `Duyệt sửa quy tắc: ${JSON.stringify(live.payload.settings).slice(0, 180)}`
      };
    }

    t.update(reqRef, {
      status: 'approved',
      reviewedByUid: session.uid,
      reviewedByName: reviewerName,
      reviewedAt: nowIso,
      reviewNote: reviewNote.trim()
    });

    return { approved: true, live, extraLog };
  });

  if (!logPayload.approved) {
    writeLog({
      action: 'point_reject',
      targetName: logPayload.live.memberName || logPayload.live.type,
      targetPhone: logPayload.live.memberPhone,
      branchId: logPayload.live.branchId,
      detail: `Từ chối yêu cầu [${logPayload.live.type}]: ${reviewNote || logPayload.live.reason}`
    });
    return;
  }

  if (logPayload.extraLog) {
    if (logPayload.extraLog.sound) playSuccessSound();
    writeLog(logPayload.extraLog);
  }
  writeLog({
    action: 'point_approve',
    targetName: logPayload.live.memberName || logPayload.live.type,
    targetPhone: logPayload.live.memberPhone,
    branchId: logPayload.live.branchId,
    detail: `Đã duyệt [${logPayload.live.type}]${reviewNote ? ` · Ghi chú: ${reviewNote}` : ''}`
  });
}

/** Đổi điểm lấy quà / vé (FR-07, P-10) */
export async function redeemReward(memberId, reward, note = '') {
  const cost = Number(reward.pointsCost || 0);
  if (cost <= 0) throw new Error('Số điểm đổi không hợp lệ.');
  return applyPointChange({
    memberId,
    delta: -cost,
    txType: 'redeem',
    reason: note || `Đổi ${reward.name} (-${cost} điểm)`,
    rewardId: reward.id || '',
    rewardName: reward.name,
    logAction: 'point_redeem'
  });
}

/** Kích hoạt điểm đang chờ (BR-02) */
export async function activatePendingPoints(memberId, amount, reason = 'Kích hoạt điểm khuyến mãi') {
  const amt = Number(amount || 0);
  if (amt <= 0) throw new Error('Số điểm kích hoạt phải lớn hơn 0.');
  return applyPointChange({
    memberId,
    delta: amt,
    pendingDelta: -amt,
    txType: 'bonus_activate',
    reason,
    logAction: 'bonus_activate'
  });
}

/** Kiểm tra và chuyển trạng thái điểm hết hạn (BR-08) */
export async function processExpiredPoints(member) {
  const lots = Array.isArray(member?.pointLots) ? member.pointLots : [];
  const now = Date.now();
  let expiredSum = 0;
  const nextLots = lots.map(lot => {
    if (lot.status === 'active' && lot.remaining > 0 && lot.expiresAt && new Date(lot.expiresAt).getTime() <= now) {
      expiredSum += lot.remaining;
      return { ...lot, status: 'expired', remaining: 0 };
    }
    return lot;
  });
  if (expiredSum <= 0) return 0;

  const beforePts = Number(member.points || 0);
  const actualDeduct = Math.min(beforePts, expiredSum);
  const afterPts = Math.max(0, beforePts - actualDeduct);
  const nowIso = new Date().toISOString();

  await updateMember(member.id, {
    points: afterPts,
    availablePoints: afterPts,
    pointLots: nextLots,
    updatedAt: nowIso
  });
  try {
    await saveTransaction({
      id: makeId('tx'),
      memberId: member.id,
      memberName: member.kidName || '',
      memberPhone: member.phone || '',
      cardCode: member.cardCode || '',
      branchId: member.branchId || '',
      type: 'expire',
      delta: -actualDeduct,
      beforePoints: beforePts,
      afterPoints: afterPts,
      reason: `Hết hạn ${actualDeduct} điểm theo quy tắc hạn dùng`,
      status: 'completed',
      actorUid: session.uid || 'system',
      actorName: session.displayName || 'Hệ thống',
      createdAt: nowIso
    });
  } catch {}
  await writeLog({
    action: 'point_expire',
    targetName: member.kidName || '',
    targetPhone: member.phone || '',
    branchId: member.branchId || '',
    detail: `Hết hạn tự động ${actualDeduct} điểm`,
    before: { points: beforePts },
    after: { points: afterPts }
  });
  return actualDeduct;
}
