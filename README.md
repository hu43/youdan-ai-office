# 所想软件（Suoxiang AI Office）

> 心有所想，行有所成。

所想软件是一套本地优先、可自托管的 AI 软件定制平台：客户用自然语言提出产品想法，AI 产品经理负责梳理需求，项目工作区中的 AI 工程师负责生成可运行的软件成品；管理员通过独立后台管理客户账号、项目、执行进度与交付物。

本项目以 [MIT License](LICENSE) 开源。它是一套可运行的参考实现，不是已经完成多租户隔离和商业运维加固的托管 SaaS。

## 产品组成

- **管理后台**：`http://localhost:4173`，管理客户账号、项目、反馈与交付状态。
- **客户销售页**：`http://localhost:4174/?store=1`，介绍平台并收集产品想法。
- **客户工作区**：`http://localhost:4174/client.html`，登录后进入自己的项目空间。

客户账号采用邀请制。访客不能读取后台经营数据、客户列表或任何项目文件；管理员在后台创建客户账号和一次性临时密码。

## 主要能力

- 客户账号的新增、查询、修改、重置密码、停用、启用和删除。
- 管理员会话与客户会话分离，均使用 HttpOnly Cookie、签名校验和密码哈希。
- AI 产品经理流式回复，支持 `智能判断`、`先聊方案` 和 `直接开工` 三种模式。
- 每个客户项目可创建多个相互独立的 AI 对话，并共享当前项目的需求与附件。
- 支持上传常见文档、表格、演示文稿、图片、视频和压缩包，支持拖拽与聊天内粘贴媒体。
- AI 执行终端展示可核验的阶段、命令摘要和结果，不展示模型的隐藏思维链。
- 客户项目工作区与平台代码、其他客户项目、账号和密钥目录隔离。
- 达到交付条件后生成可直接打开的 HTML、完整 ZIP 软件包和交付记录。
- 客户可提交建议与投诉，管理员后台会同步生成高优先级待办。

## 运行要求

- Node.js 20 或更高版本。
- 项目没有第三方 npm 运行依赖，无需执行 `npm install`。
- 可选：本机安装 Codex CLI，用于在工作区内真实执行代码修改任务。
- 可选：任意兼容 OpenAI Chat Completions 接口并支持流式输出的模型服务。

## 快速开始

### 1. 准备配置

复制配置模板：

```powershell
Copy-Item .env.example work/provider.env
```

编辑 `work/provider.env`，至少设置一个不少于 10 位的管理员初始密码，并按需配置模型接口：

```dotenv
ADMIN_USERNAME=admin
ADMIN_PASSWORD=replace-with-at-least-10-characters
OPENAI_API_KEY=
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4.1-mini
```

`work/provider.env` 仅用于本机，已被 `.gitignore` 排除，不要提交到 Git。

### 2. 启动服务

Windows PowerShell 可以直接运行：

```powershell
.\work\start-admin.ps1
.\work\start-public.ps1
```

也可以直接加载环境文件启动：

```powershell
node --env-file=work/provider.env server.mjs
node --env-file=work/provider.env public-server.mjs
```

macOS 和 Linux 可使用相同的 `node --env-file` 命令。`npm run start:admin` 与 `npm run start:public` 也可用，但需要先在当前终端导出所需环境变量。

启动后访问：

- 管理后台：`http://localhost:4173`
- 客户销售页：`http://localhost:4174/?store=1`
- 客户工作区：`http://localhost:4174/client.html`

项目不会内置默认管理员或客户密码。管理员首次登录使用 `ADMIN_USERNAME` 和 `ADMIN_PASSWORD`；客户账号需要管理员在后台创建。

## 配置项

| 变量 | 默认值 | 用途 |
| --- | --- | --- |
| `ADMIN_USERNAME` | `admin` | 首次创建管理员账号时使用，之后修改密码不会改写已有账号名 |
| `ADMIN_PASSWORD` | 无 | 首次创建管理员账号的初始密码，至少 10 位 |
| `OPENAI_API_KEY` | 无 | OpenAI 兼容接口密钥，只通过环境变量注入 |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | Chat Completions 兼容接口地址 |
| `OPENAI_MODEL` | `gpt-4.1-mini` | 产品经理与备用代码生成链路使用的模型 |
| `OPENAI_DISABLE_THINKING` | 自动 | 设为 `true` 时附带关闭思考的模板参数；留空时仅对本地兼容服务自动启用 |
| `CODEX_CLI_PATH` | 自动查找 | 指定 `codex` 可执行文件路径 |
| `CODEX_RUNNER_TIMEOUT_MS` | `120000` | 单次 Codex 工作区任务超时，最低 60000 |
| `CODEX_RUNNER_EFFORT` | `low` | Codex 执行强度，可选 `none`、`minimal`、`low`、`medium`、`high` 等 |
| `PORT` | `4173` | 管理后台端口 |
| `PUBLIC_PORT` | `4174` | 客户站端口 |
| `PREVIEW_ORIGIN` | 本地客户站地址 | 位于反向代理后时用于生成成品预览地址 |

