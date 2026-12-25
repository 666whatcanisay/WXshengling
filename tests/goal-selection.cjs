const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');

const file = path.join(__dirname, '../miniprogram/pages/goals/goals.js');
const localRequire = createRequire(file);
const plain = value => JSON.parse(JSON.stringify(value));
const event = id => ({ currentTarget: { dataset: { id } } });
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

function fixture(overrides = {}) {
  let page;
  let records = [
    { id: 'a', title: '晨跑', status: 'active', todayTasks: [{ id: 'task-a', title: '跑步', done: false }] },
    { id: 'b', title: '阅读', status: 'active', todayTasks: [] },
    { id: 'c', title: '早睡', status: 'done', todayTasks: [] },
  ];
  const app = { globalData: { currentOpenid: 'owner', userInfo: { id: 'account', openid: 'owner' } } };
  const calls = { menus: [], modals: [], deletes: [], navigations: [], toasts: [], reads: 0, checkins: 0 };
  const api = {
    goals: async () => { calls.reads++; return plain(records); }, tasks: async () => [],
    deleteGoal: async id => { calls.deletes.push(id); records = records.filter(g => g.id !== id); return { success: true }; },
    taskCheckin: async () => { calls.checkins++; return { success: true }; },
    ...overrides,
  };
  const wx = new Proxy({
    showActionSheet: options => calls.menus.push(options), showModal: options => calls.modals.push(options),
    showToast: options => calls.toasts.push(options), navigateTo: options => calls.navigations.push(options),
    getStorageSync: () => undefined,
  }, { get: (target, key) => target[key] || (() => {}) });
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), {
    Page: value => { page = value; }, require: name => name.endsWith('/cloudApi') ? api : localRequire(name),
    wx, getApp: () => app, console: { log() {}, error() {} },
  }, { filename: file });
  page.data = plain(page.data);
  page.setData = values => Object.assign(page.data, plain(values));
  page.syncGoalSession();
  page.setData({ goals: plain(records), completedGoalCount: 1, loading: false });
  const choose = id => page.onGoalLongPress(event(id));
  const confirm = () => { page.confirmDeleteGoals(); return calls.modals.at(-1).success({ confirm: true }); };
  return { page, app, calls, choose, confirm, api };
}

test('长按直接选中当前目标，不弹菜单、不写云端；取消后普通点按仍打开详情', () => {
  const { page, calls } = fixture();
  page.goDetail(event('a'));
  assert.match(calls.navigations[0].url, /id=a$/);
  page.onGoalLongPress(event('a'));
  assert.equal(calls.menus.length, 0);
  assert.equal(page.data.goalSelectionMode, 'multiple');
  assert.deepEqual(page.data.selectedGoalIds, ['a']);
  assert.equal(page.data.goals.find(g => g.id === 'a').isSelected, true);
  page.onGoalLongPress(event('b'));
  assert.deepEqual(page.data.selectedGoalIds, ['a', 'b']);
  page.onGoalLongPress(event('a'));
  assert.deepEqual(page.data.selectedGoalIds, ['a', 'b']);
  page.cancelGoalSelection();
  assert.equal(page.data.goalSelectionMode, '');
  assert.equal(calls.deletes.length, 0);
  page.goDetail(event('b'));
  assert.equal(calls.navigations.length, 2);
});

test('长按后点按可累加或取消勾选；选择期间不导航、不打开创建或触发打卡', async () => {
  const { page, calls, choose } = fixture();
  choose('a');
  page.goDetail(event('b'));
  assert.deepEqual(page.data.selectedGoalIds, ['a', 'b']);
  page.goDetail(event('b'));
  assert.deepEqual(page.data.selectedGoalIds, ['a']);
  choose('a'); page.goDetail(event('b'));
  assert.deepEqual(page.data.selectedGoalIds, ['a', 'b']);
  page.showCreateForm();
  await page.toggleTodayTask({ currentTarget: { dataset: { goalid: 'a', taskid: 'task-a' } } });
  assert.equal(page.data.showForm, false);
  assert.equal(calls.checkins, 0);
  assert.equal(calls.navigations.length, 0);
  page.cancelGoalSelection();
  assert.equal(page.data.goalSelectionMode, '');
  assert.equal(page.data.goals.some(g => g.isSelected), false);
});

