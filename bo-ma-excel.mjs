// Xóa các mã yêu cầu (FR-xx, BR-xx) và nhãn (YC) khỏi chữ hiển thị cho người dùng.
// Chạy ở thư mục gốc dự án:  node bo-ma-excel.mjs
// Không đụng tới mã quyền P-xx trong code (can('P-06'...)) vì đó là định danh chạy thật.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const edits = [
  ['index.html', 'Nguyên tắc BR-04: Người tạo', 'Nguyên tắc: Người tạo'],
  ['index.html', 'cho thành viên (FR-08).', 'cho thành viên.'],
  ['index.html', 'Quy tắc tích điểm &amp; hạn dùng (FR-11, FR-13)', 'Quy tắc tích điểm &amp; hạn dùng'],
  ['index.html', 'đổi điểm (FR-12)', 'đổi điểm'],
  ['index.html', 'Chiến dịch nhân điểm khuyến mãi (FR-14)', 'Chiến dịch nhân điểm khuyến mãi'],
  ['index.html', 'chờ kích hoạt (BR-02).', 'chờ kích hoạt.'],
  ['index.html', 'Báo cáo điểm &amp; đối soát (FR-15, FR-16)', 'Báo cáo điểm &amp; đối soát'],
  ['index.html', 'Đổi điểm lấy quà / vé (FR-07)', 'Đổi điểm lấy quà / vé'],
  ['index.html', 'Tạo chiến dịch nhân điểm (FR-14)', 'Tạo chiến dịch nhân điểm'],
  ['index.html', 'chờ kích hoạt (BR-02)</span>', 'chờ kích hoạt</span>'],

  ['js/members.js', "'Cộng điểm thủ công (FR-05)'", "'Cộng điểm thủ công'"],
  ['js/members.js', "'Hoàn điểm hủy vé / sai sót (FR-06)'", "'Hoàn điểm hủy vé / sai sót'"],
  ['js/members.js', "'Điều chỉnh cộng điểm (FR-09)'", "'Điều chỉnh cộng điểm'"],
  ['js/members.js', "'Điều chỉnh trừ điểm (FR-09)'", "'Điều chỉnh trừ điểm'"],
  ['js/members.js', "'Gửi yêu cầu duyệt (YC)'", "'Gửi yêu cầu duyệt'"],

  ['js/points.js', '(không cho phép điểm âm - BR-05).', '(không cho phép điểm âm).'],
  ['js/points.js', 'không được tự duyệt (BR-04).', 'không được tự duyệt.'],
  ['js/points.js', 'theo quy tắc hạn dùng (BR-08)', 'theo quy tắc hạn dùng'],

  ['js/requests.js', 'Không tự duyệt (BR-04)', 'Không tự duyệt'],
  ['js/requests.js', 'Bắt buộc nhập lý do (BR-03).', 'Bắt buộc nhập lý do.'],

  ['js/rules-campaigns.js', "'Gửi yêu cầu sửa quy tắc (YC)'", "'Gửi yêu cầu sửa quy tắc'"],
  ['js/rules-campaigns.js', "'Yêu cầu tạo chiến dịch (YC)'", "'Yêu cầu tạo chiến dịch'"],
];

const cache = new Map();
let applied = 0, missing = 0;
for (const [file, from, to] of edits) {
  if (!existsSync(file)) { console.log(`BỎ QUA  ${file}: không thấy file (đang chạy đúng thư mục gốc chưa?)`); missing++; continue; }
  if (!cache.has(file)) cache.set(file, readFileSync(file, 'utf8'));
  const text = cache.get(file);
  const n = text.split(from).length - 1;
  if (n === 0) { console.log(`KHÔNG THẤY  ${file}: ${from}`); missing++; continue; }
  cache.set(file, text.split(from).join(to));
  console.log(`OK (${n})  ${file}: ${from}`);
  applied += n;
}
for (const [file, text] of cache) writeFileSync(file, text, 'utf8');
console.log(`\nXong: đã sửa ${applied} chỗ, ${missing} dòng không áp dụng được.`);
