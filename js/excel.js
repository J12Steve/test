import { members } from './members.js';
import { batchImport, migrateLegacy } from './db.js';
import { currentBranch } from './auth.js';
import { $, esc, toast } from './utils.js';
import { writeLog } from './audit.js';
import { shopSettings } from './settings.js';

let rows = [], mode = 'merge';
const dlg = $('#dlgImport');

function exportExcel() {
  if (!members.length) return toast('Chưa có thành viên để xuất.', 'err');
  const data = [['HỌ TÊN BÉ', 'TÊN BỐ', 'TÊN MẸ', 'SỐ ĐIỆN THOẠI', 'NGÀY SINH', 'ĐIỂM'],
    ...members.map(m => [m.kidName, m.dadName || '', m.momName || '', m.phone || '', m.dob || '', m.points || 0])];
  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = [{ wch: 28 }, { wch: 22 }, { wch: 22 }, { wch: 16 }, { wch: 14 }, { wch: 8 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Thành viên');
  XLSX.writeFile(wb, `SongAnh-${currentBranch()}-${new Date().toISOString().slice(0, 10)}.xlsx`);
  toast(`Đã xuất ${members.length} thành viên.`);
  writeLog({ action: 'excel_export', branchId: currentBranch(), detail: `Xuất ${members.length} thành viên ra file Excel` });
}

function parse(buf) {
  const wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: true });
  const all = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
  let h = 0;
  for (let i = 0; i < Math.min(all.length, 8); i++)
    if (all[i].some(c => /tên bé|họ tên|điện thoại|phone/i.test(String(c)))) { h = i; break; }
  const head = all[h].map(c => String(c).toLowerCase().trim());
  const col = (...k) => { for (const w of k) { const i = head.findIndex(c => c.includes(w)); if (i > -1) return i; } return -1; };
  const c = { kid: col('tên bé', 'họ tên'), dad: col('bố', 'dad'), mom: col('mẹ', 'mom'), ph: col('điện thoại', 'phone', 'sdt'), dob: col('ngày sinh', 'dob'), pt: col('điểm', 'points') };
  if (c.ph < 0) throw new Error('File thiếu cột "Số điện thoại".');
  const get = (r, i) => (i >= 0 ? r[i] : '');
  return all.slice(h + 1).map((r, n) => {
    const phone = String(get(r, c.ph) || '').replace(/\D/g, '');
    let dob = '', raw = get(r, c.dob);
    if (raw instanceof Date) dob = raw.toISOString().slice(0, 10);
    else if (/^\d{4}-\d{2}-\d{2}$/.test(String(raw))) dob = String(raw);
    else if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(String(raw))) { const [d, m, y] = String(raw).split('/'); dob = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`; }
    const kid = String(get(r, c.kid) || '').trim() || phone;
    const err = [];
    if (kid.length < 2) err.push('Thiếu tên và SĐT');
    if (phone && !/^0\d{9}$/.test(phone)) err.push('SĐT không hợp lệ');
    if (dob && new Date(dob) > new Date()) err.push('Ngày sinh ở tương lai');
    return { id: String(Date.now() + n), kidName: kid, dadName: String(get(r, c.dad) || '').trim(), momName: String(get(r, c.mom) || '').trim(),
      phone, dob, points: Math.min(shopSettings.maxPoints || 10, Math.max(0, parseInt(get(r, c.pt)) || 0)), updatedAt: new Date().toISOString(), err };
  }).filter(r => r.kidName || r.phone);
}

function evaluate() {
  const seen = new Set(mode === 'merge' ? members.map(m => m.phone).filter(Boolean) : []);
  rows.forEach(r => { r.bad = r.err.length ? r.err.join(', ') : (r.phone && seen.has(r.phone) ? 'SĐT đã tồn tại' : ''); if (!r.bad && r.phone) seen.add(r.phone); });
  const ok = rows.filter(r => !r.bad).length;
  $('#impSummary').textContent = mode === 'merge'
    ? `Thêm ${ok} thành viên hợp lệ, bỏ qua ${rows.length - ok} dòng lỗi hoặc trùng.`
    : `Xóa toàn bộ ${members.length} thành viên của chi nhánh này, rồi ghi ${ok} thành viên từ file.`;
  $('#impPreview').innerHTML = `<table><thead><tr><th>Tên bé</th><th>SĐT</th><th>Điểm</th><th>Kết quả</th></tr></thead><tbody>${
    rows.slice(0, 40).map(r => `<tr class="${r.bad ? 'off' : ''}"><td>${esc(r.kidName)}</td><td>${esc(r.phone || '—')}</td><td>${r.points}</td><td>${esc(r.bad || 'Hợp lệ')}</td></tr>`).join('')
  }</tbody></table>${rows.length > 40 ? `<p class="muted small">Và ${rows.length - 40} dòng nữa.</p>` : ''}`;
}

export function initExcel() {
  $('#btnExport').onclick = exportExcel;
  $('#fileImport').onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = () => { try { rows = parse(rd.result); if (!rows.length) throw new Error('File không có dòng dữ liệu.'); mode = 'merge'; $('#modeMerge').checked = true; evaluate(); dlg.showModal(); } catch (err) { toast(err.message, 'err'); } e.target.value = ''; };
    rd.readAsArrayBuffer(f);
  };
  document.querySelectorAll('input[name=imode]').forEach(r => r.onchange = () => { mode = r.value; evaluate(); });
  $('#btnImportOk').onclick = async () => {
    const items = rows.filter(r => !r.bad).map(({ err, bad, ...m }) => m);
    if (!items.length) return toast('Không có dòng hợp lệ để nhập.', 'err');
    if (mode === 'replace' && !confirm('Ghi đè sẽ xóa toàn bộ thành viên của chi nhánh đang chọn. Tiếp tục?')) return;
    try {
      await batchImport(items, currentBranch(), mode === 'replace');
      dlg.close();
      toast(`Đã nhập ${items.length} thành viên.`);
      writeLog({ action: 'excel_import', branchId: currentBranch(), detail: `Nhập ${items.length} thành viên (${mode === 'replace' ? 'Ghi đè chi nhánh' : 'Gộp thêm'})` });
    }
    catch { toast('Không nhập được. Kiểm tra quyền hoặc mạng.', 'err'); }
  };
  $('#btnMigrate').onclick = async () => {
    try {
      const n = await migrateLegacy();
      toast(n ? `Đã gắn Chi nhánh 1 cho ${n} thẻ cũ.` : 'Không có thẻ cũ nào cần gắn.');
      if (n) writeLog({ action: 'migrate', branchId: 'cn1', detail: `Gắn Chi nhánh 1 cho ${n} thẻ cũ` });
    }
    catch { toast('Không gắn được dữ liệu cũ.', 'err'); }
  };
}
