const app = document.querySelector("#app");
const overlayRoot = document.querySelector("#overlay-root");
const toastNode = document.querySelector("#toast");

const orderStatuses = [
  { id: "inquiry", label: "新询盘", color: "#b57b17" },
  { id: "quoting", label: "待报价", color: "#5364b9" },
  { id: "active", label: "制作中", color: "#0f7a6e" },
  { id: "review", label: "待回款", color: "#d66342" },
  { id: "done", label: "已完成", color: "#69766f" }
];

const offlineState = {
  business: { name: "有单软件定制", owner: "主理人", paymentUrl: "", storeUrl: "http://localhost:4174/?store=1" },
  services: [
    {
      id: "content-pack",
      name: "软件需求梳理包",
      kicker: "先理需求",
      description: "把一个软件想法拆成可讨论的功能、流程和优先级，先判断是否值得做。",
      price: 199,
      days: 0,
      margin: 82,
      deliverables: ["1 份需求清单", "1 张核心流程草图", "1 份功能优先级", "1 次范围确认"],
      active: true
    },
    {
      id: "landing-page",
      name: "单页工具试做",
      kicker: "单个工具",
      description: "围绕预约、报名、询价或登记中的一个场景，做一个轻量网页工具。",
      price: 499,
      days: 0,
      margin: 76,
      deliverables: ["1 个响应式单页工具", "基础表单与数据提交", "基础部署协助", "1 轮集中修改"],
      active: true
    },
    {
      id: "launch-sprint",
      name: "业务流程定制",
      kicker: "流程定制",
      description: "围绕一个核心业务流程，整理需求并做一个基础业务模块或内部工具。",
      price: 999,
      days: 0,
      margin: 71,
      deliverables: ["需求与流程梳理", "1 个核心业务模块", "基础后台或数据看板", "1 轮集中修改"],
      active: true
    }
  ],
  agents: [
    { id: "chief", name: "小总", role: "经营调度", description: "拆目标、排优先级、盯风险", color: "#d66342" },
    { id: "sales", name: "有预算", role: "商务报价", description: "询价判断、报价与跟进", color: "#0f7a6e" },
    { id: "copy", name: "一稿过", role: "内容策划", description: "标题、文案、脚本和方案", color: "#d29a26" },
    { id: "design", name: "门面担当", role: "落地页与视觉", description: "页面结构、视觉和转化", color: "#5a69c9" },
    { id: "ops", name: "按点交", role: "项目交付", description: "排期、待办和交付验收", color: "#69766f" }
  ],
  channels: [
    { id: "client-room", name: "客户需求协作群", type: "客户协作群" },
    { id: "internal", name: "工作室经营群", type: "内部群" }
  ],
  messages: [],
  orders: [],
  invoices: [],
  tasks: [],
  cashSeries: [1200, 800, 2400, 1600, 4200, 2800, 3000],
  settings: {
    dailyTarget: 3000,
    defaultPaymentTerms: "50% 预付款锁定制作安排，余款按书面约定支付",
    clientPortalNote: "提交后会人工查看并回复。范围、报价和开始安排以书面确认为准。"
  }
};

let state = null;
let online = false;
let aiConfigured = false;
let saveTimer = null;
let toastTimer = null;

const ui = {
  view: location.hash.replace("#", "") || "office",
  channelId: "client-room",
  mentionId: "chief",
  sending: false,
  draggingOrderId: null,
  storeServiceId: "content-pack",
  storeSuccessId: null,
  storeSubmitting: false,
  storeError: "",
  projectWorkspaceUrl: "",
  projectTemporaryPassword: "",
  currentProject: null,
  currentAccount: null
};

if (!["office", "orders", "services", "finance"].includes(ui.view)) {
  ui.view = "office";
}

const isStoreMode = new URLSearchParams(location.search).get("store") === "1";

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

function money(value) {
  return `¥${Number(value || 0).toLocaleString("zh-CN", { maximumFractionDigits: 0 })}`;
}

function formatDate(value) {
  if (!value) return "未定";
  const parts = String(value).split("-");
  if (parts.length !== 3) return value;
  return `${Number(parts[1])}月${Number(parts[2])}日`;
}

function statusMeta(status) {
  return orderStatuses.find((item) => item.id === status) || orderStatuses[0];
}

function agentById(id) {
  return state.agents.find((agent) => agent.id === id);
}

function serviceById(id) {
  return state.services.find((service) => service.id === id);
}

function initials(name = "") {
  return name.trim().slice(0, 2).toUpperCase() || "AI";
}

function normalizeState(raw) {
  const next = { ...structuredClone(offlineState), ...raw };
  next.business = { ...offlineState.business, ...(raw.business || {}) };
  next.settings = { ...offlineState.settings, ...(raw.settings || {}) };
  next.agents = Array.isArray(raw.agents) && raw.agents.length ? raw.agents : offlineState.agents;
  next.services = Array.isArray(raw.services) ? raw.services : offlineState.services;
  next.channels = Array.isArray(raw.channels) && raw.channels.length ? raw.channels : offlineState.channels;
  next.messages = Array.isArray(raw.messages) ? raw.messages : [];
  next.orders = Array.isArray(raw.orders) ? raw.orders : [];
  next.invoices = Array.isArray(raw.invoices) ? raw.invoices : [];
  next.tasks = Array.isArray(raw.tasks) ? raw.tasks : [];
  next.cashSeries = Array.isArray(raw.cashSeries) && raw.cashSeries.length === 7 ? raw.cashSeries : offlineState.cashSeries;
  return next;
}

async function loadState() {
  if (isStoreMode) {
    try {
      const siteResponse = await fetch("/api/public/site", { cache: "no-store" });
      if (!siteResponse.ok) throw new Error("Public site request failed");
      const site = await siteResponse.json();
      state = normalizeState({
        business: site.business,
        services: site.services,
        settings: site.settings
      });
      online = true;
    } catch {
      state = normalizeState(offlineState);
      online = false;
    }
    if (!state.services.some((service) => service.id === ui.storeServiceId)) {
      ui.storeServiceId = state.services.find((service) => service.active)?.id || state.services[0]?.id;
    }
    return;
  }

  try {
    const [stateResponse, healthResponse] = await Promise.all([
      fetch("/api/state", { cache: "no-store" }),
      fetch("/api/health", { cache: "no-store" })
    ]);
    if (!stateResponse.ok) throw new Error("State request failed");
    state = normalizeState(await stateResponse.json());
    if (healthResponse.ok) {
      const health = await healthResponse.json();
      aiConfigured = Boolean(health.aiConfigured);
    }
    online = true;
    localStorage.setItem("youdan-state", JSON.stringify(state));
  } catch {
    try {
      const cached = JSON.parse(localStorage.getItem("youdan-state") || "null");
      state = normalizeState(cached || offlineState);
    } catch {
      state = normalizeState(offlineState);
    }
    online = false;
  }
  if (!state.services.some((service) => service.id === ui.storeServiceId)) {
    ui.storeServiceId = state.services.find((service) => service.active)?.id || state.services[0]?.id;
  }
}

function queueSave() {
  if (isStoreMode) return;
  localStorage.setItem("youdan-state", JSON.stringify(state));
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    if (!online) return;
    try {
      const response = await fetch("/api/state", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(state)
      });
      if (!response.ok) throw new Error("Save failed");
    } catch {
      online = false;
      showToast("服务暂不可用，当前修改已保存在本机");
    }
  }, 180);
}

function createId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function showToast(message) {
  toastNode.textContent = message;
  toastNode.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastNode.classList.remove("show"), 2200);
}

function render() {
  if (!state) {
    app.innerHTML = `<div style="min-height:100vh;display:grid;place-items:center;color:#69736e;font:14px sans-serif">正在打开有单软件定制...</div>`;
    return;
  }
  app.innerHTML = isStoreMode ? renderStore() : renderAdmin();
  hydrateIcons();
}

function hydrateIcons() {
  if (window.lucide?.createIcons) {
    window.lucide.createIcons({
      attrs: { "stroke-width": 1.8 },
      nameAttr: "data-lucide"
    });
  }
}

function totals() {
  const cashCollected = state.orders.reduce((sum, order) => sum + Number(order.paid || 0), 0);
  const receivable = state.orders
    .filter((order) => order.status !== "done")
    .reduce((sum, order) => sum + Math.max(0, Number(order.amount || 0) - Number(order.paid || 0)), 0);
  const pipeline = state.orders
    .filter((order) => ["inquiry", "quoting"].includes(order.status))
    .reduce((sum, order) => sum + Number(order.amount || 0), 0);
  const estimatedProfit = state.orders
    .filter((order) => order.status !== "done")
    .reduce((sum, order) => {
      const service = serviceById(order.serviceId);
      return sum + Number(order.amount || 0) * (Number(service?.margin || 70) / 100);
    }, 0);
  const openTasks = state.tasks.filter((task) => !task.done);
  const dailyCollected = Number(state.cashSeries.at(-1) || 0);
  return { cashCollected, receivable, pipeline, estimatedProfit, openTasks, dailyCollected };
}

function renderAdmin() {
  return `
    <div class="app-shell">
      ${renderSidebar()}
      <main class="main-shell">
        ${renderTopbar()}
        <div class="content-wrap">
          ${renderView()}
        </div>
      </main>
      ${renderMobileNav()}
    </div>
  `;
}

function renderSidebar() {
  const stats = totals();
  const nav = [
    { id: "office", label: "AI 办公室", icon: "messages-square", badge: stats.openTasks.length },
    { id: "orders", label: "订单管道", icon: "columns-3", badge: state.orders.filter((order) => order.status !== "done").length },
    { id: "services", label: "赚钱产品", icon: "package-open" },
    { id: "finance", label: "收入与回款", icon: "badge-dollar-sign", badge: state.invoices.filter((invoice) => invoice.status !== "paid").length }
  ];
  const capacity = Math.min(92, 58 + state.orders.filter((order) => order.status === "active").length * 8);
  return `
    <aside class="sidebar">
      <div class="brand">
        <span class="brand-mark">有</span>
        <div class="brand-copy">
          <strong>${escapeHtml(state.business.name)}</strong>
          <span>一个人的 AI 工作室</span>
        </div>
      </div>
      <button class="workspace-switch" data-action="settings" aria-label="打开工作室设置">
        <span class="workspace-avatar">${escapeHtml(initials(state.business.owner))}</span>
        <span class="workspace-switch-copy">
          <strong>${escapeHtml(state.business.owner)} · 主理人</strong>
          <span>${online ? "经营数据已同步" : "本地保存模式"}</span>
        </span>
        ${icon("chevrons-up-down", "icon-sm")}
      </button>
      <div class="nav-label">经营台</div>
      <nav class="main-nav">
        ${nav
          .map(
            (item) => `
              <button class="nav-item ${ui.view === item.id ? "active" : ""}" data-action="navigate" data-view="${item.id}">
                ${icon(item.icon)}
                <span>${item.label}</span>
                ${item.badge ? `<span class="badge">${item.badge}</span>` : ""}
              </button>
            `
          )
          .join("")}
      </nav>
      <div class="sidebar-team">
        <div class="sidebar-section-label">AI 团队</div>
        <div class="agent-list">
          ${state.agents
            .map(
              (agent) => `
                <button class="agent-item" data-action="mention-agent" data-agent-id="${agent.id}">
                  <span class="avatar" style="background:${agent.color}">${escapeHtml(initials(agent.name))}</span>
                  <span class="agent-item-copy">
                    <strong>${escapeHtml(agent.name)}</strong>
                    <span>${escapeHtml(agent.role)}</span>
                  </span>
                  <span class="online-dot"></span>
                </button>
              `
            )
            .join("")}
        </div>
      </div>
      <div class="sidebar-bottom">
        <div class="capacity-box">
          <div class="capacity-top"><span>本周交付负荷</span><strong>${capacity}%</strong></div>
          <div class="capacity-bar"><i style="width:${capacity}%"></i></div>
          <div class="capacity-note">${stats.openTasks.length} 项待办，${state.orders.filter((order) => order.status === "active").length} 个项目正在制作。</div>
        </div>
      </div>
    </aside>
  `;
}

