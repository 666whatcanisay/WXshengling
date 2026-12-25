const cloudApi = require("../../utils/cloudApi");
const { accountScope } = require('../../utils/userSession')
const { today, addDays } = require('../../utils/planSchedule')

// 默认成就定义
const DEFAULT_ACHIEVEMENTS = [
  { id: 1, name: "初次打卡", description: "完成第一次每日签到", icon: "📝", category: "成长", rarity: "common", rarity_label: "普通", hidden: false },
  { id: 2, name: "连续7天", description: "连续签到7天", icon: "🔥", category: "坚持", rarity: "rare", rarity_label: "稀有", hidden: false },
  { id: 3, name: "目标达人", description: "完成第一项任务", icon: "🎯", category: "成长", rarity: "epic", rarity_label: "史诗", hidden: false },
  { id: 4, name: "AI先驱", description: "与AI助手完成100次对话", icon: "🤖", category: "AI", rarity: "legendary", rarity_label: "传说", hidden: true },
  { id: 5, name: "宠物伙伴", description: "孵化第一只宠物", icon: "🐱", category: "宠物", rarity: "common", rarity_label: "普通", hidden: false },
  { id: 6, name: "坚持不懈", description: "连续签到30天", icon: "💪", category: "坚持", rarity: "epic", rarity_label: "史诗", hidden: false },
];
const EMPTY_STATS = { hiddenCount: 0, totalCount: 0, unlockedCount: 0, recentCount: 0 }

function unlockTime(value) {
  const date = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
  return new Date(date ?? NaN).getTime()
}

Page({
  data: {
    loading: true,
    loadError: '',
    selectedAchievement: null,
    currentCategory: "全部",
    currentRarity: "all",
    categories: ["全部", "成长", "宠物", "坚持", "AI"],
    rarities: [
      { label: "全部", value: "all" },
      { label: "普通", value: "common" },
      { label: "稀有", value: "rare" },
      { label: "史诗", value: "epic" },
      { label: "传说", value: "legendary" },
    ],
    achievements: [],
    filteredAchievements: [],
    stats: EMPTY_STATS,
  },

  computedFilteredAchievements() {
    const { achievements, currentCategory, currentRarity } = this.data
    return achievements.filter(item => {
      if (currentCategory !== "全部" && item.category !== currentCategory) return false
      if (currentRarity !== "all" && item.rarity !== currentRarity) return false
      return true
    })
  },

  updateFiltered() {
    const filteredAchievements = this.computedFilteredAchievements()
    this.setData({ filteredAchievements })
  },

  onShow() {
    return this.loadAchievements()
  },

  async loadAchievements() {
    const global = getApp().globalData
    const scope = accountScope(global), session = global.userInfo
    const request = this._achievementRead = {}
    const current = () => this._achievementRead === request && global.userInfo === session && accountScope(global) === scope
    this.setData({ loading: !!scope, loadError: scope ? '' : '请先登录', achievements: [], filteredAchievements: [],
      stats: EMPTY_STATS, selectedAchievement: null })
    if (!scope) return
    try {
      const response = await cloudApi.myAchievements()
      if (!current()) return
      const list = Array.isArray(response) ? response : response?.data
      if (!Array.isArray(list)) throw new Error('成就列表无效')
      const unlocked = new Map()
      for (const row of list) {
        if (typeof row?.name !== 'string') continue
        const time = unlockTime(row.unlocked_at || row.created_at)
        if (Number.isFinite(time) && (!unlocked.has(row.name) || time < unlocked.get(row.name))) unlocked.set(row.name, time)
      }
      const date = today(Date.now())
      const dayOfWeek = new Date(date + 'T00:00:00Z').getUTCDay()
      const weekStart = addDays(date, -((dayOfWeek + 6) % 7))
      const merged = DEFAULT_ACHIEVEMENTS.map(item => {
        const unlockedAt = unlocked.has(item.name) ? today(unlocked.get(item.name)) : ''
        return { ...item, unlocked_at: unlockedAt, is_new: !!unlockedAt && unlockedAt >= weekStart && unlockedAt <= date }
      })
      this.setData({
        achievements: merged,
        stats: { hiddenCount: merged.filter(item => item.hidden && !item.unlocked_at).length, totalCount: merged.length,
          unlockedCount: merged.filter(item => item.unlocked_at).length, recentCount: merged.filter(item => item.is_new).length },
      })
      this.updateFiltered()
    } catch (_) {
      if (current()) this.setData({ loadError: '成就读取失败，点击重试' })
    } finally {
      if (current()) this.setData({ loading: false })
    }
  },

  switchCategory(e) {
    const category = e.currentTarget.dataset.category
    this.setData({ currentCategory: category }, () => this.updateFiltered())
  },

  switchRarity(e) {
    const rarity = e.currentTarget.dataset.rarity
    this.setData({ currentRarity: rarity }, () => this.updateFiltered())
  },

  showDetail(e) {
    const id = Number(e.currentTarget.dataset.id)
    const a = this.data.achievements.find(x => x.id === id)
    if (a) this.setData({ selectedAchievement: a })
  },

  closeDetail() {
    this.setData({ selectedAchievement: null })
  }
})
