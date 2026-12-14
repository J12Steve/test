import { $, toast, BRANCHES } from './utils.js';
import { myRole, currentBranch } from './auth.js';
import { members } from './members.js';
import { wipeBranchData } from './db.js';
import { writeLog } from './audit.js';

const PHRASE = 'XOA TAT CA';

/** Nút xóa toàn bộ dữ liệu chi nhánh (chỉ Quản trị hệ thống). */
export function initWipe() {
  const dlg = $('#dlgWipe');
  const btn = $('#btnWipe');
  if (!dlg || !btn) return;
  const input = $('#wipeInput');
  const okBtn = $('#btnWipeOk');
  const errEl = $('#wipeErr');

  const sync = () => { okBtn.disabled = input.value.trim().toUpperCase() !== PHRASE; };
  input.addEventListener('input', sync);

  btn.onclick = () => {
    if (myRole() !== 'admin') return toast('Chỉ Quản trị hệ thống mới được xóa dữ liệu.', 'err');
    const name = BRANCHES[currentBranch()] || currentBranch();
    $('#wipeSummary').textContent = 'Chi nhánh: ' + name + '. Sẽ xóa ' + members.length + ' thành viên (kèm điểm) và toàn bộ yêu cầu phê duyệt của chi nhánh này.';
    input.value = '';
    errEl.textContent = '';
    sync();
    dlg.showModal();
    input.focus();
  };

  okBtn.onclick = async () => {
    if (okBtn.disabled) return;
    const branchId = currentBranch();
    okBtn.disabled = true;
    errEl.textContent = '';
    try {
      if (members.length) $('#btnExport').click(); // tự tải bản sao lưu Excel trước khi xóa
      await writeLog({ action: 'data_wipe', branchId, detail: 'Bắt đầu xóa toàn bộ dữ liệu chi nhánh (' + members.length + ' thành viên)' });
      const out = await wipeBranchData(branchId);
      await writeLog({ action: 'data_wipe', branchId, detail: 'Đã xóa ' + out.members + ' thành viên và ' + out.requests + ' yêu cầu' });
      dlg.close();
      toast('Đã xóa ' + out.members + ' thành viên và ' + out.requests + ' yêu cầu.');
    } catch {
      errEl.textContent = 'Không xóa được hết. Kiểm tra quyền hoặc mạng rồi thử lại.';
      sync();
    }
  };
}
