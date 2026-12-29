# AIhome · AI 别墅工作台（完整源码）

3 层 AI 别墅 3D 工作台：每个 AI 部门一间独立办公室，老板在顶层办公室发布项目，
秘书（Muse）自动拆解分配给各 AI 组，各组通过各自的 API 完成子任务，
秘书汇总整合、审核把关，审核不过自动返工补全，通过后交付老板。

本仓库根目录即项目的**完整源码**：前端、后端、数据库结构与部署说明都在内。
配套的源码深度拆解报告放在 [`report/`](./report/)：

- 报告正文：[`report/report.md`](./report/report.md)（含 8 张自制架构配图）
- 在线阅读：<https://htwok.cn/posts/ai-villa-workbench/>（博客文章）

## 目录结构

```
.
├── README.md                  # 本文件：部署与使用说明
├── space.json                 # Muse Space 元信息（名称、入口、运行时）
├── package.json               # 依赖清单（由 Muse 平台管理，见下方说明）
├── bunfig.toml                # Bun 配置
├── tsconfig.base.json         # TypeScript 基础配置
├── DATA-PLAN.md               # 数据来源与设计决策记录
├── AGENTS.md                  # 本项目的构建约定
├── client/                    # 前端（React + TypeScript + Three.js）
│   ├── index.html             # 页面入口
│   ├── build.mjs              # 前端打包脚本（调用 @hatch/space-sdk）
│   ├── tsconfig.json
│   └── src/
│       ├── App.tsx            # 工作台界面：老板发布 / 秘书台 / AI 接入 / 动态
│       ├── Building3D.tsx     # 3D 别墅建模与交互（Three.js）
│       ├── characters.tsx     # 各 AI 拟人化角色形象
│       ├── packageDownload.ts # 项目数据包与源码包的 ZIP 生成与下载
│       ├── api.ts             # 类型化 RPC 客户端（类型来自 server/src/actions.ts）
│       ├── main.tsx           # React 入口
│       ├── theme.css          # 主题与样式（Tailwind CSS v4）
│       └── globals.d.ts
├── server/                    # 后端（Muse Space server actions）
│   ├── tsconfig.json
│   └── src/
│       ├── actions.ts         # 全部后端动作：项目流水线、API 调用、打包下载
│       ├── schema.ts          # 数据库表结构（Drizzle ORM）
│       └── sourceSnapshot.ts  # 内嵌源码快照（供应用内「源码打包下载」使用）
└── drizzle/                   # 数据库迁移（SQLite）
    ├── 0001_initial.sql
    ├── 0002_office_tower_tables.sql
    ├── 0003_task_execution_mode.sql
    ├── 0004_project_auto_pipeline.sql
    └── meta/_journal.json
```

## 数据库结构

SQLite，共 4 张表（定义见 `server/src/schema.ts`，建表 SQL 见 `drizzle/`）：

| 表 | 用途 |
|---|---|
| `providers` | AI 部门：名称、楼层、擅长领域、接口地址、模型名、API Key、启用状态 |
| `projects` | 项目：需求、状态、秘书分配思路、整合报告、审核意见、自动流水线状态 |
| `tasks` | 子任务：指派部门、指令、状态、执行方式、成果、错误信息 |
| `events` | 动态日志：秘书处理全过程记录 |

**注意**：运行数据库 `app.db` 不在本源码包内——里面存有老板填写的 API Key 和项目数据，
出于安全不随源码导出。把源码部署到新环境后会生成空数据库，部门预置会自动创建，
API Key 需要在「AI 接入」里重新填写。

## 部署说明

本项目是 **Muse Space（TypeScript 运行时）** 应用，依赖 Muse 平台提供的运行时能力：

- `@hatch/space-sdk`：前后端框架、数据库（`ctx.db`）、秘书推理（`ctx.inference`）等，
  由 Muse 平台提供，不在公开 npm 上单独发布；
- `package.json` 中的部分依赖是平台托管的 `file:` 路径，离开 Muse 环境无法直接 `bun install`；
- 秘书拆解、汇总、审核与 Muse 组执行走 Muse 内置推理，无需自备 Key；
- 其他 AI 组（豆包、DeepSeek、Kimi、通义千问、文心一言、Gemini、ChatGPT、Grok 等）
  走 OpenAI 兼容 Chat Completions 协议，老板在应用内「AI 接入」填写
  Base URL、模型名和 API Key 后自动从模拟模式切换为真实调用。

因此，**完整运行需要在 Muse 中打开/导入本 Space**；源码包的用途是留档、审查、
二次开发参考，以及在 Muse 内重新建一个相同的工作台。
若要移植到自有服务器，需要替换 `@hatch/space-sdk` 提供的能力：
数据库层（可用 Drizzle + SQLite 平替）、秘书推理（换成任意大模型 API）、
以及前端打包与 RPC 传输层；业务逻辑（`server/src/actions.ts`）与界面
（`client/src/`）可基本原样复用。

在 Muse 内的构建方式（由平台自动执行，无需手动）：

- 服务端：`bun build server/src/actions.ts` 打包为 actions bundle；
- 前端：`client/build.mjs` 调用 SDK 的 `buildClient()` 产出 `client/dist/`；
- 数据库：按 `drizzle/` 迁移顺序建表。

## 应用内下载位置

- **完整源码包（本包）**：「老板发布」页的「完整源码包」卡片 →「下载源码 ZIP」，
  仅老板本人可见可下载，访客参观模式下不显示；
- **单个项目数据包**：项目列表每张卡片的「打包下载」，或秘书台的「打包下载整个项目」
  （需求、分配、各组成果、审核、整合报告、project.json）；
- **全部项目数据包**：项目列表右上角「打包下载全部」
  （全部项目 + 部门配置清单 + 动态记录，不含 API Key）。

源码包由服务端内嵌的源码快照（`server/src/sourceSnapshot.ts`）生成，
快照与打包时的工作台源码一致；工作台后续若有改动，重新打包下载即为新版快照。
