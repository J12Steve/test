import { watchRewards, saveReward, removeReward, watchCampaigns, saveCampaign, removeCampaign } from './db.js';
import { can, canDirect, mustRequest, session } from './auth.js';
import { $, esc, toast, BRANCHES } from './utils.js';
import { shopSettings, saveShopSettingsDirect } from './settings.js';
import { submitRequest } from './points.js';
import { writeLog } from './audit.js';

let unsubRewards = null, unsubCampaigns = null;
let rewards = [], campaigns = [];

export function startRulesAndCampaigns(onUpdate) {
  stopRulesAndCampaigns();
  unsubRewards = watchRewards(list => {
    rewards = list;
    renderRewards();
    if (onUpdate) onUpdate({ rewards });
  }, () => {});
  unsubCampaigns = watchCampaigns(list => {
    campaigns = list;
    renderCampaigns();
    if (onUpdate) onUpdate({ campaigns });
  }, () => {});
  fillRulesForm();
}

export function stopRulesAndCampaigns() {
  if (unsubRewards) { unsubRewards(); unsubRewards = null; }
  if (unsubCampaigns) { unsubCampaigns(); unsubCampaigns = null; }
  rewards = [];
  campaigns = [];
}

export function fillRulesForm() {
  const f = $('#rulesForm');
  if (!f) return;
  const el = f.elements;
  el.earnRateAmount.value = shopSettings.earnRateAmount || 50000;
  el.earnRatePoints.value = shopSettings.earnRatePoints || 1;
  el.areaRates.value = shopSettings.areaRates || '';
  el.pointExpiryDays.value = shopSettings.pointExpiryDays ?? 365;
  el.expiryWarnDays.value = shopSettings.expiryWarnDays ?? 14;

  const canEdit = can('P-15', ['S', 'D', 'YC']);
  [...el].forEach(inp => {
    if (inp.tagName !== 'BUTTON') inp.disabled = !canEdit;
  });
  const btn = $('#btnSaveRules');
  if (btn) {
    btn.hidden = !canEdit;
    btn.textContent = mustRequest('P-15') ? 'Gửi yêu cầu sửa quy tắc (YC)' : 'Lưu quy tắc tích & hạn dùng';
  }
}

function renderRewards() {
  const body = $('#rewardsBody');
  if (!body) return;
  const canEdit = canDirect('P-15');
  const addBtn = $('#btnAddReward');
  if (addBtn) addBtn.hidden = !canEdit;

  body.innerHTML = rewards.length ? rewards.map(r => `<tr>
    <td><strong>${esc(r.name)}</strong></td>
    <td>${esc(r.category || 'Quà tặng')}</td>
    <td><strong>${esc(r.pointsCost)} điểm</strong></td>
    <td>${r.branchId === 'all' || !r.branchId ? 'Tất cả' : esc(BRANCHES[r.branchId] || r.branchId)}</td>
    <td>${r.active === false ? '<span class="badge danger">Tạm ngưng</span>' : '<span class="badge ok">Đang áp dụng</span>'}</td>
    <td>${canEdit ? `<button type="button" class="link danger" data-del-rw="${esc(r.id)}">Xóa</button>` : '—'}</td>
  </tr>`).join('') : '<tr><td colspan="6" class="muted">Chưa có danh mục quà/vé. Hệ thống dùng mặc định 10 điểm = 1 vé miễn phí.</td></tr>';
}

function renderCampaigns() {
  const body = $('#campaignsBody');
  if (!body) return;
  const canCreate = can('P-16', ['T', 'D', 'YC']);
  const canDel = canDirect('P-16');
  const addBtn = $('#btnAddCampaign');
  if (addBtn) {
    addBtn.hidden = !canCreate;
    addBtn.textContent = mustRequest('P-16') ? 'Yêu cầu tạo chiến dịch (YC)' : 'Tạo chiến dịch nhân điểm';
  }

  body.innerHTML = campaigns.length ? campaigns.map(c => `<tr>
    <td><strong>${esc(c.name)}</strong>${c.area ? `<div class="muted small">${esc(c.area)}</div>` : ''}</td>
    <td><span class="badge ok">x${esc(c.multiplier)}</span>${c.pendingActivation ? ' <span class="badge warn">Chờ kích hoạt</span>' : ''}</td>
    <td>${esc(c.startDate || '—')} → ${esc(c.endDate || '—')}</td>
    <td>${c.branchId === 'all' ? 'Tất cả' : esc(BRANCHES[c.branchId] || c.branchId)}</td>
    <td>${canDel ? `<button type="button" class="link danger" data-del-cp="${esc(c.id)}">Xóa</button>` : '—'}</td>
  </tr>`).join('') : '<tr><td colspan="5" class="muted">Chưa có chiến dịch nhân điểm nào.</td></tr>';
}

