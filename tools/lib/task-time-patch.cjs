const assert = require('node:assert/strict');
const vm = require('node:vm');

function buildTaskTimePatch(baseline, moduleCode) {
  baseline = baseline.toString(); moduleCode = moduleCode.toString();
  assert(!baseline.includes('taskTimeService'), 'Task time is already present; inspect the live version before updating');
  const newline = baseline.includes('\r\n') ? '\r\n' : '\n';
  const changes = [
    ["const taskRules = require('./lib/taskRules');", "const taskRules = require('./lib/taskRules');" + newline +
      "const taskTimeService = require('./lib/taskTimeService').createService(cloud);"],
    ['      case "createTaskOnce":    return await manualCreationHotfix.createTask(openid, event.accountId, data || {});',
      '      case "createTaskOnce":    return await manualCreationHotfix.createTask(openid, event.accountId, data || {});' + newline +
      '      case "setTaskTime":       return await taskTimeService.setTaskTime(openid, event.accountId, data || {});'],
    ['estimated_minutes: t.estimated_minutes, completed_at: t.completed_at })) };',
      'estimated_minutes: t.estimated_minutes, completed_at: t.completed_at,' + newline +
      "    start_time: t.start_time || '', reminder_repeat: t.reminder_repeat || 'none'," + newline +
      "    reminder_end_date: t.reminder_end_date || '', schedule_version: t.schedule_version || 0 })) };"],
  ];
  let indexCode = baseline;
  for (const [before, after] of changes) {
    assert.equal(indexCode.split(before).length, 2, 'Missing or ambiguous live source anchor');
    indexCode = indexCode.replace(before, after);
  }
  let restored = indexCode;
  for (const [before, after] of changes) restored = restored.replace(after, before);
  assert.equal(restored, baseline, 'Unrelated live code changed');
  new vm.Script(indexCode); new vm.Script(moduleCode);
  return { indexCode, moduleCode, changedFiles: ['index.js', 'lib/taskTimeService.js'] };
}
module.exports = { buildTaskTimePatch };
