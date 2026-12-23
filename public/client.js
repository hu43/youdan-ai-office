const app = document.querySelector("#client-app");
const toastNode = document.querySelector("#client-toast");

const state = {
  project: null,
  account: null,
  authenticated: false,
  loading: true,
  loggingIn: false,
  sending: false,
  uploading: false,
  accepting: false,
  error: "",
  loginError: "",
  toastTimer: null,
  refreshTimer: null,
  streamingMessageId: "",
  streamRenderFrame: 0
};

const statusLabels = {
  inquiry: "需求确认",
  quoting: "需求确认",
  active: "方案制作",
  review: "验收确认",
  done: "已完成"
};

const statusDescriptions = {
  inquiry: "正在梳理业务场景和第一版范围",
  quoting: "正在梳理业务场景和第一版范围",
  active: "项目资料和方案正在项目空间内整理",
  review: "已收到验收申请，等待人工确认",
  done: "项目已由工作室人工确认完成"
};

function icon(name, className = "icon") {
  return `<i data-lucide="${name}" class="${className}" aria-hidden="true"></i>`;
}

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatDateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

function formatBytes(value) {
  const bytes = Number(value || 0);
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function hydrateIcons() {
  if (window.lucide?.createIcons) {
    window.lucide.createIcons({
      attrs: { "stroke-width": 1.8 },
      nameAttr: "data-lucide"
    });
  }
}

function showToast(message) {
  toastNode.textContent = message;
  toastNode.classList.add("show");
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => toastNode.classList.remove("show"), 2400);
}

