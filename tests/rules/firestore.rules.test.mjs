import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { before, after, beforeEach } from 'node:test';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, writeBatch } from 'firebase/firestore';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rules = readFileSync(resolve(__dirname, '../../firestore.rules'), 'utf8');

let testEnv;

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'tichdiem-rules-test',
    firestore: {
      rules,
      host: process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] || '127.0.0.1',
      port: Number(process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] || 8080)
    }
  });
});

after(async () => {
  if (testEnv) await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users/u_admin'), { username: 'admin', role: 'admin', branchId: 'cn1', active: true });
    await setDoc(doc(db, 'users/u_gm'), { username: 'gm', role: 'general_manager', branchId: 'cn1', active: true });
    await setDoc(doc(db, 'users/u_bm1'), { username: 'bm1', role: 'branch_manager', branchId: 'cn1', active: true });
    await setDoc(doc(db, 'users/u_cash1'), { username: 'cash1', role: 'cashier', branchId: 'cn1', active: true });
    await setDoc(doc(db, 'users/u_emp1'), { username: 'emp1', role: 'employee', branchId: 'cn1', active: true });
    await setDoc(doc(db, 'users/u_cskh1'), { username: 'cskh1', role: 'cskh', branchId: 'cn1', active: true });
    await setDoc(doc(db, 'users/u_acc'), { username: 'acc', role: 'accountant', branchId: 'cn1', active: true });

    await setDoc(doc(db, 'members/m_cn1'), {
      id: 'm_cn1', kidName: 'Bé An', gender: 'Nam', cardCode: 'SA-111111',
      dadName: 'Bố A', momName: 'Mẹ B', phone: '0901111111', dob: '2020-01-01',
      status: 'active', points: 10, availablePoints: 10, pendingPoints: 0,
      pointLots: [], branchId: 'cn1', updatedAt: '2026-12-13T00:00:00Z'
    });
    await setDoc(doc(db, 'members/m_cn2'), {
      id: 'm_cn2', kidName: 'Bé Bình', status: 'active', points: 5,
      availablePoints: 5, pendingPoints: 0, branchId: 'cn2'
    });

    await setDoc(doc(db, 'members/m_legacy'), {
      id: 'm_legacy', kidName: 'Bé Cũ', cardCode: 'SA-000001', phone: '0902222222',
      points: 10, branchId: 'cn1'
    });
    await setDoc(doc(db, 'members/m_locked'), {
      id: 'm_locked', kidName: 'Bé Khóa', status: 'locked', points: 10, availablePoints: 10,
      pendingPoints: 0, pointLots: [], branchId: 'cn1'
    });
    await setDoc(doc(db, 'point_requests/req_done'), {
      id: 'req_done', type: 'manual_add', branchId: 'cn1', memberId: 'm_cn1',
      delta: 1, reason: 'Đã duyệt', status: 'approved', createdByUid: 'u_cash1', reviewedByUid: 'u_gm'
    });
    await setDoc(doc(db, 'point_requests/req_camp'), {
      id: 'req_camp', type: 'campaign_create', branchId: 'cn1',
      reason: 'Chiến dịch', status: 'pending', createdByUid: 'u_cskh1'
    });
    await setDoc(doc(db, 'point_requests/req_cn2'), {
      id: 'req_cn2', type: 'manual_add', branchId: 'cn2', memberId: 'm_cn2',
      delta: 1, reason: 'CN2', status: 'pending', createdByUid: 'u_gm'
    });
    await setDoc(doc(db, 'point_requests/req_add'), {
      id: 'req_add', type: 'manual_add', branchId: 'cn1', memberId: 'm_cn1',
      delta: 2, reason: 'Cộng điểm', status: 'pending', createdByUid: 'u_cash1'
    });
    await setDoc(doc(db, 'point_requests/req_rule'), {
      id: 'req_rule', type: 'rule_change', branchId: 'cn1',
      reason: 'Sửa quy tắc', status: 'pending', createdByUid: 'u_cskh1'
    });
    await setDoc(doc(db, 'point_requests/req_lock'), {
      id: 'req_lock', type: 'member_lock', branchId: 'cn1', memberId: 'm_cn1',
      reason: 'Khóa thẻ', status: 'pending', createdByUid: 'u_cskh1', payload: { nextStatus: 'locked' }
    });

    await setDoc(doc(db, 'point_transactions/tx_redeem1'), {
      id: 'tx_redeem1', memberId: 'm_cn1', branchId: 'cn1',
      type: 'redeem', delta: -5, status: 'completed', actorUid: 'u_cash1'
    });
  });
});

