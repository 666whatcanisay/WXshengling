const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm');
test('Android calendar selection and return-to-today survive batched setData', () => {
  let page;
  const noop = {};
  vm.runInNewContext(fs.readFileSync(require.resolve('../build/mirror/pages/goals/goals.js'), 'utf8'), {
    require: () => ({ ...noop, createNavigation: () => noop }), wx: {}, getApp: () => ({}),
    Page: options => { page = options; }, console,
  });
  const updates = [], seen = [];
  const instance = {
    data: { calendarDate:'2026-12-25', weekDays:[{date:'2026-12-22'},{date:'2026-12-25'}] },
    syncGoalSession: () => true, _todayStr: () => '2026-12-25',
    setData(value, callback) { updates.push(() => { Object.assign(this.data, value); callback?.(); }); },
    rebuildWeek() { seen.push(this.data.calendarDate); },
  };
  page.selectCalendarDate.call(instance, {currentTarget:{dataset:{date:'2026-12-22'}}});
  assert.deepEqual(seen, []); updates.shift()(); assert.deepEqual(seen, ['2026-12-22']);
  page.selectToday.call(instance); updates.shift()(); assert.equal(seen.at(-1),'2026-12-25');
  page.selectCalendarDate.call(instance, {currentTarget:{dataset:{date:'2027-01-01'}}});
  assert.equal(updates.length,0);
  instance.syncGoalSession = () => false;
  page.selectCalendarDate.call(instance, {currentTarget:{dataset:{date:'2026-12-22'}}});
  assert.equal(updates.length,0);
});
