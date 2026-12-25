const cloudApi = require('../../utils/cloudApi');
const { accountScope } = require('../../utils/userSession');

const TYPES = ['功能建议', 'Bug反馈', '内容问题', '其他'];
const EMPTY_DRAFT = { selectedType: TYPES[0], title: '', description: '', contact: '' };

Page({
  data: { feedbackTypes: TYPES, ...EMPTY_DRAFT, submitting: false, pendingTitle: '', storageError: '' },

  onShow() {
    this._feedbackVisible = true;
    const global = getApp().globalData;
    const scope = accountScope(global), user = global.userInfo;
    if (this._feedbackSession?.scope === scope && this._feedbackSession.user === user) return;
    this._feedbackSession = null;
    this.setData({ ...EMPTY_DRAFT, submitting: false, pendingTitle: '', storageError: scope ? '' : '请先登录' });
    if (!scope) return;
    const key = 'forest:feedback:v1:' + scope;
    try {
      const saved = wx.getStorageSync(key) || { draft: EMPTY_DRAFT, revision: 0, pending: null };
      if (!TYPES.includes(saved.draft?.selectedType) ||
          !['title', 'description', 'contact'].every(field => typeof saved.draft[field] === 'string') ||
          !Number.isSafeInteger(saved.revision) || saved.revision < 0 ||
          (saved.pending && (typeof saved.pending.request?.request_id !== 'string' ||
            !Number.isSafeInteger(saved.pending.revision)))) {
        throw new Error('本机反馈记录无效');
      }
      this._feedbackSession = { scope, user, key, state: saved };
      this.showFeedbackState(saved);
    } catch (_) {
      this.setData({ storageError: '本机反馈读取失败，点击重试' });
    }
  },

  onHide() { this._feedbackVisible = false; },
  onUnload() { this._feedbackVisible = false; this._feedbackSession = null; },

  ownsFeedback(session) {
    const global = getApp().globalData;
    return !!session && this._feedbackSession === session && session.user === global.userInfo && session.scope === accountScope(global);
  },

  showFeedbackState(state) {
    this.setData({ ...state.draft, pendingTitle: state.pending?.request.title || '', storageError: '' });
  },

  storeFeedback(session, state) {
    try {
      wx.setStorageSync(session.key, state);
      return true;
    } catch (_) {
      this.setData({ storageError: '本机反馈保存失败，请检查存储后重试' });
      return false;
    }
  },

  editFeedback(field, value) {
    const session = this._feedbackSession;
    if (!this.ownsFeedback(session) || session.state.draft[field] === value) return;
    const state = session.state = { ...session.state, draft: { ...session.state.draft, [field]: value },
      revision: session.state.revision + 1 };
    this.showFeedbackState(state);
    this.storeFeedback(session, state);
  },

  selectType(e) { this.editFeedback('selectedType', e.currentTarget.dataset.type); },
  onTitleInput(e) { this.editFeedback('title', e.detail.value); },
  onDescriptionInput(e) { this.editFeedback('description', e.detail.value); },
  onContactInput(e) { this.editFeedback('contact', e.detail.value); },

  async submitFeedback() {
    const session = this._feedbackSession;
    if (!this.ownsFeedback(session) || this.data.submitting) return;
    const state = session.state;
    let pending = state.pending;
    if (!pending) {
      const { selectedType: type, title, description, contact } = state.draft;
      if (!title.trim()) return wx.showToast({ title: '请输入标题', icon: 'none' });
      if (!description.trim()) return wx.showToast({ title: '请输入详细描述', icon: 'none' });
      pending = { revision: state.revision, request: {
        request_id: 'feedback-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2),
        type, title: title.trim(), description: description.trim(), contact: contact.trim(),
      } };
    }
    const sending = { ...state, pending };
    if (!this.storeFeedback(session, sending)) return;
    session.state = sending;
    this.showFeedbackState(sending);
    this.setData({ submitting: true });
    const notify = (title, icon = 'none') => {
      if (this._feedbackVisible && this.ownsFeedback(session)) wx.showToast({ title, icon });
    };

    try {
      const receipt = await cloudApi.submitFeedbackOnce(pending.request);
      if (!this.ownsFeedback(session)) return;
      const confirmed = receipt?.success === true && receipt.request_id === pending.request.request_id &&
        typeof receipt.id === 'string' && !!receipt.id.trim();
      if (!confirmed && receipt?.rejected !== true) return notify('提交结果待确认，请继续确认原反馈');
      const latest = session.state;
      const resolved = { ...latest, pending: null,
        draft: confirmed && latest.revision === pending.revision ? EMPTY_DRAFT : latest.draft };
      if (!this.storeFeedback(session, resolved)) return;
      session.state = resolved;
      this.showFeedbackState(resolved);
      if (confirmed) notify('提交成功，感谢你的反馈！', 'success');
      else notify(receipt.message || '反馈未受理，请核对内容');
    } catch (error) {
      const message = typeof error === 'string' ? error : error?.message;
      notify(message === '未知操作: submitFeedbackOnce' ? '云端待更新，原反馈已保留' : '提交结果待确认，请继续确认原反馈');
    } finally {
      if (this.ownsFeedback(session)) this.setData({ submitting: false });
    }
  },
});