test('cashier tăng points bị từ chối; giảm points khi đổi quà được phép', async () => {
  const db = testEnv.authenticatedContext('u_cash1').firestore();
  await assertFails(updateDoc(doc(db, 'members/m_cn1'), {
    points: 15, availablePoints: 15, pointLots: [], updatedAt: '2026-12-13T01:00:00Z'
  }));
  await assertSucceeds(updateDoc(doc(db, 'members/m_cn1'), {
    points: 5, availablePoints: 5, pointLots: [], updatedAt: '2026-12-13T01:00:00Z'
  }));
});

test('cashier đổi status hoặc pendingPoints bị từ chối', async () => {
  const db = testEnv.authenticatedContext('u_cash1').firestore();
  await assertFails(updateDoc(doc(db, 'members/m_cn1'), { status: 'locked', updatedAt: '2026-12-13T01:00:00Z' }));
  await assertFails(updateDoc(doc(db, 'members/m_cn1'), { pendingPoints: 5, points: 9, updatedAt: '2026-12-13T01:00:00Z' }));
});

test('cskh sửa hồ sơ được phép; sửa trường điểm bị từ chối', async () => {
  const db = testEnv.authenticatedContext('u_cskh1').firestore();
  await assertSucceeds(updateDoc(doc(db, 'members/m_cn1'), {
    kidName: 'Bé An Mới', updatedAt: '2026-12-13T01:00:00Z'
  }));
  await assertFails(updateDoc(doc(db, 'members/m_cn1'), {
    points: 20, updatedAt: '2026-12-13T01:00:00Z'
  }));
});

test('accountant ghi vào members, point_transactions, point_requests đều bị từ chối', async () => {
  const db = testEnv.authenticatedContext('u_acc').firestore();
  await assertFails(setDoc(doc(db, 'members/m_acc'), { id: 'm_acc', kidName: 'X', points: 0, branchId: 'cn1' }));
  await assertFails(updateDoc(doc(db, 'members/m_cn1'), { kidName: 'X' }));
  await assertFails(setDoc(doc(db, 'point_transactions/tx_acc'), { id: 'tx_acc', branchId: 'cn1', actorUid: 'u_acc', delta: 1 }));
  await assertFails(setDoc(doc(db, 'point_requests/req_acc'), { id: 'req_acc', branchId: 'cn1', createdByUid: 'u_acc', status: 'pending' }));
});

test('Người tạo yêu cầu tự duyệt bị từ chối; branch_manager duyệt rule_change bị từ chối', async () => {
  const cashDb = testEnv.authenticatedContext('u_cash1').firestore();
  await assertFails(updateDoc(doc(cashDb, 'point_requests/req_add'), {
    status: 'approved', reviewedByUid: 'u_cash1', reviewedByName: 'Cash1', reviewedAt: '2026-12-13T01:00:00Z', reviewNote: ''
  }));

  const bmDb = testEnv.authenticatedContext('u_bm1').firestore();
  await assertFails(updateDoc(doc(bmDb, 'point_requests/req_rule'), {
    status: 'approved', reviewedByUid: 'u_bm1', reviewedByName: 'BM1', reviewedAt: '2026-12-13T01:00:00Z', reviewNote: ''
  }));
  // Nhưng branch_manager duyệt manual_add cùng chi nhánh được phép
  await assertSucceeds(updateDoc(doc(bmDb, 'point_requests/req_add'), {
    status: 'approved', reviewedByUid: 'u_bm1', reviewedByName: 'BM1', reviewedAt: '2026-12-13T01:00:00Z', reviewNote: ''
  }));
});

