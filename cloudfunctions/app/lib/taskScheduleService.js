'use strict';

const validDate = require('./taskRules').validDate;
const idValid = value => typeof value === 'string' && /^[\w:.-]{1,128}$/.test(value);
const fail = message => ({ code: -1, message });
const fields = ['id', 'title', 'goal_id', 'source_task_id', 'start_date', 'end_date', 'start_time', 'repeat_mode', 'weekdays'];
function normalize(value) {
  if (!value || !idValid(value.id) || typeof value.title !== 'string' || !value.title.trim() || value.title.trim().length > 200 ||
      typeof value.goal_id !== 'string' || (value.goal_id && !idValid(value.goal_id)) ||
      typeof value.source_task_id !== 'string' || (value.source_task_id && !idValid(value.source_task_id)) ||
      !validDate(value.start_date) || !validDate(value.end_date) || value.end_date < value.start_date ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(value.start_time || '') || !['once', 'weekly'].includes(value.repeat_mode) ||
      !Array.isArray(value.weekdays) || value.weekdays.length > 7 || value.weekdays.some(day => !Number.isInteger(day) || day < 1 || day > 7) ||
      (value.repeat_mode === 'weekly' && !value.weekdays.length) || (value.source_task_id && !value.goal_id)) return null;
  return { id: value.id, title: value.title.trim(), goal_id: value.goal_id, source_task_id: value.source_task_id,
    start_date: value.start_date, end_date: value.repeat_mode === 'once' ? value.start_date : value.end_date,
    start_time: value.start_time, repeat_mode: value.repeat_mode, weekdays: [...new Set(value.weekdays)].sort((a,b) => a-b) };
}
const binding = rule => JSON.stringify(fields.map(key => rule[key]));
function readState(user) {
  const state = user.task_schedule_state;
  if (state === undefined) return { revision: 0, rules: [] };
  if (!state || state.schema !== 1 || !Number.isSafeInteger(state.revision) || state.revision < 0 || !Array.isArray(state.rules) ||
      state.rules.length > 100 || new Set(state.rules.map(rule => rule.id)).size !== state.rules.length ||
      state.rules.some(rule => !normalize(rule) || !Number.isSafeInteger(rule.version) || rule.version < 1)) throw Error('云端排期数据异常，未覆盖原记录');
  return state;
}
function createService(cloud) {
  const db = cloud.database({ throwOnNotFound: false });
  const authorize = user => user && user.status !== 'banned' && !user.cleanup_pending;
  const reply = state => ({ success: true, revision: state.revision, rules: state.rules.map(rule => ({ ...normalize(rule), version: rule.version, cloud: true })) });
  async function run(openid, accountId, operation) {
    if (!openid || !idValid(accountId)) return fail('请重新登录后操作排期');
    return db.runTransaction(async tx => {
      const user = (await tx.collection('users').doc(accountId).get()).data;
      if (!authorize(user) || user._openid !== openid) return fail('账号会话已变化，请重新登录');
      return operation(tx, user, readState(user));
    });
  }
  return {
    list: (openid, accountId) => run(openid, accountId, async (_tx, _user, state) => reply(state)),
    async save(openid, accountId, input) {
      const rule = normalize(input?.rule);
      if (!rule || !Number.isSafeInteger(input.expected_version) || input.expected_version < 0) return fail('排期内容或版本不正确');
      return run(openid, accountId, async (tx, user, state) => {
        const old = state.rules.find(item => item.id === rule.id);
        // Retrying an acknowledged/lost identical save never creates a second rule or increments its version.
        if (old && binding(old) === binding(rule)) return reply(state);
        if ((old?.version || 0) !== input.expected_version) return fail('排期已在其他设备修改，请重新打开后再保存');
        if (rule.goal_id) {
          const goal = (await tx.collection('goals').doc(rule.goal_id).get()).data;
          if (!goal || goal._openid !== openid || ['done','abandoned','deleted'].includes(goal.status)) return fail('所属目标不存在或已结束');
          if (goal.start_date && rule.start_date < goal.start_date) return fail('排期不能早于目标开始日期');
        }
        if (rule.source_task_id) {
          const task = (await tx.collection('tasks').doc(rule.source_task_id).get()).data;
          if (!task || task._openid !== openid || task.goal_id !== rule.goal_id) return fail('原任务不属于该目标');
          if (state.rules.some(item => item.id !== rule.id && item.source_task_id === rule.source_task_id)) return fail('该任务已有排期，请编辑原排期');
        }
        const rules = state.rules.filter(item => item.id !== rule.id);
        if (rules.length >= 100) return fail('最多保存100条排期，请先移除不需要的计划');
        rules.push({ ...rule, version: (old?.version || 0) + 1, updated_at: Date.now() });
        const next = { schema: 1, revision: state.revision + 1, rules };
        await tx.collection('users').doc(user._id).update({ data: { task_schedule_state: next } });
        return reply(next);
      });
    },
    async remove(openid, accountId, input) {
      if (!idValid(input?.id) || !Number.isSafeInteger(input.expected_version) || input.expected_version < 1) return fail('删除排期请求不完整');
      return run(openid, accountId, async (tx, user, state) => {
        const old = state.rules.find(rule => rule.id === input.id);
        if (!old) return reply(state);
        if (old.version !== input.expected_version) return fail('排期已在其他设备修改，请刷新后再删除');
        const next = { schema: 1, revision: state.revision + 1, rules: state.rules.filter(rule => rule.id !== input.id) };
        await tx.collection('users').doc(user._id).update({ data: { task_schedule_state: next } });
        return reply(next);
      });
    },
  };
}
module.exports = { createService, normalize };
