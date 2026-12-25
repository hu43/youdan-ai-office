const app = document.querySelector("#client-app");
const toastNode = document.querySelector("#client-toast");

const state = {
  project: null,
  account: null,
  authenticated: false,
  aiConnected: false,
  loading: true,
  loggingIn: false,
  sending: false,
  uploading: false,
  accepting: false,
  creatingConversation: false,
  switchingConversation: false,
  switchingMode: false,
  deletingConversationId: "",
  deletingFileId: "",
  feedbackOpen: false,
  feedbackSending: false,
  mediaViewer: null,
  error: "",
  loginError: "",
  toastTimer: null,
  refreshTimer: null,
  streamingMessageId: "",
  streamRenderFrame: 0,
  activityRenderFrame: 0,
  activities: [],
  expandedWorklogs: new Set(),
  collapsedWorklogs: new Set(),
  followStream: true
};

const maxUploadBatchSize = 8;
const maxUploadFileBytes = 20 * 1024 * 1024;
let fileDragDepth = 0;

const statusLabels = {
  inquiry: "需求确认",
  quoting: "需求确认",
  active: "方案制作",
  review: "验收确认",
  done: "已完成"
};

const statusDescriptions = {
  inquiry: "正在梳理业务场景和交付范围",
  quoting: "正在梳理业务场景和交付范围",
  active: "项目资料和方案正在项目空间内整理",
  review: "成品已就绪，请打开确认并提交验收",
  done: "项目已由平台确认完成"
};

function projectStatusDescription(project) {
  if (project?.acceptanceStatus === "accepted" || project?.status === "done") {
    return "项目已由平台确认完成";
  }
  if (project?.acceptanceStatus === "requested") {
    return "验收申请已提交，等待平台确认";
  }
  if (
    project?.readyForAcceptance === true &&
    project?.acceptanceStatus === "open"
  ) {
    return "成品已就绪，请打开确认并提交验收";
  }
  return statusDescriptions[project?.status] || "项目资料正在整理";
}

const conversationModeLabels = {
  auto: "智能判断",
  plan: "先聊方案",
  build: "直接开工"
};

function clampPercent(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return Math.max(0, Math.min(100, Math.round(numeric)));
}

function projectProgressModel(project, progress, busy) {
  const hasResult =
    !busy &&
    Boolean(
      project?.previewUrl ||
        project?.readyForAcceptance ||
        ["review", "done"].includes(project?.status)
    );
  const accepted = project?.acceptanceStatus === "accepted";
  const requested = project?.acceptanceStatus === "requested";
  const canAccept =
    project?.readyForAcceptance === true &&
    project?.acceptanceStatus === "open";
  const checked = canAccept || requested || accepted;
  const steps = [
    {
      title: "需求确认",
      detail: "目标、资料和验收方向",
      done: true,
      active: false
    },
    {
      title: "AI 实现",
      detail: hasResult ? "软件文件已生成" : "正在按对话实现",
      done: hasResult,
      active: !hasResult
    },
    {
      title: "成品自检",
      detail: checked ? "结构校验已完成" : hasResult ? "正在检查交付内容" : "等待成品生成",
      done: checked,
      active: hasResult && !checked
    },
    {
      title: "验收确认",
      detail: accepted
        ? "本阶段已经完成"
        : requested
          ? "等待平台确认结果"
          : canAccept
            ? "现在可以提交验收"
            : "交付完成后开放",
      done: accepted,
      active: requested || canAccept
    }
  ];
  if (busy && !hasResult) {
    steps[1].active = true;
    steps[1].detail = "正在编写和校验软件文件";
  }
  const activeIndex = Math.max(
    0,
    steps.findIndex((step) => step.active || !step.done)
  );
  const currentStep = accepted ? 4 : activeIndex + 1;
  const nextText = accepted
    ? "项目已完成，后续还可以继续提出升级需求。"
    : requested
      ? "平台正在确认验收结果，请留意后续状态。"
      : canAccept
        ? "请打开成品确认，再提交验收说明。"
        : hasResult
          ? "平台正在完成交付自检，完成后会开放验收。"
          : busy
            ? "AI 正在生成文件并运行结构校验。"
            : "继续描述想法，或切换为直接开工。";
  return {
    steps,
    currentStep,
    nextText,
    summary: busy
      ? "AI 正在实现当前需求"
      : project?.currentStage || "需求与方案梳理",
    progress
  };
}

function idleActivities(project) {
  const progress = clampPercent(project?.progressPercent);
  return [
    {
      id: "context",
      label: "当前项目上下文已载入",
      status: "done",
      detail: "只使用你的需求、对话和项目附件",
      progress: Math.min(24, Math.max(12, progress))
    },
    {
      id: "current",
      label: "当前阶段",
      status: project?.readyForAcceptance ? "done" : "running",
      detail: project?.currentStage || "需求与方案梳理",
      progress
    }
  ];
}

function syncIdleActivities() {
  if (!state.sending) {
    state.activities = idleActivities(state.project);
  }
}

function streamActivities() {
  return [
    {
      id: "context",
      label: "读取当前项目资料",
      status: "waiting",
      detail: "准备载入需求和附件索引",
      progress: 8
    },
    {
      id: "analysis",
      label: "梳理目标与使用场景",
      status: "waiting",
      detail: "等待开始",
      progress: 14
    },
    {
      id: "solution",
      label: "生成 AI 回复",
      status: "waiting",
      detail: "等待开始",
      progress: 20
    },
    {
      id: "delivery",
      label: "保存执行结果",
      status: "waiting",
      detail: "等待开始",
      progress: 26
    }
  ];
}

function upsertActivity(activity) {
  if (!activity?.id) return;
  const index = state.activities.findIndex((item) => item.id === activity.id);
  if (index < 0) {
    state.activities.push(activity);
  } else {
    state.activities[index] = { ...state.activities[index], ...activity };
  }
}

function upsertExecution(execution) {
  if (!execution?.id || !state.project) return;
  state.project.executionLog ||= [];
  const index = state.project.executionLog.findIndex(
    (item) => item.id === execution.id
  );
  if (index < 0) {
    state.project.executionLog.push(execution);
  } else {
    state.project.executionLog[index] = {
      ...state.project.executionLog[index],
      ...execution
    };
  }
  if (state.project.executionLog.length > 120) {
    state.project.executionLog = state.project.executionLog.slice(-120);
  }
}

function executionKindLabel(kind) {
  return {
    thought: "思路摘要",
    command: "命令",
    file: "文件",
    verify: "校验",
    system: "状态"
  }[kind] || "执行";
}

function formatExecutionTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  }).format(date);
}

function executionKindIcon(kind) {
  return {
    thought: "sparkles",
    command: "terminal",
    file: "file-code-2",
    verify: "badge-check",
    system: "info"
  }[kind] || "activity";
}

function formatDuration(value) {
  const milliseconds = Math.max(0, Number(value || 0));
  if (!milliseconds) return "";
  if (milliseconds < 1000) return `${Math.round(milliseconds)} ms`;
  if (milliseconds < 60_000) return `${(milliseconds / 1000).toFixed(1)} 秒`;
  return `${Math.floor(milliseconds / 60_000)} 分 ${Math.round(
    (milliseconds % 60_000) / 1000
  )} 秒`;
}

