import { useTaskboardI18n } from "./i18n";
import { useState, type FormEvent } from "react";
import {
  archiveTaskdockProject, createProject, createTaskdockAgent, deleteProject, deleteTaskdockAgent,
  issueTaskdockKey, restoreTaskdockProject, revokeTaskdockKey, updateTaskdockAgent,
  type TaskdockAgent,
} from "./api";
import type { Project, Task } from "./types";
import { PlusIcon, ProjectIcon } from "./components/SemanticIcons";
import { TaskdockDialog } from "./components/TaskdockDialog";
import "./TaskdockSettings.css";

interface Props {
  projects: Project[];
  agents: TaskdockAgent[];
  tasks: Task[];
  reload: () => Promise<void>;
}

interface ConfirmAction {
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  execute: () => Promise<void>;
}

export function TaskdockSettings({ projects, agents, tasks, reload }: Props) {
  const { locale, text } = useTaskboardI18n();
  const [category, setCategory] = useState<"projects" | "agents" | "connection">("projects");
  const [form, setForm] = useState<"project" | "agent" | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [projectName, setProjectName] = useState("");
  const [projectId, setProjectId] = useState("");
  const [agentName, setAgentName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [issuedKey, setIssuedKey] = useState<{ agent: string; key: string } | null>(null);
  const [keyCopied, setKeyCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [installCopied, setInstallCopied] = useState(false);
  const [promptMode, setPromptMode] = useState<"install" | "update">("install");
  const serverUrl = window.location.origin;
  const installPrompt = text(`请安装 TaskDock 协作 Skill，并在我指定的项目任务中使用它。\n\nSkill 文件：${serverUrl}/skills/taskdock-collaboration/SKILL.md\nTaskDock API 地址：${serverUrl}\n远程 MCP 地址：${serverUrl}/mcp\n\n请下载 SKILL.md，按你当前 Agent 客户端的 Skill 安装方式保存为 taskdock-collaboration/SKILL.md 并启用。如果客户端不支持安装 Skill，请先阅读该文件并遵循其中的协作流程。\n\n每个独立执行者使用独立 Agent 身份和 Key，不与其他并行执行者共用身份。显示名称可修改，内部 ID 由系统生成并保持稳定。\n\nAPI Key 由我自行在你的凭据或环境配置中设置，不会放在这段文字里。使用 REST 或 MCP 时以 Authorization: Bearer <API Key> 认证。不要把 Key 写入聊天、Skill 文件、任务、评论或日志。配置完成后，先只读调用 GET /api/projects 验证连接，再等待我指定任务。`, `Please install the TaskDock collaboration skill and use it for the project tasks I assign.

Skill file: ${serverUrl}/skills/taskdock-collaboration/SKILL.md
TaskDock API: ${serverUrl}
Remote MCP: ${serverUrl}/mcp

Download SKILL.md and install it as taskdock-collaboration/SKILL.md using your client's skill installation method. If your client cannot install skills, read the file and follow its workflow.

Use a separate agent identity and key for each independent executor. Display names can change. The system-generated internal ID stays the same.

I will configure the API key in your credential store or environment. Authenticate REST or MCP with Authorization: Bearer <API Key>. Keep the key out of chats, skill files, tasks, comments, and logs. Verify the connection with a read-only GET /api/projects, then wait for an assignment.`);

  const updatePrompt = text(`请更新你已安装的 TaskDock 协作 Skill，并在后续 TaskDock 工作中使用最新版。\n\nSkill 文件：${serverUrl}/skills/taskdock-collaboration/SKILL.md\nTaskDock API 地址：${serverUrl}\n远程 MCP 地址：${serverUrl}/mcp\n\n请从以上地址重新下载最新版 SKILL.md，找到当前客户端已安装的 taskdock-collaboration/SKILL.md 并覆盖旧版，然后重新读取、核对安装内容与服务器一致，并遵循其中的协作流程。如果客户端不支持安装 Skill，请直接阅读最新版并遵循其中流程。\n\n保留现有服务器地址、Agent 身份和 API Key 配置，不要重新创建身份或重置 Key，也不要输出 Key。使用远程 MCP 时请刷新工具列表；若客户端没有刷新入口，请重新连接 TaskDock MCP。\n\n更新后请报告 Skill 的安装位置、内容核对和 MCP 刷新结果，再等待我指定任务。`, `Please update your installed TaskDock collaboration skill.

Skill file: ${serverUrl}/skills/taskdock-collaboration/SKILL.md
TaskDock API: ${serverUrl}
Remote MCP: ${serverUrl}/mcp

Download the current SKILL.md and replace your installed taskdock-collaboration/SKILL.md. Re-read the installed file, verify it matches the server copy, and follow its workflow. If your client cannot install skills, read the current file directly.

Keep your existing server URL, agent identity, and API key configuration. Refresh the remote MCP tools or reconnect if your client has no refresh option.

Report the installation path, file verification, and MCP refresh result, then wait for an assignment.`);
  const activePrompt = promptMode === "install" ? installPrompt : updatePrompt;

  const claimedCountByAgent = new Map<string, number>();
  for (const task of tasks) {
    if (task.claimedBy && !task.archivedAt && !["done", "canceled"].includes(task.status)) {
      claimedCountByAgent.set(task.claimedBy.id, (claimedCountByAgent.get(task.claimedBy.id) ?? 0) + 1);
    }
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try { await action(); await reload(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : text("操作失败", "Action failed")); }
    finally { setBusy(false); }
  }

  function startEdit(agent: TaskdockAgent) {
    setForm("agent");
    setEditing(agent.id);
    setAgentName(agent.name);
    setIssuedKey(null);
    setKeyCopied(false);
  }

  async function submitProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await run(async () => {
      await createProject({ id: projectId.trim(), name: projectName.trim(), workspacePath: null });
      setForm(null); setProjectId(""); setProjectName(""); setNotice(text("项目已创建", "Project created"));
    });
  }

  async function submitAgent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await run(async () => {
      const input = { name: agentName.trim() };
      if (editing) await updateTaskdockAgent({ ...input, id: editing });
      else {
        const result = await createTaskdockAgent(input);
        setIssuedKey({ agent: result.agent.name, key: result.key });
        setKeyCopied(false);
      }
      setForm(null); setEditing(null); setAgentName("");
      setNotice(editing ? text("Agent 已更新", "Agent updated") : text("Agent 与 API Key 已创建", "Agent and API key created"));
    });
  }

  async function copyInstallPrompt() {
    try { await navigator.clipboard.writeText(activePrompt); setInstallCopied(true); }
    catch { setError(text("复制失败，请手动选择下面的文字复制", "Could not copy. Select and copy the text below.")); }
  }

  async function copyIssuedKey(key: string) {
    try { await navigator.clipboard.writeText(key); setKeyCopied(true); }
    catch { setError(text("复制 Key 失败，请手动选中上方密钥复制", "Could not copy. Select and copy the key above.")); }
  }

  function closeForm() { setForm(null); setEditing(null); setAgentName(""); setError(""); }

  async function runConfirmed() {
    if (!confirmAction || busy) return;
    const action = confirmAction;
    setConfirmAction(null);
    await run(action.execute);
  }

  const shownProjects = projects.filter((project) => project.id !== "local" || project.issueCount > 0);
  return <div className="taskdock-settings settings-layout"><div className="settings-page">
    <nav className="settings-navigation" aria-label={text("设置分类", "Settings categories")}>
      {([ ["projects", text("项目", "Projects")], ["agents", text("Agent 身份", "Agents")], ["connection", text("接入说明", "Setup")] ] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={category === value} onClick={() => setCategory(value)}>{label}{value !== "connection" && <span>{value === "projects" ? shownProjects.length : agents.length}</span>}</button>)}
    </nav>
    {error && !form && <div className="agentboard-error" role="alert">{error}</div>}
    {notice && <div className="taskdock-notice" role="status">{notice}</div>}
    <section className="settings-section" aria-label={category === "projects" ? text("项目管理", "Project management") : category === "agents" ? text("Agent 身份管理", "Agent management") : text("Agent 接入说明", "Agent setup")}>
      <header className="settings-section-heading">
        <div><h2>{category === "projects" ? text("项目", "Projects") : category === "agents" ? text("Agent 身份", "Agents") : text("Agent 接入说明", "Agent setup")}</h2><p>{category === "projects" ? text("管理工作区中的项目，查看任务数量与归档状态。", "Manage workspace projects and view task counts and archive status.") : category === "agents" ? text("每个独立执行者使用自己的身份和 API Key。", "Each independent agent uses its own identity and API key.") : text("将 TaskDock 协作 Skill 接入你的 Agent 客户端。", "Connect the TaskDock collaboration skill to your agent client.")}</p></div>
        {category !== "connection" && <button type="button" className="settings-primary" disabled={busy} onClick={() => { setError(""); setEditing(null); setAgentName(""); setForm(category === "projects" ? "project" : "agent"); }}><PlusIcon size={16} />{category === "projects" ? text("新建项目", "New project") : text("新建 Agent", "New agent")}</button>}
      </header>
      {category === "projects" && (shownProjects.length === 0 ? (
        <div className="settings-empty">
          <strong>{text("暂无项目", "No projects")}</strong>
          <p>{text("点击右上角「新建项目」创建第一个工作区项目。", "Select New project to create your first workspace project.")}</p>
        </div>
      ) : (
        <table className="settings-table settings-project-table"><thead><tr><th>{text("项目名称", "Project name")}</th><th>{text("状态", "Status")}</th><th>{text("任务数", "Tasks")}</th><th>{text("操作", "Action")}</th></tr></thead><tbody>
          {shownProjects.map((project) => <tr key={project.id} className={project.archivedAt ? "is-archived" : ""}>
            <td><div className="settings-identity"><span className="settings-symbol" aria-hidden="true"><ProjectIcon size={18} /></span><div><strong>{project.id === "local" ? text("未分类任务", "Uncategorized tasks") : project.name}</strong><small>{project.id}</small></div></div></td>
            <td><span className={project.archivedAt ? "settings-status archived" : "settings-status"}>{project.archivedAt ? text("已归档", "Archived") : text("活跃", "Active")}</span></td>
            <td className="settings-task-count">{project.issueCount}<span className="settings-task-count-unit">{text(" 个任务", project.issueCount === 1 ? " task" : " tasks")}</span></td><td><div className="taskdock-item-actions">{project.id !== "local" && <><button type="button" disabled={busy} onClick={() => void run(async () => { if (project.archivedAt) await restoreTaskdockProject(project.id); else await archiveTaskdockProject(project.id); setNotice(project.archivedAt ? text("项目已恢复", "Project restored") : text("项目已归档", "Project archived")); })}>{project.archivedAt ? text("恢复", "Restore") : text("归档", "Archive")}</button><button type="button" className="taskdock-danger" disabled={busy || project.issueCount > 0} title={project.issueCount > 0 ? text("仅支持删除空项目，请先清理或归档任务", "Only empty projects can be deleted") : text("删除空项目", "Delete empty project")} onClick={() => setConfirmAction({
              title: text(`删除项目「${project.name}」`, `Delete project “${project.name}”`),
              description: text("删除后将无法恢复该空项目。确定要继续吗？", "This empty project will be permanently deleted. Continue?"),
              confirmLabel: text("确认删除", "Confirm deletion"),
              danger: true,
              execute: async () => { await deleteProject(project.id); setNotice(text("项目已删除", "Project deleted")); },
            })}>{text("删除", "Delete")}</button></>}</div></td>
          </tr>)}
        </tbody></table>
      ))}
      {category === "agents" && <>
        {issuedKey && <div className="taskdock-issued-key" role="status">
          <div className="taskdock-issued-key-head">
            <div><strong>{text(`${issuedKey.agent} 的新 API Key`, `New API key for ${issuedKey.agent}`)}</strong><p>{text("请现在复制保存；关闭或离开此页后无法再次查看。", "Copy and save the key now. It is only shown once.")}</p></div>
            <button type="button" className="taskdock-issued-key-close" aria-label={text("关闭密钥提示", "Dismiss key notice")} onClick={() => { setIssuedKey(null); setKeyCopied(false); }}>×</button>
          </div>
          <code>{issuedKey.key}</code>
          <div className="taskdock-issued-key-actions">
            <button type="button" onClick={() => void copyIssuedKey(issuedKey.key)}>{keyCopied ? text("已复制 Key", "Key copied") : text("复制 Key", "Copy key")}</button>
          </div>
        </div>}
        {agents.length === 0 ? (
          <div className="settings-empty">
            <strong>{text("暂无 Agent 身份", "No agents")}</strong>
            <p>{text("点击右上角「新建 Agent」生成独立身份与 API Key，便于多个执行者并行协作。", "Select New agent to create an independent identity and API key.")}</p>
          </div>
        ) : (
          <table className="settings-table settings-agent-table"><thead><tr><th>Agent</th><th>API Key</th><th>{text("操作", "Action")}</th></tr></thead><tbody>{agents.map((agent) => {
            const activeClaims = claimedCountByAgent.get(agent.id) ?? 0;
            return <tr key={agent.id}>
              <td><div className="settings-identity"><span className="settings-symbol" aria-hidden="true">{Array.from(agent.name)[0]?.toLocaleUpperCase()}</span><div><strong>{agent.name}</strong><small>{agent.id}</small><small className={activeClaims > 0 ? "settings-agent-active" : ""}>{activeClaims > 0 ? text(`正在认领 ${activeClaims} 个任务`, `Active claims: ${activeClaims}`) : text("当前空闲", "Idle")}</small></div></div></td>
              <td><div className="settings-keys">{agent.keys.filter((key) => !key.revokedAt).map((key) => <div className="taskdock-key-row" key={key.id}><span><span className="taskdock-key-dot" aria-hidden="true" />{text("当前 Key", "Current key")} · {new Date(key.createdAt).toLocaleDateString(locale)}</span><button type="button" disabled={busy} onClick={() => setConfirmAction({
                title: text(`撤销 ${agent.name} 的 API Key`, `Revoke API key for ${agent.name}`),
                description: text("撤销后该 Key 将立即失效，正在使用此 Key 的 Agent 将无法再访问 TaskDock。", "This key will stop working immediately. Agents using it will lose access to TaskDock."),
                confirmLabel: text("确认撤销", "Confirm revocation"),
                danger: true,
                execute: async () => { await revokeTaskdockKey(agent.id, key.id); setNotice(text("Key 已撤销", "Key revoked")); },
              })}>{text("撤销", "Revoke")}</button></div>)}</div>{!agent.keys.some((key) => !key.revokedAt) && <span className="settings-muted">{text("无有效 Key", "No active keys")}</span>}</td>
              <td><div className="taskdock-item-actions"><button type="button" onClick={() => startEdit(agent)}>{text("编辑", "Edit")}</button><button type="button" disabled={busy} onClick={() => setConfirmAction({
                title: text(`重置 ${agent.name} 的 API Key`, `Reset API key for ${agent.name}`),
                description: text("系统将生成一把新 Key，原有 Key 会立即失效。", "A new key will be issued and the current key will stop working immediately."),
                confirmLabel: text("重置并生成新 Key", "Reset and issue new key"),
                execute: async () => { const result = await issueTaskdockKey(agent.id); setIssuedKey({ agent: agent.name, key: result.key }); setKeyCopied(false); setNotice(text("已生成新 API Key", "New API key issued")); },
              })}>{text("重置 Key", "Reset key")}</button><button type="button" className="taskdock-danger" disabled={busy} onClick={() => setConfirmAction({
                title: text(`删除 Agent「${agent.name}」`, `Delete agent “${agent.name}”`),
                description: text("删除后其 API Key 会立即失效，当前认领的任务将自动释放回到待办，历史操作与成果记录会保留。", "This agent's API key will stop working immediately. Claimed tasks will return to To do, and activity and results will be retained."),
                confirmLabel: text("确认删除", "Confirm deletion"),
                danger: true,
                execute: async () => { await deleteTaskdockAgent(agent.id); if (editing === agent.id) { setEditing(null); setAgentName(""); } setIssuedKey(null); setKeyCopied(false); setNotice(text("Agent 和 API Key 已删除", "Agent and API key deleted")); },
              })}>{text("删除", "Delete")}</button></div></td>
            </tr>;
          })}</tbody></table>
        )}
      </>}
      {category === "connection" && <div className="settings-connection"><div className="taskdock-onboarding-content"><div className="taskdock-prompt-options" role="group" aria-label={text("Skill 提示词用途", "Skill prompt type")}>{(["install", "update"] as const).map((mode) => <button key={mode} type="button" aria-pressed={promptMode === mode} onClick={() => { setPromptMode(mode); setInstallCopied(false); }}>{mode === "install" ? text("安装 Skill", "Install skill") : text("更新 Skill", "Update skill")}</button>)}</div><div className="taskdock-onboarding-head"><p>{promptMode === "install" ? text("复制这段文字发给 Agent，让它安装 Skill。API Key 由你在 Agent 环境中设置。", "Send this prompt to your agent to install the skill. Set the API key in the agent's environment.") : text("发给已安装 Skill 的 Agent，让它更新到服务器最新版，并保留现有身份和 Key 配置。", "Send this prompt to update an installed skill while keeping the current identity and key.")}</p><button type="button" onClick={() => void copyInstallPrompt()}>{installCopied ? text("已复制", "Copied") : promptMode === "install" ? text("复制给 Agent", "Copy install prompt") : text("复制更新提示词", "Copy update prompt")}</button></div><textarea aria-label={promptMode === "install" ? text("发给 Agent 的 Skill 安装说明", "Skill installation prompt") : text("发给 Agent 的 Skill 更新说明", "Skill update prompt")} readOnly value={activePrompt} rows={10} /><a href={`${serverUrl}/skills/taskdock-collaboration/SKILL.md`} target="_blank" rel="noopener noreferrer">{text("查看 Skill 文件 ↗", "View skill file ↗")}</a></div></div>}
    </section>
    {form && <TaskdockDialog className="agentboard-editor-backdrop settings-dialog-backdrop" labelledBy="settings-form-title" onClose={() => { if (!busy) closeForm(); }}><section className="agentboard-editor settings-dialog">
      <header><h2 id="settings-form-title">{form === "project" ? text("新建项目", "New project") : editing ? text("编辑 Agent", "Edit agent") : text("新建 Agent", "New agent")}</h2><button type="button" aria-label={text("关闭表单", "Close form")} disabled={busy} onClick={closeForm}>×</button></header>
      <form onSubmit={(event) => void (form === "project" ? submitProject(event) : submitAgent(event))}>
        {form === "project" ? <><label>{text("项目名称", "Project name")}<input data-dialog-autofocus value={projectName} onChange={(event) => setProjectName(event.target.value)} placeholder={text("例如：官网改版", "Example: Website redesign")} required /></label><label>{text("项目 ID", "Project ID")}<input value={projectId} onChange={(event) => setProjectId(event.target.value)} placeholder="website" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" required /></label></> : <label>{text("Agent 名称", "Agent name")}<input data-dialog-autofocus value={agentName} onChange={(event) => setAgentName(event.target.value)} placeholder={text("例如：Claude", "Example: Claude")} required /></label>}
        {error && <div className="agentboard-error" role="alert">{error}</div>}
        <footer><button type="button" disabled={busy} onClick={closeForm}>{text("取消", "Cancel")}</button><button type="submit" disabled={busy}>{busy ? text("保存中…", "Saving…") : form === "project" ? text("创建项目", "Create project") : editing ? text("保存 Agent", "Save agent") : text("创建 Agent 并生成 Key", "Create agent and issue key")}</button></footer>
      </form>
    </section></TaskdockDialog>}
    {confirmAction && <TaskdockDialog className="agentboard-editor-backdrop settings-dialog-backdrop" labelledBy="settings-confirm-title" onClose={() => { if (!busy) setConfirmAction(null); }}><section className="agentboard-editor settings-dialog settings-confirm-dialog">
      <header><h2 id="settings-confirm-title">{confirmAction.title}</h2><button type="button" aria-label={text("关闭确认框", "Close confirmation")} disabled={busy} onClick={() => setConfirmAction(null)}>×</button></header>
      <p className="settings-confirm-description">{confirmAction.description}</p>
      <footer>
        <button type="button" disabled={busy} onClick={() => setConfirmAction(null)}>{text("取消", "Cancel")}</button>
        <button type="button" data-dialog-autofocus className={confirmAction.danger ? "settings-danger-confirm" : "settings-primary"} disabled={busy} onClick={() => void runConfirmed()}>{confirmAction.confirmLabel}</button>
      </footer>
    </section></TaskdockDialog>}
  </div></div>;
}
