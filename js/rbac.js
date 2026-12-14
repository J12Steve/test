import { normalizeRole } from './utils.js';

/**
 * Ma trận phân quyền RBAC theo tài liệu yêu cầu (P-01 .. P-21)
 * X = Xem; T = Tạo; S = Sửa; D = Duyệt; YC = Yêu cầu; Không = Không có quyền
 */
export const PERMISSION_MATRIX = {
  'P-01': { group: 'Thành viên', name: 'Xem thành viên', admin: 'X', general_manager: 'X', branch_manager: 'X', cashier: 'X', cskh: 'X', accountant: 'X' },
  'P-02': { group: 'Thành viên', name: 'Tạo thành viên', admin: 'T', general_manager: 'T', branch_manager: 'T', cashier: 'T', cskh: 'T', accountant: 'Không' },
  'P-03': { group: 'Thành viên', name: 'Sửa thành viên', admin: 'S', general_manager: 'S', branch_manager: 'S', cashier: 'Không', cskh: 'S', accountant: 'Không' },
  'P-04': { group: 'Thành viên', name: 'Khóa thành viên', admin: 'S', general_manager: 'D', branch_manager: 'YC', cashier: 'Không', cskh: 'YC', accountant: 'Không' },
  'P-06': { group: 'Tích điểm', name: 'Yêu cầu cộng điểm thủ công', admin: 'Không', general_manager: 'T', branch_manager: 'T', cashier: 'T', cskh: 'YC', accountant: 'Không' },
  'P-07': { group: 'Tích điểm', name: 'Duyệt cộng điểm thủ công', admin: 'D', general_manager: 'D', branch_manager: 'D', cashier: 'Không', cskh: 'Không', accountant: 'X' },
  'P-08': { group: 'Tích điểm', name: 'Yêu cầu hoàn điểm', admin: 'T', general_manager: 'T', branch_manager: 'T', cashier: 'YC', cskh: 'YC', accountant: 'Không' },
  'P-09': { group: 'Tích điểm', name: 'Duyệt hoàn điểm', admin: 'D', general_manager: 'D', branch_manager: 'D', cashier: 'Không', cskh: 'Không', accountant: 'X' },
  'P-10': { group: 'Đổi điểm', name: 'Đổi điểm lấy quà/vé', admin: 'Không', general_manager: 'T', branch_manager: 'T', cashier: 'T', cskh: 'Không', accountant: 'Không' },
  'P-11': { group: 'Đổi điểm', name: 'Hủy lệnh đổi điểm', admin: 'T', general_manager: 'T', branch_manager: 'T', cashier: 'YC', cskh: 'YC', accountant: 'Không' },
  'P-12': { group: 'Điều chỉnh điểm', name: 'Tạo điều chỉnh điểm', admin: 'T', general_manager: 'T', branch_manager: 'T', cashier: 'YC', cskh: 'YC', accountant: 'Không' },
  'P-13': { group: 'Điều chỉnh điểm', name: 'Duyệt điều chỉnh điểm', admin: 'D', general_manager: 'D', branch_manager: 'D', cashier: 'Không', cskh: 'Không', accountant: 'X' },
  'P-14': { group: 'Quy tắc', name: 'Xem quy tắc', admin: 'X', general_manager: 'X', branch_manager: 'X', cashier: 'X', cskh: 'X', accountant: 'X' },
  'P-15': { group: 'Quy tắc', name: 'Sửa quy tắc', admin: 'S', general_manager: 'D', branch_manager: 'Không', cashier: 'Không', cskh: 'YC', accountant: 'Không' },
  'P-16': { group: 'Khuyến mãi', name: 'Tạo chiến dịch điểm', admin: 'T', general_manager: 'D', branch_manager: 'Không', cashier: 'Không', cskh: 'YC', accountant: 'Không' },
  'P-17': { group: 'Báo cáo', name: 'Xem báo cáo chi nhánh', admin: 'X', general_manager: 'X', branch_manager: 'X', cashier: 'Không', cskh: 'X', accountant: 'X' },
  'P-18': { group: 'Báo cáo', name: 'Xem báo cáo toàn hệ thống', admin: 'X', general_manager: 'X', branch_manager: 'Không', cashier: 'Không', cskh: 'Không', accountant: 'X' },
  'P-19': { group: 'Báo cáo', name: 'Xuất báo cáo', admin: 'T', general_manager: 'T', branch_manager: 'T', cashier: 'Không', cskh: 'T', accountant: 'T' },
  'P-20': { group: 'Hệ thống', name: 'Quản lý người dùng', admin: 'S', general_manager: 'D', branch_manager: 'Không', cashier: 'Không', cskh: 'Không', accountant: 'Không' },
  'P-21': { group: 'Hệ thống', name: 'Xem nhật ký', admin: 'X', general_manager: 'X', branch_manager: 'X', cashier: 'Không', cskh: 'Không', accountant: 'X' }
};

// Nhân viên: xem và đăng ký thẻ, xem quy tắc; cộng, trừ điểm và đổi quà phải chờ duyệt
const EMPLOYEE_PERMS = { 'P-01': 'X', 'P-02': 'T', 'P-06': 'YC', 'P-10': 'YC', 'P-12': 'YC', 'P-14': 'X' };
for (const code in PERMISSION_MATRIX) PERMISSION_MATRIX[code].employee = EMPLOYEE_PERMS[code] || 'Không';

export function permLevel(role, code) {
  const nr = normalizeRole(role);
  return PERMISSION_MATRIX[code]?.[nr] || 'Không';
}

export function hasPerm(role, code, allowed = ['X', 'T', 'S', 'D', 'YC']) {
  const lvl = permLevel(role, code);
  return lvl !== 'Không' && allowed.includes(lvl);
}

export const isDirectPerm = (role, code) => hasPerm(role, code, ['T', 'S', 'D']);
export const isRequestOnlyPerm = (role, code) => permLevel(role, code) === 'YC';
export const canApprovePerm = (role, code) => permLevel(role, code) === 'D';