function render() {
  if (state.loading) {
    app.innerHTML = `
      <div class="loading-screen">
        <span class="brand-mark">有</span>
        <span>正在打开项目空间...</span>
      </div>
    `;
    return;
  }

  if (!state.authenticated || !state.project) {
    app.innerHTML = `
      <main class="login-shell">
        <section class="login-brand-panel">
          <a class="project-brand login-brand" href="/?store=1">
            <span class="brand-mark">有</span>
            <span class="brand-copy">
              <strong>有单软件定制</strong>
              <small>客户项目空间</small>
            </span>
          </a>
          <div class="login-message">
            <span class="secure-chip">${icon("shield-check", "icon-sm")}仅限已确认客户</span>
            <h1>项目只在<br />你的账号里打开</h1>
            <p>项目空间采用邀请制账号登录。每个账号只连接自己的项目，需求、对话和附件不会跨项目展示。</p>
          </div>
          <div class="login-boundaries">
            <div>${icon("folder-lock", "icon-sm")}<span>项目资料独立隔离</span></div>
            <div>${icon("bot", "icon-sm")}<span>AI 仅使用当前项目上下文</span></div>
            <div>${icon("user-round-check", "icon-sm")}<span>报价与验收由人工确认</span></div>
          </div>
        </section>
        <section class="login-card-wrap">
          <form class="login-card" id="client-login-form">
            <div class="login-card-head">
              <span class="login-lock">${icon("lock-keyhole", "icon-lg")}</span>
              <div>
                <h2>登录客户项目空间</h2>
                <p>请使用工作室开通项目时提供的账号和密码。</p>
              </div>
            </div>
            ${
              state.loginError
                ? `<div class="login-alert">${icon("circle-alert", "icon-sm")}${escapeHtml(state.loginError)}</div>`
                : ""
            }
            <label class="login-field">
              <span>登录账号</span>
              <input
                name="username"
                type="text"
                autocomplete="username"
                autocapitalize="none"
                spellcheck="false"
                placeholder="请输入项目账号"
                required
                ${state.loggingIn ? "disabled" : ""}
              />
            </label>
            <label class="login-field">
              <span>登录密码</span>
              <input
                name="password"
                type="password"
                autocomplete="current-password"
                placeholder="请输入登录密码"
                required
                ${state.loggingIn ? "disabled" : ""}
              />
            </label>
            <button class="button primary login-submit" type="submit" ${state.loggingIn ? "disabled" : ""}>
              ${icon(state.loggingIn ? "loader-circle" : "log-in", "icon-sm")}
              ${state.loggingIn ? "正在验证账号" : "进入项目空间"}
            </button>
            <div class="login-help">
              <span>${icon("info", "icon-sm")}没有账号或忘记密码，请联系工作室重置。</span>
              <a href="/?store=1">查看服务介绍</a>
            </div>
          </form>
          <p class="login-footnote">${icon("shield", "icon-sm")}系统不会公开注册账号，也不会通过链接直接放行项目资料。</p>
        </section>
      </main>
    `;
    hydrateIcons();
    return;
  }

  const project = state.project;
  const status = statusLabels[project.status] || "项目进行中";
  const requested = project.acceptanceStatus === "requested";
  const messages = project.messages || [];
  const files = project.files || [];

  app.innerHTML = `
    <div class="project-app">
      <header class="project-header">
        <a class="project-brand" href="/?store=1">
          <span class="brand-mark">有</span>
          <span class="brand-copy">
            <strong>有单软件定制</strong>
            <small>客户项目空间</small>
          </span>
        </a>
        <div class="header-center">
          <span class="secure-chip">${icon("shield-check", "icon-sm")}账号已认证</span>
          <span class="project-number">${escapeHtml(state.account?.username || project.orderId)}</span>
        </div>
        <div class="header-actions">
          <a class="button ghost small" href="/?store=1">${icon("store", "icon-sm")}服务介绍</a>
          <button class="button ghost small icon-only" data-action="reload" title="刷新项目空间">${icon("refresh-cw", "icon-sm")}</button>
          <button class="button ghost small" data-action="logout">${icon("log-out", "icon-sm")}退出</button>
        </div>
      </header>

      <main class="project-layout">
        <aside class="project-rail">
          <section class="project-identity">
            <div class="eyebrow">${icon("folder-kanban", "icon-sm")}当前项目</div>
            <h1>${escapeHtml(project.company)}</h1>
            <p>${escapeHtml(project.serviceName)}</p>
            <div class="status-line">
              <span class="status-dot"></span>
              <strong>${escapeHtml(status)}</strong>
              <span>${escapeHtml(statusDescriptions[project.status] || "项目资料正在整理")}</span>
            </div>
          </section>

          <section class="rail-section">
            <div class="rail-title"><span>项目说明</span>${icon("file-text", "icon-sm")}</div>
            <p class="brief-copy">${escapeHtml(project.brief || "客户尚未补充项目说明。")}</p>
          </section>

          <section class="rail-section">
            <div class="rail-title"><span>协作路径</span>${icon("route", "icon-sm")}</div>
            <div class="project-steps">
              <div class="project-step complete"><span>01</span><div><strong>需求整理</strong><small>业务场景与范围</small></div></div>
              <div class="project-step ${["active", "review", "done"].includes(project.status) ? "complete" : ""}"><span>02</span><div><strong>方案确认</strong><small>功能与数据边界</small></div></div>
              <div class="project-step ${["review", "done"].includes(project.status) ? "complete" : ""}"><span>03</span><div><strong>人工验收</strong><small>确认范围与尾款</small></div></div>
            </div>
          </section>

          <section class="boundary-note">
            ${icon("shield-check", "icon-sm")}
            <div>
              <strong>项目安全边界</strong>
              <p>AI 只接收当前项目文件夹中的资料，不能浏览工作室后台、其他客户资料或本机其他文件。报价与最终验收由人工确认。</p>
            </div>
          </section>
        </aside>

        <section class="chat-workspace">
          <header class="chat-header">
            <div class="engineer-profile">
              <span class="engineer-avatar">AI</span>
              <span>
                <strong>有单 AI 工程师</strong>
                <small><i></i>正在当前项目内协作</small>
              </span>
            </div>
            <div class="chat-header-note">${icon("lock-keyhole", "icon-sm")}仅限当前项目上下文</div>
          </header>

          <div class="message-thread" id="message-thread" aria-live="polite">
            <div class="thread-intro">
              <span>${icon("sparkles", "icon-sm")}</span>
              <p>先描述现在最费时间的流程，AI 工程师会继续追问并整理需求。</p>
            </div>
            ${messages.map(renderMessage).join("")}
            ${
              state.sending && !state.streamingMessageId
                ? `<div class="typing-row"><span class="engineer-avatar small">AI</span><span class="typing-text"><i></i><i></i><i></i>正在整理项目答复</span></div>`
                : ""
            }
          </div>

          <div class="chat-composer">
            <form id="client-message-form">
              <textarea id="client-message" name="message" rows="3" maxlength="6000" placeholder="描述业务场景、现有流程、需要保存的信息，或直接提出下一步问题" ${state.sending ? "disabled" : ""}></textarea>
              <div class="composer-bar">
                <span>${icon("shield", "icon-sm")}内容仅进入当前项目</span>
                <button class="send-button" type="submit" ${state.sending ? "disabled" : ""}>
                  ${icon(state.sending ? "loader-circle" : "arrow-up", "icon-sm")}
                  ${state.sending ? "整理中" : "发送"}
                </button>
              </div>
            </form>
          </div>
        </section>

        <aside class="project-side">
          <section class="side-section file-section">
            <div class="side-heading">
              <div><span>项目资料</span><strong>${files.length}</strong></div>
              <button class="icon-button" data-action="choose-file" title="上传项目资料" ${state.uploading ? "disabled" : ""}>
                ${icon(state.uploading ? "loader-circle" : "upload", "icon-sm")}
              </button>
            </div>
            <input
              id="client-file-input"
              type="file"
              accept=".txt,.md,.markdown,.csv,.tsv,.json,.xml,.yaml,.yml,.log,.rtf,.html,.htm,.pdf,.doc,.docx,.docm,.dot,.dotx,.xls,.xlsx,.xlsm,.xlt,.xltx,.ppt,.pptx,.pptm,.pps,.ppsx,.pot,.potx,.vsd,.vsdx,.mpp,.pub,.one,.odt,.ods,.odp,.pages,.numbers,.key,.wps,.et,.dps,.xmind,.eml,.msg,.png,.jpg,.jpeg,.webp,.gif,.bmp,.tif,.tiff,.heic,.heif,.zip,.rar,.7z"
              hidden
            />
            <div class="file-list">
              ${
                files.length
                  ? files
                      .map(
                        (file) => `
                          <a class="file-row" href="/api/client/files/${file.id}" download>
                            <span class="file-icon">${icon(fileIcon(file.name), "icon-sm")}</span>
                            <span class="file-copy">
                              <strong>${escapeHtml(file.name)}</strong>
                              <small>${formatBytes(file.size)} · ${formatDateTime(file.createdAt)}</small>
                            </span>
                            ${icon("download", "icon-sm")}
                          </a>
                        `
                      )
                      .join("")
                  : `<div class="empty-files">${icon("folder-open", "icon-sm")}暂无附件，可上传 Office、WPS、PDF、表格、图片或压缩包，单个文件最多 20MB</div>`
              }
            </div>
          </section>

          <section class="side-section acceptance-section">
            <div class="side-heading">
              <div><span>项目验收</span><strong>${requested ? "待人工确认" : "未申请"}</strong></div>
              ${icon("badge-check", "icon-sm")}
            </div>
            <p>确认当前项目空间中的内容后，可提交验收申请。工作室会人工核对范围与尾款，再作最终确认。</p>
            <form id="acceptance-form">
              <textarea name="note" rows="2" maxlength="1200" placeholder="可补充验收说明" ${requested ? "disabled" : ""}></textarea>
              <button class="button primary" type="submit" ${requested || state.accepting ? "disabled" : ""}>
                ${icon(state.accepting ? "loader-circle" : requested ? "check-check" : "clipboard-check", "icon-sm")}
                ${state.accepting ? "正在提交" : requested ? "验收申请已提交" : "申请验收"}
              </button>
            </form>
          </section>

          <section class="side-section trust-section">
            <div class="trust-row">${icon("folder-lock", "icon-sm")}<span>当前客户仅能访问自己的项目目录</span></div>
            <div class="trust-row">${icon("bot", "icon-sm")}<span>AI 不接触后台经营数据和财务记录</span></div>
            <div class="trust-row">${icon("user-round-check", "icon-sm")}<span>范围调整与验收结论由人工确认</span></div>
          </section>
        </aside>
      </main>
    </div>
  `;
  hydrateIcons();
  scrollThreadToBottom();
}

