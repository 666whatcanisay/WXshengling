const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { offlineCloudbase } = require('./helpers/offline-cloudbase.cjs');
const { createService } = require('../cloudfunctions/app/lib/taskTimeService');
const times = require('../miniprogram/utils/taskTime');
const { memoryScheduleApi } = require('./helpers/schedule-api.cjs');
const clone = x => x === undefined ? undefined : JSON.parse(JSON.stringify(x));
const payload = () => ({ task_id: 't', request_id: 'set-time-test', expected_version: 0,
  start_time: '08:00', reminder_repeat: 'daily', reminder_end_date: '2027-01-21' });
function backend(t, hooks = {}) {
  const env = offlineCloudbase({ users: [{ _id: 'u', _openid: 'owner', status: 'active' }],
    goals: [{ _id: 'g', _openid: 'owner', status: 'active', end_date: '2027-01-21' }],
    tasks: [{ _id: 't', _openid: 'owner', goal_id: 'g', date: '2026-12-23', title: '起床', completed: false, xp_reward: 20 }] },
  { serialTransactions: true, snapshotIsolation: true, ...hooks });
  t.after(env.close);
  const service = createService(env.cloud);
  return { env, call: (data = payload(), owner = 'owner', user = 'u') => service.setTaskTime(owner, user, data) };
}

test('时间保存可重复确认且不改任务奖励/日期，冲突编号不能覆盖', async t => {
  const { env, call } = backend(t);
  const replies = await Promise.all(Array.from({ length: 4 }, () => call()));
  assert(replies.every(r => r.success && r.schedule_version === 1 && r.start_time === '08:00'));
  assert.equal(env.rows.tasks.length, 1);
  assert.equal(env.rows.tasks[0].xp_reward, 20);
  assert.equal(env.rows.tasks[0].date, '2026-12-23');
  assert.equal((await call({ ...payload(), start_time: '09:00' })).rejected, true);
  assert.equal((await call({ ...payload(), request_id: 'other', start_time: '09:00' })).rejected, true);
  assert.equal(env.rows.tasks[0].start_time, '08:00');
  const cleared = await call({ ...payload(), request_id: 'clear', expected_version: 1, start_time: '', reminder_repeat: 'none' });
  assert.equal(cleared.success, true);
  assert.equal(env.rows.tasks[0].start_time, '');
  assert.equal(env.rows.tasks[0].reminder_end_date, '');
});

test('越权、旧账号、封禁、已完成任务和结束目标均不能修改时间', async t => {
  const { env, call } = backend(t);
  assert.equal((await call(payload(), 'intruder')).code, -1);
  assert.equal((await call(payload(), 'owner', 'old-user')).code, -1);
  env.rows.users[0].status = 'banned'; assert.equal((await call()).code, -1);
  env.rows.users[0].status = 'active';
  env.rows.tasks[0]._openid = 'other'; assert.equal((await call()).rejected, true);
  env.rows.tasks[0]._openid = 'owner'; env.rows.tasks[0].completed = true; assert.equal((await call()).rejected, true);
  env.rows.tasks[0].completed = false;
  for (const status of ['done', 'deleted', 'abandoned']) {
    env.rows.goals[0].status = status; assert.equal((await call()).rejected, true);
  }
  assert.equal(env.rows.tasks[0].schedule_version, undefined);
});

test('错误时刻、重复规则和超出周期的截止日期被拒绝', async t => {
  const { call } = backend(t);
  for (const start_time of ['24:00', '8:00', '08:60', null, 800]) assert.equal((await call({ ...payload(), start_time })).rejected, true);
  for (const reminder_end_date of ['2026-02-30', '2026-12-22', '2027-01-22']) assert.equal((await call({ ...payload(), reminder_end_date })).rejected, true);
  assert.equal((await call({ ...payload(), reminder_repeat: 'weekly' })).rejected, true);
  assert.equal((await call({ ...payload(), start_time: '', reminder_repeat: 'daily' })).rejected, true);
  assert.equal((await call({ ...payload(), start_time: '00:00', reminder_repeat: 'none' })).success, true);
});