test('取消最后一个勾选自动退出，当前点击不打开详情，再长按可重新选择', () => {
  const { page, calls, choose } = fixture();
  choose('a'); page.goDetail(event('b'));
  page.goDetail(event('a'));
  assert.equal(page.data.goalSelectionMode, 'multiple');
  page.goDetail(event('b'));
  assert.deepEqual(page.data.selectedGoalIds, []);
  assert.equal(page.data.goalSelectionMode, '');
  assert.equal(page.data.goals.some(g => g.isSelected), false);
  assert.equal(calls.navigations.length, 0);
  page.goDetail(event('a'));
  assert.equal(calls.navigations.length, 1);
  choose('b');
  assert.equal(page.data.goalSelectionMode, 'multiple');
  assert.deepEqual(page.data.selectedGoalIds, ['b']);
});

test('全选仅包括可见目标，展开后可选择已完成目标，收起会去掉隐藏的选择', () => {
  const { page, choose } = fixture();
  choose('a'); page.selectAllGoals();
  assert.deepEqual(page.data.selectedGoalIds, ['a', 'b']);
  assert.equal(page.data.allVisibleGoalsSelected, true);
  page.toggleCompletedGoals();
  assert.equal(page.data.allVisibleGoalsSelected, false);
  page.selectAllGoals();
  assert.deepEqual(page.data.selectedGoalIds, ['a', 'b', 'c']);
  page.toggleCompletedGoals();
  assert.deepEqual(page.data.selectedGoalIds, ['a', 'b']);
  page.selectAllGoals();
  assert.deepEqual(page.data.selectedGoalIds, []);
  assert.equal(page.data.goalSelectionMode, '');
  page.toggleCompletedGoals(); choose('c'); page.toggleCompletedGoals();
  assert.deepEqual(page.data.selectedGoalIds, []);
  assert.equal(page.data.goalSelectionMode, '');
});

test('刷新保留仍存在的选择，删去失效选择，不自动选择新目标', async () => {
  const { page, choose } = fixture({ goals: async () => [{ id: 'b', status: 'active' }, { id: 'new', status: 'active' }, { id: 'deleted', status: 'deleted' }] });
  choose('a'); page.goDetail(event('b'));
  await page.loadGoals();
  assert.deepEqual(page.data.selectedGoalIds, ['b']);
  assert.equal(page.data.goals.length, 2);
  assert.equal(page.data.goals.find(g => g.id === 'new').isSelected, false);
});

test('删除需确认；取消、改变选择、退出选择后的旧确认均不执行删除', async () => {
  const { page, calls, choose } = fixture();
  choose('a'); page.confirmDeleteGoals();
  const first = calls.modals.at(-1);
  await first.success({ confirm: false });
  assert.equal(calls.deletes.length, 0);
  page.confirmDeleteGoals();
  const old = calls.modals.at(-1);
  page.goDetail(event('b'));
  await old.success({ confirm: true });
  assert.equal(calls.deletes.length, 0);
  page.confirmDeleteGoals();
  const canceled = calls.modals.at(-1);
  page.cancelGoalSelection();
  await canceled.success({ confirm: true });
  assert.equal(calls.deletes.length, 0);
});

test('批量删除仅移除确认成功项并更新完成目标数；重复点击不重复提交', async () => {
  const pending = deferred();
  const ids = [];
  const { page, calls, choose } = fixture({ deleteGoal: async id => { ids.push(id); if (id === 'a') return pending.promise; return { success: true }; } });
  choose('a'); page.toggleCompletedGoals(); page.goDetail(event('c'));
  page.confirmDeleteGoals(); page.confirmDeleteGoals();
  assert.equal(calls.modals.length, 1);
  const run = calls.modals[0].success({ confirm: true });
  page.confirmDeleteGoals(); page.cancelGoalSelection(); page.selectAllGoals(); page.goDetail(event('b'));
  await page.loadGoals();
  assert.equal(calls.reads, 0);
  assert.equal(page.data.deletingGoals, true);
  assert.deepEqual(ids, ['a']);
  pending.resolve({ success: true });
  await run;
  await calls.modals[0].success({ confirm: true });
  assert.deepEqual(ids, ['a', 'c']);
  assert.deepEqual(page.data.goals.map(g => g.id), ['b']);
  assert.equal(page.data.completedGoalCount, 0);
  assert.equal(page.data.goalDeleteProgress, 2);
  assert.equal(page.data.goalSelectionMode, '');
  assert.equal(page.data.deletingGoals, false);
});

