# AI 自律森林 · 项目速览

面向学生的目标管理与宠物陪伴工具，本科毕业设计。主入口是微信小程序，安卓 App 复用原有页面和账号数据。先读 [当前交接](docs/HANDOFF.md) 确认哪些已经上线，再从 [文档索引](docs/README.md) 找本次业务。

## 从用户操作追到代码

| 用户操作 | 从这里查起 | 需要守住的行为 |
| --- | --- | --- |
| 登录、切换账号 | [微信调用](miniprogram/utils/cloudApi.js) → [登录函数](cloudfunctions/login/index.js) 或 [安卓网关](mobile/gateway/index.cjs) → [业务入口](cloudfunctions/app/index.js) | 由服务端确认身份、权限和数据归属。切号后旧请求不能覆盖新账号。 |
| 看周历、安排任务 | [目标看板](miniprogram/pages/goals/goals.js) → [目标详情](miniprogram/pages/goal-detail/goal-detail.js) → [时间](cloudfunctions/app/lib/taskTimeService.js) / [排期](cloudfunctions/app/lib/taskScheduleService.js) | 正式任务可以打卡。按星期展开的日程单独保存，不自动创建任务或多发奖励。 |
| 自己规划或请管家协作 | [AI 入口](miniprogram/pages/ai/ai.js) → [管家](miniprogram/pages/forest-steward/forest-steward.js) → [流程图源码](agents/forest-steward/src/index.ts) → [运行与恢复](cloudfunctions/app/lib/stewardRuns.js) | 规划师拟稿、规则检查、审核师给建议。用户可以改稿和确认，只有[确认发布](cloudfunctions/app/lib/planPublication.js)才生成正式计划。 |
| 复盘、调整未完成任务 | [七天事实](cloudfunctions/app/lib/coachFacts.js) → [调整草案](cloudfunctions/app/lib/adjustmentService.js) → [确认应用](cloudfunctions/app/lib/adjustmentApplication.js) | 分清打卡记录和用户自述。复盘按目标取数，调整前核对版本，不自动改动历史完成记录。 |
| 养宠物、和宠物聊天 | [宠物页](miniprogram/pages/pets/pets.js) → [对话状态](miniprogram/utils/petChatWorkspace.js) → [聊天服务](cloudfunctions/app/lib/petChat.js) | 按账号和宠物区分对话，不能凭同名合并。规划师与宠物共用[输入组件](miniprogram/components/chat-composer/index.js)，各自管理会话。 |

## 运行在哪里

- **微信**　[原生小程序](miniprogram/app.json) 使用 WXML、WXSS 和 JavaScript。[环境映射](miniprogram/utils/cloudConfig.js) 将业务与登录分别指向 `app-node24`、`login-node24`。线上旧版本须单独查实。
- **业务与数据**　腾讯 CloudBase 的 Node.js 云函数服务两端，文档数据库保存账号、目标、任务、草案、宠物等。[数据库说明](docs/DATABASE_OVERVIEW.md) 按集合和归属关系阅读。星期规则另见 `users.task_schedule_state`。
- **安卓**　[构建脚本](mobile/scripts/build-mirror.cjs) 通过 MorJS 复用小程序源码，Capacitor 承载原生能力。共用页面改小程序源文件，安卓差异查 [兼容层](mobile/mirror/native-bridge.cjs) 和 [样式](mobile/mirror/app-shell.css)。旧 Vue 页面只作历史参考，避免直接编辑 `mobile/build` 或 `mobile/dist` 产物。
- **网关与提醒**　安卓请求经阿里云 ECS 上的 Caddy 转发到独立云函数 `mobile-api`。ECS 另跑 [Node 消息服务](mobile/notify-server/server.cjs)，安卓由 [前台服务](mobile/android/app/src/main/java/cn/forest/selfdiscipline/ReminderService.java) 接收，另有[本地定时兜底](mobile/android/app/src/main/java/cn/forest/selfdiscipline/ReminderAlarms.java)。微信未接该推送。

## 改代码前先分清

1. 智能体编排采用 TypeScript 与 LangGraph。改图请重建并核对 `cloudfunctions/app/lib/stewardGraph.cjs` 和 `agents/forest-steward/build.json`。具体命令见[交接说明](docs/HANDOFF.md)。
2. 同一接口在微信与安卓可能有不同的返回包装。联查页面、请求层和云函数，分别测试明确拒绝、登录失效和网络结果未知。重试前先核对原请求的结果。
3. 本地源码、已提交版本、云函数、微信预览或正式版、APK 可以处在不同进度。改共用业务后检查两个入口。发布某一端时单独说明另外一端是否更新。