function fileIcon(name) {
  const extension = String(name).split(".").pop()?.toLowerCase();
  if (["png", "jpg", "jpeg", "webp", "gif"].includes(extension)) return "image";
  if (["xls", "xlsx", "xlsm", "xlt", "xltx", "csv", "tsv", "et", "numbers", "ods"].includes(extension)) return "table-2";
  if (extension === "pdf") return "file-text";
  if (["zip", "rar", "7z"].includes(extension)) return "file-archive";
  if (["doc", "docx", "docm", "dot", "dotx", "odt", "pages", "wps", "rtf"].includes(extension)) return "file-text";
  if (["ppt", "pptx", "pptm", "pps", "ppsx", "pot", "potx", "odp", "key", "dps"].includes(extension)) return "presentation";
  return "file";
}

function renderMessage(message) {
  if (message.role === "system") {
    return `
      <div class="system-message">
        <span>${icon("info", "icon-sm")}</span>
        <p>${escapeHtml(message.text)}</p>
      </div>
    `;
  }

  const isClient = message.role === "client";
  const isOwner = message.role === "owner";
  const isStreaming = message.id === state.streamingMessageId;
  return `
    <article class="project-message ${isClient ? "client" : isOwner ? "owner" : "assistant"} ${isStreaming ? "streaming" : ""}">
      <span class="message-avatar">${isClient ? "客" : isOwner ? "有" : "AI"}</span>
      <div class="message-content">
        <div class="message-meta">
          <strong>${escapeHtml(message.author || (isClient ? "客户" : "有单 AI 工程师"))}</strong>
          <span>${formatDateTime(message.createdAt)}</span>
        </div>
        <div class="message-bubble">${escapeHtml(message.text)}${isStreaming ? `<span class="stream-cursor" aria-label="正在输出"></span>` : ""}</div>
      </div>
    </article>
  `;
}

