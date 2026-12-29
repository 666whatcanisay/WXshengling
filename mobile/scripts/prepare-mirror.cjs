// Generate an Android-only copy. Never rewrites the WeChat project.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '../..');
const source = path.join(root, 'miniprogram');
const target = path.join(root, 'mobile/build/mirror');
const config = JSON.parse(fs.readFileSync(path.join(root, 'project.config.json')));
const ignored = relative => (config.packOptions.ignore || []).some(item =>
  item.type === 'folder' && (relative === item.value || relative.startsWith(item.value + '/')) ||
  item.type === 'suffix' && relative.endsWith(item.value));
const files = [];
function copy(folder) {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name);
    const relative = path.relative(source, file).replaceAll('\\', '/');
    if (ignored(relative)) continue;
    if (entry.isDirectory()) copy(file);
    else {
      const dest = path.join(target, relative);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(file, dest);
      files.push({ path: relative, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') });
    }
  }
}
fs.mkdirSync(target, { recursive: true });
copy(source);
for (const file of files) {
  const dest = path.join(target, file.path);
  if (file.path.endsWith('.wxml')) {
    fs.writeFileSync(dest, fs.readFileSync(dest, 'utf8')
      .replace(/<textarea\b/g, '<textarea show-count="false"')
      .replace(/\b(catch(?::)?(?:tap|touchmove|touchstart|touchend))(?:=""|(?=\s|\/?>))/g, '$1="__nativeNoop"')
      .replace(/\{\{[\s\S]*?\}\}/g, value => value.replace(/</g, '&lt;')));
  } else if (file.path.endsWith('.js') && file.path.startsWith('pages/')) {
    fs.writeFileSync(dest, fs.readFileSync(dest, 'utf8').replace('Page({', 'Page({\n  __nativeNoop() {},'));
  } else if (file.path.endsWith('.json')) {
    const json = JSON.parse(fs.readFileSync(dest, 'utf8'));
    delete json.componentPlaceholder;
    fs.writeFileSync(dest, JSON.stringify(json, null, 2));
  }
}
fs.writeFileSync(path.join(target, 'package.json'), JSON.stringify({ private: true, type: 'commonjs' }));
const bridge = path.join(root, 'mobile/mirror/native-bridge.cjs');
fs.copyFileSync(bridge, path.join(target, 'native-bridge.js'));
fs.copyFileSync(path.join(root, 'mobile/mirror/keyboard-viewport.cjs'), path.join(target, 'keyboard-viewport.js'));
fs.copyFileSync(path.join(root, 'mobile/mirror/native-component.cjs'), path.join(target, 'native-component.js'));
for (const file of files.filter(file => file.path.endsWith('.js'))) {
  const dest = path.join(target, file.path);
  let value = fs.readFileSync(dest, 'utf8');
  if (!/\bComponent\(\{/.test(value)) continue;
  if (file.path === 'custom-tab-bar/index.js') value = value.replace('Component({', 'Component({ properties: { selected: { type: Number, value: 0 } },');
  const relative = './' + path.relative(path.dirname(dest), path.join(target, 'native-component')).replaceAll('\\', '/');
  value = value.replace('Component({', `Component(require('${relative}')({`);
  if (!/\}\);?\s*$/.test(value)) throw new Error('Component wrapper changed: ' + file.path);
  fs.writeFileSync(dest, value.replace(/\}\);?\s*$/, '}));\n'));
}
fs.copyFileSync(path.join(root, 'mobile/src/api.js'), path.join(target, 'native-api.js'));
const appFile = path.join(target, 'app.js');
fs.writeFileSync(appFile, "require('./native-bridge').install();\n" + fs.readFileSync(appFile, 'utf8')
  .replace('clearUserSession() {', "clearUserSession() {\n    require('./native-bridge').clearSession();"));