test('Sửa delta giao dịch đã có hoặc xóa giao dịch bị từ chối', async () => {
  const bmDb = testEnv.authenticatedContext('u_bm1').firestore();
  await assertFails(updateDoc(doc(bmDb, 'point_transactions/tx_redeem1'), { delta: -1 }));
  await assertFails(deleteDoc(doc(bmDb, 'point_transactions/tx_redeem1')));
  // Nhưng đổi status thành cancelled thì được phép
  await assertSucceeds(updateDoc(doc(bmDb, 'point_transactions/tx_redeem1'), { status: 'cancelled' }));
});

test('Ghi chéo chi nhánh bởi vai trò theo chi nhánh bị từ chối', async () => {
  const bmDb = testEnv.authenticatedContext('u_bm1').firestore();
  await assertFails(updateDoc(doc(bmDb, 'members/m_cn2'), { kidName: 'Hack CN2', updatedAt: '2026-12-13T01:00:00Z' }));
  await assertFails(setDoc(doc(bmDb, 'logs/log_cn2'), { actorUid: 'u_bm1', branchId: 'cn2', action: 'test' }));
});

test('branch_manager không được tạo/sửa tài khoản users (P-20)', async () => {
  const bmDb = testEnv.authenticatedContext('u_bm1').firestore();
  await assertFails(setDoc(doc(bmDb, 'users/u_new'), { username: 'new', role: 'cashier', branchId: 'cn1', active: true }));
});

test('Các luồng hợp lệ vẫn chạy: tạo thành viên (points 0), gửi yêu cầu, GM duyệt khóa thẻ', async () => {
  const cashDb = testEnv.authenticatedContext('u_cash1').firestore();
  await assertSucceeds(setDoc(doc(cashDb, 'members/m_new'), {
    id: 'm_new', kidName: 'Bé Mới', points: 0, branchId: 'cn1'
  }));
  await assertFails(setDoc(doc(cashDb, 'members/m_bad'), {
    id: 'm_bad', kidName: 'Bé Gian Lận', points: 50, branchId: 'cn1'
  }));
  await assertSucceeds(setDoc(doc(cashDb, 'point_requests/req_new'), {
    id: 'req_new', type: 'manual_add', branchId: 'cn1', memberId: 'm_new',
    delta: 1, reason: 'Tích điểm', status: 'pending', createdByUid: 'u_cash1'
  }));

  const gmDb = testEnv.authenticatedContext('u_gm').firestore();
  await assertSucceeds(updateDoc(doc(gmDb, 'point_requests/req_lock'), {
    status: 'approved', reviewedByUid: 'u_gm', reviewedByName: 'GM', reviewedAt: '2026-12-13T01:00:00Z', reviewNote: ''
  }));
  await assertSucceeds(getDoc(doc(gmDb, 'members/m_cn1')));
});

// ===================== BỔ SUNG: các ca còn thiếu =====================

test('Thành viên cũ thiếu status/pendingPoints: cashier đổi quà (giảm điểm) vẫn được phép', async () => {
  const db = testEnv.authenticatedContext('u_cash1').firestore();
  // App luôn ghi kèm pendingPoints (giá trị 0) dù thành viên cũ chưa có trường này
  await assertSucceeds(updateDoc(doc(db, 'members/m_legacy'), {
    points: 5, availablePoints: 5, pendingPoints: 0, pointLots: [], updatedAt: '2026-12-13T01:00:00Z'
  }));
});

test('Thành viên cũ: cashier đổi pendingPoints sang giá trị khác 0 bị từ chối', async () => {
  const db = testEnv.authenticatedContext('u_cash1').firestore();
  await assertFails(updateDoc(doc(db, 'members/m_legacy'), {
    points: 5, availablePoints: 5, pendingPoints: 7, pointLots: [], updatedAt: '2026-12-13T01:00:00Z'
  }));
});

