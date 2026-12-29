// AI 写字楼工作台 schema：AI 组（楼层）、项目、子任务、动态日志。
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const providers = sqliteTable("providers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  slug: text("slug").notNull(),
  name: text("name").notNull(),
  floor: integer("floor").notNull(),
  color: text("color").notNull(),
  specialty: text("specialty").notNull().default(""),
  // builtin = Muse 内置（ctx.inference）；openai = OpenAI 兼容 API
  kind: text("kind", { enum: ["builtin", "openai"] }).notNull().default("openai"),
  baseUrl: text("base_url").notNull().default(""),
  model: text("model").notNull().default(""),
  apiKey: text("api_key").notNull().default(""),
  enabled: integer("enabled").notNull().default(1),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const projects = sqliteTable("projects", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  brief: text("brief").notNull(),
  status: text("status", {
    enum: ["draft", "assigned", "working", "integrating", "reviewing", "delivered"],
  }).notNull().default("draft"),
  planNote: text("plan_note").notNull().default(""),
  finalReport: text("final_report").notNull().default(""),
  reviewNote: text("review_note").notNull().default(""),
  reviewVerdict: text("review_verdict").notNull().default(""),
  // 秘书自动流水线：老板发布后自动分配→开工→汇总→审核→返工→交付
  autoEnabled: integer("auto_enabled").notNull().default(0),
  autoRound: integer("auto_round").notNull().default(0),
  autoStage: text("auto_stage").notNull().default(""),
  autoNote: text("auto_note").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  deliveredAt: integer("delivered_at", { mode: "timestamp_ms" }),
});

export const tasks = sqliteTable("tasks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull(),
  providerId: integer("provider_id").notNull(),
  title: text("title").notNull(),
  instruction: text("instruction").notNull(),
  status: text("status", { enum: ["pending", "running", "done", "failed"] })
    .notNull().default("pending"),
  // 执行方式：builtin=Muse 内置，real=真实 API，mock=模拟模式（未配置 API 时）
  mode: text("mode").notNull().default(""),
  result: text("result").notNull().default(""),
  error: text("error").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  startedAt: integer("started_at", { mode: "timestamp_ms" }),
  finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
});

export const events = sqliteTable("events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id"),
  providerId: integer("provider_id"),
  kind: text("kind").notNull(),
  message: text("message").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
