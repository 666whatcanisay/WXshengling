// 状态文本映射
const STATUS_MAP = { todo: "待开始", doing: "进行中", active: "进行中", done: "已完成", abandoned: "已放弃" };

// 云 API
const cloudApi = require('../../utils/cloudApi');
const schedule = require('../../utils/planSchedule');
const weekPlanner = require('../../utils/weekPlanner');
const { accountScope } = require('../../utils/userSession');
const cloudSchedules = require('../../utils/cloudSchedules');
const aiNavigation = require('../../utils/aiNavigation').createNavigation(wx, getApp);
const GOAL_CREATION_PREFIX = 'manual_goal_creation_v1:';

// Emoji 选择池
const EMOJI_OPTIONS = ['🎆', '🏮', '📎', '🐕', '💭', '🎹', '📑', '🆚', '🎟', '🆇', '🎍', '🏸'];

Page({
  data: {
    goals: [],
    completedGoalCount: 0,
    completedGoalsExpanded: false,
    expandedGoalId: '',
    goalSelectionMode: '',
    selectedGoalIds: [],
    allVisibleGoalsSelected: false,
    deletingGoals: false,
    goalDeleteProgress: 0,
    goalDeleteTotal: 0,
    goalDeletionMessage: '',
    showForm: false,
    formTitle: "",
    formDesc: "",
    formDays: 30,
    formEmoji: '🎆',
    loading: true,
    loadError: false,
    submittingGoal: false,
    goalCreationPending: false,
    goalCreationStart: '',
    goalCreationStorageError: '',
    showDetails: false, showPlanner: false, plannerDraft: null, plannerGoals: [],
    calendarDate: '', weekDays: [], weekRange: '', selectedDay: null, selectedDayTitle: '',
    weekLoading: false, weekPreviewCount: 0, weekPreviewError: '', scheduleSaving: false, scheduleCloudError: '',
  },

  onShow() {
    this._goalHidden = false;
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1 });
    }
    const session = this.syncGoalSession()
    const pending = session ? this.readGoalCreation() : null
    const name = aiNavigation.takeNewGoalTitle()
    if (name && session && pending === null && !this.data.submittingGoal) {
      if (!this.data.showForm) this.showCreateForm()
      if (!this.data.formTitle.trim()) this.setData({ formTitle: name })
      else if (this.data.formTitle !== name) {
        const previousName = this.data.formTitle
        wx.showModal({
          title: '替换目标名称？',
          content: '候选名称「' + name + '」。原来填写的目标说明和周期会保留。',
          confirmText: '使用候选',
          cancelText: '保留原名',
          success: res => {
            if (res.confirm && this.ownsGoalSession(session) && !this.data.goalCreationPending &&
                this.data.showForm && this.data.formTitle === previousName) {
              this.setData({ formTitle: name })
            }
          },
        })
      }
    } else if (name && pending) {
      wx.showToast({ title: '请先确认上次新建目标', icon: 'none' })
    }
    this.rebuildWeek();
    if (!getApp().isOfflineMode) return Promise.all([this.loadGoals(), this.loadWeekTasks(), this.loadScheduleRules()]);
  },

  onHide() {
    this._goalHidden = true;
    this._goalListRead = this._goalDeleteConfirm = this._goalDeleteRun = null;
    this._weekRead = null;
    this._scheduleRead = this._scheduleMutation = null;
    this.applyGoalSelection([], '', { loading: false, deletingGoals: false, weekLoading: false, showDetails: false, showPlanner: false,
      scheduleSaving: false, goalDeletionMessage: this.data.deletingGoals ? '上次删除结果尚待核对，请刷新列表。' : '' });
  },

  onUnload() { this.onHide(); },

  syncGoalSession() {
    const { globalData } = getApp();
    const scope = accountScope(globalData);
    const session = scope ? globalData.userInfo : null;
    if (this._goalSession === session && this._goalScope === scope) return session;
    if (this._goalSession !== undefined) {
      this._goalListRead = null;
      this._goalListDate = '';
      this._shownGoalCreationId = null;
      this._todayCheckins = null;
      this._goalDeleteConfirm = this._goalDeleteRun = null;
      this._weekRead = null;
      this._weekRows = {};
      this.setData({ goals: [], completedGoalCount: 0, completedGoalsExpanded: false, expandedGoalId: '',
        showDetails: false, showPlanner: false, plannerDraft: null, plannerGoals: [], calendarDate: '', weekDays: [], selectedDay: null,
        weekLoading: false, weekPreviewCount: 0, weekPreviewError: '', scheduleSaving: false, scheduleCloudError: '',
        goalSelectionMode: '', selectedGoalIds: [], allVisibleGoalsSelected: false, deletingGoals: false,
        goalDeleteProgress: 0, goalDeleteTotal: 0, goalDeletionMessage: '',
        showForm: false, formTitle: '', formDesc: '', formDays: 30, formEmoji: '🎆',
        loading: false, loadError: false, submittingGoal: false, goalCreationPending: false, goalCreationStart: '', goalCreationStorageError: '' });
    }
    this._goalSession = session;
    this._goalScope = scope;
    return session;
  },

  ownsGoalSession(session) {
    const { globalData } = getApp();
    return !!session && this._goalSession === session && globalData.userInfo === session && this._goalScope === accountScope(globalData);
  },

  // 下拉刷新
  onPullDownRefresh() {
    Promise.all([this.loadGoals(), this.loadWeekTasks(), this.loadScheduleRules()]).finally(() => {
      wx.stopPullDownRefresh();
    });
  },

  // 加载目标列表（从云 API）+ 今日任务
  async loadGoals() {
    const session = this.syncGoalSession();
    if (this.data.deletingGoals || this._goalHidden) return;
    if (!session || getApp().isOfflineMode) return this.setData({ loading: false });
    const request = this._goalListRead = {};
    const current = () => this._goalListRead === request && this.ownsGoalSession(session);
    this.setData({ loading: true, loadError: false });
    try {
      // 【V8.4修复】并行加载目标和今日任务，解决目标页任务永远为空的问题
      var today = this._todayStr();
      const [goalsRes, tasksRes] = await Promise.all([
        cloudApi.goals(),
        cloudApi.tasks({ date: today }),
      ]);
      if (!current()) return;
      if (today !== this._todayStr()) return this.loadGoals();

      // 【V8.5修复】callCloud 已自动解包 .data，goalsRes/tasksRes 直接是数组
      const allTasks = Array.isArray(tasksRes) ? tasksRes : tasksRes?.data;
      const rawGoals = Array.isArray(goalsRes) ? goalsRes : goalsRes?.data;
      if (!Array.isArray(allTasks) || !Array.isArray(rawGoals)) throw new Error('目标或任务返回格式不正确');
      console.log('[Goals] 加载到 ' + allTasks.length + ' 个今日任务, 日期=' + today);

      var goals = rawGoals.map(function(g) {
        var gId = String(g._id || g.id || '');
        // 【V8.4防御】用String()统一类型，避免goal_id类型不匹配导致任务不显示
        var matchedTasks = (allTasks || []).filter(function(t) {
          return String(t.goal_id || '') === gId;
        }).map(function(t) {
          return { id: t.id || t._id, title: t.title, done: !!t.completed, xp_reward: t.xp_reward ?? 10, start_time: t.start_time || '' };
        });

        if (matchedTasks.length > 0) {
          console.log('[Goals] 目标"' + (g.title || '') + '"关联' + matchedTasks.length + '个任务');
        }

        var doneCount = matchedTasks.filter(function(t) { return t.done }).length
        var totalCount = matchedTasks.length || 1
        // 计算进度（基于今日任务完成率）
        var progress = Math.round((doneCount / totalCount) * 100)
        // 计算累计完成天数（基于今日任务全部完成则+1，否则取DB值）
        var completedDays = g.completed_days || 0

        return {
          ...g,
          id: gId,
          statusLabel: STATUS_MAP[g.status] || g.status,
          todayTasks: matchedTasks,
          todayDoneCount: doneCount,
          completed_days: completedDays,
          target_days: g.target_days || g.target_value || 30,
          progress: progress,
        };
      });
      // 过滤掉已放弃的目标
      goals = goals.filter(function(g) { return g.status !== 'abandoned' && g.status !== 'deleted' })

      this._goalListDate = today;
      this._weekRows = { ...(this._weekRows || {}), [today]: { state: 'ready', tasks: allTasks } };
      this.applyGoalSelection(this.data.selectedGoalIds, this.data.goalSelectionMode, {
        goals,
        completedGoalCount: goals.filter(goal => goal.status === 'done').length,
        loading: false,
      });
      this.rebuildWeek();
    } catch (err) {
      if (!current()) return;
      console.error('加载目标失败:', err);
      wx.showToast({ title: '加载失败，请下拉刷新重试', icon: 'none' });
      this.setData({ loading: false, loadError: true });
      this.rebuildWeek();
    }
  },

  // 获取今天日期字符串 YYYY-MM-DD
  _todayStr: function() {
    return schedule.today();
  },

  noop() {},
  scheduleStore() {
    if (!this._scheduleStore?.current()) this._scheduleStore = cloudSchedules.createStore({ api: cloudApi, wx, getApp });
    return this._scheduleStore;
  },
  async loadScheduleRules() {
    const session = this.syncGoalSession();
    if (!session || this._goalHidden) return;
    const run = this._scheduleRead = {};
    try {
      await this.scheduleStore().load();
      if (this._scheduleRead !== run || !this.ownsGoalSession(session) || this._goalHidden) return;
      this.setData({ scheduleCloudError: '' }); this.rebuildWeek();
    } catch (error) {
      if (this._scheduleRead === run && this.ownsGoalSession(session) && !this._goalHidden) this.setData({ scheduleCloudError: '云端排期读取失败，请下拉刷新后重试' });
    }
  },
  rebuildWeek() {
    const today = this._todayStr();
    const days = weekPlanner.weekDates(today);
    const selectedDate = days.includes(this.data.calendarDate) ? this.data.calendarDate : today;
    let previews = [], weekPreviewError = '';
    try { previews = this.scheduleStore().read(); }
    catch (err) { weekPreviewError = err.message; }
    const rows = this.data.loadError ? Object.fromEntries(days.map(date => [date, { state: 'error', tasks: [] }])) : (this._weekRows || {});
    const view = weekPlanner.buildWeek(today, selectedDate, this.data.goals, rows, previews);
    this.setData({ calendarDate: view.selected.date, weekDays: view.cells, weekRange: view.rangeLabel,
      selectedDay: view.selected, selectedDayTitle: (view.selected.isToday ? '今天' : view.selected.weekday) + ' · ' + view.selected.dateLabel,
      weekPreviewCount: previews.filter(rule => !rule.cloud).length, weekPreviewError,
      plannerGoals: this.data.goals.filter(goal => !['done', 'abandoned', 'deleted'].includes(goal.status)) });
  },
  async loadWeekTasks() {
    const session = this.syncGoalSession();
    if (!session || this._goalHidden || getApp().isOfflineMode || this.data.deletingGoals) return;
    const today = this._todayStr();
    const days = weekPlanner.weekDates(today);
    const run = this._weekRead = {};
    this.setData({ weekLoading: true });
    this.rebuildWeek();
    const results = await Promise.all(days.map(async date => {
      try {
        const result = await cloudApi.tasks({ date });
        const tasks = Array.isArray(result) ? result : result?.data;
        if (!Array.isArray(tasks)) throw new Error('任务格式不正确');
        return [date, { state: 'ready', tasks }];
      } catch (_) { return [date, { state: 'error', tasks: [] }]; }
    }));
    if (this._weekRead !== run || !this.ownsGoalSession(session) || this._goalHidden) return;
    if (today !== this._todayStr()) return this.loadWeekTasks();
    this._weekRows = Object.fromEntries(results);
    this.setData({ weekLoading: false });
    this.rebuildWeek();
  },
  selectCalendarDate(e) {
    if (!this.syncGoalSession() || !this.data.weekDays.some(day => day.date === e.currentTarget.dataset.date)) return;
    this.setData({ calendarDate: e.currentTarget.dataset.date });
    this.rebuildWeek();
  },
  selectToday() { this.setData({ calendarDate: this._todayStr() }); this.rebuildWeek(); },
  openDetailedTasks() {
    if (!this.syncGoalSession()) return;
    this.setData({ showDetails: true });
  },
  closeDetailedTasks() {
    if (this.data.deletingGoals) return;
    this.cancelGoalSelection();
    this.setData({ showDetails: false });
  },
  openPlanEditor() {
    if (!this.syncGoalSession()) return;
    const date = this.data.calendarDate || this._todayStr();
    const goal = this.data.plannerGoals[0];
    this.setData({ showPlanner: true, plannerDraft: { id: cloudSchedules.newId(), start_date: date,
      end_date: goal?.end_date && goal.end_date >= date ? goal.end_date : schedule.addDays(date, 29), goal_id: goal?.id || '' } });
  },
  closePlanEditor() { if (!this.data.scheduleSaving) this.setData({ showPlanner: false }); },
  editCalendarPlan(e) {
    if (!this.syncGoalSession()) return;
    const task = this.data.selectedDay?.tasks.find(item => item.key === e.currentTarget.dataset.key);
    if (!task) return;
    try {
      const existing = task.preview_id && this.scheduleStore().read().find(rule => rule.id === task.preview_id);
      const goal = this.data.goals.find(goal => goal.id === task.goal_id);
      this.setData({ showPlanner: true, plannerDraft: existing || { id: cloudSchedules.newId(), title: task.title, goal_id: task.goal_id,
        source_task_id: task.id, start_date: task.date, end_date: goal?.end_date || schedule.addDays(task.date, 29),
        start_time: task.start_time || '08:00', repeat_mode: 'weekly', weekdays: [1, 2, 3, 4, 5] } });
    } catch (err) { wx.showToast({ title: err.message, icon: 'none' }); }
  },
  async savePlanPreview(e) {
    const session = this.syncGoalSession();
    if (!session || !this.data.showPlanner || this.data.scheduleSaving) return;
    const draft = { ...e.detail, id: this.data.plannerDraft.id, cloud: !!this.data.plannerDraft.cloud, version: this.data.plannerDraft.version };
    const run = this._scheduleMutation = {};
    this.setData({ scheduleSaving: true });
    try {
      await this.scheduleStore().save(draft);
      if (this._scheduleMutation !== run || !this.ownsGoalSession(session) || this._goalHidden) return;
      this.setData({ showPlanner: false }); this.rebuildWeek();
      wx.showToast({ title: '排期已保存到云端', icon: 'success' });
    } catch (err) { if (this.ownsGoalSession(session) && !this._goalHidden) wx.showToast({ title: err.message || String(err) || '保存结果未确认，请重试', icon: 'none' }); }
    finally { if (this._scheduleMutation === run && this.ownsGoalSession(session)) this.setData({ scheduleSaving: false }); }
  },
  async removePlanPreview(e) {
    const session = this.syncGoalSession();
    if (!session || !this.data.showPlanner || this.data.scheduleSaving || e.detail.id !== this.data.plannerDraft.id) return;
    const run = this._scheduleMutation = {}; this.setData({ scheduleSaving: true });
    try {
      await this.scheduleStore().remove(this.data.plannerDraft);
      if (this._scheduleMutation !== run || !this.ownsGoalSession(session) || this._goalHidden) return;
      this.setData({ showPlanner: false }); this.rebuildWeek();
    } catch (err) { if (this.ownsGoalSession(session) && !this._goalHidden) wx.showToast({ title: err.message || String(err), icon: 'none' }); }
    finally { if (this._scheduleMutation === run && this.ownsGoalSession(session)) this.setData({ scheduleSaving: false }); }
  },
  openDailyTask(e) {
    if (!this.syncGoalSession()) return;
    const task = this.data.selectedDay?.tasks.find(item => item.key === e.currentTarget.dataset.key);
    if (!task) return;
    if (task.isPreview) return this.editCalendarPlan(e);
    if (task.goal_id) wx.navigateTo({ url: '/pages/goal-detail/goal-detail?id=' + encodeURIComponent(task.goal_id) +
      '&date=' + task.date + '&task=' + encodeURIComponent(task.id) });
  },

  // ===== 目标 CRUD =====

  // 只选择当前可见的目标；收起已完成列表或刷新后，移除不可见的选择。
  applyGoalSelection(ids, mode, extra = {}) {
    const goals = extra.goals || this.data.goals;
    const expanded = extra.completedGoalsExpanded === undefined ? this.data.completedGoalsExpanded : extra.completedGoalsExpanded;
    const visibleIds = goals.filter(g => g.status !== 'done' || expanded).map(g => g.id);
    const selected = mode ? [...new Set(ids)].filter(id => visibleIds.includes(id)) : [];
    const selectionMode = selected.length ? mode : '';
    if (selectionMode !== this.data.goalSelectionMode || JSON.stringify(selected) !== JSON.stringify(this.data.selectedGoalIds)) {
      this._goalDeleteConfirm = null;
    }
    this.setData({ ...extra, goalSelectionMode: selectionMode, selectedGoalIds: selected,
      goals: goals.map(g => ({ ...g, isSelected: selected.includes(g.id) })),
      allVisibleGoalsSelected: visibleIds.length > 0 && selected.length === visibleIds.length });
  },

  onGoalLongPress(e) {
    const session = this.syncGoalSession();
    const id = String(e.currentTarget.dataset.id || '');
    if (!session || this._goalHidden || this.data.deletingGoals || this.data.showForm || this._goalDeleteConfirm) return;
    if (this._todayCheckins?.size) return wx.showToast({ title: '请等待打卡完成', icon: 'none' });
    if (!this.data.goals.some(g => g.id === id && (g.status !== 'done' || this.data.completedGoalsExpanded))) return;
    this.applyGoalSelection([...this.data.selectedGoalIds, id], 'multiple', {
      expandedGoalId: '', goalDeletionMessage: '', goalDeleteProgress: 0, goalDeleteTotal: 0 });
  },

  toggleGoalSelection(id) {
    if (!this.data.goalSelectionMode || this.data.deletingGoals) return;
    const ids = this.data.selectedGoalIds;
    const selected = ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id];
    this.applyGoalSelection(selected, this.data.goalSelectionMode, { goalDeletionMessage: '' });
  },

  selectAllGoals() {
    if (!this.syncGoalSession() || this.data.goalSelectionMode !== 'multiple' || this.data.deletingGoals) return;
    const ids = this.data.allVisibleGoalsSelected ? [] : this.data.goals
      .filter(g => g.status !== 'done' || this.data.completedGoalsExpanded).map(g => g.id);
    this.applyGoalSelection(ids, 'multiple', { goalDeletionMessage: '' });
  },

  cancelGoalSelection() {
    if (this.data.deletingGoals) return;
    this._goalDeleteConfirm = null;
    this.applyGoalSelection([], '', { goalDeletionMessage: '' });
  },

  confirmDeleteGoals() {
    const session = this.syncGoalSession();
    if (!session || this._goalHidden || this.data.deletingGoals || this._goalDeleteConfirm || !this.data.selectedGoalIds.length) return;
    const ids = this.data.selectedGoalIds.slice();
    const confirmation = this._goalDeleteConfirm = {};
    const titles = this.data.goals.filter(g => ids.includes(g.id)).slice(0, 3).map(g => '「' + g.title + '」').join('、');
    wx.showModal({
      title: '删除选中的 ' + ids.length + ' 个目标？',
      content: titles + (ids.length > 3 ? '等' : '') + '将从目标列表移除。确认后执行删除。',
      confirmText: '确认删除', confirmColor: '#B4483F',
      success: res => {
        if (this._goalDeleteConfirm !== confirmation) return;
        this._goalDeleteConfirm = null;
        if (res.confirm && this.ownsGoalSession(session) && !this._goalHidden &&
            JSON.stringify(ids) === JSON.stringify(this.data.selectedGoalIds)) return this.deleteSelectedGoals(session, ids);
      },
      fail: () => { if (this._goalDeleteConfirm === confirmation) this._goalDeleteConfirm = null; },
    });
  },

  async deleteSelectedGoals(session, ids) {
    if (!this.ownsGoalSession(session) || this._goalHidden || this.data.deletingGoals) return;
    const run = this._goalDeleteRun = {};
    const current = () => this._goalDeleteRun === run && this.ownsGoalSession(session) && !this._goalHidden;
    this._goalListRead = null; // 删除前发出的读取不能把已删除卡片放回列表。
    this._weekRead = null;
    this.setData({ deletingGoals: true, loading: false, weekLoading: false, goalDeleteProgress: 0, goalDeleteTotal: ids.length, goalDeletionMessage: '' });
    let removed = 0;
    try {
      for (const id of ids) {
        if (!current()) return;
        const receipt = await cloudApi.deleteGoal(id);
        if (!current()) return;
        if (receipt?.success !== true) throw new Error('删除结果未确认');
        removed++;
        const goals = this.data.goals.filter(g => g.id !== id);
        this.applyGoalSelection(this.data.selectedGoalIds.filter(value => value !== id), this.data.goalSelectionMode, {
          goals, completedGoalCount: goals.filter(g => g.status === 'done').length, goalDeleteProgress: removed });
        this.rebuildWeek();
      }
      if (!current()) return;
      this.applyGoalSelection([], '', { goalDeletionMessage: '' });
      wx.showToast({ title: '已删除 ' + removed + ' 个目标', icon: 'success' });
    } catch (_) {
      if (!current()) return;
      // 没收到成功回执的请求可能已执行，不把网络错误当成删除成功。
      this.setData({ goalDeletionMessage: '已确认删除 ' + removed + ' 个，剩余 ' + (ids.length - removed) + ' 个结果未确认。请刷新核对，或重试选中项。' });
      wx.showToast({ title: '部分结果未确认，请核对', icon: 'none' });
    } finally {
      if (current()) {
        this._goalDeleteRun = null;
        this.setData({ deletingGoals: false });
      }
    }
  },

  readGoalCreation() {
    try {
      const saved = wx.getStorageSync(GOAL_CREATION_PREFIX + this._goalScope) || null;
      const request = saved?.request;
      if (saved && (saved.version !== 1 || !request || typeof request.title !== 'string' || !request.title.trim() ||
          typeof request.description !== 'string' || typeof request.emoji !== 'string' ||
          !Number.isSafeInteger(request.target_days) || request.target_days < 1 ||
          !schedule.validDate(request.start_date) || typeof request.request_id !== 'string' ||
          !/^[\w:.-]{1,128}$/.test(request.request_id))) throw new Error('待确认目标无效');
      this.setData({ goalCreationPending: !!request, goalCreationStart: request?.start_date || '', goalCreationStorageError: '' });
      return request || null;
    } catch (_) {
      this.setData({ goalCreationStorageError: '本机待确认记录读取失败，请重试。' });
      return undefined;
    }
  },

  showGoalCreation(request) {
    this._shownGoalCreationId = request.request_id;
    this.setData({ showForm: true, formTitle: request.title, formDesc: request.description, formDays: request.target_days,
      formEmoji: request.emoji, goalCreationPending: true, goalCreationStart: request.start_date });
  },

  showCreateForm() {
    if (!this.syncGoalSession() || this.data.submittingGoal || this.data.goalSelectionMode || this.data.deletingGoals) return;
    const pending = this.readGoalCreation();
    if (pending) return this.showGoalCreation(pending);
    if (pending === undefined) return;
    this._shownGoalCreationId = null;
    const randomEmoji = EMOJI_OPTIONS[Math.floor(Math.random() * EMOJI_OPTIONS.length)];
    this.setData({ showForm: true, formTitle: "", formDesc: "", formDays: 30, formEmoji: randomEmoji });
  },

  cancelForm() {
    if (this.data.submittingGoal) return;
    this.setData({ showForm: false, formTitle: "", formDesc: "", formDays: 30 });
  },

  onTitle(e) { if (!this.data.goalCreationPending && !this.data.submittingGoal) this.setData({ formTitle: e.detail.value }); },
  onDesc(e) { if (!this.data.goalCreationPending && !this.data.submittingGoal) this.setData({ formDesc: e.detail.value }); },
  selectDays(e) { if (!this.data.goalCreationPending && !this.data.submittingGoal) this.setData({ formDays: e.currentTarget.dataset.days }); },

  selectEmoji(e) {
    if (!this.data.goalCreationPending && !this.data.submittingGoal) this.setData({ formEmoji: e.currentTarget.dataset.emoji });
  },

  toggleGoalTasks(e) {
    if (this.data.goalSelectionMode) return this.goDetail(e);
    const id = e.currentTarget.dataset.id;
    this.setData({ expandedGoalId: this.data.expandedGoalId === id ? '' : id });
  },

  toggleCompletedGoals() {
    if (this.data.deletingGoals) return;
    this.applyGoalSelection(this.data.selectedGoalIds, this.data.goalSelectionMode, { completedGoalsExpanded: !this.data.completedGoalsExpanded });
  },

  async submitGoal() {
    const session = this.syncGoalSession();
    if (!session || this.data.submittingGoal) return;
    const key = GOAL_CREATION_PREFIX + this._goalScope;
    let request = this.readGoalCreation();
    if (request === undefined) return;
    if (request && request.request_id !== this._shownGoalCreationId) return this.showGoalCreation(request);
    if (!request && this._shownGoalCreationId) {
      this._shownGoalCreationId = null;
      this.setData({ showForm: false });
      return this.loadGoals();
    }
    if (!request) {
      const title = this.data.formTitle.trim();
      if (!title) return wx.showToast({ title: '请输入目标名称', icon: 'none' });
      const days = Number(this.data.formDays);
      if (!Number.isSafeInteger(days) || days < 1) return wx.showToast({ title: '请选择有效的目标天数', icon: 'none' });
      request = { title, description: this.data.formDesc.trim() || '努力实现这个目标！', emoji: this.data.formEmoji || '🎆',
        target_value: days, target_days: days, start_date: this._todayStr(),
        request_id: 'goal-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) };
      try { wx.setStorageSync(key, { version: 1, request }); }
      catch (_) {
        this.setData({ goalCreationStorageError: '本机未能保留目标原稿，请稍后重试。' });
        return;
      }
      this.showGoalCreation(request);
    }
    this.setData({ submittingGoal: true });
    try {
      const receipt = await cloudApi.createGoalOnce(request);
      if (!this.ownsGoalSession(session)) return;
      if (!receipt?.rejected && (!receipt?.success || !receipt.id)) throw new Error('创建结果未确认');
      if (wx.getStorageSync(key)?.request?.request_id === request.request_id) wx.removeStorageSync(key);
      this._shownGoalCreationId = null;
      this.readGoalCreation();
      if (receipt.rejected) return wx.showToast({ title: receipt.message || '目标未受理，请核对表单', icon: 'none' });
      wx.showToast({ title: `《${request.title}》已创建 🎶`, icon: 'success' });
      this.setData({ showForm: false, formTitle: "", formDesc: "" });
      this.loadGoals();
      this.loadWeekTasks();
    } catch (err) {
      if (!this.ownsGoalSession(session)) return;
      const outdated = err === '未知操作: createGoalOnce';
      wx.showToast({ title: outdated ? '云端待更新，目标原稿已保留' : '创建结果待确认，请继续确认原目标', icon: 'none' });
    } finally {
      if (this.ownsGoalSession(session)) this.setData({ submittingGoal: false });
    }
  },

  // 【V8.4修复】今日任务打卡（同步到后端 + 触发成长值）
  async toggleTodayTask(e) {
    const session = this.syncGoalSession();
    if (!session || this.data.goalSelectionMode || this.data.deletingGoals) return;
    const date = this._todayStr();
    if (this._goalListDate && this._goalListDate !== date) return this.loadGoals();
    const goalId = e.currentTarget.dataset.goalid;
    const taskId = e.currentTarget.dataset.taskid;

    // 找到当前任务
    var goal = this.data.goals.find(function(g) {
      return String(g._id || g.id) === String(goalId);
    });
    if (!goal) return;
    var task = (goal.todayTasks || []).find(function(t) { return t.id === taskId; });
    if (!task) return;
    if (task.done) return wx.showToast({ title: '该任务已完成', icon: 'none' });
    const inFlight = this._todayCheckins || (this._todayCheckins = new Set());
    if (inFlight.has(taskId)) return;
    inFlight.add(taskId);

    try {
      // 1. 调用后端打卡
      const checkinResult = await cloudApi.taskCheckin({ task_id: taskId, pet_growth: true });
      if (!this.ownsGoalSession(session)) return;
      if (!checkinResult?.success) throw new Error('打卡结果未确认');
      if (date !== this._todayStr()) return this.loadGoals();

      // 3. 更新本地状态
      const goals = this.data.goals.map(g => {
        const gId = g._id || g.id;
        if (String(gId) !== String(goalId)) return g;
        const updatedTasks = (g.todayTasks || []).map(t =>
          t.id === taskId ? { ...t, done: true } : t
        );
        const doneCount = updatedTasks.filter(t => t.done).length;
        const totalCount = updatedTasks.length || 1;
        // 今日任务全部完成 → 完成天数+1
        const newCompletedDays = Math.max(g.completed_days || 0, checkinResult.completed_days || 0);
        return {
          ...g,
          todayTasks: updatedTasks,
          todayDoneCount: doneCount,
          progress: Math.round((doneCount / totalCount) * 100),
          completed_days: newCompletedDays,
        };
      });
      this.setData({ goals });
      const todayRows = this._weekRows?.[date];
      if (todayRows) this._weekRows[date] = { ...todayRows, tasks: todayRows.tasks.map(t =>
        String(t.id || t._id) === String(taskId) ? { ...t, completed: true } : t) };
      this.rebuildWeek();
      this.loadWeekTasks();
      wx.showToast({ title: checkinResult.already_completed ? '任务已完成' : '打卡成功 ⭐', icon: 'success' });
      if (this.data.loading) this.loadGoals();
    } catch (err) {
      if (!this.ownsGoalSession(session) || date !== this._todayStr()) return;
      console.error('打卡失败:', err);
      wx.showToast({ title: '打卡失败，请重试', icon: 'none' });
    } finally {
      inFlight.delete(taskId);
    }
  },

  // 跳转目标详情
  goDetail(e) {
    const session = this.syncGoalSession();
    const id = String(e.currentTarget.dataset.id || '');
    if (!session || this._goalHidden || this.data.deletingGoals) return;
    if (this.data.goalSelectionMode) return this.toggleGoalSelection(id);
    if (this.ownsGoalSession(session)) {
      wx.navigateTo({ url: "/pages/goal-detail/goal-detail?id=" + encodeURIComponent(id) });
    }
  },
});
