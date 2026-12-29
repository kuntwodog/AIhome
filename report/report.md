# 拆解「AI 别墅工作台」：10 个 AI 部门住进三层 3D 别墅，老板只负责发需求

> 本文同步发布于博客：<https://htwok.cn/posts/ai-villa-workbench/>　发布时间：2026-12-29

这是一份随手拿到手的源码包：`ai-villa-workbench-source.zip`，146 KB，解压后 28 个文件。作者在 README 里把它概括成一句话——**三层 AI 别墅 3D 工作台，每个 AI 部门一间独立办公室，老板在顶层发项目，秘书（Muse）自动拆解分派，各组用各自的 API 干完活，秘书汇总、审核，不过就打回返工，过了才交付。**

听起来像个玩具，但翻完代码会发现它并不只是"3D 版聊天框"：它有完整的任务状态机、失败降级、审核返工、权限隔离和三种打包下载。这篇文章把它拆成七个部分：包里到底有什么、整体架构、3D 别墅怎么用代码盖出来、数据模型、秘书流水线、单个任务的执行与降级、安全边界，最后说说它做得好的地方和几个明显的工程约束。

## 它是怎么被"说"出来的

包里有一份 `DATA-PLAN.md`，记录了项目的数据来源与设计取舍，开头就引用了原始需求原文：

> 再精细一点，建模更加好一点，不是一个游戏，加入后台，各大 AI 都能接入 API，让他们真的可以用来进行工作，老板的任务是发布项目，老板秘书负责分配任务，大任务发给各 AI 组，AI 拆解任务完成各自负责部分，最后把各 AI 完成的部分汇总到一起，整合一下发给秘书，秘书审核后给老板

后面还有两条补充，时间都标注为 2026-12-29：一条要求"老板发布完任务后秘书会自动完成往后的全部任务……审核没通过就重新分配进行补全修改返工"；一条把十层写字楼改成了"2 到 3 层的别墅，各个部门都有独立办公室"。同一天里，它还加了项目打包下载和完整源码包下载。

这份文档里同时记了三条被否掉的做法：游戏化玩法（金币、派活、加盖楼层）因为"不是一个游戏"被砍；为每家 AI 写专有协议，因为主流厂商都提供 OpenAI 兼容端点而放弃；服务端一次跑完所有子任务，因为单动作超时风险且没有进度，改成客户端逐个调用、限并发。

换句话说，这份源码包更像一次**需求→实现→自我记录**的完整快照，连"为什么没做成游戏"都留了档。

## 开箱：28 个文件，约 4,000 行

目录结构很规整：`client/` 是 React 19 + Three.js 前端，`server/` 是服务端动作与表定义，`drizzle/` 是四个 SQL 迁移，根目录放着 `README.md`、`DATA-PLAN.md`、`package.json`、`space.json` 和几份 tsconfig。

![源码体量与体积构成：前端 3D 与界面占七成代码，快照文件占了一半体积](images/03-files.webp)

几个数字值得记住：

- **Building3D.tsx 1,234 行、App.tsx 962 行**，两页纸的 3D 场景和界面占了接近一半代码；
- **actions.ts 743 行**，17 个服务端动作，全部业务逻辑都在这里；
- **sourceSnapshot.ts 243 KB，占源码总字节的 54%**——它是一份"自己装自己"的内嵌快照，为了应用内下载完整源码包而存在，只有 32 行代码但塞进了除它之外的全部源码；
- `drizzle/0001_initial.sql` 是平台模板留下的 `entries` / `entry_details` 两张空表，在 0002 里被 `DROP` 掉。这是很典型的"从模板起手"的痕迹；
- `client/index.html` 的 `<title>` 还写着"AI 写字楼工作台"，是别墅改造前的旧名字，没跟着改。

## 整体架构：一层 RPC，17 个动作

前后端只通过一层类型化 RPC 通信：客户端的 `api.ts` 用 `createActionClient<typeof Actions>()` 生成代理，每个方法 POST `{action, args}` 到 `./actions`，返回类型直接从服务端 `actions.ts` 推导，没有 codegen。服务端每个动作都用 `defineAction` 声明 `request` / `response` 的 zod schema，再在 `handler` 里写逻辑。

![整体架构：浏览器端、RPC、服务端动作、数据库、推理与外部厂商 API](images/02-arch.webp)

17 个动作可以分成四组：

