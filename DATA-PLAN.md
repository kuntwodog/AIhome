# Data Plan

## Context provenance
- `再精细一点，建模更加好一点，不是一个游戏，加入后台，各大 AI 都能接入 API，让他们真的可以用来进行工作，老板的任务是发布项目，老板秘书负责分配任务，大任务发给各 AI 组，AI 拆解任务完成各自负责部分，最后把各 AI 完成的部分汇总到一起，整合一下发给秘书，秘书沈河后给老板`（verbatim 请求；定义全流程：老板发布→秘书分配→各 AI 组拆解完成→汇总整合→秘书审核→交付老板；3D 须精细建模且为真实工作台而非游戏）
- `豆包、DeepSeek、Kimi、通义千问、文心一言、Gemini、ChatGPT、Grok、Copilot、Muse 各占一层……你在顶层董事长办公室坐镇，我在旁边当秘书`（上一版助手交付说明，用户在其基础上要求升级；沿用楼层名单与顶层老板+秘书布局，Copilot 无公开聊天 API 故改为可自定义接入的预留层并在 UI 标注）
- `使用简体中文与用户交流`（standing preference；全站简体中文）

## Tested sources
### ctx.inference（秘书大脑 + Muse 组内置执行）
**Used by**: secretaryPlan（拆解分配）、runTask（Muse 组）、integrateProject（汇总整合）、secretaryReview（审核）
**Test command**: `bun /opt/muse/assets/spaces/ts-runtime/dist/probe-ctx.js < /tmp/probe-inference.ts`（zod schema 结构化输出）
**Sample output**: `{"reply":"秘书台已就绪。"}`
**Processing**: 秘书拆解用结构化 schema 返回子任务数组（标题/指令/指派组）；整合与审核返回 markdown 文本字段。无 API Key 时 Muse 组与秘书功能开箱可用。

### 各大 AI 的 OpenAI 兼容 Chat Completions API（用户自备 Key）
**Used by**: runTask（非 Muse 组）、testProvider（连通测试）
**Test command**: 未用真实 Key 测试（用户尚未提供任何 Key，不虚构）；服务端以标准 `POST {baseUrl}/chat/completions` + `Authorization: Bearer <key>` 调用，响应取 `choices[0].message.content`，错误原样记录到任务 error 字段并在 UI 显示。
**Processing**: 预设各家兼容端点与默认模型名（全部可在 UI 编辑）：DeepSeek `https://api.deepseek.com/v1`、Kimi `https://api.moonshot.cn/v1`、通义千问 `https://dashscope.aliyuncs.com/compatible-mode/v1`、豆包 `https://ark.cn-beijing.volces.com/api/v3`、文心一言 `https://qianfan.baidubce.com/v2`、ChatGPT `https://api.openai.com/v1`、Gemini `https://generativelanguage.googleapis.com/v1beta/openai`、Grok `https://api.x.ai/v1`。API Key 只存服务端 DB，永不回传客户端（仅回掩码与是否已配置）；密钥相关动作限 owner。

## Long-term data behavior
- **Refresh policy**: 无外部定时刷新；任务状态由用户触发的动作推进，写后 `ctx.invalidateQueries()` 同步所有客户端，3D 楼层灯光随之变化。
- **Growth**: providers 预置 10 组（可改名/改端点/启停）；projects/tasks/events 随使用增长，列表按创建时间倒序、限量返回。
- **Ordering**: 项目倒序；子任务按分配顺序；动态日志倒序。
- **Time semantics**: 创建/完成时间为服务端瞬时，客户端按本地时区渲染。

## Rejected approaches
- **Tried**: 游戏化玩法（金币、派活赚钱、加盖楼层）
  **Why rejected**: 用户明确说「不是一个游戏」，改为真实项目流水线后台。
- **Tried**: 为每家 AI 写专有协议适配
  **Why rejected**: 主流厂商均提供 OpenAI 兼容端点，统一协议 + 可编辑 baseUrl/模型即可真实接入，维护面最小。
- **Tried**: 服务端一次跑完所有子任务
  **Why rejected**: 单动作超时风险且无进度；改为客户端逐个调用 runTask（限并发），每层完成即亮灯、可单独重试失败任务。

## 2026-12-29 编辑：全自动流水线 + 别墅改造
- `老板发布完任务后秘书会自动完成往后的全部任务，不用我一个一个点，如果秘书审核没通过就从新分配进行补全修改返工，老板只需要发布任务，得到结果。其他的都由秘书决定`（verbatim；createProject 即开启 autoEnabled，客户端驱动秘书走完分配→开工→汇总→审核→返工→交付，失败自动重试/改派 Muse 组，审核未通过由 secretaryRework 针对审核意见重新分配补全任务，最多 3 轮，之后交付最佳版本并保留审核意见；关页重开自动续跑，可暂停/恢复）
- `楼不用那么大，换成 2 到 3 层的别墅，各个部门都有独立办公室`（verbatim 补充；3D 改为 3 层别墅：花园/泳池/露台/落地窗暖光，1F 四间、2F 四间、3F 老板办公室+Muse 秘书办公室相邻+一间部门办公室+露台，每间有门牌/办公桌/拟人化角色，点房间视察、昼夜、巡航保留）

## 2026-12-29 编辑：项目打包下载
- `把这个项目打包一下，需要下载下来`（verbatim；新增打包下载：单个项目 ZIP 含 README/需求/秘书分配/各组子任务成果/审核意见/整合报告/project.json，秘书台与项目列表均有入口；「打包下载全部」含全部项目+部门配置清单+动态记录。ZIP 在浏览器本地以 store 格式生成（client/src/packageDownload.ts，手写 CRC32 与中央目录，无新依赖），导出内容不含 API Key；访客无项目数据故无可下载内容）
- 补充要求（verbatim）：`把这个源码打包给我。要的是完整源码包（前端、后端、数据库结构、部署说明 README），不是只导出数据。`（新增完整源码包：源码快照内嵌服务端 server/src/sourceSnapshot.ts，downloadSourcePackage 动作仅老板可取，客户端打包 ZIP；「老板发布」页「完整源码包」卡片为下载入口，访客不显示。包内含 client/、server/、drizzle/ 迁移、README 部署说明等全部源码，不含 app.db 与 API Key；sourceSnapshot.ts 本身在打包时按生成格式重建，保证包与当前源码一致。数据包下载保留）