function executionEventsForMessage(message, index, messages) {
  if (!["assistant", "owner"].includes(message.role)) return [];
  const events = state.project?.executionLog || [];
  if (message.turnId) {
    return events.filter((event) => event.turnId === message.turnId);
  }

  let clientMessage = null;
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    if (messages[cursor].role === "client") {
      clientMessage = messages[cursor];
      break;
    }
  }
  if (!clientMessage?.createdAt) return [];

  const startAt = new Date(clientMessage.createdAt).getTime();
  const nextClient = messages
    .slice(index + 1)
    .find((item) => item.role === "client" && item.createdAt);
  const endAt = nextClient?.createdAt
    ? new Date(nextClient.createdAt).getTime()
    : Number.POSITIVE_INFINITY;

  return events.filter((event) => {
    if (
      message.conversationId &&
      event.conversationId &&
      event.conversationId !== message.conversationId
    ) {
      return false;
    }
    const createdAt = new Date(event.createdAt || 0).getTime();
    return createdAt >= startAt && createdAt < endAt;
  });
}

function executionState(events) {
  if (!events.length) return "waiting";
  const latest = events[events.length - 1];
  if (latest.status === "running") return "running";
  if (latest.status === "error") return "error";
  return "done";
}

function executionSummary(events) {
  if (!events.length) return "正在准备执行过程";
  const latest = events[events.length - 1];
  const recoveredIssues = events.filter((event) => event.status === "error").length;
  const duration = events.reduce(
    (total, event) => total + Math.max(0, Number(event.durationMs || 0)),
    0
  );
  if (latest.status === "running") {
    return `正在执行 · ${latest.label || "处理当前步骤"}`;
  }
  if (latest.status === "error") {
    return `已检查到问题 · ${latest.label || "查看执行记录"}`;
  }
  return `${recoveredIssues ? "已自动恢复并完成" : "已完成"} · ${events.length} 个工作步骤${duration ? ` · ${formatDuration(duration)}` : ""}`;
}

function renderWorklogActivities(show) {
  if (!show || !state.activities.length) return "";
  return `
    <div class="worklog-activities">
      ${state.activities
        .map(
          (activity) => `
            <div class="worklog-activity ${escapeHtml(activity.status || "waiting")}">
              <span aria-hidden="true"></span>
              <div>
                <strong>${escapeHtml(activity.label || "正在执行")}</strong>
                <small>${escapeHtml(activity.detail || "")}</small>
              </div>
            </div>
          `
        )
        .join("")}
    </div>
  `;
}

function renderWorklogEvent(event) {
  const status = ["running", "done", "error"].includes(event.status)
    ? event.status
    : "done";
  return `
    <article class="worklog-event ${status}">
      <span class="worklog-event-marker">${icon(executionKindIcon(event.kind), "icon-sm")}</span>
      <div class="worklog-event-main">
        <div class="worklog-event-head">
          <span class="worklog-kind">${escapeHtml(executionKindLabel(event.kind))}</span>
          <strong>${escapeHtml(event.label || "执行操作")}</strong>
          <time>${escapeHtml(formatExecutionTime(event.createdAt))}</time>
        </div>
        ${event.detail ? `<p>${escapeHtml(event.detail)}</p>` : ""}
        ${
          event.command
            ? `<code class="worklog-command"><span>$</span> ${escapeHtml(event.command)}</code>`
            : ""
        }
        ${
          event.output
            ? `
              <details class="worklog-output" data-output-id="${escapeHtml(event.id)}">
                <summary>查看执行输出</summary>
                <pre>${escapeHtml(event.output)}</pre>
              </details>
            `
            : ""
        }
      </div>
    </article>
  `;
}

function renderWorklogBody(message, index, messages, isStreaming) {
  const events = executionEventsForMessage(message, index, messages);
  return `
    ${renderWorklogActivities(isStreaming)}
    ${
      events.length
        ? `<div class="worklog-timeline">${events.map(renderWorklogEvent).join("")}</div>`
        : `
          <div class="worklog-empty">
            ${icon("loader-circle", "icon-sm worklog-spinner")}
            <span>正在读取当前项目资料并准备下一步...</span>
          </div>
        `
    }
  `;
}

function worklogShouldOpen(message, isStreaming, messages) {
  if (state.expandedWorklogs.has(message.id)) return true;
  if (state.collapsedWorklogs.has(message.id)) return false;
  const lastAssistant = [...messages]
    .reverse()
    .find((item) => ["assistant", "owner"].includes(item.role));
  return isStreaming || lastAssistant?.id === message.id;
}

function renderMessageWorklog(message, index, messages, isStreaming) {
  if (!["assistant", "owner"].includes(message.role)) return "";
  const events = executionEventsForMessage(message, index, messages);
  if (!events.length && !isStreaming) return "";
  const status = executionState(events);
  const open = worklogShouldOpen(message, isStreaming, messages);
  return `
    <section class="message-worklog ${escapeHtml(status)} ${open ? "open" : ""}" data-message-worklog="${escapeHtml(message.id)}">
      <button
        class="worklog-toggle"
        type="button"
        data-action="toggle-worklog"
        data-worklog-id="${escapeHtml(message.id)}"
        aria-expanded="${open ? "true" : "false"}"
      >
        <span class="worklog-status-icon">${icon("terminal", "icon-sm")}</span>
        <span class="worklog-summary-copy">
          <strong>${isStreaming ? "AI 工作过程" : "执行过程"}</strong>
          <small>${escapeHtml(executionSummary(events))}</small>
        </span>
        <span class="worklog-chevron">${icon("chevron-down", "icon-sm")}</span>
      </button>
      <div class="worklog-body">
        ${renderWorklogBody(message, index, messages, isStreaming)}
      </div>
    </section>
  `;
}

function visibleProgress() {
  if (state.sending && state.activities.length) {
    return Math.min(
      94,
      Math.max(
        clampPercent(state.project?.progressPercent),
        ...state.activities.map((item) => clampPercent(item.progress))
      )
    );
  }
  return clampPercent(state.project?.progressPercent);
}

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

