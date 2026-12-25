const dates = require('./planSchedule');
const { validTime } = require('./taskTime');
const PREFIX = 'week_planner_preview_v1:';
const WEEKDAYS = ['星期一', '星期二', '星期三', '星期四', '星期五', '星期六', '星期日'];
function weekday(date) {
  const value = new Date(date + 'T00:00:00Z').getUTCDay();
  return value === 0 ? 7 : value;
}
function weekDates(date) {
  if (!dates.validDate(date)) throw new Error('日期不正确');
  const monday = dates.addDays(date, 1 - weekday(date));
  return Array.from({ length: 7 }, (_, index) => dates.addDays(monday, index));
}
function dateLabel(date) { return Number(date.slice(5, 7)) + '月' + Number(date.slice(8)) + '日'; }
function ruleLabel(rule) {
  if (rule.repeat_mode === 'once') return dateLabel(rule.start_date) + ' ' + rule.start_time;
  const days = rule.weekdays.slice().sort((a, b) => a - b);
  const name = days.join(',') === '1,2,3,4,5' ? '周一至周五' : days.length === 7 ? '每天' : '每周' + days.map(day => '一二三四五六日'[day - 1]).join('、');
  return name + ' ' + rule.start_time;
}
function validateRule(rule) {
  if (!rule || typeof rule.title !== 'string' || !rule.title.trim() || rule.title.trim().length > 200) return '请填写1至200字的计划名称';
  if (!dates.validDate(rule.start_date) || !dates.validDate(rule.end_date) || rule.end_date < rule.start_date) return '请检查开始和截止日期';
  if (!validTime(rule.start_time)) return '请选择有效的开始时刻';
  if (!['once', 'weekly'].includes(rule.repeat_mode)) return '请选择重复方式';
  if (!Array.isArray(rule.weekdays) || (rule.repeat_mode === 'weekly' && !rule.weekdays.length) ||
      rule.weekdays.some(day => !Number.isInteger(day) || day < 1 || day > 7)) return '请至少选择一个星期';
  if (typeof rule.goal_id !== 'string' || typeof rule.source_task_id !== 'string') return '计划关联不正确';
  return '';
}
function readPreviews(wx, scope) {
  if (!scope) return [];
  const saved = wx.getStorageSync(PREFIX + scope);
  if (!saved) return [];
  if (saved.version !== 1 || !Array.isArray(saved.rules) || saved.rules.length > 100 ||
      saved.rules.some(rule => !rule.id || validateRule(rule))) throw new Error('本机排期预览读取失败，请重试');
  return saved.rules;
}
function savePreview(wx, scope, value) {
  if (!scope) throw new Error('登录状态已变化，请重新打开');
  const error = validateRule(value);
  if (error) throw new Error(error);
  const rules = readPreviews(wx, scope);
  const rule = { id: value.id || 'preview-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2),
    title: value.title.trim(), goal_id: value.goal_id, source_task_id: value.source_task_id,
    start_date: value.start_date, end_date: value.repeat_mode === 'once' ? value.start_date : value.end_date,
    start_time: value.start_time, repeat_mode: value.repeat_mode, weekdays: [...new Set(value.weekdays)].sort((a, b) => a - b) };
  const next = rules.filter(item => item.id !== rule.id && (!rule.source_task_id || item.source_task_id !== rule.source_task_id));
  if (next.length >= 100) throw new Error('本机预览计划过多，请先移除不需要的预览');
  next.push(rule);
  wx.setStorageSync(PREFIX + scope, { version: 1, rules: next });
  return next;
}
function removePreview(wx, scope, id) {
  if (!scope) throw new Error('登录状态已变化');
  const rules = readPreviews(wx, scope).filter(rule => rule.id !== id);
  wx.setStorageSync(PREFIX + scope, { version: 1, rules });
  return rules;
}
function occursOn(rule, date) {
  return date >= rule.start_date && date <= rule.end_date &&
    (rule.repeat_mode === 'once' ? date === rule.start_date : rule.weekdays.includes(weekday(date)));
}
function buildWeek(today, selectedDate, goals, rows, previews = []) {
  const goalMap = new Map(goals.map(goal => [String(goal.id || goal._id), goal]));
  const allowedGoal = id => !id || (goalMap.has(id) && !['abandoned', 'deleted'].includes(goalMap.get(id).status));
  const rules = previews.filter(rule => !validateRule(rule) && allowedGoal(rule.goal_id) &&
    (!rule.goal_id || goalMap.get(rule.goal_id)?.status !== 'done'));
  const replacedTasks = new Set(rules.map(rule => rule.source_task_id).filter(Boolean));
  const cells = weekDates(today).map((date, index) => {
    const row = rows[date] || { state: 'loading', tasks: [] };
    const seen = new Set();
    const tasks = (row.tasks || []).filter(task => {
      const id = String(task.id || task._id || '');
      if (!id || seen.has(id) || replacedTasks.has(id) || (task.date && task.date !== date) || !allowedGoal(String(task.goal_id || '')) ||
          (goalMap.get(String(task.goal_id))?.status === 'done' && !task.completed)) return false;
      seen.add(id); return true;
    }).map(task => ({ ...task, key: 'task:' + String(task.id || task._id), id: String(task.id || task._id),
      date, goal_id: String(task.goal_id || ''), goalTitle: goalMap.get(String(task.goal_id))?.title || '独立任务',
      start_time: validTime(task.start_time) ? task.start_time : '', isPreview: false }));
    for (const rule of rules.filter(rule => occursOn(rule, date))) {
      const source = (row.tasks || []).find(task => String(task.id || task._id) === rule.source_task_id && (!task.date || task.date === date));
      tasks.push({ key: 'preview:' + rule.id + ':' + date,
      id: rule.source_task_id, preview_id: rule.id, title: rule.title, date, goal_id: rule.goal_id,
      goalTitle: goalMap.get(rule.goal_id)?.title || '本机计划', start_time: rule.start_time, completed: !!source?.completed,
      isPreview: true, isCloudPlan: !!rule.cloud, ruleLabel: ruleLabel(rule) });
    }
    tasks.sort((a, b) => (a.start_time || '99:99').localeCompare(b.start_time || '99:99') || a.title.localeCompare(b.title));
    return { date, weekday: WEEKDAYS[index], shortDate: date.slice(5).replace('-', '/'), dateLabel: dateLabel(date),
      isToday: date === today, isSelected: date === selectedDate, state: row.state,
      tasks, count: tasks.length, previewCount: tasks.filter(task => task.isPreview).length,
      segments: tasks.map(task => ({ key: task.key })), completedCount: tasks.filter(task => task.completed).length };
  });
  const selected = cells.find(day => day.date === selectedDate) || cells.find(day => day.date === today);
  return { cells, selected, rangeLabel: dateLabel(cells[0].date) + ' — ' + dateLabel(cells[6].date) };
}
module.exports = { WEEKDAYS, weekday, weekDates, dateLabel, ruleLabel, validateRule, readPreviews, savePreview, removePreview, occursOn, buildWeek };
