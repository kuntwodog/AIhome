import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2, ClipboardList, Crown, Download, Copy, Check, Moon, Sun, RotateCw,
  Scan, Play, Pause, Loader2, Sparkles, FileCheck2, Send, Trash2, Package, Archive, Code2,
  PlugZap, FlaskConical, Cpu, History, ChevronDown, ChevronUp, X, AlertTriangle,
} from "lucide-react";
import { api, type ApiResponse } from "./api";
import { Building3D, type FloorStatus } from "./Building3D";
import { downloadProjectPackage, downloadSourcePackage, downloadWorkspacePackage } from "./packageDownload";
import { Avatar, charFor } from "./characters";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";

const FIELDS = actionFields<typeof Actions>();
type State = ApiResponse<typeof api, "getState">;
type Provider = State["providers"][number];
type Project = State["projects"][number];
type Task = State["tasks"][number];

const PROJECT_STATUS: Record<Project["status"], string> = {
  draft: "秘书拆解中",
  assigned: "秘书已分配",
  working: "各组工作中",
  integrating: "秘书汇总中",
  reviewing: "秘书审核中",
  delivered: "已交付",
};

/** 别墅房间布局：按部门顺序，1F 四间、2F 四间、3F 两间（Muse 秘书办公室紧挨老板办公室）。 */
export function villaFloorMap(providers: Provider[]): Record<number, number> {
  const sorted = [...providers].sort((a, b) => a.floor - b.floor);
  const map: Record<number, number> = {};
  sorted.forEach((p, i) => { map[p.id] = i < 4 ? 1 : i < 8 ? 2 : 3; });
  return map;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const TASK_STATUS: Record<Task["status"], string> = {
  pending: "待开工", running: "工作中", done: "已完成", failed: "失败",
};

function ModeBadge({ mode }: { mode: Provider["mode"] | string }) {
  if (mode === "real")
    return <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-300"><PlugZap size={12} />真实 API</span>;
  if (mode === "builtin")
    return <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 px-2 py-0.5 text-xs font-medium text-amber-300"><Cpu size={12} />Muse 内置</span>;
  if (mode === "mock")
    return <span className="inline-flex items-center gap-1 rounded-full bg-orange-400/15 px-2 py-0.5 text-xs font-medium text-orange-300"><FlaskConical size={12} />模拟模式</span>;
  return null;
}

function fmtTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** 轻量 Markdown 渲染：标题、列表、粗体、代码块、引用。 */
function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const lines = text.split("\n");
  let i = 0;
  let key = 0;
  const inline = (s: string): ReactNode[] =>
    s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, j) => {
      if (part.startsWith("**") && part.endsWith("**")) return <strong key={j} className="font-semibold text-[var(--text)]">{part.slice(2, -2)}</strong>;
      if (part.startsWith("`") && part.endsWith("`")) return <code key={j} className="rounded bg-white/10 px-1 font-mono text-[0.85em]">{part.slice(1, -1)}</code>;
      return part;
    });
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (line.startsWith("```")) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !(lines[i] ?? "").startsWith("```")) { buf.push(lines[i] ?? ""); i++; }
      i++;
      blocks.push(<pre key={key++} className="overflow-x-auto rounded-lg bg-black/40 p-3 font-mono text-xs leading-relaxed">{buf.join("\n")}</pre>);
    } else if (/^#{1,6}\s/.test(line)) {
      const level = line.match(/^#+/)?.[0].length ?? 2;
      const content = line.replace(/^#+\s*/, "");
      const cls = level <= 1 ? "text-xl font-bold mt-4" : level === 2 ? "text-lg font-bold mt-4" : "text-base font-semibold mt-3";
      blocks.push(<div key={key++} className={cls}>{inline(content)}</div>);
      i++;
    } else if (/^\s*[-*]\s+/.test(line) || /^\s*\d+[.、]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && (/^\s*[-*]\s+/.test(lines[i] ?? "") || /^\s*\d+[.、]\s+/.test(lines[i] ?? ""))) {
        items.push((lines[i] ?? "").replace(/^\s*(?:[-*]|\d+[.、])\s+/, ""));
        i++;
      }
      blocks.push(
        <ul key={key++} className="list-disc space-y-1 pl-5">
          {items.map((it, j) => <li key={j}>{inline(it)}</li>)}
        </ul>,
      );
    } else if (line.startsWith(">")) {
      blocks.push(<blockquote key={key++} className="border-l-2 border-[var(--accent)] pl-3 text-[var(--dim)]">{inline(line.replace(/^>\s?/, ""))}</blockquote>);
      i++;
    } else if (line.trim() === "---" || line.trim() === "***") {
      blocks.push(<hr key={key++} className="border-[var(--border)]" />);
      i++;
    } else if (line.trim() === "") {
      i++;
    } else {
      const buf = [line];
      i++;
      while (i < lines.length && (lines[i] ?? "").trim() !== "" && !/^#{1,6}\s/.test(lines[i] ?? "") && !/^\s*[-*]\s+/.test(lines[i] ?? "")) {
        buf.push(lines[i] ?? "");
        i++;
      }
      blocks.push(<p key={key++} className="leading-relaxed">{inline(buf.join(" "))}</p>);
    }
  }
  return <div className="space-y-2 text-sm text-slate-200">{blocks}</div>;
}

const inputCls = "w-full rounded-lg border border-[var(--border)] bg-black/25 px-3 py-2 text-sm text-[var(--text)] placeholder:text-slate-500 focus:border-[var(--accent)] focus:outline-none";
const labelCls = "mb-1 block text-xs font-medium text-[var(--dim)]";

