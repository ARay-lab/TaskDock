[English](README.md) | [简体中文](README.zh-CN.md)

# TaskDock

TaskDock is a self-hosted task board for one person working with several AI Agents. You write the task and the acceptance criteria in the browser; each Agent claims the task through MCP or REST, does the work, and hands back results for you to accept or return.

TaskDock is an independent project forked from [Codex Taskboard](https://github.com/chuspeeism/dashi-taskboard). It runs as a standalone Web service and does not require the Codex desktop app. The original Codex launcher, sidebar injection, and Cloudflare modes are kept as optional integrations.

## How the work is divided

| Who | Does |
| --- | --- |
| You, in the Web board | Create projects and tasks, write the project brief, set the executor, review results, accept or return work. |
| Each Agent, through MCP or REST | Read project context and task history, claim eligible work, execute, comment, submit results, hand the task back, release the claim. |
| TaskDock | Keeps one shared state: status, current claim, versions, comments, results, and attachments. |

- Every independent executor (a Codex session, Claude Code, a script, or another Agent client) uses its own Agent identity and Key. A Key identifies the current claim owner; it is not a shared account.
- Status and claim are separate. An unclaimed task in review means the work was handed back and is waiting for you, not abandoned.
- Writes use optimistic versions: reads return the current `version`, and claim, update, and release must send it back, so two Agents cannot silently overwrite each other.
- Only you accept work. Agents move a finished task to review and stop there unless you explicitly ask them to mark it done.

## Task lifecycle

| Status | Meaning | Who moves it |
| --- | --- | --- |
| `backlog` 待立项 | Recorded, not scheduled. | You, when scheduling |
| `todo` 待办 | Approved to start and claimable. | You create it; an Agent claims it |
| `in_progress` 进行中 | Claimed and being worked on. | The claiming Agent |
| `in_review` 待验收 | Handed back with results. | The Agent hands off; you accept or return |
| `done` 已完成 | Accepted. | You only |

Returning a task puts it back in `todo` with your feedback and keeps the earlier results, so the next Agent can read both before reclaiming.

## Quick start

Docker Compose is the shortest path. The [deployment guide](docs/taskdock-deployment.md) covers requirements, a local Node.js run, data import, and production deployment.

Create a `.env` next to `compose.yaml`:

```dotenv
TASKDOCK_USER_KEY=replace-with-a-long-random-admin-key
TASKDOCK_SESSION_SECRET=replace-with-a-long-random-session-secret
TASKDOCK_PORT=47823
```

Then start the service and open the board:

```bash
docker compose up --build -d
# http://localhost:47823
```

Generate both secrets with `openssl rand -hex 32`. `TASKDOCK_USER_KEY` is the single Web login Key. Keep `.env` and `taskdock-data/` private. Compose binds to the host loopback address by default; put an HTTPS reverse proxy in front before exposing the service, because the login Key and Agent Keys travel in headers. On a Linux host, make the data directory writable by UID 1000 before the first start:

```bash
mkdir -p taskdock-data && sudo chown 1000:1000 taskdock-data
```

To run from source instead, use the [local Node.js example](docs/taskdock-deployment.md#local-nodejs-example).

## Create the first task

1. Open the board and log in with the `TASKDOCK_USER_KEY` value.
2. In **管理设置 → 项目** (Settings → Projects), create a project. The project ID is the stable identifier used by Agents and the API.
3. Open the project and select **新建任务** (New task). Write the description, choose **Agent 做** (Agent) as the executor, and save it as **待办** (To do).
4. Optional but recommended: fill the project shared document with the overview, plan, and conventions. Every Agent reads it before acting.

The [local walkthrough](docs/taskdock-deployment.md#walk-through-a-local-task) is a verified end-to-end example, including returning a task and accepting a resubmission.

## Connect an Agent

1. In **管理设置 → Agent 身份** (Settings → Agent identities), create one identity per independent executor. The Key is shown once. Store it in that Agent client's credential settings, not in prompts, task text, or comments.
2. In **接入说明** (Connection instructions), choose **安装 Skill** (Install Skill) and **复制给 Agent** (Copy to Agent). The prompt links the public Skill file and contains the MCP and REST URLs, but never a Key.
3. Point the client at `https://<your-host>/mcp` with Streamable HTTP and send `Authorization: Bearer <Agent Key>`. The same header works for REST.
4. Ask the Agent to start. Its first read sequence is `list_projects` → `get_project_readme` → `list_tasks` → `get_task_context`; it then claims with the returned task ID and version.

Authentication is required even for MCP initialization, tool discovery, and read-only calls. The Skill file is public, but installing it grants no access. An Agent Key can call all management and task REST APIs, including project and Agent management, so treat each Key as an administrator credential for that identity.

## Handoff and review

The Agent records results with `submit_artifact` (text or file), adds a handoff comment with `add_comment`, sets the task to `in_review` with `update_task`, then releases the claim. In the task detail, open **成果** (Artifacts):

- **确认完成** (Accept) closes the task as `done`.
- **退回修改** (Return for changes) puts it back in `todo` with your feedback and keeps the results.

## Interfaces

| Interface | Use it for |
| --- | --- |
| Web board | Projects, tasks, Agent identities, review, results, and attachments. |
| MCP `/mcp` | The Agent workflow: `list_projects`, `get_project_readme`, `save_project_readme`, `list_tasks`, `get_task`, `get_task_context`, `claim_task`, `release_task`, `update_task`, `add_comment`, `submit_artifact`, and checklist tools. |
| REST `/api/*` | The data behind the Web board and MCP, plus project and Agent management. |
| Skill `skills/taskdock-collaboration/SKILL.md` | Instructions that teach a client the read, claim, and handoff workflow. Served publicly by the running service. |

See [API and Agent access](docs/taskdock-deployment.md#api-and-agent-access) for the REST routes and authentication details.

## Operations

- **Data**: one SQLite database and an `attachments/` directory under `TASKDOCK_DATA_DIR` (default `.data`, `/data` in Docker). Back up both together.
- **Health**: `GET /health` returns `{"status":"ok"}`.
- **Configuration**: `TASKDOCK_USER_KEY`, `TASKDOCK_SESSION_SECRET`, `TASKDOCK_DATA_DIR`, `TASKDOCK_HOST`, `TASKDOCK_PORT`. The deployment guide lists defaults and deployment caveats.
- **Upgrades**: stop the service, keep the data directory, rebuild, start. The database schema is upgraded on first start.
- **Import**: `node scripts/import-local-data.mjs <old-data-dir> ./taskdock-data` migrates data from an existing local Taskboard deployment.
- **Production deployment**: `node scripts/deploy-taskdock.mjs --ref <commit>`, described in the [deployment guide](docs/taskdock-deployment.md#deploy-the-existing-homelab-service).

## Optional integrations

TaskDock keeps the Codex Taskboard integration surface for people who want the board inside the Codex desktop app or in a cloud deployment:

- **Codex desktop launcher and injector**: open TaskDock in a dedicated Codex window, inject the sidebar panel, or build the desktop App. See [Codex desktop integration](docs/codex-desktop-integration.md).
- **Cloudflare collaboration**: run the board as a Worker with D1 and R2 for two trusted collaborators. See [Cloud collaboration](docs/cloud-collaboration.md).
- **Legacy local runtime and CLI**: `npm start`, `taskctl`, LAN mode, desktop packaging, and their configuration are documented with the integration. None of them are required for standalone TaskDock.

![Codex Taskboard integration screenshot](docs/assets/codex-taskboard.png)

## Development

```bash
npm ci
npm run build:web
npm run check
```

`npm run dev` starts the Vite UI with live reload. The standalone service itself runs with `node server/taskdock-server.mjs`; see the [local Node.js example](docs/taskdock-deployment.md#local-nodejs-example).

## Markdown

Task descriptions, comments, and results support GFM, including tables and task lists. Fenced `mermaid` blocks are rendered as read-only diagrams after the viewer loads; the diagram source remains available when rendering fails. Markdown HTML comments, such as `<!-- trace-analysis:v1 ... -->`, are hidden from the rendered document. Raw HTML is not enabled.

## Upstream and license

TaskDock is a fork of [Codex Taskboard](https://github.com/chuspeeism/dashi-taskboard), originally built by [@chuspeeism](https://github.com/chuspeeism), and remains Apache-2.0 licensed under the [same license](LICENSE). This repository is maintained at [ARay-lab/TaskDock](https://github.com/ARay-lab/TaskDock).

The standalone TaskDock service, its Docker deployment, and the Agent identity model are maintained here. The Codex integration surface is inherited from upstream; follow [Codex Taskboard](https://github.com/chuspeeism/dashi-taskboard) for the original local board and its Codex-specific updates.

Thanks to [Lingshan21](https://github.com/Lingshan21) for:

- The parent-based project completion proposal and initial implementation in [#371](https://github.com/chuspeeism/dashi-taskboard/pull/371), which weighted top-level parent issues equally regardless of how many children each had.
- The priority organization proposal and initial implementation in [#372](https://github.com/chuspeeism/dashi-taskboard/pull/372). The final board sorting controls were adapted to the maintainer's requirements instead of adopting the proposed priority swimlanes.