function viewCopy() {
  if (ui.view === "orders") {
    return { title: "订单管道", subtitle: "从询盘到回款，每一单都在一个视图里推进" };
  }
  if (ui.view === "services") {
    return { title: "赚钱产品", subtitle: "把能力做成标准化套餐，减少报价与范围扯皮" };
  }
  if (ui.view === "finance") {
    return { title: "收入与回款", subtitle: "盯住现金流，而不是只盯完成了多少任务" };
  }
  return { title: "AI 办公室", subtitle: "在群聊里派活，在经营台里收钱" };
}

function renderTopbar() {
  const copy = viewCopy();
  return `
    <header class="topbar">
      <div class="view-heading">
        <h1>${copy.title}</h1>
        <p>${copy.subtitle}</p>
      </div>
      <div class="topbar-actions">
        <span class="status-chip"><span class="online-dot"></span>${aiConfigured ? "真实 AI 已连接" : "本地业务助手"}</span>
        <button class="button ghost" data-action="copy-store-link" title="复制客户下单页链接">
          ${icon("external-link")} <span>客户下单页</span>
        </button>
        <button class="button primary" data-action="add-order">
          ${icon("plus")} <span>新建订单</span>
        </button>
      </div>
    </header>
  `;
}

function renderMobileNav() {
  const items = [
    { id: "office", label: "办公室", icon: "messages-square" },
    { id: "orders", label: "订单", icon: "columns-3" },
    { id: "services", label: "产品", icon: "package-open" },
    { id: "finance", label: "收入", icon: "badge-dollar-sign" },
    { id: "store", label: "客户页", icon: "external-link" }
  ];
  return `
    <nav class="mobile-nav">
      ${items
        .map(
          (item) => `
            <button class="${ui.view === item.id ? "active" : ""}" data-action="${item.id === "store" ? "copy-store-link" : `navigate`}" data-view="${item.id}">
              ${icon(item.icon, "icon-lg")}
              <span>${item.label}</span>
            </button>
          `
        )
        .join("")}
    </nav>
  `;
}

function renderView() {
  if (ui.view === "orders") return renderOrders();
  if (ui.view === "services") return renderServices();
  if (ui.view === "finance") return renderFinance();
  return renderOffice();
}

function renderMetrics() {
  const stats = totals();
  return `
    <section class="metrics-grid" aria-label="经营指标">
      <article class="metric-card">
        <div class="metric-head"><span>已回款</span><span class="metric-icon">${icon("badge-check", "icon-sm")}</span></div>
        <div class="metric-value">${money(stats.cashCollected)}</div>
        <div class="metric-foot positive">所有订单累计到账</div>
      </article>
      <article class="metric-card">
        <div class="metric-head"><span>待回款</span><span class="metric-icon">${icon("wallet-cards", "icon-sm")}</span></div>
        <div class="metric-value">${money(stats.receivable)}</div>
        <div class="metric-foot">今天优先催 ${Math.min(2, state.invoices.filter((invoice) => invoice.status !== "paid").length)} 笔</div>
      </article>
      <article class="metric-card">
        <div class="metric-head"><span>询盘管道</span><span class="metric-icon">${icon("radar", "icon-sm")}</span></div>
        <div class="metric-value">${money(stats.pipeline)}</div>
        <div class="metric-foot">${state.orders.filter((order) => ["inquiry", "quoting"].includes(order.status)).length} 个机会待推进</div>
      </article>
      <article class="metric-card">
        <div class="metric-head"><span>预计毛利</span><span class="metric-icon">${icon("trending-up", "icon-sm")}</span></div>
        <div class="metric-value">${money(stats.estimatedProfit)}</div>
        <div class="metric-foot">按当前服务套餐毛利率估算</div>
      </article>
    </section>
  `;
}

function renderOffice() {
  return `
    ${renderMetrics()}
    <div class="office-layout">
      ${renderChatPanel()}
      ${renderOpsPanel()}
    </div>
  `;
}

function renderChatPanel() {
  const channel = state.channels.find((item) => item.id === ui.channelId) || state.channels[0];
  const messages = state.messages.filter((message) => message.channelId === channel.id);
  const teamAvatars = state.agents
    .slice(0, 4)
    .map((agent) => `<span class="avatar sm" style="background:${agent.color};color:white">${escapeHtml(initials(agent.name))}</span>`)
    .join("");
  return `
    <section class="panel chat-panel">
      <div class="chat-head">
        <div class="chat-title">
          <span class="channel-mark">${icon("messages-square")}</span>
          <div class="chat-title-copy">
            <strong>${escapeHtml(channel.name)}</strong>
            <span>${escapeHtml(channel.description || channel.type)}</span>
          </div>
        </div>
        <div class="channel-switcher">
          ${state.channels
            .map(
              (item) => `
                <button class="channel-tab ${item.id === channel.id ? "active" : ""}" data-action="select-channel" data-channel-id="${item.id}">
                  ${escapeHtml(item.type)}
                </button>
              `
            )
            .join("")}
        </div>
        <div class="avatar-stack">
          ${teamAvatars}
          <span class="avatar-count">${state.agents.length} AI 在线</span>
        </div>
      </div>
      <div class="chat-thread" id="chat-thread">
        <div class="day-divider">今天 · 现金优先</div>
        ${messages.map(renderMessage).join("")}
        ${
          ui.sending
            ? `
              <div class="typing">
                <span class="avatar sm" style="background:${agentById(ui.mentionId)?.color || "#0f7a6e"};color:white">${escapeHtml(initials(agentById(ui.mentionId)?.name || "AI"))}</span>
                <span>${escapeHtml(agentById(ui.mentionId)?.name || "AI")} 正在整理</span>
                <span class="typing-dots"><i></i><i></i><i></i></span>
              </div>
            `
            : ""
        }
      </div>
      <div class="quick-prompts">
        <button class="prompt-chip" data-action="use-prompt" data-prompt="列出今天离现金最近的 3 件事">今日赚钱顺序</button>
        <button class="prompt-chip" data-action="use-prompt" data-prompt="帮我把青禾茶事的报价整理成可直接发送的版本">生成报价草案</button>
        <button class="prompt-chip" data-action="use-prompt" data-prompt="指出当前项目最大的交付风险，并给出今天能完成的动作">检查交付风险</button>
        <button class="prompt-chip" data-action="use-prompt" data-prompt="给 Mori Lab 写一封不尴尬但明确的催款邮件">催尾款邮件</button>
      </div>
      <div class="composer">
        <div class="composer-box">
          <label class="sr-only" for="chat-input">给 AI 团队发送消息</label>
          <textarea id="chat-input" placeholder="像 @ 同事一样安排任务，Enter 发送，Shift + Enter 换行"></textarea>
          <div class="composer-tools">
            <div class="composer-left">
              ${icon("at-sign", "icon-sm")}
              <label class="sr-only" for="mention-select">选择 AI 员工</label>
              <select class="mention-select" id="mention-select">
                ${state.agents
                  .map(
                    (agent) => `
                      <option value="${agent.id}" ${ui.mentionId === agent.id ? "selected" : ""}>${escapeHtml(agent.name)} · ${escapeHtml(agent.role)}</option>
                    `
                  )
                  .join("")}
              </select>
              <span style="font-size:10px;color:var(--muted)">会用当前订单与待办作为上下文</span>
            </div>
            <div class="composer-right">
              <button class="button small ghost" data-action="open-ai-info" title="AI 连接说明">${icon("sparkles", "icon-sm")}</button>
              <button class="send-button" data-action="send-chat" aria-label="发送消息" ${ui.sending ? "disabled" : ""}>
                ${icon("arrow-up", "icon-sm")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  `;
}

function renderMessage(message) {
  const agent = agentById(message.senderId);
  const isOwner = message.senderId === "owner";
  const isAgent = Boolean(agent);
  const avatarColor = agent?.color || (message.senderId === "client" ? "#b57b17" : "#5364b9");
  return `
    <article class="message ${isOwner ? "owner" : ""} ${isAgent ? "agent" : ""}" style="--agent-color:${avatarColor}">
      <span class="avatar" style="background:${avatarColor};color:white">${escapeHtml(initials(message.senderName))}</span>
      <div class="message-main">
        <div class="message-meta">
          <strong>${escapeHtml(message.senderName)}</strong>
          <span>${escapeHtml(message.role || (isOwner ? "负责人" : ""))}</span>
          <span>${escapeHtml(message.time || "")}</span>
        </div>
        <div class="message-bubble">${escapeHtml(message.text)}</div>
      </div>
    </article>
  `;
}

function focusOrder() {
  return (
    state.orders.find((order) => order.status === "review") ||
    state.orders.find((order) => order.status === "active") ||
    [...state.orders].sort((a, b) => b.amount - a.amount)[0]
  );
}

function renderOpsPanel() {
  const stats = totals();
  const focus = focusOrder();
  const target = Number(state.settings.dailyTarget || 6000);
  const progress = Math.min(100, Math.round((stats.dailyCollected / target) * 100));
  const tasks = state.tasks.slice(0, 5);
  return `
    <aside class="panel ops-panel">
      <section class="ops-section">
        <div class="section-title">
          <h2>今日现金目标</h2>
          <span>${progress}%</span>
        </div>
        <div class="target-value"><strong>${money(stats.dailyCollected)}</strong><span>/ ${money(target)}</span></div>
        <div class="wide-progress"><i style="width:${progress}%"></i></div>
        <p class="target-note">先催待回款，再推高意向报价。今天的进度只统计已到账金额。</p>
      </section>
      <section class="ops-section">
        <div class="section-title">
          <h2>最该盯的一单</h2>
          <button class="button small ghost" data-action="navigate" data-view="orders">全部 ${icon("arrow-up-right", "icon-sm")}</button>
        </div>
        ${
          focus
            ? `
              <div class="focus-order">
                <div class="focus-order-top">
                  <div>
                    <h3>${escapeHtml(focus.company)} · ${escapeHtml(focus.serviceName)}</h3>
                    <p>${escapeHtml(focus.brief)}</p>
                  </div>
                  <span class="focus-amount">${money(focus.amount)}</span>
                </div>
                <div class="focus-order-foot">
                  <span class="status-pill ${focus.status === "review" ? "unpaid" : "partial"}">${statusMeta(focus.status).label}</span>
                  <span class="owner-pill">${icon("calendar-clock", "icon-sm")} ${formatDate(focus.due)}</span>
                  <button class="button small primary" data-action="advance-order" data-order-id="${focus.id}">推进</button>
                </div>
              </div>
            `
            : `<div class="empty-state">${icon("inbox", "icon-lg")}还没有进行中的订单</div>`
        }
      </section>
      <section class="ops-section">
        <div class="section-title">
          <h2>今日待办</h2>
          <span>${stats.openTasks.length} 项未完成</span>
        </div>
        <div class="task-list">
          ${
            tasks.length
              ? tasks
                  .map(
                    (task) => `
                      <button class="task-row ${task.done ? "done" : ""}" data-action="toggle-task" data-task-id="${task.id}">
                        <span class="task-check">${task.done ? icon("check", "icon-sm") : ""}</span>
                        <span class="task-copy">
                          <strong>${escapeHtml(task.title)}</strong>
                          <span>${escapeHtml(task.owner)} · ${escapeHtml(task.due)}</span>
                        </span>
                      </button>
                    `
                  )
                  .join("")
              : `<div class="empty-state">${icon("check-check", "icon-lg")}今天的待办已经清空</div>`
          }
        </div>
      </section>
    </aside>
  `;
}