| 分组 | 动作 |
|---|---|
| 读状态 | `getState` |
| 项目与任务 | `createProject`<br>`deleteProject`<br>`addTask` / `updateTask` / `deleteTask`<br>`reviseProject` |
| 流水线 | `secretaryPlan`<br>`runTask`<br>`integrateProject`<br>`secretaryReview`<br>`secretaryRework`<br>`deliverProject`<br>`setAuto` |
| 接入与导出 | `updateProvider`<br>`testProvider`<br>`downloadSourcePackage` |

几个工程细节：`getState` 一次返回部门、项目、子任务、动态四份数据，分别限 50 / 600 / 80 条并倒序；写操作统一先过 `requireOwner(ctx)`；每个动作结束前调 `ctx.invalidateQueries()`，所有在线客户端立刻刷新；前端表单项的属性直接用 `@hatch/space-sdk/fields` 的编译期宏 `actionFields<typeof Actions>()` 从后端 zod schema 里取，少写一套前端校验。

## 别墅是怎么用代码盖出来的

3D 部分全部在 `Building3D.tsx` 里，没有模型文件，也没有贴图资源——几何体、材质、贴图、角色都是用 Three.js 代码现场拼的。别墅主体是 3 层，层高 3.7 个场景单位，宽 32、深 13；每层前脸整面落地窗，3F 左侧是老板办公室，中间是 Muse 秘书办公室，右侧是 Copilot 预留层，剩下的是露天露台。

![别墅剖面：1F、2F 各四间办公室，3F 老板办公室、Muse 秘书办公室、Copilot 预留层和露台](images/05-villa.webp)

房间分配不走 `providers.floor` 字段，而是由 `villaFloorMap()` 把部门按 `floor` 排序后依次填入：前四个进 1F，接着四个进 2F，最后两个进 3F。所以数据库里的"2 层～11 层"只是排序键，真正住哪间由排序位置决定。房间槽位写死在 `SLOTS` 数组里：1F、2F 各有四个 6.25 宽的槽，3F 两个 6 宽的槽，老板办公室单独占 `x=-10`、宽 11 的一间。

场景里能数出几十种手工零件：花园地面、草坪、远山、树、花坛、庭院灯、喷泉（带水柱动画）、泳池与木质甲板、遮阳伞、石基座、带木竖梃的玻璃幕墙、玻璃门与金色门把手、门楣灯带、信标球、吊灯罩与灯泡、办公桌、显示器、老板的大班台、壁炉、楼梯、屋顶小花园、车道和一辆车。角色也不是贴图：`characters.tsx` 用一份 `CharSpec`（发型、发色、服装、配饰、肤色、裙装）同时驱动 3D 小人和 SVG 半身像，十个部门各有设定——豆包的粉橙双马尾配豆子发夹、DeepSeek 的深海蓝长发加鲸鱼尾、Kimi 的星夜紫配月亮发夹、通义千问的紫色高马尾和云纹、文心一言的红金汉元素丸子头、Gemini 的蓝粉双子星、ChatGPT 的薄荷绿短发加六边形结、Grok 的黑长直墨镜、Copilot 的渐变发带耳机、Muse 的暖棕长发抱文件夹。

真正让 3D 场景"活"起来的是状态映射：`floorStatus` 把每个部门当前的任务状态压成 `idle / pending / working / done / failed` 五档，渲染循环里按档位改灯带和信标的颜色与亮度，还给坐着的人加打字抖动、给走廊里的人加来回走动。工作中是琥珀色呼吸（`1.6 + sin(t*4.2)*0.9`），完成是绿色常亮，失败是红色常亮，空闲是暗色。点房间会画一个高亮边框并把相机推近，老板办公室的镜头距离是 27，普通办公室 21；再配合昼夜切换（改天空色、雾、太阳强度、星星、月亮、庭院灯亮度）和自动巡航，这是这套东西"看起来贵"的主要来源。

顺带一提：这些都是**渲染层面**的动画，没有物理引擎，没有碰撞，也没有可交互的第一人称；人物只有"坐着敲键盘"和"走廊里走动"两种姿态。它是一件精致的场景作品，不是游戏——恰好符合需求里那句"不是一个游戏"。

## 数据模型：四张表

SQLite 上四张表，类型由 Drizzle 的 `schema.ts` 定义，迁移在 `drizzle/` 里按 0001→0004 演进。

