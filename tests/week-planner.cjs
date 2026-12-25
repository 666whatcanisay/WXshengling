const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const planner = require('../miniprogram/utils/weekPlanner');
const { memoryScheduleApi } = require('./helpers/schedule-api.cjs');
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const rule = () => ({ id: 'preview-a', title: '08点起床', goal_id: 'g', source_task_id: 'source-task',
  start_date: '2026-12-21', end_date: '2027-01-21', start_time: '08:00', repeat_mode: 'weekly', weekdays: [1,2,3,4,5] });
const goals = [{ id: 'g', title: '早起', status: 'active' }];
function readyWeek(date) { return Object.fromEntries(planner.weekDates(date).map(day => [day, { state: 'ready', tasks: [] }])); }

test('本周固定周一至周日七格，正确跨月、跨年和周日边界', () => {
  assert.deepEqual(planner.weekDates('2026-12-24'), ['2026-12-21','2026-12-22','2026-12-23','2026-12-24','2026-12-25','2026-12-26','2026-12-27']);
  assert.equal(planner.weekDates('2027-01-03')[0], '2026-12-28');
  assert.equal(planner.weekDates('2027-01-04')[0], '2027-01-04');
  assert.throws(() => planner.weekDates('2026-02-30'), /日期/);
});

test('任务数决定分格数，空日零格，同一天按时刻排序并过滤串日/重复任务', () => {
  const rows = readyWeek('2026-12-24');
  rows['2026-12-24'].tasks = [
    { id: 'late', goal_id: 'g', title: '阅读', start_time: '21:00', date: '2026-12-24' },
    { id: 'early', goal_id: 'g', title: '起床', start_time: '08:00', date: '2026-12-24' },
    { id: 'early', goal_id: 'g', title: '重复', date: '2026-12-24' },
    { id: 'wrong-date', goal_id: 'g', title: '别日', date: '2026-12-25' },
    { id: 'not-owned-goal', goal_id: 'missing', title: '不在当前目标中' },
  ];
  const view = planner.buildWeek('2026-12-24', '2026-12-24', goals, rows);
  assert.equal(view.cells.length, 7); assert.equal(view.selected.count, 2); assert.equal(view.selected.segments.length, 2);
  assert.deepEqual(view.selected.tasks.map(task => task.id), ['early', 'late']);
  assert.equal(view.cells[0].segments.length, 0); assert.equal(view.selected.isToday, true);
});

test('星期一至五排期排除周末，替代原任务一次，不伪造每日云端记录', () => {
  const rows = readyWeek('2026-12-24');
  rows['2026-12-24'].tasks = [{ id: 'source-task', goal_id: 'g', title: '原任务' }];
  const view = planner.buildWeek('2026-12-24', '2026-12-26', goals, rows, [rule()]);
  assert.deepEqual(view.cells.map(day => day.count), [1,1,1,1,1,0,0]);
  assert.equal(view.cells[3].tasks[0].isPreview, true);
  assert.equal(view.selected.count, 0); assert.equal(rows['2026-12-24'].tasks.length, 1);
  assert.equal(planner.ruleLabel(rule()), '周一至周五 08:00');
  assert.equal(planner.buildWeek('2026-12-24','2026-12-24',[{ ...goals[0], status: 'done' }],readyWeek('2026-12-24'),[rule()]).selected.count, 0);
});

test('仅当天、起止日期和读取失败有独立语义，失败不当作空日', () => {
  const rows = readyWeek('2026-12-24'); rows['2026-12-22'] = { state: 'error', tasks: [] };
  const once = { ...rule(), repeat_mode: 'once', start_date: '2026-12-24', end_date: '2026-12-24' };
  const view = planner.buildWeek('2026-12-24', '2026-12-22', goals, rows, [once]);
  assert.equal(view.selected.state, 'error'); assert.equal(view.cells[3].count, 1); assert.equal(view.cells[4].count, 0);
  assert.equal(planner.validateRule({ ...rule(), weekdays: [] }), '请至少选择一个星期');
});