function customerFacingText(value = "") {
  const text = String(value || "").trim();
  if (!text) return "";
  if (
    /<!doctype\s+html|<html[\s>]|<style[\s>]|<script[\s>]/i.test(text) ||
    /```(?:html|css|javascript|js|tsx?|jsx?)?/i.test(text)
  ) {
    return "实现结果会直接整理成项目文件发给你，不在对话里展示源码。";
  }
  return text.replace(/```[\s\S]*?```/g, "").trim();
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

function isThreadNearBottom(thread) {
  return thread.scrollHeight - thread.scrollTop - thread.clientHeight < 32;
}

function render(options = {}) {
  const previousThread = document.querySelector("#message-thread");
  const previousScrollTop = previousThread?.scrollTop || 0;
  const followThread =
    options.scrollToBottom ||
    !previousThread ||
    isThreadNearBottom(previousThread);

  if (state.loading) {
    app.innerHTML = `
      <div class="loading-screen">
        <span class="brand-mark">想</span>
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
            <span class="brand-mark">想</span>
            <span class="brand-copy">
              <strong>所想软件</strong>
              <small>客户项目空间</small>
            </span>
          </a>
          <div class="login-message">
            <span class="secure-chip">${icon("shield-check", "icon-sm")}仅限已确认客户</span>
            <h1>你的想法由我们来实现。</h1>
            <p>项目空间采用邀请制账号登录。每个账号只连接自己的项目，需求、对话和附件不会跨项目展示。</p>
          </div>
          <div class="login-boundaries">
            <div>${icon("folder-lock", "icon-sm")}<span>项目资料独立隔离</span></div>
            <div>${icon("bot", "icon-sm")}<span>AI 仅使用当前项目上下文</span></div>
            <div>${icon("user-round-check", "icon-sm")}<span>提需求、看进度、做验收</span></div>
          </div>
        </section>
        <section class="login-card-wrap">
          <form class="login-card" id="client-login-form">
            <div class="login-card-head">
              <span class="login-lock">${icon("lock-keyhole", "icon-lg")}</span>
              <div>
                <h2>登录客户项目空间</h2>
                <p>请使用平台开通项目时提供的账号和密码。</p>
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
              <span>${icon("info", "icon-sm")}没有账号或忘记密码，请联系平台管理员重置。</span>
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
  const accepted = project.acceptanceStatus === "accepted";
  const canAccept =
    project.readyForAcceptance === true &&
    project.acceptanceStatus === "open";
  const progress = visibleProgress();
  const currentStage = project.currentStage || "需求与方案梳理";
  const messages = project.messages || [];
  const files = project.files || [];
  const conversations = project.conversations || [];
  const activeConversation = conversations.find(
    (conversation) => conversation.id === project.activeConversationId
  );
  const activeMode = activeConversation?.responseMode || project.responseMode || "auto";
  const progressModel = projectProgressModel(project, progress, state.sending);
  const conversationBusy =
    state.sending ||
    state.uploading ||
    state.creatingConversation ||
    state.switchingConversation ||
    state.switchingMode ||
    Boolean(state.deletingConversationId) ||
    Boolean(state.deletingFileId);

  app.innerHTML = `
    <div class="project-app">
      <header class="project-header">
        <a class="project-brand" href="/?store=1">
          <span class="brand-mark">想</span>
          <span class="brand-copy">
            <strong>所想软件</strong>
            <small>客户项目空间</small>
          </span>
        </a>
        <div class="header-center">
          <span class="project-current"><strong>${escapeHtml(project.company)}</strong><small>${escapeHtml(project.serviceName)}</small></span>
        </div>
        <div class="header-actions">
          <a class="button ghost small" href="/?store=1">${icon("store", "icon-sm")}服务介绍</a>
          <button class="button ghost small" data-action="open-feedback" title="提交产品建议或投诉">${icon("message-square-warning", "icon-sm")}建议与投诉</button>
          <button class="button ghost small icon-only" data-action="reload" title="刷新项目空间">${icon("refresh-cw", "icon-sm")}</button>
          <button class="button ghost small" data-action="logout">${icon("log-out", "icon-sm")}退出</button>
        </div>
      </header>

      <main class="project-layout">
        <aside class="project-rail">
          <section class="project-identity">
            <div class="eyebrow">${icon("sparkles", "icon-sm")}你的想法正在实现</div>
            <h1>${escapeHtml(project.company)}</h1>
            <p>${escapeHtml(project.serviceName)}</p>
            <div class="status-line">
              <span class="status-dot"></span>
              <strong>${escapeHtml(status)}</strong>
              <span>${escapeHtml(projectStatusDescription(project))}</span>
            </div>
            <p class="identity-note">你只需要提需求、了解进度和验收，技术实现由平台组织完成。</p>
          </section>

          <section class="side-section conversation-section">
            <div class="side-heading">
              <div><span>AI 对话</span><strong>${conversations.length}</strong></div>
              ${icon("messages-square", "icon-sm")}
            </div>
            <button
              class="new-conversation-button"
              type="button"
              data-action="new-conversation"
              ${conversationBusy ? "disabled" : ""}
            >
              ${icon(state.creatingConversation ? "loader-circle" : "message-square-plus", "icon-sm")}
              <span>
                <strong>${state.creatingConversation ? "正在新建..." : "新建 AI 对话"}</strong>
                <small>全新上下文，不带入其他聊天记录</small>
              </span>
            </button>
            <div class="conversation-list" aria-label="我的 AI 对话">
              ${conversations
                .map(
                  (conversation) => `
                    <div class="conversation-row">
                      <button
                        class="conversation-item ${conversation.id === project.activeConversationId ? "active" : ""}"
                        type="button"
                        data-action="select-conversation"
                        data-conversation-id="${escapeHtml(conversation.id)}"
                        ${conversationBusy ? "disabled" : ""}
                        aria-current="${conversation.id === project.activeConversationId ? "true" : "false"}"
                      >
                        <span class="conversation-item-icon">${icon("message-square", "icon-sm")}</span>
                        <span class="conversation-item-copy">
                          <strong>${escapeHtml(conversation.title || "新对话")}</strong>
                          <small>${conversation.messageCount ? `${conversation.messageCount} 条消息` : "全新对话"} · ${formatDateTime(conversation.updatedAt)}</small>
                        </span>
                        ${conversation.id === project.activeConversationId ? icon("check", "icon-sm") : ""}
                      </button>
                      <button
                        class="conversation-delete"
                        type="button"
                        data-action="delete-conversation"
                        data-conversation-id="${escapeHtml(conversation.id)}"
                        title="删除这个 AI 对话"
                        aria-label="删除对话 ${escapeHtml(conversation.title || "新对话")}"
                        ${conversationBusy ? "disabled" : ""}
                      >
                        ${icon(state.deletingConversationId === conversation.id ? "loader-circle" : "trash-2", "icon-sm")}
                      </button>
                    </div>
                  `
                )
                .join("")}
            </div>
          </section>

          <section class="rail-section">
            <div class="rail-title"><span>项目进度</span>${icon("route", "icon-sm")}</div>
            <div class="project-steps">
              ${progressModel.steps
                .map(
                  (step, index) => `
                    <div class="project-step ${step.done ? "complete" : ""} ${step.active ? "active" : ""}">
                      <span>${step.done ? icon("check", "icon-sm") : String(index + 1).padStart(2, "0")}</span>
                      <div>
                        <strong>${escapeHtml(step.title)}</strong>
                        <small>${escapeHtml(step.detail)}</small>
                      </div>
                    </div>
                  `
                )
                .join("")}
            </div>
            <div class="project-progress-caption">
              <span>第 ${progressModel.currentStep} / ${progressModel.steps.length} 步</span>
              <strong>${escapeHtml(progressModel.summary)}</strong>
            </div>
            <div class="rail-progress">
              <div><span>${escapeHtml(currentStage)}</span><strong>${progress}%</strong></div>
              <div class="rail-progress-track"><i data-project-progress-fill style="width:${progress}%"></i></div>
            </div>
            <p class="project-next-step">${escapeHtml(progressModel.nextText)}</p>
          </section>

          <section class="side-section file-section">
            <div class="side-heading">
              <div><span>项目资料</span><strong>${files.length}</strong></div>
              <button class="icon-button" data-action="choose-file" title="上传项目资料" ${conversationBusy ? "disabled" : ""}>
                ${icon(state.uploading ? "loader-circle" : "upload", "icon-sm")}
              </button>
            </div>
            <input
              id="client-file-input"
              type="file"
              multiple
              accept=".txt,.md,.markdown,.csv,.tsv,.json,.xml,.yaml,.yml,.log,.rtf,.html,.htm,.pdf,.doc,.docx,.docm,.dot,.dotx,.xls,.xlsx,.xlsm,.xlt,.xltx,.ppt,.pptx,.pptm,.pps,.ppsx,.pot,.potx,.vsd,.vsdx,.mpp,.pub,.one,.odt,.ods,.odp,.pages,.numbers,.key,.wps,.et,.dps,.xmind,.eml,.msg,.png,.jpg,.jpeg,.webp,.gif,.bmp,.tif,.tiff,.heic,.heif,.mp4,.webm,.mov,.m4v,.ogv,.zip,.rar,.7z"
              hidden
            />
            ${
              project.previewUrl
                ? `
                  <a class="prototype-launch" href="${escapeHtml(project.previewUrl)}" target="_blank" rel="noopener noreferrer">
                    <span>${icon("monitor-play", "icon-sm")}打开可直接使用版</span>
                    <small>打开即用，也可在对话或资料区下载保存</small>
                  </a>
                `
                : ""
            }
            <div class="file-list">
              ${
                files.length
                  ? files
                      .map(
                        (file) => `
                          <div class="file-row-wrap">
                            <a class="file-row" href="/api/client/files/${file.id}" download>
                              <span class="file-icon">${icon(fileIcon(file.name), "icon-sm")}</span>
                              <span class="file-copy">
                                <strong>${escapeHtml(file.name)}</strong>
                                <small>${formatBytes(file.size)} · ${formatDateTime(file.createdAt)}</small>
                              </span>
                              ${icon("download", "icon-sm")}
                            </a>
                            <button
                              class="file-delete"
                              type="button"
                              data-action="delete-file"
                              data-file-id="${escapeHtml(file.id)}"
                              title="删除项目资料"
                              aria-label="删除项目资料 ${escapeHtml(file.name)}"
                              ${conversationBusy ? "disabled" : ""}
                            >
                              ${icon(state.deletingFileId === file.id ? "loader-circle" : "trash-2", "icon-sm")}
                            </button>
                          </div>
                        `
                      )
                      .join("")
                  : `<div class="empty-files">${icon("folder-open", "icon-sm")}可上传 Word、Excel、PPT、PDF、WPS、图片、视频或压缩包，单个文件最多 20MB</div>`
              }
            </div>
          </section>

          <section class="side-section acceptance-section">
            <div class="side-heading">
              <div><span>项目验收</span><strong>${accepted ? "已完成" : requested ? "待确认" : canAccept ? "可申请" : "进行中"}</strong></div>
              ${icon("badge-check", "icon-sm")}
            </div>
            ${
              accepted
                ? `<div class="acceptance-state done">${icon("badge-check", "icon-sm")}本阶段验收已完成，感谢你的确认。</div>`
                : requested
                  ? `<div class="acceptance-state waiting">${icon("clock-3", "icon-sm")}验收申请已提交，平台正在确认。</div>`
                  : canAccept
                    ? `
                      <p>当前阶段成果已经开放验收。确认结果符合目标后，可以提交验收说明。</p>
                      <form id="acceptance-form">
                        <textarea name="note" rows="2" maxlength="1200" placeholder="可补充验收说明"></textarea>
                        <button class="button primary" type="submit" ${state.accepting ? "disabled" : ""}>
                          ${icon(state.accepting ? "loader-circle" : "clipboard-check", "icon-sm")}
                          ${state.accepting ? "正在提交" : "确认并申请验收"}
                        </button>
                      </form>
                    `
                    : `
                      <div class="acceptance-locked">
                        ${icon("lock-keyhole", "icon-sm")}
                        <div>
                          <strong>AI 正在实现当前阶段</strong>
                          <p>阶段成果完成后，验收入口会自动开放。</p>
                          <div class="acceptance-progress"><i style="width:${progress}%"></i></div>
                        </div>
                      </div>
                    `
            }
          </section>
        </aside>

        <section class="chat-workspace">
          <header class="chat-header">
            <div class="engineer-profile">
              <span class="engineer-avatar">AI</span>
              <span>
                <strong>所想 AI 产品经理</strong>
                <small><i></i>${escapeHtml(activeConversation?.title || "当前 AI 对话")} · 负责需求梳理与进度说明</small>
              </span>
            </div>
            <div class="chat-header-note ${state.aiConnected ? "" : "maintenance"}">
              ${icon(state.aiConnected ? "lock-keyhole" : "triangle-alert", "icon-sm")}
              ${state.aiConnected ? "只读取当前项目资料" : "系统维护中，请联系管理员。"}
            </div>
          </header>

          <div class="run-state ${state.sending ? "active" : ""}" aria-label="项目执行进度">
            <div class="run-state-row">
              <span class="run-state-title">
                <i aria-hidden="true"></i>
                <span data-run-state-label>${state.sending ? "AI 正在执行" : "当前项目进度"}</span>
              </span>
              <strong data-project-stage-label>${escapeHtml(currentStage)}</strong>
              <span class="run-state-percent" data-project-progress-value>${progress}%</span>
            </div>
            <div class="run-state-track"><i data-project-progress-fill style="width:${progress}%"></i></div>
          </div>

          <div class="chat-body">
            <div class="conversation-pane">
              <div class="message-thread" id="message-thread" aria-live="polite">
                <div class="thread-intro">
                  <span>${icon("sparkles", "icon-sm")}</span>
                  <p>直接说你想做什么软件。我会梳理需求、说明进度，并把可用的结果直接交付给你。</p>
                </div>
                ${messages.map((message, index) => renderMessage(message, index, messages)).join("")}
                ${
                  state.sending && !state.streamingMessageId
                    ? `<div class="typing-row"><span class="engineer-avatar small">AI</span><span class="typing-text"><i></i><i></i><i></i>正在整理项目答复</span></div>`
                    : ""
                }
              </div>

              <div class="chat-composer">
                <form id="client-message-form">
                  <div class="composer-mode-row">
                    <div class="composer-mode-switch" role="group" aria-label="AI 对话模式">
                      ${Object.entries(conversationModeLabels)
                        .map(
                          ([mode, label]) => `
                            <button
                              type="button"
                              class="${activeMode === mode ? "active" : ""}"
                              data-action="set-conversation-mode"
                              data-mode="${escapeHtml(mode)}"
                              aria-pressed="${activeMode === mode ? "true" : "false"}"
                              ${conversationBusy ? "disabled" : ""}
                            >
                              ${icon(mode === "auto" ? "sparkles" : mode === "plan" ? "messages-square" : "play", "icon-sm")}
                              ${escapeHtml(label)}
                            </button>
                          `
                        )
                        .join("")}
                    </div>
                    <small class="composer-mode-hint">
                      ${activeMode === "plan" ? "本轮只梳理方案，不改动文件" : activeMode === "build" ? "本轮直接生成并交付软件文件" : "AI 会按你的需求自动选择方案或开工"}
                    </small>
                  </div>
                  <textarea id="client-message" name="message" rows="2" maxlength="6000" placeholder="有什么好玩的想法，我都尽可能帮你实现" ${conversationBusy ? "disabled" : ""}></textarea>
                  <div class="composer-bar">
                    <span>${icon("shield", "icon-sm")}内容只进入你的项目空间 · 可粘贴或拖入图片与文件</span>
                    <button class="send-button" type="submit" ${conversationBusy ? "disabled" : ""}>
                      ${icon(state.sending ? "loader-circle" : "arrow-up", "icon-sm")}
                      ${state.sending ? "整理中" : "发送"}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        </section>
      </main>
      ${state.feedbackOpen ? renderFeedbackModal() : ""}
      ${renderFileDropOverlay()}
      ${state.mediaViewer ? renderMediaViewer() : ""}
    </div>
  `;
  hydrateIcons();
  requestAnimationFrame(() => {
    const thread = document.querySelector("#message-thread");
    if (thread) {
      thread.scrollTop = followThread
        ? thread.scrollHeight
        : Math.min(
            previousScrollTop,
            Math.max(0, thread.scrollHeight - thread.clientHeight)
          );
    }
  });
}

function renderFeedbackModal() {
  return `
    <div class="client-feedback-backdrop" data-action="close-feedback">
      <section class="client-feedback-modal" data-feedback-panel role="dialog" aria-modal="true" aria-labelledby="client-feedback-title">
        <div class="client-feedback-head">
          <div>
            <span>${icon("message-square-warning", "icon-sm")}客户反馈</span>
            <h2 id="client-feedback-title">建议与投诉</h2>
            <p>对产品、沟通或项目处理有建议和问题，都可以直接告诉管理员。</p>
          </div>
          <button class="icon-button" type="button" data-action="close-feedback" aria-label="关闭">${icon("x", "icon-sm")}</button>
        </div>
        <form id="client-feedback-form">
          <fieldset class="feedback-kind-choice">
            <legend>反馈类型</legend>
            <label>
              <input type="radio" name="kind" value="suggestion" checked />
              <span>${icon("lightbulb", "icon-sm")}产品建议</span>
            </label>
            <label>
              <input type="radio" name="kind" value="complaint" />
              <span>${icon("triangle-alert", "icon-sm")}投诉问题</span>
            </label>
          </fieldset>
          <label class="feedback-message-field">
            <span>具体内容</span>
            <textarea name="message" rows="5" minlength="4" maxlength="1600" required placeholder="请说明发生了什么、希望我们怎么处理，或你希望增加什么功能。"></textarea>
          </label>
          <div class="client-feedback-foot">
            <span>${icon("shield-check", "icon-sm")}反馈只发送给平台管理员，不会进入公开区域</span>
            <button class="button primary" type="submit" ${state.feedbackSending ? "disabled" : ""}>
              ${icon(state.feedbackSending ? "loader-circle" : "send", "icon-sm")}
              ${state.feedbackSending ? "正在提交" : "提交反馈"}
            </button>
          </div>
        </form>
      </section>
    </div>
  `;
}

function renderFileDropOverlay() {
  return `
    <div class="client-drop-overlay" id="client-drop-overlay" aria-hidden="true">
      <div class="client-drop-panel">
        <div class="client-drop-visual" aria-hidden="true">
          <span class="client-drop-file document">${icon("file-text", "icon-lg")}</span>
          <span class="client-drop-file sheet">${icon("file-spreadsheet", "icon-lg")}</span>
          <span class="client-drop-file image">${icon("image", "icon-lg")}</span>
        </div>
        <strong>文件和图片拖动到此处即可上传</strong>
        <p>最多 ${maxUploadBatchSize} 个，每个 ${formatBytes(maxUploadFileBytes)}</p>
      </div>
    </div>
  `;
}

function safeMediaUrl(value) {
  try {
    const url = new URL(String(value || ""), window.location.origin);
    if (url.origin !== window.location.origin) return "";
    return `${url.pathname}${url.search}`;
  } catch {
    return "";
  }
}

function renderMediaViewer() {
  const viewer = state.mediaViewer;
  if (!viewer?.url) return "";
  const mediaUrl = safeMediaUrl(viewer.url);
  if (!mediaUrl) return "";
  return `
    <div class="client-media-viewer" data-action="close-media-viewer" role="dialog" aria-modal="true" aria-label="${escapeHtml(viewer.name || "图片预览")}">
      <section class="client-media-panel" data-media-panel>
        <header class="client-media-head">
          <span>${escapeHtml(viewer.name || "图片预览")}</span>
          <div>
            <a class="icon-button" href="${escapeHtml(mediaUrl)}" download title="下载原文件" aria-label="下载原文件">
              ${icon("download", "icon-sm")}
            </a>
            <button class="icon-button" type="button" data-action="close-media-viewer" title="关闭预览" aria-label="关闭预览">
              ${icon("x", "icon-sm")}
            </button>
          </div>
        </header>
        <div class="client-media-canvas">
          ${
            viewer.kind === "video"
              ? `<video src="${escapeHtml(mediaUrl)}" controls autoplay playsinline></video>`
              : `<img src="${escapeHtml(mediaUrl)}" alt="${escapeHtml(viewer.name || "图片预览")}" />`
          }
        </div>
      </section>
    </div>
  `;
}

function fileIcon(name) {
  const extension = String(name).split(".").pop()?.toLowerCase();
  if (["png", "jpg", "jpeg", "webp", "gif"].includes(extension)) return "image";
  if (["mp4", "webm", "mov", "m4v", "ogv"].includes(extension)) return "video";
  if (["xls", "xlsx", "xlsm", "xlt", "xltx", "csv", "tsv", "et", "numbers", "ods"].includes(extension)) return "table-2";
  if (extension === "pdf") return "file-text";
  if (["zip", "rar", "7z"].includes(extension)) return "file-archive";
  if (["doc", "docx", "docm", "dot", "dotx", "odt", "pages", "wps", "rtf"].includes(extension)) return "file-text";
  if (["ppt", "pptx", "pptm", "pps", "ppsx", "pot", "potx", "odp", "key", "dps"].includes(extension)) return "presentation";
  return "file";
}

function renderMessageAttachments(attachments = []) {
  if (!attachments.length) return "";
  return `
    <div class="message-attachments">
      ${attachments
        .map((attachment) => {
          const inlineUrl = attachment.inlineUrl || attachment.url;
          const downloadUrl = attachment.url || inlineUrl;
          if (attachment.kind === "image") {
            return `
              <button
                class="message-media image"
                type="button"
                data-action="open-media-viewer"
                data-media-kind="image"
                data-media-url="${escapeHtml(inlineUrl)}"
                data-media-name="${escapeHtml(attachment.name)}"
                aria-label="查看图片 ${escapeHtml(attachment.name)}"
              >
                <img src="${escapeHtml(inlineUrl)}" alt="${escapeHtml(attachment.name)}" loading="lazy" />
                <span class="message-media-caption">
                  <span>${escapeHtml(attachment.name)}</span>
                  ${icon("maximize-2", "icon-sm")}
                </span>
              </button>
            `;
          }
          if (attachment.kind === "video") {
            return `
              <figure class="message-media video">
                <video src="${escapeHtml(inlineUrl)}" controls preload="metadata" playsinline></video>
                <figcaption>${escapeHtml(attachment.name)}</figcaption>
              </figure>
            `;
          }
          if (attachment.canPreview && attachment.previewUrl) {
            return `
              <article class="message-delivery">
                <div class="message-delivery-head">
                  <span class="message-delivery-icon">${icon("monitor-play", "icon-lg")}</span>
                  <span class="message-delivery-copy">
                    <strong>可直接使用版</strong>
                    <span>${escapeHtml(attachment.name)}</span>
                    <small>${formatBytes(attachment.size)} · 打开即用，也可下载保存</small>
                  </span>
                </div>
                <div class="message-delivery-actions">
                  <a class="button primary small" href="${escapeHtml(attachment.previewUrl)}" target="_blank" rel="noopener noreferrer">
                    ${icon("monitor-play", "icon-sm")}打开使用
                  </a>
                  <a class="button ghost small" href="${escapeHtml(downloadUrl)}" download>
                    ${icon("download", "icon-sm")}下载文件
                  </a>
                </div>
              </article>
            `;
          }
          return `
            <a class="message-file" href="${escapeHtml(downloadUrl)}" download>
              ${icon(fileIcon(attachment.name), "icon-sm")}
              <span>${escapeHtml(attachment.name)}</span>
              ${icon("download", "icon-sm")}
            </a>
          `;
        })
        .join("")}
    </div>
  `;
}

function renderMessage(message, index, messages) {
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
  const text =
    customerFacingText(message.text) ||
    (isStreaming ? "正在读取你的需求并准备执行..." : "");
  return `
    <article class="project-message ${isClient ? "client" : isOwner ? "owner" : "assistant"} ${isStreaming ? "streaming" : ""}" data-message-id="${escapeHtml(message.id)}">
      <span class="message-avatar">${isClient ? "客" : isOwner ? "有" : "AI"}</span>
      <div class="message-content">
        <div class="message-meta">
          <strong>${escapeHtml(message.author || (isClient ? "客户" : "所想 AI 产品经理"))}</strong>
          <span>${formatDateTime(message.createdAt)}</span>
        </div>
        <div class="message-bubble">${escapeHtml(text)}${isStreaming ? `<span class="stream-cursor" aria-label="正在输出"></span>` : ""}</div>
        ${renderMessageAttachments(message.attachments || [])}
        ${renderMessageWorklog(message, index, messages, isStreaming)}
      </div>
    </article>
  `;
}

function scheduleStreamRender() {
  if (state.streamRenderFrame) return;
  state.streamRenderFrame = requestAnimationFrame(() => {
    state.streamRenderFrame = 0;
    updateStreamingMessage();
  });
}

function scheduleActivityRender() {
  if (state.activityRenderFrame) return;
  state.activityRenderFrame = requestAnimationFrame(() => {
    state.activityRenderFrame = 0;
    updateExecutionPanel();
  });
}

function updateStreamingMessage() {
  if (!state.streamingMessageId) return;
  const message = state.project?.messages?.find(
    (item) => item.id === state.streamingMessageId
  );
  if (!message) return;
  const article = Array.from(
    document.querySelectorAll(".project-message[data-message-id]")
  ).find((node) => node.dataset.messageId === state.streamingMessageId);
  const bubble = article?.querySelector(".message-bubble");
  if (!bubble) return;
  const thread = document.querySelector("#message-thread");
  const shouldFollow =
    state.followStream && thread && isThreadNearBottom(thread);
  bubble.innerHTML = `${escapeHtml(customerFacingText(message.text))}<span class="stream-cursor" aria-label="正在输出"></span>`;
  if (shouldFollow) {
    thread.scrollTop = thread.scrollHeight;
  }
}

function updateExecutionPanel() {
  const progress = visibleProgress();
  document.querySelectorAll("[data-project-progress-fill]").forEach((node) => {
    node.style.width = `${progress}%`;
  });
  document.querySelectorAll("[data-project-progress-value]").forEach((node) => {
    node.textContent = `${progress}%`;
  });
  const stageLabel = document.querySelector("[data-project-stage-label]");
  if (stageLabel && state.project) {
    stageLabel.textContent =
      state.project.currentStage || "需求与方案梳理";
  }
  document.querySelectorAll("[data-run-state-label]").forEach((node) => {
    node.textContent = state.sending ? "AI 正在执行" : "当前项目进度";
  });
  document.querySelectorAll(".run-state").forEach((node) => {
    node.classList.toggle("active", state.sending);
  });

  const messages = state.project?.messages || [];
  document.querySelectorAll("[data-message-worklog]").forEach((node) => {
    const messageId = node.dataset.messageWorklog;
    const index = messages.findIndex((message) => message.id === messageId);
    if (index < 0) return;
    const message = messages[index];
    const isStreaming = messageId === state.streamingMessageId;
    const events = executionEventsForMessage(message, index, messages);
    const status = executionState(events);
    const openOutputIds = new Set(
      Array.from(node.querySelectorAll(".worklog-output[open]"))
        .map((item) => item.dataset.outputId)
        .filter(Boolean)
    );
    node.classList.remove("waiting", "running", "done", "error");
    node.classList.add(status);
    node.classList.toggle(
      "open",
      worklogShouldOpen(message, isStreaming, messages)
    );
    const toggle = node.querySelector(".worklog-toggle");
    toggle?.setAttribute(
      "aria-expanded",
      node.classList.contains("open") ? "true" : "false"
    );
    const statusIcon = node.querySelector(".worklog-status-icon");
    if (statusIcon) statusIcon.innerHTML = icon("terminal", "icon-sm");
    const summary = node.querySelector(".worklog-summary-copy");
    if (summary) {
      summary.innerHTML = `
        <strong>${isStreaming ? "AI 工作过程" : "执行过程"}</strong>
        <small>${escapeHtml(executionSummary(events))}</small>
      `;
    }
    const body = node.querySelector(".worklog-body");
    if (body) {
      body.innerHTML = renderWorklogBody(message, index, messages, isStreaming);
      body.querySelectorAll(".worklog-output").forEach((item) => {
        item.open = openOutputIds.has(item.dataset.outputId);
      });
    }
  });
  hydrateIcons();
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

    if (event.type === "start") {
      const messages = state.project?.messages || [];
      const streamMessage = messages.find((item) => item.id === streamId);
      if (streamMessage) streamMessage.turnId = String(event.turnId || "");
      const clientMessage = [...messages]
        .reverse()
        .find((item) => item.role === "client");
      if (clientMessage) clientMessage.turnId = String(event.turnId || "");
      return;
    }

    if (event.type === "delta") {
      const message = state.project?.messages?.find((item) => item.id === streamId);
      if (!message) return;
      message.text += String(event.text || "");
      scheduleStreamRender();
      return;
    }

    if (event.type === "activity") {
      upsertActivity(event.activity);
      scheduleActivityRender();
      return;
    }

    if (event.type === "execution") {
      upsertExecution(event.execution);
      scheduleActivityRender();
      return;
    }

    if (event.type === "done") {
      const previousStreamId = state.streamingMessageId;
      const wasCollapsed = state.collapsedWorklogs.has(previousStreamId);
      if (event.reply?.id) {
        if (wasCollapsed) {
          state.collapsedWorklogs.add(event.reply.id);
        } else {
          state.expandedWorklogs.add(event.reply.id);
        }
      }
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
      state.aiConnected = false;
      state.project = null;
      state.account = null;
      state.loginError = silent
        ? "登录状态已失效，请重新输入账号和密码。"
        : "";
      return;
    }
    if (!response.ok) throw new Error(result.error || "项目空间暂时无法打开");
    state.project = result.project;
    state.activities = idleActivities(state.project);
    state.account = result.account || null;
    state.aiConnected = Boolean(result.aiConnected);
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
    render({ scrollToBottom: !silent });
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
    state.activities = idleActivities(state.project);
    state.account = result.account || { username };
    state.aiConnected = Boolean(result.aiConnected);
    state.authenticated = true;
    state.loginError = "";
    showToast("账号验证通过，项目空间已打开");
  } catch (error) {
    state.loginError =
      error instanceof Error ? error.message : "登录失败，请稍后再试";
  } finally {
    state.loggingIn = false;
    render({ scrollToBottom: true });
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
  if (
    state.sending ||
    state.uploading ||
    state.creatingConversation ||
    state.switchingConversation ||
    state.switchingMode ||
    state.deletingConversationId ||
    state.deletingFileId
  ) {
    return;
  }
  const input = form.querySelector("textarea");
  const message = String(input?.value || "").trim();
  if (!message) {
    showToast("请先输入项目需求或问题");
    input?.focus();
    return;
  }

  state.sending = true;
  state.followStream = true;
  state.activities = streamActivities();
  const streamId = `stream-${Date.now()}`;
  state.streamingMessageId = streamId;
  const conversationId = state.project.activeConversationId;
  const responseMode = state.project.responseMode || "auto";
  state.project.messages.push({
    id: `local-${Date.now()}`,
    conversationId,
    role: "client",
    author: state.project.client || "客户",
    text: message,
    createdAt: new Date().toISOString()
  });
  state.project.messages.push({
    id: streamId,
    conversationId,
    role: "assistant",
    author: "所想 AI 产品经理",
    text: "",
    createdAt: new Date().toISOString()
  });
  render({ scrollToBottom: true });

  try {
    const response = await fetch("/api/client/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ message, conversationId, mode: responseMode })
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
      syncIdleActivities();
    }
    if (result.mode === "provider") {
      showToast("AI 产品经理已回复");
    } else if (result.mode === "maintenance") {
      showToast("系统维护中，请联系管理员。");
    } else {
      showToast("项目需求已记录");
    }
  } catch (error) {
    const pendingReply = state.project?.messages?.find(
      (item) => item.id === streamId
    );
    if (pendingReply) {
      pendingReply.text = "系统维护中，请联系管理员。";
    }
    showToast("系统维护中，请联系管理员。");
    await loadSession(true);
  } finally {
    state.streamingMessageId = "";
    state.sending = false;
    render();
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

function uploadDisplayName(file) {
  const supplied = String(file?.name || "").trim();
  if (supplied) return supplied;
  const extensionByType = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/bmp": "bmp",
    "image/tiff": "tiff",
    "image/heic": "heic",
    "image/heif": "heif",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov",
    "video/ogg": "ogv"
  };
  const type = String(file?.type || "").toLowerCase();
  const extension = extensionByType[type] || (type.startsWith("image/") ? "png" : "mp4");
  const stamp = new Date()
    .toISOString()
    .replace(/[-:TZ.]/g, "")
    .slice(0, 14);
  return `粘贴${type.startsWith("image/") ? "图片" : "视频"}-${stamp}.${extension}`;
}

async function uploadFiles(fileList) {
  const selectedFiles = Array.from(fileList || []).filter(Boolean);
  if (!selectedFiles.length || state.uploading) return;
  if (selectedFiles.length > maxUploadBatchSize) {
    showToast(`一次最多上传 ${maxUploadBatchSize} 个文件`);
    return;
  }
  const files = selectedFiles;
  if (
    state.sending ||
    state.creatingConversation ||
    state.switchingConversation ||
    state.switchingMode ||
    state.deletingConversationId ||
    state.deletingFileId
  ) {
    showToast("请等待当前 AI 回复完成后再上传");
    return;
  }
  const oversized = files.find(
    (file) => Number(file.size || 0) > maxUploadFileBytes
  );
  if (oversized) {
    showToast("单个文件不能超过 20MB");
    return;
  }

  state.uploading = true;
  render();
  let uploaded = 0;
  let failed = 0;
  let lastError = "";
  try {
    for (const file of files) {
      try {
        const data = await readFileAsBase64(file);
        const response = await fetch("/api/client/files", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({
            name: uploadDisplayName(file),
            type: file.type || "application/octet-stream",
            data,
            conversationId: state.project.activeConversationId
          })
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "附件上传失败");
        state.project = result.project;
        uploaded += 1;
      } catch (error) {
        failed += 1;
        lastError = error instanceof Error ? error.message : "附件上传失败";
      }
    }
    if (uploaded) {
      state.followStream = true;
      syncIdleActivities();
    }
    if (failed) {
      showToast(
        uploaded
          ? `已上传 ${uploaded} 个文件，${failed} 个失败：${lastError}`
          : lastError
      );
    } else {
      showToast(files.length > 1 ? `已上传 ${uploaded} 个项目资料` : "项目资料已上传");
    }
  } finally {
    state.uploading = false;
    render();
  }
}

async function uploadFile(file) {
  return uploadFiles(file ? [file] : []);
}

function dragContainsFiles(event) {
  return Array.from(event.dataTransfer?.types || []).includes("Files");
}

function setFileDropOverlay(visible) {
  const overlay = document.querySelector("#client-drop-overlay");
  if (!overlay) return;
  overlay.classList.toggle("visible", visible);
  overlay.setAttribute("aria-hidden", visible ? "false" : "true");
}

function resetFileDropOverlay() {
  fileDragDepth = 0;
  setFileDropOverlay(false);
}

async function requestAcceptance(form) {
  if (state.accepting) return;
  if (
    state.project.acceptanceStatus === "requested" ||
    state.project.acceptanceStatus === "accepted"
  ) {
    return;
  }
  if (state.project.readyForAcceptance !== true) {
    showToast("当前阶段成果尚未提交，暂时不能申请验收");
    return;
  }
  state.accepting = true;
  render();
  try {
    const data = new FormData(form);
    const response = await fetch("/api/client/accept", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        note: String(data.get("note") || ""),
        conversationId: state.project.activeConversationId
      })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "验收申请提交失败");
    state.project = result.project;
    showToast("验收申请已提交，平台会尽快确认");
  } catch (error) {
    showToast(error instanceof Error ? error.message : "验收申请提交失败");
  } finally {
    state.accepting = false;
    render();
  }
}