![数据模型：providers、projects、tasks、events 四张表与迁移顺序](images/06-db.webp)

- **providers**：部门。kind 区分 `builtin`（走平台推理的 Muse 组）和 `openai`（走厂商 API）；base_url、model、api_key、enabled 都可以在界面里改；首次读取时若表为空，会按 `PRESETS` 写入 10 条预置。
- **projects**：项目。除了 status（draft / assigned / working / integrating / reviewing / delivered）、plan_note、final_report、review_note、review_verdict，后半段四个 `auto_*` 字段是后来加的流水线状态：auto_enabled、auto_round、auto_stage、auto_note。
- **tasks**：子任务。project_id、provider_id 两个外键，status 四态，mode 记录这次实际用的执行方式（builtin / real / mock），result 和 error 分开放。
- **events**：动态日志。kind 有 project / task / secretary / provider 四类，project_id、provider_id 可空。

迁移顺序本身就是一份项目史：0001 是模板的 `entries` 表，0002 删掉模板表并建四张业务表，0003 给 tasks 加 mode，0004 给 projects 加 `auto_*` 四个字段。没有 ORM 关系声明、没有外键约束、没有索引，所有关联在代码里用 `eq()` 手查——在几十到几百条数据的量级下完全够用，但如果项目数上千、日志上万，`getState` 的全量拉取就要改成分页或增量了。

## 秘书流水线：状态都在三个字段里

整套自动化不靠定时任务，也不靠队列，而是把状态写进 `projects` 的三个字段，由**浏览器端**的一个循环推动：

- auto_enabled：0/1，是否由秘书自动处理；
- auto_round：已返工轮数，上限 3；
- auto_stage：阶段，取值 `planning / working / integrating / reviewing / reworking / delivering / paused / done`。

```ts
type AutoStage =
  | "planning" | "working"
  | "integrating" | "reviewing"
  | "reworking" | "delivering"
  | "paused" | "done";
```

![秘书自动流水线状态机与容错边界](images/04-pipeline.webp)

`createProject` 一落库就写 `autoEnabled=1, autoStage="planning"`，然后客户端 `runAutoProject` 进入一个最多 80 次迭代的 `for` 循环，每一轮先 `getState` 拿最新快照，再按 autoStage 决定下一步：

1. **planning**：调 `secretaryPlan`。把项目标题、需求、可用部门清单（带 slug、楼层、擅长领域、当前模式）交给 `ctx.inference.complete`，要求结构化输出 `{ planNote, tasks[] }`，2～6 个子任务，每个含标题、完整指令、指派部门 slug。
2. **working**：把未完成、未放弃的子任务排成队列，起 3 个 worker 并发调用 `runTask`，队列空则进入汇总。
3. **integrating**：调 `integrateProject`。把已完成的成果拼成上下文，让秘书"去重、消矛盾、统一口径与文风，补齐衔接"，并要求"像一个人写完的完整作品"；如果有未完成任务，要在报告末尾注明缺口；如果存在"返工补全"任务，冲突时以返工为准，且不要把返工过程单独罗列。产出就是 final_report。
4. **reviewing**：调 `secretaryReview`，对照原始需求检查覆盖度、明显错误、结构与风险，输出 `{ verdict: "pass" | "revise", note }`。
5. **reworking**：`verdict = revise` 时调 `secretaryRework`。把审核意见、当前报告（截前 12,000 字）、已有任务清单交给秘书，生成 1～4 个标题为"返工补全：…"的新任务，`auto_round + 1`，然后回到 working。
6. **delivering → done**：`verdict = pass` 时 `deliverProject` 写 `status = delivered`、deliveredAt、关掉 auto_enabled。

边界情况也处理了：返工到第 3 轮仍不过审，`secretaryRework` 不再生成任务，直接把 autoStage 置为 `delivering`，交付当前最佳版本并把剩余意见留在审核记录里；连续 3 次异常才停手并提示"让秘书继续"；页面关掉再打开，`useEffect` 会把所有 autoEnabled && status !== delivered 的项目重新入队，配合 auto_stage 接着跑；老板也可以随时点「暂停」，再点「继续处理」时 `setAuto(true)` 会根据当前任务、报告、审核结论推断该从哪个阶段接上。