function scheduleStreamRender() {
  if (state.streamRenderFrame) return;
  state.streamRenderFrame = requestAnimationFrame(() => {
    state.streamRenderFrame = 0;
    render();
    scrollThreadToBottom();
  });
}

async function readStreamedReply(response, streamId) {
  if (!response.body) throw new Error("AI 工程师没有返回可读取的流式内容");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let completed = false;
  let mode = "provider";

  const processLine = (line) => {
    const cleanLine = line.replace(/\r$/, "").trim();
    if (!cleanLine) return;

    let event;
    try {
      event = JSON.parse(cleanLine);
    } catch {
      throw new Error("AI 流式回复格式异常");
    }

    if (event.type === "delta") {
      const message = state.project?.messages?.find((item) => item.id === streamId);
      if (!message) return;
      message.text += String(event.text || "");
      scheduleStreamRender();
      return;
    }

    if (event.type === "done") {
      state.project = event.project;
      state.streamingMessageId = "";
      completed = true;
      mode = event.mode || mode;
      return;
    }

    if (event.type === "error") {
      throw new Error(event.error || "AI 工程师回复失败");
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
    let lineBreak = buffer.indexOf("\n");
    while (lineBreak >= 0) {
      processLine(buffer.slice(0, lineBreak));
      buffer = buffer.slice(lineBreak + 1);
      lineBreak = buffer.indexOf("\n");
    }
    if (done) break;
  }

  buffer += decoder.decode();
  if (buffer.trim()) processLine(buffer);
  if (!completed) throw new Error("AI 回复连接中断，请重试");
  return { mode };
}

function scrollThreadToBottom() {
  requestAnimationFrame(() => {
    const thread = document.querySelector("#message-thread");
    if (thread) thread.scrollTop = thread.scrollHeight;
  });
}

async function loadSession(silent = false) {
  if (!silent) {
    state.loading = true;
    render();
  }
  try {
    const response = await fetch("/api/client/session", {
      cache: "no-store",
      credentials: "same-origin"
    });
    const result = await response.json().catch(() => ({}));
    if (response.status === 401) {
      state.authenticated = false;
      state.project = null;
      state.account = null;
      state.loginError = silent
        ? "登录状态已失效，请重新输入账号和密码。"
        : "";
      return;
    }
    if (!response.ok) throw new Error(result.error || "项目空间暂时无法打开");
    state.project = result.project;
    state.account = result.account || null;
    state.authenticated = true;
    state.error = "";
    state.loginError = "";
  } catch (error) {
    const message = error instanceof Error ? error.message : "项目空间暂时无法连接";
    if (silent && state.project) {
      showToast(message);
    } else {
      state.authenticated = false;
      state.project = null;
      state.account = null;
      state.loginError = message;
    }
  } finally {
    state.loading = false;
    render();
  }
}

async function login(form) {
  if (state.loggingIn) return;
  const data = new FormData(form);
  const username = String(data.get("username") || "").trim();
  const password = String(data.get("password") || "");
  if (!username || !password) {
    state.loginError = "请输入登录账号和密码";
    render();
    return;
  }

  state.loggingIn = true;
  state.loginError = "";
  render();
  try {
    const response = await fetch("/api/client/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ username, password })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "账号或密码不正确");
    state.project = result.project;
    state.account = result.account || { username };
    state.authenticated = true;
    state.loginError = "";
    showToast("账号验证通过，项目空间已打开");
  } catch (error) {
    state.loginError =
      error instanceof Error ? error.message : "登录失败，请稍后再试";
  } finally {
    state.loggingIn = false;
    render();
    scrollThreadToBottom();
  }
}

async function logout() {
  try {
    await fetch("/api/client/logout", {
      method: "POST",
      credentials: "same-origin"
    });
  } catch {
    // Clearing the local view still prevents accidental shoulder browsing.
  }
  state.project = null;
  state.account = null;
  state.authenticated = false;
  state.loginError = "已退出当前项目账号";
  render();
}

async function sendMessage(form) {
  if (state.sending) return;
  const input = form.querySelector("textarea");
  const message = String(input?.value || "").trim();
  if (!message) {
    showToast("请先输入项目需求或问题");
    input?.focus();
    return;
  }

  state.sending = true;
  const streamId = `stream-${Date.now()}`;
  state.streamingMessageId = streamId;
  state.project.messages.push({
    id: `local-${Date.now()}`,
    role: "client",
    author: state.project.client || "客户",
    text: message,
    createdAt: new Date().toISOString()
  });
  state.project.messages.push({
    id: streamId,
    role: "assistant",
    author: "有单 AI 工程师",
    text: "",
    createdAt: new Date().toISOString()
  });
  render();
  scrollThreadToBottom();

  try {
    const response = await fetch("/api/client/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ message })
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(result.error || "消息暂时无法发送");
    }

    const contentType = String(response.headers.get("content-type") || "").toLowerCase();
    let result;
    if (contentType.includes("application/x-ndjson")) {
      result = await readStreamedReply(response, streamId);
    } else {
      result = await response.json();
      state.project = result.project;
    }
    showToast(result.mode === "provider" ? "AI 工程师已回复" : "项目需求已记录");
  } catch (error) {
    if (state.project?.messages) {
      state.project.messages = state.project.messages.filter(
        (item) => item.id !== streamId
      );
    }
    showToast(error instanceof Error ? error.message : "消息暂时无法发送");
    await loadSession(true);
  } finally {
    state.streamingMessageId = "";
    state.sending = false;
    render();
    scrollThreadToBottom();
    document.querySelector("#client-message")?.focus();
  }
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      resolve(result.includes(",") ? result.split(",").pop() : result);
    };
    reader.onerror = () => reject(reader.error || new Error("读取文件失败"));
    reader.readAsDataURL(file);
  });
}