test('写入失败会回滚，已确认请求在任务完成后仍可取回原回执', async t => {
  const first = backend(t, { beforeRequest(command, args) {
    if (command === 'database.modifyDocument' && args.collectionName === 'tasks') throw Error('write failed');
  } });
  await assert.rejects(first.call(), /write failed/);
  assert.equal(first.env.rows.tasks[0].start_time, undefined);
  const { env, call } = backend(t);
  await call(); env.rows.tasks[0].completed = true; env.rows.goals[0].status = 'done';
  assert.equal((await call()).success, true);
});

test('日历使用北京时间和秒时间戳，重复到最后一天，过点从明天开始', () => {
  const task = { ...payload(), id: 't', title: '起床', date: '2026-12-23' };
  const now = Date.parse('2026-12-23T08:01:00+08:00');
  const { method, options } = times.calendarOptions(task, { title: '早起' }, now);
  assert.equal(method, 'addPhoneRepeatCalendar');
  assert.equal(options.startTime, Date.parse('2026-12-24T08:00:00+08:00') / 1000);
  assert.equal(options.repeatEndTime, Date.parse('2027-01-21T23:59:59+08:00') / 1000);
  assert.equal(options.repeatInterval, 'day'); assert.equal(options.alarmOffset, 0); assert.equal(options.alarm, true);
  assert.throws(() => times.calendarOptions({ ...task, reminder_repeat: 'none' }, {}, now), /已过/);
  assert.throws(() => times.calendarOptions({ ...task, reminder_end_date: '2026-12-23' }, {}, now), /已结束/);
  const future = times.calendarOptions({ ...task, reminder_repeat: 'none', date: '2026-12-25', start_time: '00:00' }, {}, now);
  assert.equal(future.method, 'addPhoneCalendar');
  assert.equal(future.options.startTime, Date.parse('2026-12-25T00:00:00+08:00') / 1000);
});

function page(api = {}, storage = new Map()) {
  const file = path.join(__dirname, '../miniprogram/pages/goal-detail/goal-detail.js');
  const requireLocal = createRequire(file);
  let definition;
  const app = { globalData: { currentOpenid: 'owner', userInfo: { id: 'u', openid: 'owner' } } };
  const calls = { saves: [], creates: [], calendars: [], toasts: [] };
  const goal = { _id: 'g', title: '早起', status: 'active', end_date: '2027-01-21' };
  let records = [{ id: 't', goal_id: 'g', title: '起床', date: '2026-12-23', completed: false, xp_reward: 20 }];
  const wx = new Proxy({ getStorageSync: key => clone(storage.get(key)), setStorageSync: (key, value) => storage.set(key, clone(value)),
    removeStorageSync: key => storage.delete(key), showToast: options => calls.toasts.push(options), canIUse: () => true,
    addPhoneCalendar: options => calls.calendars.push(options), addPhoneRepeatCalendar: options => calls.calendars.push(options),
  }, { get: (target, name) => target[name] || (() => {}) });
  const cloudApi = { ...memoryScheduleApi(), goalDetail: async () => clone(goal), tasks: async () => clone(records),
    createTask: async value => { calls.creates.push(value); return { success: true, id: 'new-task' }; },
    setTaskTime: async value => {
      calls.saves.push(clone(value));
      records = records.map(t => t.id === value.task_id ? { ...t, ...value, schedule_version: 1 } : t);
      return { ...value, success: true, schedule_version: 1 };
    }, ...api };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), { Page: value => { definition = value; },
    require: name => name.endsWith('/cloudApi') ? cloudApi : requireLocal(name), getApp: () => app, wx, Date, console, setTimeout() {} });
  definition.data = clone(definition.data);
  definition.setData = function(values, callback) { Object.assign(this.data, clone(values)); if (callback) callback(); };
  definition.data.goalId = 'g'; definition.data.selectedDate = '2026-12-23'; definition.data.goal = clone(goal);
  definition.data.tasks = clone(records); definition.detailSession();
  return { page: definition, app, wx, calls, storage };
}
const event = id => ({ currentTarget: { dataset: { id } } });