前端"秘书台"顶部有一条六步进度条（老板发布 / 秘书分配 / 各组完成 / 汇总整合 / 秘书审核 / 交付老板），每个节点按数据是否到位点亮，老板不需要理解 auto_stage 的取值。

有个值得注意的设计：**审核意见用 verdict 字段传，不用 status**。status 在审核期间一直是 `reviewing`，`reviewVerdict` 单独存 pass / revise，`reworking` / `delivering` 这两个过渡阶段放在 auto_stage 里。这样"项目状态"（给进度条看）和"流水线阶段"（给调度器看）互不污染，代价是要同时维护两套语义，读代码时容易混。

## 单个子任务怎么跑：三种模式，一条降级链

`runTask` 是唯一真正"干活"的动作。进函数先查任务、项目、部门，部门被停用直接报错；随后写 `status=running`、记事件、通知刷新——也就是说**状态先落库，再发请求**，界面能立刻亮起"工作中"的灯。

![任务执行：real / builtin / mock 三种模式与客户端失败降级链](images/07-taskflow.webp)

执行方式由 `providerMode` 决定：`kind` 为 builtin 直接算内置；否则只有 `apiKey`、`baseUrl`、`model` 三项 trim 后都非空才算 real，缺任何一项都落回 mock。

- **real**：`POST {baseUrl}/chat/completions`，`Authorization: Bearer <key>`，`temperature: 0.7`，`AbortController` 90 秒超时；非 2xx 时从响应体的 `error.message` / `message` 里抠出原文报错，取不到就用前 300 字；成功取 `choices[0].message.content`，为空则抛出"模型名可能不对"。
- **builtin**：直接 `ctx.inference.complete`，以该部门身份产出，zod schema 是 `z.string()`，超时 300 秒。
- **mock**：仍然走 `ctx.inference.complete`，但在提示词里加一句"该组尚未配置真实 API，你现在以模拟模式代演该组，产出要像真实交付一样完整可用"。

这个 mock 模式是全项目最实用的一个折中：没填任何 Key 也能把"发布→拆解→开工→汇总→审核→返工→交付"整条链路跑通，界面上用橙色「模拟模式」徽标标出来，配好 Key 立刻切 real。它也解释了为什么项目能在没有真实 Key 的情况下被演示得像是"在干活"。

失败处理分两层。服务端 `runTask` 不抛异常，而是把任务写成 `failed`、error 截断 800 字、照样返回给客户端；客户端 `runTaskWithFallback` 收到 failed 后：同组立即重试 1 次 → 仍失败就 `updateTask` 把任务改派给启用的 Muse 内置组，再试 2 次 → 还是不行就记进 `exhaustedRef`（key 为 `projectId:taskId`），本轮不再调它，其余任务继续。`exhaustedRef` 是个组件内的 `Set`，刷新页面就清空，下一次自动循环会再试一轮——这是个很轻的"死信"处理。

十个预置部门的接入参数如下（都可以在「AI 接入」页改）：

| 部门 | 擅长领域 | 默认模型 |
|---|---|---|
| 豆包 | 中文文案、创意 | `doubao-1-5-pro-32k-250115` |
| DeepSeek | 推理、代码、数学 | `deepseek-chat` |
| Kimi | 长文档、资料摘要 | `moonshot-v1-8k` |
| 通义千问 | 中文理解、结构化 | `qwen-plus` |
| 文心一言 | 中文知识、公文 | `ernie-4.0-8k` |
| Gemini | 多模态、长上下文 | `gemini-2.5-flash` |
| ChatGPT | 通用写作、英文 | `gpt-4o-mini` |
| Grok | 实时风格、犀利观点 | `grok-3-mini` |
| Copilot 预留层 | 可自定义端点 | 空 |
| Muse | 秘书本部、也接活 | 内置（无模型名） |

（排序键 floor 依次为 2～11，只用来决定排序与入住房号。）

八家可对接部门的预置端点（按厂商官方 OpenAI 兼容文档填写，未用真实 Key 验证）：

- 豆包：`ark.cn-beijing.volces.com/api/v3`
- DeepSeek：`api.deepseek.com/v1`
- Kimi：`api.moonshot.cn/v1`
- 通义千问：`dashscope.aliyuncs.com/compatible-mode/v1`
- 文心一言：`qianfan.baidubce.com/v2`
- Gemini：`generativelanguage.googleapis.com/v1beta/openai`
- ChatGPT：`api.openai.com/v1`
- Grok：`api.x.ai/v1`

