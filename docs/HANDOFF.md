# 当前交接 · AI 自律森林

更新于 2026-12-29。主开发分支 `codex/forest-current-snapshot`。最近核对的业务提交为 `aa4cd9c`。实际分支、HEAD 和未提交改动请运行 `npm run handoff`、`git status -sb` 和 `git log -3 --oneline` 查看。该命令只读本机，不请求 GitHub 或生产服务。

**当前停在交接整理。** 已梳理开发入口和复核本地测试。用户尚未指定下一项业务开发。接到具体任务后按[项目速览](../PROJECT_BRIEF.md)定位代码，在[文档索引](README.md)查对应的决定与验证记录。

## 先判断要改哪一端

| 范围 | 最后有记录的状态 | 还要核对什么 |
| --- | --- | --- |
| 微信小程序 | 12 月 24 日的[分包与云端宠物图](PACKAGE_QUALITY_20261224.md)已通过用户复扫。12 月 25 日的[聊天输入优化](AI_CHAT_UI_20261225.md)已改源码并做编译检查。 | 聊天改动未记录新版微信上传、提审或正式发布。区分开发工具、扫码预览、体验版和正式版。 |
| 安卓 App | 12 月 25 日已发布 v0.3.2，版本号 5，下载核对见[安卓版说明](../mobile/README.md)。沿用原有账号，适配手机系统栏和输入区。 | 真实手机键盘、通知声音、横幅、锁屏及不同厂商后台仍需验收。覆盖安装需要原签名。 |
| 腾讯 CloudBase | 12 月 24 日[星期排期](CURRENT_STATE.md)已增量更新微信业务函数。安卓用独立的 `mobile-api`，有自己的打包和部署步骤。 | 本地整份代码与线上函数可能有差异，部署前分别核对目标、在线版本和回退副本。 |
| 阿里云 ECS | 12 月 25 日[提醒服务](ANDROID_REMINDERS_20261224.md)已部署，Caddy 转发，systemd 管理，测试客户端收到定时事件并回执。 | 本轮未访问服务器。当前健康、云资源有效期和真机到达率均未复查。 |

## 下轮可选工作

12 月 25 日的离线审查复现了以下问题。优先级是建议，以下条目尚未修复。既有回归通过也不能证明这些故障已经解决。

| 建议顺序 | 问题与定位 | 修复后应验证 |
| --- | --- | --- |
| 1 | 两端同时编辑任务时间，安卓把版本冲突当作结果未知，旧表单会一直锁住。查[请求层](../mobile/src/api.js)和[时间编辑页](../miniprogram/pages/goal-detail/goal-detail.js)。 | 明确拒绝后可重新编辑，超时仍保留原请求，重试不重复写入。 |
| 2 | 断网启动可能清掉有效登录。查[启动与会话](../mobile/mirror/native-bridge.cjs)。 | 临时失败能重试，真正失效的会话仍退出，账号切换后提醒归属正确。 |
| 3 | 一条超长标题的任务可阻断该账号整份提醒配置。查[生成规则](../mobile/reminders/rules.cjs)与[业务写入](../cloudfunctions/app/index.js)。 | 异常项有明确提示，其他正常提醒可同步，旧数据不丢失。 |

密钥存储保护与旧账号登录兼容需另行设计迁移和回退方案。禁止把真实凭据、数据库原始导出或签名材料写入交接文档。

## 本地启动与验证

从仓库根目录操作。先按 [.nvmrc](../.nvmrc) 选择 Node.js 24，推荐 24.22.2。若 Windows 上默认是 22，可用 `Get-Command node.exe -All` 查找已安装的 24，只为当前终端调整 PATH。再用 `npm run check:node` 确认。PowerShell 限制脚本执行时可将下文的 `npm` 写成 `npm.cmd`。

全新工作区按顺序执行。只做微信和业务回归时可在第一个 `verify` 结束后停下。已有工作区按需安装，`npm ci` 会重建对应目录的依赖。

```powershell
npm ci
npm ci --prefix cloudfunctions/app --ignore-scripts
npm run verify
npm ci --prefix mobile
npm --prefix mobile run build
npm --prefix mobile test
```

| 场景 | 在根目录执行或打开 |
| --- | --- |
| 安卓测试 | 先构建再测试。日历和宠物素材两项测试会读取 `mobile/build/mirror` 和 `mobile/dist`。改动共用页面或素材后需重新构建，避免测到旧文件。 |
| 微信界面 | 用微信开发者工具导入含 [project.config.json](../project.config.json) 的仓库根目录。设置 `WECHAT_WCC`、`WECHAT_WCSC` 指向本机编译器后执行 `npm run verify:ui`。 |
| 安卓界面 | `npm --prefix mobile run dev` 构建并打开本地预览服务。应用默认连接真实业务，测试账号和写操作需区分。构建 APK 另需 JDK 21、Android SDK 和签名，详见[构建说明](../mobile/README.md)。 |
| 修改管家图 | 先用 `node tools/build-steward.cjs --check` 核对源码与产物。Windows 换行规则见 [.gitattributes](../.gitattributes)。需改图时首次执行 `npm ci --prefix agents/forest-steward`，修改后运行 `npm run build:steward`，再跑根回归。 |

**本轮本地验证**　2026-12-29 使用 Node 24.24.0。在干净副本安装依赖，根测试链通过，最后一组 162 项。安卓页面从源码构建成功，24 项测试通过。微信检查 20 个注册页面，编译 7 份模板、8 份样式通过。未重新打包 APK、发布微信、调用真实模型、写入云数据或进行真机测试。

## 下次交接怎么写

完成一轮实质开发后，替换本页过期状态，保留仍有效的待验项。记录本轮范围、受影响端、验证命令与结果、实际部署范围、查看入口、遗留问题和已确认的下一步。长记录放到[当前状态](CURRENT_STATE.md)或专项文档。再按 [AGENTS.md](../AGENTS.md) 检查并提交本轮文件。没有新增业务授权时停在交接处。
