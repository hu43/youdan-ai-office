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
  business: { name: "所想软件", owner: "主理人", paymentUrl: "", storeUrl: "http://localhost:4174/?store=1" },
  services: [
    {
      id: "content-pack",
      name: "产品想法梳理",
      kicker: "从一句话开始",
      description: "把模糊想法整理成产品目标、用户场景、功能优先级与第一版边界。",
      price: 199,
      days: 0,
      margin: 82,
      deliverables: ["产品目标与场景", "核心流程草图", "第一版功能清单", "可行性判断"],
      active: true
    },
    {
      id: "landing-page",
      name: "单场景软件",
      kicker: "先解决一个场景",
      description: "围绕预约、报名、询价、登记或内容管理中的一个场景，做出可真实使用的软件。",
      price: 499,
      days: 0,
      margin: 76,
      deliverables: ["可用的客户界面", "真实数据与权限边界", "基础后台", "上线与验收协助"],
      active: true
    },
    {
      id: "launch-sprint",
      name: "业务流程系统",
      kicker: "把业务跑起来",
      description: "围绕一个完整业务流程，打通客户入口、内部处理、数据记录和结果验收。",
      price: 999,
      days: 0,
      margin: 71,
      deliverables: ["完整业务流程", "角色与权限设计", "数据看板或后台", "分阶段验收"],
      active: true
    }
  ],
  agents: [
    { id: "chief", name: "总控", role: "经营调度", description: "拆目标、排优先级、盯风险", color: "#d66342" },
    { id: "sales", name: "知衡", role: "方案与预算", description: "市场比较、范围判断与报价", color: "#0f7a6e" },
    { id: "copy", name: "一稿", role: "内容策划", description: "标题、文案、脚本和方案", color: "#d29a26" },
    { id: "design", name: "界面", role: "落地页与视觉", description: "页面结构、视觉和转化", color: "#5a69c9" },
    { id: "ops", name: "交付", role: "项目交付", description: "排期、待办和交付验收", color: "#69766f" }
  ],
  channels: [
    { id: "client-room", name: "客户需求协作群", type: "客户协作群" },
    { id: "internal", name: "平台经营群", type: "内部群" }
  ],
  messages: [],
  orders: [],
  invoices: [],
  tasks: [],
  feedback: [],
  cashSeries: [1200, 800, 2400, 1600, 4200, 2800, 3000],
  settings: {
    dailyTarget: 3000,
    defaultPaymentTerms: "合作方式与付款安排按确认后的项目范围约定",
    clientPortalNote: "提交后由 AI 产品经理先梳理想法，再由平台确认后续合作方式。"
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
  currentAccount: null,
  accountModalBusy: false
};

if (!["office", "orders", "accounts", "feedback", "services", "finance"].includes(ui.view)) {
  ui.view = "office";
}

const isStoreMode = new URLSearchParams(location.search).get("store") === "1";
let adminAuthenticated = isStoreMode;
let adminLoading = !isStoreMode;
let adminLoginError = "";
let adminAccount = null;
let clientAccounts = [];
let clientProjects = [];
let knownOpenFeedbackCount = null;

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
  next.feedback = Array.isArray(raw.feedback) ? raw.feedback : [];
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
    if (stateResponse.status === 401) {
      const error = new Error("AUTH_REQUIRED");
      error.code = "AUTH_REQUIRED";
      throw error;
    }
    if (!stateResponse.ok) throw new Error("State request failed");
    state = normalizeState(await stateResponse.json());
    if (healthResponse.ok) {
      const health = await healthResponse.json();
      aiConfigured = Boolean(health.aiConfigured);
    }
    online = true;
    localStorage.setItem("suoxiang-state", JSON.stringify(state));
  } catch (error) {
    if (error?.code === "AUTH_REQUIRED") {
      state = null;
      online = false;
      adminAuthenticated = false;
      return;
    }
    try {
      const cached = JSON.parse(
        localStorage.getItem("suoxiang-state") ||
          localStorage.getItem("youdan-state") ||
          "null"
      );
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

async function loadClientAccounts() {
  const response = await fetch("/api/admin/client-accounts", { cache: "no-store" });
  if (response.status === 401) {
    adminAuthenticated = false;
    return;
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "客户账号读取失败");
  clientAccounts = Array.isArray(result.accounts) ? result.accounts : [];
  clientProjects = Array.isArray(result.projects) ? result.projects : [];
}

async function loadAdminSession() {
  adminLoading = true;
  render();
  try {
    const response = await fetch("/api/admin/session", { cache: "no-store" });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      adminAuthenticated = false;
      state = null;
      adminAccount = null;
      adminLoginError = "";
      return;
    }
    adminAuthenticated = true;
    adminAccount = result.account || null;
    await loadState();
    if (adminAuthenticated) await loadClientAccounts();
  } catch (error) {
    adminAuthenticated = false;
    state = null;
    adminAccount = null;
    adminLoginError =
      error instanceof Error ? error.message : "管理后台暂时无法连接";
  } finally {
    adminLoading = false;
    render();
  }
}

async function loginAdmin(form) {
  const data = new FormData(form);
  const username = String(data.get("username") || "").trim();
  const password = String(data.get("password") || "");
  if (!username || !password) {
    adminLoginError = "请输入管理员账号和密码";
    render();
    return;
  }
  adminLoading = true;
  adminLoginError = "";
  render();
  try {
    const response = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "管理员登录失败");
    adminAuthenticated = true;
    adminAccount = result.account || { username };
    await loadState();
    await loadClientAccounts();
    knownOpenFeedbackCount = state ? openFeedback().length : null;
    showToast("管理后台已解锁");
  } catch (error) {
    adminAuthenticated = false;
    adminLoginError = error instanceof Error ? error.message : "管理员登录失败";
  } finally {
    adminLoading = false;
    render();
    requestAnimationFrame(scrollChatToBottom);
  }
}

async function logoutAdmin() {
  try {
    await fetch("/api/admin/logout", { method: "POST" });
  } catch {
    // Clearing the local view still closes the current management session.
  }
  adminAuthenticated = false;
  adminAccount = null;
  state = null;
  clientAccounts = [];
  clientProjects = [];
  adminLoginError = "已退出管理后台";
  ui.view = "office";
  render();
}