test('Thẻ đang locked: cashier giảm điểm bị chặn; branch_manager dùng trường điểm được', async () => {
  const cashDb = testEnv.authenticatedContext('u_cash1').firestore();
  await assertFails(updateDoc(doc(cashDb, 'members/m_locked'), {
    points: 5, availablePoints: 5, pointLots: [], updatedAt: '2026-12-13T01:00:00Z'
  }));
  const bmDb = testEnv.authenticatedContext('u_bm1').firestore();
  await assertSucceeds(updateDoc(doc(bmDb, 'members/m_locked'), {
    points: 12, availablePoints: 12, updatedAt: '2026-12-13T01:00:00Z'
  }));
});

test('branch_manager không tự đổi status thẻ; GM và admin được', async () => {
  const bmDb = testEnv.authenticatedContext('u_bm1').firestore();
  await assertFails(updateDoc(doc(bmDb, 'members/m_cn1'), { status: 'locked', updatedAt: '2026-12-13T01:00:00Z' }));
  const gmDb = testEnv.authenticatedContext('u_gm').firestore();
  await assertSucceeds(updateDoc(doc(gmDb, 'members/m_cn1'), { status: 'locked', updatedAt: '2026-12-13T01:00:00Z' }));
  const adminDb = testEnv.authenticatedContext('u_admin').firestore();
  await assertSucceeds(updateDoc(doc(adminDb, 'members/m_locked'), { status: 'active', updatedAt: '2026-12-13T01:00:00Z' }));
});

test('Tạo thành viên mang sẵn điểm/trạng thái lạ bị chặn (trừ admin/GM)', async () => {
  const db = testEnv.authenticatedContext('u_cash1').firestore();
  const base = { kidName: 'Bé Gian', branchId: 'cn1', points: 0 };
  await assertFails(setDoc(doc(db, 'members/m_x1'), { id: 'm_x1', ...base, pendingPoints: 100 }));
  await assertFails(setDoc(doc(db, 'members/m_x2'), { id: 'm_x2', ...base, availablePoints: 50 }));
  await assertFails(setDoc(doc(db, 'members/m_x3'), { id: 'm_x3', ...base, pointLots: [{ remaining: 99 }] }));
  await assertFails(setDoc(doc(db, 'members/m_x4'), { id: 'm_x4', ...base, status: 'locked' }));
  // Đối chứng: đúng như app tạo thành viên
  await assertSucceeds(setDoc(doc(db, 'members/m_ok'), {
    id: 'm_ok', ...base, status: 'active', availablePoints: 0, pendingPoints: 0
  }));
  const adminDb = testEnv.authenticatedContext('u_admin').firestore();
  await assertSucceeds(setDoc(doc(adminDb, 'members/m_import'), { id: 'm_import', kidName: 'Nhập Excel', branchId: 'cn1', points: 50 }));
});

test('point_transactions: giả actorUid bị chặn; cashier chỉ tạo redeem/expire với delta âm', async () => {
  const db = testEnv.authenticatedContext('u_cash1').firestore();
  const tx = { branchId: 'cn1', memberId: 'm_cn1', status: 'completed' };
  await assertFails(setDoc(doc(db, 'point_transactions/t1'), { ...tx, id: 't1', actorUid: 'u_gm', type: 'redeem', delta: -5 }));
  await assertFails(setDoc(doc(db, 'point_transactions/t2'), { ...tx, id: 't2', actorUid: 'u_cash1', type: 'earn_manual', delta: 50 }));
  await assertFails(setDoc(doc(db, 'point_transactions/t3'), { ...tx, id: 't3', actorUid: 'u_cash1', type: 'redeem', delta: 5 }));
  await assertFails(setDoc(doc(db, 'point_transactions/t4'), { ...tx, id: 't4', actorUid: 'u_cash1', type: 'redeem', delta: -5, status: 'cancelled' }));
  await assertSucceeds(setDoc(doc(db, 'point_transactions/t5'), { ...tx, id: 't5', actorUid: 'u_cash1', type: 'redeem', delta: -5 }));
  const bmDb = testEnv.authenticatedContext('u_bm1').firestore();
  await assertSucceeds(setDoc(doc(bmDb, 'point_transactions/t6'), { ...tx, id: 't6', actorUid: 'u_bm1', type: 'earn_manual', delta: 2 }));
});

