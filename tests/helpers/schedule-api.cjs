const clone = value => JSON.parse(JSON.stringify(value));
function memoryScheduleApi() {
  let state = { success: true, revision: 0, rules: [] };
  return {
    taskSchedules: async () => clone(state),
    saveTaskSchedule: async ({ rule }) => {
      const previous = state.rules.find(item => item.id === rule.id);
      state = { success: true, revision: state.revision + 1, rules: [...state.rules.filter(item => item.id !== rule.id),
        { ...clone(rule), cloud: true, version: (previous?.version || 0) + 1 }] };
      return clone(state);
    },
    deleteTaskSchedule: async ({ id }) => {
      state = { ...state, revision: state.revision + 1, rules: state.rules.filter(item => item.id !== id) };
      return clone(state);
    },
  };
}
module.exports = { memoryScheduleApi };
