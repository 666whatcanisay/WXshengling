const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const { offlineCloudbase } = require('./helpers/offline-cloudbase.cjs');
const { buildManualCreationHotfix } = require('../tools/lib/manual-creation-hotfix.cjs');
const rules = require('../cloudfunctions/app/lib/taskRules');

const canonical = fs.readFileSync(path.join(__dirname, '../cloudfunctions/app/index.js'));
const rulesSource = fs.readFileSync(path.join(__dirname, '../cloudfunctions/app/lib/taskRules.js'));
const baseline = `const cloud = require('wx-server-sdk');
const taskRules = require('./lib/taskRules');
async function createGoal() { return { legacy: 'goal' }; }
async function createTask() { return { legacy: 'task' }; }
exports.main = async event => {
  const openid = cloud.getWXContext().OPENID;
  const { action, data } = event;
  switch (action) {
      case "createGoal":        return await createGoal(openid, data || {});
      case "createTask":        return await createTask(openid, data || {});
      default: return { code: -1, message: '未知操作: ' + action };
  }
};
`;
const patch = buildManualCreationHotfix(baseline, canonical, rulesSource);
const seed = () => ({ users: [{ _id: 'u', _openid: 'owner', status: 'active' }], goals: [], tasks: [] });
const goalRequest = () => ({ request_id: 'goal-repair-fixture', title: '离线目标', description: '离线说明',
  emoji: '🎯', target_days: 30, target_value: 30, start_date: '2026-12-23' });
const fixture = (t, initial = seed(), hooks = {}) => {
  const env = offlineCloudbase(initial, { serialTransactions: true, snapshotIsolation: true, ...hooks });
  t.after(env.close);
  // The live taskRules predates taskExperience; the patch must work without replacing it.
  const { taskExperience, MAX_TASK_XP, ...oldRules } = rules;
  const context = { module: { exports: {} }, exports: {}, console, Buffer, Date,
    require(name) {
      if (name === './taskRules') return { ...oldRules, businessDate: () => '2026-12-23' };
      return require(name);
    },
  };
  vm.runInNewContext(patch.moduleCode, context);
  const service = context.module.exports.createService(env.cloud);
  const router = { exports: {}, require(name) {
    if (name === 'wx-server-sdk') return env.cloud;
    if (name === './lib/taskRules') return oldRules;
    if (name === './lib/manualCreationHotfix') return context.module.exports;
    throw Error('Unexpected dependency: ' + name);
  } };
  vm.runInNewContext(patch.indexCode, router);
  return { env, service, call: (action, data, accountId = 'u') => router.exports.main({ action, data, accountId }) };
};

test('patch only adds two routes and an import, preserving legacy handlers', async t => {
  const { call } = fixture(t);
  assert.equal((await call('createGoal', {})).legacy, 'goal');
  assert.equal((await call('createTask', {})).legacy, 'task');
  assert.equal((await call('unrelated', {})).message, '未知操作: unrelated');
  assert.throws(() => buildManualCreationHotfix(patch.indexCode, canonical, rulesSource), /already/);
  assert.throws(() => buildManualCreationHotfix(baseline.replace('const taskRules =', 'const renamedRules ='), canonical, rulesSource), /anchor/);
});

test('goal creation and repeated requests commit exactly one goal and initial task', async t => {
  const { env, call } = fixture(t);
  const replies = await Promise.all(Array.from({ length: 5 }, () => call('createGoalOnce', goalRequest())));
  assert(replies.every(r => r.success && r.id === replies[0].id));
  assert.equal(env.rows.goals.length, 1);
  assert.equal(env.rows.tasks.length, 1);
  assert.equal(env.rows.goals[0].start_date, '2026-12-23');
  assert.equal(env.rows.goals[0].end_date, '2027-01-21');
  assert.equal(env.rows.tasks[0].date, '2026-12-23');
  assert.equal(env.rows.tasks[0].goal_id, replies[0].id);
  assert.equal((await call('createGoalOnce', { ...goalRequest(), title: '修改原请求' })).rejected, true);
  assert.equal((await call('createGoalOnce', { ...goalRequest(), request_id: '' })).rejected, true);
  assert.equal((await call('createGoalOnce', { ...goalRequest(), start_date: '2026-02-30' })).rejected, true);
  assert.equal((await call('createGoalOnce', { ...goalRequest(), target_days: 0 })).rejected, true);
  assert.equal(env.rows.goals.length, 1);
  assert.equal(env.rows.tasks.length, 1);
});

