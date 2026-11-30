import { useCallback, useEffect, useState, type CSSProperties, type DragEvent, type FormEvent } from "react";
import {
  getAgentboardSession,
  createTask,
  getTask,
  patchTaskdockTask,
  updateTask,
  releaseTask,
  listAttachments,
  listTaskdockAgents,
  loginTaskdock,
  logoutTaskdock,
  listArtifacts,
  listComments,
  listProjects,
  listTaskActivities,
  listTasks,
  resolveTaskboardUrl,
  uploadAttachment,
  type TaskdockAgent,
} from "./api";
import { TASK_PRIORITIES, TASK_STATUSES, type Attachment, type ActorIdentity, type Artifact, type Comment, type Project, type Task, type TaskDraft, type TaskChangeActivity, type TaskStatus } from "./types";
import { getTaskboardI18n, taskPriorityLabel, taskStatusLabel, useTaskboardI18n, type TaskboardLanguage } from "./i18n";
import { MarkdownDocument } from "./components/MarkdownDocument";
import { LinearIcon } from "./components/LinearIcon";
import { DueDateIcon, PlusIcon, PriorityIcon, ProjectIcon, RefreshIcon, StatusIcon } from "./components/SemanticIcons";
import { TaskboardIcon } from "./components/TaskboardIcon";
import { DashboardView } from "./components/DashboardView";
import { ProjectReadmeView } from "./components/ProjectReadmeView";
import { TaskdockSettings } from "./TaskdockSettings";
import { TaskdockPersonalView, TaskdockWork, readyForUser, taskExecutor } from "./TaskdockWork";
import { useTaskdockNavigation, type DetailSection, type TaskdockView } from "./taskdockNavigation";
import { TaskdockDialog } from "./components/TaskdockDialog";
import { TaskdockReview } from "./TaskdockReview";
import type { TaskCardPresentation } from "./taskConversations";
import "./AgentboardViewer.css";

type Detail = { taskId: string; comments: Comment[]; activities: TaskChangeActivity[]; artifacts: Artifact[]; attachments: Attachment[] };

function TaskdockTaskForm({ task, projects, projectId, onSave, onCancel }: {
  task: Task | null;
  projects: Project[];
  projectId: string | null;
  onSave: (projectId: string, draft: TaskDraft) => Promise<void>;
  onCancel: () => void;
}) {
  const { language, text } = useTaskboardI18n();
  const [targetProject, setTargetProject] = useState(task?.projectId ?? projectId ?? projects[0]?.id ?? "");
  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? "todo");
  const [priority, setPriority] = useState<TaskDraft["priority"]>(task?.priority ?? "none");
  const [labels, setLabels] = useState(task?.labels.join(", ") ?? "");
  const [executor, setExecutor] = useState<"user" | "agent">(task ? taskExecutor(task) : "agent");
  const [startDate, setStartDate] = useState(task?.startDate ?? "");
  const [dueDate, setDueDate] = useState(task?.dueDate ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim()) { setError(text("请输入任务标题", "Enter a task title")); return; }
    setBusy(true);
    setError("");
    try {
      await onSave(targetProject, {
        title: title.trim(), description, status, priority, executor,
        labels: [...new Set(labels.split(/[,，]/).map((label) => label.trim()).filter(Boolean))],
        developmentContext: task?.developmentContext ?? null,
        startDate: startDate || null,
        dueDate: dueDate || null,
        recurrence: task?.recurrence ?? null,
      });
    } catch (cause) { setError(cause instanceof Error ? cause.message : text("保存失败", "Could not save")); }
    finally { setBusy(false); }
  }

  return <TaskdockDialog className="agentboard-editor-backdrop" labelledBy="taskdock-editor-title" onClose={() => { if (!busy) onCancel(); }}><section className="agentboard-editor">
    <header><h2 id="taskdock-editor-title">{task ? text("编辑任务", "Edit task") : text("新建任务", "New task")}</h2><button type="button" aria-label={text("关闭编辑", "Close editor")} onClick={onCancel} disabled={busy}>×</button></header>
    <form onSubmit={(event) => void submit(event)}>
      {!task && <label>{text("项目", "Project")}<select value={targetProject} onChange={(event) => setTargetProject(event.target.value)} required>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>}
      <label>{text("标题", "Title")}<input data-dialog-autofocus value={title} onChange={(event) => setTitle(event.target.value)} required /></label>
      <label>{text("描述与验收标准", "Description and acceptance criteria")}<textarea rows={10} value={description} onChange={(event) => setDescription(event.target.value)} placeholder={text("支持 Markdown、表格、代码和 Mermaid", "Supports Markdown, tables, code, and Mermaid")} /></label>
      <div className="taskdock-form-row"><label>{text("状态", "Status")}<select value={status} onChange={(event) => setStatus(event.target.value as TaskStatus)}>{TASK_STATUSES.map((value) => <option key={value} value={value}>{taskStatusLabel(language, value)}</option>)}</select></label><label>{text("优先级", "Priority")}<select value={priority} onChange={(event) => setPriority(event.target.value as TaskDraft["priority"])}>{TASK_PRIORITIES.map((value) => <option key={value} value={value}>{taskPriorityLabel(language, value)}</option>)}</select></label></div>
      <div className="taskdock-form-row"><label>{text("开始日期", "Start date")}<input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label><label>{text("截止日期", "Due date")}<input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></label></div>
      <label>{text("标签", "Labels")}<input value={labels} onChange={(event) => setLabels(event.target.value)} placeholder={text("多个标签用逗号分隔", "Separate labels with commas")} /></label>
      <label>{text("执行者", "Executor")}<select value={executor} onChange={(event) => setExecutor(event.target.value as "user" | "agent")}><option value="user">{text("我做", "I'll do it")}</option><option value="agent">{text("Agent 做", "Agent")}</option></select></label>
      {error && <p className="agentboard-error" role="alert">{error}</p>}
      <footer><button type="button" onClick={onCancel} disabled={busy}>{text("取消", "Cancel")}</button><button type="submit" disabled={busy || !targetProject}>{busy ? text("保存中…", "Saving…") : text("保存任务", "Save task")}</button></footer>
    </form>
  </section></TaskdockDialog>;
}