test('point_requests: sửa delta/memberId khi duyệt bị chặn; giả reviewedByUid bị chặn', async () => {
  const bmDb = testEnv.authenticatedContext('u_bm1').firestore();
  await assertFails(updateDoc(doc(bmDb, 'point_requests/req_add'), { status: 'approved', reviewedByUid: 'u_bm1', reviewedByName: 'X', reviewedAt: '2026-12-13T01:00:00Z', reviewNote: '', delta: 999 }));
  await assertFails(updateDoc(doc(bmDb, 'point_requests/req_add'), { status: 'approved', reviewedByUid: 'u_bm1', reviewedByName: 'X', reviewedAt: '2026-12-13T01:00:00Z', reviewNote: '', memberId: 'm_legacy' }));
  await assertFails(updateDoc(doc(bmDb, 'point_requests/req_add'), { status: 'approved', reviewedByUid: 'u_gm', reviewedByName: 'X', reviewedAt: '2026-12-13T01:00:00Z', reviewNote: '' }));
  await assertSucceeds(updateDoc(doc(bmDb, 'point_requests/req_add'), { status: 'approved', reviewedByUid: 'u_bm1', reviewedByName: 'X', reviewedAt: '2026-12-13T01:00:00Z', reviewNote: '' }));
});

test('point_requests: duyệt lần hai yêu cầu đã approved bị chặn', async () => {
  const gmDb = testEnv.authenticatedContext('u_gm').firestore();
  await assertFails(updateDoc(doc(gmDb, 'point_requests/req_done'), { status: 'approved', reviewedByUid: 'u_gm', reviewedByName: 'X', reviewedAt: '2026-12-13T01:00:00Z', reviewNote: '' }));
});

test('point_requests: branch_manager không duyệt member_lock/campaign_create; GM duyệt được', async () => {
  const bmDb = testEnv.authenticatedContext('u_bm1').firestore();
  await assertFails(updateDoc(doc(bmDb, 'point_requests/req_lock'), { status: 'approved', reviewedByUid: 'u_bm1', reviewedByName: 'X', reviewedAt: '2026-12-13T01:00:00Z', reviewNote: '' }));
  await assertFails(updateDoc(doc(bmDb, 'point_requests/req_camp'), { status: 'approved', reviewedByUid: 'u_bm1', reviewedByName: 'X', reviewedAt: '2026-12-13T01:00:00Z', reviewNote: '' }));
  const gmDb = testEnv.authenticatedContext('u_gm').firestore();
  await assertSucceeds(updateDoc(doc(gmDb, 'point_requests/req_camp'), { status: 'approved', reviewedByUid: 'u_gm', reviewedByName: 'X', reviewedAt: '2026-12-13T01:00:00Z', reviewNote: '' }));
  await assertSucceeds(updateDoc(doc(gmDb, 'point_requests/req_rule'), { status: 'approved', reviewedByUid: 'u_gm', reviewedByName: 'X', reviewedAt: '2026-12-13T01:00:00Z', reviewNote: '' }));
});

test('cashier và cskh không có quyền duyệt yêu cầu', async () => {
  const cskhDb = testEnv.authenticatedContext('u_cskh1').firestore();
  await assertFails(updateDoc(doc(cskhDb, 'point_requests/req_add'), { status: 'approved', reviewedByUid: 'u_cskh1', reviewedByName: 'X', reviewedAt: '2026-12-13T01:00:00Z', reviewNote: '' }));
  const gmDb = testEnv.authenticatedContext('u_gm').firestore();
  await assertSucceeds(updateDoc(doc(gmDb, 'point_requests/req_add'), { status: 'approved', reviewedByUid: 'u_gm', reviewedByName: 'X', reviewedAt: '2026-12-13T01:00:00Z', reviewNote: '' }));
});

