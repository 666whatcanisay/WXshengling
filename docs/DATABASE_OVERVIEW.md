# AI 自律森林数据库全景

核查日期：2026-12-11（Asia/Shanghai）。依据当前线上集合、文档统计和现有代码整理，只读检查，没有修改或清理数据库。

## 存在哪里

- 当前为腾讯云开发 CloudBase **文档数据库**，环境 `cloud1-d5gz9j6zh654f4b36`，上海。
- 小程序和安卓 App 共用此环境；安卓经阿里云 Caddy 转发到腾讯云 `mobile-api`。阿里云 ECS 目前没有本项目的主业务数据库。
- 文档库中的“集合”可以近似理解为表，“文档”近似理解为一条记录。文档字段允许不同，不能把下面的字段清单理解为强制列定义。
- `_id` 是文档标识；`_openid` 在多数个人业务记录中保存归属身份；`goal_id`、`pet_id`、`user_id` 等保存逻辑关联。图中连线表示业务关系，不表示 MySQL 外键或级联删除约束。

[打开当前数据库控制台](https://tcb.cloud.tencent.com/dev?envId=cloud1-d5gz9j6zh654f4b36#/db/doc)。登录后确认环境 ID，再选择左侧“文档型数据库”和具体集合。这里能看到原始记录；本文只展示结构、数量和统计，不展示密码、Key、令牌或聊天正文。

## 核心关系

```mermaid
flowchart LR
  U["users 用户账号"]
  G["goals 自律目标"]
  T["tasks 每日任务"]
  P["pets 宠物与成长"]
  W["user_growth_pool 泉水与背包"]
  A["ai_plans AI流程、宠物聊天、安卓会话"]
  U -->|_openid| G
  G -->|goal_id| T
  U -->|_openid| P
  U -->|_openid| W
  U -->|_openid / account_id| A
  P -->|聊天子类型的 pet_id| A
  G -->|教练等子类型的 goal_id| A
```

## 全库集合与实时数量

核查时间：2026-12-11T14:11:01.840Z（UTC）；**15 个集合，共 815 条文档**。数量为查询时状态。

| 集合 | 中文用途 | 文档数 | 保存内容 |
|---|---|---:|---|
| `users` | 用户账号 | 4 | 登录资料、角色、账号状态、总经验 |
| `account_claims` | 账号绑定声明 | 0 | 防重复注册和绑定的辅助索引；当前为空，旧账号仍在 users 中 |
| `goals` | 目标 | 29 | 自律目标和完成状态 |
| `tasks` | 任务 | 47 | 目标下的每日任务、完成时间和经验 |
| `pets` | 宠物 | 20 | 物种、阶段、成长、性格、亲密度、放行标记 |
| `user_growth_pool` | 成长泉水与背包 | 4 | 泉水余额、礼包领取状态、道具和物种收藏 |
| `checkins` | 每日签到 | 20 | 日期和签到经验 |
| `growth_logs` | 成长流水 | 574 | 任务奖励、泉水灌注、道具等流水及部分回执 |
| `ai_plans` | AI及运行状态 | 95 | 多种AI业务、宠物聊天、安卓登录会话和限频记录 |
| `api_keys` | 模型配置 | 2 | 供应商、模型、地址及敏感Key |
| `emotions` | 心情 | 9 | 按日期记录的心情 |
| `achievements` | 成就 | 11 | 6条系统定义与5条用户解锁记录 |
| `capsules` | 时间胶囊 | 0 | 内容和解锁时间 |
| `feedbacks` | 用户反馈 | 0 | 建议、问题描述和联系方式 |
| `announcements` | 系统公告 | 0 | 管理员发布的全局消息 |

## 为何与 App 显示的数量不同

统计范围是整个环境，包含不同账号、已结束目标和保留的历史记录。

- 全库目标 29 条：进行中 7，已完成 2，已放弃 20。
- 全库宠物 20 条：6 条未标记放行，14 条已标记放行。
- 当前管理员 lzk：27 条目标，14 条宠物记录，其中 3 只未放行，和先前 App 接口显示的数量一致。
- 4 条宠物记录的 `_openid` 暂未匹配现存 `users._openid`，其中 1 条未标记放行。这里只确认未匹配，尚未判断是历史测试、旧账号清理遗留还是其他来源；未删除或更改这些记录。

宠物的“放行”采用 `deleted_at` 标记；现有读取入口过滤此标记。目标有 `active`、`done`、`abandoned` 等状态，状态不同于物理删除。不能看到历史记录就直接认定它是脏数据，也不能未经确认删除。

## 业务关系详图

下面的关系表示代码设计中的归属；集合允许历史数据缺字段或出现多个版本，图中的 `OWNER_REF` 和 `REF` 仅用于说明逻辑引用，不代表数据库实际存在 SQL 外键。

```mermaid
erDiagram
    users ||--o{ goals : "_openid归属"
    goals ||--o{ tasks : "goal_id关联"
    users ||--o{ tasks : "_openid归属"
    users ||--o{ pets : "_openid归属"
    users ||--o{ user_growth_pool : "_openid归属"
    users ||--o{ checkins : "_openid归属"
    users ||--o{ growth_logs : "_openid归属"
    users ||--o{ api_keys : "_openid归属"
    users ||--o{ emotions : "_openid归属"
    users ||--o{ capsules : "_openid归属"
    users ||--o{ feedbacks : "_openid归属"
    users ||--o{ achievements : "用户解锁子类型"
    users ||--o{ ai_plans : "归属身份或account_id"
    users ||--o{ account_claims : "user_id关联"
    pets ||--o{ ai_plans : "宠物聊天子类型pet_id"
    goals ||--o{ ai_plans : "教练等子类型goal_id"

    users {
      string _id PK
      string _openid "OWNER_REF"
      string username
      string password "敏感字段，不展示值"
      string role
      string status
      number total_xp
    }
    account_claims {
      string _id PK "用户名或身份的绑定声明"
      string user_id "REF users._id"
    }
    goals {
      string _id PK
      string _openid "OWNER_REF"
      string title
      string status
      number target_value
      number completed_days
    }
    tasks {
      string _id PK
      string _openid "OWNER_REF"
      string goal_id "REF goals._id"
      string date
      boolean completed
      number xp_reward
    }
    pets {
      string _id PK
      string _openid "OWNER_REF"
      string species
      string stage
      number growth_value
      number bond
      number deleted_at "放行时间，存在时不显示"
      object chat_context "部分旧上下文"
    }
    user_growth_pool {
      string _id PK
      string _openid "OWNER_REF"
      number growth_pool
      number total_earned
      array backpack
      boolean starter_claimed
    }
    checkins {
      string _id PK
      string _openid "OWNER_REF"
      string date
      number xp_earned
    }
    growth_logs {
      string _id PK
      string _openid "OWNER_REF"
      string source
      number xp_change
      string pet_id "部分类型关联宠物"
      object allocation_result "部分类型保存操作回执"
    }
    ai_plans {
      string _id PK
      string _openid "多数类型的OWNER_REF"
      string kind "业务子类型，旧记录可能没有"
      string pet_id "宠物聊天子类型"
      string goal_id "教练等子类型"
      string account_id "安卓会话子类型"
      object payload "部分流程或聊天的状态"
    }
    api_keys {
      string _id PK
      string _openid "OWNER_REF"
      string provider
      string model
      string base_url
      string api_key "敏感字段，不展示值"
    }
    emotions {
      string _id PK
      string _openid "OWNER_REF"
      string date
      number mood_index
      string mood_label
    }
    achievements {
      string _id PK
      string name
      boolean system "系统定义子类型"
      string _openid "用户解锁子类型"
      number unlocked_at "用户解锁子类型"
    }
    capsules {
      string _id PK
      string _openid "OWNER_REF"
      string text
      number unlock_at
      string created_date
    }
    feedbacks {
      string _id PK
      string _openid "OWNER_REF"
      string type
      string title
      string description
      string contact
    }
    announcements {
      string _id PK
      string _openid "发布管理员身份"
      string title
      string content
      string type
      string priority
      number expires_at
    }
```

## AI 记录并不等于 AI 调用次数

`ai_plans` 混存多个类型：历史计划、规划草案版本、审核、管家运行及检查点、教练反馈及报告、宠物聊天和安卓会话。需要根据 `kind`、业务标识和 owner 联合读取。森林状态的多条记录可能属于同一次运行，不能据文档数推算调用次数。

宠物聊天 `pet_chat` 子类型按用户与宠物组合定位，短对话、已确认待续事项、相处设置等放在其 `payload` 中；`pets.chat_context` 也有旧版资料。当前未接入向量数据库或 embedding 检索。

| 实际记录类型 kind | 数量 |
|---|---:|
| `(legacy: no kind)` | 28 |
| `plan_publication` | 1 |
| `plan_generation` | 2 |
| `planner_draft_version` | 5 |
| `planner_workspace` | 1 |
| `planner_review` | 6 |
| `forest_state` | 39 |
| `coach_feedback` | 2 |
| `coach_report` | 4 |
| `pet_chat` | 3 |
| `mobile_login_limit` | 2 |
| `mobile_session` | 2 |

## 字段清单的证据范围

以下来自本轮线上文档的顶层字段并集。某个字段出现不代表所有记录都有；未出现也不代表代码不支持。空集合无可观察文档，关系图中的字段依据对应写入代码补充。

### account_claims

0 条记录。

当前为空，无线上文档可观察。

### achievements

11 条记录。

| 字段 | 实际类型 | 含此字段的记录数 |
|---|---|---:|
| `_id` | string | 11 |
| `name` | string | 11 |
| `description` | string | 6 |
| `icon` | string | 6 |
| `category` | string | 6 |
| `rarity` | string | 6 |
| `xp_reward` | number | 6 |
| `system` | boolean | 6 |
| `created_at` | number | 11 |
| `_openid` | string | 5 |
| `unlocked_at` | number | 5 |

### ai_plans

95 条记录。

| 字段 | 实际类型 | 含此字段的记录数 |
|---|---|---:|
| `_id` | string | 95 |
| `_openid` | string | 93 |
| `planState` | object | 30 |
| `messages` | array | 36 |
| `status` | string | 41 |
| `createdAt` | number | 31 |
| `result` | object | 25 |
| `updatedAt` | number | 29 |
| `kind` | string | 67 |
| `source_plan_id` | string | 6 |
| `fingerprint` | string | 10 |
| `draft` | null | 1 |
| `goal_id` | string | 7 |
| `task_ids` | array | 1 |
| `publishedAt` | number | 1 |
| `cleanedAt` | number | 1 |
| `reversed_test_xp` | number | 1 |
| `provider` | string | 3 |
| `draft_meta` | object | 2 |
| `user_edits` | object | 2 |
| `revision` | number | 8 |
| `request_id` | string | 17 |
| `request_fingerprint` | string | 5 |
| `conversation_id` | string | 6 |
| `snapshot` | object | 9 |
| `source` | string / object | 9 |
| `context` | object | 6 |
| `assumptions` | array | 5 |
| `created_at` | number | 7 |
| `latest_draft_id` | string | 1 |
| `updated_at` | number | 13 |
| `clear_request_id` | string | 1 |
| `mode` | string | 6 |
| `binding` | object | 6 |
| `request_ids` | array | 10 |
| `attempt` | number | 10 |
| `rules` | object | 6 |
| `semantic` | null / object | 6 |
| `model` | null / object | 10 |
| `error` | string | 10 |
| `logical_id` | string | 39 |
| `payload` | object / array | 42 |
| `steward_run_id` | string | 1 |
| `date` | string | 6 |
| `values` | object | 2 |
| `receipts` | array | 2 |
| `analysis` | null / object | 4 |
| `captured_at` | number | 4 |
| `pet_id` | string | 3 |
| `attempts` | number | 2 |
| `until` | number | 2 |
| `account_id` | string | 2 |
| `password_tag` | string | 2 |
| `expires_at` | number | 2 |

### announcements

0 条记录。

当前为空，无线上文档可观察。

### api_keys

2 条记录。

| 字段 | 实际类型 | 含此字段的记录数 |
|---|---|---:|
| `_id` | string | 2 |
| `_openid` | string | 2 |
| `provider` | string | 2 |
| `api_key` | string | 2 |
| `base_url` | string | 2 |
| `model` | string | 2 |
| `created_at` | number | 2 |
| `updated_at` | number | 2 |

### capsules

0 条记录。

当前为空，无线上文档可观察。

### checkins

20 条记录。

| 字段 | 实际类型 | 含此字段的记录数 |
|---|---|---:|
| `_id` | string | 20 |
| `_openid` | string | 20 |
| `date` | string | 20 |
| `xp_earned` | number | 20 |
| `created_at` | number | 20 |
| `pet_growth_awarded` | boolean | 1 |

### emotions

9 条记录。

| 字段 | 实际类型 | 含此字段的记录数 |
|---|---|---:|
| `_id` | string | 9 |
| `_openid` | string | 9 |
| `mood_index` | number | 9 |
| `mood_label` | string | 9 |
| `date` | string | 9 |
| `created_at` | number | 9 |
| `updated_at` | number | 5 |

### feedbacks

0 条记录。

当前为空，无线上文档可观察。

### goals

29 条记录。

| 字段 | 实际类型 | 含此字段的记录数 |
|---|---|---:|
| `_id` | string | 29 |
| `_openid` | string | 29 |
| `title` | string | 29 |
| `description` | string | 29 |
| `emoji` | string | 29 |
| `progress` | number | 29 |
| `target_value` | number | 29 |
| `current_value` | number | 29 |
| `unit` | string | 29 |
| `status` | string | 29 |
| `created_at` | number | 29 |
| `updated_at` | number | 29 |
| `completed_days` | number | 8 |
| `last_completed_date` | string | 8 |

### growth_logs

574 条记录。

| 字段 | 实际类型 | 含此字段的记录数 |
|---|---|---:|
| `_id` | string | 574 |
| `_openid` | string | 574 |
| `xp_change` | number | 574 |
| `reason` | string | 574 |
| `source` | string | 574 |
| `created_at` | number | 574 |
| `requested_growth` | number | 1 |
| `allocation_result` | object | 1 |
| `pet_id` | string | 1 |

### pets

20 条记录。

| 字段 | 实际类型 | 含此字段的记录数 |
|---|---|---:|
| `_id` | string | 20 |
| `_openid` | string | 20 |
| `name` | string | 20 |
| `stage` | string | 20 |
| `egg_stage` | string | 20 |
| `level` | number | 20 |
| `experience` | number | 20 |
| `species` | string | 20 |
| `egg_type` | string | 20 |
| `growth_value` | number | 20 |
| `is_hatched` | boolean | 20 |
| `rarity` | string | 20 |
| `attributes` | object | 20 |
| `bond` | number | 20 |
| `mood` | string | 20 |
| `mood_message` | string | 20 |
| `awakened` | boolean | 20 |
| `personality` | string | 20 |
| `titles` | array | 20 |
| `created_at` | number | 20 |
| `updated_at` | number | 20 |
| `chat_context` | object | 18 |
| `color_label` | string | 18 |
| `color_tier` | string | 18 |
| `growth_records` | array | 18 |
| `hatch_time` | number | 18 |
| `is_shiny` | boolean | 18 |
| `talent` | number | 18 |
| `talent_grade` | string | 18 |
| `talent_name` | string | 18 |
| `pet_events` | array | 5 |
| `deleted_at` | number | 14 |
| `personality_prompt` | string | 1 |
| `personality_chances` | number | 1 |
| `personality_desc` | string | 1 |

### tasks

47 条记录。

| 字段 | 实际类型 | 含此字段的记录数 |
|---|---|---:|
| `_id` | string | 47 |
| `_openid` | string | 47 |
| `goal_id` | string | 47 |
| `title` | string | 47 |
| `completed` | boolean | 47 |
| `xp_reward` | number | 47 |
| `date` | string | 47 |
| `created_at` | number | 47 |
| `updated_at` | number | 47 |
| `completed_at` | number | 32 |

### user_growth_pool

4 条记录。

| 字段 | 实际类型 | 含此字段的记录数 |
|---|---|---:|
| `_id` | string | 4 |
| `_openid` | string | 4 |
| `growth_pool` | number | 4 |
| `total_earned` | number | 4 |
| `starter_claimed` | boolean | 3 |
| `starter_claimed_at` | number | 3 |
| `created_at` | number | 4 |
| `updated_at` | number | 4 |
| `backpack` | array | 1 |
| `children_day_claimed` | boolean | 1 |
| `children_day_claimed_at` | number | 1 |
| `all_ever_owned_species` | array | 3 |

### users

4 条记录。

| 字段 | 实际类型 | 含此字段的记录数 |
|---|---|---:|
| `_id` | string | 4 |
| `_openid` | string | 4 |
| `username` | string | 3 |
| `password` | string | 3 |
| `nickname` | string | 4 |
| `avatar` | string | 4 |
| `level` | number | 4 |
| `total_xp` | number | 4 |
| `streak_days` | number | 4 |
| `last_checkin_date` | string | 4 |
| `role` | string | 4 |
| `status` | string | 4 |
| `created_at` | number | 4 |
| `updated_at` | number | 4 |
| `last_login_at` | number | 4 |

## 查看入口建议

1. 先看 `users`、`goals`、`tasks`：账号、目标、每日执行。
2. 再看 `pets`、`user_growth_pool`、`growth_logs`：宠物、泉水、背包和奖励记录。
3. 最后看 `ai_plans`：按 `kind` 区分工作区、审核、管家、教练、聊天和会话，不把整个集合当成一张聊天表。

本轮证据在 `.migration/database-view-20261211/metadata.json`，仅包含数量、字段名、类型及脱敏统计，不含记录正文。已有密码与 API Key 保护缺口仍以 `CURRENT_STATE.md` 后端核查记录为准，本轮没有实施修复。