test('中途失败停止后续请求，保留未确认项并允许只重试剩余项', async () => {
  const ids = [];
  let fail = true;
  const { page, choose, confirm } = fixture({ deleteGoal: async id => {
    ids.push(id); if (id === 'b' && fail) throw new Error('timeout'); return { success: true };
  } });
  choose('a'); page.toggleCompletedGoals(); page.selectAllGoals();
  await confirm();
  assert.deepEqual(ids, ['a', 'b']);
  assert.deepEqual(page.data.goals.map(g => g.id), ['b', 'c']);
  assert.deepEqual(page.data.selectedGoalIds, ['b', 'c']);
  assert.match(page.data.goalDeletionMessage, /已确认删除 1 个，剩余 2 个结果未确认/);
  assert.equal(page.data.deletingGoals, false);
  fail = false; await confirm();
  assert.deepEqual(ids, ['a', 'b', 'b', 'c']);
  assert.deepEqual(page.data.goals, []);
  assert.equal(page.data.goalDeletionMessage, '');
});

test('空回执或失败回执不当作成功删除', async () => {
  for (const receipt of [undefined, {}, { success: false }, { success: 'true' }]) {
    const { page, choose, confirm } = fixture({ deleteGoal: async () => receipt });
    choose('a'); await confirm();
    assert.equal(page.data.goals.length, 3);
    assert.deepEqual(page.data.selectedGoalIds, ['a']);
    assert.match(page.data.goalDeletionMessage, /剩余 1 个结果未确认/);
  }
});

test('删除前发出的迟到读取不能恢复已删除卡片', async () => {
  const pending = deferred();
  const { page, choose, confirm } = fixture({ goals: () => pending.promise });
  const read = page.loadGoals();
  choose('a'); await confirm();
  pending.resolve([{ id: 'a', status: 'active' }]); await read;
  assert.deepEqual(page.data.goals.map(g => g.id), ['b', 'c']);
});

test('隐藏页面后长按无效，旧删除确认失效，不产生写入', async () => {
  const { page, calls, choose } = fixture();
  page.onHide(); page.onGoalLongPress(event('a'));
  assert.equal(page.data.goalSelectionMode, '');
  page._goalHidden = false; choose('a'); page.confirmDeleteGoals();
  const modal = calls.modals[0]; page.onUnload();
  await modal.success({ confirm: true });
  assert.equal(calls.deletes.length, 0);
});

test('删除请求期间隐藏页面，停止后续请求，返回页面重新读取', async () => {
  const pending = deferred(); const ids = [];
  const { page, calls, choose, confirm } = fixture({ deleteGoal: id => { ids.push(id); return pending.promise; } });
  choose('a'); page.goDetail(event('b'));
  const running = confirm();
  page.onHide();
  pending.resolve({ success: true }); await running;
  assert.deepEqual(ids, ['a']);
  assert.equal(page.data.deletingGoals, false);
  assert.equal(page.data.goalSelectionMode, '');
  assert.match(page.data.goalDeletionMessage, /尚待核对/);
  await page.onShow();
  assert.equal(calls.reads, 1);
  assert.equal(page.data.loading, false);
});

test('账号更换后旧卡片长按和确认回调不能开始删除', async () => {
  const { page, app, calls, choose } = fixture();
  choose('a');
  app.globalData.userInfo = { ...app.globalData.userInfo };
  page.onGoalLongPress(event('a'));
  assert.equal(page.data.goalSelectionMode, '');
  await page.loadGoals(); choose('a'); page.confirmDeleteGoals();
  app.globalData.userInfo = { ...app.globalData.userInfo };
  await calls.modals[0].success({ confirm: true });
  assert.equal(calls.deletes.length, 0);
});

test('账号切换使旧确认和删除回执失效，不能继续下一账号的删除', async () => {
  const pending = deferred(); const ids = [];
  const { page, app, calls, choose, confirm } = fixture({ deleteGoal: id => { ids.push(id); return pending.promise; } });
  choose('a'); page.goDetail(event('b'));
  const running = confirm();
  app.globalData = { currentOpenid: 'other', userInfo: { id: 'other-account', openid: 'other' } };
  page.syncGoalSession();
  page.setData({ goals: [{ id: 'new-owner-goal', status: 'active' }] });
  pending.resolve({ success: true }); await running;
  assert.deepEqual(ids, ['a']);
  assert.deepEqual(page.data.goals.map(g => g.id), ['new-owner-goal']);
  assert.equal(page.data.deletingGoals, false);
  assert.equal(page.data.goalSelectionMode, '');
  assert.equal(calls.toasts.length, 0);
});
