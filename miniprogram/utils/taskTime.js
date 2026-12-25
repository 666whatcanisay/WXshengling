const dates = require('./planSchedule');

const validTime = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
function validSettings(value) {
  return value && (value.start_time === '' || validTime(value.start_time)) &&
    ['none', 'daily'].includes(value.reminder_repeat) &&
    (value.reminder_repeat === 'none' || (!!value.start_time && dates.validDate(value.reminder_end_date)));
}
function label(task) {
  if (!validTime(task.start_time)) return '设置开始时间';
  return task.start_time + ' 开始' + (task.reminder_repeat === 'daily' ? ' · 每天提醒' : '');
}
function calendarOptions(task, goal, now = Date.now()) {
  if (!validTime(task.start_time) || !dates.validDate(task.date)) throw new Error('请先保存有效的任务时间');
  const daily = task.reminder_repeat === 'daily';
  const timestamp = day => Math.floor(Date.parse(day + 'T' + task.start_time + ':00+08:00') / 1000);
  let startDate = task.date;
  if (daily) {
    if (!dates.validDate(task.reminder_end_date)) throw new Error('请先设置重复提醒截止日期');
    if (startDate < dates.today(now)) startDate = dates.today(now);
    if (timestamp(startDate) <= now / 1000) startDate = dates.addDays(startDate, 1);
    if (startDate > task.reminder_end_date) throw new Error('重复提醒已结束，请重新设置时间');
  } else if (timestamp(startDate) <= now / 1000) throw new Error('该时刻已过，请选择未来的任务时间');
  const options = { title: task.title, startTime: timestamp(startDate), allDay: false, alarm: true, alarmOffset: 0,
    description: 'AI自律森林 · ' + (goal.title || '') + '。修改或取消本提醒，请到手机日历操作。' };
  if (daily) Object.assign(options, { repeatInterval: 'day',
    repeatEndTime: Math.floor(Date.parse(task.reminder_end_date + 'T23:59:59+08:00') / 1000) });
  return { method: daily ? 'addPhoneRepeatCalendar' : 'addPhoneCalendar', options };
}
function signature(task) {
  return JSON.stringify([task.id, task.date, task.title, task.start_time, task.reminder_repeat || 'none', task.reminder_end_date || '']);
}
module.exports = { validTime, validSettings, label, calendarOptions, signature };