test('本机预览按账号隔离，重设同一任务替换原预览，移除后不影响其他计划', () => {
  const storage = new Map(); const wx = { getStorageSync: key => clone(storage.get(key)), setStorageSync: (key, value) => storage.set(key, clone(value)) };
  planner.savePreview(wx, 'account-a', rule());
  assert.equal(planner.readPreviews(wx, 'account-b').length, 0);
  planner.savePreview(wx, 'account-a', { ...rule(), id: 'replacement', start_time: '09:00' });
  planner.savePreview(wx, 'account-a', { ...rule(), id: 'independent', source_task_id: '', title: '阅读' });
  assert.equal(planner.readPreviews(wx, 'account-a').length, 2);
  const left = planner.removePreview(wx, 'account-a', 'replacement');
  assert.equal(left.length, 1); assert.equal(left[0].title, '阅读');
  assert.throws(() => planner.savePreview(wx, '', rule()), /登录/);
  const bad = { getStorageSync: () => ({ version: 1, rules: [{}] }), setStorageSync() { throw Error('must not reset'); } };
  assert.throws(() => planner.savePreview(bad, 'a', rule()), /读取失败/);
});

function page(api = {}) {
  const file = path.join(__dirname, '../miniprogram/pages/goals/goals.js'), requireLocal = createRequire(file);
  let page; const storage = new Map(); const calls = [];
  const app = { globalData: { currentOpenid: 'owner', userInfo: { id: 'user', openid: 'owner' } } };
  const wx = new Proxy({ getStorageSync: key => clone(storage.get(key)), setStorageSync: (key, value) => storage.set(key, clone(value)),
    showToast() {}, navigateTo: value => calls.push(value) }, { get: (target, name) => target[name] || (() => {}) });
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), { Page: definition => { page = definition; }, getApp: () => app, wx,
    require: name => name.endsWith('/cloudApi') ? { ...memoryScheduleApi(), tasks: async () => [], ...api } : requireLocal(name), console, Date });
  page.data = clone(page.data); page.setData = values => Object.assign(page.data, clone(values));
  page.syncGoalSession(); page._todayStr = () => '2026-12-24'; page.data.goals = clone(goals); page.data.loading = false;
  return { page, app, calls, storage };
}

test('七天读取可局部失败，点击日期读取缓存，未来日期链接保留所选日期', async () => {
  let reads = 0;
  const { page: p, calls } = page({ tasks: async ({ date }) => {
    reads++; if (date === '2026-12-22') throw Error('offline');
    return date === '2026-12-25' ? [{ id: 'future', title: '阅读', goal_id: 'g', date }] : [];
  } });
  await p.loadWeekTasks(); assert.equal(reads, 7);
  assert.equal(p.data.weekDays[1].state, 'error');
  p.selectCalendarDate({ currentTarget: { dataset: { date: '2026-12-25' } } });
  assert.equal(reads, 7); assert.equal(p.data.selectedDay.tasks.length, 1);
  p.openDailyTask({ currentTarget: { dataset: { key: p.data.selectedDay.tasks[0].key } } });
  assert.match(calls[0].url, /date=2026-12-25&task=future/);
});

test('目标刷新取得的新今日任务同步到日历，不保留旧的空缓存', async () => {
  const { page: p } = page({ goals: async () => goals,
    tasks: async ({ date }) => [{ id: 'new-task', goal_id: 'g', title: '刚添加的任务', date }] });
  p._weekRows = readyWeek('2026-12-24'); p.rebuildWeek();
  assert.equal(p.data.selectedDay.count, 0);
  await p.loadGoals(); assert.equal(p.data.selectedDay.count, 1);
});

