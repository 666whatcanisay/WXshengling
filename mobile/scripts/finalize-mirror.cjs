// Keep Android chrome styles global. Importing them through a Mor page applies
// that page's generated scope and leaves other routes with Web Component defaults.
const fs = require('node:fs');
const path = require('node:path');
module.exports = function finalizeMirror(dist) {
  const root = path.resolve(__dirname, '..');
  const htmlFile = path.join(dist, 'index.html');
  const html = fs.readFileSync(htmlFile, 'utf8');
  if (!html.includes('</head>')) throw new Error('Mirror HTML is missing its head');
  fs.copyFileSync(path.join(root, 'mirror/app-shell.css'), path.join(dist, 'native-shell.css'));
  if (!html.includes('href="/native-shell.css"')) {
    fs.writeFileSync(htmlFile, html.replace('</head>', '<link rel="stylesheet" href="/native-shell.css"></head>'));
  }
  fs.cpSync(path.join(root, '../assets/pet-portraits-v1'), path.join(dist, 'pet-art/portrait/art'), { recursive: true });
  fs.copyFileSync(path.join(root, 'build/mirror-manifest.json'), path.join(dist, 'mirror-manifest.json'));
};
