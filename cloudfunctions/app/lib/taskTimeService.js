'use strict';

const validTime = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return !isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
const rejected = message => ({ rejected: true, message });
function createService(cloud) {
  const database = cloud.database({ throwOnNotFound: false });
  return {
    async setTaskTime(openid, accountId, input) {
      if (!openid || typeof accountId !== 'string' || !accountId) {
        return { code: -1, reason: 'ACCOUNT_REQUIRED', message: '登录状态已变化，请重新登录' };
      }
      if (!input || typeof input.task_id !== 'string' || !input.task_id ||
          typeof input.request_id !== 'string' || !/^[\w:.-]{1,128}$/.test(input.request_id) ||
          !Number.isSafeInteger(input.expected_version) || input.expected_version < 0) return rejected('任务时间请求不完整');
      const { start_time, reminder_repeat } = input;
      const reminder_end_date = reminder_repeat === 'daily' ? input.reminder_end_date : '';
      if (start_time !== '' && !validTime(start_time)) return rejected('开始时间应为00:00至23:59');
      if (!['none', 'daily'].includes(reminder_repeat) ||
          (reminder_repeat === 'daily' && (!start_time || !validDate(reminder_end_date)))) return rejected('提醒频率或截止日期不正确');
      const binding = JSON.stringify([input.task_id, start_time, reminder_repeat, reminder_end_date]);
      return database.runTransaction(async tx => {
        const account = (await tx.collection('users').doc(accountId).get()).data;
        if (!account || account._openid !== openid || account.status === 'banned' || account.cleanup_pending) {
          return { code: -1, reason: 'ACCOUNT_REQUIRED', message: '账号会话已失效，请重新登录' };
        }
        const task = (await tx.collection('tasks').doc(input.task_id).get()).data;
        if (!task || task._openid !== openid) return rejected('任务不存在');
        const receipt = () => ({ success: true, task_id: task._id, request_id: input.request_id,
          start_time, reminder_repeat, reminder_end_date, schedule_version: task.schedule_version });
        if (task.schedule_request_id === input.request_id) {
          return task.schedule_binding === binding ? receipt() : rejected('此保存请求已使用，请重新设置');
        }
        if ((task.schedule_version || 0) !== input.expected_version) return rejected('时间已被修改，请刷新后重新设置');
        if (task.completed) return rejected('已完成任务不能再修改时间');
        const goal = task.goal_id ? (await tx.collection('goals').doc(task.goal_id).get()).data : null;
        if (!goal || goal._openid !== openid) return rejected('目标不存在');
        if (['done', 'abandoned', 'deleted'].includes(goal.status)) return rejected('目标已结束，不能修改时间');
        if (reminder_repeat === 'daily' && (!validDate(task.date) || reminder_end_date < task.date ||
            (goal.end_date && reminder_end_date > goal.end_date))) return rejected('提醒截止日期超出目标周期');
        const fields = { start_time, reminder_repeat, reminder_end_date, schedule_timezone: 'Asia/Shanghai',
          schedule_version: (task.schedule_version || 0) + 1, schedule_request_id: input.request_id,
          schedule_binding: binding, updated_at: Date.now() };
        await tx.collection('tasks').doc(task._id).update({ data: fields });
        task.schedule_version = fields.schedule_version;
        return receipt();
      });
    },
  };
}
module.exports = { createService };
