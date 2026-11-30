[English](README.md) | [简体中文](README.zh-CN.md)

# TaskDock

TaskDock 是自托管的任务看板，供一个人与多个 AI Agent 协作。你在网页上写清任务和验收标准，Agent 通过 MCP 或 REST 认领任务、完成工作并交回成果，由你验收或退回。

TaskDock 是 [Codex Taskboard](https://github.com/chuspeeism/dashi-taskboard) 的衍生项目（fork），独立维护，作为独立的 Web 服务运行，不依赖 Codex 桌面端。原有 Codex 启动器、侧边栏注入和 Cloudflare 模式保留为可选集成。

## 人与 Agent 如何分工

| 角色 | 负责 |
| --- | --- |
| 你，在网页上 | 新建项目和任务、撰写项目说明、指定执行者、查看成果、验收或退回。 |
| 每个 Agent，通过 MCP 或 REST | 读取项目说明和任务历史、认领可执行任务、执行、评论、提交成果、交回任务并释放认领。 |
| TaskDock | 维护同一份共享状态：状态、当前认领、版本、评论、成果和附件。 |

- 每个独立执行者（Codex 会话、Claude Code、脚本或其他 Agent 客户端）使用自己的 Agent 身份和 Key。Key 标识当前认领者，不是共享账号。
- 状态与认领分离。任务处于待验收且没有认领者，表示成果已交回、等待你处理，而不是被放弃。
- 写入使用乐观版本控制：读取会返回当前 `version`，认领、更新和释放都要带回该版本，避免两个 Agent 互相覆盖。
- 只有你能验收。Agent 把完成的任务转入待验收后即停止，除非你明确要求标记为已完成。

## 任务生命周期

| 状态 | 含义 | 由谁推进 |
| --- | --- | --- |
| `backlog` 待立项 | 已记录，尚未排期。 | 你，在排期时 |
| `todo` 待办 | 已批准开始，可被认领。 | 你创建；Agent 认领 |
| `in_progress` 进行中 | 已被认领，正在执行。 | 认领该任务的 Agent |
| `in_review` 待验收 | 已交回成果。 | Agent 交回；你验收或退回 |
| `done` 已完成 | 已验收。 | 仅你 |

退回会把任务放回 `todo`，同时保留你的意见和此前的成果，下一个 Agent 可以先读这两部分再重新认领。

## 快速开始

用 Docker Compose 启动最快。完整要求、本地 Node.js 运行、数据导入和生产部署见[部署说明](docs/taskdock-deployment.md)。

在 `compose.yaml` 旁创建 `.env`：

```dotenv
TASKDOCK_USER_KEY=replace-with-a-long-random-admin-key
TASKDOCK_SESSION_SECRET=replace-with-a-long-random-session-secret
TASKDOCK_PORT=47823
```

然后启动服务并打开看板：

```bash
docker compose up --build -d
# http://localhost:47823
```

两个密钥都可以用 `openssl rand -hex 32` 生成。`TASKDOCK_USER_KEY` 是唯一的网页登录 Key。请保管好 `.env` 和 `taskdock-data/`。Compose 默认只绑定宿主机回环地址；对外提供服务前应加一层 HTTPS 反向代理，因为登录 Key 和 Agent Key 都会通过请求头传输。在 Linux 主机上，首次启动前让 UID 1000 可写数据目录：

```bash
mkdir -p taskdock-data && sudo chown 1000:1000 taskdock-data
```

如需从源码运行，使用[本地 Node.js 示例](docs/taskdock-deployment.md#local-nodejs-example)。

## 创建第一个任务

1. 打开看板，用 `TASKDOCK_USER_KEY` 的值登录。
2. 在 **管理设置 → 项目** 新建项目。项目 ID 是 Agent 和 API 使用的稳定标识。
3. 打开项目，选择 **新建任务**。填写描述，执行者选 **Agent 做**，状态保存为 **待办**。
4. 建议同时填写项目共享文档，写明背景、计划和约定。每个 Agent 开始前都会先读它。

[本地测试案例](docs/taskdock-deployment.md#walk-through-a-local-task)是已经跑通的完整示例，包含退回修改后重新提交并验收。

## 接入 Agent

1. 在 **管理设置 → Agent 身份** 为每个独立执行者创建一个身份。Key 只显示一次，请存入该 Agent 客户端的凭据设置，不要写进提示词、任务正文或评论。
2. 在 **接入说明** 中选择 **安装 Skill**，再用 **复制给 Agent** 获取安装提示词。提示词会给出可公开下载的 Skill 文件，以及 MCP 和 REST 地址，但不会包含 Key。
3. 客户端用 Streamable HTTP 连接 `https://<你的域名>/mcp`，并发送 `Authorization: Bearer <Agent Key>`。REST 接口使用同一个请求头。
4. 让 Agent 开始工作。首次读取顺序是 `list_projects` → `get_project_readme` → `list_tasks` → `get_task_context`，随后用返回的任务 ID 和版本认领。

MCP 初始化、工具列表和只读业务读取都要求认证。Skill 文件公开，但仅安装 Skill 不会获得任何访问权限。Agent Key 可以调用全部管理和任务 REST 接口，包括项目和 Agent 管理，请按该身份的管理员凭据来保管。

## 成果交接与验收

Agent 用 `submit_artifact` 记录成果（文本或文件），用 `add_comment` 写交接说明，用 `update_task` 把任务转为 `in_review`，再释放认领。在任务详情中打开 **成果**：

- **确认完成** 将任务置为 `done`。
- **退回修改** 将任务放回 `todo`，保留你的意见和已有成果。

## 接口

| 接口 | 用途 |
| --- | --- |
| 网页看板 | 项目、任务、Agent 身份、验收、成果和附件。 |
| MCP `/mcp` | Agent 工作流：`list_projects`、`get_project_readme`、`save_project_readme`、`list_tasks`、`get_task`、`get_task_context`、`claim_task`、`release_task`、`update_task`、`add_comment`、`submit_artifact` 以及清单工具。 |
| REST `/api/*` | 网页和 MCP 背后的数据接口，以及项目和 Agent 管理。 |
| Skill `skills/taskdock-collaboration/SKILL.md` | 指导客户端完成读取、认领和交接的说明，由运行中的服务公开提供。 |

REST 路由和认证细节见[API 与 Agent 接入](docs/taskdock-deployment.md#api-and-agent-access)。

## 运维

- **数据**：`TASKDOCK_DATA_DIR`（默认 `.data`，Docker 中为 `/data`）下有一个 SQLite 数据库和 `attachments/` 目录。备份时需要一起备份。
- **健康检查**：`GET /health` 返回 `{"status":"ok"}`。
- **配置**：`TASKDOCK_USER_KEY`、`TASKDOCK_SESSION_SECRET`、`TASKDOCK_DATA_DIR`、`TASKDOCK_HOST`、`TASKDOCK_PORT`。默认值和部署注意事项见部署说明。
- **升级**：停止服务，保留数据目录，重新构建并启动。数据库结构会在首次启动时升级。
- **导入**：`node scripts/import-local-data.mjs <旧数据目录> ./taskdock-data` 可迁移已有的本地 Taskboard 数据。
- **生产部署**：`node scripts/deploy-taskdock.mjs --ref <commit>`，详见[部署说明](docs/taskdock-deployment.md#deploy-the-existing-homelab-service)。

## 可选集成

TaskDock 保留了 Codex Taskboard 的集成能力，供希望在 Codex 桌面端内使用看板，或在云端部署的用户选用：

- **Codex 桌面启动器与注入**：在独立 Codex 窗口中打开 TaskDock、注入侧边栏面板，或构建桌面 App。见 [Codex 桌面集成](docs/codex-desktop-integration.md)。
- **Cloudflare 协作**：以 Worker、D1 和 R2 运行看板，供两名受信任的协作者使用。见[云端协作](docs/cloud-collaboration.md)。
- **原有本地运行时与 CLI**：`npm start`、`taskctl`、局域网模式、桌面打包及其配置都在集成文档中说明，独立版 TaskDock 不需要它们。

![Codex Taskboard 集成截图](docs/assets/codex-taskboard.png)

## 开发

```bash
npm ci
npm run build:web
npm run check
```

`npm run dev` 会启动带实时重载的 Vite UI。独立服务本身用 `node server/taskdock-server.mjs` 运行，参见[本地 Node.js 示例](docs/taskdock-deployment.md#local-nodejs-example)。

## Markdown

任务描述、评论和成果支持 GFM，包括表格和任务列表。`mermaid` 围栏代码块会在查看器加载后渲染成只读图；渲染失败时仍可阅读原始图表源码。Markdown HTML 注释（例如 `<!-- trace-analysis:v1 ... -->`）不会出现在渲染后的正文中，且不会启用原始 HTML。

## 上游与许可

TaskDock 衍生自 [Codex Taskboard](https://github.com/chuspeeism/dashi-taskboard)，原作者为 [@chuspeeism](https://github.com/chuspeeism)，继续沿用 Apache-2.0 [许可](LICENSE)。本仓库维护于 [ARay-lab/TaskDock](https://github.com/ARay-lab/TaskDock)。

独立版 TaskDock 服务、Docker 部署和 Agent 身份模型在本仓库维护。Codex 集成能力继承自上游；原始本地看板及其 Codex 相关更新请关注 [Codex Taskboard](https://github.com/chuspeeism/dashi-taskboard)。

感谢 [Lingshan21](https://github.com/Lingshan21)：

- 在 [#371](https://github.com/chuspeeism/dashi-taskboard/pull/371) 中提出并初步实现按父任务计算项目完成度，使顶层父任务不受子任务数量影响、权重一致。
- 在 [#372](https://github.com/chuspeeism/dashi-taskboard/pull/372) 中提出并初步实现优先级整理。最终看板排序控件按维护者要求调整，未采用提议中的优先级泳道。