async function submitFeedback(form) {
  if (state.feedbackSending) return;
  const data = new FormData(form);
  const message = String(data.get("message") || "").trim();
  if (message.length < 4) {
    showToast("请再具体说明一下你的建议或问题");
    form.querySelector("textarea")?.focus();
    return;
  }
  state.feedbackSending = true;
  render();
  try {
    const response = await fetch("/api/client/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        kind: String(data.get("kind") || "suggestion"),
        message,
        conversationId: state.project.activeConversationId
      })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "反馈提交失败");
    state.feedbackOpen = false;
    showToast("已收到，管理员会第一时间查看并处理");
  } catch (error) {
    showToast(error instanceof Error ? error.message : "反馈提交失败");
  } finally {
    state.feedbackSending = false;
    render();
  }
}

function resetConversationView() {
  state.activities = idleActivities(state.project);
  state.followStream = true;
  state.expandedWorklogs.clear();
  state.collapsedWorklogs.clear();
  state.streamingMessageId = "";
}

async function createConversation() {
  if (
    state.sending ||
    state.uploading ||
    state.creatingConversation ||
    state.switchingConversation ||
    state.switchingMode ||
    state.deletingConversationId ||
    state.deletingFileId
  ) {
    return;
  }
  state.creatingConversation = true;
  render();
  try {
    const response = await fetch("/api/client/conversations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: "{}"
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "新建 AI 对话失败");
    state.project = result.project;
    resetConversationView();
    showToast("已开启全新 AI 对话");
  } catch (error) {
    showToast(error instanceof Error ? error.message : "新建 AI 对话失败");
  } finally {
    state.creatingConversation = false;
    render({ scrollToBottom: true });
    document.querySelector("#client-message")?.focus();
  }
}

