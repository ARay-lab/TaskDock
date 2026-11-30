import { useEffect, useRef, useState, type FormEvent } from "react";
import { createComment, getTask, listArtifacts, listAttachments, listComments, saveChecklistItem, updateTask, uploadAttachment, resolveTaskboardUrl } from "./api";
import type { DetailSection } from "./taskdockNavigation";
import type { Artifact, Attachment, ChecklistItem, Comment, Task } from "./types";
import { MarkdownDocument } from "./components/MarkdownDocument";
import { taskStatusLabel, useTaskboardI18n } from "./i18n";
import "./TaskdockWork.css";

export const taskExecutor = (task: Task) => task.executor ?? task.assignee.type;
const active = (task: Task) => !["done", "canceled"].includes(task.status) && !task.archivedAt;
const pendingUserItems = (task: Task) => (task.checklist ?? []).filter((item) => item.executor === "user" && item.status !== "done");
export const needsUser = (task: Task) => active(task) && (taskExecutor(task) === "user" || pendingUserItems(task).length > 0);
export const readyForUser = (task: Task) => needsUser(task) && (taskExecutor(task) === "user"
  ? !["backlog", "blocked"].includes(task.status)
  : pendingUserItems(task).some((item) => item.ready));

export function WorkAttachments({ attachments }: { attachments: Attachment[] }) {
  const { text } = useTaskboardI18n();
  return <ul className="agentboard-attachments">{attachments.map((attachment) => <li key={attachment.id}>
    <span>{attachment.filename}<small>{Math.ceil(attachment.size / 1024)} KB</small></span>
    <a href={resolveTaskboardUrl(`/api/attachments/${encodeURIComponent(attachment.id)}/content`)} target="_blank" rel="noopener noreferrer">{text("查看", "View")}</a>
    <a href={resolveTaskboardUrl(`/api/attachments/${encodeURIComponent(attachment.id)}/download`)} download={attachment.filename}>{text("下载", "Download")}</a>
  </li>)}</ul>;
}

function ChecklistRow({ item, busy, attachments, onSave, onUpload, onRemove }: {
  item: ChecklistItem; busy: boolean; attachments: Attachment[];
  onSave: (changes: Partial<ChecklistItem>) => Promise<void>;
  onUpload: (file: File) => Promise<void>; onRemove: () => Promise<void>;
}) {
  const { text } = useTaskboardI18n();
  const [title, setTitle] = useState(item.title);
  const [note, setNote] = useState(item.note);
  const titleDirty = useRef(false);
  const noteDirty = useRef(false);
  useEffect(() => { if (!titleDirty.current) setTitle(item.title); }, [item.title]);
  useEffect(() => { if (!noteDirty.current) setNote(item.note); }, [item.note]);
  return <div className={`taskdock-checklist-row is-${item.status}`} aria-busy={busy}>
    <div className="taskdock-checklist-line">
      <label className="taskdock-check-control"><input type="checkbox" aria-label={text(`完成：${item.title}`, `Complete: ${item.title}`)} checked={item.status === "done"} disabled={busy} onChange={(event) => void onSave({ status: event.target.checked ? "done" : "pending" })} /></label>
      <span className="taskdock-check-title">{item.title}</span>
      <span className="taskdock-executor">{item.executor === "user" ? text("我做", "I'll do it") : text("Agent 做", "Agent")}</span>
      <span className={`taskdock-result is-${item.status}`}>{item.status === "done" ? text("已完成", "Done") : item.status === "issue" ? text("有问题", "Needs attention") : item.ready ? text("未完成", "Incomplete") : text("尚未就绪", "Not ready")}</span>
    </div>
    {item.note && <div className="taskdock-check-note"><MarkdownDocument value={item.note} /></div>}
    <WorkAttachments attachments={attachments.filter((attachment) => item.attachmentIds.includes(attachment.id))} />
    <details className="taskdock-item-editor"><summary>{text("备注、素材与编辑", "Notes, materials, and editing")}</summary>
      <label>{text("事项", "Item")}<input value={title} onChange={(event) => { titleDirty.current = true; setTitle(event.target.value); }} onBlur={() => {
        if (title.trim() && title !== item.title) void onSave({ title }).then(() => { titleDirty.current = false; });
      }} disabled={busy} /></label>
      <div className="taskdock-form-row">
        <label>{text("执行者", "Executor")}<select value={item.executor} disabled={busy} onChange={(event) => void onSave({ executor: event.target.value as ChecklistItem["executor"] })}><option value="user">{text("我做", "I'll do it")}</option><option value="agent">{text("Agent 做", "Agent")}</option></select></label>
        <label>{text("结果", "Result")}<select aria-label={text(`结果：${item.title}`, `Result: ${item.title}`)} value={item.status} disabled={busy} onChange={(event) => void onSave({ status: event.target.value as ChecklistItem["status"] })}><option value="pending">{text("未完成", "Incomplete")}</option><option value="done">{text("已完成", "Done")}</option><option value="issue">{text("有问题", "Needs attention")}</option></select></label>
      </div>
      <label className="taskdock-ready"><input type="checkbox" checked={item.ready} disabled={busy} onChange={(event) => void onSave({ ready: event.target.checked })} />{text("现在可以开始", "Ready to start")}</label>
      <label>{text("操作说明、测试反馈或素材位置", "Instructions, feedback, or material locations")}<textarea rows={3} value={note} onChange={(event) => { noteDirty.current = true; setNote(event.target.value); }} onBlur={() => {
        if (note !== item.note) void onSave({ note }).then(() => { noteDirty.current = false; });
      }} placeholder={text("离开输入框时自动保存；支持 Markdown", "Saves when you leave the field. Supports Markdown.")} disabled={busy} /></label>
      <div className="taskdock-work-actions"><label className="taskdock-upload">{text("添加素材", "Add materials")}<input type="file" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) void onUpload(file); event.target.value = ""; }} /></label><button type="button" disabled={busy} onClick={() => void onRemove()}>{text("删除此项", "Delete item")}</button></div>
    </details>
  </div>;
}

