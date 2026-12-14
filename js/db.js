import { db } from './firebase-config.js';
import {
  collection, doc, onSnapshot, getDoc, setDoc, updateDoc, deleteDoc, getDocs,
  query, where, orderBy, limit, writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const M = 'members', U = 'users';
const chunk = (a, n = 400) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

export function watchMembers(branchId, ok, err) {
  const q = branchId === 'all'
    ? collection(db, M)
    : query(collection(db, M), where('branchId', '==', branchId));
  return onSnapshot(q, s =>
    ok(s.docs.map(d => d.data()).sort((a, b) => (a.kidName || '').localeCompare(b.kidName || '', 'vi'))), err);
}
export const saveMember = m => setDoc(doc(db, M, m.id), m);
export const updateMember = (id, patch) => updateDoc(doc(db, M, id), patch);
export const removeMember = id => deleteDoc(doc(db, M, id));

export async function batchImport(items, branchId, replace) {
  if (replace) {
    const old = await getDocs(query(collection(db, M), where('branchId', '==', branchId)));
    for (const part of chunk(old.docs)) { const b = writeBatch(db); part.forEach(d => b.delete(d.ref)); await b.commit(); }
  }
  for (const part of chunk(items)) {
    const b = writeBatch(db);
    part.forEach(m => b.set(doc(db, M, m.id), { ...m, branchId }));
    await b.commit();
  }
}

/** Xóa toàn bộ thành viên và yêu cầu phê duyệt của một chi nhánh (chỉ admin; sổ giao dịch và nhật ký được giữ). */
export async function wipeBranchData(branchId) {
  const [mem, req] = await Promise.all([
    getDocs(query(collection(db, M), where('branchId', '==', branchId))),
    getDocs(query(collection(db, 'point_requests'), where('branchId', '==', branchId)))
  ]);
  for (const part of chunk([...mem.docs, ...req.docs])) {
    const b = writeBatch(db);
    part.forEach(d => b.delete(d.ref));
    await b.commit();
  }
  return { members: mem.size, requests: req.size };
}

export async function migrateLegacy() {
  const all = await getDocs(collection(db, M));
  const legacy = all.docs.filter(d => !d.data().branchId);
  for (const part of chunk(legacy)) { const b = writeBatch(db); part.forEach(d => b.update(d.ref, { branchId: 'cn1' })); await b.commit(); }
  return legacy.length;
}

export function watchUsers(isGlobal, branchId, ok, err) {
  const q = isGlobal ? collection(db, U) : query(collection(db, U), where('branchId', '==', branchId));
  return onSnapshot(q, s => ok(s.docs.map(d => ({ uid: d.id, ...d.data() }))), err);
}
export const updateUser = (uid, patch) => updateDoc(doc(db, U, uid), patch);
export const removeUser = uid => deleteDoc(doc(db, U, uid));

// Point requests (duyệt cộng điểm, hoàn điểm, điều chỉnh, hủy đổi quà, khóa thẻ, sửa quy tắc, chiến dịch)
export function watchRequests(branchId, ok, err) {
  const q = branchId === 'all'
    ? query(collection(db, 'point_requests'), orderBy('createdAt', 'desc'), limit(200))
    : query(collection(db, 'point_requests'), where('branchId', '==', branchId), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(q, s => {
    const list = s.docs.map(d => ({ id: d.id, ...d.data() }));
    list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    ok(list);
  }, err);
}
export const saveRequest = r => setDoc(doc(db, 'point_requests', r.id), r);
export const updateRequest = (id, patch) => updateDoc(doc(db, 'point_requests', id), patch);

// Point transactions (lịch sử giao dịch điểm & báo cáo)
export function watchTransactions(branchId, ok, err) {
  const q = branchId === 'all'
    ? query(collection(db, 'point_transactions'), orderBy('createdAt', 'desc'), limit(400))
    : query(collection(db, 'point_transactions'), where('branchId', '==', branchId), orderBy('createdAt', 'desc'), limit(400));
  return onSnapshot(q, s => {
    const list = s.docs.map(d => ({ id: d.id, ...d.data() }));
    list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    ok(list);
  }, err);
}
export const saveTransaction = tx => setDoc(doc(db, 'point_transactions', tx.id), tx);
export const updateTransaction = (id, patch) => updateDoc(doc(db, 'point_transactions', id), patch);

// Rewards catalog (FR-12) - lưu trong settings/rewards để tương thích cả rule cũ & mới
export function watchRewards(ok, err) {
  return onSnapshot(doc(db, 'settings', 'rewards'), snap => {
    const list = snap.exists() && Array.isArray(snap.data().items) ? snap.data().items : [];
    list.sort((a, b) => (a.pointsCost || 0) - (b.pointsCost || 0));
    ok(list);
  }, err);
}
export async function saveReward(rw) {
  const ref = doc(db, 'settings', 'rewards');
  const snap = await getDoc(ref);
  const items = snap.exists() && Array.isArray(snap.data().items) ? [...snap.data().items] : [];
  const idx = items.findIndex(x => x.id === rw.id);
  if (idx >= 0) items[idx] = rw;
  else items.push(rw);
  return setDoc(ref, { items, updatedAt: new Date().toISOString() });
}
export async function removeReward(id) {
  const ref = doc(db, 'settings', 'rewards');
  const snap = await getDoc(ref);
  const items = snap.exists() && Array.isArray(snap.data().items) ? snap.data().items.filter(x => x.id !== id) : [];
  return setDoc(ref, { items, updatedAt: new Date().toISOString() });
}

// Campaigns (FR-14) - lưu trong settings/campaigns để tương thích cả rule cũ & mới
export function watchCampaigns(ok, err) {
  return onSnapshot(doc(db, 'settings', 'campaigns'), snap => {
    const list = snap.exists() && Array.isArray(snap.data().items) ? snap.data().items : [];
    list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    ok(list);
  }, err);
}
export async function saveCampaign(c) {
  const ref = doc(db, 'settings', 'campaigns');
  const snap = await getDoc(ref);
  const items = snap.exists() && Array.isArray(snap.data().items) ? [...snap.data().items] : [];
  const idx = items.findIndex(x => x.id === c.id);
  if (idx >= 0) items[idx] = c;
  else items.push(c);
  return setDoc(ref, { items, updatedAt: new Date().toISOString() });
}
export async function removeCampaign(id) {
  const ref = doc(db, 'settings', 'campaigns');
  const snap = await getDoc(ref);
  const items = snap.exists() && Array.isArray(snap.data().items) ? snap.data().items.filter(x => x.id !== id) : [];
  return setDoc(ref, { items, updatedAt: new Date().toISOString() });
}
