const planner = require('./weekPlanner');
const { accountScope } = require('./userSession');
const newId = () => 'plan-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
const content = rule => JSON.stringify([rule.id, rule.title.trim(), rule.goal_id, rule.source_task_id,
  rule.start_date, rule.repeat_mode === 'once' ? rule.start_date : rule.end_date, rule.start_time, rule.repeat_mode, [...new Set(rule.weekdays)].sort((a,b)=>a-b)]);
function createStore({ api, wx, getApp }) {
  const user = getApp().globalData.userInfo, scope = accountScope(getApp().globalData);
  const current = () => !!scope && getApp().globalData.userInfo === user && accountScope(getApp().globalData) === scope;
  const key = 'cloud_task_schedules_v1:' + scope;
  let state = null;
  const validate = result => {
    if (!result?.success || !Number.isSafeInteger(result.revision) || result.revision < 0 || !Array.isArray(result.rules) || result.rules.length > 100 ||
      new Set(result.rules.map(rule => rule.id)).size !== result.rules.length ||
      result.rules.some(rule => !rule.id || planner.validateRule(rule) || !Number.isSafeInteger(rule.version) || rule.version < 1 || rule.cloud !== true)) throw Error('云端排期回执未确认，请重试');
    if (!current()) throw Error('登录账号已变化，请重新打开');
    return result;
  };
  const accept = result => {
    validate(result);
    let cached;
    try { cached = wx.getStorageSync(key); if (cached) validate(cached); } catch (_) { cached = null; }
    const newest = state && state.revision > result.revision ? state : result;
    state = cached && cached.revision > newest.revision ? cached : newest;
    try { wx.setStorageSync(key, state); } catch (_) { /* Cloud acknowledgement is authoritative even if caching fails. */ }
    return state;
  };
  return {
    current,
    read() {
      if (!current()) return [];
      const local = planner.readPreviews(wx, scope);
      if (!state) { const cached = wx.getStorageSync(key); if (cached) state = validate(cached); }
      const cloud = state?.rules || [];
      return [...cloud, ...local.filter(rule => !cloud.some(item => item.id === rule.id || (item.source_task_id && item.source_task_id === rule.source_task_id)))];
    },
    async load() { if (!current()) throw Error('请先登录'); return accept(await api.taskSchedules()); },
    async save(rule) {
      if (!current()) throw Error('登录账号已变化');
      const error = planner.validateRule(rule); if (error) throw Error(error);
      if (!rule.id) throw Error('排期编号缺失，请重新打开');
      const result = validate(await api.saveTaskSchedule({ rule, expected_version: rule.cloud ? rule.version : 0 }));
      const saved = result.rules.find(item => item.id === rule.id);
      if (!saved || content(saved) !== content(rule)) throw Error('云端保存回执未确认，请保留填写内容并重试');
      accept(result);
      return saved;
    },
    async remove(rule) {
      if (!current()) throw Error('登录账号已变化');
      if (!rule.cloud) { planner.removePreview(wx, scope, rule.id); return; }
      const result = validate(await api.deleteTaskSchedule({ id: rule.id, expected_version: rule.version }));
      if (result.rules.some(item => item.id === rule.id)) throw Error('云端删除回执未确认');
      accept(result);
      // Remove a superseded local preview only after the cloud deletion is acknowledged.
      try { planner.removePreview(wx, scope, rule.id); } catch (_) { /* Keep corrupt local data for recovery. */ }
    },
  };
}
module.exports = { createStore, newId };