export function TaskdockWork({ task, onChanged, userOnly = false, onViewHistory }: { task: Task; onChanged: (task: Task) => void; userOnly?: boolean; onViewHistory?: () => void }) {
  const { locale, text } = useTaskboardI18n();
  const latestTask = useRef(task);
  latestTask.current = task;
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [executor, setExecutor] = useState<ChecklistItem["executor"]>("user");
  const [ready, setReady] = useState(true);
  const [remark, setRemark] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [comments, setComments] = useState<Comment[]>([]);
  const [artifacts, setArtifacts] = useState<Artifact[]>([]);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [feedbackLoaded, setFeedbackLoaded] = useState(false);
  const [contextLoaded, setContextLoaded] = useState(false);
  const hasItemAttachments = (task.checklist ?? []).some((item) => item.attachmentIds.length > 0);

  useEffect(() => {
    const needAttachments = !userOnly || hasItemAttachments || feedbackOpen;
    const needComments = userOnly && feedbackOpen;
    const needArtifacts = userOnly && contextOpen;
    if (!needAttachments && !needComments && !needArtifacts) return;
    const controller = new AbortController();
    void Promise.all([
      needAttachments ? listAttachments(task.id, controller.signal) : Promise.resolve(null),
      needComments ? listComments(task.id, controller.signal) : Promise.resolve(null),
      needArtifacts ? listArtifacts(task.id, controller.signal) : Promise.resolve(null),
    ]).then(
      ([files, notes, outputs]) => {
        if (files) setAttachments(files);
        if (notes) { setComments(notes); setFeedbackLoaded(true); }
        if (outputs) { setArtifacts(outputs); setContextLoaded(true); }
      },
      (cause: Error) => { if (cause.name !== "AbortError") setError(cause.message); },
    );
    return () => controller.abort();
  }, [task.id, task.activityKey, userOnly, hasItemAttachments, feedbackOpen, contextOpen]);

  async function run(action: () => Promise<Task | void>) {
    if (saving.current) return;
    saving.current = true; setBusy(true); setError(""); setMessage(text("保存中…", "Saving…"));
    try {
      const next = await action();
      const saved = next ?? await getTask(task.id);
      latestTask.current = saved;
      onChanged(saved);
      setMessage(text("已保存到任务与操作历史", "Saved to the task and activity history"));
    } catch (cause) {
      setMessage(""); setError(cause instanceof Error ? cause.message : text("保存失败", "Could not save"));
    } finally { saving.current = false; setBusy(false); }
  }
  const save = (item: ChecklistItem, changes: Partial<ChecklistItem>) => run(() => saveChecklistItem(latestTask.current, item.id, changes));
  async function addItem(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      const next = await saveChecklistItem(latestTask.current, null, { title, executor, ready });
      setTitle(""); return next;
    });
  }
  const items = (task.checklist ?? []).filter((item) => !userOnly || item.executor === "user");
  const current = items.filter((item) => item.ready && item.status !== "done");
  const later = items.filter((item) => !item.ready && item.status !== "done");
  const done = items.filter((item) => item.status === "done");
  const row = (item: ChecklistItem) => <ChecklistRow key={item.id} item={item} busy={busy} attachments={attachments} onSave={(changes) => save(item, changes)} onRemove={() => run(() => saveChecklistItem(latestTask.current, item.id, {}, true))} onUpload={(file) => run(async () => {
    const attachment = await uploadAttachment(task.id, file, "attachment");
    return saveChecklistItem(latestTask.current, item.id, { attachmentIds: [...item.attachmentIds, attachment.id] });
  })} />;

  return <div className="taskdock-work">
    <div className="taskdock-work-heading"><div><h3>{userOnly ? text("需要我完成", "My checklist") : text("任务清单", "Task checklist")}</h3><p>{text(`${done.length}/${items.length} 已完成 · 勾选不会自动验收任务`, `${done.length}/${items.length} complete. Task acceptance is a separate action.`)}</p></div><span role="status" className="taskdock-save-state">{message}</span></div>
    {error && <p className="agentboard-error" role="alert">{error}</p>}
    <div className="taskdock-checklist">{current.map(row)}{items.length === 0 && <p className="taskdock-muted">{text("添加测试项、素材准备或其他执行步骤。", "Add testing, preparation, or other steps.")}</p>}</div>
    {later.length > 0 && <details className="taskdock-check-group"><summary>{text(userOnly ? "后续需要我" : "后续需要处理", "Not ready")} · {later.length}</summary>{later.map(row)}</details>}
    {done.length > 0 && <details className="taskdock-check-group"><summary>{text("已完成", "Done")} · {done.length}</summary>{done.map(row)}</details>}
    <details className="taskdock-add-disclosure"><summary>{text("添加清单项", "Add checklist item")}</summary><form className="taskdock-add-item" onSubmit={(event) => void addItem(event)}>
      <label>{text("添加清单项", "Add checklist item")}<input value={title} onChange={(event) => setTitle(event.target.value)} placeholder={text("例如：试玩角色切换，确认待命状态保留", "Example: Switch characters and verify the standby status is retained")} maxLength={1000} required disabled={busy} /></label>
      <div className="taskdock-work-actions"><label>{text("执行者", "Executor")}<select value={executor} onChange={(event) => setExecutor(event.target.value as ChecklistItem["executor"])} disabled={busy}><option value="user">{text("我做", "I'll do it")}</option><option value="agent">{text("Agent 做", "Agent")}</option></select></label><label className="taskdock-ready"><input type="checkbox" checked={ready} onChange={(event) => setReady(event.target.checked)} disabled={busy} />{text("现在可以开始", "Ready to start")}</label><button type="submit" disabled={busy || !title.trim()}>{text("添加", "Add")}</button></div>
    </form></details>
    {userOnly ? <details className="taskdock-context" open={feedbackOpen} onToggle={(event) => setFeedbackOpen(event.currentTarget.open)}><summary>{text("反馈与素材", "Feedback and materials")}</summary>
      <div className="taskdock-recent-heading"><span>{feedbackLoaded ? text(`最近 ${Math.min(3, comments.length)} 条评论`, "Recent comments") : text("加载评论中…", "Loading comments…")}</span>{onViewHistory && <button type="button" onClick={onViewHistory}>{text("查看完整历史", "View full history")}</button>}</div>
      {comments.slice(-3).map((comment) => <article className="taskdock-remark" key={comment.id}><small>{comment.authorName} · {new Date(comment.createdAt).toLocaleString(locale)}</small><MarkdownDocument value={comment.body} /></article>)}
      <form onSubmit={(event) => { event.preventDefault(); void run(async () => { await createComment(task.id, remark); setRemark(""); }); }}>
        <label>{text("任务备注", "Task note")}<textarea value={remark} onChange={(event) => setRemark(event.target.value)} rows={3} placeholder={text("记录测试现象、准备进度或素材所在路径", "Record observations, progress, or material locations")} disabled={busy} /></label>
        <div className="taskdock-work-actions"><button type="submit" disabled={busy || !remark.trim()}>{text("添加备注", "Add note")}</button><label className="taskdock-upload">{text("上传任务素材", "Upload task materials")}<input type="file" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) void run(async () => { await uploadAttachment(task.id, file, "attachment"); }); event.target.value = ""; }} /></label></div>
      </form>
      <WorkAttachments attachments={attachments} />
    </details> : onViewHistory ? <div className="taskdock-work-history-link"><span>{text("如需补充讨论或查看变更记录，请在历史分区发表评论。", "Use History to leave comments or see changes.")}</span><button type="button" onClick={onViewHistory}>{text("前往历史与评论", "Open history and comments")}</button></div> : null}
    {userOnly && <details className="taskdock-context" open={contextOpen} onToggle={(event) => setContextOpen(event.currentTarget.open)}><summary>{text("任务说明与 Agent 产出", "Task description and agent results")}</summary><MarkdownDocument value={task.description || text("暂无说明", "No description")} />{!contextLoaded ? <p className="taskdock-muted">{text("加载产出中…", "Loading results…")}</p> : artifacts.map((artifact) => <article className="agentboard-artifact" key={artifact.id}><strong>{artifact.title}</strong>{artifact.content && <MarkdownDocument value={artifact.content} />}{artifact.attachmentId ? <a href={resolveTaskboardUrl(`/api/attachments/${encodeURIComponent(artifact.attachmentId)}/content`)} target="_blank" rel="noopener noreferrer">{text("查看产出 ↗", "View result ↗")}</a> : artifact.url && /^https?:\/\//.test(artifact.url) ? <a href={artifact.url} target="_blank" rel="noopener noreferrer">{text("查看产出 ↗", "View result ↗")}</a> : null}</article>)}</details>}
  </div>;
}

function PersonalTask({ task, onChanged, onOpen }: { task: Task; onChanged: (task: Task) => void; onOpen: (task: Task, section?: DetailSection) => void }) {
  const { language, text } = useTaskboardI18n();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function changeStatus(status: Task["status"]) {
    setBusy(true); setError("");
    try { onChanged(await updateTask(task, { title: task.title, description: task.description, status, priority: task.priority, labels: task.labels, developmentContext: task.developmentContext, startDate: task.startDate, dueDate: task.dueDate, recurrence: task.recurrence })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : text("更新失败", "Could not update")); }
    finally { setBusy(false); }
  }
  return <article className="taskdock-personal-task">
    <header><div><small>{task.identifier} · {taskExecutor(task) === "user" ? text("我负责", "Assigned to me") : text("Agent 负责", "Assigned to an agent")}</small><h2>{task.title}</h2></div><button type="button" onClick={() => onOpen(task)}>{text("打开完整任务", "Open task details")}</button></header>
    {taskExecutor(task) === "user" && <label className="taskdock-personal-status">{text("任务状态", "Task status")}<select aria-label={text(`${task.identifier} 任务状态`, `${task.identifier} status`)} value={task.status} disabled={busy} onChange={(event) => void changeStatus(event.target.value as Task["status"])}>{["backlog", "todo", "in_progress", "in_review", "done", "blocked", "canceled"].map((status) => <option key={status} value={status}>{taskStatusLabel(language, status as Task["status"])}</option>)}</select></label>}
    {error && <p role="alert" className="agentboard-error">{error}</p>}
    <TaskdockWork task={task} onChanged={onChanged} onViewHistory={() => onOpen(task, "history")} userOnly />
  </article>;
}

export function TaskdockPersonalView({ tasks, onChanged, onOpen }: { tasks: Task[]; onChanged: (task: Task) => void; onOpen: (task: Task, section?: DetailSection) => void }) {
  const { text } = useTaskboardI18n();
  const priorities = ["urgent", "high", "medium", "low", "none"];
  const mine = tasks.filter(needsUser).sort((a, b) => priorities.indexOf(a.priority) - priorities.indexOf(b.priority) || a.updatedAt.localeCompare(b.updatedAt));
  const ready = mine.filter(readyForUser);
  const later = mine.filter((task) => !ready.includes(task));
  return <div className="taskdock-personal-view"><div className="taskdock-personal-heading"><h2>{text("等我处理", "For me")} <span>{ready.length}</span></h2><p>{text("完成自己的事项，记录反馈和素材。Agent 会在你安排它工作时读取最新进展。", "Complete your items and add feedback or materials. Agents will see the latest progress when you assign work to them.")}</p></div>
    {ready.length === 0 && <div className="taskdock-personal-empty">{text("当前没有可以开始的事项。后续事项会在就绪后出现在这里。", "Nothing is ready to start. Items will appear here when they are ready.")}</div>}
    {ready.map((task) => <PersonalTask key={task.id} task={task} onChanged={onChanged} onOpen={onOpen} />)}
    {later.length > 0 && <details className="taskdock-personal-later"><summary>{text("尚未就绪", "Not ready")} · {later.length}</summary>{later.map((task) => <PersonalTask key={task.id} task={task} onChanged={onChanged} onOpen={onOpen} />)}</details>}
  </div>;
}