function renderOrders() {
  return `
    <div class="view-toolbar">
      <div class="toolbar-copy">
        <h2>把每一个机会往前推一格</h2>
        <p>拖拽订单卡片可以改状态；报价和最终承诺仍由你确认。</p>
      </div>
      <div class="toolbar-actions">
        <div class="segmented" aria-label="订单筛选">
          <button class="segment active">全部</button>
          <button class="segment" data-action="filter-orders" data-filter="high">只看高优先</button>
        </div>
        <button class="button primary" data-action="add-order">${icon("plus")}新建订单</button>
      </div>
    </div>
    <div class="kanban">
      ${orderStatuses
        .map((status) => {
          const orders = state.orders.filter((order) => order.status === status.id);
          return `
            <section class="kanban-column" data-drop-status="${status.id}">
              <div class="kanban-head">
                <div class="kanban-title">
                  <span class="status-dot" style="background:${status.color}"></span>
                  ${status.label}
                </div>
                <span class="kanban-count">${orders.length}</span>
              </div>
              <div class="kanban-cards">
                ${orders.length ? orders.map(renderOrderCard).join("") : renderKanbanEmpty(status)}
              </div>
            </section>
          `;
        })
        .join("")}
    </div>
  `;
}

function renderKanbanEmpty(status) {
  const hints = {
    inquiry: "新的客户需求会出现在这里",
    quoting: "先确认边界，再发价格",
    active: "正在交付的项目",
    review: "离现金最近的一列",
    done: "完成的订单与案例"
  };
  return `<div class="empty-state">${icon("inbox", "icon-lg")}${hints[status.id]}</div>`;
}

function renderOrderCard(order) {
  const remaining = Math.max(0, Number(order.amount) - Number(order.paid || 0));
  const paidPercent = order.amount ? Math.min(100, Math.round((Number(order.paid || 0) / Number(order.amount)) * 100)) : 0;
  const hasWorkspace = Boolean(order.workspaceUrl || order.workspaceOpenedAt);
  return `
    <article class="order-card" draggable="true" data-order-id="${order.id}">
      <div class="order-top">
        <div>
          <div class="order-company">${escapeHtml(order.company)}</div>
          <div class="order-service">${escapeHtml(order.serviceName)} · ${escapeHtml(order.client)}</div>
        </div>
        <span class="priority ${order.priority === "高" ? "high" : order.priority === "低" ? "low" : "medium"}">${escapeHtml(order.priority)}优先</span>
      </div>
      <p class="order-brief">${escapeHtml(order.brief)}</p>
      <div class="order-metrics">
        <div class="order-amount">${money(order.amount)}</div>
        <div class="order-due">交付 ${formatDate(order.due)}</div>
      </div>
      <div class="payment-progress">
        <div class="wide-progress"><i style="width:${paidPercent}%"></i></div>
        <div class="payment-meta"><span>已收 ${money(order.paid)}</span><span>${remaining ? `待收 ${money(remaining)}` : "已结清"}</span></div>
      </div>
      <div class="order-actions">
        <button class="button small ghost" data-action="copy-order-brief" data-order-id="${order.id}" title="复制需求摘要">${icon("copy", "icon-sm")}摘要</button>
        <button class="button small ${hasWorkspace ? "ghost" : "primary"}" data-action="${hasWorkspace ? "view-project" : "open-project"}" data-order-id="${order.id}">
          ${icon(hasWorkspace ? "messages-square" : "panel-top-open", "icon-sm")}${hasWorkspace ? "项目空间" : "开通工作台"}
        </button>
        ${
          order.status !== "done" && remaining > 0
            ? `<button class="button small ghost" data-action="copy-payment-request" data-order-id="${order.id}" title="复制收款单">${icon("send", "icon-sm")}收款</button>`
            : ""
        }
        ${
          order.status !== "done"
            ? `<button class="button small primary" data-action="advance-order" data-order-id="${order.id}">${nextStatusLabel(order.status)}</button>`
            : `<button class="button small ghost" data-action="reorder" data-order-id="${order.id}">${icon("copy-plus", "icon-sm")}复购</button>`
        }
      </div>
    </article>
  `;
}

function nextStatusLabel(current) {
  const index = orderStatuses.findIndex((item) => item.id === current);
  if (index < 0 || index >= orderStatuses.length - 1) return "推进";
  return `移到${orderStatuses[index + 1].label}`;
}

function renderServices() {
  return `
    <div class="view-toolbar">
      <div class="toolbar-copy">
        <h2>不从“我们能做什么”开始卖</h2>
        <p>从客户能理解的基础范围开始卖：写清包含什么、价格多少，时间和额外工作另行确认。</p>
      </div>
      <div class="toolbar-actions">
        <button class="button ghost" data-action="copy-store-link">${icon("external-link")}打开客户页</button>
        <button class="button primary" data-action="add-service">${icon("plus")}新增套餐</button>
      </div>
    </div>
    <div class="service-grid">
      ${state.services.map(renderServiceCard).join("")}
    </div>
  `;
}

function renderServiceCard(service) {
  return `
    <article class="service-card">
      <div class="service-kicker">${escapeHtml(service.kicker || "标准服务")}</div>
      <h2>${escapeHtml(service.name)}</h2>
      <p class="service-description">${escapeHtml(service.description)}</p>
      <div class="service-price"><strong>${money(service.price)}</strong><span>/ 单</span></div>
      <ul class="deliverable-list">
        ${(service.deliverables || [])
          .map((item) => `<li>${icon("check", "icon-sm")}<span>${escapeHtml(item)}</span></li>`)
          .join("")}
      </ul>
      <div class="service-stats">
        <span>周期不对外承诺</span>
        <span>预估毛利 ${service.margin}%</span>
      </div>
      <div class="service-actions">
        <button class="button ghost" data-action="copy-service-pitch" data-service-id="${service.id}">${icon("copy", "icon-sm")}销售文案</button>
        <button class="button primary" data-action="create-service-order" data-service-id="${service.id}">${icon("plus", "icon-sm")}开一单</button>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px">
        <span class="service-toggle"><button class="toggle ${service.active ? "on" : ""}" data-action="toggle-service" data-service-id="${service.id}" aria-label="切换上架状态"></button>${service.active ? "已上架到客户页" : "暂不上架"}</span>
        <button class="button small ghost" data-action="edit-service" data-service-id="${service.id}">${icon("pencil", "icon-sm")}编辑</button>
      </div>
    </article>
  `;
}