test('已有任务修改时间可重新读取并按时间排序，未设置时间排最后', async () => {
  const { page: p, calls, storage } = page();
  p.openTaskTime(event('t')); p.onStartTime({ detail: { value: '08:00' } });
  p.onReminderRepeat({ currentTarget: { dataset: { repeat: 'daily' } } });
  assert.equal(p.data.taskReminderEnd, '2027-01-21');
  await p.saveTaskTime();
  assert.equal(calls.saves.length, 1); assert.equal(p.data.tasks[0].start_time, '08:00');
  assert.equal(p.data.showTime, false); assert.equal(storage.size, 0);
  p.data.tasks = [{ title: '无时间' }, { title: '下午', start_time: '14:00' }, { title: '早上', start_time: '08:00' }];
  p.applyFilter(); assert.deepEqual(p.data.filteredTasks.map(t => t.title), ['早上', '下午', '无时间']);
});

test('保存回执丢失保留原请求，重开继续确认；错任务回执不能报成功', async () => {
  const requests = []; let lost = true;
  const { page: p } = page({ setTaskTime: async value => {
    requests.push(clone(value)); if (lost) throw Error('lost response'); return { ...value, success: true, schedule_version: 1 };
  } });
  p.openTaskTime(event('t')); p.onStartTime({ detail: { value: '08:00' } }); await p.saveTaskTime();
  assert.equal(p.data.timeSavePending, true); assert.match(p.data.timeError, /待确认/);
  p.cancelTaskTime(); p.openTaskTime(event('t')); lost = false; await p.saveTaskTime();
  assert.deepEqual(requests[0], requests[1]); assert.equal(p.data.showTime, false);
  const bad = page({ setTaskTime: async value => ({ ...value, task_id: 'other', success: true, schedule_version: 1 }) }).page;
  bad.openTaskTime(event('t')); bad.onStartTime({ detail: { value: '09:00' } }); await bad.saveTaskTime();
  assert.equal(bad.data.timeSavePending, true); assert.match(bad.data.timeError, /待确认/);
});

test('保存期间换账号，旧回执不清除原账号待确认记录或更新新页面', async () => {
  let resolve;
  const { page: p, app, storage } = page({ setTaskTime: () => new Promise(r => { resolve = r; }) });
  p.openTaskTime(event('t')); p.onStartTime({ detail: { value: '08:00' } }); const run = p.saveTaskTime();
  app.globalData.userInfo = { id: 'other', openid: 'owner' }; p.onShow();
  resolve({ success: true }); await run;
  assert.equal(p.data.accountChanged, true); assert.equal(p.data.showTime, false); assert.equal(storage.size, 1);
});

test('新任务时间保存失败后使用原创建编号重试，不重复创建不同任务', async () => {
  let lost = true; const saves = [];
  const { page: p, calls, storage } = page({ setTaskTime: async value => {
    saves.push(clone(value)); if (lost) throw Error('network'); return { ...value, success: true, schedule_version: 1 };
  } });
  p.showAddTask(); p.data.taskTitle = '阅读'; p.onStartTime({ detail: { value: '21:00' } });
  await p.submitTask(); assert.equal(p.data.taskCreationPending, true);
  lost = false; await p.submitTask();
  assert.equal(calls.creates.length, 2);
  assert.equal(calls.creates[0].request_id, calls.creates[1].request_id);
  assert.deepEqual(saves[0], saves[1]); assert.equal(storage.size, 0);
});

test('日历仅在用户点按后调用，失败不标记成功，成功后阻止本机重复添加', () => {
  const { page: p, calls } = page();
  p.data.tasks[0] = { ...p.data.tasks[0], date: '2099-01-01', start_time: '08:00', reminder_repeat: 'none' };
  assert.equal(calls.calendars.length, 0);
  p.addTaskCalendar(event('t')); assert.equal(calls.calendars.length, 1);
  p.addTaskCalendar(event('t')); assert.equal(calls.calendars.length, 1);
  calls.calendars[0].fail({}); calls.calendars[0].complete();
  p.addTaskCalendar(event('t')); assert.equal(calls.calendars.length, 2);
  calls.calendars[1].success(); calls.calendars[1].complete();
  p.addTaskCalendar(event('t')); assert.equal(calls.calendars.length, 2);
});