test('Chéo chi nhánh: cashier/cskh cn1 không đọc hay sửa dữ liệu cn2; GM đọc được', async () => {
  const cashDb = testEnv.authenticatedContext('u_cash1').firestore();
  await assertFails(getDoc(doc(cashDb, 'members/m_cn2')));
  await assertFails(updateDoc(doc(cashDb, 'members/m_cn2'), { points: 1, availablePoints: 1, pointLots: [], updatedAt: '2026-12-13T01:00:00Z' }));
  await assertFails(getDoc(doc(cashDb, 'point_requests/req_cn2')));
  await assertSucceeds(getDoc(doc(cashDb, 'members/m_cn1')));
  const cskhDb = testEnv.authenticatedContext('u_cskh1').firestore();
  await assertFails(updateDoc(doc(cskhDb, 'members/m_cn2'), { kidName: 'Hack', updatedAt: '2026-12-13T01:00:00Z' }));
  const gmDb = testEnv.authenticatedContext('u_gm').firestore();
  await assertSucceeds(getDoc(doc(gmDb, 'members/m_cn2')));
});

test('users: cashier tự đổi role/active bị chặn, tự đổi displayName được; branch_manager sửa active người khác bị chặn', async () => {
  const cashDb = testEnv.authenticatedContext('u_cash1').firestore();
  await assertFails(updateDoc(doc(cashDb, 'users/u_cash1'), { role: 'admin' }));
  await assertFails(updateDoc(doc(cashDb, 'users/u_cash1'), { active: true, branchId: 'cn2' }));
  await assertSucceeds(updateDoc(doc(cashDb, 'users/u_cash1'), { displayName: 'Thu Ngân Một', updatedAt: '2026-12-13T01:00:00Z' }));
  const bmDb = testEnv.authenticatedContext('u_bm1').firestore();
  await assertFails(updateDoc(doc(bmDb, 'users/u_cash1'), { active: false }));
  const adminDb = testEnv.authenticatedContext('u_admin').firestore();
  await assertSucceeds(updateDoc(doc(adminDb, 'users/u_cash1'), { active: false }));
});

test('settings: chỉ admin/GM được ghi; mọi người đã đăng nhập đọc được', async () => {
  const bmDb = testEnv.authenticatedContext('u_bm1').firestore();
  await assertFails(setDoc(doc(bmDb, 'settings/rules'), { maxPoints: 1 }));
  const cashDb = testEnv.authenticatedContext('u_cash1').firestore();
  await assertFails(setDoc(doc(cashDb, 'settings/rules'), { maxPoints: 1 }));
  const gmDb = testEnv.authenticatedContext('u_gm').firestore();
  await assertSucceeds(setDoc(doc(gmDb, 'settings/rules'), { maxPoints: 10 }));
  await assertSucceeds(getDoc(doc(cashDb, 'settings/rules')));
});

test('Xóa thành viên: chỉ admin/GM', async () => {
  const bmDb = testEnv.authenticatedContext('u_bm1').firestore();
  await assertFails(deleteDoc(doc(bmDb, 'members/m_cn1')));
  const cashDb = testEnv.authenticatedContext('u_cash1').firestore();
  await assertFails(deleteDoc(doc(cashDb, 'members/m_cn1')));
  const gmDb = testEnv.authenticatedContext('u_gm').firestore();
  await assertSucceeds(deleteDoc(doc(gmDb, 'members/m_cn1')));
});

