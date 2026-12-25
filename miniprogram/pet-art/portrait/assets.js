const SpeciesConfig = require('../../utils/speciesConfig');
const rigs = require('./rigs');
const cache = new Map(), pending = new Map();
const TTL = 10 * 60 * 1000;
function pathsFor({ species, form, theme = 'base', still = false }) {
  if (!SpeciesConfig.getSpecies(species) || !['baby','youth','adult','perfect'].includes(form) ||
      !['base','dew','orbit','lantern'].includes(theme)) throw Error('宠物形象配置不正确');
  const folder = species + '/' + form + '/';
  const paths = { still: folder + (species === 'lynx' ? 'still' : 'body') + '.png' };
  if (!still) {
    paths.body = folder + 'body.png'; paths.blink = folder + 'blink.png';
    if (species === 'lynx' || rigs[species]?.[form]?.tail) paths.tail = species + '/tail.png';
    if (species === 'lynx') paths.earTips = folder + 'ear-tips.png';
    if (theme !== 'base') paths.ornament = theme + '.png';
  }
  return paths;
}
async function loadAssets(wx, selection, root) {
  if (typeof root !== 'string' || !/^(cloud:\/\/|\/)/.test(root)) throw Error('形象资源地址未配置');
  const paths = pathsFor(selection), entries = Object.entries(paths);
  if (root.startsWith('/')) return Object.fromEntries(entries.map(([name, file]) => [name, root + file]));
  const files = [...new Set(entries.map(([, file]) => root + file))];
  const missing = files.filter(file => !cache.has(file) || cache.get(file).expires <= Date.now());
  if (missing.length) {
    const key = missing.slice().sort().join('|');
    if (!pending.has(key)) pending.set(key, (async () => {
      const result = await wx.cloud.getTempFileURL({ fileList: missing });
      for (const file of result.fileList || []) {
        if (missing.includes(file.fileID) && /^https:\/\//.test(file.tempFileURL || '') && !/fail/i.test(file.errMsg || ''))
          cache.set(file.fileID, { url: file.tempFileURL, expires: Date.now() + TTL });
      }
      if (missing.some(file => !cache.has(file) || cache.get(file).expires <= Date.now())) throw Error('形象图片未能读取，轻点重试');
    })().finally(() => pending.delete(key)));
    await pending.get(key);
  }
  return Object.fromEntries(entries.map(([name, file]) => [name, cache.get(root + file).url]));
}
module.exports = { pathsFor, loadAssets };
