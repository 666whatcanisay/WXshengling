// Backport the existing creation contract without replacing unrelated live code.
const assert = require('node:assert/strict');
const vm = require('node:vm');

function section(source, start, end) {
  const a = source.indexOf(start);
  assert(a >= 0 && source.indexOf(start, a + start.length) === -1, 'Missing or ambiguous source anchor: ' + start);
  const b = source.indexOf(end, a + start.length);
  assert(b > a, 'Missing source end anchor: ' + end);
  return source.slice(a, b);
}

function buildManualCreationHotfix(baseline, canonical, rulesSource) {
  baseline = baseline.toString();
  canonical = canonical.toString().replace(/\r\n/g, '\n');
  rulesSource = rulesSource.toString().replace(/\r\n/g, '\n');
  assert(!baseline.includes('manualCreationHotfix'), 'Creation hotfix is already present');
  assert(!/case\s+["']create(?:Goal|Task)Once["']\s*:/.test(baseline), 'Live code already implements creation; inspect before updating');
  const goal = section(canonical, 'function stableId(', '\nasync function updateGoal(');
  const task = section(canonical, 'async function createTask(', '\n// 核心奖励原子结算');
  const update = section(canonical, 'async function updateTransactionRow(', '\nasync function rewardContext(');
  const xp = section(rulesSource, 'function taskExperience(', '\nmodule.exports');
  assert(goal.includes('async function createGoalOnce('));
  assert(task.includes('async function createTaskOnce('));
  assert(/const MAX_TASK_XP = 1000;/.test(rulesSource));
  const moduleCode = `// Generated from the existing reviewed creation handlers. No new product behavior.
'use strict';
const crypto = require('node:crypto');
const MAX_TASK_XP = 1000;
${xp}
const taskRules = { ...require('./taskRules'), taskExperience };
function createService(cloud) {
  const db = cloud.database({ throwOnNotFound: false });
  const _ = db.command;
  const todayStr = () => taskRules.businessDate();
  const goalClosed = goal => ['done', 'abandoned', 'deleted'].includes(goal.status);
  async function account(openid, accountId) {
    if (typeof accountId !== 'string' || !accountId) {
      return { code: -1, reason: 'ACCOUNT_REQUIRED', message: '账号会话已失效，请重新登录' };
    }
    const result = await db.collection('users').where({ _openid: openid })
      .field({ _id: true, status: true, cleanup_pending: true }).limit(2).get();
    if (result.data.length !== 1 || result.data[0]._id !== accountId) {
      return { code: -1, reason: 'ACCOUNT_REQUIRED', message: '账号会话已失效，请重新登录' };
    }
    if (result.data[0].status === 'banned' || result.data[0].cleanup_pending) {
      return { code: -1, reason: 'ACCOUNT_BANNED', message: '当前账号无法创建，请联系管理员' };
    }
    return null;
  }
${update}
${goal}
${task}
  return {
    async createGoal(openid, accountId, data) {
      const denied = await account(openid, accountId);
      return denied || createGoalOnce(openid, accountId, data);
    },
    async createTask(openid, accountId, data) {
      const denied = await account(openid, accountId);
      return denied || createTaskOnce(openid, accountId, data);
    },
  };
}
module.exports = { createService };
`;
  const newline = baseline.includes('\r\n') ? '\r\n' : '\n';
  const injections = [
    ["const taskRules = require('./lib/taskRules');", "const manualCreationHotfix = require('./lib/manualCreationHotfix').createService(cloud);"],
    ['      case "createGoal":        return await createGoal(openid, data || {});', '      case "createGoalOnce":    return await manualCreationHotfix.createGoal(openid, event.accountId, data || {});'],
    ['      case "createTask":        return await createTask(openid, data || {});', '      case "createTaskOnce":    return await manualCreationHotfix.createTask(openid, event.accountId, data || {});'],
  ];
  let indexCode = baseline;
  for (const [anchor, line] of injections) {
    assert.equal(indexCode.split(anchor).length, 2, 'Unexpected live router anchor');
    indexCode = indexCode.replace(anchor, anchor + newline + line);
  }
  let restored = indexCode;
  for (const [, line] of injections) restored = restored.replace(newline + line, '');
  assert.equal(restored, baseline, 'Existing live code was modified beyond the two new routes and import');
  new vm.Script(moduleCode, { filename: 'lib/manualCreationHotfix.js' });
  new vm.Script(indexCode, { filename: 'index.js' });
  return { indexCode, moduleCode, changedFiles: ['index.js', 'lib/manualCreationHotfix.js'] };
}
module.exports = { buildManualCreationHotfix };