const statusOrder = TASK_STATUSES;
const SECONDARY_BOARD_STATUSES = new Set<TaskStatus>(["backlog", "done", "canceled"]);

function TaskdockAttachments({ attachments, emptyText }: { attachments: Attachment[]; emptyText?: string }) {
  const { text } = useTaskboardI18n();
  if (!attachments.length) return emptyText ? <p>{emptyText}</p> : null;
  return <ul className="agentboard-attachments">{attachments.map((attachment) => <li key={attachment.id}>
    <span>{attachment.filename}<small>{Math.ceil(attachment.size / 1024)} KB</small></span>
    <a href={resolveTaskboardUrl(`/api/attachments/${encodeURIComponent(attachment.id)}/content`)} target="_blank" rel="noopener noreferrer">{text("查看", "View")}</a>
    <a href={resolveTaskboardUrl(`/api/attachments/${encodeURIComponent(attachment.id)}/download`)} download={attachment.filename}>{text("下载", "Download")}</a>
  </li>)}</ul>;
}

function date(value: string, locale: string): string {
  return new Date(value).toLocaleString(locale);
}

function shortDate(parsed: Date, locale: string): string {
  const sameYear = parsed.getFullYear() === new Date().getFullYear();
  return parsed.toLocaleDateString(locale, sameYear ? { month: "short", day: "numeric" } : { year: "numeric", month: "short", day: "numeric" });
}

function formatDueDate(value: string, locale: string): string {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return value;
  return shortDate(new Date(year, month - 1, day), locale);
}

function isTaskOverdue(task: Task): boolean {
  if (!task.dueDate || ["done", "canceled"].includes(task.status)) return false;
  return task.dueDate.slice(0, 10) < new Date().toLocaleDateString("en-CA");
}

