# AI 自律森林 · 文档索引

新会话从 [AGENTS.md](../AGENTS.md) → [项目速览](../PROJECT_BRIEF.md) → [当前交接](HANDOFF.md) 开始。运行 `npm run handoff` 可检查本地环境和入口文件。最近一次交接整理为 2026-12-29。

## 确认本次范围

| 需要回答的问题 | 首选依据 |
| --- | --- |
| 用户要什么，哪些还在讨论 | [产品要求](PRODUCT.md) 的近期确认条目，结合 [决策记录](DECISIONS.md) 中同一主题的后续决定 |
| 哪些已实现、已运行或已发布 | [当前状态](CURRENT_STATE.md) 的最新相关记录和对应源码、测试。当前云端情况需单独核对。 |
| 上次做了什么、还有哪些问题 | [当前交接](HANDOFF.md) 汇总各端状态、12 月 25 日审查发现的三个安卓问题、验证方法和待验范围 |
| 如何开始一个具体改动 | [源码阅读路线](../README.md#代码阅读路线) 和下表。先按主题找入口，再查原始记录。 |

## 按任务选读

| 主题 | 说明和证据 | 代码或测试 |
| --- | --- | --- |
| 总体架构、数据库 | [架构](../README.md#技术架构) · [数据关系](DATABASE_OVERVIEW.md) · [关系图](assets/database-er.svg) | [业务入口](../cloudfunctions/app/index.js) · [登录回归](../tests/login-session.cjs) |
| 目标与周历 | [任务时间](TASK_TIME_20261223.md) · [星期规则上线记录](CURRENT_STATE.md#星期规则云端保存与手机预览2026-12-24已部署) | [云端排期客户端](../miniprogram/utils/cloudSchedules.js) · [排期测试](../tests/task-schedules.cjs) |
| 智能体编排 | [管家工作流](FOREST_STEWARD_WORKFLOW.md) · [草案审核](PLANNER_REVIEW.md) · [发布](AI_PUBLICATION.md) | [流程源码](../agents/forest-steward/src/index.ts) · [协作测试](../tests/steward-workflow.cjs) |
| 执行反馈与调整 | [教练复盘](COACH_REVIEW.md) · [调整草案](TASK_ADJUSTMENT_DRAFT.md) · [确认应用](TASK_ADJUSTMENT_APPLY.md) | [复盘测试](../tests/coach-reliability.cjs) · [调整测试](../tests/adjustment-application.cjs) |
| 宠物、对话和界面 | [宠物基线](PET_SYSTEM_BASELINE.md) · [宠物聊天](PET_INTEGRATION_READINESS.md) · [共用输入框](AI_CHAT_UI_20261225.md) | [对话测试](../tests/pet-chat.cjs) · [输入框测试](../tests/chat-ui.cjs) |
| 微信编译和分包 | [小程序包体积](PACKAGE_QUALITY_20261224.md) · [云函数路由](NODE24_CLIENT_CUTOVER.md) | [编译检查](../tools/verify-ui.cjs) · [分包测试](../tests/package-quality.cjs) |
| 安卓适配与打包 | [App 构建](../mobile/README.md) · [安全区与布局](ANDROID_UI_ADAPTATION_20261225.md) | [页面构建](../mobile/scripts/build-mirror.cjs) · [安卓桥接测试](../mobile/tests/bridge.test.cjs) |
| 云服务与到点提醒 | [服务器操作](SERVER_OPERATIONS_GUIDE.md) · [后续提醒部署](ANDROID_REMINDERS_20261224.md) | [网关构建](../mobile/scripts/build-gateway.cjs) · [提醒测试](../mobile/tests/reminders.test.cjs) |
| 毕设与答辩 | [阶段报告](PROJECT_REPORT.md) · [黑盒测试](BLACKBOX_TEST_20261211.md) | 演示前核对当前实现、使用的版本及实测记录 |

## 使用历史资料

- [旧上下文汇总](CONTEXT_HISTORY_20261225.md) 和 [旧交接](HANDOFF_20261109.md) 保存当时的背景。旧记录中的路径、版本、待办和部署结论都可能失效。历史脚本可能访问真实环境。
- 例如，早期周历只在本机预览，后来支持云端保存。此前的安卓原型使用 Vue，现有 APK 使用 MorJS 与 Capacitor。读到冲突时，先找同一主题最近的记录，再对照代码和运行证据。
- 文档只写配置入口和脱敏结论。个人电脑上的证据目录、签名材料、备份和云端登录状态不随克隆提供。
