import { db } from './firebase-config.js';
import { doc, runTransaction } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { toast } from './utils.js';
import { writeLog } from './audit.js';
import { shopSettings, playSuccessSound } from './settings.js';

// Dùng transaction để 2 máy bấm cùng lúc không bị mất điểm.
// Đủ điểm quy định mà bấm tiếp = đổi 1 vé miễn phí và về 0.
export async function tichdiem(id, name) {
  const max = shopSettings.maxPoints || 10;
  try {
    const out = await runTransaction(db, async t => {
      const ref = doc(db, 'members', id);
      const d = (await t.get(ref)).data();
      const p = d.points || 0;
      const updatedAt = new Date().toISOString();
      if (p >= max) {
        t.update(ref, { points: 0, updatedAt });
        return { kind: 'free', p, phone: d.phone || '', branchId: d.branchId || '' };
      }
      t.update(ref, { points: p + 1, updatedAt });
      return { kind: 'add', p, phone: d.phone || '', branchId: d.branchId || '' };
    });
    playSuccessSound();
    if (out.kind === 'free') {
      toast(`Bé ${name} đủ ${max} điểm: tặng 1 vé miễn phí.`);
      writeLog({ action: 'point_free', targetName: name, targetPhone: out.phone, branchId: out.branchId, detail: `Đủ ${out.p}/${max} điểm → Đổi 1 vé miễn phí (về 0 điểm)` });
    } else {
      writeLog({ action: 'point_add', targetName: name, targetPhone: out.phone, branchId: out.branchId, detail: `Tích điểm: ${out.p}/${max} → ${out.p + 1}/${max}` });
    }
  } catch (e) { toast('Không cập nhật được điểm. Kiểm tra mạng hoặc quyền.', 'err'); }
}

// Shift + chuột trái: trừ 1 điểm khi bấm nhầm (tối thiểu 0).
export async function trudiem(id, name) {
  const max = shopSettings.maxPoints || 10;
  try {
    const out = await runTransaction(db, async t => {
      const ref = doc(db, 'members', id);
      const d = (await t.get(ref)).data();
      const p = d.points || 0;
      if (p <= 0) return { kind: 'zero', p: 0, phone: d.phone || '', branchId: d.branchId || '' };
      t.update(ref, { points: p - 1, updatedAt: new Date().toISOString() });
      return { kind: 'sub', p, phone: d.phone || '', branchId: d.branchId || '' };
    });
    if (out.kind === 'zero') return toast(`Bé ${name} đang có 0 điểm.`);
    toast(`Đã trừ 1 điểm của bé ${name} (${out.p} → ${out.p - 1}).`);
    writeLog({ action: 'point_sub', targetName: name, targetPhone: out.phone, branchId: out.branchId, detail: `Trừ điểm (sửa nhầm): ${out.p}/${max} → ${out.p - 1}/${max}` });
  } catch (e) { toast('Không cập nhật được điểm. Kiểm tra mạng hoặc quyền.', 'err'); }
}