模型接口需要兼容 `POST {OPENAI_BASE_URL}/chat/completions` 和 SSE 流式返回。没有配置模型密钥时，客户侧 AI 会提示“系统维护中，请联系管理员”；管理后台会降级到本地规则回复。

## AI 与执行流程

1. 客户在销售页或工作区描述需求，可同时上传或粘贴资料。
2. AI 产品经理先判断是需求澄清还是直接开工，并给出一份面向客户的回复。
3. 需要实现软件时，平台优先调用本机 Codex CLI，在客户项目独立的 `workspace` 中修改成品。
4. Codex 不可用或本轮未通过校验时，平台可以切换到已配置的 OpenAI 兼容模型生成单文件 HTML。
5. 平台运行固定校验脚本，检查 HTML 结构、体积、外部资源、网络请求、动态执行和路径边界。
6. 校验通过后，平台写入 `index.html`，生成完整软件包 ZIP，并把文件卡片交付给客户。

Codex 任务使用以下边界：

- `codex exec --sandbox workspace-write`，工作目录固定为当前客户项目的 `workspace`。
- 关闭 Codex 网络访问，禁止联网搜索，不读取全局记忆，不继承完整宿主环境变量。
- 不启用审批交互，不使用 shell 拼接命令。
- 只允许在当前项目工作区内修改；任务结果仍需通过固定校验器。

备用模型链路只负责生成 HTML 文本，不直接执行模型给出的任意命令。无论走哪条链路，只有真实写入并通过校验的文件才会被标记为可交付。

## 交付文件

客户完成一次生成后，会收到：

- 可直接双击打开的 `index.html`。
- 完整软件包 ZIP，内含 `server.mjs`、`app.manifest.json`、`START-HERE.txt`、`README.md`、`package.json`、跨平台启动脚本与基础测试脚本。

工作区实际路径为 `data/projects/<项目ID>/workspace/`。完整软件包中的数据默认保存在浏览器本地存储中；更换浏览器或清理站点数据前应先备份。

## 安全边界

- 管理后台和客户站默认只监听 `127.0.0.1`，不会自动暴露到公网。
- 管理后台与客户工作区使用独立会话 Cookie 和独立会话密钥。
- 密码采用 scrypt 加盐哈希保存；修改密码、重置密码或停用账号后旧会话立即失效。
- 工作区、附件和成品路径在读写前执行路径规范化、真实路径检查与符号链接检查。
- 成品预览响应使用严格 CSP，禁止外部网络、外部脚本和访问平台登录态。
- 上传文件只保存原文件，不执行宏、脚本或压缩包内容。
- 客户可以独立删除自己项目中的资料或 AI 对话。

**重要限制：** Codex 的 `workspace-write` 是操作系统层沙箱，其实际隔离效果取决于宿主平台和 Codex CLI 版本。面向不可信公网用户提供多租户服务前，应在独立低权限账号、容器或虚拟机中运行，并自行完成威胁建模、审计与备份。

## 数据目录

运行时数据位于 `data/`。以下文件与目录已被 `.gitignore` 排除，不应提交：

- `data/state.json`
- `data/admin-account.json`
- `data/admin-session.secret`
- `data/client-accounts.json`
- `data/client-session.secret`
- `data/projects/`
- `work/provider.env`
- `work/` 下的日志、截图、PID 和临时文件

`work/state.seed-backup.json` 是公开的演示种子数据；`outputs/` 下是示例运营与获客文档，不包含运行时客户数据。

## 目录结构

```text
.
├─ server.mjs                 # 管理后台服务
├─ public-server.mjs          # 客户站与项目 AI 服务
├─ admin-auth.mjs             # 管理员认证
├─ client-auth.mjs            # 客户认证
├─ project-store.mjs          # 项目、附件、对话和反馈存储
├─ project-execution.mjs      # 工作区校验、执行记录与 ZIP 打包
├─ codex-runner.mjs           # Codex CLI 隔离调用
├─ ai-provider.mjs            # 本地环境文件加载
├─ public/                    # 管理后台与客户站静态资源
├─ tools/validate-workspace.mjs
├─ work/                      # 启动脚本与公开演示种子
├─ outputs/                   # 示例运营文档
└─ data/                      # 运行时数据（除 .gitkeep 外不入库）
```

## 上线前检查

- 设置强管理员密码，并妥善保管运行环境中的密钥。
- 修改并核对客户账号与项目归属，删除演示数据后再上线。
- 客户站若通过反向代理或隧道公开，必须启用 HTTPS、限流、备份、隐私与数据处理说明。
- 不要把管理后台端口映射到公网，也不要让客户站代理转发到管理后台端口。
- 定期备份 `data/`，并将备份保存在仓库和工作区之外。
- 对 AI 生成的成品进行人工抽查，再用于真实业务。

## 贡献与安全

欢迎通过 GitHub Issues 和 Pull Request 改进项目。提交前请移除所有密钥、账号、Cookie、日志、客户上传和项目数据。

安全问题请不要公开提交可利用细节，处理方式见 [SECURITY.md](SECURITY.md)。

## 许可证

项目代码以 [MIT License](LICENSE) 发布。前端图标文件 `public/vendor/lucide.min.js` 使用 ISC License，详见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