function renderFinance() {
  const stats = totals();
  const max = Math.max(...state.cashSeries, 1);
  const chartTotal = state.cashSeries.reduce((sum, value) => sum + Number(value || 0), 0);
  const dayLabels = ["周四", "周五", "周六", "周日", "周一", "周二", "今天"];
  return `
    <section class="metrics-grid" aria-label="财务指标">
      <article class="metric-card">
        <div class="metric-head"><span>累计到账</span><span class="metric-icon">${icon("landmark", "icon-sm")}</span></div>
        <div class="metric-value">${money(stats.cashCollected)}</div>
        <div class="metric-foot positive">现金口径</div>
      </article>
      <article class="metric-card">
        <div class="metric-head"><span>未收余额</span><span class="metric-icon">${icon("receipt-text", "icon-sm")}</span></div>
        <div class="metric-value">${money(stats.receivable)}</div>
        <div class="metric-foot">${state.invoices.filter((invoice) => invoice.status !== "paid").length} 张发票未结清</div>
      </article>
      <article class="metric-card">
        <div class="metric-head"><span>销售管道</span><span class="metric-icon">${icon("funnel", "icon-sm")}</span></div>
        <div class="metric-value">${money(stats.pipeline)}</div>
        <div class="metric-foot">尚未确认成交</div>
      </article>
      <article class="metric-card">
        <div class="metric-head"><span>预计毛利</span><span class="metric-icon">${icon("chart-no-axes-combined", "icon-sm")}</span></div>
        <div class="metric-value">${money(stats.estimatedProfit)}</div>
        <div class="metric-foot positive">交付完成后可释放</div>
      </article>
    </section>
    <div class="finance-grid">
      <section class="panel chart-panel">
        <div class="chart-panel-head">
          <div>
            <h2>最近 7 天到账</h2>
            <p>只展示真实现金流入，不把口头承诺算成收入</p>
          </div>
          <div class="chart-total">${money(chartTotal)}</div>
        </div>
        <div class="bar-chart" aria-label="最近七天到账柱状图">
          ${state.cashSeries
            .map(
              (value, index) => `
                <div class="bar-column">
                  <span class="bar-value">${Math.round(value / 100) / 10}k</span>
                  <i class="bar" style="height:${Math.max(5, Math.round((value / max) * 82))}%"></i>
                  <span class="bar-label">${dayLabels[index]}</span>
                </div>
              `
            )
            .join("")}
        </div>
      </section>
      <section class="panel money-list">
        <div class="section-title"><h2>优先回款</h2><span>按风险排序</span></div>
        <div class="invoice-list">
          ${state.invoices
            .filter((invoice) => invoice.status !== "paid")
            .slice(0, 4)
            .map(renderInvoiceRow)
            .join("") || `<div class="empty-state">${icon("badge-check", "icon-lg")}所有发票都已结清</div>`}
        </div>
      </section>
    </div>
    <section class="panel table-panel">
      <div class="table-panel-head">
        <h2>订单明细</h2>
        <span style="color:var(--muted);font-size:10px">共 ${state.orders.length} 单</span>
      </div>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>客户</th>
              <th>服务</th>
              <th>订单金额</th>
              <th>已回款</th>
              <th>状态</th>
              <th>交付日</th>
              <th>动作</th>
            </tr>
          </thead>
          <tbody>
            ${state.orders
              .map(
                (order) => `
                  <tr>
                    <td class="table-client"><strong>${escapeHtml(order.company)}</strong><span>${escapeHtml(order.client)} · ${escapeHtml(order.id)}</span></td>
                    <td>${escapeHtml(order.serviceName)}</td>
                    <td>${money(order.amount)}</td>
                    <td>${money(order.paid)}</td>
                    <td><span class="status-pill ${order.paid >= order.amount ? "paid" : order.paid > 0 ? "partial" : "unpaid"}">${statusMeta(order.status).label}</span></td>
                    <td>${formatDate(order.due)}</td>
                    <td>
                      ${
                        order.paid < order.amount
                          ? `<button class="button small ghost" data-action="mark-order-paid" data-order-id="${order.id}">确认全额到账</button>`
                          : `<span style="color:var(--teal);font-size:10px">已结清</span>`
                      }
                    </td>
                  </tr>
                `
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function renderInvoiceRow(invoice) {
  const remaining = Math.max(0, invoice.amount - invoice.paid);
  return `
    <div class="invoice-row">
      <span class="invoice-icon">${icon("receipt-text", "icon-sm")}</span>
      <div class="invoice-copy">
        <strong>${escapeHtml(invoice.client)} · ${money(remaining)} 待收</strong>
        <span>${escapeHtml(invoice.id)} · ${formatDate(invoice.due)} 到期</span>
      </div>
      <div style="text-align:right">
        <span class="invoice-amount">${money(invoice.amount)}</span>
        <button class="button small ghost" data-action="invoice-follow-up" data-invoice-id="${invoice.id}" style="margin-top:4px">${icon("copy", "icon-sm")}催款</button>
      </div>
    </div>
  `;
}

function renderStore() {
  const services = state.services.filter((service) => service.active);
  const selected = services.find((service) => service.id === ui.storeServiceId) || services[0];
  const selectedId = selected?.id;
  if (selectedId && ui.storeServiceId !== selectedId) ui.storeServiceId = selectedId;
  return `
    <div class="store-shell">
      <header class="store-nav">
        <a class="store-brand" href="/" style="text-decoration:none">
          <span class="brand-mark">有</span>
          <span><strong>${escapeHtml(state.business.name)}</strong><span>软件定制 · 小步快跑</span></span>
        </a>
        <div class="store-nav-actions">
          <a class="store-nav-link" href="#packages">套餐与价格</a>
          <a class="store-nav-link" href="#workspace">项目工作台</a>
          <a class="store-nav-link" href="#faq">常见问题</a>
          <a class="store-nav-link store-login-link" href="/client.html">客户登录</a>
          <button class="button primary small" data-action="scroll-store-form">${icon("arrow-down", "icon-sm")}提交需求</button>
        </div>
      </header>
      <main class="store-main">
        <section class="store-intro">
          <div class="store-intro-copy">
            <div class="store-kicker">${icon("code-2", "icon-sm")}软件定制 · 低预算起步</div>
            <h1>小预算，也能先做出一个真正能用的业务工具。</h1>
            <p>预约、报名、询价、登记、审批、数据看板，先选一个最费时间的流程做起来。你只需要说清现在怎么处理、哪里最麻烦，剩下的由我们和你一起拆。</p>
            <div class="store-intro-actions">
              <button class="button primary" data-action="scroll-store-form">${icon("send")}提交软件需求</button>
              <a class="button ghost" href="#fit" style="text-decoration:none">${icon("blocks")}查看可做范围</a>
            </div>
            <div class="store-proof">
              <span class="proof-item">${icon("badge-dollar-sign", "icon-sm")}¥199 起做需求梳理</span>
              <span class="proof-item">${icon("file-code-2", "icon-sm")}按模块写清基础范围</span>
              <span class="proof-item">${icon("folder-lock", "icon-sm")}确认合作后人工开通客户账号</span>
            </div>
          </div>
          <aside class="store-brief">
            <div class="store-brief-head">
              <span>快速对号入座</span>
              <strong>你更像哪一种情况？</strong>
            </div>
            <div class="store-brief-body">
              <div class="brief-row"><span>想法很多，还没需求文档</span><strong>需求梳理包</strong></div>
              <div class="brief-row"><span>预约、报名、询价表单</span><strong>单页工具试做</strong></div>
              <div class="brief-row"><span>登记、审批、内部看板</span><strong>业务流程定制</strong></div>
              <div class="store-brief-note">预算不用先选区间。表单里直接写数字、范围或“待讨论”都可以。</div>
            </div>
          </aside>
        </section>
        <section class="store-section" id="packages">
          <div class="store-section-head">
            <h2>价格先压低，范围先写清</h2>
            <p>每个套餐只描述基础工作范围。接口、账号体系、复杂权限、第三方服务或临时增加工作项，都会先确认是否接单以及是否补报价。</p>
          </div>
          <div class="store-packages">
            ${services.map((service, index) => renderStorePackage(service, index === 1)).join("")}
          </div>
        </section>
        <section class="store-section" id="workspace">
          <div class="store-section-head">
            <h2>客户不是等消息，而是在专属项目空间里一起做</h2>
            <p>确认合作后，工作室会人工开通专属账号。客户使用账号和密码登录，与 AI 工程师描述需求、上传资料、持续确认细节，并在项目空间里申请验收。仅有链接不能进入。</p>
          </div>
          <div class="workspace-showcase">
            <div class="workspace-demo" aria-label="客户项目空间界面示意">
              <div class="workspace-demo-head">
                <span class="demo-brand"><i>有</i><b>客户项目空间</b></span>
                <span class="demo-secure">${icon("shield-check", "icon-sm")}独立项目</span>
              </div>
              <div class="workspace-demo-body">
                <div class="demo-rail">
                  <span class="demo-label">当前项目</span>
                  <strong>预约报名工具</strong>
                  <small>需求确认 · 资料同步</small>
                  <div class="demo-rail-line"></div>
                  <div class="demo-step active"><i>01</i><span>需求整理</span></div>
                  <div class="demo-step"><i>02</i><span>方案确认</span></div>
                  <div class="demo-step"><i>03</i><span>人工验收</span></div>
                </div>
                <div class="demo-chat">
                  <div class="demo-chat-title"><span>AI 工程师</span><small>仅限当前项目上下文</small></div>
                  <div class="demo-bubble assistant">先确认一下：现在报名主要通过微信群和表格，对吗？</div>
                  <div class="demo-bubble client">是的，名额和时间段经常要重复确认。</div>
                  <div class="demo-bubble assistant">那第一版先做：可选时段、剩余名额、报名信息、后台名单。</div>
                  <div class="demo-composer">继续描述需求…<span>发送</span></div>
                </div>
                <div class="demo-files">
                  <span>${icon("paperclip", "icon-sm")}项目资料</span>
                  <div><i>${icon("table-2", "icon-sm")}</i><b>报名表.xlsx</b></div>
                  <div><i>${icon("image", "icon-sm")}</i><b>流程截图.png</b></div>
                  <button>申请验收</button>
                </div>
              </div>
            </div>
            <div class="workspace-copy">
              <article class="workspace-point">
                <span>01</span>
                <div><h3>真实需求直接进入项目</h3><p>客户不用反复加群、找聊天记录，所有需求、决定和附件都留在一个项目空间。</p></div>
              </article>
              <article class="workspace-point">
                <span>02</span>
                <div><h3>AI 工程师连续对话</h3><p>围绕当前项目拆流程、问字段、整理范围，并持续参考客户上传的资料。</p></div>
              </article>
              <article class="workspace-point">
                <span>03</span>
                <div><h3>报价与验收仍由人确认</h3><p>AI 不代替工作室报价、收款或拍板验收，关键节点由人工书面确认。</p></div>
              </article>
              <div class="workspace-security">
                ${icon("folder-lock", "icon-sm")}
                <p>每个客户只对应一个独立项目目录。项目 AI 不读取工作室后台、财务、其他客户资料或本机其他文件。</p>
              </div>
            </div>
          </div>
        </section>
        <section class="store-section" id="fit">
          <div class="store-section-head">
            <h2>常见可做的软件范围</h2>
            <p>从一个具体流程开始更容易控制范围。以下只是方向示例，实际功能、接口和部署方式由人工确认。</p>
          </div>
          <div class="fit-grid">
            <article class="fit-card">
              <span class="fit-icon">${icon("calendar-days", "icon-sm")}</span>
              <h3>预约 / 报名</h3>
              <p>时间段、名额、报名信息、提交记录和基础通知。</p>
            </article>
            <article class="fit-card">
              <span class="fit-icon">${icon("calculator", "icon-sm")}</span>
              <h3>询价 / 报价</h3>
              <p>需求收集、选项计价、报价记录和线索整理。</p>
            </article>
            <article class="fit-card">
              <span class="fit-icon">${icon("workflow", "icon-sm")}</span>
              <h3>内部登记 / 审批</h3>
              <p>表单、状态、角色和简单流转，替代散落的表格。</p>
            </article>
            <article class="fit-card">
              <span class="fit-icon">${icon("chart-column", "icon-sm")}</span>
              <h3>数据整理 / 看板</h3>
              <p>统一录入、筛选、汇总和基础数据展示。</p>
            </article>
          </div>
        </section>
        <section class="store-section" id="faq">
          <div class="store-section-head">
            <h2>不用先写一份正式需求文档</h2>
            <p>把现状、角色、表格、截图和最想解决的问题说清楚就够了。信息不全时，AI 工程师和人工都会继续追问。</p>
          </div>
          <div class="faq-grid">
            <details class="faq-item" open>
              <summary>只有想法，还没整理过需求怎么办？<span>${icon("plus", "icon-sm")}</span></summary>
              <p>先提交你现在怎么处理这件事、哪些步骤最麻烦。需要的话，从需求梳理包开始，把功能、流程和优先级拆出来。</p>
            </details>
            <details class="faq-item">
              <summary>预算写不准，可以先问吗？<span>${icon("plus", "icon-sm")}</span></summary>
              <p>可以。预算栏是自由填写，直接写心理范围、一个数字，或者写“待讨论”都行。先判断需求，再讨论合适的基础范围。</p>
            </details>
            <details class="faq-item">
              <summary>能不能只先做一个页面或小工具？<span>${icon("plus", "icon-sm")}</span></summary>
              <p>可以。预约、报名、询价、登记这类单场景工具，适合先做一个小版本验证流程。复杂账号体系、第三方接口和额外模块会单独确认。</p>
            </details>
            <details class="faq-item">
              <summary>表格、截图和旧系统资料怎么给你？<span>${icon("plus", "icon-sm")}</span></summary>
              <p>提交需求时先描述，确认合作后会开通客户项目空间，再把文档、表格、截图或 zip 上传到对应项目里。</p>
            </details>
            <details class="faq-item">
              <summary>项目空间为什么不能自己注册？<span>${icon("plus", "icon-sm")}</span></summary>
              <p>项目空间只服务已人工确认的客户。系统不开放公开注册，也不能只凭链接进入；每个账号只连接对应订单的项目资料。</p>
            </details>
          </div>
        </section>
        <section class="store-section" id="process">
          <div class="store-section-head">
            <h2>从询价到验收，每一步都留痕</h2>
            <p>需求、报价、沟通、附件和验收都围绕同一个订单推进。先确认是否匹配，再决定是否合作。</p>
          </div>
          <div class="process-grid">
            <article class="process-step"><span>01</span><h3>提交需求</h3><p>说明使用场景、现有流程、想解决的问题和自由填写的预算。</p></article>
            <article class="process-step"><span>02</span><h3>人工判断与报价</h3><p>确认是否适合做，拆出基础功能和范围，再由人工确认合作方式。</p></article>
            <article class="process-step"><span>03</span><h3>人工开通客户账号</h3><p>工作室为已确认订单开通账号；客户必须使用账号和密码登录项目空间。</p></article>
            <article class="process-step"><span>04</span><h3>申请验收</h3><p>客户在项目空间提交验收申请，工作室人工核对范围与尾款。</p></article>
          </div>
        </section>
        <section class="store-section" id="request">
          ${ui.storeSuccessId ? renderStoreSuccess() : renderStoreOrderForm(selected)}
        </section>
      </main>
      <footer class="store-footer">
        <span>${escapeHtml(state.business.name)} · ${escapeHtml(state.settings.defaultPaymentTerms)}</span>
        <span>软件需求先确认，再决定是否合作</span>
      </footer>
    </div>
  `;
}

function renderStorePackage(service, featured = false) {
  return `
    <article class="store-package ${featured ? "featured" : ""}">
      ${featured ? `<span class="package-badge">单场景工具起步</span>` : `<span class="package-badge">${escapeHtml(service.kicker)}</span>`}
      <h3>${escapeHtml(service.name)}</h3>
      <p>${escapeHtml(service.description)}</p>
      <div class="store-price"><strong>${money(service.price)}</strong><span>起 / 先确认基础范围</span></div>
      <ul class="store-deliverables">
        ${(service.deliverables || [])
          .map((item) => `<li>${icon("check", "icon-sm")}<span>${escapeHtml(item)}</span></li>`)
          .join("")}
      </ul>
      <button class="button ${featured ? "primary" : "ghost"}" data-action="select-store-service" data-service-id="${service.id}">选择这个套餐</button>
    </article>
  `;
}

function renderStoreOrderForm(selected) {
  const services = state.services.filter((service) => service.active);
  return `
    <div class="store-order-layout">
      <div class="store-order-copy">
        <div class="store-form-kicker">${icon("sparkles", "icon-sm")}低门槛提交 · 人工确认是否接单</div>
        <h2>把你最想省掉的那段流程交给我。</h2>
        <p>不需要正式需求文档，也不用先决定买哪个套餐。写下现在怎么处理、哪些步骤最费时间、想解决什么问题；预算由你自己填。</p>
        <div class="contact-list">
          <div class="contact-row"><span class="contact-icon">${icon("message-square-text", "icon-sm")}</span><span><strong>信息不全也能提交</strong>AI 和人工会继续追问，不需要一次写完整。</span></div>
          <div class="contact-row"><span class="contact-icon">${icon("scan-search", "icon-sm")}</span><span><strong>先判断需求边界</strong>额外功能、接口和复杂权限会单独确认。</span></div>
          <div class="contact-row"><span class="contact-icon">${icon("folder-lock", "icon-sm")}</span><span><strong>合作后进入独立项目空间</strong>客户需求、对话和资料按订单隔离。</span></div>
          <div class="contact-row"><span class="contact-icon">${icon("wallet", "icon-sm")}</span><span><strong>付款方式先确认</strong>${escapeHtml(state.settings.defaultPaymentTerms)}</span></div>
        </div>
      </div>
      <div class="store-form-panel">
        <div class="store-form-head">
          <span>项目需求登记</span>
          <strong>能说清楚一个真实流程就够了</strong>
        </div>
        <form id="store-request-form">
          <div class="form-grid">
            <div class="field">
              <label for="store-name">怎么称呼你</label>
              <input id="store-name" name="client" required placeholder="姓名或昵称" />
            </div>
            <div class="field">
              <label for="store-company">品牌 / 公司</label>
              <input id="store-company" name="company" required placeholder="项目所属品牌" />
            </div>
            <div class="field">
              <label for="store-contact">联系方式</label>
              <input id="store-contact" name="contact" required placeholder="邮箱或微信，方便确认需求" />
            </div>
            <div class="field">
              <label for="store-service">想了解哪个套餐</label>
              <select id="store-service" name="serviceId">
                ${services
                  .map(
                    (service) => `<option value="${service.id}" ${selected?.id === service.id ? "selected" : ""}>${escapeHtml(service.name)} · ${money(service.price)} 起</option>`
                  )
                  .join("")}
              </select>
            </div>
            <div class="field">
              <label for="store-project-type">项目类型</label>
              <select id="store-project-type" name="projectType">
                <option value="预约 / 报名">预约 / 报名</option>
                <option value="询价 / 报价">询价 / 报价</option>
                <option value="内部登记 / 审批">内部登记 / 审批</option>
                <option value="数据整理 / 看板">数据整理 / 看板</option>
                <option value="其他软件需求">其他软件需求</option>
              </select>
            </div>
            <div class="field">
              <label for="store-budget">大致预算</label>
              <input id="store-budget" name="budget" class="budget-input" placeholder="自由填写：500、1000 左右，或待讨论" />
              <span class="field-hint">不用选择预设区间，直接写你心里的数字或文字。</span>
            </div>
            <div class="field full">
              <label for="store-brief">项目说明</label>
              <textarea id="store-brief" name="brief" required placeholder="现在用什么方式处理、哪些步骤最费时间、希望软件帮你完成什么，以及有没有必须对接的工具。"></textarea>
              <span class="field-hint">不用写正式需求文档，能说明使用场景、现有流程和想解决的问题即可。</span>
            </div>
            <div class="sr-only" aria-hidden="true">
              <label for="store-website">Website</label>
              <input id="store-website" name="website" tabindex="-1" autocomplete="off" />
            </div>
          </div>
          ${ui.storeError ? `<div class="form-error">${escapeHtml(ui.storeError)}</div>` : ""}
          <button class="button primary" type="submit" style="margin-top:17px" ${ui.storeSubmitting ? "disabled" : ""}>
            ${icon(ui.storeSubmitting ? "loader-circle" : "send", "icon-sm")}${ui.storeSubmitting ? "正在提交..." : "提交软件需求"}
          </button>
          <p class="field-hint" style="margin-top:9px">提交后仅代表工作室收到需求，不代表自动接单；最终范围、报价与合作方式由人工确认。</p>
        </form>
      </div>
    </div>
  `;
}

function renderStoreSuccess() {
  return `
    <div class="store-form-panel store-success">
      <span class="success-mark">${icon("check", "icon-lg")}</span>
      <span class="success-number">需求编号 ${escapeHtml(ui.storeSuccessId || "")}</span>
      <h3>需求已进入人工评估</h3>
      <p>工作室会先核对使用场景、范围与预算。如果适合继续合作，会人工确认报价，并为这个订单开通独立的客户项目空间。</p>
      <button class="button ghost" data-action="new-store-request">再提交一个需求</button>
    </div>
  `;
}

function navigate(view) {
  if (view === "store") {
    copyStoreLink();
    return;
  }
  ui.view = view;
  history.replaceState(null, "", `#${view}`);
  render();
}