test('goal and initial task roll back together when task insertion fails', async t => {
  const { env, call } = fixture(t, seed(), { beforeRequest(command, args) {
    if (command === 'database.insertDocument' && args.collectionName === 'tasks') throw Error('fixture task write failure');
  } });
  await assert.rejects(call('createGoalOnce', goalRequest()), /fixture task write failure/);
  assert.equal(env.rows.goals.length, 0);
  assert.equal(env.rows.tasks.length, 0);
});

test('task creation preserves date, explicit zero XP and duplicate receipt after closure', async t => {
  const initial = seed();
  initial.goals.push({ _id: 'g', _openid: 'owner', status: 'active', start_date: '2026-12-23', end_date: '2027-01-21' });
  const { env, call } = fixture(t, initial);
  const payload = { request_id: 'task-fixture', goal_id: 'g', date: '2026-12-24', title: '离线任务', xp_reward: 0 };
  const replies = await Promise.all(Array.from({ length: 5 }, () => call('createTaskOnce', payload)));
  assert(replies.every(r => r.success && r.id === replies[0].id));
  assert.equal(env.rows.tasks.length, 1);
  assert.equal(env.rows.tasks[0].date, payload.date);
  assert.equal(env.rows.tasks[0].xp_reward, 0);
  assert.equal(env.rows.goals[0].task_activity_version, 1);
  assert.equal((await call('createTaskOnce', { ...payload, title: '冲突内容' })).rejected, true);
  env.mutate('goals', 'g', { status: 'done' });
  assert.equal((await call('createTaskOnce', payload)).id, replies[0].id);
  assert.equal((await call('createTaskOnce', { ...payload, request_id: 'new-closed' })).rejected, true);
  assert.equal(env.rows.tasks.length, 1);
});

test('creation rejects stale accounts, bans, duplicate identities and foreign goals', async t => {
  const initial = seed();
  initial.goals.push({ _id: 'foreign', _openid: 'other', status: 'active' });
  const { env, call, service } = fixture(t, initial);
  assert.equal((await call('createGoalOnce', goalRequest(), 'other-account')).reason, 'ACCOUNT_REQUIRED');
  assert.equal((await service.createGoal('owner', undefined, goalRequest())).reason, 'ACCOUNT_REQUIRED');
  assert.equal((await service.createGoal('other', 'u', goalRequest())).reason, 'ACCOUNT_REQUIRED');
  env.mutate('users', 'u', { status: 'banned' });
  assert.equal((await call('createGoalOnce', goalRequest())).reason, 'ACCOUNT_BANNED');
  env.mutate('users', 'u', { status: 'active', cleanup_pending: true });
  assert.equal((await call('createGoalOnce', goalRequest())).reason, 'ACCOUNT_BANNED');
  env.mutate('users', 'u', { cleanup_pending: false });
  const denied = await call('createTaskOnce', { request_id: 'foreign-task', goal_id: 'foreign', title: '越权任务', date: '2026-12-23' });
  assert.equal(denied.rejected, true);
  env.rows.users.push({ _id: 'duplicate', _openid: 'owner' });
  assert.equal((await call('createGoalOnce', goalRequest())).reason, 'ACCOUNT_REQUIRED');
  assert.equal(env.rows.tasks.length, 0);
  assert.equal(env.rows.goals.length, 1);
});

test('task validation rejects invalid dates, rewards, missing requests and goal boundaries', async t => {
  const initial = seed();
  initial.goals.push({ _id: 'g', _openid: 'owner', status: 'active', start_date: '2026-12-23', end_date: '2026-12-29' });
  const { env, call } = fixture(t, initial);
  const payload = { request_id: 'validation-task', goal_id: 'g', date: '2026-12-24', title: '任务', xp_reward: 10 };
  for (const delta of [{ date: '2026-12-30' }, { date: '2026-12-22' }, { date: 'bad-date' },
    { request_id: undefined }, { xp_reward: -1 }, { xp_reward: 1001 }, { title: ' ' }, { title: 'a'.repeat(201) }]) {
    assert.equal((await call('createTaskOnce', { ...payload, ...delta })).rejected, true);
  }
  assert.equal(env.rows.tasks.length, 0);
  assert.equal(env.rows.goals[0].task_activity_version, undefined);
});