function queueSave() {
  if (isStoreMode) return;
  localStorage.setItem("suoxiang-state", JSON.stringify(state));
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    if (!online) return;
    try {
      const response = await fetch("/api/state", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(state)
      });
      if (response.status === 401) {
        adminAuthenticated = false;
        state = null;
        render();
        return;
      }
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

function renderAdminLogin() {
  return `
    <main class="admin-login-shell">
      <section class="admin-login-brand">
        <div class="brand admin-login-logo">
          <span class="brand-mark">想</span>
          <div class="brand-copy">
            <strong>所想软件</strong>
            <span>心有所想，行有所成</span>
          </div>
        </div>
        <div class="admin-login-message">
          <span class="admin-login-kicker">${icon("shield-check", "icon-sm")}经营管理权限</span>
          <h1>把想法做成<br />真正可用的软件。</h1>
          <p>管理后台只向平台负责人开放。登录后可查看客户项目、管理客户账号、处理需求与验收。</p>
        </div>
        <div class="admin-login-proof">
          <div>${icon("users-round", "icon-sm")}<span>客户账号与项目权限隔离</span></div>
          <div>${icon("messages-square", "icon-sm")}<span>AI 产品经理协作记录可追踪</span></div>
          <div>${icon("chart-no-axes-combined", "icon-sm")}<span>经营数据仅管理员可见</span></div>
        </div>
      </section>
      <section class="admin-login-panel">
        <form class="admin-login-card" id="admin-login-form">
          <div class="admin-login-card-head">
            <span class="login-lock">${icon("lock-keyhole", "icon-lg")}</span>
            <div>
              <h2>登录管理后台</h2>
              <p>使用平台负责人账号继续。</p>
            </div>
          </div>
          ${
            adminLoginError
              ? `<div class="login-alert">${icon("circle-alert", "icon-sm")}${escapeHtml(adminLoginError)}</div>`
              : ""
          }
          <label class="login-field">
            <span>管理员账号</span>
            <input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="请输入管理员账号" required ${adminLoading ? "disabled" : ""} />
          </label>
          <label class="login-field">
            <span>管理员密码</span>
            <input name="password" type="password" autocomplete="current-password" placeholder="请输入管理员密码" required ${adminLoading ? "disabled" : ""} />
          </label>
          <button class="button primary admin-login-submit" type="submit" ${adminLoading ? "disabled" : ""}>
            ${icon(adminLoading ? "loader-circle" : "log-in", "icon-sm")}
            ${adminLoading ? "正在验证权限" : "进入管理后台"}
          </button>
          <p class="admin-login-note">${icon("shield", "icon-sm")}后台会话采用 HttpOnly Cookie，未登录无法读取任何经营数据。</p>
        </form>
      </section>
    </main>
  `;
}

function render() {
  if (!isStoreMode && adminLoading) {
    app.innerHTML = `<div style="min-height:100vh;display:grid;place-items:center;color:#69736e;font:14px sans-serif">正在验证管理权限...</div>`;
    return;
  }
  if (!isStoreMode && !adminAuthenticated) {
    app.innerHTML = renderAdminLogin();
    hydrateIcons();
    return;
  }
  if (!state) {
    app.innerHTML = `<div style="min-height:100vh;display:grid;place-items:center;color:#69736e;font:14px sans-serif">正在打开所想软件...</div>`;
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

function openFeedback() {
  return state.feedback
    .filter((item) => item.status !== "resolved")
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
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
    { id: "accounts", label: "客户账号", icon: "users-round", badge: clientAccounts.length },
    { id: "feedback", label: "建议与投诉", icon: "message-square-warning", badge: openFeedback().length },
    { id: "services", label: "产品与方案", icon: "package-open" },
    { id: "finance", label: "收入与回款", icon: "badge-dollar-sign", badge: state.invoices.filter((invoice) => invoice.status !== "paid").length }
  ];
  const capacity = Math.min(92, 58 + state.orders.filter((order) => order.status === "active").length * 8);
  return `
    <aside class="sidebar">
      <div class="brand">
        <span class="brand-mark">想</span>
        <div class="brand-copy">
          <strong>${escapeHtml(state.business.name)}</strong>
          <span>心有所想，行有所成</span>
        </div>
      </div>
      <button class="workspace-switch" data-action="settings" aria-label="打开平台设置">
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
    return { title: "产品与方案", subtitle: "把想法变成可判断、可拆解、可验收的软件方案" };
  }
  if (ui.view === "accounts") {
    return { title: "客户账号", subtitle: "集中管理客户登录权限、项目归属与密码重置" };
  }
  if (ui.view === "feedback") {
    return { title: "建议与投诉", subtitle: "客户反馈在这里集中处理，新的问题会进入高优先级待办" };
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
        <span class="admin-identity">${icon("shield-check")}<span>${escapeHtml(adminAccount?.username || "管理员")}</span></span>
        <button class="button ghost" data-action="copy-store-link" title="复制客户下单页链接">
          ${icon("external-link")} <span>客户销售页</span>
        </button>
        <button class="button primary" data-action="add-order">
          ${icon("plus")} <span>新建订单</span>
        </button>
        <button class="button ghost icon-only" data-action="admin-logout" title="退出管理后台">${icon("log-out")}</button>
      </div>
    </header>
  `;
}

function renderMobileNav() {
  const items = [
    { id: "office", label: "办公室", icon: "messages-square" },
    { id: "orders", label: "订单", icon: "columns-3" },
    { id: "accounts", label: "账号", icon: "users-round" },
    { id: "feedback", label: "反馈", icon: "message-square-warning" },
    { id: "services", label: "产品", icon: "package-open" },
    { id: "finance", label: "收入", icon: "badge-dollar-sign" }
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
  if (ui.view === "accounts") return renderAdminAccounts();
  if (ui.view === "feedback") return renderFeedback();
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
        <button class="prompt-chip" data-action="use-prompt" data-prompt="给 Mori Lab 写一封清楚、礼貌的付款节点提醒">付款提醒</button>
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
  const pendingFeedback = openFeedback();
  const latestFeedback = pendingFeedback[0];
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
      ${
        latestFeedback
          ? `
            <section class="ops-section feedback-alert-section">
              <div class="section-title">
                <h2>客户反馈待处理</h2>
                <button class="button small ghost" data-action="navigate" data-view="feedback">全部 ${pendingFeedback.length} 条</button>
              </div>
              <button class="feedback-alert-card ${latestFeedback.kind === "complaint" ? "complaint" : ""}" data-action="navigate" data-view="feedback">
                <span>${latestFeedback.kind === "complaint" ? "投诉" : "建议"}</span>
                <strong>${escapeHtml(latestFeedback.company || "客户项目")}</strong>
                <p>${escapeHtml(latestFeedback.message || "")}</p>
                <small>${formatDateTime(latestFeedback.createdAt)}</small>
              </button>
            </section>
          `
          : ""
      }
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

function renderAdminAccounts() {
  const activeCount = clientAccounts.filter((account) => !account.disabled).length;
  const disabledCount = clientAccounts.length - activeCount;
  return `
    <div class="account-admin-page">
      <section class="account-admin-summary">
        <div>
          <span>客户账号</span>
          <strong>${clientAccounts.length}</strong>
          <small>每个账号只连接一个客户项目</small>
        </div>
        <div>
          <span>正常使用</span>
          <strong>${activeCount}</strong>
          <small>可以登录客户项目空间</small>
        </div>
        <div>
          <span>已停用</span>
          <strong>${disabledCount}</strong>
          <small>停用后现有会话立即失效</small>
        </div>
      </section>

      <section class="account-admin-card">
        <div class="account-admin-head">
          <div>
            <span class="account-admin-kicker">${icon("key-round", "icon-sm")}客户登录权限</span>
            <h2>账号列表</h2>
            <p>后台不会保存或展示密码原文。需要交付密码时，请重置并一次性复制给客户。</p>
          </div>
          <button class="button primary" data-action="add-client-account">
            ${icon("user-plus", "icon-sm")}新增客户账号
          </button>
        </div>

        ${
          clientAccounts.length
            ? `
              <div class="account-admin-table-wrap">
                <table class="account-admin-table">
                  <thead>
                    <tr>
                      <th>客户项目</th>
                      <th>登录账号</th>
                      <th>权限状态</th>
                      <th>最近登录</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${clientAccounts
                      .map(
                        (account) => `
                          <tr>
                            <td>
                              <div class="account-project-cell">
                                <span class="account-project-icon">${icon("folder-lock", "icon-sm")}</span>
                                <span>
                                  <strong>${escapeHtml(account.company)}</strong>
                                  <small>${escapeHtml(account.orderId)} · ${escapeHtml(account.serviceName)}</small>
                                </span>
                              </div>
                            </td>
                            <td><code class="account-username">${escapeHtml(account.username)}</code></td>
                            <td>
                              <span class="account-status ${account.disabled ? "disabled" : "active"}">
                                <i></i>${account.disabled ? "已停用" : "可登录"}
                              </span>
                            </td>
                            <td>
                              <span class="account-last-login">${account.lastLoginAt ? formatDateTime(account.lastLoginAt) : "尚未登录"}</span>
                            </td>
                            <td>
                              <div class="account-row-actions">
                                <button class="button small ghost" data-action="edit-client-account" data-order-id="${escapeHtml(account.orderId)}">${icon("pencil", "icon-sm")}编辑</button>
                                <button class="button small ghost" data-action="reset-client-password" data-order-id="${escapeHtml(account.orderId)}">${icon("key-round", "icon-sm")}重置密码</button>
                                <button class="button small ghost" data-action="toggle-client-account" data-order-id="${escapeHtml(account.orderId)}" data-disabled="${account.disabled ? "false" : "true"}">${icon(account.disabled ? "circle-play" : "circle-pause", "icon-sm")}${account.disabled ? "启用" : "停用"}</button>
                                <button class="button small ghost danger" data-action="delete-client-account" data-order-id="${escapeHtml(account.orderId)}" data-username="${escapeHtml(account.username)}">${icon("trash-2", "icon-sm")}删除</button>
                              </div>
                            </td>
                          </tr>
                        `
                      )
                      .join("")}
                  </tbody>
                </table>
              </div>
            `
            : `<div class="empty-state" style="min-height:260px">${icon("users-round", "icon-lg")}还没有客户账号，请先开通客户项目后在这里创建。</div>`
        }
      </section>

      <section class="account-security-note">
        ${icon("shield-check", "icon-lg")}
        <div>
          <strong>权限说明</strong>
          <p>管理员可以查看账号清单、修改账号、停用权限、重置密码和删除账号。客户密码使用 scrypt 哈希保存，任何管理员都无法读取旧密码，只能生成新的临时密码。</p>
        </div>
      </section>
    </div>
  `;
}

function openClientAccountModal(orderId = "") {
  const existing = orderId
    ? clientAccounts.find((account) => account.orderId === orderId)
    : null;
  const availableProjects = clientProjects.filter(
    (project) =>
      !clientAccounts.some((account) => account.orderId === project.orderId)
  );

  if (!existing && !availableProjects.length) {
    showToast("暂无可开通账号的客户项目，请先在订单里创建客户项目空间");
    return;
  }

  openModal(`
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="client-account-modal-title" data-stop-close>
      <div class="modal-head">
        <div>
          <span class="account-admin-kicker">${icon("key-round", "icon-sm")}${existing ? "编辑客户权限" : "新增客户账号"}</span>
          <h2 id="client-account-modal-title">${existing ? escapeHtml(existing.company) : "为客户项目开通登录账号"}</h2>
          <p>${existing ? "修改账号、权限或设置新密码。" : "客户只能进入分配给他的项目空间。"}</p>
        </div>
        <button class="button icon-only ghost" data-action="close-modal" aria-label="关闭">${icon("x")}</button>
      </div>
      <form id="client-account-form" data-order-id="${escapeHtml(orderId)}">
        <div class="modal-body account-modal-body">
          ${
            existing
              ? `<input type="hidden" name="orderId" value="${escapeHtml(existing.orderId)}" />`
              : `
                <label class="field full">
                  <span>客户项目</span>
                  <select name="orderId" required>
                    ${availableProjects
                      .map(
                        (project) =>
                          `<option value="${escapeHtml(project.orderId)}">${escapeHtml(project.company)} · ${escapeHtml(project.orderId)}</option>`
                      )
                      .join("")}
                  </select>
                </label>
              `
          }
          <label class="field">
            <span>登录账号</span>
            <input name="username" value="${escapeHtml(existing?.username || "")}" autocomplete="off" placeholder="例如 client-project" required />
          </label>
          <label class="field">
            <span>${existing ? "设置新密码" : "初始密码"}</span>
            <input name="password" type="password" minlength="10" maxlength="128" autocomplete="new-password" placeholder="${existing ? "留空则保留原密码" : "留空则自动生成临时密码"}" />
          </label>
          ${
            existing
              ? `
                <label class="account-switch-field">
                  <span>
                    <strong>允许登录</strong>
                    <small>关闭后该客户现有会话立即失效</small>
                  </span>
                  <input name="enabled" type="checkbox" value="1" ${existing.disabled ? "" : "checked"} />
                </label>
              `
              : ""
          }
        </div>
        <div class="modal-foot">
          <button class="button ghost" type="button" data-action="close-modal">取消</button>
          <button class="button primary" type="submit" ${ui.accountModalBusy ? "disabled" : ""}>
            ${icon(ui.accountModalBusy ? "loader-circle" : "save", "icon-sm")}
            ${ui.accountModalBusy ? "正在保存" : existing ? "保存修改" : "创建账号"}
          </button>
        </div>
      </form>
    </div>
  `);
}

function showClientCredentials(account, temporaryPassword) {
  if (!temporaryPassword) return;
  const workspaceUrl = account.workspaceUrl || `${location.origin}/client.html`;
  openModal(`
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="credential-title" data-stop-close>
      <div class="modal-head">
        <div>
          <span class="account-admin-kicker">${icon("shield-alert", "icon-sm")}临时密码只显示一次</span>
          <h2 id="credential-title">客户登录凭证</h2>
          <p>现在复制并发给客户。关闭后系统无法再次显示明文密码。</p>
        </div>
        <button class="button icon-only ghost" data-action="close-modal" aria-label="关闭">${icon("x")}</button>
      </div>
      <div class="modal-body">
        <div class="credential-box">
          <div><span>登录地址</span><strong>${escapeHtml(workspaceUrl)}</strong></div>
          <div><span>登录账号</span><strong>${escapeHtml(account.username)}</strong></div>
          <div><span>临时密码</span><code>${escapeHtml(temporaryPassword)}</code></div>
        </div>
      </div>
      <div class="modal-foot">
        <button class="button ghost" data-action="close-modal">关闭</button>
        <button class="button primary" data-action="copy-client-credentials" data-username="${escapeHtml(account.username)}" data-password="${escapeHtml(temporaryPassword)}" data-url="${escapeHtml(workspaceUrl)}">${icon("copy", "icon-sm")}复制登录凭证</button>
      </div>
    </div>
  `);
}

async function submitClientAccountForm(form) {
  if (ui.accountModalBusy) return;
  ui.accountModalBusy = true;
  const submit = form.querySelector('button[type="submit"]');
  if (submit) submit.disabled = true;
  const data = new FormData(form);
  const existingOrderId = form.dataset.orderId;
  const orderId = String(data.get("orderId") || existingOrderId || "").trim();
  const payload = {
    orderId,
    username: String(data.get("username") || "").trim(),
    password: String(data.get("password") || ""),
    disabled:
      data.get("enabled") === null && existingOrderId
        ? true
        : data.get("enabled") !== "1" && existingOrderId
          ? true
          : false
  };
  try {
    const response = await fetch(
      existingOrderId
        ? `/api/admin/client-accounts/${encodeURIComponent(existingOrderId)}`
        : "/api/admin/client-accounts",
      {
        method: existingOrderId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      }
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "客户账号保存失败");
    await loadClientAccounts();
    ui.accountModalBusy = false;
    render();
    if (result.temporaryPassword) {
      showClientCredentials(
        { ...result.account, workspaceUrl: `${location.origin}/client.html` },
        result.temporaryPassword
      );
    } else {
      closeModal();
      showToast(existingOrderId ? "客户账号已更新" : "客户账号已创建");
    }
  } catch (error) {
    ui.accountModalBusy = false;
    showToast(error instanceof Error ? error.message : "客户账号保存失败");
    if (submit) submit.disabled = false;
  }
}

async function resetClientAccountPassword(orderId) {
  try {
    const response = await fetch(
      `/api/admin/client-accounts/${encodeURIComponent(orderId)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ generatePassword: true })
      }
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "密码重置失败");
    await loadClientAccounts();
    render();
    showClientCredentials(
      { ...result.account, workspaceUrl: `${location.origin}/client.html` },
      result.temporaryPassword
    );
  } catch (error) {
    showToast(error instanceof Error ? error.message : "密码重置失败");
  }
}

async function toggleClientAccount(orderId, disabled) {
  try {
    const response = await fetch(
      `/api/admin/client-accounts/${encodeURIComponent(orderId)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ disabled })
      }
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "权限更新失败");
    await loadClientAccounts();
    render();
    showToast(disabled ? "客户账号已停用" : "客户账号已启用");
  } catch (error) {
    showToast(error instanceof Error ? error.message : "权限更新失败");
  }
}

async function removeClientAccount(orderId, username) {
  if (!window.confirm(`确认删除客户账号「${username}」？删除后该客户会立即失去登录权限。`)) {
    return;
  }
  try {
    const response = await fetch(
      `/api/admin/client-accounts/${encodeURIComponent(orderId)}`,
      { method: "DELETE" }
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "删除失败");
    await loadClientAccounts();
    render();
    showToast("客户账号已删除");
  } catch (error) {
    showToast(error instanceof Error ? error.message : "删除失败");
  }
}

function renderFeedback() {
  const items = [...state.feedback]
    .filter((item) => item && item.id)
    .sort((a, b) => {
      const statusOrder =
        Number(a.status === "resolved") - Number(b.status === "resolved");
      if (statusOrder) return statusOrder;
      return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
    });
  const pending = items.filter((item) => item.status !== "resolved");
  const complaints = pending.filter((item) => item.kind === "complaint");
  return `
    <section class="feedback-admin-page">
      <div class="feedback-admin-summary">
        <article>
          <span>${icon("message-square-warning", "icon-sm")}待处理反馈</span>
          <strong>${pending.length}</strong>
          <small>新反馈会同时进入 AI 办公室的高优先级待办</small>
        </article>
        <article class="${complaints.length ? "attention" : ""}">
          <span>${icon("triangle-alert", "icon-sm")}待处理投诉</span>
          <strong>${complaints.length}</strong>
          <small>投诉类反馈优先显示，建议尽快给出处理结论</small>
        </article>
      </div>
      <div class="feedback-admin-list">
        ${
          items.length
            ? items
                .map(
                  (item) => `
                    <article class="feedback-admin-card ${item.kind === "complaint" ? "complaint" : ""} ${item.status === "resolved" ? "resolved" : ""}">
                      <div class="feedback-admin-card-head">
                        <div>
                          <span class="feedback-kind">${item.kind === "complaint" ? "投诉" : "建议"}</span>
                          <strong>${escapeHtml(item.company || "客户项目")}</strong>
                          <small>${escapeHtml(item.client || "客户")} · ${formatDateTime(item.createdAt)}</small>
                        </div>
                        ${
                          item.status === "resolved"
                            ? `<button class="button small ghost" data-action="reopen-feedback" data-feedback-id="${item.id}">${icon("rotate-ccw", "icon-sm")}重新打开</button>`
                            : `<button class="button small primary" data-action="resolve-feedback" data-feedback-id="${item.id}">${icon("check-check", "icon-sm")}标记已处理</button>`
                        }
                      </div>
                      <p>${escapeHtml(item.message || "")}</p>
                      <div class="feedback-admin-card-foot">
                        <span>${icon("hash", "icon-sm")}${escapeHtml(item.id)}</span>
                        <span>${item.status === "resolved" ? `已于 ${formatDateTime(item.resolvedAt)} 处理` : "等待管理员处理"}</span>
                      </div>
                    </article>
                  `
                )
                .join("")
            : `<div class="empty-state feedback-empty">${icon("inbox", "icon-lg")}还没有客户建议或投诉</div>`
        }
      </div>
    </section>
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
  const storePackage = {
    id: selectedId || "content-pack",
    name: "软件定制方案",
    kicker: "从想法到可用软件",
    description:
      "我们把产品梳理、场景功能和业务流程放在同一个方案里。从你的目标出发，先整理第一版产品方案，再完成页面、流程、权限、数据和验收，做成真正可以使用的软件。",
    deliverables: [
      "需求梳理与第一版产品方案",
      "页面、流程、角色与权限设计",
      "软件实现、内部联调与项目空间协作",
      "阶段验收与后续迭代建议"
    ]
  };
  if (selectedId && ui.storeServiceId !== selectedId) ui.storeServiceId = selectedId;
  return `
    <div class="store-shell">
      <header class="store-nav">
        <a class="store-brand" href="/" style="text-decoration:none">
          <span class="brand-mark">想</span>
          <span><strong>${escapeHtml(state.business.name)}</strong><span>心有所想，行有所成</span></span>
        </a>
        <div class="store-nav-actions">
          <a class="store-nav-link" href="#capabilities">能做什么</a>
          <a class="store-nav-link" href="#workspace">项目空间</a>
          <a class="store-nav-link" href="#process">怎么合作</a>
          <a class="store-nav-link store-login-link" href="/client.html">客户登录</a>
          <button class="button primary small" data-action="scroll-store-form">${icon("sparkles", "icon-sm")}说出想法</button>
        </div>
      </header>
      <main class="store-main">
        <section class="store-intro">
          <div class="store-intro-copy">
            <div class="store-kicker">${icon("sparkles", "icon-sm")}软件定制平台 · 心有所想，行有所成</div>
            <h1>只有你想不到，没有我们做不到。</h1>
            <p>你不需要先写一份完整需求，也不需要把自己变成技术专家。告诉所想软件你想解决什么问题，AI 产品经理会和你一起把想法拆成清晰、可执行、可验收的软件方案。</p>
            <div class="store-intro-actions">
              <button class="button primary" data-action="scroll-store-form">${icon("send")}说出你的软件想法</button>
              <a class="button ghost" href="#capabilities" style="text-decoration:none">${icon("blocks")}先看能做什么</a>
            </div>
            <div class="store-proof">
              <span class="proof-item">${icon("message-square-text", "icon-sm")}从一句想法开始梳理</span>
              <span class="proof-item">${icon("layers-3", "icon-sm")}覆盖多种软件使用场景</span>
              <span class="proof-item">${icon("folder-lock", "icon-sm")}客户项目独立空间</span>
            </div>
          </div>
          <aside class="store-brief">
            <div class="store-brief-head">
              <span>从一个目标开始</span>
              <strong>你现在想做哪一种软件？</strong>
            </div>
            <div class="store-brief-body">
              <div class="brief-row"><span>客户使用的网站、预约或报名工具</span><strong>客户产品</strong></div>
              <div class="brief-row"><span>内部登记、审批、进销存或协作系统</span><strong>业务系统</strong></div>
              <div class="brief-row"><span>数据整理、自动化、AI 应用或行业工具</span><strong>效率工具</strong></div>
              <div class="store-brief-note">还没想清楚也没关系。先把最想解决的问题说出来，AI 产品经理会继续追问。</div>
            </div>
          </aside>
        </section>
        <section class="store-section" id="capabilities">
          <div class="store-section-head">
            <h2>你想要什么软件，我们就围绕那个目标去实现</h2>
            <p>不是拿固定模板往需求里套。先从你的业务目标出发，判断第一版应该做成什么、先解决哪一段，再逐步把完整软件做出来。</p>
          </div>
          <div class="store-packages single">
            ${renderStorePackage(storePackage, true)}
          </div>
        </section>
        <section class="store-section" id="pm">
          <div class="store-section-head">
            <h2>从一句想法开始，和 AI 产品经理一起把软件真正做出来</h2>
            <p>想法简单，AI 产品经理可以直接拆页面、功能、数据和验收项；需求复杂时，会在平台内部做产品、交互、技术、测试多角色评审，再给你一份统一清楚的方案。</p>
          </div>
          <div class="fit-grid">
            <article class="fit-card">
              <span class="fit-icon">${icon("message-square-text", "icon-sm")}</span>
              <h3>先听懂你的目标</h3>
              <p>不急着报功能，先确认你想服务谁、解决什么问题、第一版最想得到什么结果。</p>
            </article>
            <article class="fit-card">
              <span class="fit-icon">${icon("workflow", "icon-sm")}</span>
              <h3>把想法变成方案</h3>
              <p>拆页面、流程、角色、数据与权限，让你看到软件最终会长成什么样。</p>
            </article>
            <article class="fit-card">
              <span class="fit-icon">${icon("users-round", "icon-sm")}</span>
              <h3>多角色联合评估</h3>
              <p>复杂需求会从产品、体验、架构、开发与测试角度一起判断，减少后期返工。</p>
            </article>
            <article class="fit-card">
              <span class="fit-icon">${icon("calendar-check-2", "icon-sm")}</span>
              <h3>有节奏地推进</h3>
              <p>需求确认后会给初步阶段安排与预计周期，让你知道当前进度和下一步要做什么。</p>
            </article>
          </div>
        </section>
        <section class="store-section" id="workspace">
          <div class="store-section-head">
            <h2>你的项目，始终在一个专属空间里向前推进</h2>
            <p>平台确认合作后，会为客户开通独立账号。登录后只需要做两件事：把需求告诉 AI 产品经理，完成后进行验收。资料、对话和阶段记录都留在自己的项目里。</p>
          </div>
          <div class="workspace-showcase">
            <div class="workspace-demo" aria-label="客户项目空间界面示意">
              <div class="workspace-demo-head">
                <span class="demo-brand"><i>想</i><b>客户项目空间</b></span>
                <span class="demo-secure">${icon("shield-check", "icon-sm")}独立项目</span>
              </div>
              <div class="workspace-demo-body">
                <div class="demo-rail">
                  <span class="demo-label">当前项目</span>
                  <strong>预约报名工具</strong>
                  <small>想法实现中</small>
                  <div class="demo-rail-line"></div>
                  <div class="demo-step active"><i>01</i><span>说清想法</span></div>
                  <div class="demo-step"><i>02</i><span>确认方案</span></div>
                  <div class="demo-step"><i>03</i><span>项目验收</span></div>
                </div>
                <div class="demo-chat">
                  <div class="demo-chat-title"><span>AI 产品经理</span><small>只服务当前项目</small></div>
                  <div class="demo-bubble assistant">先确认一下：现在报名主要通过微信群和表格，对吗？</div>
                  <div class="demo-bubble client">是的，名额和时间段经常要重复确认。</div>
                  <div class="demo-bubble assistant">第一版先做可选时段、剩余名额、报名信息和后台名单。范围确认后会同步阶段安排。</div>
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
                <div><h3>只做提需求和验收</h3><p>客户不用理解技术细节，也不用在多个群里找记录。项目空间会持续推进到可以验收。</p></div>
              </article>
              <article class="workspace-point">
                <span>02</span>
                <div><h3>AI 产品经理持续反馈</h3><p>会主动说明初步周期、阶段成果、当前进度和需要你确认的事项，不让客户干等。</p></div>
              </article>
              <article class="workspace-point">
                <span>03</span>
                <div><h3>平台组织实现</h3><p>我们不是传统外包公司，而是把需求、AI 协作、项目管理和验收放在同一个软件定制平台里。</p></div>
              </article>
              <div class="workspace-security">
                ${icon("folder-lock", "icon-sm")}
                <p>每个客户只连接自己的项目。对接 AI 不读取平台经营数据、其他客户资料或本机其他文件。</p>
              </div>
            </div>
          </div>
        </section>
        <section class="store-section" id="process">
          <div class="store-section-head">
            <h2>从想法到可用软件，路径一直很清楚</h2>
            <p>每一步都有明确产出和确认点。具体周期会随需求范围变化，AI 产品经理会先给出初步估算，再随着方案明确逐步校准。</p>
          </div>
          <div class="process-grid">
            <article class="process-step"><span>01</span><h3>说出想法</h3><p>讲清你想解决的问题、使用对象和希望达到的效果，不需要正式需求文档。</p></article>
            <article class="process-step"><span>02</span><h3>AI 产品梳理</h3><p>一起拆页面、功能、数据、权限和第一版边界，并给出初步周期与阶段计划。</p></article>
            <article class="process-step"><span>03</span><h3>进入项目空间</h3><p>确认合作后开通独立账号，继续沟通细节、上传资料和跟进实现。</p></article>
            <article class="process-step"><span>04</span><h3>确认与验收</h3><p>围绕已经确认的范围查看结果，提交验收意见，再进入后续优化或新阶段。</p></article>
          </div>
        </section>
        <section class="store-section" id="faq">
          <div class="store-section-head">
            <h2>你只需要带着想法来，剩下的我们一起想</h2>
            <p>软件可以很简单，也可以很复杂。先把真实目标说清楚，方案、技术选择和合作方式都可以在后面逐步确定。</p>
          </div>
          <div class="faq-grid">
            <details class="faq-item" open>
              <summary>只有想法，还没整理过需求怎么办？<span>${icon("plus", "icon-sm")}</span></summary>
              <p>直接说你现在怎么处理、哪里最麻烦。AI 产品经理会通过对话帮你梳理目标、使用场景、功能和优先级。</p>
            </details>
            <details class="faq-item">
              <summary>你们和普通外包公司有什么不同？<span>${icon("plus", "icon-sm")}</span></summary>
              <p>所想软件不是把需求简单转交给外包团队。平台用 AI 产品经理和统一项目管理来完成需求梳理、协作推进与验收，让软件定制过程更透明。</p>
            </details>
            <details class="faq-item">
              <summary>复杂需求也能做吗？<span>${icon("plus", "icon-sm")}</span></summary>
              <p>可以先从核心流程开始。需要多角色、复杂权限、第三方接口或多个端时，平台会做联合评估，再拆成可以分阶段实现的范围。</p>
            </details>
            <details class="faq-item">
              <summary>表格、截图和旧系统资料怎么给你？<span>${icon("plus", "icon-sm")}</span></summary>
              <p>确认合作后会开通客户项目空间，可上传 Word、Excel、PowerPoint、PDF、WPS、图片、压缩包等常见办公资料。</p>
            </details>
            <details class="faq-item">
              <summary>项目空间为什么不能自己注册？<span>${icon("plus", "icon-sm")}</span></summary>
              <p>项目空间只服务已确认合作的客户。账号由平台开通，每个账号只连接自己的项目，不会看到其他客户的资料。</p>
            </details>
          </div>
        </section>
        <section class="store-section" id="request">
          ${ui.storeSuccessId ? renderStoreSuccess() : renderStoreOrderForm(selected)}
        </section>
      </main>
      <footer class="store-footer">
        <span>${escapeHtml(state.business.name)} · 心有所想，行有所成</span>
        <span>软件定制平台 · 从想法到可用软件</span>
      </footer>
    </div>
  `;
}

function renderStorePackage(service, featured = false) {
  return `
    <article class="store-package ${featured ? "featured" : ""}">
      ${featured ? `<span class="package-badge">从核心场景开始</span>` : `<span class="package-badge">${escapeHtml(service.kicker)}</span>`}
      <h3>${escapeHtml(service.name)}</h3>
      <p>${escapeHtml(service.description)}</p>
      <div class="store-price"><strong>按需求评估</strong><span>先梳理目标与范围</span></div>
      <ul class="store-deliverables">
        ${(service.deliverables || [])
          .map((item) => `<li>${icon("check", "icon-sm")}<span>${escapeHtml(item)}</span></li>`)
          .join("")}
      </ul>
      <button class="button ${featured ? "primary" : "ghost"}" data-action="select-store-service" data-service-id="${service.id}">从这个方向开始</button>
    </article>
  `;
}

function renderStoreOrderForm(selected) {
  const activeService =
    selected ||
    state.services.find((service) => service.active) ||
    state.services[0];
  const serviceId = activeService?.id || "content-pack";
  return `
    <div class="store-order-layout">
      <div class="store-order-copy">
        <div class="store-form-kicker">${icon("sparkles", "icon-sm")}把想法说出来，先让 AI 产品经理帮你梳理</div>
        <h2>先说你想要什么结果，剩下的我们一起拆。</h2>
        <p>不需要正式需求文档，也不用先决定最终范围。哪怕只有一句话，也可以先告诉我们你想做什么软件、想解决什么问题。</p>
        <div class="contact-list">
          <div class="contact-row"><span class="contact-icon">${icon("message-square-text", "icon-sm")}</span><span><strong>一句想法也能开始</strong>AI 产品经理会继续追问，不需要一次写完整。</span></div>
          <div class="contact-row"><span class="contact-icon">${icon("scan-search", "icon-sm")}</span><span><strong>先判断可行路径</strong>从业务目标出发，拆出第一版和后续阶段。</span></div>
          <div class="contact-row"><span class="contact-icon">${icon("calendar-check-2", "icon-sm")}</span><span><strong>主动反馈周期和进度</strong>让你知道大概会做成什么样、当前走到哪里。</span></div>
          <div class="contact-row"><span class="contact-icon">${icon("folder-lock", "icon-sm")}</span><span><strong>合作后进入独立项目空间</strong>需求、对话和附件只在自己的项目里。</span></div>
        </div>
      </div>
      <div class="store-form-panel">
        <div class="store-form-head">
          <span>软件想法登记</span>
          <strong>你最想让这款软件帮你完成什么？</strong>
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
              <label for="store-service">方案类型</label>
              <select id="store-service" name="serviceId">
                <option value="${serviceId}">软件定制方案 · 从想法到可用软件</option>
              </select>
            </div>
            <div class="field">
              <label for="store-project-type">更接近哪类软件</label>
              <select id="store-project-type" name="projectType">
                <option value="客户网站或系统">客户网站或系统</option>
                <option value="预约 / 报名 / 交易">预约 / 报名 / 交易</option>
                <option value="内部管理 / 审批 / 协作">内部管理 / 审批 / 协作</option>
                <option value="数据整理 / 看板 / 自动化">数据整理 / 看板 / 自动化</option>
                <option value="AI 应用或行业工具">AI 应用或行业工具</option>
                <option value="其他软件需求">其他软件需求</option>
              </select>
            </div>
            <div class="field full">
              <label for="store-brief">你的想法</label>
              <textarea id="store-brief" name="brief" required placeholder="例如：我想做一个让客户自己预约、选时间、填资料的小程序或网站；现在都用微信和表格登记，经常重复确认。也可以只写一句你最想解决的问题。"></textarea>
              <span class="field-hint">不用写技术方案，也不用先整理得很完整。先讲清使用场景和想要的结果就够了。</span>
            </div>
            <div class="field full">
              <label for="store-budget">预算参考（可留空）</label>
              <input id="store-budget" name="budget" class="budget-input" placeholder="如果心里已有范围，可以自己填写；也可以写“等方案后再定”" />
              <span class="field-hint">我们不会一上来用套餐框住你。先把需求和方案聊清楚，再按同类软件市场情况给出更有诚意的合作方案。</span>
            </div>
            <div class="sr-only" aria-hidden="true">
              <label for="store-website">Website</label>
              <input id="store-website" name="website" tabindex="-1" autocomplete="off" />
            </div>
          </div>
          ${ui.storeError ? `<div class="form-error">${escapeHtml(ui.storeError)}</div>` : ""}
          <button class="button primary" type="submit" style="margin-top:17px" ${ui.storeSubmitting ? "disabled" : ""}>
            ${icon(ui.storeSubmitting ? "loader-circle" : "send", "icon-sm")}${ui.storeSubmitting ? "正在提交..." : "把我的想法告诉平台"}
          </button>
          <p class="field-hint" style="margin-top:9px">提交后，平台会先根据你的想法整理下一步。后续范围、周期和合作方式会在方案明确后与你确认。</p>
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
      <h3>你的想法已经进入平台</h3>
      <p>接下来会先梳理使用场景和第一版方向。如果适合继续推进，平台会与你联系，并开通独立的客户项目空间。</p>
      <button class="button ghost" data-action="new-store-request">再说一个想法</button>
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
          <h2 id="settings-modal-title">平台设置</h2>
          <p>这些信息会用于客户页、项目空间和内部记录。</p>
        </div>
        <button class="button icon-only ghost" data-action="close-modal" aria-label="关闭">${icon("x")}</button>
      </div>
      <form id="settings-form">
        <div class="modal-body">
          <div class="form-grid">
            <div class="field">
              <label for="business-name">平台名称</label>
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
    localStorage.setItem("suoxiang-state", JSON.stringify(state));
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
        : project.readyForAcceptance
          ? "已开放验收"
          : "尚未开放";
  const progressPercent = Math.max(
    0,
    Math.min(100, Math.round(Number(project.progressPercent || 0)))
  );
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
          <div><span>当前进度</span><strong>${progressPercent}%</strong></div>
          <div><span>验收状态</span><strong>${escapeHtml(acceptance)}</strong></div>
        </div>

        <section class="project-delivery-manager">
          <div class="project-delivery-copy">
            <span class="project-delivery-icon">${icon("list-checks", "icon-sm")}</span>
            <div>
              <strong>阶段验收控制</strong>
              <p>只有你确认当前阶段成果已经完成，客户端的验收按钮才会开放。</p>
              <small>${escapeHtml(project.currentStage || "需求与方案梳理")} · AI 不能自行放行验收</small>
            </div>
          </div>
          <div class="project-delivery-side">
            <div class="admin-project-progress">
              <span>交付进度</span>
              <strong>${progressPercent}%</strong>
              <div><i style="width:${progressPercent}%"></i></div>
            </div>
            <div class="project-delivery-actions">
              ${
                project.acceptanceStatus === "requested"
                  ? `<button class="button primary small" data-action="confirm-project-acceptance" data-order-id="${order.id}">${icon("badge-check", "icon-sm")}确认验收完成</button>`
                  : project.readyForAcceptance
                    ? `<button class="button ghost small" data-action="withdraw-project-delivery" data-order-id="${order.id}">${icon("pause", "icon-sm")}撤回并继续完善</button>`
                    : `<button class="button primary small" data-action="open-project-acceptance" data-order-id="${order.id}">${icon("badge-check", "icon-sm")}开放客户验收</button>`
              }
            </div>
          </div>
        </section>

        <section class="project-deliverable-uploader">
          <div>
            <strong>上传阶段成果</strong>
            <p>上传截图、录屏或交付文件后，会直接出现在客户对话中；图片和视频可内联预览。</p>
          </div>
          <form id="project-deliverable-form" data-order-id="${order.id}">
            <input name="file" type="file" accept=".png,.jpg,.jpeg,.webp,.gif,.mp4,.webm,.mov,.m4v,.ogv,.pdf,.zip" required />
            <button class="button small primary" type="submit">${icon("upload", "icon-sm")}上传并展示</button>
          </form>
        </section>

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
              <textarea name="text" rows="3" maxlength="4000" placeholder="以平台身份补充一条人工说明"></textarea>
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
              <p>AI 仅接收当前项目资料，不读取后台订单、财务、其他客户或本机其他文件。方案和验收仍由你人工确认。</p>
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
    owner: "平台"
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

function readProjectFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = String(reader.result || "");
      resolve(value.includes(",") ? value.split(",").pop() : value);
    };
    reader.onerror = () => reject(reader.error || new Error("读取文件失败"));
    reader.readAsDataURL(file);
  });
}