async function selectConversation(conversationId) {
  if (
    !conversationId ||
    conversationId === state.project?.activeConversationId ||
    state.sending ||
    state.uploading ||
    state.creatingConversation ||
    state.switchingConversation
  ) {
    return;
  }
  state.switchingConversation = true;
  render();
  try {
    const response = await fetch("/api/client/conversations/select", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ conversationId })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "切换 AI 对话失败");
    state.project = result.project;
    resetConversationView();
  } catch (error) {
    showToast(error instanceof Error ? error.message : "切换 AI 对话失败");
  } finally {
    state.switchingConversation = false;
    render({ scrollToBottom: true });
    document.querySelector("#client-message")?.focus();
  }
}

async function setConversationMode(mode) {
  if (!conversationModeLabels[mode] || state.switchingMode) return;
  const conversation =
    state.project?.conversations?.find(
      (item) => item.id === state.project.activeConversationId
    ) || null;
  if ((conversation?.responseMode || state.project?.responseMode || "auto") === mode) {
    return;
  }
  if (
    state.sending ||
    state.uploading ||
    state.creatingConversation ||
    state.switchingConversation ||
    state.deletingConversationId ||
    state.deletingFileId
  ) {
    showToast("请等待当前操作完成后再切换模式");
    return;
  }

  const conversationId = state.project.activeConversationId;
  const previousMode = state.project.responseMode || "auto";
  state.switchingMode = true;
  state.project.responseMode = mode;
  if (conversation) conversation.responseMode = mode;
  render();
  try {
    const response = await fetch("/api/client/conversations/mode", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ conversationId, mode })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "切换对话模式失败");
    state.project = result.project;
    syncIdleActivities();
    showToast(`当前对话已切换为${conversationModeLabels[mode]}`);
  } catch (error) {
    if (state.project) state.project.responseMode = previousMode;
    showToast(error instanceof Error ? error.message : "切换对话模式失败");
    await loadSession(true);
  } finally {
    state.switchingMode = false;
    render();
    document.querySelector("#client-message")?.focus();
  }
}