function plainTextPreview(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s*\|?[-: ]+\|[-:| ]*$/gm, " ")
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+\.\s+)/gm, "")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/[`*~|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function safeUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value, document.baseURI);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

function activitySummary(activity: TaskChangeActivity, language: TaskboardLanguage): string {
  const { text } = getTaskboardI18n(language);
  return activity.changes.map((change) => {
    if (change.field === "claim") return change.after ? text("认领任务", "Claimed task") : text("释放任务", "Released task");
    if (change.field === "artifact") return text("提交任务产出", "Submitted task output");
    if (change.field === "attachment") {
      const { filename } = change.after as { filename: string };
      return text(`添加素材：${filename}`, `Added material: ${filename}`);
    }
    if (change.field === "assignee") {
      const executor = (change.after as ActorIdentity).type === "user" ? text("我", "Me") : "Agent";
      return text(`执行者改为 ${executor}`, `Changed executor to ${executor}`);
    }
    if (change.field === "checklist") {
      const before = change.before as import("./types").ChecklistItem | null;
      const after = change.after as import("./types").ChecklistItem | null;
      if (!after) return text(`删除清单项：${before?.title}`, `Deleted checklist item: ${before?.title}`);
      const result = after.status === "done" ? text("已完成", "Done") : after.status === "issue" ? text("有问题", "Needs attention") : text("未完成", "Incomplete");
      const action = before ? text("更新清单项", "Updated checklist item") : text("添加清单项", "Added checklist item");
      const executor = after.executor === "user" ? text("我做", "I'll do it") : text("Agent 做", "Agent");
      const readiness = after.ready ? text("已就绪", "Ready") : text("尚未就绪", "Not ready");
      return `${action}: ${after.title} · ${executor} · ${result} · ${readiness}${after.note ? `\n\n${after.note}` : ""}`;
    }
    if (change.field === "status") {
      const status = taskStatusLabel(language, String(change.after) as TaskStatus);
      return text(`状态变更为 ${status}`, `Changed status to ${status}`);
    }
    return text(`更新 ${change.field}`, `Updated ${change.field}`);
  }).join(text("、", ", "));
}

export function AgentboardViewer({ pollIntervalMs = 3000, onLanguageChange }: {
  pollIntervalMs?: number;
  onLanguageChange: (language: TaskboardLanguage) => void;
}) {
  const { language, locale, text } = useTaskboardI18n();
  const [session, setSession] = useState<"loading" | "guest" | "authenticated">("loading");
  const [loginKey, setLoginKey] = useState("");
  const [showLoginKey, setShowLoginKey] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [projects, setProjects] = useState<Project[]>([]);
  const [agents, setAgents] = useState<TaskdockAgent[]>([]);
  const { projectId, view, taskId, section: detailSection, status: statusFilter, navigate } = useTaskdockNavigation();
  const [hideEmpty, setHideEmpty] = useState(false);
  const setView = (next: TaskdockView) => navigate({ view: next, status: null, taskId: null });
  const selectProject = (next: string | null) => navigate({ projectId: next, view: "dashboard", status: null, taskId: null });
  const setSelectedTask = (task: Task | null, section?: DetailSection) => navigate({ taskId: task?.id ?? null, section: section ?? (task?.status === "in_review" ? "artifacts" : "description") });
  const [tasks, setTasks] = useState<Task[]>([]);
  const selectedTask = tasks.find((task) => task.id === taskId) ?? null;
  const [detail, setDetail] = useState<Detail | null>(null);
  const [editor, setEditor] = useState<{ task: Task | null } | null>(null);
  const [loadError, setLoadError] = useState("");
  const [releaseBusy, setReleaseBusy] = useState(false);
  const [releaseError, setReleaseError] = useState("");
  const [propBusy, setPropBusy] = useState(false);
  const [propError, setPropError] = useState("");
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);
  const [dropStatus, setDropStatus] = useState<TaskStatus | null>(null);
  const [search, setSearch] = useState("");
  const [readmeRevision, setReadmeRevision] = useState(0);
  const [collapsed, setCollapsed] = useState<Set<TaskStatus>>(() => new Set(statusFilter ? [] : ["backlog", "done", "canceled"]));

  useEffect(() => {
    document.documentElement.dataset.theme = "dark";
    return () => { delete document.documentElement.dataset.theme; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void getAgentboardSession(controller.signal).then(
      (result) => setSession(result.authenticated ? "authenticated" : "guest"),
      () => setSession("guest"),
    );
    return () => controller.abort();
  }, []);

  const reload = useCallback(async () => {
    const [nextProjects, nextTasks, nextAgents] = await Promise.all([listProjects(), listTasks(), listTaskdockAgents()]);
    setProjects(nextProjects);
    setTasks(nextTasks);
    setAgents(nextAgents);
    setLoadError("");
  }, [session]);

  useEffect(() => {
    if (session !== "authenticated") return;
    let stopped = false;
    let timer: number;
    async function refresh() {
      try { await reload(); }
      catch (error) { if (!stopped) setLoadError(error instanceof Error ? error.message : text("无法读取看板", "Could not load board")); }
      if (!stopped) timer = window.setTimeout(() => void refresh(), pollIntervalMs);
    }
    void refresh();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [session, reload, pollIntervalMs, text]);

  useEffect(() => {
    setReleaseError("");
    setPropError("");
    setUploadError("");
  }, [taskId]);

  useEffect(() => {
    if (!selectedTask) {
      setDetail(null);
      return;
    }
    const targetTaskId = selectedTask.id;
    const controller = new AbortController();
    setDetail((current) => current?.taskId === targetTaskId ? current : null);
    void Promise.all([
      listComments(targetTaskId, controller.signal),
      listTaskActivities(targetTaskId, controller.signal),
      listArtifacts(targetTaskId, controller.signal),
      listAttachments(targetTaskId, controller.signal),
    ]).then(
      ([comments, activities, artifacts, attachments]) => setDetail({ taskId: targetTaskId, comments, activities, artifacts, attachments }),
      (error: unknown) => {
        if ((error as Error).name !== "AbortError") setLoadError(error instanceof Error ? error.message : text("无法读取任务详情", "Could not load task details"));
      },
    );
    return () => controller.abort();
  }, [selectedTask?.id, selectedTask?.activityKey, text]);

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoginBusy(true);
    setLoginError("");
    try {
      await loginTaskdock(loginKey);
      setLoginKey("");
      setSession("authenticated");
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : text("登录失败", "Could not sign in"));
    } finally {
      setLoginBusy(false);
    }
  }

  async function logout() {
    await logoutTaskdock();
    setSession("guest");
    navigate({ projectId: null, view: "dashboard", taskId: null, status: null });
    setEditor(null);
  }

  async function saveTask(targetProject: string, draft: TaskDraft) {
    const saved = editor?.task ? await updateTask(editor.task, draft) : await createTask(targetProject, draft);
    await reload();
    navigate({ projectId: saved.projectId, taskId: saved.id, section: "description" });
    setEditor(null);
  }

  function taskChanged(saved: Task) {
    setTasks((current) => current.map((task) => task.id === saved.id ? saved : task));
  }

  async function releaseClaim(task: Task) {
    if (releaseBusy) return;
    setReleaseBusy(true);
    setReleaseError("");
    try {
      const saved = await releaseTask(task);
      taskChanged(saved);
    } catch (error) {
      setReleaseError(error instanceof Error ? error.message : text("释放认领失败", "Could not release the claim"));
    } finally {
      setReleaseBusy(false);
    }
  }

  async function quickPatchTask(task: Task, patch: Partial<Pick<TaskDraft, "status" | "priority" | "executor" | "startDate" | "dueDate">>) {
    if (propBusy) return;
    setPropBusy(true);
    setPropError("");
    try {
      const saved = await patchTaskdockTask(task, patch);
      taskChanged(saved);
    } catch (error) {
      const message = error instanceof Error ? error.message : text("更新任务失败", "Could not update task");
      if (selectedTask?.id === task.id) setPropError(message);
      else setLoadError(message);
    } finally {
      setPropBusy(false);
    }
  }

  async function uploadTaskAttachment(task: Task, file: File) {
    if (uploadBusy) return;
    setUploadBusy(true);
    setUploadError("");
    try {
      await uploadAttachment(task.id, file, "attachment");
      const [refreshedTask, attachments, activities] = await Promise.all([
        getTask(task.id),
        listAttachments(task.id),
        listTaskActivities(task.id),
      ]);
      taskChanged(refreshedTask);
      setDetail((current) => current && current.taskId === task.id ? { ...current, attachments, activities } : current);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : text("上传附件失败", "Could not upload attachment"));
    } finally {
      setUploadBusy(false);
    }
  }

  function handleCardDragStart(event: DragEvent<HTMLElement>, task: Task) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", task.id);
    setDraggingTaskId(task.id);
  }

  function handleCardDragEnd() {
    setDraggingTaskId(null);
    setDropStatus(null);
  }

  function handleColumnDrop(event: DragEvent<HTMLElement>, targetStatus: TaskStatus) {
    event.preventDefault();
    const droppedId = event.dataTransfer.getData("text/plain") || draggingTaskId;
    setDraggingTaskId(null);
    setDropStatus(null);
    const task = tasks.find((item) => item.id === droppedId);
    if (!task || task.status === targetStatus) return;
    void quickPatchTask(task, { status: targetStatus });
  }

  const languageSelect = <select className="taskdock-header-action" aria-label={text("界面语言", "Interface language")} value={language} onChange={(event) => onLanguageChange(event.target.value === "zh" ? "zh" : "en")}>
    <option value="zh" lang="zh-CN">简体中文</option>
    <option value="en" lang="en">English</option>
  </select>;

  if (session === "loading") return <div className="agentboard-login">{text("正在连接 TaskDock…", "Connecting to TaskDock…")}</div>;
  if (session === "guest") {
    return <main className="agentboard-login"><form onSubmit={(event) => void submitLogin(event)}>
      <div className="agentboard-brand"><TaskboardIcon name="panel" width={22} height={22} />TaskDock</div>
      <span className="agentboard-eyebrow">{text("协作工作区", "YOUR SHARED WORKSPACE")}</span>
      <h1>{text("登录工作区", "Sign in to your workspace")}</h1>
      {languageSelect}
      <p>{text("把任务交给 Agent，让进展清晰可见。", "Assign tasks to agents and track their progress.")}<br />{text("项目、协作与成果，都在同一个工作区。", "Keep projects, collaboration, and results in one workspace.")}</p>
      <label htmlFor="taskdock-login-key">{text("登录 Key", "Access key")}</label>
      <div className="agentboard-login-key-field">
        <input id="taskdock-login-key" type={showLoginKey ? "text" : "password"} autoComplete="current-password" autoFocus placeholder={text("输入工作区登录 Key", "Enter workspace access key")} value={loginKey} onChange={(event) => setLoginKey(event.target.value)} required />
        <button type="button" className="agentboard-login-toggle" aria-label={showLoginKey ? text("隐藏登录 Key", "Hide access key") : text("显示登录 Key", "Show access key")} aria-pressed={showLoginKey} onClick={() => setShowLoginKey((current) => !current)}>{showLoginKey ? text("隐藏", "Hide") : text("显示", "Show")}</button>
      </div>
      {loginError && <p role="alert" className="agentboard-error">{loginError}</p>}
      <button type="submit" disabled={loginBusy}>{loginBusy ? text("登录中…", "Signing in…") : text("登录", "Sign in")}</button>
    </form></main>;
  }

  const activeProjects = projects.filter((project) => !project.archivedAt);
  const activeProjectIds = new Set(activeProjects.map((project) => project.id));
  const projectNameById = new Map(activeProjects.map((project) => [project.id, project.id === "local" ? text("未分类任务", "Uncategorized tasks") : project.name]));
  const navProjects = activeProjects.filter((project) => project.id !== "local" || project.issueCount > 0);
  const activeTasks = tasks.filter((task) => activeProjectIds.has(task.projectId));
  const scopedTasks = projectId ? activeTasks.filter((task) => task.projectId === projectId) : activeTasks;
  const visibleTasks = scopedTasks.filter((task) => {
    if (projectId && task.projectId !== projectId) return false;
    if (statusFilter === "overdue") {
      if (!task.dueDate || ["done", "canceled"].includes(task.status) || task.dueDate.slice(0, 10) >= new Date().toLocaleDateString("en-CA")) return false;
    } else if (statusFilter && task.status !== statusFilter) return false;
    const needle = search.trim().toLocaleLowerCase();
    if (!needle) return true;
    const projectLabel = projectNameById.get(task.projectId) ?? "";
    const assigneeLabel = taskExecutor(task) === "user" ? text("我做", "I'll do it") : task.claimedBy?.name ?? text("未认领", "Unclaimed");
    return `${task.identifier} ${task.title} ${task.description} ${task.labels.join(" ")} ${assigneeLabel} ${projectLabel}`.toLocaleLowerCase().includes(needle);
  });
  const boardStatuses = statusFilter && statusFilter !== "overdue" ? [statusFilter]
    : statusFilter === "overdue" ? statusOrder.filter((status) => visibleTasks.some((task) => task.status === status))
    : statusOrder;
  const shownBoardStatuses = boardStatuses.filter((status) => !hideEmpty || visibleTasks.some((task) => task.status === status));
  const currentDetail = selectedTask && detail?.taskId === selectedTask.id ? detail : null;
  const timeline = currentDetail ? [
    ...currentDetail.comments.map((comment) => ({ id: comment.id, at: comment.createdAt, actor: comment.authorName, label: text("评论", "Comment"), body: comment.body, attachments: comment.attachments })),
    ...currentDetail.activities.map((activity) => ({ id: activity.id, at: activity.createdAt, actor: activity.actorName, label: text("操作", "Action"), body: activitySummary(activity, language), attachments: [] as Attachment[] })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)) : [];

  const projectName = projectId ? activeProjects.find((project) => project.id === projectId)?.name ?? text("项目", "Projects") : text("全局概览", "Overview");
  const presentations: Record<string, TaskCardPresentation> = Object.fromEntries(scopedTasks.map((task) => [task.id, { conversations: [], processing: { running: task.status === "in_progress" && Boolean(task.claimedBy), completed: null, total: null, startedAt: null }, unread: false }]));
  const currentUser: ActorIdentity = { type: "user", id: "user", name: text("你", "You"), avatarUrl: null };
  const doneCount = scopedTasks.filter((task) => task.status === "done").length;
  const inProgressCount = scopedTasks.filter((task) => task.status === "in_progress").length;
  const blockedCount = scopedTasks.filter((task) => task.status === "blocked").length;
  const dashboardSummary = text(
    `${projectId ? "当前项目" : "所有项目"}共有 ${scopedTasks.length} 个任务，${doneCount} 个已完成，${inProgressCount} 个处理中，${blockedCount} 个阻塞。`,
    `${projectId ? "Current project" : "All projects"}: ${scopedTasks.length} total, ${doneCount} done, ${inProgressCount} in progress, ${blockedCount} blocked.`,
  );
  const taskCard = (task: Task) => {
    const preview = plainTextPreview(task.description);
    const checklistCount = task.checklist?.length ?? 0;
    const checklistDone = checklistCount > 0 ? task.checklist!.filter((item) => item.status === "done").length : 0;
    const cardProject = !projectId ? projectNameById.get(task.projectId) : null;
    const overdue = isTaskOverdue(task);
    return <article
      key={task.id}
      draggable
      onDragStart={(event) => handleCardDragStart(event, task)}
      onDragEnd={handleCardDragEnd}
      className={`task-card status-${task.status} agentboard-readonly-card${selectedTask?.id === task.id ? " selected" : ""}${draggingTaskId === task.id ? " is-dragging" : ""}`}
    >
      <button className="task-card-open" type="button" aria-label={text(`打开 ${task.identifier}: ${task.title}`, `Open ${task.identifier}: ${task.title}`)} onClick={() => setSelectedTask(task)} />
      <div className="card-topline">
        <span className="card-reference">
          <span className="task-identifier">{task.identifier}</span>
          {cardProject && <span className="agentboard-card-project" title={cardProject}>{cardProject}</span>}
        </span>
        {task.priority !== "none" && <span className={`agentboard-priority priority-${task.priority}`}><PriorityIcon priority={task.priority} size={13} />{taskPriorityLabel(language, task.priority)}</span>}
      </div>
      <h3>{task.title}</h3>
      {preview && <p className="task-card-description">{preview}</p>}
      {task.labels.length > 0 && <div className="agentboard-card-labels">{task.labels.slice(0, 2).map((label) => <span key={label}>{label}</span>)}{task.labels.length > 2 && <span>+{task.labels.length - 2}</span>}</div>}
      <div className="agentboard-card-footer">
        <span className="agentboard-card-meta">
          <span className={task.claimedBy ? "agentboard-assigned" : taskExecutor(task) === "user" ? "agentboard-user-owner" : ""}>{taskExecutor(task) === "user" ? text("我做", "I'll do it") : task.claimedBy?.name ?? text("未认领", "Unclaimed")}</span>
          {checklistCount > 0 && <span className="agentboard-checklist-pill">{checklistDone}/{checklistCount}</span>}
          {task.dueDate && <span className={`agentboard-due-pill${overdue ? " is-overdue" : ""}`} title={text(`截止日期：${task.dueDate}`, `Due date: ${task.dueDate}`)}><DueDateIcon size={11} />{formatDueDate(task.dueDate, locale)}</span>}
        </span>
        <time dateTime={task.updatedAt} title={date(task.updatedAt, locale)}>{shortDate(new Date(task.updatedAt), locale)}</time>
      </div>
    </article>;
  };

  return <div className="app-shell agentboard-app">
    <aside className="agentboard-sidebar"><div className="agentboard-sidebar-brand"><span className="agentboard-brand-mark"><TaskboardIcon name="panel" width={19} height={19} /></span><div><strong>TaskDock</strong><span className="agentboard-brand-caption">{text("人与 Agent 的协作空间", "A workspace for people and agents")}</span></div></div><nav aria-label={text("项目导航", "Project navigation")}>
      <button className={`agentboard-sidebar-item${!projectId && view !== "settings" ? " active" : ""}`} type="button" onClick={() => selectProject(null)}><TaskboardIcon name="home" width={17} height={17} /><span>{text("全局概览", "Overview")}</span><small>{activeTasks.length}</small></button>
      <div className="agentboard-sidebar-label">{text("项目", "Projects")}</div>
      {navProjects.map((project) => <button className={`agentboard-sidebar-item${projectId === project.id && view !== "settings" ? " active" : ""}`} type="button" key={project.id} onClick={() => selectProject(project.id)}><ProjectIcon size={16} /><span title={project.name}>{project.id === "local" ? text("未分类任务", "Uncategorized tasks") : project.name}</span><small>{project.issueCount}</small></button>)}
      {navProjects.length === 0 && <p className="agentboard-sidebar-empty">{text("暂无项目，可在设置中创建。", "Create your first project in Settings.")}</p>}
    </nav><div className="agentboard-sidebar-footer"><span>{text("协作工作区", "Workspace")}</span><strong>{text(`${activeProjects.length} 个项目 · ${agents.length} 个 Agent`, `Projects: ${activeProjects.length} · Agents: ${agents.length}`)}</strong><p>{text("每一次交接，都有迹可循。", "Track every handoff.")}</p></div></aside><main className="workspace">
    <header className="workspace-header agentboard-workspace-header"><div className="agentboard-page-heading"><h1>{view === "settings" ? text("管理设置", "Settings") : projectId === "local" ? text("未分类任务", "Uncategorized tasks") : projectName}</h1>{view !== "settings" && <span className="agentboard-heading-meta">{text(`${scopedTasks.length} 个任务`, `${scopedTasks.length} ${scopedTasks.length === 1 ? "task" : "tasks"}`)}</span>}</div><div className="workspace-drag-region" aria-hidden="true" /><div className="agentboard-header-actions">{languageSelect}<button className={`taskdock-header-action${view === "settings" ? " active" : ""}`} type="button" onClick={() => setView("settings")}>{text("管理设置", "Settings")}</button><button className="taskdock-header-action" type="button" onClick={() => void logout()}>{text("退出", "Sign out")}</button></div></header>
    {view !== "settings" && <div className="board-toolbar"><div className="view-tabs" aria-label={text("看板视图", "Workspace views")}>
      <button className={`view-tab${view === "dashboard" ? " active" : ""}`} type="button" onClick={() => setView("dashboard")}>{text("仪表盘", "Dashboard")}</button>
      <button className={`view-tab${view === "board" ? " active" : ""}`} type="button" onClick={() => setView("board")}>{text("任务看板", "Board")}</button>
      <button className={`view-tab${view === "list" ? " active" : ""}`} type="button" onClick={() => setView("list")}>{text("列表视图", "List")}</button>
      <button className={`view-tab${view === "personal" ? " active" : ""}`} type="button" onClick={() => setView("personal")}>{text("等我处理", "For me")} <span className="agentboard-tab-count">{scopedTasks.filter(readyForUser).length}</span></button>
      {projectId && projectId !== "local" && <button className={`view-tab${view === "readme" ? " active" : ""}`} type="button" onClick={() => setView("readme")}>{text("项目文档", "Project document")}</button>}
    </div><div className="toolbar-tools">{(view === "board" || view === "list") && <div className={`search-field${search ? " has-value" : ""}`}><TaskboardIcon name="search" width={15} height={15} /><input type="search" aria-label={text("搜索任务", "Search tasks")} placeholder={text("搜索任务、标签或 Agent…", "Tasks, labels, or agents…")} value={search} onChange={(event) => setSearch(event.target.value)} />{search && <button className="agentboard-search-clear" type="button" aria-label={text("清空搜索", "Clear search")} onClick={() => setSearch("")}><LinearIcon name="close" width={12} height={12} /></button>}</div>}{(view === "board" || view === "list") && <label className="taskdock-status-filter"><span className="sr-only">{text("按任务状态筛选", "Filter by task status")}</span><select aria-label={text("按任务状态筛选", "Filter by task status")} value={statusFilter ?? ""} onChange={(event) => { setCollapsed(new Set()); navigate({ status: (event.target.value || null) as typeof statusFilter }); }}><option value="">{text("全部状态", "All statuses")}</option>{statusOrder.map((status) => <option key={status} value={status}>{taskStatusLabel(language, status)}</option>)}<option value="overdue">{text("已逾期", "Overdue")}</option></select></label>}{view === "board" && <button className={`taskdock-toolbar-toggle${hideEmpty ? " active" : ""}`} type="button" aria-pressed={hideEmpty} onClick={() => setHideEmpty((current) => !current)}>{text("隐藏空列", "Hide empty columns")}</button>}<button className="agentboard-create-task" type="button" disabled={activeProjects.length === 0} onClick={() => setEditor({ task: null })}><PlusIcon size={15} />{text("新建任务", "New task")}</button><button className="agentboard-refresh" type="button" onClick={() => { setReadmeRevision((current) => current + 1); void reload().catch((error: unknown) => setLoadError(error instanceof Error ? error.message : text("刷新失败", "Could not refresh"))); }} aria-label={text("刷新", "Refresh")}><RefreshIcon size={15} /></button></div></div>}
    {loadError && <div role="alert" className="agentboard-error">{loadError}</div>}
    {view === "personal" && <TaskdockPersonalView tasks={scopedTasks} onChanged={taskChanged} onOpen={setSelectedTask} />}
    {view === "dashboard" && <DashboardView projectId={projectId ?? "all"} projectCreatedAt={projectId ? projects.find((project) => project.id === projectId)?.createdAt ?? null : null} isAllProjects={!projectId} tasks={scopedTasks} presentations={presentations} currentUser={currentUser} animateSummary={false} onSummaryAnimationStart={() => undefined} onOpenTask={setSelectedTask} onOpenConversation={() => undefined} summaryOverride={dashboardSummary} onNavigateTasks={(status) => { setSearch(""); setCollapsed(new Set()); navigate({ view: "list", status, taskId: null }); }} taskdockMode />}
    {view === "readme" && projectId && projects.find((project) => project.id === projectId) && <ProjectReadmeView
      key={projectId}
      project={projects.find((project) => project.id === projectId)!}
      tasks={scopedTasks}
      referenceTasks={scopedTasks}
      revision={readmeRevision}
      onOpenTask={(reference) => setSelectedTask(tasks.find((task) => task.id === reference.id) ?? null)}
      onError={(error) => setLoadError(typeof error === "string" ? error : error?.[0] ?? "")}
      explicitActions
    />}
    {view === "settings" && <TaskdockSettings projects={projects} agents={agents} tasks={activeTasks} reload={reload} />}
    {view === "board" ? <div className="issue-board-layout agentboard-board-layout">
      <div className="board-scroll"><div className="board" style={{ "--taskdock-columns": Math.max(1, shownBoardStatuses.length) } as CSSProperties}>
        {shownBoardStatuses.map((status) => {
          const columnTasks = visibleTasks.filter((task) => task.status === status);
          const secondaryClass = SECONDARY_BOARD_STATUSES.has(status) ? " is-secondary-column" : "";
          const dropClass = dropStatus === status ? " is-drop-target" : "";
          return <section
            key={status}
            className={`board-column status-${status}${secondaryClass}${dropClass}`}
            onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; if (dropStatus !== status) setDropStatus(status); }}
            onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null) && dropStatus === status) setDropStatus(null); }}
            onDrop={(event) => handleColumnDrop(event, status)}
          ><header className="column-header"><div className="column-heading"><span className="column-status-icon"><StatusIcon status={status} size={15} /></span><h2>{taskStatusLabel(language, status)}</h2><span className="agentboard-column-count">{columnTasks.length}</span></div></header><div className="column-list">{columnTasks.map(taskCard)}{columnTasks.length === 0 && <div className="column-empty"><strong>{text("暂无任务", "No tasks")}</strong><span>{text("进入此状态的任务会显示在这里", "Tasks with this status appear here")}</span></div>}</div></section>;
        })}
        {shownBoardStatuses.length === 0 && <p className="taskdock-view-empty">{text("没有符合条件的任务，可切换状态或取消隐藏空列。", "No matching tasks. Change the status filter or show empty columns.")}</p>}
      </div></div>
    </div> : view === "list" ? <div className="issue-list-view agentboard-list"><div className="issue-list-groups">
      {statusOrder.filter((status) => !statusFilter || statusFilter === "overdue" || status === statusFilter).map((status) => {
        const groupTasks = visibleTasks.filter((task) => task.status === status);
        const isCollapsed = collapsed.has(status);
        if (statusFilter === "overdue" && groupTasks.length === 0) return null;
        return <section className={`issue-list-group status-${status}`} key={status}><button className="issue-list-group-header" type="button" aria-expanded={!isCollapsed} onClick={() => setCollapsed((current) => { const next = new Set(current); if (next.has(status)) next.delete(status); else next.add(status); return next; })}><span className="agentboard-list-chevron"><LinearIcon name={isCollapsed ? "chevronRight" : "chevronDown"} width={12} height={12} /></span><span className="issue-list-status-icon"><StatusIcon status={status} size={14} /></span><strong>{taskStatusLabel(language, status)}</strong><span className="agentboard-list-count">{groupTasks.length}</span></button>{!isCollapsed && <div className="issue-list-rows">{groupTasks.map((task) => {
          const checklistCount = task.checklist?.length ?? 0;
          const checklistDone = checklistCount > 0 ? task.checklist!.filter((item) => item.status === "done").length : 0;
          const rowProject = !projectId ? projectNameById.get(task.projectId) : null;
          const overdue = isTaskOverdue(task);
          return <button className="issue-list-row agentboard-list-row" type="button" key={task.id} onClick={() => setSelectedTask(task)}>
            <span className="issue-list-title-cell">
              <small>{task.identifier}</small>
              {task.priority !== "none" && <span className={`agentboard-list-priority priority-${task.priority}`} title={text("优先级", "Priority") + ": " + taskPriorityLabel(language, task.priority)}><PriorityIcon priority={task.priority} size={13} /></span>}
              <strong>{task.title}</strong>
              {rowProject && <span className="agentboard-card-project" title={rowProject}>{rowProject}</span>}
            </span>
            <span className="agentboard-list-meta">
              {task.labels.length > 0 && <span className="agentboard-list-labels">{task.labels.slice(0, 2).map((label) => <span key={label}>{label}</span>)}{task.labels.length > 2 && <span>+{task.labels.length - 2}</span>}</span>}
              {checklistCount > 0 && <span className="agentboard-checklist-pill">{checklistDone}/{checklistCount}</span>}
              {task.dueDate && <span className={`agentboard-due-pill${overdue ? " is-overdue" : ""}`} title={text(`截止日期：${task.dueDate}`, `Due date: ${task.dueDate}`)}><DueDateIcon size={11} />{formatDueDate(task.dueDate, locale)}</span>}
              <span className={`agentboard-list-agent${task.claimedBy ? " agentboard-assigned" : ""}`}>{taskExecutor(task) === "user" ? text("我做", "I'll do it") : task.claimedBy?.name ?? text("未认领", "Unclaimed")}</span>
            </span>
            <time dateTime={task.updatedAt} title={date(task.updatedAt, locale)}>{shortDate(new Date(task.updatedAt), locale)}</time>
          </button>;
        })}{groupTasks.length === 0 && <div className="issue-list-empty">{text("暂无任务", "No tasks")}</div>}</div>}</section>;
      })}
      {statusFilter === "overdue" && visibleTasks.length === 0 && <p className="taskdock-view-empty">{text("当前没有逾期任务。", "No overdue tasks.")}</p>}
    </div></div> : null}
  </main>
    {selectedTask && (() => {
      const checklistTotal = selectedTask.checklist?.length ?? 0;
      const checklistDone = checklistTotal > 0 ? selectedTask.checklist!.filter((item) => item.status === "done").length : 0;
      const taskAttachments = currentDetail ? currentDetail.attachments.filter((attachment) => !attachment.commentId) : [];
      return <TaskdockDialog className="agentboard-detail-backdrop" labelledBy="taskdock-detail-title" onClose={() => setSelectedTask(null)}><section className="agentboard-detail">
        <div className="agentboard-detail-head"><span>{selectedTask.identifier}</span><button type="button" onClick={() => setSelectedTask(null)} aria-label={text("关闭详情", "Close details")}>×</button></div>
        <div className="agentboard-task-heading"><h2 id="taskdock-detail-title">{selectedTask.title}</h2><button className="agentboard-edit-task" type="button" onClick={() => setEditor({ task: selectedTask })}>{text("编辑任务", "Edit task")}</button>{selectedTask.claimedBy && <button className="agentboard-edit-task" type="button" onClick={() => void releaseClaim(selectedTask)} disabled={releaseBusy}>{releaseBusy ? text("释放中…", "Releasing…") : text("释放认领", "Release claim")}</button>}</div>
        <div className="agentboard-inline-props" aria-label={text("任务属性", "Task properties")}>
          <label className="agentboard-prop-control"><span>{text("状态", "Status")}</span><select aria-label={text("任务状态", "Task status")} value={selectedTask.status} disabled={propBusy} onChange={(event) => void quickPatchTask(selectedTask, { status: event.target.value as TaskStatus })}>{TASK_STATUSES.map((value) => <option key={value} value={value}>{taskStatusLabel(language, value)}</option>)}</select></label>
          <label className="agentboard-prop-control"><span>{text("优先级", "Priority")}</span><select aria-label={text("任务优先级", "Task priority")} value={selectedTask.priority} disabled={propBusy} onChange={(event) => void quickPatchTask(selectedTask, { priority: event.target.value as TaskDraft["priority"] })}>{TASK_PRIORITIES.map((value) => <option key={value} value={value}>{taskPriorityLabel(language, value)}</option>)}</select></label>
          <label className="agentboard-prop-control"><span>{text("执行者", "Executor")}</span><select aria-label={text("任务执行者", "Task executor")} value={taskExecutor(selectedTask)} disabled={propBusy} onChange={(event) => void quickPatchTask(selectedTask, { executor: event.target.value as "user" | "agent" })}><option value="user">{text("我做", "I'll do it")}</option><option value="agent">{text("Agent 做", "Agent")}</option></select></label>
          <label className={`agentboard-prop-control${isTaskOverdue(selectedTask) ? " is-overdue" : ""}`}><span>{text("截止", "Due")}</span><input type="date" aria-label={text("任务截止日期", "Task due date")} value={selectedTask.dueDate ?? ""} disabled={propBusy} onChange={(event) => void quickPatchTask(selectedTask, { dueDate: event.target.value || null })} /></label>
        </div>
        {(taskExecutor(selectedTask) === "agent" || selectedTask.labels.length > 0) && <div className="agentboard-properties">
          {taskExecutor(selectedTask) === "agent" && <span className={selectedTask.claimedBy ? "agentboard-assigned" : ""}>{text("认领 Agent：", "Claimed by: ")}{selectedTask.claimedBy?.name ?? text("未认领", "Unclaimed")}</span>}
          {selectedTask.labels.map((label) => <span key={label}>{label}</span>)}
        </div>}
        {(releaseError || propError) && <p className="agentboard-error" role="alert">{releaseError || propError}</p>}
        <nav className="taskdock-detail-tabs" aria-label={text("任务详情分区", "Task detail sections")}>{([
          ["description", text("说明", "Description"), taskAttachments.length > 0 ? `${taskAttachments.length}` : null],
          ["checklist", text("清单", "Checklist"), checklistTotal > 0 ? `${checklistDone}/${checklistTotal}` : null],
          ["artifacts", text("成果", "Results"), currentDetail ? `${currentDetail.artifacts.length}` : null],
          ["history", text("历史", "History"), currentDetail ? `${timeline.length}` : null],
        ] as [DetailSection, string, string | null][]).map(([section, title, count]) => <button type="button" key={section} aria-pressed={detailSection === section} onClick={() => navigate({ section })}><span>{title}</span>{count !== null && <small className="taskdock-detail-tab-count">{count}</small>}</button>)}</nav>
        {detailSection === "description" && <section><h3>{text("任务说明", "Task description")}</h3><MarkdownDocument value={selectedTask.description || text("暂无描述", "No description")} /></section>}
        {detailSection === "checklist" && <section><TaskdockWork task={selectedTask} onChanged={taskChanged} onViewHistory={() => navigate({ section: "history" })} /></section>}
        {detailSection === "description" && <section><div className="agentboard-section-head"><h3>{text("任务附件", "Task attachments")}</h3><label className={`agentboard-upload-inline${uploadBusy ? " is-busy" : ""}`}>{uploadBusy ? text("上传中…", "Uploading…") : text("上传附件", "Upload attachment")}<input type="file" disabled={uploadBusy} onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadTaskAttachment(selectedTask, file); event.target.value = ""; }} /></label></div>{uploadError && <p className="agentboard-error" role="alert">{uploadError}</p>}{!currentDetail ? <p>{text("加载中…", "Loading…")}</p> : <TaskdockAttachments attachments={taskAttachments} emptyText={text("暂无附件", "No attachments")} />}</section>}
        {detailSection === "artifacts" && <section><h3>{text("任务成果", "Task results")}</h3>{!currentDetail ? <p>{text("加载中…", "Loading…")}</p> : currentDetail.artifacts.length === 0 ? <p>{text("暂无产出", "No results yet")}</p> : currentDetail.artifacts.map((artifact) => {
          const previewHref = artifact.attachmentId ? resolveTaskboardUrl(`/api/attachments/${encodeURIComponent(artifact.attachmentId)}/content`) : safeUrl(artifact.url);
          const downloadHref = artifact.attachmentId ? resolveTaskboardUrl(`/api/attachments/${encodeURIComponent(artifact.attachmentId)}/download`) : null;
          return <article key={artifact.id} className="agentboard-artifact"><div><strong>{artifact.title}</strong><small>{artifact.type} · {artifact.agentName} · {date(artifact.createdAt, locale)}</small></div>{artifact.content && <MarkdownDocument value={artifact.content} />}{(previewHref || downloadHref) && <div className="agentboard-artifact-links">{previewHref && <a href={previewHref} target="_blank" rel="noopener noreferrer">{text("查看产出 ↗", "View result ↗")}</a>}{downloadHref && <a href={downloadHref} download>{text("下载文件", "Download file")}</a>}</div>}</article>;
        })}<TaskdockReview key={selectedTask.id} task={selectedTask} onChanged={taskChanged} showActions /></section>}
        {detailSection === "history" && <section><h3>{text("完整操作历史与评论", "Activity and comments")}</h3><TaskdockReview key={selectedTask.id} task={selectedTask} onChanged={taskChanged} />{!currentDetail ? <p>{text("加载中…", "Loading…")}</p> : timeline.length === 0 ? <p>{text("暂无记录", "No activity yet")}</p> : timeline.map((item) => <article className="agentboard-event" key={`${item.label}-${item.id}`}><small>{date(item.at, locale)}</small><div><strong>{item.actor}</strong> · {item.label}</div><MarkdownDocument value={item.body} /><TaskdockAttachments attachments={item.attachments} /></article>)}</section>}
      </section></TaskdockDialog>;
    })()}
    {editor && <TaskdockTaskForm task={editor.task} projects={activeProjects} projectId={projectId} onSave={saveTask} onCancel={() => setEditor(null)} />}
  </div>;
}
