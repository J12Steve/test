# Song Anh Kids Coffee — Hệ thống tích điểm khu vui chơi

Ứng dụng web quản lý thành viên, tích điểm, đổi quà/vé, phê duyệt điểm và báo cáo đối soát cho khu vui chơi **Song Anh Kids Coffee**. Xây dựng bằng HTML/CSS/JavaScript thuần (ES Modules) kết hợp Firebase Authentication & Cloud Firestore (nạp qua CDN, không cần bundler).

---

## Tính năng chính

- **Thành viên & Mã thẻ/QR (`FR-01` – `FR-03`):** Đăng ký thành viên (họ tên bé, giới tính, ngày sinh, SĐT, bố/mẹ, mã thẻ `SA-XXXXXX` kèm mã QR), tìm kiếm theo tên/SĐT/mã QR, xem lịch sử giao dịch và khóa/mở khóa thẻ.
- **Tích điểm, Hoàn điểm & Điều chỉnh (`FR-05`, `FR-06`, `FR-09`, `FR-10`):**
  - Giao dịch điểm nguyên tử qua Firestore `runTransaction`, chống điểm âm (`BR-05`) và ghi sổ `point_transactions` đồng thời.
  - Phân tách luồng **Yêu cầu (`YC`) → Phê duyệt (`D`)**: Thu ngân / CSKH gửi yêu cầu; Quản lý chi nhánh / Quản lý tổng duyệt. Chặn người tạo tự duyệt (`BR-04`).
- **Đổi quà / vé & Hủy lệnh đổi (`FR-07`, `FR-08`):** Đổi điểm lấy quà/vé từ danh mục, hỗ trợ hủy lệnh đổi và hoàn lại điểm khả dụng.
- **Quy tắc, Danh mục quà & Chiến dịch (`FR-11` – `FR-14`):** Cấu hình hạn dùng điểm (`BR-08`), danh mục quà/vé/ưu đãi (`settings/rewards`), chiến dịch nhân điểm (`settings/campaigns`) và điểm chờ kích hoạt (`BR-02`).
- **Báo cáo & Nhật ký (`FR-15` – `FR-18`):** Thống kê theo chi nhánh/toàn hệ thống, xuất Excel/CSV và nhật ký thao tác bất biến (`logs`, `BR-06`).
- **Phân quyền RBAC 6 vai trò:**
  - `admin` (Quản trị hệ thống)
  - `general_manager` (Chủ / Quản lý tổng — tương thích ngược với `owner`)
  - `branch_manager` (Quản lý chi nhánh — tương thích ngược với `manager`)
  - `cashier` (Thu ngân — tương thích ngược với `staff`)
  - `cskh` (CSKH / Marketing)
  - `accountant` (Kế toán / Kiểm soát)

---

## Hình ảnh giao diện

### Màn hình đăng nhập
![Màn hình đăng nhập](assets/screenshots/login.png)

### Quản lý thành viên & tích/đổi điểm
![Quản lý thành viên](assets/screenshots/members.png)

### Hàng đợi phê duyệt & lịch sử đổi quà
![Duyệt và đổi quà](assets/screenshots/requests.png)

### Quy tắc điểm, danh mục quà/vé & chiến dịch
![Quy tắc và khuyến mãi](assets/screenshots/rules.png)

### Báo cáo điểm & đối soát
![Báo cáo điểm](assets/screenshots/reports.png)

---

## Cấu trúc thư mục

- `index.html`, `manifest.json`, `css/` — Giao diện, layout (Lưới / Danh sách / POS), chế độ Sáng/Tối và hỗ trợ PWA.
- `js/firebase-config.js` — Cấu hình kết nối Firebase.
- `js/rbac.js`, `js/auth.js`, `js/utils.js` — Ma trận phân quyền `P-01`..`P-21`, xác thực và tiện ích dùng chung.
- `js/db.js`, `js/points.js`, `js/members.js` — Truy vấn Firestore, transaction điểm và quản lý thành viên.
- `js/requests.js`, `js/rules-campaigns.js`, `js/reports.js` — Hàng đợi phê duyệt, danh mục quà/chiến dịch và báo cáo.
- `js/staff-admin.js`, `js/settings.js`, `js/audit.js`, `js/excel.js`, `js/network.js` — Quản lý tài khoản, cài đặt quán, nhật ký, nhập/xuất Excel và trạng thái mạng.
- `firestore.rules`, `firestore.indexes.json`, `firebase.json` — Security rules, composite indexes và cấu hình Firebase Emulator.
- `tests/rules/` — Bộ test tự động cho `firestore.rules` dùng `@firebase/rules-unit-testing`.
- `Tao-Shortcut-Desktop.bat` — Tạo shortcut mở ứng dụng ngoài Desktop Windows.

---

## Hướng dẫn chạy & cài đặt Firebase

### 1. Chạy ứng dụng
- Mở thư mục dự án bằng **VS Code Live Server** (hoặc deploy lên GitHub Pages / Firebase Hosting). Không mở trực tiếp bằng `file://` vì ES Modules yêu cầu HTTP/HTTPS.
- Để tạo shortcut ngoài Desktop Windows, chạy file `Tao-Shortcut-Desktop.bat` hoặc dùng nút **Cài đặt ứng dụng / Tạo shortcut Desktop** trên trình duyệt (PWA).

### 2. Cấu hình Firebase (làm một lần)
1. **Authentication → Sign-in method:** Bật **Email/Password**.
2. **Authentication → Users:** Tạo tài khoản đầu tiên với email dạng `<tendangnhap>@tichdiemsa.local` (ví dụ `chu@tichdiemsa.local`) và copy **User UID**.
3. **Firestore Database → Data:** Tạo document trong collection `users` với Document ID = UID vừa copy:
   - `username` (string): `chu`
   - `displayName` (string): `Chủ`
   - `role` (string): `general_manager` (hoặc `admin`)
   - `branchId` (string): `cn1`
   - `active` (boolean): `true`
4. **Firestore → Rules:** Dán nội dung file `firestore.rules` và bấm **Publish** *(nên thử trên project test trước khi áp dụng cho dữ liệu thật)*.
5. **Firestore → Indexes:** Tạo 2 composite index theo `firestore.indexes.json` (`branchId` Ascending + `createdAt` Descending cho `point_requests` và `point_transactions`).

---

## Kiểm thử Firestore Rules (Emulator)

Yêu cầu máy đã cài Node.js và Java (cho Firestore Emulator):

```sh
npm install --prefix tests/rules
npx firebase-tools emulators:exec --only firestore --project demo-tichdiem "npm test --prefix tests/rules"
```
