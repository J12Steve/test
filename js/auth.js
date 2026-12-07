import { firebaseConfig, auth, db } from './firebase-config.js';
import { signInWithEmailAndPassword, signOut, onAuthStateChanged, createUserWithEmailAndPassword, getAuth, EmailAuthProvider, reauthenticateWithCredential, updatePassword }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { initializeApp, deleteApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { doc, getDoc, setDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { emailOf } from './utils.js';

// session: uid, username, displayName, role, branchId, view (chi nhánh đang xem)
export const session = {};
export const isOwner = () => session.role === 'owner';
export const canManage = () => session.role === 'owner' || session.role === 'manager';
export const currentBranch = () => (isOwner() ? session.view : session.branchId);

export const login = (u, p) => signInWithEmailAndPassword(auth, emailOf(u), p);
export const logout = () => signOut(auth);

export function watchAuth(cb) {
  onAuthStateChanged(auth, async user => {
    for (const k in session) delete session[k];
    if (!user) return cb(null);
    try {
      const snap = await getDoc(doc(db, 'users', user.uid));
      const d = snap.exists() ? snap.data() : null;
      if (!d || d.active === false) {
        await signOut(auth);
        return cb(null, 'Tài khoản chưa được cấp quyền hoặc đã bị khóa.');
      }
      Object.assign(session, d, { uid: user.uid, view: d.branchId || 'cn1' });
      cb(session);
    } catch (e) {
      await signOut(auth);
      cb(null, 'Không đọc được quyền tài khoản: ' + (e.code || e.message));
    }
  });
}

// Đổi mật khẩu sau khi xác thực lại bằng mật khẩu hiện tại
export async function changePassword(currentPassword, newPassword) {
  const user = auth.currentUser;
  if (!user || !user.email) throw new Error('Chưa đăng nhập.');
  const cred = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, cred);
  await updatePassword(user, newPassword);
}

// Tạo tài khoản bằng app phụ để không bị đăng xuất khỏi tài khoản đang dùng
export async function createAccount({ username, password, displayName, role, branchId }) {
  const sec = initializeApp(firebaseConfig, 'sec' + Date.now());
  try {
    const sa = getAuth(sec);
    const cred = await createUserWithEmailAndPassword(sa, emailOf(username), password);
    await signOut(sa);
    await setDoc(doc(db, 'users', cred.user.uid), {
      username: username.trim().toLowerCase(), displayName, role, branchId, active: true
    });
  } finally { await deleteApp(sec); }
}
