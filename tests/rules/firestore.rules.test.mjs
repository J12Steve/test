import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { before, after, beforeEach } from 'node:test';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc } from 'firebase/firestore';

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
