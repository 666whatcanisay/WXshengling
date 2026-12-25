const cloudApi = require("../../utils/cloudApi");
const schedule = require('../../utils/planSchedule');
const taskTime = require('../../utils/taskTime');
const weekPlanner = require('../../utils/weekPlanner');
const { accountScope } = require('../../utils/userSession');
const cloudSchedules = require('../../utils/cloudSchedules');
const isClosed = status => ['done', 'abandoned', 'deleted'].includes(status)
const TASK_CREATION_PREFIX = 'manual_task_creation_v1:'
const TIME_SAVE_PREFIX = 'task_time_save_v1:'

Page({
  data: {
    goal: null, goalClosed: false, tasks: [], filteredTasks: [], completedTaskCount: 0,
    result: null, showAdd: false, submittingTask: false, closingGoal: false, taskTitle: "", taskXp: 10,
    taskCreationPending: false, taskCreationStorageError: '', taskCreationDate: '',
    today: "", selectedDate: "", filter: "all", sortBy: "date", loading: false, loadError: false, goalId: null,
    focusedTask: '', taskAnchor: '', focusMissing: false, accountChanged: false,
    showTime: false, editingTaskId: '', editingTaskTitle: '', savingTime: false, timeSavePending: false, timeError: '',
    taskStartTime: '', taskReminderRepeat: 'none', taskReminderEnd: '', addingCalendarId: '',
    showWeekPlanner: false, weekPlannerDraft: null, weekPlannerGoals: [],
    taskExecutionMode: 'once', taskExecutionDays: [], taskExecutionStart: '', taskExecutionEnd: '', localWeekNotice: '',
    taskExecutionOptions: weekPlanner.WEEKDAYS.map((name, index) => ({ day: index + 1, label: '周' + name.slice(-1), selected: false })),
    scheduleSaving: false, scheduleCloudError: '',
  },

  onLoad(e) {
    const ds = schedule.today()
    const goalId = e.id || null
    const date = schedule.validDate(e.date) ? e.date : ds
    this.setData({ today: ds, selectedDate: date, goalId, focusedTask: typeof e.task === 'string' && date === e.date ? e.task : '' })
    if (goalId && this.ownsDetailSession(this.detailSession())) this.readTaskCreation()
    return this.loadGoalDetail(goalId)
  },

  detailSession() {
    if (this._detailSession === undefined) {
      const { globalData } = getApp()
      this._detailScope = accountScope(globalData)
      this._detailSession = this._detailScope ? globalData.userInfo : null
    }
    return this._detailSession
  },

  ownsDetailSession(session) {
    const { globalData } = getApp()
    return !!session && this._detailSession === session && globalData.userInfo === session && this._detailScope === accountScope(globalData)
  },

  async loadGoalDetail(id) {
    const session = this.detailSession()
    if (!id || !this.ownsDetailSession(session)) return
    const selectedDate = this.data.selectedDate || schedule.today()
    const loadId = (this._loadId || 0) + 1
    this._loadId = loadId
    const current = () => loadId === this._loadId && this.ownsDetailSession(session)
    this.setData({ loading: true, loadError: false })
    try {
      // 【V8.5修复】callCloud 已自动解包 .data，res 直接是目标对象
      const res = await cloudApi.goalDetail(id)
      if (!current()) return
      const goalData = res
      if (!goalData) throw new Error('目标不存在')
      const taskRes = await cloudApi.tasks({ date: selectedDate, goal_id: id })
      if (!current()) return
      const rawTasks = Array.isArray(taskRes) ? taskRes : (taskRes.data || [])
      const taskList = rawTasks.filter(t => t.goal_id === id)

      const completed = taskList.filter(t => t.completed).length
      this.setData({
        goal: {
          id: goalData._id, title: goalData.title, description: goalData.description || "",
          target_days: goalData.target_days || goalData.target_value || 30, status: goalData.status || "active",
          statusLabel: this.statusText(goalData.status || 'active'),
          progress: goalData.progress || 0, emoji: goalData.emoji || "🎯",
          start_date: goalData.start_date || '', end_date: goalData.end_date || '',
        },
        goalClosed: isClosed(goalData.status),
        tasks: taskList.map(t => ({ ...t, task_date: t.date || selectedDate, timeLabel: taskTime.label(t) })),
        completedTaskCount: completed,
      })
      this.applyFilter()
      this.refreshPreviewLabels()
      if (this.data.focusedTask && !this.data.taskAnchor) {
        const index = this.data.filteredTasks.findIndex(task => String(task.id) === this.data.focusedTask)
        this.setData({ taskAnchor: index >= 0 ? 'goal-task-' + index : '', focusMissing: index < 0 })
      }
    } catch (err) {
      if (!current()) return
      this.setData({ loadError: true })
      console.error("[目标详情] 加载失败:", err)
      wx.showToast({ title: "加载失败", icon: "none" })
    } finally {
      if (current()) this.setData({ loading: false })
    }
  },

  onShow() {
    if (this.ownsDetailSession(this.detailSession())) { this.refreshPreviewLabels(); return this.loadScheduleRules() }
    this._detailSession = null
    this.setData({ accountChanged: true, goal: null, tasks: [], filteredTasks: [], completedTaskCount: 0,
      loading: false, loadError: false, result: null, showAdd: false, submittingTask: false, closingGoal: false,
      taskCreationPending: false, taskCreationStorageError: '', taskCreationDate: '',
      taskTitle: '', focusedTask: '', taskAnchor: '', focusMissing: false })
    this.setData({ showTime: false, editingTaskId: '', editingTaskTitle: '', savingTime: false,
      timeSavePending: false, timeError: '', taskStartTime: '', taskReminderRepeat: 'none', taskReminderEnd: '', addingCalendarId: '' })
    this.setData({ showWeekPlanner: false, weekPlannerDraft: null, weekPlannerGoals: [], scheduleSaving: false, scheduleCloudError: '' })
    this.setTaskExecution('once', [])
    this.setData({ localWeekNotice: '', taskExecutionStart: '', taskExecutionEnd: '' })
  },
  onUnload() { this._detailSession = null },

  statusText(s) {
    const map = { active: "进行中", doing: "进行中", todo: "待开始", done: "已完成", abandoned: "已放弃" }
    return map[s] || s
  },

  applyFilter() {
    let filtered = [...this.data.tasks]
    if (this.data.filter === "completed") filtered = filtered.filter(t => t.completed)
    else if (this.data.filter === "pending") filtered = filtered.filter(t => !t.completed)
    if (this.data.sortBy === "date") filtered.sort((a, b) =>
      ((a.task_date || '') + (a.start_time || '99:99')).localeCompare((b.task_date || '') + (b.start_time || '99:99')))
    else if (this.data.sortBy === "xp") filtered.sort((a, b) => (b.xp_reward || 0) - (a.xp_reward || 0))
    this.setData({ filteredTasks: filtered })
  },

  setFilter(e) { this.setData({ filter: e.currentTarget.dataset.filter }, () => this.applyFilter()) },
  setSort(e) { this.setData({ sortBy: e.currentTarget.dataset.sort }, () => this.applyFilter()) },
  onTaskDateChange(e) {
    if (this.data.savingTime || this.data.submittingTask) return
    if (!this.ownsDetailSession(this.detailSession()) || !schedule.validDate(e.detail.value)) return
    this.setData({ selectedDate: e.detail.value, result: null, tasks: [], filteredTasks: [], completedTaskCount: 0,
      focusedTask: '', taskAnchor: '', focusMissing: false })
    return this.loadGoalDetail(this.data.goalId)
  },
  retryLoad() { return this.loadGoalDetail(this.data.goalId) },

  async checkinTask(e) {
    const session = this.detailSession()
    if (!this.ownsDetailSession(session)) return
    const taskId = e.currentTarget.dataset.id
    const { goalId, selectedDate } = this.data
    const current = () => this.ownsDetailSession(session) && this.data.goalId === goalId && this.data.selectedDate === selectedDate
    const task = this.data.tasks.find(item => item.id === taskId)
    if (!task || task.isLocalPreview || task.completed || this.data.goalClosed) return
    if (selectedDate > schedule.today()) return wx.showToast({ title: '这项任务尚未到执行日期', icon: 'none' })
    const inFlight = this._taskCheckins || (this._taskCheckins = new Set())
    if (inFlight.has(taskId)) return
    inFlight.add(taskId)
    try {
      const res = await cloudApi.taskCheckin({ task_id: taskId, pet_growth: true })
      if (!current()) return
      if (!res?.success) throw new Error('打卡结果未确认')
      const tasks = this.data.tasks.map(t => t.id === taskId ? { ...t, completed: true } : t)
      const completed = tasks.filter(t => t.completed).length
      this.setData({
        tasks, completedTaskCount: completed,
        result: res.already_completed ? null : { xp_added: res.xp_earned || 0, streak_bonus: 0, total_xp: res.xp_earned || 0 },
      })
      this.applyFilter()
      if (this.data.loading) this.loadGoalDetail(goalId)
    } catch (err) {
      if (!current()) return
      wx.showToast({ title: typeof err === 'string' ? err : err.message || "打卡失败", icon: "none" })
    } finally {
      inFlight.delete(taskId)
    }
  },

  closeResult() { this.setData({ result: null }) },
  scheduleStore() {
    if (!this._scheduleStore?.current()) this._scheduleStore = cloudSchedules.createStore({ api: cloudApi, wx, getApp })
    return this._scheduleStore
  },
  async loadScheduleRules() {
    const session = this.detailSession()
    if (!this.ownsDetailSession(session)) return
    const run = this._scheduleRead = {}
    try {
      await this.scheduleStore().load()
      if (this._scheduleRead !== run || !this.ownsDetailSession(session)) return
      this.setData({ scheduleCloudError: '' }); this.refreshPreviewLabels()
    } catch (_) { if (this._scheduleRead === run && this.ownsDetailSession(session)) this.setData({ scheduleCloudError: '云端排期未能读取，点击重试', }) }
  },
  refreshPreviewLabels() {
    let rules = []
    try { rules = this.scheduleStore().read() } catch (_) { /* Keep existing task records readable. */ }
    const actual = this.data.tasks.filter(task => !task.isLocalPreview)
    const tasks = actual.map(task => {
      const preview = rules.find(rule => rule.source_task_id === task.id && rule.goal_id === this.data.goalId)
      return { ...task, previewScheduleLabel: preview ? (preview.cloud ? '云端排期 · ' : '本机预览 · ') + weekPlanner.ruleLabel(preview) : '' }
    })
    const date = this.data.selectedDate
    if (!this.data.goalClosed) for (const rule of rules.filter(rule => rule.goal_id === this.data.goalId && !actual.some(task => task.id === rule.source_task_id) && weekPlanner.occursOn(rule, date))) {
      tasks.push({ id: 'local:' + rule.id + ':' + date, preview_id: rule.id, isLocalPreview: true,
        isCloudPlan: !!rule.cloud,
        goal_id: this.data.goalId, title: rule.title, date, task_date: date, start_time: rule.start_time,
        completed: false, timeLabel: rule.start_time + ' 开始', previewScheduleLabel: (rule.cloud ? '云端排期 · ' : '本机预览 · ') + weekPlanner.ruleLabel(rule) })
    }
    this.setData({ tasks, completedTaskCount: actual.filter(task => task.completed).length })
    this.applyFilter()
  },
  openWeekPlanner(e) {
    if (!this.ownsDetailSession(this.detailSession()) || this.data.goalClosed) return
    const task = this.data.tasks.find(task => task.id === e.currentTarget.dataset.id)
    if (!task || task.completed) return
    try {
      const preview = this.scheduleStore().read().find(rule => task.isLocalPreview ? rule.id === task.preview_id : rule.source_task_id === task.id)
      const date = task.date || task.task_date || this.data.selectedDate
      this.setData({ showWeekPlanner: true, weekPlannerGoals: [this.data.goal], weekPlannerDraft: preview || {
        id: cloudSchedules.newId(), title: task.title, goal_id: this.data.goalId, source_task_id: task.id,
        start_date: date, end_date: this.data.goal.end_date || schedule.addDays(date, 29),
        start_time: task.start_time || '08:00', repeat_mode: 'weekly', weekdays: [1, 2, 3, 4, 5] } })
    } catch (err) { wx.showToast({ title: err.message, icon: 'none' }) }
  },
  closeWeekPlanner() { if (!this.data.scheduleSaving) this.setData({ showWeekPlanner: false }) },
  async saveWeekPreview(e) {
    const session = this.detailSession()
    if (!this.ownsDetailSession(session) || !this.data.showWeekPlanner || this.data.scheduleSaving) return
    this.setData({ scheduleSaving: true })
    try {
      await this.scheduleStore().save({ ...e.detail, id: this.data.weekPlannerDraft.id, cloud: !!this.data.weekPlannerDraft.cloud,
        version: this.data.weekPlannerDraft.version, goal_id: this.data.goalId, source_task_id: this.data.weekPlannerDraft.source_task_id })
      if (!this.ownsDetailSession(session)) return
      this.setData({ showWeekPlanner: false }); this.refreshPreviewLabels()
      wx.showToast({ title: '排期已保存到云端', icon: 'success' })
    } catch (err) { if (this.ownsDetailSession(session)) wx.showToast({ title: err.message || String(err), icon: 'none' }) }
    finally { if (this.ownsDetailSession(session)) this.setData({ scheduleSaving: false }) }
  },
  async removeWeekPreview(e) {
    const session = this.detailSession()
    if (!this.ownsDetailSession(session) || !this.data.showWeekPlanner || this.data.scheduleSaving || e.detail.id !== this.data.weekPlannerDraft.id) return
    this.setData({ scheduleSaving: true })
    try {
      await this.scheduleStore().remove(this.data.weekPlannerDraft)
      if (!this.ownsDetailSession(session)) return
      this.setData({ showWeekPlanner: false, localWeekNotice: '' }); this.refreshPreviewLabels()
    } catch (err) { if (this.ownsDetailSession(session)) wx.showToast({ title: err.message || String(err), icon: 'none' }) }
    finally { if (this.ownsDetailSession(session)) this.setData({ scheduleSaving: false }) }
  },
  taskCreationKey() {
    return TASK_CREATION_PREFIX + JSON.stringify([this._detailScope, this.data.goalId])
  },
  readTaskCreation() {
    try {
      const saved = wx.getStorageSync(this.taskCreationKey()) || null
      if (saved && (saved.version !== 1 || saved.goal_id !== this.data.goalId || !schedule.validDate(saved.date) ||
          typeof saved.title !== 'string' || !saved.title.trim() || !Number.isInteger(saved.xp_reward) ||
          typeof saved.request_id !== 'string' || !/^[\w:.-]{1,128}$/.test(saved.request_id))) throw new Error('待确认记录无效')
      if (saved?.start_time !== undefined && !taskTime.validSettings(saved)) throw new Error('待确认时间无效')
      this.setData({ taskCreationPending: !!saved, taskCreationStorageError: '', taskCreationDate: saved?.date || '' })
      return saved
    } catch (_) {
      this.setData({ taskCreationStorageError: '本机待确认记录读取失败，暂时无法添加任务。' })
      return undefined
    }
  },
  showTaskCreation(request) {
    this._shownTaskCreationId = request.request_id
    this.setData({ showAdd: true, taskTitle: request.title, taskXp: request.xp_reward,
      taskStartTime: request.start_time || '', taskReminderRepeat: request.reminder_repeat || 'none', taskReminderEnd: request.reminder_end_date || '',
      taskCreationPending: true, taskCreationDate: request.date })
    this.setTaskExecution('once', [])
  },
  showAddTask() {
    if (!this.ownsDetailSession(this.detailSession()) || !this.data.goalId || this.data.submittingTask) return
    const pending = this.readTaskCreation()
    if (pending) return this.showTaskCreation(pending)
    if (pending === undefined || this.data.goalClosed) return
    this._shownTaskCreationId = null
    this._newWeekRuleId = cloudSchedules.newId()
    this.setData({ showAdd: true, taskTitle: '', taskXp: 10, taskStartTime: '', taskReminderRepeat: 'none', taskReminderEnd: '', taskExecutionStart: '', taskExecutionEnd: '' })
    this.setTaskExecution('once', [])
  },
  cancelAdd() { if (!this.data.submittingTask) this.setData({ showAdd: false }) },
  onTaskTitle(e) { if (!this.data.taskCreationPending && !this.data.submittingTask) this.setData({ taskTitle: e.detail.value }) },
  selectTaskXp(e) { if (!this.data.taskCreationPending && !this.data.submittingTask) this.setData({ taskXp: Number(e.currentTarget.dataset.xp) }) },

  async submitTask() {
    const session = this.detailSession()
    if (!this.ownsDetailSession(session) || !this.data.goalId || this.data.submittingTask) return
    const { goalId, selectedDate } = this.data
    const key = this.taskCreationKey()
    let pending = this.readTaskCreation()
    if (pending === undefined) return
    if (pending && pending.request_id !== this._shownTaskCreationId) return this.showTaskCreation(pending)
    if (!pending && this._shownTaskCreationId) {
      this._shownTaskCreationId = null
      this.setData({ showAdd: false })
      return this.loadGoalDetail(goalId)
    }
    if (!pending && this.data.taskExecutionMode === 'weekly') return this.saveNewWeeklyTask(session)
    if (!pending) {
      if (this.data.goalClosed) return
      const title = this.data.taskTitle.trim()
      if (!title || title.length > 200) return wx.showToast({ title: '任务名称需为1至200字', icon: 'none' })
      const request_id = 'task-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
      pending = { version: 1, request_id, title, xp_reward: this.data.taskXp ?? 10, goal_id: goalId, date: selectedDate }
      if (this.data.taskStartTime) {
        Object.assign(pending, this.timeDraft())
        if (!taskTime.validSettings(pending)) return wx.showToast({ title: '请选择有效的开始时间和截止日期', icon: 'none' })
      }
      try { wx.setStorageSync(key, pending) }
      catch (_) {
        this.setData({ taskCreationStorageError: '本机未能保留任务原稿，请稍后重试。' })
        return
      }
      this.showTaskCreation(pending)
    }
    this.setData({ submittingTask: true })
    try {
      const { request_id, title, xp_reward, goal_id, date } = pending
      const receipt = await cloudApi.createTask({ request_id, title, xp_reward, goal_id, date })
      if (!this.ownsDetailSession(session)) return
      if (!receipt?.rejected && (!receipt?.success || !receipt.id)) throw new Error('添加结果未确认')
      let timeRejected = false
      if (!receipt.rejected && pending.start_time) {
        const request = { task_id: receipt.id, request_id: request_id + '-time', expected_version: 0,
          start_time: pending.start_time, reminder_repeat: pending.reminder_repeat, reminder_end_date: pending.reminder_end_date }
        const timed = await cloudApi.setTaskTime(request)
        if (!this.ownsDetailSession(session)) return
        timeRejected = !!timed?.rejected
        if (!timeRejected && !this.matchesTimeReceipt(timed, request)) throw new Error('时间保存结果未确认')
      }
      if (wx.getStorageSync(key)?.request_id === request_id) wx.removeStorageSync(key)
      this._shownTaskCreationId = null
      this.readTaskCreation()
      if (receipt.rejected) return wx.showToast({ title: receipt.message || '任务未受理，请核对表单', icon: 'none' })
      this.setData({ showAdd: false })
      if (date === this.data.selectedDate) await this.loadGoalDetail(goalId)
      if (this.ownsDetailSession(session)) wx.showToast({ title: timeRejected ? '任务已添加，时间需重新设置' : '任务已添加', icon: timeRejected ? 'none' : 'success' })
    } catch (err) {
      if (!this.ownsDetailSession(session)) return
      const outdated = err === '未知操作: createTaskOnce'
      wx.showToast({ title: outdated ? '云端待更新，任务原稿已保留' : '添加结果待确认，请继续确认原任务', icon: 'none' })
    } finally {
      if (this.ownsDetailSession(session)) this.setData({ submittingTask: false })
    }
  },

  setTaskExecution(mode, days) {
    const selected = [...new Set(days)].filter(day => Number.isInteger(day) && day >= 1 && day <= 7).sort((a, b) => a - b)
    const weekly = mode === 'weekly'
    const start = this.data.taskExecutionStart || this.data.selectedDate || schedule.today()
    const defaultEnd = this.data.goal?.end_date >= start ? this.data.goal.end_date : schedule.addDays(start, 29)
    this.setData({ taskExecutionMode: weekly ? 'weekly' : 'once', taskExecutionDays: weekly ? selected : [],
      taskExecutionStart: start, taskExecutionEnd: this.data.taskExecutionEnd || defaultEnd,
      taskExecutionOptions: weekPlanner.WEEKDAYS.map((name, index) => ({ day: index + 1, label: '周' + name.slice(-1), selected: weekly && selected.includes(index + 1) })) })
  },
  onTaskExecutionMode(e) {
    if (this.timeFieldsLocked() || !['once', 'weekly'].includes(e.currentTarget.dataset.mode)) return
    const mode = e.currentTarget.dataset.mode
    this.setTaskExecution(mode, this.data.taskExecutionDays.length ? this.data.taskExecutionDays : [1, 2, 3, 4, 5])
    if (mode === 'weekly' && !this.data.taskStartTime) this.setData({ taskStartTime: '08:00' })
  },
  toggleTaskWeekday(e) {
    if (this.timeFieldsLocked()) return
    const day = Number(e.currentTarget.dataset.day)
    if (!Number.isInteger(day) || day < 1 || day > 7) return
    const days = this.data.taskExecutionDays.includes(day) ? this.data.taskExecutionDays.filter(value => value !== day) : [...this.data.taskExecutionDays, day]
    this.setTaskExecution(days.length ? 'weekly' : 'once', days)
    if (days.length && !this.data.taskStartTime) this.setData({ taskStartTime: '08:00' })
  },
  presetTaskWeekdays(e) {
    if (this.timeFieldsLocked()) return
    this.setTaskExecution('weekly', e.currentTarget.dataset.preset === 'weekdays' ? [1, 2, 3, 4, 5] : [1, 2, 3, 4, 5, 6, 7])
    if (!this.data.taskStartTime) this.setData({ taskStartTime: '08:00' })
  },
  onTaskExecutionStart(e) {
    if (this.timeFieldsLocked() || !schedule.validDate(e.detail.value)) return
    const start = e.detail.value
    this.setData({ taskExecutionStart: start, taskExecutionEnd: this.data.taskExecutionEnd < start ? start : this.data.taskExecutionEnd })
  },
  onTaskExecutionEnd(e) { if (!this.timeFieldsLocked() && schedule.validDate(e.detail.value)) this.setData({ taskExecutionEnd: e.detail.value }) },
  async saveNewWeeklyTask(session) {
    if (!this.ownsDetailSession(session) || !this.data.showAdd || this.data.submittingTask || this.data.goalClosed) return
    const rule = { id: this._newWeekRuleId || (this._newWeekRuleId = cloudSchedules.newId()), title: this.data.taskTitle.trim(), goal_id: this.data.goalId, source_task_id: '',
      start_date: this.data.taskExecutionStart, end_date: this.data.taskExecutionEnd, start_time: this.data.taskStartTime,
      repeat_mode: 'weekly', weekdays: this.data.taskExecutionDays }
    const error = weekPlanner.validateRule(rule)
    if (error) return wx.showToast({ title: error, icon: 'none' })
    if (this.data.goal?.start_date && rule.start_date < this.data.goal.start_date) return wx.showToast({ title: '开始日期不能早于目标开始日', icon: 'none' })
    this.setData({ submittingTask: true })
    try {
      await this.scheduleStore().save(rule)
      if (!this.ownsDetailSession(session)) return
      this.setData({ showAdd: false, localWeekNotice: '云端排期：' + rule.start_date + ' 至 ' + rule.end_date + '（含当天），' + weekPlanner.ruleLabel(rule) + '。' })
      this.refreshPreviewLabels()
      wx.showToast({ title: '排期已保存到云端', icon: 'success' })
    } catch (error) { if (this.ownsDetailSession(session)) wx.showToast({ title: error.message || String(error) || '保存结果未确认，原填写内容保留', icon: 'none' }) }
    finally { if (this.ownsDetailSession(session)) this.setData({ submittingTask: false }) }
  },

  timeDraft() {
    return { start_time: this.data.taskStartTime, reminder_repeat: this.data.taskReminderRepeat,
      reminder_end_date: this.data.taskReminderRepeat === 'daily' ? this.data.taskReminderEnd : '' }
  },
  timeFieldsLocked() { return this.data.submittingTask || this.data.savingTime ||
    (this.data.showAdd ? this.data.taskCreationPending : this.data.timeSavePending) },
  onStartTime(e) { if (!this.timeFieldsLocked() && taskTime.validTime(e.detail.value)) this.setData({ taskStartTime: e.detail.value }) },
  clearStartTime() { if (!this.timeFieldsLocked()) this.setData({ taskStartTime: '', taskReminderRepeat: 'none', taskReminderEnd: '' }) },
  onReminderRepeat(e) {
    if (this.timeFieldsLocked() || !this.data.taskStartTime || !['none', 'daily'].includes(e.currentTarget.dataset.repeat)) return
    this.setData({ taskReminderRepeat: e.currentTarget.dataset.repeat,
      taskReminderEnd: this.data.taskReminderEnd || this.data.goal.end_date ||
        schedule.endDate(this.data.selectedDate, this.data.goal.target_days || 30) })
  },
  onReminderEnd(e) { if (!this.timeFieldsLocked() && schedule.validDate(e.detail.value)) this.setData({ taskReminderEnd: e.detail.value }) },
  timeSaveKey() { return TIME_SAVE_PREFIX + JSON.stringify([this._detailScope, this.data.goalId]) },
  readTimeSave() {
    const pending = wx.getStorageSync(this.timeSaveKey()) || null
    if (pending && (pending.version !== 1 || pending.goal_id !== this.data.goalId ||
        typeof pending.task_id !== 'string' || !pending.task_id || typeof pending.title !== 'string' ||
        typeof pending.request_id !== 'string' || !/^[\w:.-]{1,128}$/.test(pending.request_id) ||
        !Number.isSafeInteger(pending.expected_version) || pending.expected_version < 0 || !taskTime.validSettings(pending))) throw new Error('待确认时间记录无效')
    return pending
  },
  openTaskTime(e) {
    if (!this.ownsDetailSession(this.detailSession()) || this.data.goalClosed || this.data.savingTime) return
    try {
      const pending = this.readTimeSave()
      const task = this.data.tasks.find(t => t.id === e.currentTarget.dataset.id)
      if (task?.isLocalPreview) return this.openWeekPlanner(e)
      if (!pending && (!task || task.completed)) return
      const source = pending || task
      this.setData({ showTime: true, editingTaskId: source.task_id || source.id, editingTaskTitle: source.title,
        taskStartTime: source.start_time || '', taskReminderRepeat: source.reminder_repeat || 'none',
        taskReminderEnd: source.reminder_end_date || '', timeSavePending: !!pending, timeError: '' })
    } catch (_) { wx.showToast({ title: '本机待确认时间读取失败，请重试', icon: 'none' }) }
  },
  cancelTaskTime() { if (!this.data.savingTime) this.setData({ showTime: false }) },
  matchesTimeReceipt(receipt, request) {
    return receipt?.success === true && receipt.task_id === request.task_id && receipt.request_id === request.request_id &&
      receipt.start_time === request.start_time && receipt.reminder_repeat === request.reminder_repeat &&
      receipt.reminder_end_date === request.reminder_end_date && Number.isSafeInteger(receipt.schedule_version) && receipt.schedule_version > 0
  },
  async saveTaskTime() {
    const session = this.detailSession()
    if (!this.ownsDetailSession(session) || this.data.savingTime || !this.data.showTime) return
    let request
    try {
      request = this.readTimeSave()
      if (!request) {
        const task = this.data.tasks.find(t => t.id === this.data.editingTaskId)
        if (!task || task.completed || this.data.goalClosed) return
        request = { version: 1, task_id: task.id, goal_id: this.data.goalId, title: task.title,
          expected_version: task.schedule_version || 0, request_id: 'time-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2), ...this.timeDraft() }
        if (!taskTime.validSettings(request)) return this.setData({ timeError: '请选择有效的开始时间和截止日期' })
        wx.setStorageSync(this.timeSaveKey(), request)
      }
    } catch (_) { return this.setData({ timeError: '本机未能保留时间设置，请稍后重试' }) }
    this.setData({ savingTime: true, timeSavePending: true, timeError: '' })
    try {
      const receipt = await cloudApi.setTaskTime(request)
      if (!this.ownsDetailSession(session)) return
      if (!receipt?.rejected && !this.matchesTimeReceipt(receipt, request)) throw new Error('保存结果未确认')
      if (wx.getStorageSync(this.timeSaveKey())?.request_id === request.request_id) wx.removeStorageSync(this.timeSaveKey())
      this._loadId = (this._loadId || 0) + 1
      this.setData({ timeSavePending: false, showTime: !!receipt.rejected, timeError: receipt.rejected ? receipt.message || '未保存，请重新设置' : '' })
      await this.loadGoalDetail(this.data.goalId)
      if (this.ownsDetailSession(session) && !receipt.rejected) wx.showToast({ title: '开始时间已保存', icon: 'success' })
    } catch (_) {
      if (this.ownsDetailSession(session)) this.setData({ timeError: '保存结果待确认，请继续确认原设置' })
    } finally {
      if (this.ownsDetailSession(session)) this.setData({ savingTime: false })
    }
  },
  addTaskCalendar(e) {
    const session = this.detailSession()
    const task = this.data.tasks.find(t => t.id === e.currentTarget.dataset.id)
    if (!this.ownsDetailSession(session) || !task || task.isLocalPreview || task.completed || this.data.goalClosed || this.data.addingCalendarId) return
    try {
      const { method, options } = taskTime.calendarOptions({ ...task, date: task.date || task.task_date }, this.data.goal)
      if (typeof wx[method] !== 'function' || (wx.canIUse && !wx.canIUse(method))) throw new Error('当前微信不支持日历提醒，请在手机最新版微信使用')
      const key = 'task_calendar_v1:' + this._detailScope + ':' + task.id
      const signature = taskTime.signature(task)
      if (wx.getStorageSync(key) === signature) return wx.showToast({ title: '本机已添加，请在手机日历查看', icon: 'none' })
      this.setData({ addingCalendarId: task.id })
      wx[method]({ ...options,
        success: () => {
          if (!this.ownsDetailSession(session)) return
          try { wx.setStorageSync(key, signature) } catch (_) { /* Calendar success remains valid even if the local duplicate marker fails. */ }
          wx.showToast({ title: '已添加到手机日历', icon: 'success' })
        },
        fail: () => { if (this.ownsDetailSession(session)) wx.showToast({ title: '未添加提醒，请检查日历权限或稍后重试', icon: 'none' }) },
        complete: () => { if (this.ownsDetailSession(session)) this.setData({ addingCalendarId: '' }) },
      })
    } catch (err) {
      if (this.ownsDetailSession(session)) {
        this.setData({ addingCalendarId: '' })
        wx.showToast({ title: err.message || '无法添加日历提醒', icon: 'none' })
      }
    }
  },

  abandonGoal() { this.closeGoal('abandoned') },
  completeGoal() { this.closeGoal('done') },
  closeGoal(status) {
    const session = this.detailSession()
    if (!this.ownsDetailSession(session) || !this.data.goal || this.data.goalClosed || this.data.closingGoal) return
    const goalId = this.data.goalId
    const done = status === 'done'
    this.setData({ closingGoal: true })
    wx.showModal({
      title: done ? '确认完成' : '确认放弃',
      content: done ? '恭喜！确定要标记这个目标为已完成吗？' : '确定要放弃这个目标吗？',
      confirmColor: done ? '#52c41a' : '#ff4d4f',
      success: async (res) => {
        try {
          if (!res.confirm || !this.ownsDetailSession(session)) return
          const result = await cloudApi.updateGoal(goalId, { status })
          if (!this.ownsDetailSession(session)) return
          if (!result?.success) throw new Error('操作结果未确认')
          this._loadId = (this._loadId || 0) + 1
          this.setData({ loading: false, goalClosed: true, showAdd: false, 'goal.status': status, 'goal.statusLabel': this.statusText(status) })
          wx.showToast({ title: done ? '目标已完成 🎉' : '已放弃', icon: 'success' })
          setTimeout(() => { if (this.ownsDetailSession(session)) wx.navigateBack() }, 800)
        } catch (err) {
          if (!this.ownsDetailSession(session)) return
          wx.showToast({ title: typeof err === 'string' ? err : err.message || '操作失败', icon: 'none' })
        } finally {
          if (this.ownsDetailSession(session)) this.setData({ closingGoal: false })
        }
      },
      fail: () => { if (this.ownsDetailSession(session)) this.setData({ closingGoal: false }) },
    })
  },
})
