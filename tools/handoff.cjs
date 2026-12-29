// Read-only orientation for a fresh checkout. No dependencies, network or credentials.
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const root = path.resolve(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const git = (...args) => execFileSync('git', ['--no-optional-locks', ...args],
  { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd()
const entries = ['AGENTS.md', 'PROJECT_BRIEF.md', 'docs/HANDOFF.md', 'docs/README.md']
console.log('接手顺序', entries.join(' → '))
for (const file of entries) {
  if (!fs.existsSync(path.join(root, file))) {
    console.error('缺少交接文件', file)
    process.exitCode = 1
  }
}
if (process.exitCode) return
const brief = read('docs/HANDOFF.md')
const target = read('.nvmrc').trim()
const android = read('mobile/android/app/build.gradle').match(/^\s*versionName\s+["']([^"']+)/m)?.[1]
console.log('Node', process.version, '项目指定', target)
if (process.versions.node.split('.')[0] !== target.split('.')[0]) {
  console.warn('注意：请先切换 Node 主版本，再运行 npm run verify。')
}
console.log('安卓源码', android || '无法识别版本')
if (!android || !brief.includes('v' + android)) console.warn('请核对交接说明中的安卓版本与实际发布状态。')

let tracked
try {
  const head = git('rev-parse', '--short', 'HEAD')
  const status = git('status', '--porcelain=v1', '--branch').split('\n')
  console.log('Git', status[0].replace(/^## /, ''), head, '本地变化', status.length - 1, '项')
  tracked = new Set(git('ls-files', '-z').split('\0'))
  const last = git('log', '-1', '--format=%H', '--', 'docs/HANDOFF.md')
  if (last && git('diff', '--name-only', last, 'HEAD', '--', 'miniprogram', 'cloudfunctions', 'mobile', 'agents/forest-steward')) {
    console.warn('交接记录之后有业务目录变更，请核对 git log 和当前源码。')
  }
} catch {
  console.warn('缺少可用的 Git 历史，只检查本地文件。')
}

// Only simple Markdown file links in the four entry documents are checked.
const links = new Set(entries)
for (const file of entries) {
  for (const [, href] of read(file).matchAll(/\[[^\]\n]*\]\(([^)\s]+)\)/g)) {
    if (/^(?:#|[a-z]+:)/i.test(href)) continue
    links.add(path.posix.join(path.posix.dirname(file), href.split('#')[0]))
  }
}
for (const file of links) {
  if (!fs.existsSync(path.join(root, file))) {
    console.error('缺少交接文件', file)
    process.exitCode = 1
  } else if (tracked && !tracked.has(file) && ![...tracked].some(p => p.startsWith(file.replace(/\/$/, '') + '/'))) {
    console.warn('仅本地存在，提交前请核实', file)
  }
}
console.log('已检查', links.size, '个本地路径。云端、发布与真机状态请另行核对。')