export function initRulesUI() {
  const rulesForm = $('#rulesForm');
  if (rulesForm) {
    rulesForm.addEventListener('submit', async e => {
      e.preventDefault();
      const el = rulesForm.elements;
      const patch = {
        earnRateAmount: parseInt(el.earnRateAmount.value, 10) || 50000,
        earnRatePoints: parseInt(el.earnRatePoints.value, 10) || 1,
        areaRates: el.areaRates.value.trim(),
        pointExpiryDays: Math.max(0, parseInt(el.pointExpiryDays.value, 10) || 0),
        expiryWarnDays: Math.max(0, parseInt(el.expiryWarnDays.value, 10) || 0)
      };
      try {
        if (mustRequest('P-15')) {
          const reason = prompt('Nhập lý do đề xuất sửa quy tắc:');
          if (!reason || !reason.trim()) return toast('Cần nhập lý do.', 'err');
          await submitRequest({
            type: 'rule_change',
            branchId: session.branchId || 'cn1',
            reason: reason.trim(),
            payload: { settings: patch }
          });
          toast('Đã gửi yêu cầu sửa quy tắc để Quản lý tổng duyệt.');
        } else {
          await saveShopSettingsDirect(patch);
          toast('Đã lưu quy tắc tích điểm & hạn dùng.');
        }
      } catch (err) {
        toast(err.message || 'Không lưu được quy tắc.', 'err');
      }
    });
  }

  const rwBtn = $('#btnAddReward');
  if (rwBtn) {
    rwBtn.addEventListener('click', () => {
      $('#rewardForm').reset();
      $('#dlgReward').showModal();
    });
  }
  const rwForm = $('#rewardForm');
  if (rwForm) {
    rwForm.addEventListener('submit', async e => {
      e.preventDefault();
      const el = rwForm.elements;
      const rw = {
        id: 'rw_' + Date.now(),
        name: el.name.value.trim(),
        category: el.category.value,
        pointsCost: parseInt(el.pointsCost.value, 10) || 10,
        branchId: el.branchId.value,
        active: true,
        updatedAt: new Date().toISOString()
      };
      if (!rw.name) return;
      try {
        await saveReward(rw);
        writeLog({ action: 'reward_update', targetName: rw.name, detail: `Thêm quà/vé: ${rw.name} (${rw.pointsCost} điểm)` });
        $('#dlgReward').close();
        toast('Đã thêm danh mục quà/vé.');
      } catch {
        toast('Không lưu được quà/vé.', 'err');
      }
    });
  }

  const rwBody = $('#rewardsBody');
  if (rwBody) {
    rwBody.addEventListener('click', async e => {
      const btn = e.target.closest('[data-del-rw]');
      if (!btn) return;
      if (!confirm('Xóa mục quà/vé này?')) return;
      try {
        await removeReward(btn.dataset.delRw);
        toast('Đã xóa quà/vé.');
      } catch { toast('Không xóa được.', 'err'); }
    });
  }

  const cpBtn = $('#btnAddCampaign');
  if (cpBtn) {
    cpBtn.addEventListener('click', () => {
      $('#campaignForm').reset();
      $('#dlgCampaign').showModal();
    });
  }
  const cpForm = $('#campaignForm');
  if (cpForm) {
    cpForm.addEventListener('submit', async e => {
      e.preventDefault();
      const el = cpForm.elements;
      const cp = {
        id: 'cp_' + Date.now(),
        name: el.name.value.trim(),
        multiplier: Math.max(2, parseInt(el.multiplier.value, 10) || 2),
        startDate: el.startDate.value,
        endDate: el.endDate.value,
        area: el.area.value.trim(),
        branchId: el.branchId.value,
        pendingActivation: el.pendingActivation.checked,
        active: true,
        createdByUid: session.uid,
        createdAt: new Date().toISOString()
      };
      if (!cp.name) return;
      try {
        if (mustRequest('P-16')) {
          await submitRequest({
            type: 'campaign_create',
            branchId: cp.branchId === 'all' ? (session.branchId || 'cn1') : cp.branchId,
            reason: `Đề xuất chiến dịch ${cp.name} (x${cp.multiplier})`,
            payload: { campaign: cp }
          });
          toast('Đã gửi yêu cầu tạo chiến dịch để Quản lý tổng duyệt.');
        } else {
          await saveCampaign(cp);
          writeLog({ action: 'campaign_create', targetName: cp.name, branchId: cp.branchId, detail: `Tạo chiến dịch x${cp.multiplier} (${cp.startDate} → ${cp.endDate})` });
          toast('Đã tạo chiến dịch nhân điểm.');
        }
        $('#dlgCampaign').close();
      } catch (err) {
        toast(err.message || 'Không tạo được chiến dịch.', 'err');
      }
    });
  }

  const cpBody = $('#campaignsBody');
  if (cpBody) {
    cpBody.addEventListener('click', async e => {
      const btn = e.target.closest('[data-del-cp]');
      if (!btn) return;
      if (!confirm('Xóa chiến dịch này?')) return;
      try {
        await removeCampaign(btn.dataset.delCp);
        toast('Đã xóa chiến dịch.');
      } catch { toast('Không xóa được.', 'err'); }
    });
  }
}