test('logs: log hợp lệ ghi được; giả actorUid bị chặn; sửa/xóa log bị chặn', async () => {
  const cashDb = testEnv.authenticatedContext('u_cash1').firestore();
  await assertSucceeds(setDoc(doc(cashDb, 'logs/log_ok'), { id: 'log_ok', actorUid: 'u_cash1', branchId: 'cn1', action: 'login' }));
  await assertFails(setDoc(doc(cashDb, 'logs/log_fake'), { id: 'log_fake', actorUid: 'u_gm', branchId: 'cn1', action: 'login' }));
  await assertFails(updateDoc(doc(cashDb, 'logs/log_ok'), { action: 'sửa' }));
  await assertFails(deleteDoc(doc(cashDb, 'logs/log_ok')));
});
function addPoints(db, txId, n, { memberId = 'm_cn1', from = 10, txDelta = n } = {}) {
  const b = writeBatch(db);
  b.update(doc(db, `members/${memberId}`), { points: from + n, availablePoints: from + n, pointLots: [], lastTxId: txId, updatedAt: '2026-12-14T00:00:00Z' });
  b.set(doc(db, `point_transactions/${txId}`), { id: txId, memberId, branchId: 'cn1', type: 'earn_manual', delta: txDelta, status: 'completed', actorUid: 'u_cash1' });
  return b.commit();
}

test('cashier cộng tối đa 3 điểm kèm giao dịch', async () => {
  const db = testEnv.authenticatedContext('u_cash1').firestore();
  await assertFails(addPoints(db, 'a4', 4));
  await assertFails(addPoints(db, 'aLech', 3, { txDelta: 1 }));
  await assertFails(addPoints(db, 'aKhoa', 1, { memberId: 'm_locked' }));
  await assertSucceeds(addPoints(db, 'a3', 3));
  await assertFails(addPoints(db, 'a3', 1, { from: 13 }));
});

test('cashier không tạo được giao dịch cộng điểm khống (không đổi thẻ)', async () => {
  const db = testEnv.authenticatedContext('u_cash1').firestore();
  await assertFails(setDoc(doc(db, 'point_transactions/khong'), { id: 'khong', memberId: 'm_cn1', branchId: 'cn1', type: 'earn_manual', delta: 1, status: 'completed', actorUid: 'u_cash1' }));
});

test('nhân viên: đăng ký thẻ và gửi yêu cầu cộng điểm; không tự đổi điểm', async () => {
  const db = testEnv.authenticatedContext('u_emp1').firestore();
  await assertSucceeds(setDoc(doc(db, 'members/m_emp'), { id: 'm_emp', kidName: 'Bé Mới', branchId: 'cn1', points: 0 }));
  const req = { branchId: 'cn1', memberId: 'm_cn1', delta: 1, status: 'pending', createdByUid: 'u_emp1' };
  await assertSucceeds(setDoc(doc(db, 'point_requests/r_add'), { ...req, type: 'manual_add' }));
  await assertFails(setDoc(doc(db, 'point_requests/r_ref'), { ...req, type: 'refund' }));
  await assertSucceeds(setDoc(doc(db, 'point_requests/r_sub'), { ...req, type: 'adjust', delta: -1 }));
  await assertFails(setDoc(doc(db, 'point_requests/r_up'), { ...req, type: 'adjust' }));
  await assertFails(setDoc(doc(db, 'point_requests/r_neg'), { ...req, type: 'manual_add', delta: -1 }));
  await assertFails(updateDoc(doc(db, 'members/m_cn1'), { points: 9, availablePoints: 9 }));
  await assertFails(updateDoc(doc(db, 'members/m_cn1'), { points: 11, availablePoints: 11 }));
});

test('nhân viên gửi yêu cầu đổi quà; quản lý duyệt được', async () => {
  const db = testEnv.authenticatedContext('u_emp1').firestore();
  const req = { branchId: 'cn1', memberId: 'm_cn1', type: 'redeem', status: 'pending', createdByUid: 'u_emp1' };
  await assertFails(setDoc(doc(db, 'point_requests/r_sai'), { ...req, delta: 10 }));
  await assertSucceeds(setDoc(doc(db, 'point_requests/r_doi'), { ...req, delta: -10 }));
  const bm = testEnv.authenticatedContext('u_bm1').firestore();
  await assertSucceeds(updateDoc(doc(bm, 'point_requests/r_doi'), { status: 'approved', reviewedByUid: 'u_bm1' }));
});
