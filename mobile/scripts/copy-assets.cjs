const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const generated = path.join(root, 'mobile/src/generated');
fs.mkdirSync(generated, { recursive: true });
fs.cpSync(path.join(root, 'assets/pet-portraits-v1'), path.join(root, 'mobile/public/pet-art'), { recursive: true });
for (const [source, name] of [
  ['miniprogram/pet-art/portrait/rigs.js', 'rigs'],
  ['miniprogram/utils/speciesConfig.js', 'species'],
  ['miniprogram/utils/rarityConfig.js', 'rarity'],
]) {
  const value = require(path.join(root, source));
  const data = name === 'species' ? value.getAllIds().map(id => ({ id, ...value.getSpecies(id) })) : name === 'rarity' ? value.RARITY_CONFIG : value;
  fs.writeFileSync(path.join(generated, name + '.json'), JSON.stringify(data));
}
const css = fs.readFileSync(path.join(root, 'miniprogram/pet-art/portrait/index.wxss'), 'utf8')
  .replace(/(-?[\d.]+)rpx/g, (_, n) => Number(n) / 2 + 'px').replace(/\bimage\b/g, 'img');
fs.writeFileSync(path.join(generated, 'portrait.css'), css);
