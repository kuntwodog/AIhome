// 项目打包下载：把项目（或整个工作台）打包成 ZIP 在浏览器本地生成并下载。
// ZIP 使用 store（不压缩）格式手写生成，无需额外依赖；内容为文本，体积可接受。
// 安全：导出的部门配置只含名称/接口地址/模型名，绝不包含 API Key。

export interface PackageProvider {
  id: number; slug: string; name: string; floor: number; specialty: string;
  kind: string; baseUrl: string; model: string; enabled: boolean; mode: string;
}
export interface PackageProject {
  id: number; title: string; brief: string; status: string;
  planNote: string; finalReport: string; reviewNote: string; reviewVerdict: string;
  autoRound: number; createdAt: string; deliveredAt: string | null;
}
export interface PackageTask {
  id: number; projectId: number; providerId: number; title: string;
  instruction: string; status: string; mode: string; result: string; error: string;
  finishedAt: string | null;
}
export interface PackageEvent {
  id: number; message: string; createdAt: string;
}

const PROJECT_STATUS: Record<string, string> = {
  draft: "秘书拆解中", assigned: "秘书已分配", working: "各组工作中",
  integrating: "秘书汇总中", reviewing: "秘书审核中", delivered: "已交付",
};
const TASK_STATUS: Record<string, string> = {
  pending: "待开工", running: "工作中", done: "已完成", failed: "失败",
};
const MODE_LABEL: Record<string, string> = {
  real: "真实 API", builtin: "Muse 内置", mock: "模拟模式",
};

function safeName(name: string, fallback: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  return cleaned || fallback;
}