async function copyText(text, successMessage) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand("copy");
    textarea.remove();
  }
  showToast(successMessage);
}

async function copyStoreLink() {
  const configuredUrl = String(state.business.storeUrl || "").trim();
  const fallbackUrl = isStoreMode
    ? `${location.origin}/?store=1`
    : `${location.protocol}//${location.hostname}:4174/?store=1`;
  await copyText(configuredUrl || fallbackUrl, "客户询价页链接已复制");
}

function orderPaymentText(order) {
  const remaining = Math.max(0, Number(order.amount) - Number(order.paid || 0));
  return `【${state.business.name} · 收款确认】\n客户：${order.company}\n项目：${order.serviceName}\n订单号：${order.id}\n合同金额：${money(order.amount)}\n已收金额：${money(order.paid || 0)}\n本次待收：${money(remaining)}\n付款条款：${state.settings.defaultPaymentTerms}\n${state.business.paymentUrl ? `支付链接：${state.business.paymentUrl}` : "请在确认真实收款账户后补上支付链接。"}`;
}

function invoiceText(invoice) {
  return `【回款提醒】\n${invoice.client}，你好。\n${invoice.id} 对应款项尚有 ${money(invoice.amount - invoice.paid)} 未结清，约定到期日为 ${formatDate(invoice.due)}。\n如已安排付款，请回复付款凭证；如需要补充合同或发票信息，也可以直接告诉我。\n\n${state.business.name}`;
}

function orderBriefText(order) {
  return `${order.company}｜${order.serviceName}\n订单：${order.id}\n金额：${money(order.amount)}\n交付日：${formatDate(order.due)}\n联系人：${order.client}\n需求：${order.brief}`;
}

function servicePitch(service) {
  return `${service.name}｜${money(service.price)} 起\n\n服务说明：${service.description}\n\n基础范围：\n${(service.deliverables || []).map((item) => `- ${item}`).join("\n")}\n\n说明：最终工作范围、报价和开始安排以书面确认结果为准。新增工作项会先确认是否接单以及是否补报价。`;
}

function openModal(content) {
  overlayRoot.innerHTML = `<div class="modal-backdrop" data-action="close-modal">${content}</div>`;
  document.body.style.overflow = "hidden";
  hydrateIcons();
}

function closeModal() {
  overlayRoot.innerHTML = "";
  document.body.style.overflow = "";
}

function openOrderModal(presetServiceId = null) {
  const services = state.services;
  const selected = serviceById(presetServiceId) || services[0];
  const today = new Date().toISOString().slice(0, 10);
  openModal(`
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="order-modal-title" data-stop-close>
      <div class="modal-head">
        <div>
          <h2 id="order-modal-title">新建订单</h2>
          <p>先记录机会与范围，报价和档期可以之后再确认。</p>
        </div>
        <button class="button icon-only ghost" data-action="close-modal" aria-label="关闭">${icon("x")}</button>
      </div>
      <form id="order-form">
        <div class="modal-body">
          <div class="form-grid">
            <div class="field">
              <label for="order-company">品牌 / 公司</label>
              <input id="order-company" name="company" required placeholder="客户品牌名" />
            </div>
            <div class="field">
              <label for="order-client">联系人</label>
              <input id="order-client" name="client" required placeholder="客户姓名" />
            </div>
            <div class="field">
              <label for="order-service">服务套餐</label>
              <select id="order-service" name="serviceId">
                ${services
                  .map((service) => `<option value="${service.id}" ${selected?.id === service.id ? "selected" : ""}>${escapeHtml(service.name)} · ${money(service.price)}</option>`)
                  .join("")}
              </select>
            </div>
            <div class="field">
              <label for="order-amount">订单金额</label>
              <input id="order-amount" name="amount" type="number" min="0" step="1" value="${selected?.price || 0}" required />
            </div>
            <div class="field">
              <label for="order-due">期望交付日</label>
              <input id="order-due" name="due" type="date" min="${today}" required />
            </div>
            <div class="field">
              <label for="order-priority">优先级</label>
              <select id="order-priority" name="priority">
                <option value="高">高</option>
                <option value="中" selected>中</option>
                <option value="低">低</option>
              </select>
            </div>
            <div class="field full">
              <label for="order-brief">需求摘要</label>
              <textarea id="order-brief" name="brief" required placeholder="产品、目标、已有素材、必须避免的事项。"></textarea>
            </div>
          </div>
        </div>
        <div class="modal-foot">
          <button class="button ghost" type="button" data-action="close-modal">取消</button>
          <button class="button primary" type="submit">${icon("plus", "icon-sm")}创建订单</button>
        </div>
      </form>
    </div>
  `);
}