const app = JSON.parse(fs.readFileSync(path.join(target, 'app.json')));
app.router = { mode: 'hash' };
fs.writeFileSync(path.join(target, 'app.json'), JSON.stringify(app, null, 2));
for (const [selected, tab] of app.tabBar.list.entries()) {
  const base = path.join(target, tab.pagePath);
  const json = JSON.parse(fs.readFileSync(base + '.json'));
  json.usingComponents = { ...json.usingComponents, 'forest-tabbar': '/custom-tab-bar/index' };
  fs.writeFileSync(base + '.json', JSON.stringify(json, null, 2));
  fs.appendFileSync(base + '.wxml', `\n<forest-tabbar id="forest-tabbar" selected="{{${selected}}}" />\n`);
}
const tabScript = path.join(target, 'custom-tab-bar/index.js');
fs.writeFileSync(tabScript, fs.readFileSync(tabScript, 'utf8').replace('Component({', 'Component({\n  properties: { selected: { type: Number, value: 0 } },'));
fs.writeFileSync(tabScript, fs.readFileSync(tabScript, 'utf8').replace('if (data.isCenter) return', ''));
const tabTemplate = path.join(target, 'custom-tab-bar/index.wxml');
fs.writeFileSync(tabTemplate, fs.readFileSync(tabTemplate, 'utf8').replace("{{item.isCenter ? 'goCenter' : 'switchTab'}}", 'switchTab'));
// Mor batches mounted setData calls. Rebuilding before its callback reads the
// previous date and silently resets the selection to today. Keep WeChat intact.
const goalsScript = path.join(target, 'pages/goals/goals.js');
// Git on Windows may have checked out CRLF. Normalize only the generated copy.
let goalsCode = fs.readFileSync(goalsScript, 'utf8').replace(/\r\n/g, '\n');
for (const [before, after] of [
  ['this.setData({ calendarDate: e.currentTarget.dataset.date });\n    this.rebuildWeek();',
   'this.setData({ calendarDate: e.currentTarget.dataset.date }, () => this.rebuildWeek());'],
  ['this.setData({ calendarDate: this._todayStr() }); this.rebuildWeek();',
   'this.setData({ calendarDate: this._todayStr() }, () => this.rebuildWeek());'],
]) {
  if (!goalsCode.includes(before)) throw new Error('Calendar source changed; review Android setData adaptation');
  goalsCode = goalsCode.replace(before, after);
}
fs.writeFileSync(goalsScript, goalsCode);
fs.appendFileSync(path.join(target, 'app.wxss'), '\ntiga-tabbar{display:none!important}body{background:#2d4a3e}');
const splash = path.join(target, 'pages/splash/splash.js');
fs.writeFileSync(splash, fs.readFileSync(splash, 'utf8').replace("wx.redirectTo({ url: '/pages/login/login' })", "require('../../native-bridge').enter()"));
const mine = path.join(target, 'pages/mine/mine.js');
fs.writeFileSync(mine, fs.readFileSync(mine, 'utf8')
  .replace('Page({', "Page({\n  openReminderSettings() { require('../../native-bridge').openReminderSettings(); },")
  .replaceAll("avatar: user.avatar || ''", "avatar: await require('../../native-bridge').imageUrl(user.avatar)")
  .replaceAll("avatar: cached.avatar || ''", "avatar: await require('../../native-bridge').imageUrl(cached.avatar)")
  .replace("'userInfo.avatar': uploadRes.fileID", "'userInfo.avatar': await require('../../native-bridge').imageUrl(uploadRes.fileID)"));
const mineTemplate = path.join(target, 'pages/mine/mine.wxml');
fs.writeFileSync(mineTemplate, fs.readFileSync(mineTemplate, 'utf8').replace('open-type="contact"', 'bindtap="goFeedback"'));
fs.writeFileSync(mineTemplate, fs.readFileSync(mineTemplate, 'utf8').replace('<view class="page-inner">', '<view class="page-inner"><view class="reminder-settings-entry" bindtap="openReminderSettings"><text>🔔 任务到点提醒</text><text>权限、声音与后台设置 ›</text></view>'));
fs.appendFileSync(path.join(target, 'pages/mine/mine.wxss'), '\n.reminder-settings-entry{display:flex;justify-content:space-between;padding:24rpx;margin-bottom:20rpx;border:1rpx solid #b79a42;border-radius:20rpx;background:#385d4c;color:#f6efce;font-size:26rpx}');
const loginTemplate = path.join(target, 'pages/login/login.wxml');
fs.writeFileSync(loginTemplate, fs.readFileSync(loginTemplate, 'utf8')
  .replaceAll('微信一键登录', '使用原小程序账号')
  .replace('未注册账号可使用微信登录自动创建', '填写原小程序账号和密码，继续使用已有数据'));
const petAssets = path.join(target, 'utils/pet_assets_config.js');
const portraitAssetConfig = path.join(target, 'pet-art/portrait/assetConfig.js');
fs.writeFileSync(portraitAssetConfig, fs.readFileSync(portraitAssetConfig, 'utf8').replace(/const CLOUD_ROOT = '[^']+'/g, "const CLOUD_ROOT = '/pet-art/portrait/art/'"));
fs.writeFileSync(petAssets, fs.readFileSync(petAssets, 'utf8')
  .replace(/var PIPELINE_BASE = '[^']+'/g, "var PIPELINE_BASE = '/pet-art/portrait/art/'")
  .replace("stageName + '_thumb.png'", "stageName + (speciesId === 'lynx' ? '/still.png' : '/body.png')"));
const pages = [...app.pages, ...(app.subPackages || []).flatMap(pack => pack.pages.map(page => pack.root + '/' + page))];
fs.writeFileSync(path.join(root, 'mobile/build/mirror-manifest.json'), JSON.stringify({ pages, files }, null, 2));
console.log(JSON.stringify({ sourcePages: pages.length, copiedFiles: files.length, sourceUnchanged: true }));
