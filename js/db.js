import { db } from './firebase-config.js';
import {
  collection, doc, onSnapshot, setDoc, updateDoc, deleteDoc, getDocs,
  query, where, writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const M = 'members', U = 'users';
const chunk = (a, n = 400) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

export function watchMembers(branchId, ok, err) {
  return onSnapshot(query(collection(db, M), where('branchId', '==', branchId)), s =>
    ok(s.docs.map(d => d.data()).sort((a, b) => (a.kidName || '').localeCompare(b.kidName || '', 'vi'))), err);
}
export const saveMember = m => setDoc(doc(db, M, m.id), m);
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

// Chủ: gắn CN1 cho dữ liệu cũ chưa có branchId
export async function migrateLegacy() {
  const all = await getDocs(collection(db, M));
  const legacy = all.docs.filter(d => !d.data().branchId);
  for (const part of chunk(legacy)) { const b = writeBatch(db); part.forEach(d => b.update(d.ref, { branchId: 'cn1' })); await b.commit(); }
  return legacy.length;
}

export function watchUsers(role, branchId, ok, err) {
  const q = role === 'owner' ? collection(db, U) : query(collection(db, U), where('branchId', '==', branchId));
  return onSnapshot(q, s => ok(s.docs.map(d => ({ uid: d.id, ...d.data() }))), err);
}
export const updateUser = (uid, patch) => updateDoc(doc(db, U, uid), patch);
export const removeUser = uid => deleteDoc(doc(db, U, uid));