必须说清楚一点：`DATA-PLAN.md` 的"已测试来源"里，只有 `ctx.inference` 用探针脚本验证过，各家厂商的真实 Key **没有实测**（"用户尚未提供任何 Key，不虚构"）。所以这张表更像是"协议上应该能通"，而不是"逐个跑通过"。同一个端点拼接逻辑对所有厂商一视同仁：`baseUrl` 末尾去掉斜杠，已经以 `/chat/completions` 结尾就不重复拼。实际使用中，各家对 `max_tokens`、流式、模型名的要求不同，遇到问题会原样显示在任务卡片里。

## 安全边界：谁都不能碰别人的 Key

整套设计里最克制的地方是权限。`requireOwner(ctx)` 挡住除 `getState` 之外的全部 16 个动作，判断依据是平台给的 `ctx.viewer?.isOwner`；访客调用 `getState` 时，返回的部门列表把 `baseUrl`、model、`hasKey`、`keyMask` 全部抹掉，项目、任务、日志直接返回空数组。前端据此显示一句"访客参观模式：可以逛别墅、看各 AI 部门的办公室；发布项目与配置 API 只有老板本人可以操作"。

API Key 的处理有三道：

1. 只存服务端 SQLite，对外永远只回 `hasKey` 和掩码（前 4 + `••••` + 后 4，长度 ≤ 8 则全是圆点）；
2. `updateProvider` 里比较新旧 `baseUrl` 的 origin，**域名变了且没同时提交新 Key，就清空旧 Key**，避免"改个地址把 Key 发到别家"；
3. 导出与打包的所有内容都不含 Key——项目数据包只有部门名称、接口地址、模型名。

事件日志把关键动作都记下来了：发布、拆解、每个任务开始/完成/失败、汇总、审核结论、返工轮次、交付、AI 接入配置变更、连通测试成功。日志里不放 Key，也不放完整提示词，只放一句可读的结果。

## 打包下载：手写一个 ZIP

三个下载入口，共用一个自己写的 ZIP 生成器（`packageDownload.ts`，328 行）：store 模式（不压缩），自己查表算 CRC32，拼本地文件头、中央目录、EOCD 结束记录，最后 `new Blob(..., { type: "application/zip" })` 触发下载。不引 `jszip` 之类的库，代价是包体积偏大，好处是零依赖、纯文本内容在浏览器里瞬间生成。

![三种打包下载：单个项目、全部项目、完整源码包](images/08-zip.webp)

- **单个项目包**：`README.md`、`01-项目需求.md`、`02-秘书分配.md`、`03-子任务成果/`（每个任务一份）、`04-秘书审核.md`、`05-整合交付报告.md`、`project.json`；
- **全部项目包**：全部项目 + 部门配置清单（不含 Key）+ 动态记录；
- **完整源码包**：`client/`、`server/`、`drizzle/`、根目录文档与配置，共 28 个文件。

完整源码包的做法有点意思：源码被序列化成一个 `SOURCE_FILES: Record<path, content>`，塞进 `server/src/sourceSnapshot.ts`（243 KB）；下载动作 `downloadSourcePackage` 把这个对象展开成文件列表，**并用相同的 JSON 格式重新生成 `sourceSnapshot.ts` 本身**，一起打包。这样"包里的快照"包含除自己外的所有源码，"包里的源码"又包含一份重建的快照，两边对得上，解压后和当前工作台源码一致。代价也很直接：源码一改，快照就得重新生成，否则下载下来的包还是旧代码——而这份快照的生成环节不在源码包里，属于构建时行为，`README` 里只说了"由服务端内嵌"，`AGENTS.md` 里则写着"不要手改"。

## 工程评价

**做得好的地方**

- **流程闭合**：发布到交付每一步都有服务端状态、事件日志和前端反馈，不是"点一下调个 API 就完事"。审核不通过会真的生成返工任务、真的重新跑、真的有限轮数。
- **降级设计务实**：mock 模式保证空手也能演示，失败重试与改派保证真实接入了不稳定接口时整条流水线不会被一个挂掉的部门拖死。
- **3D 与业务解耦**：`Building3D` 只接收 `providers`、`floorStatus`、选中房间、昼夜和巡航五个 props，状态到灯光是一张固定的五色映射表，换业务不用改渲染代码；角色设定一份 `CharSpec` 同时供养 SVG 头像和 3D 小人，省掉一套美术资源。
- **权限边界清楚**：16 个写动作全部 `requireOwner`，访客只能看场景；Key 的三道防线（掩码、换域名清空、导出不含）在同规模的小项目里算很自觉。
- **文档自带决策记录**：`DATA-PLAN.md` 记了需求原文、验证过的来源、被否决的方案；`AGENTS.md` 说明这是 web artifact、不要手动构建。后来者能看懂"为什么是这样"。