test('迟到的整周响应不能进入新账号或离开的页面', async () => {
  const resolves = [];
  const { page: p, app } = page({ tasks: () => new Promise(resolve => resolves.push(resolve)) });
  const pending = p.loadWeekTasks();
  app.globalData.userInfo = { ...app.globalData.userInfo, id: 'new-account' }; p.syncGoalSession();
  resolves.forEach(resolve => resolve([{ id: 'old', title: '旧账号任务' }])); await pending;
  assert.equal(p.data.weekDays.length, 0);
  const other = page({ tasks: () => new Promise(resolve => resolves.push(resolve)) });
  resolves.length = 0; const hidden = other.page.loadWeekTasks(); other.page.onHide();
  resolves.forEach(resolve => resolve([])); await hidden;
  assert.equal(other.page.data.weekLoading, false);
});

test('排期经云端确认后显示标记，详细任务开关不写真实任务', async () => {
  const { page: p } = page();
  p._weekRows = readyWeek('2026-12-24'); p.rebuildWeek(); p.openPlanEditor();
  await p.savePlanPreview({ detail: rule() });
  assert.equal(p.data.weekPreviewCount, 0); assert.equal(p.data.selectedDay.count, 1);
  assert.equal(p.data.selectedDay.tasks[0].isCloudPlan, true);
  p.openDetailedTasks(); assert.equal(p.data.showDetails, true);
  p.closeDetailedTasks(); assert.equal(p.data.showDetails, false);
  p.editCalendarPlan({ currentTarget: { dataset: { key: p.data.selectedDay.tasks[0].key } } });
  await p.removePlanPreview({ detail: { id: p.data.plannerDraft.id } }); assert.equal(p.data.selectedDay.count, 0);
});

test('星期选择器支持工作日、每天与单独切换，空选择不能提交', () => {
  const file = path.join(__dirname, '../miniprogram/components/schedule-editor/index.js');
  let definition; vm.runInNewContext(fs.readFileSync(file, 'utf8'), { Component: value => { definition = value; }, require: createRequire(file) });
  const emitted = []; const component = { ...definition.methods, properties: { draft: rule(), goals },
    data: clone(definition.data), setData(value) { Object.assign(this.data, clone(value)); }, triggerEvent(name, value) { emitted.push({ name, value }); } };
  definition.observers['visible,draft'].call(component, true, rule());
  component.onPreset({ currentTarget: { dataset: { preset: 'everyday' } } }); assert.equal(component.data.weekdays.length, 7);
  component.onPreset({ currentTarget: { dataset: { preset: 'weekdays' } } }); assert.deepEqual(component.data.weekdays, [1,2,3,4,5]);
  for (let day = 1; day <= 5; day++) component.onDay({ currentTarget: { dataset: { day } } });
  component.submit(); assert.equal(emitted.length, 0); assert.match(component.data.error, /星期/);
  component.onRepeat({ currentTarget: { dataset: { mode: 'once' } } }); component.submit();
  assert.equal(emitted[0].name, 'preview'); assert.equal(emitted[0].value.end_date, rule().start_date);
});

test('排期编辑器保留跨月期限，不受所属目标结束日上限约束', () => {
  const file = path.join(__dirname, '../miniprogram/components/schedule-editor/index.js');
  let definition; vm.runInNewContext(fs.readFileSync(file, 'utf8'), { Component: value => { definition = value; }, require: createRequire(file) });
  const emitted = [], draft = { ...rule(), end_date: '2027-03-31' };
  const component = { ...definition.methods, properties: { draft, goals: [{ ...goals[0], start_date: '2026-12-21', end_date: '2027-01-21' }] },
    data: clone(definition.data), setData(value) { Object.assign(this.data, clone(value)); }, triggerEvent(name, value) { emitted.push({ name, value }); } };
  definition.observers['visible,draft'].call(component, true, draft);
  component.onTime({ detail: { value: '07:30' } }); component.submit();
  assert.equal(emitted.length, 1); assert.equal(emitted[0].value.id, draft.id);
  assert.equal(emitted[0].value.end_date, '2027-03-31'); assert.equal(emitted[0].value.start_time, '07:30');
  component.onStartDate({ detail: { value: '2027-04-01' } }); assert.equal(component.data.endDate, '2027-04-01');
  component.onEndDate({ detail: { value: '2027-03-31' } }); component.submit();
  assert.equal(emitted.length, 1); assert.match(component.data.error, /日期/);
});
