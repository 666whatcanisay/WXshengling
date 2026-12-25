// Android-only adapter. Business pages, models and data remain the original ones.
const connection = require('./native-api');
let platform, loginPending = false;
let reminders;
async function syncReminderSession() {
  if (!reminders) return;
  const s = connection.session;
  if (!s?.token) return reminders.clearSession();
  await reminders.setSession({ accountId:s.user?.id || s.user?._id, token:s.token, expiresAt:s.expiresAt, nickname:s.user?.nickname || s.user?.username || '森林居民' });
}
async function openReminderTap() {
  if (!reminders || !connection.session?.token || !globalThis.getApp?.()?.globalData?.userInfo) return;
  const tap = await reminders.consumeTap();
  if (tap.accountId !== (connection.session.user?.id || connection.session.user?._id)) return;
  if (tap.goalId) platform.navigateTo({ url:'/pages/goal-detail/goal-detail?id=' + encodeURIComponent(tap.goalId) + '&date=' + encodeURIComponent(tap.date) });
  else if (tap.date) platform.switchTab({ url:'/pages/goals/goals' });
}
exports.openReminderSettings = async () => { if (!reminders) return platform.showToast({content:'请在安卓 App 中打开'}); await syncReminderSession(); await reminders.openSettings(); };
const invoke = (options, task) => {
  const promise = Promise.resolve().then(task);
  promise.then(value => { options.success && options.success(value); options.complete && options.complete(value); }, error => {
    const value = { errMsg: error.message || String(error) };
    options.fail && options.fail(value); options.complete && options.complete(value);
  });
  return promise;
};
async function cloudCall(options) {
  const { action, data = {} } = options.data || {};
  let value;
  if (/^(login|login-node24)$/.test(options.name)) {
    if (action === 'accountLogin' || action === 'accountRegister') {
      const result = await connection.call(action === 'accountLogin' ? 'mobileLogin' : 'mobileRegister', data);
      connection.saveSession(result); loginPending = true; value = result.user;
    } else if (action === 'login') value = await connection.call('mobileSession');
    else throw new Error('安卓端请使用原账号和密码登录');
  } else if (/^(app|app-node24)$/.test(options.name)) value = await connection.call(action, data);
  else throw new Error('未开放的服务入口');
  if (reminders && /^(saveTaskSchedule|deleteTaskSchedule|setTaskTime|createTask|createTaskOnce|taskCheckin|toggleTask|completeTask|deleteTask|deleteGoal|completeGoal|abandonGoal)$/.test(action || '')) reminders.refresh().catch(() => {});
  if (action?.startsWith('admin')) {
    const avatars = [];
    function visit(row) {
      if (!row || typeof row !== 'object') return;
      if (row.avatar?.startsWith('cloud://')) avatars.push(row);
      for (const item of Object.values(row)) if (item && typeof item === 'object') visit(item);
    }
    visit(value);
    const files = [...new Set(avatars.map(row => row.avatar))];
    if (files.length) {
      try {
        const urls = await connection.call('mobileGetFileUrls', { files:files.slice(0,80) });
        const map = new Map(urls.fileList.map(file => [file.fileID,file.tempFileURL || '']));
        avatars.forEach(row => { row.avatar = map.get(row.avatar) || ''; });
      } catch (_) { avatars.forEach(row => { row.avatar = ''; }); }
    }
  }
  return { result: { code: 0, data: value } };
}
exports.clearSession = function clearSession() {
  if (loginPending) { loginPending = false; return; }
  if (connection.session?.token) connection.call('mobileLogout').catch(() => {});
  connection.saveSession(null);
};
exports.enter = async function enter() {
  if (connection.session?.token) {
    try {
      const user = await connection.call('mobileSession');
      globalThis.getApp().setUserInfo(user);
      platform.switchTab({ url: '/pages/home/home' });
      setTimeout(() => openReminderTap().catch(() => {}), 500);
      return;
    } catch (_) { connection.saveSession(null); }
  }
  platform.redirectTo({ url: '/pages/login/login' });
};
exports.install = function install() {
  require('./keyboard-viewport').install(window, document);
  const style = document.createElement('style');
  style.textContent = 'tiga-tabbar{display:none!important}body{background:#2d4a3e}';
  document.head.appendChild(style);
  platform = require('@morjs/runtime-web/lib/api').default;
  if (!platform) throw new Error('小程序运行时尚未初始化');
  platform.cloud = {
    init() {},
    callFunction(options) { return invoke(options, () => cloudCall(options)); },
    getTempFileURL(options) { return invoke(options, () => connection.call('mobileGetFileUrls', { files: options.fileList })); },
    uploadFile(options) {
      return invoke(options, async () => {
        const response = await fetch(options.filePath);
        const blob = await response.blob();
        const image = await createImageBitmap(blob);
        const canvas = document.createElement('canvas');
        const ratio = Math.min(1, 320 / Math.max(image.width, image.height));
        canvas.width = Math.max(1, Math.round(image.width * ratio));
        canvas.height = Math.max(1, Math.round(image.height * ratio));
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        image.close();
        let data = canvas.toDataURL('image/jpeg', 0.75).split(',')[1];
        for (let quality = 0.6; data.length > 50000 && quality >= 0.2; quality -= 0.2) data = canvas.toDataURL('image/jpeg', quality).split(',')[1];
        if (data.length > 50000) throw new Error('图片过大，请换一张图片');
        return connection.call('mobileUploadAvatar', { base64: data });
      });
    },
  };
  platform.chooseMedia = options => invoke(options, () => new Promise((resolve, reject) => {
    const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/*';
    input.onchange = () => input.files?.[0] ? resolve({ tempFiles: [{ tempFilePath: URL.createObjectURL(input.files[0]) }] }) : reject(new Error('已取消选择'));
    input.oncancel = () => reject(new Error('已取消选择'));
    input.click();
  }));
  // The compiler's WeChat compatibility API snapshots my at module load time.
  // Publish native overrides to both API objects before App.onLaunch.
  const mor = require('@morjs/api').mor;
  mor.getStorageSync = key => platform.getStorageSync({ key }).data;
  mor.setStorageSync = (key, data) => platform.setStorageSync({ key, data });
  mor.removeStorageSync = key => platform.removeStorageSync({ key });
  mor.showToast = options => platform.showToast({ ...options, content: options.title, type: options.icon || 'success' });
  mor.showLoading = options => platform.showLoading({ ...options, content: options.title });
  mor.hideLoading = () => {
    // The web runtime throws when hideLoading is called without a loading view.
    if (document.querySelector('private-loading')) platform.hideLoading().catch(() => {});
  };
  mor.showModal = options => invoke(options, async () => {
    if (options.showCancel === false) {
      await platform.alert({ ...options, buttonText: options.confirmText || '确定' });
      return { confirm: true, cancel: false };
    }
    const result = await platform.confirm({ ...options, confirmButtonText: options.confirmText || '确定', cancelButtonText: options.cancelText || '取消' });
    return { ...result, cancel: !result.confirm };
  });
  mor.showActionSheet = options => invoke(options, async () => {
    const result = await platform.showActionSheet({ ...options, items: options.itemList });
    if (result.index < 0) throw new Error('已取消选择');
    return { tapIndex: result.index };
  });
  mor.setClipboardData = options => invoke(options, () => platform.setClipboard({ text: options.data }));
  mor.previewImage = options => platform.previewImage({ ...options, current: Math.max(0, options.urls.indexOf(options.current)) });
  mor.cloud = platform.cloud;
  mor.chooseMedia = platform.chooseMedia;
  mor.login = options => invoke(options, () => { throw new Error('安卓端请使用原账号和密码登录'); });
  const { Capacitor, registerPlugin } = require('@capacitor/core');
  if (Capacitor.isNativePlatform()) {
    reminders = registerPlugin('ForestReminders');
    window.addEventListener('forest-native-session', () => syncReminderSession().catch(() => {}));
    syncReminderSession().catch(() => {});
    const { App } = require('@capacitor/app');
    App.addListener('appStateChange', state => {if (state.isActive) syncReminderSession().then(() => openReminderTap()).catch(() => {});});
    // onNewIntent may arrive while this WebView is already visible.
    setInterval(() => openReminderTap().catch(() => {}), 2000);
    App.addListener('backButton', () => {
      if (globalThis.getCurrentPages?.().length > 1) platform.navigateBack({ delta: 1 });
      else if (!['#/', '#/pages/home/home', '#/pages/login/login'].includes(location.hash)) platform.switchTab({ url: '/pages/home/home' });
      else App.exitApp();
    });
  }
  window.addEventListener('forest-session-expired', () => {
    globalThis.getApp()?.clearUserSession();
    platform.reLaunch({ url: '/pages/login/login' });
  });
};
exports.imageUrl = async function imageUrl(value) {
  if (!value?.startsWith('cloud://')) return value || '';
  try {
    const result = await connection.call('mobileGetFileUrls', { files: [value] });
    return result.fileList?.[0]?.tempFileURL || '';
  } catch (_) { return ''; }
};