test('新增任务原窗支持单选星期、工作日、每天，全部取消回到仅当天', () => {
  const { page: p } = page(); p.showAddTask();
  p.toggleTaskWeekday({ currentTarget: { dataset: { day: 1 } } });
  assert.equal(p.data.taskExecutionMode, 'weekly'); assert.deepEqual(p.data.taskExecutionDays, [1]);
  assert.equal(p.data.taskStartTime, '08:00');
  p.presetTaskWeekdays({ currentTarget: { dataset: { preset: 'weekdays' } } });
  assert.deepEqual(p.data.taskExecutionDays, [1,2,3,4,5]);
  p.presetTaskWeekdays({ currentTarget: { dataset: { preset: 'everyday' } } });
  assert.equal(p.data.taskExecutionDays.length, 7);
  for (let day = 1; day <= 7; day++) p.toggleTaskWeekday({ currentTarget: { dataset: { day } } });
  assert.equal(p.data.taskExecutionMode, 'once'); assert.deepEqual(p.data.taskExecutionDays, []);
});

test('新增星期计划云端确认后缓存并按执行日展示，重复点击不重复添加', async () => {
  const { page: p, calls, storage } = page(); p.showAddTask(); p.data.taskTitle = '工作日起床';
  p.presetTaskWeekdays({ currentTarget: { dataset: { preset: 'weekdays' } } });
  await p.submitTask(); await p.submitTask();
  assert.equal(calls.creates.length, 0); assert.equal(calls.saves.length, 0); assert.equal(p.data.showAdd, false);
  const saved = [...storage.values()].find(value => Array.isArray(value.rules));
  assert.equal(saved.rules.length, 1); assert.deepEqual(saved.rules[0].weekdays, [1,2,3,4,5]);
  assert.equal(p.data.tasks.filter(task => task.isLocalPreview).length, 1);
  p.refreshPreviewLabels(); assert.equal(p.data.tasks.filter(task => task.isLocalPreview).length, 1);
  p.data.selectedDate = '2026-12-26'; p.refreshPreviewLabels();
  assert.equal(p.data.tasks.filter(task => task.isLocalPreview).length, 0);
  p.data.selectedDate = '2026-12-28'; p.refreshPreviewLabels();
  assert.equal(p.data.tasks.filter(task => task.isLocalPreview).length, 1);
});

test('云端星期排期可编辑与移除，展示行不误结算任务或写手机日历', async () => {
  let checkins = 0;
  const { page: p, calls } = page({ taskCheckin: async () => { checkins++; return { success: true }; } });
  p.showAddTask(); p.data.taskTitle = '起床预览';
  p.presetTaskWeekdays({ currentTarget: { dataset: { preset: 'weekdays' } } }); await p.submitTask();
  const local = p.data.tasks.find(task => task.isLocalPreview);
  await p.checkinTask(event(local.id)); p.addTaskCalendar(event(local.id));
  assert.equal(checkins, 0); assert.equal(calls.calendars.length, 0);
  p.openTaskTime(event(local.id));
  assert.equal(p.data.showTime, false); assert.equal(p.data.showWeekPlanner, true);
  assert.equal(p.data.weekPlannerDraft.id, local.preview_id);
  await p.removeWeekPreview({ detail: { id: local.preview_id } });
  assert.equal(p.data.tasks.some(task => task.isLocalPreview), false);
  assert.equal(p.data.tasks[0].id, 't');
});

test('云端排期保存失败保留表单，不转成旧单次任务创建', async () => {
  const { page: p, calls } = page({ saveTaskSchedule: async () => { throw Error('network'); } }); p.showAddTask(); p.data.taskTitle = '周计划';
  p.presetTaskWeekdays({ currentTarget: { dataset: { preset: 'weekdays' } } });
  await p.submitTask();
  assert.equal(p.data.showAdd, true); assert.equal(p.data.taskTitle, '周计划');
  assert.deepEqual(p.data.taskExecutionDays, [1,2,3,4,5]); assert.equal(p.data.submittingTask, false);
  assert.equal(calls.creates.length, 0); assert.equal(calls.saves.length, 0);
});