function openServiceModal(serviceId = null) {
  const service = serviceById(serviceId);
  openModal(`
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="service-modal-title" data-stop-close>
      <div class="modal-head">
        <div>
          <h2 id="service-modal-title">${service ? "编辑套餐" : "新增套餐"}</h2>
          <p>只写价格、基础范围和包含项，避免对外形成固定时间或效果承诺。</p>
        </div>
        <button class="button icon-only ghost" data-action="close-modal" aria-label="关闭">${icon("x")}</button>
      </div>
      <form id="service-form" data-service-id="${service?.id || ""}">
        <div class="modal-body">
          <div class="form-grid">
            <div class="field">
              <label for="service-name">套餐名称</label>
              <input id="service-name" name="name" required value="${escapeHtml(service?.name || "")}" placeholder="例如：单页工具试做" />
            </div>
            <div class="field">
              <label for="service-kicker">一句分类</label>
              <input id="service-kicker" name="kicker" required value="${escapeHtml(service?.kicker || "")}" placeholder="例如：内容种草" />
            </div>
            <div class="field">
              <label for="service-price">标准价格</label>
              <input id="service-price" name="price" type="number" min="0" required value="${service?.price || 199}" />
            </div>
            <div class="field">
              <label for="service-margin">预估毛利率（%）</label>
              <input id="service-margin" name="margin" type="number" min="0" max="100" required value="${service?.margin || 75}" />
            </div>
            <div class="field full">
              <label for="service-description">服务范围说明</label>
              <textarea id="service-description" name="description" required placeholder="只描述提供哪些工作，不写固定时间或效果承诺。">${escapeHtml(service?.description || "")}</textarea>
            </div>
            <div class="field full">
              <label for="service-deliverables">交付物（每行一项）</label>
              <textarea id="service-deliverables" name="deliverables" required placeholder="2 篇平台图文&#10;1 份短视频脚本">${escapeHtml((service?.deliverables || []).join("\n"))}</textarea>
            </div>
          </div>
        </div>
        <div class="modal-foot">
          <button class="button ghost" type="button" data-action="close-modal">取消</button>
          <button class="button primary" type="submit">${icon("save", "icon-sm")}保存套餐</button>
        </div>
      </form>
    </div>
  `);
}