function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function fmt(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

interface ZipFile { path: string; content: string }

function projectFiles(
  project: PackageProject,
  tasks: PackageTask[],
  providers: PackageProvider[],
  prefix: string,
): ZipFile[] {
  const providerOf = (id: number) => providers.find((p) => p.id === id);
  const done = tasks.filter((t) => t.status === "done").length;
  const files: ZipFile[] = [];

  files.push({
    path: `${prefix}README.md`,
    content: [
      `# ${project.title}`,
      "",
      `- 状态：${PROJECT_STATUS[project.status] ?? project.status}`,
      `- 发布时间：${fmt(project.createdAt)}`,
      `- 交付时间：${fmt(project.deliveredAt)}`,
      `- 子任务：${done}/${tasks.length} 完成${project.autoRound > 0 ? `，秘书返工 ${project.autoRound} 轮` : ""}`,
      "",
      "## 压缩包内容",
      "",
      "- `01-项目需求.md`：老板发布的原始需求",
      "- `02-秘书分配.md`：秘书的分配思路与子任务清单",
      "- `03-子任务成果/`：各 AI 组完成的子任务成果（每组一份）",
      "- `04-秘书审核.md`：秘书审核意见",
      "- `05-整合交付报告.md`：汇总整合后的最终报告",
      "- `project.json`：结构化数据，可导入其他工具",
      "",
      "> 本包由 AI 别墅工作台导出，不包含任何 API Key。",
      "",
    ].join("\n"),
  });

  files.push({
    path: `${prefix}01-项目需求.md`,
    content: `# 项目需求：${project.title}\n\n${project.brief}\n`,
  });

  files.push({
    path: `${prefix}02-秘书分配.md`,
    content: [
      `# 秘书分配：${project.title}`,
      "",
      project.planNote ? `## 分配思路\n\n${project.planNote}\n` : "秘书尚未完成拆解分配。\n",
      "## 子任务清单",
      "",
      ...(tasks.length === 0
        ? ["（暂无子任务）"]
        : tasks.map((t, i) => {
            const p = providerOf(t.providerId);
            return `${i + 1}. **${t.title}** — ${p ? `${p.name} 组` : "AI 组"} · ${TASK_STATUS[t.status] ?? t.status}${t.mode ? ` · ${MODE_LABEL[t.mode] ?? t.mode}` : ""}`;
          })),
      "",
    ].join("\n"),
  });

  tasks.forEach((t, i) => {
    const p = providerOf(t.providerId);
    files.push({
      path: `${prefix}03-子任务成果/${String(i + 1).padStart(2, "0")}-${safeName(t.title, "子任务")}.md`,
      content: [
        `# ${t.title}`,
        "",
        `- 负责部门：${p ? `${p.name} 组` : "AI 组"}`,
        `- 状态：${TASK_STATUS[t.status] ?? t.status}${t.mode ? `（${MODE_LABEL[t.mode] ?? t.mode}）` : ""}`,
        `- 完成时间：${fmt(t.finishedAt)}`,
        "",
        "## 任务指令",
        "",
        t.instruction,
        "",
        "## 成果",
        "",
        t.result.trim() ? t.result : t.error ? `执行失败：${t.error}` : "（尚未产出成果）",
        "",
      ].join("\n"),
    });
  });

  files.push({
    path: `${prefix}04-秘书审核.md`,
    content: project.reviewNote.trim()
      ? `# 秘书审核意见\n\n结论：${project.reviewVerdict === "pass" ? "通过，已交付" : "需要修改（已自动返工）"}\n\n${project.reviewNote}\n`
      : "# 秘书审核意见\n\n秘书尚未审核。\n",
  });

  files.push({
    path: `${prefix}05-整合交付报告.md`,
    content: project.finalReport.trim()
      ? `# ${project.title}\n\n${project.finalReport}\n`
      : `# ${project.title}\n\n整合交付报告尚未生成，秘书处理完成后重新打包即可包含最新报告。\n`,
  });

  const involvedIds = new Set(tasks.map((t) => t.providerId));
  files.push({
    path: `${prefix}project.json`,
    content: JSON.stringify({
      exportedAt: new Date().toISOString(),
      project,
      tasks: tasks.map((t) => ({ ...t, providerName: providerOf(t.providerId)?.name ?? null })),
      providers: providers
        .filter((p) => involvedIds.has(p.id))
        .map((p) => ({
          id: p.id, slug: p.slug, name: p.name, floor: p.floor, specialty: p.specialty,
          kind: p.kind, baseUrl: p.baseUrl, model: p.model, enabled: p.enabled, mode: p.mode,
        })),
    }, null, 2),
  });

  return files;
}

/* ===== 最小 ZIP（store）生成 ===== */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = (CRC_TABLE[(crc ^ (bytes[i] ?? 0)) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function createZipBlob(files: ZipFile[]): Blob {
  const encoder = new TextEncoder();
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
  const dosDate = ((Math.max(0, now.getFullYear() - 1980)) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();

  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.path);
    const data = encoder.encode(file.content);
    const crc = crc32(data);

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true); // version needed
    local.setUint16(6, 0x0800, true); // UTF-8 filename flag
    local.setUint16(8, 0, true); // store
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true);
    local.setUint16(28, 0, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, data);

    const dir = new DataView(new ArrayBuffer(46));
    dir.setUint32(0, 0x02014b50, true);
    dir.setUint16(4, 20, true); // version made by
    dir.setUint16(6, 20, true);
    dir.setUint16(8, 0x0800, true);
    dir.setUint16(10, 0, true);
    dir.setUint16(12, dosTime, true);
    dir.setUint16(14, dosDate, true);
    dir.setUint32(16, crc, true);
    dir.setUint32(20, data.length, true);
    dir.setUint32(24, data.length, true);
    dir.setUint16(28, nameBytes.length, true);
    dir.setUint32(42, offset, true);
    central.push(new Uint8Array(dir.buffer), nameBytes);

    offset += 30 + nameBytes.length + data.length;
  }

  const centralSize = central.reduce((sum, c) => sum + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);

  return new Blob([...chunks, ...central, new Uint8Array(end.buffer)] as BlobPart[], {
    type: "application/zip",
  });
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** 打包下载单个项目：需求、分配、各组成果、审核、报告与结构化数据。 */
export function downloadProjectPackage(
  project: PackageProject,
  tasks: PackageTask[],
  providers: PackageProvider[],
): string {
  const root = safeName(project.title, "项目");
  const files = projectFiles(project, tasks, providers, `${root}/`);
  const filename = `${root}-${stamp()}.zip`;
  triggerDownload(createZipBlob(files), filename);
  return filename;
}

/** 打包下载完整源码包：前端、后端、数据库结构与部署说明 README（服务端内嵌快照，仅老板可取）。 */
export function downloadSourcePackage(files: Array<{ path: string; content: string }>): string {
  const root = "ai-xie-zi-lou-gong-zuo-tai-source";
  const zipFiles = files.map((f) => ({ path: `${root}/${f.path}`, content: f.content }));
  const filename = `AI别墅工作台-完整源码包-${stamp()}.zip`;
  triggerDownload(createZipBlob(zipFiles), filename);
  return filename;
}

/** 打包下载整个工作台：全部项目 + 部门配置清单（不含 Key）+ 动态记录。 */
export function downloadWorkspacePackage(
  projects: PackageProject[],
  tasks: PackageTask[],
  providers: PackageProvider[],
  events: PackageEvent[],
): string {
  const files: ZipFile[] = [];
  files.push({
    path: "README.md",
    content: [
      "# AI 别墅工作台 · 全部项目打包",
      "",
      `- 导出时间：${fmt(new Date().toISOString())}`,
      `- 项目数量：${projects.length}`,
      `- AI 部门：${providers.length} 个`,
      "",
      "每个项目一个文件夹，内含需求、秘书分配、各组子任务成果、审核意见、整合交付报告与 project.json。",
      "`部门配置清单.md` 记录各 AI 组的接口地址与模型名（不包含 API Key，换设备后需重新填写 Key）。",
      "`动态记录.md` 是秘书处理全过程的日志。",
      "",
    ].join("\n"),
  });
  files.push({
    path: "部门配置清单.md",
    content: [
      "# 各 AI 组接入配置（不含 API Key）",
      "",
      ...providers.map((p) =>
        `- **${p.name}**（${MODE_LABEL[p.mode] ?? p.mode}${p.enabled ? "" : "，已停用"}）：${p.specialty}` +
        (p.kind === "builtin" ? "；Muse 内置，无需 Key" : `；接口 ${p.baseUrl || "未填"}；模型 ${p.model || "未填"}`)),
      "",
    ].join("\n"),
  });
  files.push({
    path: "动态记录.md",
    content: [
      "# 动态记录",
      "",
      ...(events.length === 0 ? ["（暂无记录）"] : events.map((e) => `- ${fmt(e.createdAt)} ${e.message}`)),
      "",
    ].join("\n"),
  });
  projects.forEach((project, i) => {
    const folder = `${String(i + 1).padStart(2, "0")}-${safeName(project.title, "项目")}/`;
    files.push(...projectFiles(project, tasks.filter((t) => t.projectId === project.id), providers, folder));
  });
  const filename = `AI别墅工作台-全部项目-${stamp()}.zip`;
  triggerDownload(createZipBlob(files), filename);
  return filename;
}
