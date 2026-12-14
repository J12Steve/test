// Thêm nút "Xóa toàn bộ dữ liệu chi nhánh" (chỉ Quản trị hệ thống) vào tab Dữ liệu.
// Chạy ở thư mục gốc dự án:  node them-nut-xoa-du-lieu.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const read = f => { if (!existsSync(f)) throw new Error(`Không thấy ${f}. Bạn đang chạy ở thư mục gốc dự án chưa?`); return readFileSync(f, 'utf8'); };
const eolOf = t => (t.includes('\r\n') ? '\r\n' : '\n');
const withEol = (s, eol) => s.replace(/\r?\n/g, eol);
const must = (cond, msg) => { if (!cond) throw new Error(msg); };

// ---------- 1. js/wipe.js ----------
const wipeJs = `import { $, toast, BRANCHES } from './utils.js';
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
`;
if (existsSync('js/wipe.js')) console.log('js/wipe.js đã có, bỏ qua tạo mới');
else { writeFileSync('js/wipe.js', wipeJs, 'utf8'); console.log('OK  tạo js/wipe.js'); }

// ---------- 2. index.html ----------
let html = read('index.html');
if (html.includes('id="btnWipe"')) console.log('index.html đã có nút, bỏ qua');
else {
  const eol = eolOf(html);
  const panel = withEol(`
      <div class="panel" id="wipeBox" hidden>
        <h2>Xóa dữ liệu</h2>
        <p class="muted">Xóa toàn bộ thành viên và yêu cầu phê duyệt của chi nhánh đang chọn. Sổ giao dịch và nhật ký được giữ lại để đối soát. Không hoàn tác được.</p>
        <button id="btnWipe" type="button" class="btn danger">Xóa toàn bộ dữ liệu chi nhánh</button>
      </div>`, eol);
  const a1 = html.indexOf('id="btnMigrate"');
  must(a1 > -1, 'index.html: không thấy nút btnMigrate để chèn sau.');
  const endPanel = html.indexOf('</div>', a1) + '</div>'.length;
  html = html.slice(0, endPanel) + panel + html.slice(endPanel);

  const dlg = withEol(`<dialog id="dlgWipe">
  <h2>Xóa toàn bộ dữ liệu?</h2>
  <p id="wipeSummary" class="muted"></p>
  <p>Hệ thống tự tải file Excel sao lưu thành viên trước khi xóa. Để xác nhận, gõ <b>XOA TAT CA</b> vào ô dưới.</p>
  <input id="wipeInput" autocomplete="off" placeholder="XOA TAT CA" aria-label="Gõ XOA TAT CA để xác nhận">
  <p id="wipeErr" class="err" role="alert"></p>
  <div class="actions"><button type="button" class="btn ghost" data-close>Hủy</button><button type="button" id="btnWipeOk" class="btn danger" disabled>Xóa vĩnh viễn</button></div>
</dialog>

`, eol);
  const a2 = html.indexOf('<dialog id="dlgProfile">');
  must(a2 > -1, 'index.html: không thấy dlgProfile để chèn hộp thoại.');
  html = html.slice(0, a2) + dlg + html.slice(a2);
  writeFileSync('index.html', html, 'utf8');
  console.log('OK  index.html: thêm panel và hộp thoại xác nhận');
}

// ---------- 3. js/db.js ----------
let db = read('js/db.js');
if (db.includes('wipeBranchData')) console.log('db.js đã có hàm xóa, bỏ qua');
else {
  const eol = eolOf(db);
  const fn = withEol(`/** Xóa toàn bộ thành viên và yêu cầu phê duyệt của một chi nhánh (chỉ admin; sổ giao dịch và nhật ký được giữ). */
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

`, eol);
  const a = db.indexOf('export async function migrateLegacy()');
  must(a > -1, 'db.js: không thấy migrateLegacy để chèn trước.');
  db = db.slice(0, a) + fn + db.slice(a);
  writeFileSync('js/db.js', db, 'utf8');
  console.log('OK  js/db.js: thêm wipeBranchData');
}

// ---------- 4. js/audit.js (nhãn nhật ký) ----------
let audit = read('js/audit.js');
if (audit.includes('data_wipe')) console.log('audit.js đã có nhãn, bỏ qua');
else {
  const eol = eolOf(audit);
  const a = audit.indexOf("member_delete: { label: 'Xóa thành viên', tone: 'red' },");
  must(a > -1, 'audit.js: không thấy dòng member_delete.');
  const lineEnd = audit.indexOf('\n', a) + 1;
  audit = audit.slice(0, lineEnd) + "  data_wipe: { label: 'Xóa toàn bộ dữ liệu', tone: 'red' }," + eol + audit.slice(lineEnd);
  writeFileSync('js/audit.js', audit, 'utf8');
  console.log('OK  js/audit.js: thêm nhãn nhật ký data_wipe');
}

// ---------- 5. js/main.js ----------
let main = read('js/main.js');
if (main.includes('initWipe')) console.log('main.js đã nối nút, bỏ qua');
else {
  const eol = eolOf(main);
  const i1 = "isOwner, isGlobalViewer, can, currentBranch } from './auth.js';";
  must(main.includes(i1), 'main.js: dòng import auth.js khác bản đang dùng.');
  main = main.replace(i1, "isOwner, isGlobalViewer, can, currentBranch, myRole } from './auth.js';");

  const i2 = "import { initExcel } from './excel.js';";
  must(main.includes(i2), 'main.js: không thấy import initExcel.');
  main = main.replace(i2, i2 + eol + "import { initWipe } from './wipe.js';");

  must(main.split('initExcel();').length === 2, 'main.js: không xác định được chỗ gọi initExcel().');
  main = main.replace('initExcel();', 'initExcel();' + eol + 'initWipe();');

  const i4 = "$('#btnMigrate').hidden = !isOwner();";
  must(main.includes(i4), 'main.js: không thấy dòng ẩn/hiện btnMigrate.');
  main = main.replace(i4, i4 + eol + "  $('#wipeBox').hidden = myRole() !== 'admin';");
  writeFileSync('js/main.js', main, 'utf8');
  console.log('OK  js/main.js: nối nút (chỉ hiện với Quản trị hệ thống)');
}
console.log('\nXong. Tải lại trang bằng Ctrl+Shift+R, vào tab Dữ liệu bằng tài khoản Quản trị hệ thống.');
