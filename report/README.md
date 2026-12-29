# AI 别墅工作台 · 源码拆解报告

三层 3D 别墅里住着 10 个 AI 部门：老板在顶层发布项目，秘书（Muse）自动拆解分派，各组用各自的 API 完成子任务，秘书汇总、审核、打回返工，通过后交付。本仓库根目录是项目的完整源码，本目录是配套的源码拆解报告，附 8 张自制配图。

- 在线阅读：<https://htwok.cn/posts/ai-villa-workbench/>
- 仓库首页：<https://github.com/kuntwodog/AIhome>
- 报告正文：[`report.md`](./report.md)

## 仓库目录

```
AIhome/
├── README.md                  # 项目说明与部署（源码包原 README）
├── package.json / space.json  # 依赖与 Muse Space 元信息
├── client/                    # React 19 + Three.js 前端
├── server/                    # 17 个服务端动作 + Drizzle schema + 源码快照
├── drizzle/                   # 4 个 SQLite 迁移
├── DATA-PLAN.md / AGENTS.md   # 数据来源记录与构建约定
└── report/                    # 本报告
    ├── README.md              # 本文件
    ├── report.md              # 报告正文（Markdown，含 8 张配图）
    └── images/                # 配图（WebP）
        ├── 01-cover.webp      # 封面：别墅立面示意
        ├── 02-arch.webp       # 整体架构：浏览器 / RPC / 服务端 / 推理 / 外部 API
        ├── 03-files.webp      # 代码体量与体积构成
        ├── 04-pipeline.webp   # 秘书自动流水线状态机
        ├── 05-villa.webp      # 三层别墅剖面与房间分配
        ├── 06-db.webp         # 四张表的数据模型与迁移顺序
        ├── 07-taskflow.webp   # runTask 三种模式与失败降级链
        └── 08-zip.webp        # 三种打包下载
```

## 一句话结论

这套东西不是"3D 版聊天框"：真正有价值的是后半段——用一个只有 `auto_enabled` / `auto_round` / `auto_stage` 三个字段的状态机，把"多模型协作"拆成可观察、可失败、可返工、可交付的流程；3D 别墅是它的包装，但包装做得足够认真，房间灯带、信标与角色动画都跟着真实任务状态走。

## 主要数据

| 项目 | 数值 |
|---|---|
| 文件数 | 28（含 `bun.lock`） |
| 代码与文档行数 | 约 4,000 行 |
| 源码体积 | 451 KB（其中 `sourceSnapshot.ts` 243 KB，占 54%） |
| 服务端动作 | 17 个 |
| 数据表 | 4 张（providers / projects / tasks / events） |
| 预置 AI 部门 | 10 个（8 家可接真实 API，1 个预留层，Muse 内置） |
| 别墅 | 3 层、层高 3.7、宽 32、深 13，10 间办公室 + 老板办公室 + 露台 + 花园泳池 |

## 关于源码能否直接运行

不能。原项目是 **Muse Space（TypeScript 运行时）** 应用，依赖平台提供的 `@hatch/space-sdk`（数据库 `ctx.db`、推理 `ctx.inference`、前端打包与 RPC 传输），`package.json` 里还有多个指向本机路径的 `file:` 依赖。`source/` 仅用于留档、审查与二次开发参考；要移植到自有服务器，需要替换数据库、推理、RPC 与鉴权四层，业务逻辑（`server/src/actions.ts`）与界面（`client/src/`）可基本复用。详见报告"工程评价"一节。

## 备注

- 原包内不含 `app.db` 与任何 API Key；预置的厂商端点与模型名按官方 OpenAI 兼容文档填写，原作者也未用真实 Key 实测。
- 报告中的 8 张配图为自制示意图，数据来自对源码的逐文件统计与阅读。
