// AI 写字楼工作台后台：
// 老板发布项目 -> 秘书（Muse 内置推理）拆解并分配给各 AI 组 ->
// 各组通过各自 API（OpenAI 兼容协议）或 Muse 内置能力完成子任务 ->
// 秘书汇总整合 -> 秘书审核 -> 老板确认交付。
import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";
import { SOURCE_FILES } from "./sourceSnapshot";

type Provider = typeof schema.providers.$inferSelect;
type Project = typeof schema.projects.$inferSelect;
type Task = typeof schema.tasks.$inferSelect;

// 各大 AI 预置楼层：端点为各厂商官方 OpenAI 兼容接口，模型名与地址均可在后台修改。
const PRESETS: Array<{
  slug: string; name: string; floor: number; color: string; specialty: string;
  kind: "builtin" | "openai"; baseUrl: string; model: string;
}> = [
  { slug: "doubao", name: "豆包", floor: 2, color: "#f472b6", specialty: "中文文案、创意内容、日常问答", kind: "openai", baseUrl: "https://ark.cn-beijing.volces.com/api/v3", model: "doubao-1-5-pro-32k-250115" },
  { slug: "deepseek", name: "DeepSeek", floor: 3, color: "#60a5fa", specialty: "推理、代码、数学与逻辑分析", kind: "openai", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  { slug: "kimi", name: "Kimi", floor: 4, color: "#a78bfa", specialty: "长文档阅读、资料整理、摘要", kind: "openai", baseUrl: "https://api.moonshot.cn/v1", model: "moonshot-v1-8k" },
  { slug: "qwen", name: "通义千问", floor: 5, color: "#34d399", specialty: "中文理解、多语言、结构化输出", kind: "openai", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus" },
  { slug: "ernie", name: "文心一言", floor: 6, color: "#fbbf24", specialty: "中文知识、公文写作、本土化表达", kind: "openai", baseUrl: "https://qianfan.baidubce.com/v2", model: "ernie-4.0-8k" },
  { slug: "gemini", name: "Gemini", floor: 7, color: "#38bdf8", specialty: "多模态理解、长上下文、研究分析", kind: "openai", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.5-flash" },
  { slug: "chatgpt", name: "ChatGPT", floor: 8, color: "#4ade80", specialty: "通用写作、英文、方案策划", kind: "openai", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  { slug: "grok", name: "Grok", floor: 9, color: "#e5e7eb", specialty: "实时信息风格、犀利观点、头脑风暴", kind: "openai", baseUrl: "https://api.x.ai/v1", model: "grok-3-mini" },
  { slug: "copilot", name: "Copilot 预留层", floor: 10, color: "#fb923c", specialty: "Copilot 无公开聊天 API，此层可改名并接入任意 OpenAI 兼容接口", kind: "openai", baseUrl: "", model: "" },
  { slug: "Muse", name: "Muse", floor: 11, color: "#f5c451", specialty: "秘书本部：拆解分配、汇总整合、审核把关，也亲自接活", kind: "builtin", baseUrl: "", model: "Muse 内置" },
];

async function ensureProviders(ctx: Ctx): Promise<Provider[]> {
  const db = ctx.db<typeof schema>();
  const existing = await db.select().from(schema.providers).orderBy(asc(schema.providers.floor));
  if (existing.length > 0) return existing;
  await db.insert(schema.providers).values(PRESETS.map((p) => ({ ...p, apiKey: "", enabled: 1 })));
  return db.select().from(schema.providers).orderBy(asc(schema.providers.floor));
}

// 执行模式：builtin=Muse 内置推理；real=已配置 API 的真实调用；
// mock=未配置 API 的模拟模式（先把全流程跑通，配好 Key 后自动切真实调用）。
function providerMode(p: Provider): "builtin" | "real" | "mock" {
  if (p.kind === "builtin") return "builtin";
  return p.apiKey.trim() !== "" && p.baseUrl.trim() !== "" && p.model.trim() !== "" ? "real" : "mock";
}

function isAvailable(p: Provider): boolean {
  return p.enabled === 1;
}

function maskKey(key: string): string {
  const k = key.trim();
  if (!k) return "";
  if (k.length <= 8) return "••••";
  return `${k.slice(0, 4)}••••${k.slice(-4)}`;
}

function publicProvider(p: Provider) {
  return {
    id: p.id, slug: p.slug, name: p.name, floor: p.floor, color: p.color,
    specialty: p.specialty, kind: p.kind, baseUrl: p.baseUrl, model: p.model,
    enabled: p.enabled === 1, hasKey: p.apiKey.trim() !== "", keyMask: maskKey(p.apiKey),
    available: isAvailable(p), mode: providerMode(p),
  };
}

function publicProject(p: Project) {
  return {
    id: p.id, title: p.title, brief: p.brief, status: p.status,
    planNote: p.planNote, finalReport: p.finalReport,
    reviewNote: p.reviewNote, reviewVerdict: p.reviewVerdict,
    autoEnabled: p.autoEnabled === 1, autoRound: p.autoRound,
    autoStage: p.autoStage, autoNote: p.autoNote,
    createdAt: p.createdAt.toISOString(), updatedAt: p.updatedAt.toISOString(),
    deliveredAt: p.deliveredAt ? p.deliveredAt.toISOString() : null,
  };
}

function publicTask(t: Task) {
  return {
    id: t.id, projectId: t.projectId, providerId: t.providerId, title: t.title,
    instruction: t.instruction, status: t.status, mode: t.mode, result: t.result, error: t.error,
    sortOrder: t.sortOrder,
    startedAt: t.startedAt ? t.startedAt.toISOString() : null,
    finishedAt: t.finishedAt ? t.finishedAt.toISOString() : null,
  };
}

async function logEvent(ctx: Ctx, kind: string, message: string, projectId?: number, providerId?: number) {
  const db = ctx.db<typeof schema>();
  await db.insert(schema.events).values({ kind, message, projectId: projectId ?? null, providerId: providerId ?? null });
}

// 只有老板本人（已验证的 owner 身份）可以改配置、动用 API Key 或增删项目任务；
// 无已验证身份的访客一律拒绝，防止改接口地址盗用已保存的 Key。
function requireOwner(ctx: Ctx) {
  if (ctx.viewer?.isOwner !== true) {
    throw new Error("只有老板本人可以进行此操作。");
  }
}

const providerOut = z.object({
  id: z.number(), slug: z.string(), name: z.string(), floor: z.number(), color: z.string(),
  specialty: z.string(), kind: z.enum(["builtin", "openai"]), baseUrl: z.string(), model: z.string(),
  enabled: z.boolean(), hasKey: z.boolean(), keyMask: z.string(), available: z.boolean(),
  mode: z.enum(["builtin", "real", "mock"]),
});
const projectOut = z.object({
  id: z.number(), title: z.string(), brief: z.string(),
  status: z.enum(["draft", "assigned", "working", "integrating", "reviewing", "delivered"]),
  planNote: z.string(), finalReport: z.string(), reviewNote: z.string(), reviewVerdict: z.string(),
  autoEnabled: z.boolean(), autoRound: z.number(), autoStage: z.string(), autoNote: z.string(),
  createdAt: z.string(), updatedAt: z.string(), deliveredAt: z.string().nullable(),
});
const taskOut = z.object({
  id: z.number(), projectId: z.number(), providerId: z.number(), title: z.string(),
  instruction: z.string(), status: z.enum(["pending", "running", "done", "failed"]), mode: z.string(),
  result: z.string(), error: z.string(), sortOrder: z.number(),
  startedAt: z.string().nullable(), finishedAt: z.string().nullable(),
});
const eventOut = z.object({
  id: z.number(), projectId: z.number().nullable(), providerId: z.number().nullable(),
  kind: z.string(), message: z.string(), createdAt: z.string(),
});
const okOut = z.object({ ok: z.boolean(), message: z.string() });

async function callOpenAiCompatible(p: Provider, system: string, user: string, timeoutMs = 90_000): Promise<string> {
  const base = p.baseUrl.replace(/\/+$/, "");
  const url = base.endsWith("/chat/completions") ? base : `${base}/chat/completions`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${p.apiKey.trim()}` },
      body: JSON.stringify({
        model: p.model.trim(),
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        temperature: 0.7,
      }),
    });
    const text = await res.text();
    let data: unknown = null;
    try { data = JSON.parse(text); } catch { /* 非 JSON 响应按原文报错 */ }
    if (!res.ok) {
      const msg = extractError(data) || text.slice(0, 300) || `HTTP ${res.status}`;
      throw new Error(`${p.name} 接口返回 ${res.status}：${msg}`);
    }
    const content = extractContent(data);
    if (!content) throw new Error(`${p.name} 接口没有返回内容（模型名可能不对，请在 AI 接入里核对）。`);
    return content;
  } finally {
    clearTimeout(timer);
  }
}

function extractError(data: unknown): string {
  if (data && typeof data === "object") {
    const err = (data as Record<string, unknown>).error;
    if (err && typeof err === "object") {
      const m = (err as Record<string, unknown>).message;
      if (typeof m === "string") return m;
    }
    if (typeof err === "string") return err;
    const m = (data as Record<string, unknown>).message;
    if (typeof m === "string") return m;
  }
  return "";
}

function extractContent(data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const choices = (data as Record<string, unknown>).choices;
  if (!Array.isArray(choices) || choices.length === 0) return "";
  const first = choices[0] as Record<string, unknown> | undefined;
  const message = first?.message as Record<string, unknown> | undefined;
  const content = message?.content;
  return typeof content === "string" ? content.trim() : "";
}

export const Actions = {
  getState: defineAction({
    description: "读取工作台全部状态：各 AI 组（楼层）、项目、子任务与动态日志，API Key 只回掩码。",
    request: z.object({}),
    response: z.object({
      isOwner: z.boolean(),
      providers: z.array(providerOut),
      projects: z.array(projectOut),
      tasks: z.array(taskOut),
      events: z.array(eventOut),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const providers = await ensureProviders(ctx);
      // 非老板（访客）只能参观大楼：不返回项目/任务/报告内容与 API 配置细节。
      if (ctx.viewer?.isOwner !== true) {
        return {
          isOwner: false,
          providers: providers.map((p) => ({
            ...publicProvider(p), baseUrl: "", model: "", hasKey: false, keyMask: "",
          })),
          projects: [], tasks: [], events: [],
        };
      }
      const projects = await db.select().from(schema.projects).orderBy(desc(schema.projects.id)).limit(50);
      const tasks = await db.select().from(schema.tasks).orderBy(asc(schema.tasks.sortOrder), asc(schema.tasks.id)).limit(600);
      const events = await db.select().from(schema.events).orderBy(desc(schema.events.id)).limit(80);
      return {
        isOwner: true,
        providers: providers.map(publicProvider),
        projects: projects.map(publicProject),
        tasks: tasks.map(publicTask),
        events: events.map((e) => ({
          id: e.id, projectId: e.projectId, providerId: e.providerId,
          kind: e.kind, message: e.message, createdAt: e.createdAt.toISOString(),
        })),
      };
    },
  }),

  createProject: defineAction({
    description: "老板发布一个新项目（标题+需求说明），进入待秘书分配状态。",
    request: z.object({
      title: z.string().trim().min(1, "请填写项目标题").max(120),
      brief: z.string().trim().min(1, "请填写项目需求").max(8000),
    }),
    response: z.object({ project: projectOut }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      await ensureProviders(ctx);
      const [row] = await db.insert(schema.projects)
        .values({
          title: args.title, brief: args.brief, status: "draft",
          autoEnabled: 1, autoRound: 0, autoStage: "planning",
          autoNote: "秘书已接单，正在拆解并分配给各 AI 组。",
        }).returning();
      if (!row) throw new Error("项目创建失败，请重试。");
      await logEvent(ctx, "project", `老板发布了项目「${args.title}」，秘书已接单并自动处理，老板只需等待交付。`, row.id);
      ctx.invalidateQueries();
      return { project: publicProject(row) };
    },
  }),

  deleteProject: defineAction({
    description: "删除一个项目及其全部子任务。",
    request: z.object({ projectId: z.number().int().positive() }),
    response: okOut,
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const [proj] = await db.select().from(schema.projects).where(eq(schema.projects.id, args.projectId));
      await db.delete(schema.tasks).where(eq(schema.tasks.projectId, args.projectId));
      await db.delete(schema.projects).where(eq(schema.projects.id, args.projectId));
      if (proj) await logEvent(ctx, "project", `项目「${proj.title}」已删除。`);
      ctx.invalidateQueries();
      return { ok: true, message: "项目已删除。" };
    },
  }),

  secretaryPlan: defineAction({
    description: "秘书把项目拆解成子任务并分配给当前可用的 AI 组（已接入 API 的组 + Muse 内置组）。",
    request: z.object({ projectId: z.number().int().positive() }),
    response: z.object({ message: z.string(), taskCount: z.number() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const providers = await ensureProviders(ctx);
      const [proj] = await db.select().from(schema.projects).where(eq(schema.projects.id, args.projectId));
      if (!proj) throw new Error("项目不存在。");
      const available = providers.filter(isAvailable);
      if (available.length === 0) throw new Error("目前没有可用的 AI 组，请先在「AI 接入」里启用至少一组。");
      const roster = available
        .map((p) => `- slug=${p.slug}，${p.name}（${p.floor}层，${providerMode(p) === "mock" ? "模拟模式" : providerMode(p) === "real" ? "真实 API" : "内置"}）：${p.specialty}`)
        .join("\n");
      const plan = await ctx.inference.complete(
        `你是老板的秘书，负责把项目拆解成子任务并分配给各 AI 组。\n\n项目标题：${proj.title}\n项目需求：\n${proj.brief}\n\n当前可用的 AI 组（只能分配给这些组，providerSlug 必须从中选）：\n${roster}\n\n要求：\n1. 拆成 2 到 6 个可独立完成、合起来能完整交付的子任务；需求很简单时 2 个即可，不要硬凑。\n2. 按各组擅长领域分配，尽量让不同组各展所长；真实 API 与内置组优先，模拟模式的组也可以分配（先跑通流程）。\n3. 每个子任务的 instruction 要写清：要做什么、产出什么格式、注意什么，让接活的 AI 不用追问就能直接开工，并注明这是整个项目的一部分。\n4. planNote 用一两句话向老板说明分配思路。\n全部用简体中文。`,
        {
          schema: z.object({
            planNote: z.string().describe("秘书向老板说明的分配思路，一两句话"),
            tasks: z.array(z.object({
              title: z.string().describe("子任务标题，简短"),
              instruction: z.string().describe("给接活 AI 的完整指令"),
              providerSlug: z.string().describe("指派的 AI 组 slug"),
            })).min(1).max(8),
          }),
          timeout_secs: 180,
        },
      );
      const bySlug = new Map(available.map((p) => [p.slug, p]));
      const fallback = available.find((p) => p.kind === "builtin") ?? available[0];
      if (!fallback) throw new Error("没有可用的 AI 组。");
      await db.delete(schema.tasks).where(eq(schema.tasks.projectId, proj.id));
      const rows = plan.tasks.map((t, i) => ({
        projectId: proj.id,
        providerId: (bySlug.get(t.providerSlug) ?? fallback).id,
        title: t.title.slice(0, 120),
        instruction: t.instruction,
        status: "pending" as const,
        sortOrder: i,
      }));
      await db.insert(schema.tasks).values(rows);
      await db.update(schema.projects)
        .set({ status: "assigned", planNote: plan.planNote, finalReport: "", reviewNote: "", reviewVerdict: "", autoStage: "working", autoNote: `已分配 ${rows.length} 个子任务，秘书正在通知各组开工。`, updatedAt: new Date() })
        .where(eq(schema.projects.id, proj.id));
      await logEvent(ctx, "secretary", `秘书已把「${proj.title}」拆成 ${rows.length} 个子任务并分配到各层。`, proj.id);
      ctx.invalidateQueries();
      return { message: plan.planNote, taskCount: rows.length };
    },
  }),

  addTask: defineAction({
    description: "手动给项目添加一个子任务并指定 AI 组。",
    request: z.object({
      projectId: z.number().int().positive(),
      providerId: z.number().int().positive(),
      title: z.string().trim().min(1, "请填写子任务标题").max(120),
      instruction: z.string().trim().min(1, "请填写任务指令").max(6000),
    }),
    response: z.object({ task: taskOut }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.tasks).where(eq(schema.tasks.projectId, args.projectId));
      const [row] = await db.insert(schema.tasks).values({
        projectId: args.projectId, providerId: args.providerId,
        title: args.title, instruction: args.instruction,
        status: "pending", sortOrder: existing.length,
      }).returning();
      if (!row) throw new Error("添加子任务失败。");
      ctx.invalidateQueries();
      return { task: publicTask(row) };
    },
  }),

  updateTask: defineAction({
    description: "修改子任务的标题、指令或指派的 AI 组（已完成的不可改）。",
    request: z.object({
      taskId: z.number().int().positive(),
      providerId: z.number().int().positive().optional(),
      title: z.string().trim().min(1).max(120).optional(),
      instruction: z.string().trim().min(1).max(6000).optional(),
    }),
    response: okOut,
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const [task] = await db.select().from(schema.tasks).where(eq(schema.tasks.id, args.taskId));
      if (!task) throw new Error("子任务不存在。");
      if (task.status === "done" || task.status === "running") throw new Error("已完成或进行中的子任务不能修改。");
      await db.update(schema.tasks).set({
        providerId: args.providerId ?? task.providerId,
        title: args.title ?? task.title,
        instruction: args.instruction ?? task.instruction,
        status: "pending", error: "",
      }).where(eq(schema.tasks.id, task.id));
      ctx.invalidateQueries();
      return { ok: true, message: "子任务已更新。" };
    },
  }),

  deleteTask: defineAction({
    description: "删除一个子任务。",
    request: z.object({ taskId: z.number().int().positive() }),
    response: okOut,
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      await db.delete(schema.tasks).where(eq(schema.tasks.id, args.taskId));
      ctx.invalidateQueries();
      return { ok: true, message: "子任务已删除。" };
    },
  }),

  runTask: defineAction({
    description: "让指派的 AI 组真正执行一个子任务：Muse 组走内置推理，其他组调用其 API，结果存回后台。",
    request: z.object({ taskId: z.number().int().positive() }),
    response: z.object({ task: taskOut }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const [task] = await db.select().from(schema.tasks).where(eq(schema.tasks.id, args.taskId));
      if (!task) throw new Error("子任务不存在。");
      const [proj] = await db.select().from(schema.projects).where(eq(schema.projects.id, task.projectId));
      const [provider] = await db.select().from(schema.providers).where(eq(schema.providers.id, task.providerId));
      if (!proj || !provider) throw new Error("项目或 AI 组不存在。");
      if (!isAvailable(provider)) {
        throw new Error(`${provider.name} 已被停用，请先在「AI 接入」里启用，或把任务改派给其他组。`);
      }
      const mode = providerMode(provider);
      await db.update(schema.tasks)
        .set({ status: "running", mode, error: "", startedAt: new Date(), finishedAt: null })
        .where(eq(schema.tasks.id, task.id));
      await db.update(schema.projects)
        .set({ status: "working", autoStage: "working", autoNote: proj.autoRound > 0 ? `第 ${proj.autoRound} 轮返工进行中，各组正在补全修改。` : "各 AI 组正在完成各自负责的部分。", updatedAt: new Date() })
        .where(eq(schema.projects.id, proj.id));
      await logEvent(ctx, "task", `${provider.floor}层 ${provider.name} 开始处理「${task.title}」${mode === "mock" ? "（模拟模式）" : mode === "real" ? "（真实 API）" : ""}。`, proj.id, provider.id);
      ctx.invalidateQueries();

      const system = `你是 AI 写字楼里 ${provider.name} 组的成员，正在为老板的项目完成你负责的一部分。直接产出成果本身，用简体中文，结构清晰，不要寒暄、不要复述任务。`;
      const user = `项目：${proj.title}\n项目整体需求：\n${proj.brief}\n\n你负责的子任务：${task.title}\n具体指令：\n${task.instruction}\n\n请直接交付这一部分的完整成果。`;
      try {
        const result = mode === "real"
          ? await callOpenAiCompatible(provider, system, user)
          : await ctx.inference.complete(
              mode === "mock"
                ? `${system}\n\n注意：${provider.name} 组尚未配置真实 API，你现在以模拟模式代演该组完成这份子任务，产出要像该组真实交付的成果一样完整可用。\n\n${user}`
                : `${system}\n\n${user}`,
              { schema: z.string(), timeout_secs: 300 },
            );
        const [done] = await db.update(schema.tasks)
          .set({ status: "done", result: result.trim(), error: "", finishedAt: new Date() })
          .where(eq(schema.tasks.id, task.id)).returning();
        await logEvent(ctx, "task", `${provider.floor}层 ${provider.name} 完成「${task.title}」，成果已交回秘书台。`, proj.id, provider.id);
        ctx.invalidateQueries();
        if (!done) throw new Error("任务结果保存失败。");
        return { task: publicTask(done) };
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        const [failed] = await db.update(schema.tasks)
          .set({ status: "failed", error: message.slice(0, 800), finishedAt: new Date() })
          .where(eq(schema.tasks.id, task.id)).returning();
        await logEvent(ctx, "task", `${provider.floor}层 ${provider.name} 处理「${task.title}」失败：${message.slice(0, 120)}`, proj.id, provider.id);
        ctx.invalidateQueries();
        if (!failed) throw new Error(message);
        return { task: publicTask(failed) };
      }
    },
  }),

  integrateProject: defineAction({
    description: "秘书把各 AI 组完成的子任务成果汇总整合为一份完整交付报告。",
    request: z.object({
      projectId: z.number().int().positive(),
      extraNote: z.string().trim().max(2000).optional(),
    }),
    response: z.object({ message: z.string() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const [proj] = await db.select().from(schema.projects).where(eq(schema.projects.id, args.projectId));
      if (!proj) throw new Error("项目不存在。");
      const tasks = await db.select().from(schema.tasks)
        .where(eq(schema.tasks.projectId, proj.id)).orderBy(asc(schema.tasks.sortOrder), asc(schema.tasks.id));
      const done = tasks.filter((t) => t.status === "done" && t.result.trim() !== "");
      if (done.length === 0) throw new Error("还没有任何子任务完成，先让各 AI 组开工。");
      const providers = await ensureProviders(ctx);
      const nameOf = (id: number) => providers.find((p) => p.id === id)?.name ?? "AI 组";
      const parts = done.map((t) => `### 子任务「${t.title}」（${nameOf(t.providerId)} 组完成）\n${t.result}`).join("\n\n");
      const missing = tasks.filter((t) => t.status !== "done");
      await db.update(schema.projects).set({ status: "integrating", autoStage: "integrating", autoNote: "各组已交卷，秘书正在汇总整合。", updatedAt: new Date() }).where(eq(schema.projects.id, proj.id));
      ctx.invalidateQueries();
      const report = await ctx.inference.complete(
        `你是老板的秘书。各 AI 组已经完成各自负责的部分，现在请你把成果汇总整合为一份可以直接交付老板的完整报告。\n\n项目标题：${proj.title}\n老板的原始需求：\n${proj.brief}\n${args.extraNote ? `\n老板/秘书的补充要求：${args.extraNote}\n` : ""}\n各组提交的成果：\n\n${parts}\n\n整合要求：\n1. 不是简单拼接：去重、消除矛盾、统一口径与文风，补齐衔接，让报告读起来像一个人写完的完整作品。\n2. 用 Markdown 排版：标题、必要的分节、列表或表格。\n3. 开头用两三句话概括交付了什么、核心结论是什么。\n4. 保留各组成果中的实质内容与数据，不要编造原文没有的事实。若有标题带「返工补全」的子任务，它是针对上一版审核意见的修正，与先前成果冲突时一律以返工补全为准，并把修正融入正文，不要单独罗列返工过程。${missing.length ? `\n5. 注意：还有 ${missing.length} 个子任务未完成（${missing.map((t) => t.title).join("、")}），在报告末尾单独注明缺口。` : ""}\n全部用简体中文，直接输出报告正文。`,
        { schema: z.string(), timeout_secs: 300 },
      );
      await db.update(schema.projects)
        .set({ status: "reviewing", finalReport: report.trim(), reviewNote: "", reviewVerdict: "", autoStage: "reviewing", autoNote: "整合报告已完成，秘书正在审核。", updatedAt: new Date() })
        .where(eq(schema.projects.id, proj.id));
      await logEvent(ctx, "secretary", `秘书已汇总 ${done.length} 份成果，整合报告完成，等待审核。`, proj.id);
      ctx.invalidateQueries();
      return { message: "整合报告已生成，请秘书审核后交付老板。" };
    },
  }),

  secretaryReview: defineAction({
    description: "秘书审核整合报告：对照老板原始需求检查完整性与质量，给出通过或需修改的结论。",
    request: z.object({ projectId: z.number().int().positive() }),
    response: z.object({ verdict: z.string(), note: z.string() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const [proj] = await db.select().from(schema.projects).where(eq(schema.projects.id, args.projectId));
      if (!proj) throw new Error("项目不存在。");
      if (!proj.finalReport.trim()) throw new Error("还没有整合报告，先汇总整合。");
      const review = await ctx.inference.complete(
        `你是老板的秘书，正在审核一份即将交付老板的报告。请严格对照老板的原始需求检查：需求是否全部覆盖、有无明显错误或自相矛盾、结构是否清晰、是否有需要老板注意的风险或缺口。\n\n项目标题：${proj.title}\n老板的原始需求：\n${proj.brief}\n\n待审核报告：\n${proj.finalReport}\n\nverdict 只能是 pass（可以交付）或 revise（需要修改）。note 用简体中文写审核意见：先说结论，再列具体问题或亮点，简洁务实。`,
        {
          schema: z.object({
            verdict: z.enum(["pass", "revise"]),
            note: z.string().describe("秘书审核意见，简体中文"),
          }),
          timeout_secs: 240,
        },
      );
      await db.update(schema.projects)
        .set({
          reviewVerdict: review.verdict, reviewNote: review.note,
          autoStage: review.verdict === "pass" ? "delivering" : "reworking",
          autoNote: review.verdict === "pass" ? "秘书审核通过，正在交付老板。" : "秘书审核未通过，正在重新分配补全修改、返工。",
          updatedAt: new Date(),
        })
        .where(eq(schema.projects.id, proj.id));
      await logEvent(ctx, "secretary", `秘书审核「${proj.title}」：${review.verdict === "pass" ? "通过，可交付老板" : "需要修改"}。`, proj.id);
      ctx.invalidateQueries();
      return { verdict: review.verdict, note: review.note };
    },
  }),

  deliverProject: defineAction({
    description: "老板确认接收，项目正式交付并归档。",
    request: z.object({ projectId: z.number().int().positive() }),
    response: okOut,
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const [proj] = await db.select().from(schema.projects).where(eq(schema.projects.id, args.projectId));
      if (!proj) throw new Error("项目不存在。");
      if (!proj.finalReport.trim()) throw new Error("还没有整合报告，不能交付。");
      await db.update(schema.projects)
        .set({ status: "delivered", deliveredAt: new Date(), autoEnabled: 0, autoStage: "done", autoNote: "已交付老板。", updatedAt: new Date() })
        .where(eq(schema.projects.id, proj.id));
      await logEvent(ctx, "project", `「${proj.title}」已交付老板，项目归档。`, proj.id);
      ctx.invalidateQueries();
      return { ok: true, message: "已交付，项目归档。" };
    },
  }),

  reviseProject: defineAction({
    description: "打回修改：项目回到分配状态，可增删子任务、重跑、重新整合。",
    request: z.object({
      projectId: z.number().int().positive(),
      note: z.string().trim().max(2000).optional(),
    }),
    response: okOut,
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const [proj] = await db.select().from(schema.projects).where(eq(schema.projects.id, args.projectId));
      if (!proj) throw new Error("项目不存在。");
      await db.update(schema.projects)
        .set({
          status: "assigned",
          planNote: args.note ? `${proj.planNote}\n修改要求：${args.note}`.trim() : proj.planNote,
          reviewVerdict: "", autoEnabled: 0, autoStage: "paused", autoNote: "已打回，等待老板指示。", updatedAt: new Date(),
        })
        .where(eq(schema.projects.id, proj.id));
      await logEvent(ctx, "project", `「${proj.title}」被打回修改${args.note ? `：${args.note.slice(0, 100)}` : ""}。`, proj.id);
      ctx.invalidateQueries();
      return { ok: true, message: "已打回，可调整子任务后重新开工。" };
    },
  }),


  secretaryRework: defineAction({
    description: "秘书审核未通过时自动重新分配：针对审核意见生成补全修改的返工子任务分给各 AI 组，最多返工 3 轮。",
    request: z.object({ projectId: z.number().int().positive() }),
    response: z.object({ message: z.string(), taskCount: z.number(), round: z.number(), exhausted: z.boolean() }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const providers = await ensureProviders(ctx);
      const [proj] = await db.select().from(schema.projects).where(eq(schema.projects.id, args.projectId));
      if (!proj) throw new Error("项目不存在。");
      if (proj.autoRound >= 3) {
        await db.update(schema.projects)
          .set({ autoStage: "delivering", autoNote: "已返工 3 轮，秘书决定交付当前最佳版本，剩余意见保留在审核记录中。", updatedAt: new Date() })
          .where(eq(schema.projects.id, proj.id));
        await logEvent(ctx, "secretary", `「${proj.title}」已返工 3 轮，秘书决定交付当前最佳版本。`, proj.id);
        ctx.invalidateQueries();
        return { message: "已返工 3 轮，交付当前最佳版本。", taskCount: 0, round: proj.autoRound, exhausted: true };
      }
      const available = providers.filter(isAvailable);
      if (available.length === 0) throw new Error("目前没有可用的 AI 组。");
      const existing = await db.select().from(schema.tasks)
        .where(eq(schema.tasks.projectId, proj.id)).orderBy(asc(schema.tasks.sortOrder), asc(schema.tasks.id));
      const nameOf = (id: number) => providers.find((p) => p.id === id)?.name ?? "AI 组";
      const roster = available
        .map((p) => `- slug=${p.slug}，${p.name}（${p.floor}层）：${p.specialty}`)
        .join("\n");
      const taskList = existing.map((t) => `- 「${t.title}」（${nameOf(t.providerId)}，${t.status}）`).join("\n") || "（无）";
      const round = proj.autoRound + 1;
      const plan = await ctx.inference.complete(
        `你是老板的秘书。你审核了一份整合报告，结论是需要修改。现在请你重新分配返工任务：只针对审核意见指出的问题做补全、修正，不要把整个项目推倒重来。\n\n项目标题：${proj.title}\n老板的原始需求：\n${proj.brief}\n\n秘书审核意见（返工必须逐条解决）：\n${proj.reviewNote || "（无具体意见，请对照原始需求查漏补缺）"}\n\n当前整合报告：\n${proj.finalReport.slice(0, 12000)}\n\n已有子任务：\n${taskList}\n\n当前可用的 AI 组（providerSlug 必须从中选）：\n${roster}\n\n要求：\n1. 生成 1 到 4 个返工子任务，覆盖审核意见的全部问题；问题集中时 1 个即可。\n2. 按各组擅长领域分配，可以换组，也可以交给原来负责的组修正。\n3. 每个 instruction 写清：审核指出了什么问题、要补什么或改什么、产出什么格式，产出应是可直接替换或补入报告的完整段落/章节。\n4. planNote 用一两句话说明本轮返工思路。\n全部用简体中文。`,
        {
          schema: z.object({
            planNote: z.string().describe("秘书说明本轮返工思路，一两句话"),
            tasks: z.array(z.object({
              title: z.string().describe("返工子任务标题，简短"),
              instruction: z.string().describe("给接活 AI 的完整返工指令"),
              providerSlug: z.string().describe("指派的 AI 组 slug"),
            })).min(1).max(6),
          }),
          timeout_secs: 180,
        },
      );
      const bySlug = new Map(available.map((p) => [p.slug, p]));
      const fallback = available.find((p) => p.kind === "builtin") ?? available[0];
      if (!fallback) throw new Error("没有可用的 AI 组。");
      const baseOrder = existing.length;
      const rows = plan.tasks.map((t, i) => ({
        projectId: proj.id,
        providerId: (bySlug.get(t.providerSlug) ?? fallback).id,
        title: `返工补全：${t.title}`.slice(0, 120),
        instruction: t.instruction,
        status: "pending" as const,
        sortOrder: baseOrder + i,
      }));
      await db.insert(schema.tasks).values(rows);
      await db.update(schema.projects)
        .set({
          status: "assigned", autoRound: round, autoStage: "working",
          autoNote: `第 ${round} 轮返工已重新分配 ${rows.length} 个补全任务，各组正在修改。`,
          planNote: `${proj.planNote}\n第 ${round} 轮返工：${plan.planNote}`.trim(),
          reviewVerdict: "", updatedAt: new Date(),
        })
        .where(eq(schema.projects.id, proj.id));
      await logEvent(ctx, "secretary", `秘书审核未通过，已重新分配第 ${round} 轮返工：${rows.length} 个补全修改任务。`, proj.id);
      ctx.invalidateQueries();
      return { message: plan.planNote, taskCount: rows.length, round, exhausted: false };
    },
  }),

  setAuto: defineAction({
    description: "开启或暂停某项目的秘书自动处理（开启后秘书自动走完分配、开工、汇总、审核、返工与交付）。",
    request: z.object({
      projectId: z.number().int().positive(),
      enabled: z.boolean(),
    }),
    response: okOut,
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const [proj] = await db.select().from(schema.projects).where(eq(schema.projects.id, args.projectId));
      if (!proj) throw new Error("项目不存在。");
      if (proj.status === "delivered") return { ok: true, message: "项目已交付。" };
      if (!args.enabled) {
        await db.update(schema.projects)
          .set({ autoEnabled: 0, autoStage: "paused", autoNote: "秘书自动处理已暂停。", updatedAt: new Date() })
          .where(eq(schema.projects.id, proj.id));
        await logEvent(ctx, "secretary", `「${proj.title}」的秘书自动处理已暂停。`, proj.id);
        ctx.invalidateQueries();
        return { ok: true, message: "已暂停，秘书停在当前进度。" };
      }
      const tasks = await db.select().from(schema.tasks).where(eq(schema.tasks.projectId, proj.id));
      const stage = proj.reviewVerdict === "revise" ? "reworking"
        : proj.reviewVerdict === "pass" ? "delivering"
        : proj.finalReport.trim() !== "" && tasks.every((t) => t.status === "done") ? "reviewing"
        : tasks.length > 0 ? "working" : "planning";
      await db.update(schema.projects)
        .set({ autoEnabled: 1, autoStage: stage, autoNote: "秘书已接手，正在自动处理。", updatedAt: new Date() })
        .where(eq(schema.projects.id, proj.id));
      await logEvent(ctx, "secretary", `秘书接手「${proj.title}」，自动处理到交付为止。`, proj.id);
      ctx.invalidateQueries();
      return { ok: true, message: "秘书已接手，老板只需等待交付。" };
    },
  }),

  updateProvider: defineAction({
    description: "配置某个 AI 组的 API 接入：名称、擅长领域、接口地址、模型名、API Key 与启用状态（仅老板）。",
    request: z.object({
      providerId: z.number().int().positive(),
      name: z.string().trim().min(1).max(40).optional(),
      specialty: z.string().trim().max(200).optional(),
      baseUrl: z.string().trim().max(300).optional(),
      model: z.string().trim().max(120).optional(),
      apiKey: z.string().trim().max(500).optional(),
      clearKey: z.boolean().optional(),
      enabled: z.boolean().optional(),
    }),
    response: z.object({ provider: providerOut }),
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const [p] = await db.select().from(schema.providers).where(eq(schema.providers.id, args.providerId));
      if (!p) throw new Error("AI 组不存在。");
      const nextBaseUrl = p.kind === "builtin" ? p.baseUrl : (args.baseUrl ?? p.baseUrl);
      const originOf = (u: string) => { try { return new URL(u).origin; } catch { return u; } };
      const originChanged = originOf(nextBaseUrl) !== originOf(p.baseUrl);
      const [row] = await db.update(schema.providers).set({
        name: args.name ?? p.name,
        specialty: args.specialty ?? p.specialty,
        baseUrl: nextBaseUrl,
        model: p.kind === "builtin" ? p.model : (args.model ?? p.model),
        // 接口域名变更且未提供新 Key 时清除旧 Key，绝不把旧 Key 发往新地址
        apiKey: args.clearKey ? "" : (args.apiKey !== undefined && args.apiKey !== "" ? args.apiKey : (originChanged ? "" : p.apiKey)),
        enabled: args.enabled === undefined ? p.enabled : (args.enabled ? 1 : 0),
      }).where(eq(schema.providers.id, p.id)).returning();
      if (!row) throw new Error("保存失败。");
      await logEvent(ctx, "provider", `${row.floor}层 ${row.name} 的接入配置已更新，当前为${providerMode(row) === "real" ? "真实 API" : providerMode(row) === "mock" ? "模拟模式" : "内置"}。`, undefined, row.id);
      ctx.invalidateQueries();
      return { provider: publicProvider(row) };
    },
  }),

  testProvider: defineAction({
    description: "测试某个 AI 组的 API 是否连通（发送一条极短请求，仅老板）。",
    request: z.object({ providerId: z.number().int().positive() }),
    response: okOut,
    async handler(ctx, args) {
      requireOwner(ctx);
      const db = ctx.db<typeof schema>();
      const [p] = await db.select().from(schema.providers).where(eq(schema.providers.id, args.providerId));
      if (!p) throw new Error("AI 组不存在。");
      if (p.kind === "builtin") return { ok: true, message: "Muse 内置组已就绪，无需 Key。" };
      if (!p.apiKey.trim() || !p.baseUrl.trim() || !p.model.trim()) {
        return { ok: true, message: `${p.name} 尚未配置 API，当前为模拟模式，可正常接活跑通流程；填好接口地址、模型名和 API Key 后自动切换为真实调用。` };
      }
      try {
        const reply = await callOpenAiCompatible(p, "你是一个连通性测试助手。", "只回复两个字：就绪", 45_000);
        await logEvent(ctx, "provider", `${p.floor}层 ${p.name} API 连通测试成功。`, undefined, p.id);
        ctx.invalidateQueries();
        return { ok: true, message: `连通成功，${p.name} 回复：「${reply.slice(0, 40)}」` };
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        return { ok: false, message: `连通失败：${message.slice(0, 300)}` };
      }
    },
  }),

  downloadSourcePackage: defineAction({
    description: "返回完整源码包的全部文件（前端、后端、数据库结构、部署说明 README），供老板打包下载为 ZIP；仅老板本人，包内不含数据库与 API Key。",
    request: z.object({}),
    response: z.object({
      files: z.array(z.object({ path: z.string(), content: z.string() })),
      fileCount: z.number(),
      totalBytes: z.number(),
    }),
    async handler(ctx) {
      requireOwner(ctx);
      // 快照内嵌了除 sourceSnapshot.ts 外的全部源码；该文件按生成格式重建，
      // 保证下载包与当前源码完整一致、解压后可原样构建。
      const snapshotFile =
        "// 内嵌源码快照：供「完整源码包」打包下载使用，由构建时生成，勿手改。\n" +
        "// 快照包含除本文件外的全部源码文件；本文件在打包时由服务端按相同格式重建，\n" +
        "// 因此下载的源码包与当前工作台源码完整一致。包内不含数据库与 API Key。\n" +
        `export const SOURCE_FILES: Record<string, string> = ${JSON.stringify(SOURCE_FILES, null, 2)};\n`;
      const files = [
        ...Object.entries(SOURCE_FILES).map(([path, content]) => ({ path, content })),
        { path: "server/src/sourceSnapshot.ts", content: snapshotFile },
      ].sort((a, b) => a.path.localeCompare(b.path));
      const encoder = new TextEncoder();
      return {
        files,
        fileCount: files.length,
        totalBytes: files.reduce((sum, f) => sum + encoder.encode(f.content).length, 0),
      };
    },
  }),
} satisfies ActionsModule;
