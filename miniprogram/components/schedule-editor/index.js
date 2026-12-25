const dates = require('../../utils/planSchedule');
const planner = require('../../utils/weekPlanner');

Component({
  properties: { visible: Boolean, draft: Object, goals: Array, saving: Boolean },
  data: { title: '', startDate: '', endDate: '', startTime: '08:00', repeatMode: 'weekly',
    weekdays: [1, 2, 3, 4, 5], dayOptions: [], goalIndex: 0, error: '', isExisting: false },
  observers: {
    'visible,draft': function(visible, draft) {
      if (!visible) return;
      const source = draft || {};
      const startDate = source.start_date || dates.today();
      const weekdays = source.weekdays || [1, 2, 3, 4, 5];
      this.setData({ title: source.title || '', startDate, endDate: source.end_date || dates.addDays(startDate, 29), isExisting: !!source.cloud || !!source.id?.startsWith('preview-'),
        startTime: source.start_time || '08:00', repeatMode: source.repeat_mode || 'weekly', weekdays,
        goalIndex: Math.max(0, (this.properties.goals || []).findIndex(goal => goal.id === source.goal_id)), error: '',
        dayOptions: planner.WEEKDAYS.map((name, index) => ({ day: index + 1, name: name.slice(-1), selected: weekdays.includes(index + 1) })) });
    },
  },
  methods: {
    noop() {},
    close() { if (!this.properties.saving) this.triggerEvent('close'); },
    onTitle(e) { this.setData({ title: e.detail.value }); },
    onStartDate(e) {
      if (!dates.validDate(e.detail.value)) return;
      const startDate = e.detail.value;
      this.setData({ startDate, endDate: this.data.endDate < startDate ? startDate : this.data.endDate, error: '' });
    },
    onEndDate(e) { if (dates.validDate(e.detail.value)) this.setData({ endDate: e.detail.value }); },
    onTime(e) { this.setData({ startTime: e.detail.value }); },
    onGoal(e) { this.setData({ goalIndex: Number(e.detail.value) }); },
    onRepeat(e) { this.setData({ repeatMode: e.currentTarget.dataset.mode, error: '' }); },
    setDays(days) {
      this.setData({ weekdays: days, dayOptions: this.data.dayOptions.map(option => ({ ...option, selected: days.includes(option.day) })), error: '' });
    },
    onDay(e) {
      const day = Number(e.currentTarget.dataset.day);
      if (!Number.isInteger(day) || day < 1 || day > 7) return;
      this.setDays(this.data.weekdays.includes(day) ? this.data.weekdays.filter(value => value !== day) : [...this.data.weekdays, day]);
    },
    onPreset(e) { this.setDays(e.currentTarget.dataset.preset === 'weekdays' ? [1, 2, 3, 4, 5] : [1, 2, 3, 4, 5, 6, 7]); },
    submit() {
      if (this.properties.saving) return;
      const source = this.properties.draft || {};
      const goal = (this.properties.goals || [])[this.data.goalIndex];
      const rule = { id: source.id || '', source_task_id: source.source_task_id || '', goal_id: goal?.id || '',
        title: this.data.title, start_date: this.data.startDate,
        end_date: this.data.repeatMode === 'once' ? this.data.startDate : this.data.endDate,
        start_time: this.data.startTime, repeat_mode: this.data.repeatMode, weekdays: this.data.weekdays };
      const error = planner.validateRule(rule);
      if (error) return this.setData({ error });
      if (goal?.start_date && rule.start_date < goal.start_date) return this.setData({ error: '开始日期不能早于目标开始日 ' + goal.start_date });
      this.triggerEvent('preview', rule);
    },
    remove() { if (!this.properties.saving && this.data.isExisting) this.triggerEvent('remove', { id: this.properties.draft.id }); },
  },
});
