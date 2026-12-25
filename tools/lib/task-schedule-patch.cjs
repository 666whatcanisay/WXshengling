const assert = require('node:assert/strict');
const vm = require('node:vm');
function buildTaskSchedulePatch(baseline, moduleCode) {
  baseline = baseline.toString(); moduleCode = moduleCode.toString();
  assert(!baseline.includes('taskScheduleService'), 'Inspect the deployed schedule implementation before replacing');
  const nl = baseline.includes('\r\n') ? '\r\n' : '\n';
  const changes = [
    ["const taskTimeService = require('./lib/taskTimeService').createService(cloud);",
      "const taskTimeService = require('./lib/taskTimeService').createService(cloud);" + nl + "const taskScheduleService = require('./lib/taskScheduleService').createService(cloud);"],
    ['      case "setTaskTime":       return await taskTimeService.setTaskTime(openid, event.accountId, data || {});',
      ['      case "setTaskTime":       return await taskTimeService.setTaskTime(openid, event.accountId, data || {});',
        '      case "listTaskSchedules": return await taskScheduleService.list(openid, event.accountId);',
        '      case "saveTaskSchedule":  return await taskScheduleService.save(openid, event.accountId, data || {});',
        '      case "deleteTaskSchedule": return await taskScheduleService.remove(openid, event.accountId, data || {});'].join(nl)],
  ];
  let indexCode = baseline;
  for (const [before, after] of changes) { assert.equal(indexCode.split(before).length, 2, 'Live source anchor changed'); indexCode = indexCode.replace(before, after); }
  let restored = indexCode;
  for (const [before, after] of changes) restored = restored.replace(after, before);
  assert.equal(restored, baseline, 'Unrelated deployed code changed');
  new vm.Script(indexCode); new vm.Script(moduleCode);
  return { indexCode, moduleCode, changedFiles: ['index.js', 'lib/taskScheduleService.js'] };
}
module.exports = { buildTaskSchedulePatch };