export function App() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"projects" | "desk" | "providers" | "events">("projects");
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [selectedRoom, setSelectedRoom] = useState<string | null>(null);
  const [night, setNight] = useState(true);
  const [autoRotate, setAutoRotate] = useState(false);
  const [notice, setNotice] = useState("");
  const autoQueueRef = useRef<number[]>([]);
  const autoProcessingRef = useRef(false);
  const autoCurrentRef = useRef<number | null>(null);
  const exhaustedRef = useRef<Set<string>>(new Set());

  const state = useQuery({
    queryKey: ["state"],
    queryFn: () => api.getState({}),
    refetchInterval: (q) => {
      const d = q.state.data;
      if (!d) return false;
      const busy = d.tasks.some((t) => t.status === "running") ||
        d.projects.some((p) => p.autoEnabled && p.status !== "delivered");
      return busy ? 3000 : false;
    },
  });
  const data = state.data;
  const providers = useMemo(() => data?.providers ?? [], [data]);
  const projects = data?.projects ?? [];
  const tasks = data?.tasks ?? [];
  const project = projects.find((p) => p.id === selectedProjectId) ?? projects[0] ?? null;
  const projectTasks = project ? tasks.filter((t) => t.projectId === project.id) : [];
  const floorMap = useMemo(() => villaFloorMap(providers), [providers]);

  const floorStatus = useMemo(() => {
    const map: Record<number, FloorStatus> = {};
    const relevant = project ? tasks.filter((t) => t.projectId === project.id) : tasks;
    for (const p of providers) {
      const ts = relevant.filter((t) => t.providerId === p.id);
      if (ts.some((t) => t.status === "running")) map[p.id] = "working";
      else if (ts.some((t) => t.status === "failed")) map[p.id] = "failed";
      else if (ts.length > 0 && ts.every((t) => t.status === "done")) map[p.id] = "done";
      else if (ts.some((t) => t.status === "pending")) map[p.id] = "pending";
      else map[p.id] = "idle";
    }
    return map;
  }, [providers, tasks, project]);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });
  const onErr = (e: unknown) => setNotice(e instanceof Error ? e.message : "操作失败，请重试。");

  /* ===== 秘书全自动流水线 =====
     老板只发布：秘书自动拆解分配 → 通知各组开工（失败自动重试，仍失败改派 Muse 组）
     → 汇总整合 → 审核 → 未通过自动重新分配返工补全（最多 3 轮）→ 通过自动交付。
     页面关掉再打开，未交付的自动项目会由秘书接着处理。 */
  const runTaskWithFallback = async (task: Task, provs: Provider[], projectId: number) => {
    const key = `${projectId}:${task.id}`;
    const attempt = async (): Promise<boolean> => {
      try {
        const r = await api.runTask({ taskId: task.id });
        return r.task.status === "done";
      } catch { return false; }
    };
    if (await attempt()) return true;
    if (await attempt()) return true; // 同组自动重试一次
    const current = provs.find((p) => p.id === task.providerId);
    const builtin = provs.find((p) => p.kind === "builtin" && p.enabled);
    if (builtin && current?.kind !== "builtin") {
      try {
        await api.updateTask({ taskId: task.id, providerId: builtin.id });
        setNotice(`「${task.title}」原组多次失败，秘书已改派 Muse 组补上。`);
        if (await attempt()) return true;
        if (await attempt()) return true;
      } catch { /* 落到 exhausted */ }
    }
    exhaustedRef.current.add(key);
    return false;
  };

  const runAutoProject = async (projectId: number) => {
    let failures = 0;
    for (let iter = 0; iter < 80; iter++) {
      let fresh: State;
      try { fresh = await api.getState({}); } catch { await sleep(2000); continue; }
      const proj = fresh.projects.find((p) => p.id === projectId);
      if (!proj || proj.status === "delivered" || !proj.autoEnabled) return;
      const projTasks = fresh.tasks.filter((t) => t.projectId === projectId);
      try {
        if (proj.autoStage === "planning" || projTasks.length === 0) {
          await api.secretaryPlan({ projectId });
        } else if (proj.autoStage === "reworking") {
          const r = await api.secretaryRework({ projectId });
          if (!r.exhausted) setNotice(`秘书审核未通过，已重新分配第 ${r.round} 轮返工补全，老板不用操心。`);
        } else if (proj.autoStage === "delivering") {
          await api.deliverProject({ projectId });
          setNotice(`「${proj.title}」秘书审核通过，已交付老板，报告在秘书台。`);
          invalidate();
          return;
        } else if (proj.autoStage === "reviewing") {
          if (proj.reviewVerdict === "pass") {
            await api.deliverProject({ projectId });
            setNotice(`「${proj.title}」已交付老板，报告在秘书台。`);
            invalidate();
            return;
          } else if (proj.reviewVerdict === "revise") {
            await api.secretaryRework({ projectId });
          } else {
            await api.secretaryReview({ projectId });
          }
        } else if (proj.autoStage === "integrating") {
          await api.integrateProject({ projectId });
        } else {
          // working：跑完所有待办子任务（并发 3 组），然后汇总
          const queue = projTasks.filter(
            (t) => t.status !== "done" && !exhaustedRef.current.has(`${projectId}:${t.id}`),
          );
          if (queue.length === 0) {
            await api.integrateProject({ projectId });
          } else {
            let idx = 0;
            const worker = async () => {
              while (idx < queue.length) {
                const task = queue[idx++];
                if (!task) break;
                await runTaskWithFallback(task, fresh.providers, projectId);
                invalidate();
              }
            };
            await Promise.all([worker(), worker(), worker()]);
          }
        }
        failures = 0;
      } catch (e) {
        failures++;
        if (failures >= 3) {
          setNotice(`秘书处理「${proj.title}」时遇到问题：${e instanceof Error ? e.message : "未知错误"}。可在秘书台点「让秘书继续」重试。`);
          invalidate();
          return;
        }
        await sleep(1800);
      }
      invalidate();
    }
  };

  const processAutoQueue = async () => {
    if (autoProcessingRef.current) return;
    autoProcessingRef.current = true;
    try {
      while (autoQueueRef.current.length > 0) {
        const id = autoQueueRef.current.shift();
        if (id === undefined) break;
        autoCurrentRef.current = id;
        try { await runAutoProject(id); } catch { /* 单个项目失败不堵队列 */ }
        autoCurrentRef.current = null;
      }
    } finally {
      autoProcessingRef.current = false;
    }
  };

  const enqueueAuto = (projectId: number) => {
    if (!autoQueueRef.current.includes(projectId) && autoCurrentRef.current !== projectId) {
      autoQueueRef.current.push(projectId);
    }
    void processAutoQueue();
  };

  // 打开页面即恢复：未交付的自动项目由秘书接着处理
  useEffect(() => {
    if (!data?.isOwner) return;
    for (const p of data.projects) {
      if (p.autoEnabled && p.status !== "delivered") enqueueAuto(p.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const selectedProvider = providers.find((p) => p.slug === selectedRoom) ?? null;

  return (
    <div className="flex h-dvh flex-col bg-[var(--bg)] lg:flex-row">
      {/* ===== 3D 大楼 ===== */}
      <section className="relative h-[44dvh] shrink-0 lg:h-auto lg:flex-1" aria-label="AI 别墅 3D 视图">
        {providers.length > 0 ? (
          <Building3D
            providers={providers}
            floorStatus={floorStatus}
            selectedRoom={selectedRoom}
            onSelectRoom={setSelectedRoom}
            night={night}
            autoRotate={autoRotate}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-[var(--dim)]">
            {state.isPending ? "正在布置别墅…" : "别墅加载失败，请刷新。"}
          </div>
        )}

        {/* 视图控制 */}
        <div className="absolute left-3 top-3 flex gap-2 pt-safe">
          <button type="button" aria-label="全景视图" onClick={() => setSelectedRoom(null)}
            className="flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1.5 text-xs text-white backdrop-blur transition hover:bg-black/75">
            <Scan size={14} />全景
          </button>
          <button type="button" aria-label={night ? "切换到白天" : "切换到夜晚"} onClick={() => setNight(!night)}
            className="flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1.5 text-xs text-white backdrop-blur transition hover:bg-black/75">
            {night ? <Sun size={14} /> : <Moon size={14} />}{night ? "白天" : "夜晚"}
          </button>
          <button type="button" aria-label="自动巡航" aria-pressed={autoRotate} onClick={() => setAutoRotate(!autoRotate)}
            className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs backdrop-blur transition ${autoRotate ? "bg-[var(--accent)] text-[var(--on-accent)]" : "bg-black/55 text-white hover:bg-black/75"}`}>
            <RotateCw size={14} />巡航
          </button>
        </div>

        {/* 房间目录 */}
        <nav aria-label="别墅房间" className="absolute right-2 top-1/2 flex max-h-[88%] -translate-y-1/2 flex-col gap-1 overflow-y-auto rounded-2xl bg-black/45 p-1.5 backdrop-blur">
          <button type="button" aria-label="3层 老板办公室" onClick={() => setSelectedRoom("boss")}
            className={`flex h-9 w-12 flex-col items-center justify-center rounded-xl text-[10px] leading-tight transition ${selectedRoom === "boss" ? "bg-[var(--accent)] font-bold text-[var(--on-accent)]" : "text-amber-300 hover:bg-white/10"}`}>
            <Crown size={13} />老板
          </button>
          {[...providers].sort((a, b) => (floorMap[b.id] ?? 0) - (floorMap[a.id] ?? 0) || b.floor - a.floor).map((p) => {
            const st = floorStatus[p.id] ?? "idle";
            return (
              <button key={p.id} type="button" aria-label={`${floorMap[p.id] ?? ""}层 ${p.name}办公室`}
                onClick={() => setSelectedRoom(p.slug)}
                className={`relative flex h-9 w-12 flex-col items-center justify-center rounded-xl text-[10px] leading-tight transition ${selectedRoom === p.slug ? "bg-white font-bold text-slate-900" : "text-slate-200 hover:bg-white/10"}`}>
                <span className="font-mono text-[11px]">{floorMap[p.id]}F</span>
                <span className="max-w-full truncate px-0.5 text-[9px]">{p.name.replace(" 预留层", "")}</span>
                <span className={`absolute right-1 top-1 h-1.5 w-1.5 rounded-full ${st === "working" ? "animate-pulse bg-amber-400" : st === "done" ? "bg-emerald-400" : st === "failed" ? "bg-red-400" : st === "pending" ? "bg-slate-400" : "bg-slate-600"}`} />
              </button>
            );
          })}
          <button type="button" aria-label="1层 客厅与花园" onClick={() => setSelectedRoom("lobby")}
            className={`flex h-9 w-12 flex-col items-center justify-center rounded-xl text-[10px] leading-tight transition ${selectedRoom === "lobby" ? "bg-white font-bold text-slate-900" : "text-slate-200 hover:bg-white/10"}`}>
            <Building2 size={13} />客厅
          </button>
        </nav>

        {/* 选中房间信息 */}
        {selectedRoom !== null && (
          <div className="absolute bottom-3 left-3 max-w-[78%] rounded-2xl bg-black/60 px-4 py-3 text-white backdrop-blur">
            {selectedRoom === "boss" ? (
              <>
                <div className="flex items-center gap-2 font-semibold"><Crown size={16} className="text-[var(--accent)]" />3F 老板办公室</div>
                <p className="mt-1 text-xs leading-relaxed text-slate-300">别墅顶层最好的位置，带露台。老板只管发布项目，秘书台就在隔壁，其余全部由秘书自动处理到交付。</p>
                <button type="button" onClick={() => setTab("projects")} className="mt-2 rounded-full bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--on-accent)]">发布项目</button>
              </>
            ) : selectedRoom === "lobby" ? (
              <>
                <div className="flex items-center gap-2 font-semibold"><Building2 size={16} />1F 客厅 · 花园泳池</div>
                <p className="mt-1 text-xs text-slate-300">挑高客厅、楼梯与壁炉，落地窗外是花园、泳池和露台。</p>
              </>
            ) : selectedProvider ? (
              <>
                <div className="flex items-center gap-3">
                  <Avatar slug={selectedProvider.slug} size={52} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 font-semibold">
                      {floorMap[selectedProvider.id]}F {selectedProvider.name}办公室
                      <ModeBadge mode={selectedProvider.mode} />
                    </div>
                    <p className="mt-0.5 text-xs text-amber-200/90">{charFor(selectedProvider.slug).trait}</p>
                  </div>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-300">{selectedProvider.specialty}</p>
                <div className="mt-2 flex gap-2">
                  <button type="button" onClick={() => setTab("providers")} className="rounded-full bg-white/15 px-3 py-1.5 text-xs hover:bg-white/25">API 配置</button>
                  <button type="button" onClick={() => setTab("desk")} className="rounded-full bg-white/15 px-3 py-1.5 text-xs hover:bg-white/25">查看任务</button>
                </div>
              </>
            ) : null}
          </div>
        )}
      </section>

      {/* ===== 工作台面板 ===== */}
      <aside className="flex min-h-0 flex-1 flex-col border-t border-[var(--border)] bg-[var(--bg)] lg:w-[500px] lg:flex-none lg:border-l lg:border-t-0">
        <div className="flex shrink-0 gap-1 px-3 pt-3" role="tablist" aria-label="工作台">
          {([
            ["projects", "老板发布", Send],
            ["desk", "秘书台", ClipboardList],
            ["providers", "AI 接入", PlugZap],
            ["events", "动态", History],
          ] as const).map(([key, label, Icon]) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
              className={`flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-xl px-1 py-2.5 text-[13px] font-medium transition min-[520px]:gap-1.5 min-[520px]:px-2 min-[520px]:text-sm ${tab === key ? "bg-[var(--surface2)] text-[var(--text)]" : "text-[var(--dim)] hover:text-[var(--text)]"}`}>
              <Icon size={16} />{label}
            </button>
          ))}
        </div>

        {data && !data.isOwner && (
          <div role="status" className="mx-3 mt-3 rounded-xl bg-amber-400/12 px-3 py-2.5 text-sm text-amber-200">
            访客参观模式：可以逛别墅、看各 AI 部门的办公室；发布项目与配置 API 只有老板本人可以操作。
          </div>
        )}
        {notice && (
          <div role="status" className="mx-3 mt-3 flex items-start gap-2 rounded-xl bg-sky-500/12 px-3 py-2.5 text-sm text-sky-200">
            <Sparkles size={16} className="mt-0.5 shrink-0" />
            <span className="flex-1">{notice}</span>
            <button type="button" aria-label="关闭提示" onClick={() => setNotice("")} className="shrink-0 text-sky-300 hover:text-white"><X size={15} /></button>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-safe-offset-4 pt-3">
          {state.isPending && <p className="py-10 text-center text-sm text-[var(--dim)]">正在打开工作台…</p>}
          {state.isError && <p className="py-10 text-center text-sm text-red-300">后台连接失败，请刷新重试。</p>}
          {data && tab === "projects" && (
            <ProjectsTab
              projects={projects} tasks={tasks} providers={providers}
              events={data.events} isOwner={data.isOwner}
              onCreated={(id) => { setSelectedProjectId(id); setTab("desk"); }}
              onSelect={(id) => { setSelectedProjectId(id); setTab("desk"); }}
              notify={setNotice} invalidate={invalidate} onErr={onErr}
            />
          )}
          {data && tab === "desk" && (
            project ? (
              <DeskTab
                project={project} tasks={projectTasks} providers={providers} floorMap={floorMap}
                notify={setNotice} invalidate={invalidate} onErr={onErr}
                onSelectRoom={setSelectedRoom} onResume={enqueueAuto}
              />
            ) : (
              <div className="py-12 text-center">
                <ClipboardList size={36} className="mx-auto text-[var(--dim)]" />
                <p className="mt-3 text-sm text-[var(--dim)]">还没有项目。老板发布一个，秘书自动处理到交付。</p>
                <button type="button" onClick={() => setTab("projects")} className="mt-4 rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--on-accent)]">去发布项目</button>
              </div>
            )
          )}
          {data && tab === "providers" && (
            <ProvidersTab providers={providers} floorMap={floorMap} notify={setNotice} invalidate={invalidate} onErr={onErr} onSelectRoom={setSelectedRoom} />
          )}
          {data && tab === "events" && (
            <div className="space-y-2">
              {data.events.length === 0 && <p className="py-10 text-center text-sm text-[var(--dim)]">别墅里还很安静，发布第一个项目后这里会记录秘书处理的全过程。</p>}
              {data.events.map((e) => (
                <div key={e.id} className="flex gap-3 rounded-xl bg-[var(--surface)] px-3.5 py-3">
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]" />
                  <div className="min-w-0">
                    <p className="text-sm leading-relaxed">{e.message}</p>
                    <p className="mt-0.5 font-mono text-xs text-[var(--dim)]">{fmtTime(e.createdAt)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

/* ================= 老板发布 ================= */
function ProjectsTab({ projects, tasks, providers, events, isOwner, onCreated, onSelect, notify, invalidate, onErr }: {
  projects: Project[]; tasks: Task[]; providers: Provider[];
  events: State["events"]; isOwner: boolean;
  onCreated: (id: number) => void; onSelect: (id: number) => void;
  notify: (s: string) => void; invalidate: () => void; onErr: (e: unknown) => void;
}) {
  const [title, setTitle] = useState("");
  const [brief, setBrief] = useState("");
  const [formError, setFormError] = useState("");
  const create = useMutation({
    mutationFn: () => api.createProject({ title: title.trim(), brief: brief.trim() }),
    onSuccess: (r) => {
      setTitle(""); setBrief(""); setFormError("");
      notify(`项目「${r.project.title}」已发布，秘书已接手自动处理，老板只需等交付。`);
      invalidate();
      onCreated(r.project.id);
    },
    onError: onErr,
  });
  const sourcePackage = useMutation({
    mutationFn: () => api.downloadSourcePackage({}),
    onSuccess: (r) => {
      const filename = downloadSourcePackage(r.files);
      notify(`完整源码包已打包为 ZIP（${filename}，共 ${r.fileCount} 个文件），正在下载：含前端、后端、数据库结构与部署说明 README，不含 API Key 与项目数据。`);
    },
    onError: onErr,
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteProject({ projectId: id }),
    onSuccess: () => { notify("项目已删除。"); invalidate(); },
    onError: onErr,
  });
  const submit = () => {
    if (!title.trim()) { setFormError("请先给项目起个标题。"); return; }
    if (!brief.trim()) { setFormError("请写清项目需求，秘书才能拆解分配。"); return; }
    create.mutate();
  };
  return (
    <div className="space-y-4">
      <section className="rounded-2xl bg-[var(--surface)] p-4">
        <h2 className="flex items-center gap-2 font-semibold"><Crown size={17} className="text-[var(--accent)]" />老板发布项目</h2>
        <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">老板只管发布：秘书会自动拆解分配、通知各 AI 组开工、汇总整合、审核把关；审核没通过会自动重新分配返工补全，通过后直接交付给您。</p>
        <div className="mt-3 space-y-3">
          <div>
            <label htmlFor="proj-title" className={labelCls}>项目标题</label>
            <input id="proj-title" {...FIELDS.createProject.title} value={title} onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：新品上市推广方案" className={inputCls} />
          </div>
          <div>
            <label htmlFor="proj-brief" className={labelCls}>项目需求</label>
            <textarea id="proj-brief" {...FIELDS.createProject.brief} value={brief} onChange={(e) => setBrief(e.target.value)}
              rows={5} placeholder="目标、背景、要交付什么、有什么要求……写得越清楚，各组干得越准。"
              className={`${inputCls} resize-y`} />
          </div>
          {formError && <p role="alert" className="text-sm text-red-300">{formError}</p>}
          <button type="button" onClick={submit} disabled={create.isPending}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] py-3 font-semibold text-[var(--on-accent)] transition disabled:opacity-50">
            <Send size={16} />{create.isPending ? "发布中…" : "发布，秘书自动处理"}
          </button>
        </div>
      </section>

      {isOwner && (
        <section className="rounded-2xl bg-[var(--surface)] p-4">
          <h2 className="flex items-center gap-2 font-semibold"><Code2 size={17} className="text-[var(--accent)]" />完整源码包</h2>
          <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
            把整个工作台的源码打包下载：前端（client/）、后端（server/）、数据库结构（drizzle/ 迁移与表定义）
            和部署说明 README，一键生成 ZIP。仅老板本人可下载；包内不含 API Key 与项目数据，
            项目资料请用下方每个项目的「打包下载」。
          </p>
          <button type="button" onClick={() => sourcePackage.mutate()} disabled={sourcePackage.isPending}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] py-3 font-semibold text-[var(--on-accent)] transition disabled:opacity-50">
            {sourcePackage.isPending ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
            {sourcePackage.isPending ? "正在打包源码…" : "下载源码 ZIP"}
          </button>
        </section>
      )}

      <section>
        <div className="mb-2 flex items-center justify-between gap-2 px-1">
          <h3 className="text-sm font-semibold text-[var(--dim)]">全部项目（{projects.length}）</h3>
          {isOwner && projects.length > 0 && (
            <button type="button"
              onClick={() => notify(`全部项目已打包为 ZIP（${downloadWorkspacePackage(projects, tasks, providers, events)}），正在下载，内含各项目需求、分配、成果、审核与报告，不含 API Key。`)}
              className="flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--on-accent)] transition hover:opacity-90">
              <Archive size={13} />打包下载全部
            </button>
          )}
        </div>
        {projects.length === 0 && <p className="rounded-2xl bg-[var(--surface)] px-4 py-8 text-center text-sm text-[var(--dim)]">暂无项目，发布第一个吧。</p>}
        <div className="space-y-2">
          {projects.map((p) => {
            const ts = tasks.filter((t) => t.projectId === p.id);
            const done = ts.filter((t) => t.status === "done").length;
            return (
              <div key={p.id} className="rounded-2xl bg-[var(--surface)] p-4">
                <div className="flex items-start justify-between gap-2">
                  <button type="button" onClick={() => onSelect(p.id)} className="min-w-0 flex-1 text-left">
                    <span className="block truncate font-medium">{p.title}</span>
                    <span className="mt-1 block text-xs text-[var(--dim)]">
                      {p.autoEnabled && p.status !== "delivered" ? `秘书自动处理中${p.autoRound > 0 ? ` · 第 ${p.autoRound} 轮返工` : ""}` : PROJECT_STATUS[p.status]}
                      {ts.length > 0 ? ` · 子任务 ${done}/${ts.length} 完成` : ""} · {fmtTime(p.createdAt)}
                    </span>
                  </button>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${p.status === "delivered" ? "bg-emerald-500/15 text-emerald-300" : p.status === "reviewing" ? "bg-amber-400/15 text-amber-300" : "bg-white/8 text-slate-300"}`}>
                    {PROJECT_STATUS[p.status]}
                  </span>
                </div>
                {ts.length > 0 && (
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/8">
                    <div className="h-full rounded-full bg-emerald-400 transition-all" style={{ width: `${(done / ts.length) * 100}%` }} />
                  </div>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => onSelect(p.id)} className="rounded-full bg-white/8 px-3 py-1.5 text-xs hover:bg-white/15">打开秘书台</button>
                  <button type="button" aria-label={`打包下载项目 ${p.title}`}
                    onClick={() => notify(`「${p.title}」已打包为 ZIP（${downloadProjectPackage(p, ts, providers)}），正在下载。`)}
                    className="flex items-center gap-1 rounded-full bg-white/8 px-3 py-1.5 text-xs hover:bg-white/15">
                    <Package size={12} />打包下载
                  </button>
                  <button type="button" aria-label={`删除项目 ${p.title}`} onClick={() => remove.mutate(p.id)}
                    className="flex items-center gap-1 rounded-full bg-white/8 px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/15">
                    <Trash2 size={12} />删除
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

/* ================= 秘书台 ================= */
function DeskTab({ project, tasks, providers, floorMap, notify, invalidate, onErr, onSelectRoom, onResume }: {
  project: Project; tasks: Task[]; providers: Provider[]; floorMap: Record<number, number>;
  notify: (s: string) => void; invalidate: () => void; onErr: (e: unknown) => void;
  onSelectRoom: (slug: string) => void; onResume: (projectId: number) => void;
}) {
  const [copied, setCopied] = useState(false);
  const doneCount = tasks.filter((t) => t.status === "done").length;
  const setAuto = useMutation({
    mutationFn: (enabled: boolean) => api.setAuto({ projectId: project.id, enabled }),
    onSuccess: (r, enabled) => {
      notify(r.message);
      invalidate();
      if (enabled) onResume(project.id);
    },
    onError: onErr,
  });

  const steps = [
    { label: "老板发布", done: true },
    { label: "秘书分配", done: tasks.length > 0 },
    { label: "各组完成", done: tasks.length > 0 && doneCount === tasks.length },
    { label: "汇总整合", done: project.finalReport.trim() !== "" },
    { label: "秘书审核", done: project.reviewVerdict === "pass" || project.status === "delivered" },
    { label: "交付老板", done: project.status === "delivered" },
  ];

  const copyReport = async () => {
    try {
      await navigator.clipboard.writeText(project.finalReport);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { notify("复制失败，请长按报告手动复制。"); }
  };
  const downloadReport = () => {
    const blob = new Blob([`# ${project.title}\n\n${project.finalReport}`], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${project.title}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <section className="rounded-2xl bg-[var(--surface)] p-4">
        <div className="flex items-start justify-between gap-2">
          <h2 className="min-w-0 font-semibold leading-snug">{project.title}</h2>
          <span className="shrink-0 rounded-full bg-white/8 px-2 py-0.5 text-xs">{PROJECT_STATUS[project.status]}</span>
        </div>
        <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-300">{project.brief}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" aria-label={`打包下载项目 ${project.title}`}
            onClick={() => notify(`「${project.title}」已打包为 ZIP（${downloadProjectPackage(project, tasks, providers)}），正在下载，内含需求、秘书分配、各组成果、审核意见与整合报告。`)}
            className="flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--on-accent)] transition hover:opacity-90">
            <Package size={14} />打包下载整个项目
          </button>
          <span className="text-xs text-[var(--dim)]">ZIP 压缩包，手机和电脑都能打开</span>
        </div>
        {/* 流水线 */}
        <ol className="mt-4 flex items-center" aria-label="项目进度">
          {steps.map((s, i) => (
            <li key={s.label} className="flex flex-1 items-center last:flex-none">
              <div className="flex flex-col items-center">
                <span className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold ${s.done ? "bg-emerald-400 text-emerald-950" : "bg-white/10 text-[var(--dim)]"}`}>
                  {s.done ? <Check size={13} /> : i + 1}
                </span>
                <span className={`mt-1 whitespace-nowrap text-[10px] ${s.done ? "text-emerald-300" : "text-[var(--dim)]"}`}>{s.label}</span>
              </div>
              {i < steps.length - 1 && <span className={`mx-1 mb-4 h-0.5 flex-1 rounded ${steps[i + 1]?.done ? "bg-emerald-400/70" : "bg-white/10"}`} />}
            </li>
          ))}
        </ol>
        {project.planNote && (
          <p className="mt-3 whitespace-pre-wrap rounded-xl bg-black/25 px-3 py-2.5 text-sm leading-relaxed text-slate-300">
            <span className="font-medium text-sky-300">秘书分配思路：</span>{project.planNote}
          </p>
        )}
        {/* 秘书自动处理状态：老板不用点任何一步 */}
        {project.status === "delivered" ? (
          <p className="mt-4 rounded-xl bg-emerald-500/12 px-3 py-3 text-sm text-emerald-300">
            已于 {fmtTime(project.deliveredAt)} 交付老板{project.autoRound > 0 ? `（秘书返工 ${project.autoRound} 轮后通过审核）` : "（秘书审核一次通过）"}，报告在下方。
          </p>
        ) : project.autoEnabled ? (
          <div className="mt-4 flex items-center gap-3 rounded-xl bg-sky-500/12 px-3 py-3">
            <Loader2 size={18} className="shrink-0 animate-spin text-sky-300" />
            <p className="min-w-0 flex-1 text-sm leading-relaxed text-sky-100">
              秘书自动处理中{project.autoRound > 0 ? ` · 第 ${project.autoRound} 轮返工` : ""}：{project.autoNote || "正在推进，老板只需等待交付。"}
            </p>
            <button type="button" onClick={() => setAuto.mutate(false)} disabled={setAuto.isPending}
              className="flex shrink-0 items-center gap-1 rounded-full bg-white/10 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/20 disabled:opacity-50">
              <Pause size={12} />暂停
            </button>
          </div>
        ) : (
          <div className="mt-4 rounded-xl bg-amber-400/10 px-3 py-3">
            <p className="text-sm text-amber-100">{project.autoNote || "秘书自动处理未开启。"}</p>
            <button type="button" onClick={() => setAuto.mutate(true)} disabled={setAuto.isPending}
              className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] py-2.5 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-50">
              <Play size={15} />让秘书接手，自动处理到交付
            </button>
          </div>
        )}
      </section>

      {/* 子任务 */}
      <section>
        <div className="mb-2 px-1">
          <h3 className="text-sm font-semibold text-[var(--dim)]">子任务（{doneCount}/{tasks.length} 完成）· 分配与返工都由秘书决定</h3>
        </div>
        {tasks.length === 0 && (
          <p className="rounded-2xl bg-[var(--surface)] px-4 py-8 text-center text-sm text-[var(--dim)]">
            秘书正在拆解项目，马上按各组擅长领域分配到各间办公室。
          </p>
        )}
        <div className="space-y-2">
          {tasks.map((t) => (
            <TaskCard key={t.id} task={t} providers={providers} floorMap={floorMap} onSelectRoom={onSelectRoom} />
          ))}
        </div>
      </section>

      {/* 审核意见 */}
      {project.reviewNote && (
        <section className={`rounded-2xl p-4 ${project.reviewVerdict === "pass" ? "bg-emerald-500/10" : "bg-orange-500/10"}`}>
          <h3 className="flex items-center gap-2 font-semibold">
            <FileCheck2 size={16} className={project.reviewVerdict === "pass" ? "text-emerald-300" : "text-orange-300"} />
            秘书审核意见：{project.reviewVerdict === "pass" ? "通过，已交付" : "需要修改，秘书已自动返工"}
          </h3>
          <div className="mt-2"><Markdown text={project.reviewNote} /></div>
        </section>
      )}

      {/* 交付报告 */}
      {project.finalReport && (
        <section className="rounded-2xl bg-[var(--surface)] p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">整合交付报告</h3>
            <div className="flex gap-2">
              <button type="button" onClick={copyReport} className="flex items-center gap-1 rounded-full bg-white/8 px-3 py-1.5 text-xs hover:bg-white/15">
                {copied ? <Check size={13} /> : <Copy size={13} />}{copied ? "已复制" : "复制"}
              </button>
              <button type="button" onClick={downloadReport} className="flex items-center gap-1 rounded-full bg-white/8 px-3 py-1.5 text-xs hover:bg-white/15">
                <Download size={13} />下载报告
              </button>
            </div>
          </div>
          <div className="mt-3 border-t border-[var(--border)] pt-3">
            <Markdown text={project.finalReport} />
          </div>
        </section>
      )}
    </div>
  );
}

function TaskCard({ task, providers, floorMap, onSelectRoom }: {
  task: Task; providers: Provider[]; floorMap: Record<number, number>;
  onSelectRoom: (slug: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const provider = providers.find((p) => p.id === task.providerId);
  const statusCls = task.status === "done" ? "bg-emerald-500/15 text-emerald-300"
    : task.status === "running" ? "animate-pulse bg-amber-400/15 text-amber-300"
    : task.status === "failed" ? "bg-red-500/15 text-red-300" : "bg-white/8 text-slate-300";
  return (
    <article className="rounded-2xl bg-[var(--surface)] p-4">
      <div className="flex items-start justify-between gap-2">
        <h4 className="min-w-0 font-medium leading-snug">{task.title}</h4>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${statusCls}`}>{TASK_STATUS[task.status]}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--dim)]">
        {provider && (
          <button type="button" onClick={() => onSelectRoom(provider.slug)} className="flex items-center gap-1.5 rounded-full bg-white/8 py-0.5 pl-0.5 pr-2.5 hover:bg-white/15">
            <Avatar slug={provider.slug} size={22} />
            {floorMap[provider.id]}F {provider.name}办公室
          </button>
        )}
        <ModeBadge mode={task.mode || provider?.mode || "mock"} />
        {task.finishedAt && <span className="font-mono">{fmtTime(task.finishedAt)}</span>}
      </div>
      <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-slate-400">{task.instruction}</p>
      {task.status === "failed" && task.error && (
        <p className="mt-2 flex items-start gap-1.5 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-300">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <span>{task.error}<span className="text-red-200/80">（秘书会自动重试或改派其他组）</span></span>
        </p>
      )}
      {task.result && (
        <div className="mt-3">
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
            className="flex items-center gap-1 rounded-full bg-white/8 px-3 py-1.5 text-xs hover:bg-white/15">
            {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}{open ? "收起成果" : "查看成果"}
          </button>
        </div>
      )}
      {open && task.result && (
        <div className="mt-3 border-t border-[var(--border)] pt-3">
          <Markdown text={task.result} />
        </div>
      )}
    </article>
  );
}

/* ================= AI 接入 ================= */
function ProvidersTab({ providers, floorMap, notify, invalidate, onErr, onSelectRoom }: {
  providers: Provider[]; floorMap: Record<number, number>;
  notify: (s: string) => void; invalidate: () => void; onErr: (e: unknown) => void;
  onSelectRoom: (slug: string) => void;
}) {
  const realCount = providers.filter((p) => p.mode === "real").length;
  const mockCount = providers.filter((p) => p.mode === "mock").length;
  return (
    <div className="space-y-3">
      <section className="rounded-2xl bg-[var(--surface)] p-4">
        <h2 className="flex items-center gap-2 font-semibold"><PlugZap size={17} className="text-[var(--accent)]" />各 AI 组 API 接入</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
          别墅里每间办公室一个 AI 部门，支持 OpenAI 兼容协议。填好接口地址、模型名和 API Key 保存后，
          该部门自动从<span className="text-orange-300">模拟模式</span>切换为<span className="text-emerald-300">真实 API</span>调用；
          没配置的部门先用模拟模式把全流程跑通。Key 只保存在后台，不会回传到页面。
        </p>
        <p className="mt-2 font-mono text-xs text-[var(--dim)]">
          真实 API {realCount} 组 · 模拟模式 {mockCount} 组 · Muse 内置 1 组
        </p>
      </section>
      {[...providers].sort((a, b) => (floorMap[b.id] ?? 0) - (floorMap[a.id] ?? 0) || b.floor - a.floor).map((p) => (
        <ProviderCard key={`${p.id}-${p.mode}-${p.hasKey}-${p.enabled}`} provider={p} displayFloor={floorMap[p.id] ?? 1}
          notify={notify} invalidate={invalidate} onErr={onErr} onSelectRoom={onSelectRoom} />
      ))}
    </div>
  );
}

function ProviderCard({ provider, displayFloor, notify, invalidate, onErr, onSelectRoom }: {
  provider: Provider; displayFloor: number;
  notify: (s: string) => void; invalidate: () => void; onErr: (e: unknown) => void;
  onSelectRoom: (slug: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(provider.name);
  const [specialty, setSpecialty] = useState(provider.specialty);
  const [baseUrl, setBaseUrl] = useState(provider.baseUrl);
  const [model, setModel] = useState(provider.model);
  const [apiKey, setApiKey] = useState("");
  const [enabled, setEnabled] = useState(provider.enabled);
  const save = useMutation({
    mutationFn: () => api.updateProvider({
      providerId: provider.id, name, specialty, baseUrl, model,
      ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      enabled,
    }),
    onSuccess: (r) => {
      notify(`${r.provider.name} 已保存，当前为${r.provider.mode === "real" ? "真实 API" : r.provider.mode === "mock" ? "模拟模式" : "Muse 内置"}。`);
      setApiKey("");
      invalidate();
    },
    onError: onErr,
  });
  const clearKey = useMutation({
    mutationFn: () => api.updateProvider({ providerId: provider.id, clearKey: true }),
    onSuccess: () => { notify(`${provider.name} 的 API Key 已清除，回到模拟模式。`); invalidate(); },
    onError: onErr,
  });
  const test = useMutation({
    mutationFn: () => api.testProvider({ providerId: provider.id }),
    onSuccess: (r) => notify(r.message),
    onError: onErr,
  });
  const builtin = provider.kind === "builtin";
  return (
    <article className="rounded-2xl bg-[var(--surface)] p-4">
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => onSelectRoom(provider.slug)} className="flex min-w-0 items-center gap-3 text-left">
          <span className="relative shrink-0">
            <Avatar slug={provider.slug} size={52} />
            <span className="absolute -bottom-1 -right-1 rounded-md px-1 font-mono text-[10px] font-bold text-slate-950" style={{ background: provider.color }}>
              {displayFloor}F
            </span>
          </span>
          <span className="min-w-0">
            <span className="block truncate font-medium">{provider.name}<span className="ml-2 text-xs font-normal text-amber-200/80">{charFor(provider.slug).trait}</span></span>
            <span className="block truncate text-xs text-[var(--dim)]">{provider.specialty}</span>
          </span>
        </button>
        <ModeBadge mode={provider.mode} />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
          className="flex items-center gap-1 rounded-full bg-white/8 px-3 py-1.5 text-xs hover:bg-white/15">
          {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}{builtin ? "部门设置" : "API 配置"}
        </button>
        <button type="button" onClick={() => test.mutate()} disabled={test.isPending}
          className="flex items-center gap-1 rounded-full bg-white/8 px-3 py-1.5 text-xs hover:bg-white/15 disabled:opacity-50">
          <PlugZap size={12} />{test.isPending ? "测试中…" : "测试连通"}
        </button>
        {!provider.enabled && <span className="rounded-full bg-red-500/15 px-2.5 py-1.5 text-xs text-red-300">已停用</span>}
        {provider.hasKey && <span className="rounded-full bg-white/8 px-2.5 py-1.5 font-mono text-xs text-slate-300">Key {provider.keyMask}</span>}
      </div>
      {open && (
        <div className="mt-4 space-y-3 border-t border-[var(--border)] pt-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`pv-name-${provider.id}`} className={labelCls}>部门名称</label>
              <input id={`pv-name-${provider.id}`} {...FIELDS.updateProvider.name} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label htmlFor={`pv-model-${provider.id}`} className={labelCls}>模型名</label>
              <input id={`pv-model-${provider.id}`} {...FIELDS.updateProvider.model} value={model} onChange={(e) => setModel(e.target.value)}
                disabled={builtin} placeholder="例如 deepseek-chat" className={`${inputCls} font-mono disabled:opacity-50`} />
            </div>
          </div>
          <div>
            <label htmlFor={`pv-spec-${provider.id}`} className={labelCls}>擅长领域（秘书据此分配任务）</label>
            <input id={`pv-spec-${provider.id}`} {...FIELDS.updateProvider.specialty} value={specialty} onChange={(e) => setSpecialty(e.target.value)} className={inputCls} />
          </div>
          {!builtin && (
            <>
              <div>
                <label htmlFor={`pv-url-${provider.id}`} className={labelCls}>接口地址 Base URL（OpenAI 兼容）</label>
                <input id={`pv-url-${provider.id}`} {...FIELDS.updateProvider.baseUrl} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="https://api.example.com/v1" className={`${inputCls} font-mono`} />
              </div>
              <div>
                <label htmlFor={`pv-key-${provider.id}`} className={labelCls}>
                  API Key{provider.hasKey ? `（已保存 ${provider.keyMask}，留空不改）` : "（未配置，当前模拟模式）"}
                </label>
                <input id={`pv-key-${provider.id}`} {...FIELDS.updateProvider.apiKey} type="password" autoComplete="off"
                  value={apiKey} onChange={(e) => setApiKey(e.target.value)}
                  placeholder={provider.hasKey ? "输入新 Key 可替换" : "粘贴该厂商的 API Key"} className={`${inputCls} font-mono`} />
              </div>
            </>
          )}
          <label className="flex cursor-pointer items-center gap-2.5 text-sm">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)}
              aria-label={`启用 ${provider.name}`} className="h-5 w-5 accent-amber-400" />
            启用该部门（秘书可分配任务）
          </label>
          <div className="flex gap-2">
            <button type="button" onClick={() => save.mutate()} disabled={save.isPending}
              className="flex-1 rounded-xl bg-[var(--accent)] py-2.5 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-50">
              {save.isPending ? "保存中…" : "保存配置"}
            </button>
            {provider.hasKey && (
              <button type="button" onClick={() => clearKey.mutate()} disabled={clearKey.isPending}
                className="rounded-xl bg-white/8 px-4 py-2.5 text-sm text-red-300 hover:bg-red-500/15 disabled:opacity-50">
                清除 Key
              </button>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