function openSettingsModal() {
  openModal(`
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="settings-modal-title" data-stop-close>
      <div class="modal-head">
        <div>
          <h2 id="settings-modal-title">工作室设置</h2>
          <p>这些信息会用于客户页、收款单和内部报价。</p>
        </div>
        <button class="button icon-only ghost" data-action="close-modal" aria-label="关闭">${icon("x")}</button>
      </div>
      <form id="settings-form">
        <div class="modal-body">
          <div class="form-grid">
            <div class="field">
              <label for="business-name">工作室名称</label>
              <input id="business-name" name="name" required value="${escapeHtml(state.business.name)}" />
            </div>
            <div class="field">
              <label for="business-owner">主理人</label>
              <input id="business-owner" name="owner" required value="${escapeHtml(state.business.owner)}" />
            </div>
            <div class="field full">
              <label for="business-payment">支付 / 收款链接</label>
              <input id="business-payment" name="paymentUrl" type="url" value="${escapeHtml(state.business.paymentUrl || "")}" placeholder="可填写 Stripe、Lemon Squeezy、微信支付商户页或你的收款说明链接" />
              <span class="field-hint">系统不会替你伪造收款能力；这里填写真实可用的收款页后，收款单才会附带链接。</span>
            </div>
            <div class="field full">
              <label for="business-store-url">对外客户页链接</label>
              <input id="business-store-url" name="storeUrl" type="url" value="${escapeHtml(state.business.storeUrl || "")}" placeholder="例如：https://你的临时公网地址/?store=1" />
              <span class="field-hint">后台按钮会复制这个地址。正式对外时请只分享客户站，不要把本机后台地址发出去。</span>
            </div>
            <div class="field">
              <label for="business-target">每日现金目标</label>
              <input id="business-target" name="dailyTarget" type="number" min="0" value="${Number(state.settings.dailyTarget || 3000)}" />
            </div>
            <div class="field">
              <label>连接状态</label>
              <div class="button ghost" style="justify-content:flex-start;cursor:default">${icon(aiConfigured ? "sparkles" : "cpu", "icon-sm")}${aiConfigured ? "真实 AI 已配置" : "当前使用本地业务助手"}</div>
            </div>
            <div class="field full">
              <label for="business-terms">默认付款条款</label>
              <input id="business-terms" name="defaultPaymentTerms" value="${escapeHtml(state.settings.defaultPaymentTerms)}" />
            </div>
            <div class="field full">
              <label for="business-note">客户页说明</label>
              <textarea id="business-note" name="clientPortalNote">${escapeHtml(state.settings.clientPortalNote)}</textarea>
            </div>
          </div>
        </div>
        <div class="modal-foot">
          <button class="button ghost" type="button" data-action="close-modal">取消</button>
          <button class="button primary" type="submit">${icon("save", "icon-sm")}保存设置</button>
        </div>
      </form>
    </div>
  `);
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

async function openProjectWorkspace(orderId, createWorkspace = false) {
  const order = state.orders.find((item) => item.id === orderId);
  if (!order) return;
  clearTimeout(saveTimer);
  ui.projectWorkspaceUrl = order.workspaceUrl || "";
  ui.projectTemporaryPassword = "";
  openModal(`
    <div class="modal wide" role="dialog" aria-modal="true" data-stop-close>
      <div class="modal-body">
        <div class="empty-state" style="min-height:260px">
          ${icon(createWorkspace ? "panel-top-open" : "messages-square", "icon-lg")}
          ${createWorkspace ? "正在创建客户项目空间..." : "正在读取客户项目空间..."}
        </div>
      </div>
    </div>
  `);

  try {
    const response = await fetch(
      createWorkspace ? "/api/projects/open" : `/api/projects/${encodeURIComponent(orderId)}`,
      {
        method: createWorkspace ? "POST" : "GET",
        headers: createWorkspace ? { "Content-Type": "application/json" } : undefined,
        body: createWorkspace ? JSON.stringify({ orderId }) : undefined,
        cache: "no-store"
      }
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "无法打开客户项目空间");

    if (result.orderPatch) Object.assign(order, result.orderPatch);
    if (result.order) Object.assign(order, result.order);
    ui.projectWorkspaceUrl = result.workspaceUrl || order.workspaceUrl || "";
    ui.projectTemporaryPassword = result.temporaryPassword || "";
    ui.currentProject = result.project;
    ui.currentAccount = result.account || null;
    order.workspaceUrl = ui.projectWorkspaceUrl;
    localStorage.setItem("youdan-state", JSON.stringify(state));
    render();
    openProjectWorkspaceModal({
      project: result.project,
      order,
      workspaceUrl: ui.projectWorkspaceUrl,
      account: ui.currentAccount,
      temporaryPassword: ui.projectTemporaryPassword
    });
    showToast(createWorkspace ? "客户项目空间已开通" : "客户项目空间已同步");
  } catch (error) {
    closeModal();
    showToast(error instanceof Error ? error.message : "无法打开客户项目空间");
  }
}

function openProjectWorkspaceModal({
  project,
  order,
  workspaceUrl,
  account = null,
  temporaryPassword = ""
}) {
  const messages = project.messages || [];
  const files = project.files || [];
  ui.currentProject = project;
  ui.currentAccount = account;
  ui.projectTemporaryPassword = temporaryPassword;
  const acceptance =
    project.acceptanceStatus === "requested"
      ? "客户已申请验收"
      : project.acceptanceStatus === "accepted"
        ? "已人工确认"
        : "尚未申请";
  openModal(`
    <div class="modal wide project-modal" role="dialog" aria-modal="true" aria-labelledby="project-modal-title" data-stop-close>
      <div class="modal-head">
        <div>
          <div class="project-modal-kicker">${icon("folder-lock", "icon-sm")}客户专属项目空间</div>
          <h2 id="project-modal-title">${escapeHtml(project.company)}</h2>
          <p>${escapeHtml(project.serviceName)} · ${escapeHtml(order.id)} · ${statusMeta(order.status).label}</p>
        </div>
        <div class="project-modal-head-actions">
          <button class="button small ghost" data-action="refresh-project" data-order-id="${order.id}">${icon("refresh-cw", "icon-sm")}刷新</button>
          <button class="button icon-only ghost" data-action="close-modal" aria-label="关闭">${icon("x")}</button>
        </div>
      </div>
      <div class="modal-body project-modal-body">
        <div class="project-link-bar">
          <span class="project-link-icon">${icon("link-2", "icon-sm")}</span>
          <span class="project-link-copy" title="${escapeHtml(workspaceUrl)}">${escapeHtml(workspaceUrl || "尚未生成客户链接")}</span>
          <button class="button small ghost" data-action="copy-project-link">${icon("copy", "icon-sm")}复制</button>
          <a class="button small primary" href="${escapeHtml(workspaceUrl)}" target="_blank" rel="noopener noreferrer">${icon("external-link", "icon-sm")}打开客户视图</a>
        </div>

        <section class="project-login-manager">
          <div class="project-login-copy">
            <div class="project-login-title">
              <span>${icon("key-round", "icon-sm")}</span>
              <div>
                <strong>客户登录管理</strong>
                <p>项目空间不开放注册，只有这里开通的账号可以进入。</p>
              </div>
            </div>
            <div class="project-login-meta">
              <span>当前账号</span>
              <strong>${escapeHtml(account?.username || "待初始化")}</strong>
              <small>${account?.lastLoginAt ? `最近登录 ${formatDateTime(account.lastLoginAt)}` : "客户尚未登录"}</small>
            </div>
          </div>
          ${
            temporaryPassword
              ? `
                <div class="project-temp-password">
                  ${icon("shield-alert", "icon-sm")}
                  <div>
                    <span>新密码只在这里显示一次</span>
                    <div><strong>${escapeHtml(account?.username || "")}</strong><code>${escapeHtml(temporaryPassword)}</code></div>
                    <p>请立即发给客户；系统只保存加密哈希，之后无法再次查看原文。</p>
                  </div>
                  <button class="button small primary" data-action="copy-project-credentials">${icon("copy", "icon-sm")}复制登录凭证</button>
                </div>
              `
              : ""
          }
          <form class="project-account-form" id="project-account-form" data-order-id="${order.id}">
            <label>
              <span>登录账号</span>
              <input name="username" value="${escapeHtml(account?.username || "")}" autocomplete="off" required />
            </label>
            <label>
              <span>设置新密码</span>
              <input name="password" type="password" minlength="10" maxlength="128" autocomplete="new-password" placeholder="留空则保留原密码" />
            </label>
            <div class="project-account-actions">
              <button class="button primary small" type="submit">${icon("save", "icon-sm")}保存账号设置</button>
              <button class="button ghost small" type="button" data-action="reset-project-password" data-order-id="${order.id}">${icon("refresh-cw", "icon-sm")}随机重置密码</button>
            </div>
          </form>
        </section>

        <div class="project-admin-stats">
          <div><span>项目对话</span><strong>${messages.length}</strong></div>
          <div><span>项目附件</span><strong>${files.length}</strong></div>
          <div><span>验收状态</span><strong>${escapeHtml(acceptance)}</strong></div>
          <div><span>AI 边界</span><strong>仅当前项目</strong></div>
        </div>

        <div class="project-admin-grid">
          <section class="project-admin-panel project-conversation-panel">
            <div class="project-admin-panel-head">
              <div><strong>客户与 AI 对话</strong><span>只显示当前订单的项目记录</span></div>
              ${icon("messages-square", "icon-sm")}
            </div>
            <div class="admin-project-thread">
              ${
                messages.length
                  ? messages.map(renderAdminProjectMessage).join("")
                  : `<div class="empty-state" style="min-height:180px">${icon("message-circle", "icon-lg")}暂无项目对话</div>`
              }
            </div>
            <form class="project-reply-form" id="project-reply-form" data-order-id="${order.id}">
              <textarea name="text" rows="3" maxlength="4000" placeholder="以工作室身份补充一条人工说明"></textarea>
              <button class="button primary small" type="submit">${icon("send", "icon-sm")}发送人工消息</button>
            </form>
          </section>

          <div class="project-admin-side">
            <section class="project-admin-panel">
              <div class="project-admin-panel-head">
                <div><strong>项目说明</strong><span>客户提交与实际范围</span></div>
                ${icon("file-text", "icon-sm")}
              </div>
              <p class="admin-project-brief">${escapeHtml(order.brief || "暂无项目说明")}</p>
            </section>
            <section class="project-admin-panel">
              <div class="project-admin-panel-head">
                <div><strong>客户附件</strong><span>${files.length} 个文件</span></div>
                ${icon("paperclip", "icon-sm")}
              </div>
              <div class="admin-project-files">
                ${
                  files.length
                    ? files
                        .map(
                          (file) => `
                            <a href="/api/projects/${encodeURIComponent(order.id)}/files/${file.id}" download>
                              <span>${icon("file", "icon-sm")}</span>
                              <span><strong>${escapeHtml(file.name)}</strong><small>${Math.max(1, Math.round(Number(file.size || 0) / 1024))} KB</small></span>
                              ${icon("download", "icon-sm")}
                            </a>
                          `
                        )
                        .join("")
                    : `<div class="empty-state" style="min-height:90px">${icon("folder-open", "icon-lg")}暂无附件</div>`
                }
              </div>
            </section>
            <section class="project-boundary-box">
              ${icon("shield-check", "icon-sm")}
              <p>AI 仅接收当前项目资料，不读取后台订单、财务、其他客户或本机其他文件。报价和验收仍由你人工确认。</p>
            </section>
          </div>
        </div>
      </div>
    </div>
  `);
}

function renderAdminProjectMessage(message) {
  const role = message.role || "system";
  const labels = {
    system: "项目系统",
    client: "客户",
    assistant: "AI 工程师",
    owner: "工作室"
  };
  return `
    <article class="admin-project-message ${role}">
      <div class="admin-project-message-meta">
        <strong>${escapeHtml(message.author || labels[role] || role)}</strong>
        <span>${formatDateTime(message.createdAt)}</span>
      </div>
      <p>${escapeHtml(message.text)}</p>
    </article>
  `;
}

async function submitAdminProjectReply(form) {
  const orderId = form.dataset.orderId;
  const text = String(new FormData(form).get("text") || "").trim();
  if (!text) {
    showToast("请先填写人工消息");
    return;
  }
  const button = form.querySelector("button[type=submit]");
  if (button) button.disabled = true;
  try {
    const response = await fetch(`/api/projects/${encodeURIComponent(orderId)}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "人工消息发送失败");
    await openProjectWorkspace(orderId, false);
    showToast("人工消息已发送到客户项目空间");
  } catch (error) {
    showToast(error instanceof Error ? error.message : "人工消息发送失败");
    if (button) button.disabled = false;
  }
}

async function saveProjectAccount(orderId, payload, successMessage) {
  const response = await fetch(`/api/projects/${encodeURIComponent(orderId)}/account`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "登录设置保存失败");

  const order = state.orders.find((item) => item.id === orderId);
  if (!order || !ui.currentProject) throw new Error("项目信息已更新，请重新打开");
  order.workspaceUrl = result.workspaceUrl || order.workspaceUrl;
  ui.projectWorkspaceUrl = order.workspaceUrl || ui.projectWorkspaceUrl;
  ui.currentAccount = result.account || ui.currentAccount;
  ui.projectTemporaryPassword = result.temporaryPassword || "";
  localStorage.setItem("youdan-state", JSON.stringify(state));
  openProjectWorkspaceModal({
    project: ui.currentProject,
    order,
    workspaceUrl: ui.projectWorkspaceUrl,
    account: ui.currentAccount,
    temporaryPassword: ui.projectTemporaryPassword
  });
  showToast(successMessage);
}

async function submitProjectAccount(form) {
  const orderId = form.dataset.orderId;
  const data = new FormData(form);
  const username = String(data.get("username") || "").trim();
  const password = String(data.get("password") || "");
  const button = form.querySelector("button[type=submit]");
  if (button) button.disabled = true;
  try {
    await saveProjectAccount(
      orderId,
      { username, password },
      password ? "账号和密码已更新，旧登录状态已失效" : "客户登录账号已更新"
    );
  } catch (error) {
    showToast(error instanceof Error ? error.message : "登录设置保存失败");
    if (button) button.disabled = false;
  }
}

async function resetProjectPassword(orderId) {
  const username = String(
    document.querySelector('#project-account-form input[name="username"]')?.value ||
      ui.currentAccount?.username ||
      ""
  ).trim();
  try {
    await saveProjectAccount(
      orderId,
      { username, generatePassword: true },
      "已随机重置客户密码"
    );
  } catch (error) {
    showToast(error instanceof Error ? error.message : "密码重置失败");
  }
}

function copyProjectCredentials() {
  const username = ui.currentAccount?.username || "";
  const password = ui.projectTemporaryPassword || "";
  if (!username || !password || !ui.projectWorkspaceUrl) {
    showToast("当前没有可复制的初始密码，请先随机重置密码");
    return;
  }
  copyText(
    `客户项目空间登录信息\n地址：${ui.projectWorkspaceUrl}\n账号：${username}\n初始密码：${password}\n\n请客户登录后妥善保管，不要把账号密码转发给无关人员。`,
    "客户登录凭证已复制"
  );
}

function openAiInfoModal() {
  openModal(`
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="ai-info-title" data-stop-close>
      <div class="modal-head">
        <div>
          <h2 id="ai-info-title">AI 连接说明</h2>
          <p>没有 API Key 也能使用本地业务助手；配置后会自动切换到真实模型。</p>
        </div>
        <button class="button icon-only ghost" data-action="close-modal" aria-label="关闭">${icon("x")}</button>
      </div>
      <div class="modal-body">
        <div style="font-size:12px;line-height:1.75;color:#4f5954">
          <p>在 PowerShell 中设置环境变量后重新启动服务。Key 只放在本机环境中，不写进网页：</p>
          <pre style="background:#f8f6ef;border:1px solid #deddd4;border-radius:6px;padding:12px;overflow:auto;font-size:11px">$env:OPENAI_API_KEY="你的 Key"
$env:OPENAI_BASE_URL="http://192.168.110.103:3425"
$env:OPENAI_MODEL="deveco/DeepSeek-V4.1-Flash-1017"
node server.mjs</pre>
          <p>当前状态：<strong>${aiConfigured ? "真实 AI 已连接" : "本地业务助手"}</strong></p>
          <p style="margin-top:10px">所有报价、收款与对外承诺仍需要人工确认。系统不会自动发邮件、自动收款或替你承诺档期。</p>
        </div>
      </div>
      <div class="modal-foot"><button class="button primary" data-action="close-modal">知道了</button></div>
    </div>
  `);
}

function localReply(agentId, message) {
  const focus = focusOrder();
  const hottest = focus
    ? `当前最该推进的是「${focus.company}」的 ${focus.serviceName}，金额 ${money(focus.amount)}，交付节点 ${formatDate(focus.due)}。`
    : "当前没有正在推进的订单，可以先补案例和客户页。";
  const replies = {
    sales: `${hottest}\n\n成交动作：\n1. 确认预算上限、决策人和发布时间；\n2. 用套餐边界锁定交付范围；\n3. 明确“50% 预付款锁定档期”；\n4. 报价发出后约定下一次确认时间。\n\n我可以继续把报价写成可直接发送的版本。`,
    copy: `先按转化目标拆一版：\n1. 开头用场景与具体结果抢注意力；\n2. 中段只保留三个能被感知的卖点；\n3. 结尾给明确下一步，不用泛泛的“欢迎咨询”。\n\n把产品资料或对应订单发我，我可以继续写首版文案。`,
    design: `客户页先保留四块：可信说明、可购买服务、真实案例、询盘表单。\n\n首屏说清服务对象和基础范围，不写固定交期或效果承诺。每个套餐写清适用边界，额外工作先确认。`,
    ops: `今日排期建议：\n1. 上午先处理进行中订单的阻塞项；\n2. 午前完成报价与催款，这两件事离现金最近；\n3. 下午集中交付；\n4. 下班前只检查已回款、待回款和明日交付。`,
    chief: `${hottest}\n\n今天优先做离现金最近的三件事：先发高意向报价，再催已交付项目的尾款，最后补能提高转化的客户页案例。`
  };
  if (/报价|多少钱|成交|预算/.test(message)) return replies.sales;
  if (/文案|内容|卖点|脚本/.test(message)) return replies.copy;
  if (/页面|落地页|设计|客户页/.test(message)) return replies.design;
  if (/排期|今天|待办|交付|风险/.test(message)) return replies.ops;
  return replies[agentId] || replies.chief;
}

async function sendChat(presetMessage = null) {
  if (ui.sending) return;
  const input = document.querySelector("#chat-input");
  const select = document.querySelector("#mention-select");
  const message = (presetMessage || input?.value || "").trim();
  if (!message) {
    input?.focus();
    return;
  }
  ui.mentionId = select?.value || ui.mentionId;
  const agent = agentById(ui.mentionId) || state.agents[0];
  const now = new Date();
  const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  state.messages.push({
    id: createId("msg"),
    channelId: ui.channelId,
    senderId: "owner",
    senderName: state.business.owner,
    role: "负责人",
    text: `@${agent.name} ${message}`,
    time
  });
  ui.sending = true;
  render();
  scrollChatToBottom();

  let reply;
  try {
    if (!online) throw new Error("Offline");
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agentId: agent.id, message })
    });
    if (!response.ok) throw new Error("AI request failed");
    const result = await response.json();
    reply = result.reply;
    aiConfigured = result.mode === "provider";
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 650));
    reply = localReply(agent.id, message);
  }

  state.messages.push({
    id: createId("msg"),
    channelId: ui.channelId,
    senderId: agent.id,
    senderName: agent.name,
    role: agent.role,
    text: reply,
    time
  });
  ui.sending = false;
  queueSave();
  render();
  scrollChatToBottom();
}

function scrollChatToBottom() {
  requestAnimationFrame(() => {
    const thread = document.querySelector("#chat-thread");
    if (thread) thread.scrollTop = thread.scrollHeight;
  });
}

function addOrderFromForm(form) {
  const data = new FormData(form);
  const service = serviceById(data.get("serviceId")) || state.services[0];
  const id = `YD-${new Date().toISOString().slice(2, 10).replaceAll("-", "")}-${String(state.orders.length + 1).padStart(2, "0")}`;
  const order = {
    id,
    client: String(data.get("client") || "").trim(),
    company: String(data.get("company") || "").trim(),
    serviceId: service.id,
    serviceName: service.name,
    amount: Number(data.get("amount") || service.price || 0),
    paid: 0,
    status: "inquiry",
    due: String(data.get("due") || ""),
    createdAt: new Date().toISOString().slice(0, 10),
    priority: String(data.get("priority") || "中"),
    brief: String(data.get("brief") || "").trim(),
    tasks: ["确认需求边界", "安排报价", "确认交付日期"]
  };
  state.orders.unshift(order);
  state.tasks.unshift({
    id: createId("task"),
    title: `${order.company} — 完成报价与档期确认`,
    owner: "有预算",
    due: "今天",
    done: false,
    orderId: order.id
  });
  queueSave();
  closeModal();
  render();
  showToast("订单已创建，并加入新询盘");
  return order;
}

function advanceOrder(orderId) {
  const order = state.orders.find((item) => item.id === orderId);
  if (!order) return;
  const index = orderStatuses.findIndex((item) => item.id === order.status);
  if (index < orderStatuses.length - 1) {
    order.status = orderStatuses[index + 1].id;
    if (order.status === "active" && !state.invoices.some((invoice) => invoice.orderId === order.id)) {
      state.invoices.unshift({
        id: `FP-${new Date().getFullYear()}-${String(state.invoices.length + 1).padStart(3, "0")}`,
        orderId: order.id,
        client: order.company,
        amount: order.amount,
        paid: order.paid,
        due: order.due,
        status: order.paid >= order.amount ? "paid" : order.paid > 0 ? "partial" : "unpaid"
      });
    }
    if (order.status === "review") {
      state.tasks.unshift({
        id: createId("task"),
        title: `${order.company} — 发出尾款提醒`,
        owner: "有预算",
        due: "今天",
        done: false,
        orderId: order.id
      });
    }
    queueSave();
    render();
    showToast(`已移到「${statusMeta(order.status).label}」`);
  }
}

function markOrderPaid(orderId) {
  const order = state.orders.find((item) => item.id === orderId);
  if (!order) return;
  order.paid = order.amount;
  order.status = "done";
  const invoice = state.invoices.find((item) => item.orderId === order.id);
  if (invoice) {
    invoice.paid = invoice.amount;
    invoice.status = "paid";
  }
  state.cashSeries[state.cashSeries.length - 1] += order.amount;
  queueSave();
  render();
  showToast(`${order.company} 已确认全额到账`);
}

function toggleTask(taskId) {
  const task = state.tasks.find((item) => item.id === taskId);
  if (!task) return;
  task.done = !task.done;
  queueSave();
  render();
}

function saveSettings(form) {
  const data = new FormData(form);
  state.business.name = String(data.get("name") || "").trim();
  state.business.owner = String(data.get("owner") || "").trim();
  state.business.paymentUrl = String(data.get("paymentUrl") || "").trim();
  state.business.storeUrl = String(data.get("storeUrl") || "").trim();
  state.settings.dailyTarget = Number(data.get("dailyTarget") || 3000);
  state.settings.defaultPaymentTerms = String(data.get("defaultPaymentTerms") || "").trim();
  state.settings.clientPortalNote = String(data.get("clientPortalNote") || "").trim();
  queueSave();
  closeModal();
  render();
  showToast("工作室设置已保存");
}

function saveService(form) {
  const data = new FormData(form);
  const existingId = form.dataset.serviceId;
  const service = existingId ? serviceById(existingId) : null;
  const next = service || { id: createId("service"), active: true };
  next.name = String(data.get("name") || "").trim();
  next.kicker = String(data.get("kicker") || "").trim();
  next.price = Number(data.get("price") || 0);
  next.days = 0;
  next.margin = Number(data.get("margin") || 70);
  next.description = String(data.get("description") || "").trim();
  next.deliverables = String(data.get("deliverables") || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (!service) state.services.push(next);
  queueSave();
  closeModal();
  render();
  showToast(service ? "套餐已更新" : "新套餐已创建");
}

async function submitStoreRequest(form) {
  if (ui.storeSubmitting) return;
  ui.storeSubmitting = true;
  ui.storeError = "";
  const submitButton = form.querySelector('button[type="submit"]');
  if (submitButton) submitButton.disabled = true;

  try {
    const data = Object.fromEntries(new FormData(form).entries());
    const response = await fetch("/api/public/inquiries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "提交失败，请稍后再试");
    ui.storeSubmitting = false;
    ui.storeSuccessId = result.inquiryId;
    render();
    showToast("询价已提交，工作室会人工联系你");
  } catch (error) {
    ui.storeSubmitting = false;
    ui.storeError = error instanceof Error ? error.message : "提交失败，请稍后再试";
    render();
  }
}

function handleClick(event) {
  const actionNode = event.target.closest("[data-action]");
  if (!actionNode) return;
  const { action } = actionNode.dataset;
  if (action === "close-modal") {
    if (event.target.closest("[data-stop-close]") && actionNode.classList.contains("modal-backdrop")) return;
    closeModal();
    return;
  }
  if (action === "navigate") {
    navigate(actionNode.dataset.view);
    return;
  }
  if (action === "settings") {
    openSettingsModal();
    return;
  }
  if (action === "add-order") {
    openOrderModal();
    return;
  }
  if (action === "add-service") {
    openServiceModal();
    return;
  }
  if (action === "edit-service") {
    openServiceModal(actionNode.dataset.serviceId);
    return;
  }
  if (action === "copy-store-link") {
    copyStoreLink();
    return;
  }
  if (action === "open-project" || action === "view-project") {
    openProjectWorkspace(actionNode.dataset.orderId, action === "open-project");
    return;
  }
  if (action === "refresh-project") {
    openProjectWorkspace(actionNode.dataset.orderId, false);
    return;
  }
  if (action === "copy-project-link") {
    if (ui.projectWorkspaceUrl) {
      copyText(ui.projectWorkspaceUrl, "客户项目空间链接已复制");
    } else {
      showToast("请先开通客户项目空间");
    }
    return;
  }
  if (action === "copy-project-credentials") {
    copyProjectCredentials();
    return;
  }
  if (action === "reset-project-password") {
    resetProjectPassword(actionNode.dataset.orderId);
    return;
  }
  if (action === "select-channel") {
    ui.channelId = actionNode.dataset.channelId;
    render();
    scrollChatToBottom();
    return;
  }
  if (action === "mention-agent") {
    ui.mentionId = actionNode.dataset.agentId;
    if (ui.view !== "office") navigate("office");
    const select = document.querySelector("#mention-select");
    if (select) select.value = ui.mentionId;
    document.querySelector("#chat-input")?.focus();
    return;
  }
  if (action === "use-prompt") {
    const input = document.querySelector("#chat-input");
    if (input) {
      input.value = actionNode.dataset.prompt;
      input.focus();
    }
    return;
  }
  if (action === "send-chat") {
    sendChat();
    return;
  }
  if (action === "toggle-task") {
    toggleTask(actionNode.dataset.taskId);
    return;
  }
  if (action === "advance-order") {
    advanceOrder(actionNode.dataset.orderId);
    return;
  }
  if (action === "copy-payment-request") {
    const order = state.orders.find((item) => item.id === actionNode.dataset.orderId);
    if (order) copyText(orderPaymentText(order), "收款单已复制");
    return;
  }
  if (action === "copy-order-brief") {
    const order = state.orders.find((item) => item.id === actionNode.dataset.orderId);
    if (order) copyText(orderBriefText(order), "需求摘要已复制");
    return;
  }
  if (action === "copy-service-pitch") {
    const service = serviceById(actionNode.dataset.serviceId);
    if (service) copyText(servicePitch(service), "销售文案已复制");
    return;
  }
  if (action === "toggle-service") {
    const service = serviceById(actionNode.dataset.serviceId);
    if (service) {
      service.active = !service.active;
      queueSave();
      render();
      showToast(service.active ? "套餐已上架到客户页" : "套餐已从客户页隐藏");
    }
    return;
  }
  if (action === "create-service-order") {
    openOrderModal(actionNode.dataset.serviceId);
    return;
  }
  if (action === "mark-order-paid") {
    markOrderPaid(actionNode.dataset.orderId);
    return;
  }
  if (action === "invoice-follow-up") {
    const invoice = state.invoices.find((item) => item.id === actionNode.dataset.invoiceId);
    if (invoice) copyText(invoiceText(invoice), "催款消息已复制");
    return;
  }
  if (action === "reorder") {
    const order = state.orders.find((item) => item.id === actionNode.dataset.orderId);
    if (!order) return;
    const service = serviceById(order.serviceId);
    state.orders.unshift({
      ...order,
      id: `YD-${new Date().toISOString().slice(2, 10).replaceAll("-", "")}-${String(state.orders.length + 1).padStart(2, "0")}`,
      paid: 0,
      status: "inquiry",
      createdAt: new Date().toISOString().slice(0, 10),
      serviceName: service?.name || order.serviceName,
      tasks: ["确认复购范围", "更新报价"]
    });
    queueSave();
    navigate("orders");
    showToast("已从历史订单创建复购机会");
    return;
  }
  if (action === "open-ai-info") {
    openAiInfoModal();
    return;
  }
  if (action === "filter-orders") {
    document.querySelectorAll(".segment").forEach((node) => node.classList.remove("active"));
    actionNode.classList.add("active");
    showToast("演示版已保留全部订单，真实筛选可继续扩展");
    return;
  }
  if (action === "scroll-store-form") {
    document.querySelector("#request")?.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  if (action === "select-store-service") {
    ui.storeServiceId = actionNode.dataset.serviceId;
    render();
    requestAnimationFrame(() => {
      document.querySelector("#request")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return;
  }
  if (action === "new-store-request") {
    ui.storeSuccessId = null;
    ui.storeError = "";
    render();
    requestAnimationFrame(() => {
      document.querySelector("#request")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }
}

function handleSubmit(event) {
  if (event.target.id === "order-form") {
    event.preventDefault();
    addOrderFromForm(event.target);
    return;
  }
  if (event.target.id === "settings-form") {
    event.preventDefault();
    saveSettings(event.target);
    return;
  }
  if (event.target.id === "service-form") {
    event.preventDefault();
    saveService(event.target);
    return;
  }
  if (event.target.id === "store-request-form") {
    event.preventDefault();
    submitStoreRequest(event.target);
    return;
  }
  if (event.target.id === "project-reply-form") {
    event.preventDefault();
    submitAdminProjectReply(event.target);
    return;
  }
  if (event.target.id === "project-account-form") {
    event.preventDefault();
    submitProjectAccount(event.target);
  }
}

function handleChange(event) {
  if (event.target.id === "mention-select") {
    ui.mentionId = event.target.value;
  }
  if (event.target.id === "order-service") {
    const service = serviceById(event.target.value);
    const amount = document.querySelector("#order-amount");
    if (service && amount) amount.value = service.price;
  }
}

function handleKeydown(event) {
  if (event.key === "Escape") {
    closeModal();
    return;
  }
  if (event.target.id === "chat-input" && event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendChat();
  }
}

function handleDragStart(event) {
  const card = event.target.closest(".order-card");
  if (!card) return;
  ui.draggingOrderId = card.dataset.orderId;
  card.classList.add("dragging");
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData("text/plain", ui.draggingOrderId);
}

function handleDragEnd(event) {
  event.target.closest(".order-card")?.classList.remove("dragging");
  ui.draggingOrderId = null;
}

function handleDragOver(event) {
  const column = event.target.closest("[data-drop-status]");
  if (!column) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "move";
}

function handleDrop(event) {
  const column = event.target.closest("[data-drop-status]");
  if (!column) return;
  event.preventDefault();
  const orderId = ui.draggingOrderId || event.dataTransfer.getData("text/plain");
  const order = state.orders.find((item) => item.id === orderId);
  if (!order) return;
  order.status = column.dataset.dropStatus;
  queueSave();
  render();
  showToast(`订单已移到「${statusMeta(order.status).label}」`);
}

async function init() {
  await loadState();
  render();
  requestAnimationFrame(scrollChatToBottom);
}

app.addEventListener("click", handleClick);
overlayRoot.addEventListener("click", handleClick);
document.addEventListener("submit", handleSubmit);
document.addEventListener("change", handleChange);
document.addEventListener("keydown", handleKeydown);
document.addEventListener("dragstart", handleDragStart);
document.addEventListener("dragend", handleDragEnd);
document.addEventListener("dragover", handleDragOver);
document.addEventListener("drop", handleDrop);

window.addEventListener("hashchange", () => {
  const next = location.hash.replace("#", "");
  if (["office", "orders", "services", "finance"].includes(next)) {
    ui.view = next;
    render();
  }
});

init();