test('原云端待确认任务锁定星期选择，仍确认原编号', async () => {
  let fail = true; const requests = [];
  const { page: p } = page({ createTask: async value => { requests.push(clone(value)); if (fail) throw Error('timeout'); return { success: true, id: 'new' }; } });
  p.showAddTask(); p.data.taskTitle = '原任务'; await p.submitTask();
  assert.equal(p.data.taskCreationPending, true);
  p.presetTaskWeekdays({ currentTarget: { dataset: { preset: 'weekdays' } } });
  p.toggleTaskWeekday({ currentTarget: { dataset: { day: 1 } } });
  assert.equal(p.data.taskExecutionMode, 'once'); assert.deepEqual(p.data.taskExecutionDays, []);
  fail = false; await p.submitTask();
  assert.deepEqual(requests[0], requests[1]);
});

test('切换账号后旧新增星期表单不能保存到任一账号', async () => {
  const { page: p, app, storage, calls } = page(); p.showAddTask(); p.data.taskTitle = '旧账号计划';
  p.presetTaskWeekdays({ currentTarget: { dataset: { preset: 'weekdays' } } });
  app.globalData.userInfo = { id: 'different', openid: 'owner' };
  await p.submitTask(); p.onShow();
  assert.equal(storage.size, 0); assert.equal(calls.creates.length, 0);
  assert.equal(p.data.showAdd, false); assert.deepEqual(p.data.taskExecutionDays, []);
});

test('星期任务可持续到目标结束日之后，跨周跨月并包含截止当天', async () => {
  const { page: p, calls, storage } = page(); p.showAddTask(); p.data.taskTitle = '长期起床计划';
  p.presetTaskWeekdays({ currentTarget: { dataset: { preset: 'weekdays' } } });
  p.toggleTaskWeekday({ currentTarget: { dataset: { day: 5 } } });
  p.onTaskExecutionStart({ detail: { value: '2026-12-24' } });
  p.onTaskExecutionEnd({ detail: { value: '2027-03-31' } });
  await p.submitTask();
  const saved = [...storage.values()].find(value => Array.isArray(value.rules));
  assert.equal(saved.rules[0].start_date, '2026-12-24'); assert.equal(saved.rules[0].end_date, '2027-03-31');
  assert.equal(calls.creates.length, 0); assert.equal(calls.saves.length, 0); assert.equal(calls.calendars.length, 0);
  for (const [date, expected] of [['2026-12-23',0], ['2026-12-24',1], ['2026-12-25',0], ['2026-12-26',0],
    ['2026-12-28',1], ['2027-01-04',1], ['2027-01-25',1], ['2027-02-01',1], ['2027-03-31',1], ['2027-04-01',0]]) {
    p.data.selectedDate = date; p.refreshPreviewLabels();
    const local = p.data.tasks.filter(task => task.isLocalPreview);
    assert.equal(local.length, expected, date);
    if (expected) assert.equal(local[0].start_time, '08:00');
  }
  assert.equal(p.data.goal.end_date, '2027-01-21');
  assert.match(p.data.localWeekNotice, /2027-03-31/);
});

test('单独选择排期开始日，非法截止不保存，新弹窗恢复为所选任务日期', async () => {
  const { page: p, storage, calls } = page(); p.showAddTask(); p.data.taskTitle = '下个月开始';
  p.presetTaskWeekdays({ currentTarget: { dataset: { preset: 'weekdays' } } });
  p.onTaskExecutionStart({ detail: { value: '2027-02-01' } });
  assert.equal(p.data.taskExecutionEnd, '2027-02-01');
  p.onTaskExecutionEnd({ detail: { value: '2027-01-31' } });
  await p.submitTask(); assert.equal(storage.size, 0); assert.equal(p.data.showAdd, true);
  assert.match(calls.toasts.at(-1).title, /日期/);
  p.onTaskExecutionEnd({ detail: { value: '2027-03-31' } }); await p.submitTask();
  assert.equal(p.data.tasks.some(task => task.isLocalPreview), false);
  p.data.selectedDate = '2027-02-01'; p.refreshPreviewLabels();
  assert.equal(p.data.tasks.filter(task => task.isLocalPreview).length, 1);
  p.showAddTask(); assert.equal(p.data.taskExecutionStart, '2027-02-01');
  assert.ok(p.data.taskExecutionEnd >= p.data.taskExecutionStart);
});