async function uploadFile(file) {
  if (!file || state.uploading) return;
  if (file.size > 20 * 1024 * 1024) {
    showToast("单个文件不能超过 20MB");
    return;
  }

  state.uploading = true;
  render();
  try {
    const data = await readFileAsBase64(file);
    const response = await fetch("/api/client/files", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        name: file.name,
        type: file.type || "application/octet-stream",
        data
      })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "附件上传失败");
    state.project = result.project;
    showToast("项目资料已上传");
  } catch (error) {
    showToast(error instanceof Error ? error.message : "附件上传失败");
  } finally {
    state.uploading = false;
    render();
  }
}

async function requestAcceptance(form) {
  if (state.accepting || state.project.acceptanceStatus === "requested") return;
  state.accepting = true;
  render();
  try {
    const data = new FormData(form);
    const response = await fetch("/api/client/accept", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ note: String(data.get("note") || "") })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "验收申请提交失败");
    state.project = result.project;
    showToast("验收申请已提交，等待工作室人工确认");
  } catch (error) {
    showToast(error instanceof Error ? error.message : "验收申请提交失败");
  } finally {
    state.accepting = false;
    render();
  }
}

document.addEventListener("click", (event) => {
  const actionNode = event.target.closest("[data-action]");
  if (!actionNode) return;
  const { action } = actionNode.dataset;
  if (action === "reload") loadSession();
  if (action === "logout") logout();
  if (action === "choose-file") document.querySelector("#client-file-input")?.click();
});

document.addEventListener("submit", (event) => {
  if (event.target.id === "client-login-form") {
    event.preventDefault();
    login(event.target);
  }
  if (event.target.id === "client-message-form") {
    event.preventDefault();
    sendMessage(event.target);
  }
  if (event.target.id === "acceptance-form") {
    event.preventDefault();
    requestAcceptance(event.target);
  }
});

document.addEventListener("change", (event) => {
  if (event.target.id === "client-file-input") {
    uploadFile(event.target.files?.[0]);
    event.target.value = "";
  }
});

document.addEventListener("keydown", (event) => {
  if (event.target.id === "client-message" && event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    event.target.closest("form")?.requestSubmit();
  }
});

loadSession();
state.refreshTimer = setInterval(() => {
  if (!document.hidden && !state.sending && !state.uploading && !state.accepting) {
    const messageInput = document.querySelector("#client-message");
    if (
      messageInput &&
      (document.activeElement === messageInput || messageInput.value.trim())
    ) {
      return;
    }
    loadSession(true);
  }
}, 20_000);