**值得注意的约束**

- **强绑定 Muse Space 运行时**：`@hatch/space-sdk` 不在公开 npm 上，`package.json` 里一堆依赖是 `file:/opt/hatch/...`、`file:/home/hatch/workspace/space-deps/...` 的本地 tgz，离开平台 `bun install` 都装不起来。数据库、推理、RPC、身份、前端构建全由平台提供，源码包自己跑不起来。README 也坦白说了：要移植得自己替换这四层。
- **流水线推进依赖浏览器**：没有服务端定时任务，没有后台队列，`runAutoProject` 跑在页面里。页面关了任务就停，重开才续；多开两个标签页会出现两个循环同时调 `runTask`，靠服务端的状态判断兜底但不严谨；`exhaustedRef` 这种内存状态刷新即失效。
- **轮询而非推送**：`refetchInterval` 在有任务运行时每 3 秒拉一次全量 `getState`，数据量大时会浪费；好在有"忙才轮询"的判断。
- **提示词与业务逻辑混在一起**：拆解、整合、审核、返工四段长提示词直接写在 `actions.ts` 的字符串里，想调提示词得改代码重新部署，没有配置化或版本管理。
- **没有成本与用量核算**：不统计 token、不估算费用，长报告全靠"截前 12,000 字"控制上下文；`runTask` 的 `timeout_secs: 300` 与 90 秒 HTTP 超时是写死的。
- **数据层很薄**：无外键约束、无索引、无分页，`getState` 一次拉 600 条任务；SQLite 单文件，并发写靠平台进程串行。
- **没有中断/取消**：任务一旦 `running`，只能等超时或返回；老板点"暂停"只是不再推进新步骤，正在跑的那次调用会跑完。
- **真实 API 未实测**：如上一节所说，八家厂商的端点与默认模型名是"按官方兼容文档填的"，没有真实 Key 跑通过的记录。各家模型迭代很快，默认模型名（比如 `grok-3-mini`、`gpt-4o-mini`）随时可能下线，需要在界面里改。
- **UI 与代码的旧名字**：`index.html` 还叫"AI 写字楼工作台"，`PROJECT_STATUS.draft` 显示"秘书拆解中"，是迭代留下的措辞不一致，不影响功能。

**如果要把它搬到自有服务器**，最小改造清单是：用 Drizzle + SQLite（或 Postgres）替掉 `ctx.db`；把 `ctx.inference.complete` 封装成一个函数，指向任意支持结构化输出的模型；把 `defineAction` 换成 Fastify / Hono 的路由 + zod，前端 `api.ts` 改成对应的 fetch 封装；把 `requireOwner` 换成自己的会话鉴权；把浏览器里的自动循环挪到服务端任务队列（BullMQ / pg-boss 都行），状态机字段可以原样保留。业务逻辑 743 行和前端 4,000 行基本可以不动。

## 结语

如果只看截图，它像是一个"AI 主题的 3D 摆件"；翻完代码会发现真正有意思的是后半部分：**用一个只有三个字段的状态机，把"多模型协作"这件听起来很虚的事拆成了可观察、可失败、可返工、可交付的流程**。3D 别墅是它的包装，但包装做得足够认真——十间办公室的门牌、灯带、角色和灯光状态都跟真实任务状态对得上，这件事本身就需要一点工程纪律。

它离"生产可用"还有距离：平台锁定、浏览器驱动、没接真实 Key 验证、没有成本统计。但作为一个"老板发需求 → 秘书带一群 AI 干活 → 审核不过自动返工"的小样板，它把该有的环节都摆在了明面上，而且每个环节都能在源码里找到对应的一百来行。想搭类似的多 Agent 流水线，这份包值得当参考——尤其是 `DATA-PLAN.md` 里那三条"试过、否掉了、为什么"的记录，比代码本身更少见。