async function submitProjectDeliverable(form) {
  const orderId = form.dataset.orderId;
  const file = form.elements.file?.files?.[0];
  if (!file) {
    showToast("请先选择要展示的阶段成果");
    return;
  }
  if (file.size > 20 * 1024 * 1024) {
    showToast("单个成果文件不能超过 20MB");
    return;
  }
  const button = form.querySelector("button[type=submit]");
  if (button) button.disabled = true;
  try {
    const data = await readProjectFileAsBase64(file);
    const response = await fetch(
      `/api/projects/${encodeURIComponent(orderId)}/files`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: file.name,
          type: file.type || "application/octet-stream",
          data
        })
      }
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "阶段成果上传失败");
    await openProjectWorkspace(orderId, false);
    showToast("阶段成果已上传并展示到客户对话");
  } catch (error) {
    showToast(error instanceof Error ? error.message : "阶段成果上传失败");
    if (button) button.disabled = false;
  }
}

async function updateProjectDelivery(orderId, action) {
  const labels = {
    ready: "已开放客户验收",
    withdraw: "已关闭验收入口并继续完善",
    accepted: "已确认验收完成"
  };
  try {
    const response = await fetch(
      `/api/projects/${encodeURIComponent(orderId)}/delivery`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action })
      }
    );
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "项目阶段更新失败");
    if (result.order) {
      const order = state.orders.find((item) => item.id === orderId);
      if (order) Object.assign(order, result.order);
    }
    await openProjectWorkspace(orderId, false);
    showToast(labels[action] || "项目阶段已更新");
  } catch (error) {
    showToast(error instanceof Error ? error.message : "项目阶段更新失败");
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
  localStorage.setItem("suoxiang-state", JSON.stringify(state));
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
    chief: `${hottest}\n\n今天优先做三件事：确认高意向需求的范围，跟进已经约定的付款节点，最后检查客户项目空间的进展反馈。`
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
    owner: "知衡",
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
        title: `${order.company} — 跟进约定付款节点`,
        owner: "知衡",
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

function setFeedbackStatus(feedbackId, status) {
  const feedback = state.feedback.find((item) => item.id === feedbackId);
  if (!feedback) return;
  const resolved = status === "resolved";
  feedback.status = status;
  feedback.updatedAt = new Date().toISOString();
  feedback.resolvedAt = resolved ? feedback.updatedAt : null;
  const task = state.tasks.find((item) => item.feedbackId === feedbackId);
  if (task) task.done = resolved;
  queueSave();
  render();
  showToast(resolved ? "反馈已标记为处理完成" : "反馈已重新打开");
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
  showToast("平台设置已保存");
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
    showToast("需求已提交，平台会尽快确认下一步");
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
  if (action === "admin-logout") {
    logoutAdmin();
    return;
  }
  if (action === "add-client-account") {
    openClientAccountModal();
    return;
  }
  if (action === "edit-client-account") {
    openClientAccountModal(actionNode.dataset.orderId);
    return;
  }
  if (action === "reset-client-password") {
    resetClientAccountPassword(actionNode.dataset.orderId);
    return;
  }
  if (action === "toggle-client-account") {
    toggleClientAccount(
      actionNode.dataset.orderId,
      actionNode.dataset.disabled === "true"
    );
    return;
  }
  if (action === "delete-client-account") {
    removeClientAccount(actionNode.dataset.orderId, actionNode.dataset.username);
    return;
  }
  if (action === "resolve-feedback") {
    setFeedbackStatus(actionNode.dataset.feedbackId, "resolved");
    return;
  }
  if (action === "reopen-feedback") {
    setFeedbackStatus(actionNode.dataset.feedbackId, "open");
    return;
  }
  if (action === "copy-client-credentials") {
    copyText(
      `客户项目空间登录信息\n地址：${actionNode.dataset.url}\n账号：${actionNode.dataset.username}\n临时密码：${actionNode.dataset.password}\n\n请登录后妥善保管，不要转发给无关人员。`,
      "客户登录凭证已复制"
    );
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
  if (action === "open-project-acceptance") {
    updateProjectDelivery(actionNode.dataset.orderId, "ready");
    return;
  }
  if (action === "withdraw-project-delivery") {
    updateProjectDelivery(actionNode.dataset.orderId, "withdraw");
    return;
  }
  if (action === "confirm-project-acceptance") {
    updateProjectDelivery(actionNode.dataset.orderId, "accepted");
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
  if (event.target.id === "admin-login-form") {
    event.preventDefault();
    loginAdmin(event.target);
    return;
  }
  if (event.target.id === "client-account-form") {
    event.preventDefault();
    submitClientAccountForm(event.target);
    return;
  }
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
  if (event.target.id === "project-deliverable-form") {
    event.preventDefault();
    submitProjectDeliverable(event.target);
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
  if (isStoreMode) {
    await loadState();
  } else {
    await loadAdminSession();
    knownOpenFeedbackCount = state ? openFeedback().length : null;
  }
  render();
  requestAnimationFrame(scrollChatToBottom);
}

async function refreshAdminData() {
  if (
    isStoreMode ||
    !adminAuthenticated ||
    document.hidden ||
    overlayRoot.innerHTML.trim() ||
    document.activeElement?.matches("input, textarea, [contenteditable='true']")
  ) {
    return;
  }
  const previousCount = knownOpenFeedbackCount;
  try {
    await Promise.all([loadState(), loadClientAccounts()]);
    if (!state || !adminAuthenticated) return;
    const nextCount = openFeedback().length;
    knownOpenFeedbackCount = nextCount;
    if (previousCount !== null && nextCount > previousCount) {
      showToast("收到新的客户建议或投诉，请及时处理");
    }
    render();
  } catch {
    // A transient refresh failure should not interrupt the management session.
  }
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
  if (["office", "orders", "accounts", "feedback", "services", "finance"].includes(next)) {
    ui.view = next;
    render();
  }
});

init();
setInterval(refreshAdminData, 10_000);