async function deleteConversation(conversationId) {
  if (
    !conversationId ||
    state.sending ||
    state.uploading ||
    state.creatingConversation ||
    state.switchingConversation ||
    state.switchingMode ||
    state.deletingConversationId ||
    state.deletingFileId
  ) {
    return;
  }
  const conversation = state.project?.conversations?.find(
    (item) => item.id === conversationId
  );
  if (!conversation) return;
  if (
    !window.confirm(
      `删除 AI 对话“${conversation.title || "新对话"}”？该对话中的聊天记录也会一起删除。`
    )
  ) {
    return;
  }

  state.deletingConversationId = conversationId;
  render();
  try {
    const response = await fetch(
      `/api/client/conversations/${encodeURIComponent(conversationId)}`,
      {
        method: "DELETE",
        credentials: "same-origin"
      }
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "删除 AI 对话失败");
    state.project = result.project;
    resetConversationView();
    showToast("AI 对话已删除");
  } catch (error) {
    showToast(error instanceof Error ? error.message : "删除 AI 对话失败");
  } finally {
    state.deletingConversationId = "";
    render({ scrollToBottom: true });
    document.querySelector("#client-message")?.focus();
  }
}

async function deleteFile(fileId) {
  if (
    !fileId ||
    state.sending ||
    state.uploading ||
    state.creatingConversation ||
    state.switchingConversation ||
    state.switchingMode ||
    state.deletingConversationId ||
    state.deletingFileId
  ) {
    return;
  }
  const file = state.project?.files?.find((item) => item.id === fileId);
  if (!file) return;
  if (!window.confirm(`删除项目资料“${file.name}”？删除后无法从项目空间恢复。`)) {
    return;
  }

  state.deletingFileId = fileId;
  render();
  try {
    const response = await fetch(`/api/client/files/${encodeURIComponent(fileId)}`, {
      method: "DELETE",
      credentials: "same-origin"
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "删除项目资料失败");
    state.project = result.project;
    syncIdleActivities();
    showToast(result.previewRemoved ? "资料和对应成品预览已删除" : "项目资料已删除");
  } catch (error) {
    showToast(error instanceof Error ? error.message : "删除项目资料失败");
  } finally {
    state.deletingFileId = "";
    render();
  }
}

document.addEventListener("click", (event) => {
  const actionNode = event.target.closest("[data-action]");
  if (!actionNode) return;
  const { action } = actionNode.dataset;
  if (action === "open-media-viewer") {
    const mediaUrl = safeMediaUrl(actionNode.dataset.mediaUrl);
    if (!mediaUrl) {
      showToast("图片地址已失效，请重新上传");
      return;
    }
    state.mediaViewer = {
      kind: actionNode.dataset.mediaKind === "video" ? "video" : "image",
      url: mediaUrl,
      name: actionNode.dataset.mediaName || "附件预览"
    };
    render();
    requestAnimationFrame(() =>
      document.querySelector(".client-media-head .icon-button:last-child")?.focus()
    );
    return;
  }
  if (action === "close-media-viewer") {
    if (
      actionNode.classList.contains("client-media-viewer") &&
      event.target.closest("[data-media-panel]")
    ) {
      return;
    }
    state.mediaViewer = null;
    render();
    return;
  }
  if (action === "toggle-worklog") {
    const worklog = actionNode.closest("[data-message-worklog]");
    const worklogId = actionNode.dataset.worklogId;
    if (!worklog || !worklogId) return;
    const willOpen = !worklog.classList.contains("open");
    worklog.classList.toggle("open", willOpen);
    actionNode.setAttribute("aria-expanded", willOpen ? "true" : "false");
    if (willOpen) {
      state.collapsedWorklogs.delete(worklogId);
      state.expandedWorklogs.add(worklogId);
    } else {
      state.expandedWorklogs.delete(worklogId);
      state.collapsedWorklogs.add(worklogId);
    }
    return;
  }
  if (action === "reload") loadSession();
  if (action === "logout") logout();
  if (action === "new-conversation") createConversation();
  if (action === "select-conversation") {
    selectConversation(actionNode.dataset.conversationId);
  }
  if (action === "set-conversation-mode") {
    setConversationMode(actionNode.dataset.mode);
  }
  if (action === "delete-conversation") {
    deleteConversation(actionNode.dataset.conversationId);
  }
  if (action === "delete-file") {
    deleteFile(actionNode.dataset.fileId);
  }
  if (action === "choose-file") document.querySelector("#client-file-input")?.click();
  if (action === "open-feedback") {
    state.feedbackOpen = true;
    render();
    requestAnimationFrame(() => document.querySelector("#client-feedback-form textarea")?.focus());
  }
  if (action === "close-feedback") {
    if (
      actionNode.classList.contains("client-feedback-backdrop") &&
      event.target.closest("[data-feedback-panel]")
    ) {
      return;
    }
    state.feedbackOpen = false;
    render();
  }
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
  if (event.target.id === "client-feedback-form") {
    event.preventDefault();
    submitFeedback(event.target);
  }
});

document.addEventListener("change", (event) => {
  if (event.target.id === "client-file-input") {
    uploadFiles(event.target.files);
    event.target.value = "";
  }
});

document.addEventListener("paste", (event) => {
  if (!state.authenticated || !state.project) return;
  const messageForm = event.target.closest?.("#client-message-form");
  if (!messageForm) return;
  const mediaFiles = Array.from(event.clipboardData?.items || [])
    .filter((item) => item.kind === "file" && /^(image|video)\//i.test(item.type))
    .map((item) => item.getAsFile())
    .filter(Boolean);
  if (!mediaFiles.length) return;
  event.preventDefault();
  uploadFiles(mediaFiles);
});

document.addEventListener("dragenter", (event) => {
  if (!state.authenticated || !state.project || !dragContainsFiles(event)) return;
  event.preventDefault();
  fileDragDepth += 1;
  setFileDropOverlay(true);
});

document.addEventListener("dragover", (event) => {
  if (!state.authenticated || !state.project || !dragContainsFiles(event)) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  setFileDropOverlay(true);
});

document.addEventListener("dragleave", (event) => {
  if (!state.authenticated || !state.project || !dragContainsFiles(event)) return;
  event.preventDefault();
  fileDragDepth = Math.max(0, fileDragDepth - 1);
  if (fileDragDepth === 0) setFileDropOverlay(false);
});

document.addEventListener("drop", (event) => {
  if (!state.authenticated || !state.project || !dragContainsFiles(event)) return;
  event.preventDefault();
  const files = Array.from(event.dataTransfer?.files || []);
  resetFileDropOverlay();
  uploadFiles(files);
});

window.addEventListener("blur", resetFileDropOverlay);

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && state.mediaViewer) {
    state.mediaViewer = null;
    render();
    return;
  }
  if (event.key === "Escape" && state.feedbackOpen) {
    state.feedbackOpen = false;
    render();
    return;
  }
  if (event.target.id === "client-message" && event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    event.target.closest("form")?.requestSubmit();
  }
});

document.addEventListener(
  "wheel",
  (event) => {
    if (state.sending && event.deltaY < 0 && event.target.closest("#message-thread")) {
      state.followStream = false;
    }
  },
  { passive: true }
);

document.addEventListener(
  "scroll",
  (event) => {
    if (state.sending && event.target.id === "message-thread") {
      state.followStream = isThreadNearBottom(event.target);
    }
  },
  true
);

document.addEventListener(
  "wheel",
  (event) => {
    if (event.deltaY >= 0) return;
    if (event.target.closest("#message-thread")) {
      state.followStream = false;
    }
  },
  { capture: true, passive: true }
);

loadSession();
state.refreshTimer = setInterval(() => {
  if (
    !document.hidden &&
    !state.sending &&
    !state.uploading &&
    !state.accepting &&
    !state.creatingConversation &&
    !state.switchingConversation &&
    !state.switchingMode &&
    !state.deletingConversationId &&
    !state.deletingFileId &&
    !state.feedbackOpen
  ) {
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
