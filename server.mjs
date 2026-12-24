import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  appendProjectMessage,
  assertProjectId,
  createProject,
  createProjectToken,
  loadProject,
  projectsSummary,
  readProjectFile,
  saveProject,
  saveProjectFile
} from "./project-store.mjs";
import {
  deleteClientAccount,
  ensureClientAccount,
  listClientAccounts,
  parseCookies,
  updateClientAccount
} from "./client-auth.mjs";
import {
  adminSessionCookie,
  adminSessionCookieHeader,
  authenticateAdmin,
  clearAdminSessionCookieHeader,
  createAdminSession,
  ensureAdminAccount,
  resolveAdminSession
} from "./admin-auth.mjs";
import { loadProviderEnvironment } from "./ai-provider.mjs";

const rootDir = fileURLToPath(new URL(".", import.meta.url));
const publicDir = join(rootDir, "public");
const dataDir = join(rootDir, "data");
const projectsDir = join(dataDir, "projects");
const statePath = join(dataDir, "state.json");
const clientAccountsPath = join(dataDir, "client-accounts.json");
const adminAccountPath = join(dataDir, "admin-account.json");
const adminSessionSecretPath = join(dataDir, "admin-session.secret");
const port = Number(process.env.PORT || 4173);
const defaultAiBaseUrl = "http://192.168.110.103:3425";
const defaultAiModel = "deveco/DeepSeek-V4.1-Flash-1017";
const loginRequestWindows = new Map();

await loadProviderEnvironment(rootDir);

const defaultState = {
  business: {
    name: "所想软件",
    owner: "主理人",
    paymentUrl: "",
    storeUrl: "http://localhost:4174/?store=1",
    updatedAt: new Date().toISOString()
  },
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
    {
      id: "chief",
      name: "总控",
      role: "经营调度",
      description: "拆目标、排优先级、盯风险",
      color: "#d66342",
      prompt: "你是所想软件平台的经营调度，负责拆解目标、识别卡点、安排优先级。回答必须具体、短、可执行。"
    },
    {
      id: "sales",
      name: "知衡",
      role: "方案与预算",
      description: "市场比较、范围判断与报价",
      color: "#0f7a6e",
      prompt: "你是所想软件平台的方案负责人，负责判断需求是否匹配、比较市场投入、梳理报价和设计合作路径。始终坚持人工确认报价。"
    },
    {
      id: "copy",
      name: "一稿",
      role: "内容策划",
      description: "标题、文案、脚本和方案",
      color: "#d29a26",
      prompt: "你是所想软件平台的内容策略师，擅长把产品卖点转成有转化力的中文内容。避免空话，给可直接使用的成稿。"
    },
    {
      id: "design",
      name: "界面",
      role: "落地页与视觉",
      description: "页面结构、视觉和转化",
      color: "#5a69c9",
      prompt: "你是所想软件平台的页面与视觉负责人，负责落地页结构、信息层级、转化按钮和视觉一致性。"
    },
    {
      id: "ops",
      name: "交付",
      role: "项目交付",
      description: "排期、待办和交付验收",
      color: "#69766f",
      prompt: "你是所想软件平台的项目经理，负责排期、催办、验收和风险预警。任何时间承诺都要留出人工确认步骤。"
    }
  ],
  channels: [
    {
      id: "client-room",
      name: "客户需求协作群",
      type: "客户协作群",
      description: "把客户想法、项目方案和验收记录放在同一处"
    },
    {
      id: "internal",
      name: "工作室经营群",
      type: "内部群",
      description: "只讨论项目判断、资源和内部安排"
    }
  ],
  messages: [
    {
      id: "msg-1",
      channelId: "internal",
      senderId: "chief",
      senderName: "总控",
      role: "经营调度",
      text: "所想软件平台已经就绪。先完善客户销售页和客户账号，再把真实需求引导到项目空间。",
      time: "08:45"
    }
  ],
  orders: [],
  invoices: [],
  tasks: [
    { id: "task-1", title: "检查管理员账号与客户账号权限", owner: "主理人", due: "先做", done: false, orderId: null },
    { id: "task-2", title: "完善客户销售页并检查移动端体验", owner: "主理人", due: "今天", done: false, orderId: null },
    { id: "task-3", title: "客户提交需求后由 AI 产品经理先判断可行性", owner: "知衡", due: "每单", done: false, orderId: null }
  ],
  cashSeries: [0, 0, 0, 0, 0, 0, 0],
  settings: {
    dailyTarget: 3000,
    defaultPaymentTerms: "合作方式与付款安排按确认后的项目范围约定",
    clientPortalNote: "提交后由 AI 产品经理先梳理想法，再由平台确认后续合作方式。"
  }
};

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2"
};

function migrateStoredState(raw) {
  const next = structuredClone(raw);
  let changed = false;
  const apply = (object, key, value) => {
    if (!object || object[key] === value) return;
    object[key] = value;
    changed = true;
  };

  if (next.business?.name === "有单软件定制") {
    apply(next.business, "name", "所想软件");
  }
  if (
    next.business?.storeUrl &&
    next.business.storeUrl !== "http://localhost:4174/?store=1" &&
    /tunnelmole|trycloudflare|pinggy|serveo/i.test(next.business.storeUrl)
  ) {
    apply(next.business, "storeUrl", "http://localhost:4174/?store=1");
  }

  const serviceMigrations = {
    "content-pack": ["产品想法梳理", "从一句话开始", "把模糊想法整理成产品目标、用户场景、功能优先级与第一版边界。"],
    "landing-page": ["单场景软件", "先解决一个场景", "围绕预约、报名、询价、登记或内容管理中的一个场景，做出可真实使用的软件。"],
    "launch-sprint": ["业务流程系统", "把业务跑起来", "围绕一个完整业务流程，打通客户入口、内部处理、数据记录和结果验收。"]
  };
  for (const service of Array.isArray(next.services) ? next.services : []) {
    const migration = serviceMigrations[service.id];
    if (!migration) continue;
    apply(service, "name", migration[0]);
    apply(service, "kicker", migration[1]);
    apply(service, "description", migration[2]);
    let deliverables;
    if (service.id === "content-pack") {
      deliverables = ["产品目标与场景", "核心流程草图", "第一版功能清单", "可行性判断"];
    } else if (service.id === "landing-page") {
      deliverables = ["可用的客户界面", "真实数据与权限边界", "基础后台", "上线与验收协助"];
    } else {
      deliverables = ["完整业务流程", "角色与权限设计", "数据看板或后台", "分阶段验收"];
    }
    if (JSON.stringify(service.deliverables) !== JSON.stringify(deliverables)) {
      service.deliverables = deliverables;
      changed = true;
    }
  }

  const agentMigrations = {
    chief: ["总控", "经营调度"],
    sales: ["知衡", "方案与预算"],
    copy: ["一稿", "内容策划"],
    design: ["界面", "落地页与视觉"],
    ops: ["交付", "项目交付"]
  };
  for (const agent of Array.isArray(next.agents) ? next.agents : []) {
    const migration = agentMigrations[agent.id];
    if (!migration) continue;
    apply(agent, "name", migration[0]);
    apply(agent, "role", migration[1]);
  }

  const clientRoom = (next.channels || []).find((channel) => channel.id === "client-room");
  if (clientRoom) {
    apply(clientRoom, "description", "把客户想法、项目方案和验收记录放在同一处");
  }
  const internalRoom = (next.channels || []).find((channel) => channel.id === "internal");
  if (internalRoom) {
    apply(internalRoom, "description", "只讨论项目判断、资源和内部安排");
  }

  for (const order of Array.isArray(next.orders) ? next.orders : []) {
    if (String(order.company || "").includes("有单软件定制")) {
      order.company = order.company.replaceAll("有单软件定制", "所想软件");
      changed = true;
    }
  }
  for (const task of Array.isArray(next.tasks) ? next.tasks : []) {
    if (task.owner === "有预算") apply(task, "owner", "知衡");
  }
  for (const message of Array.isArray(next.messages) ? next.messages : []) {
    if (message.senderName === "小总") apply(message, "senderName", "总控");
    if (String(message.text || "").includes("有单软件定制")) {
      message.text = message.text.replaceAll("有单软件定制", "所想软件");
      changed = true;
    }
  }

  if (next.settings?.defaultPaymentTerms === "50% 预付款锁定制作安排，余款按书面约定支付") {
    apply(next.settings, "defaultPaymentTerms", defaultState.settings.defaultPaymentTerms);
  }

  return { state: next, changed };
}

async function loadState() {
  let content;
  try {
    content = await readFile(statePath, "utf8");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
    await mkdir(dataDir, { recursive: true });
    await writeFile(statePath, JSON.stringify(defaultState, null, 2), "utf8");
    return structuredClone(defaultState);
  }

  let raw;
  try {
    raw = JSON.parse(content);
  } catch {
    const backupPath = `${statePath}.invalid-${Date.now()}.json`;
    await rename(statePath, backupPath);
    await writeFile(statePath, JSON.stringify(defaultState, null, 2), "utf8");
    console.warn(`经营数据格式损坏，已备份到 ${backupPath} 并恢复默认数据。`);
    return structuredClone(defaultState);
  }

  const migrated = migrateStoredState(raw);
  if (migrated.changed) await saveState(migrated.state);
  return migrated.state;
}

async function saveState(state) {
  await mkdir(dataDir, { recursive: true });
  const tempPath = `${statePath}.tmp`;
  await writeFile(tempPath, JSON.stringify(state, null, 2), "utf8");
  await writeFile(statePath, await readFile(tempPath, "utf8"), "utf8");
}

function sendJson(response, statusCode, payload, extraHeaders = {}) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders
  });
  response.end(JSON.stringify(payload));
}

function workspaceUrl(state) {
  const configured = String(state.business?.storeUrl || "http://localhost:4174/?store=1");
  try {
    const url = new URL(configured);
    url.pathname = "/client.html";
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return "http://localhost:4174/client.html";
  }
}

function findProjectRoute(pathname) {
  const match = pathname.match(
    /^\/api\/projects\/([^/]+)(?:\/(messages|delivery|files(?:\/([^/]+))?))?$/
  );
  if (!match) return null;
  return {
    orderId: decodeURIComponent(match[1]),
    resource: match[2] || "",
    fileId: match[3] ? decodeURIComponent(match[3]) : ""
  };
}

async function readJsonBody(request, maxLength = 1_500_000) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > maxLength) {
      throw new Error("Request body is too large");
    }
  }
  return body ? JSON.parse(body) : {};
}

function requestIsSecure(request) {
  return (
    request.socket.encrypted ||
    String(request.headers["x-forwarded-proto"] || "").split(",")[0].trim() ===
      "https"
  );
}

function isLoginRateLimited(subject, limit = 30) {
  const windowMs = 10 * 60 * 1000;
  const now = Date.now();
  const subjectHash = createHash("sha256")
    .update(String(subject || ""))
    .digest("hex")
    .slice(0, 28);
  const previous = (loginRequestWindows.get(subjectHash) || []).filter(
    (time) => now - time < windowMs
  );
  if (previous.length >= limit) {
    loginRequestWindows.set(subjectHash, previous);
    return true;
  }
  previous.push(now);
  loginRequestWindows.set(subjectHash, previous);
  return false;
}

async function resolveAdmin(request) {
  const cookies = parseCookies(request.headers.cookie);
  return resolveAdminSession({
    accountPath: adminAccountPath,
    secretPath: adminSessionSecretPath,
    sessionValue: cookies[adminSessionCookie]
  });
}

async function requireAdmin(request) {
  const admin = await resolveAdmin(request);
  if (!admin) {
    const error = new Error("管理员登录状态已失效，请重新登录");
    error.statusCode = 401;
    throw error;
  }
  return admin;
}

function businessContext(state, clientAccounts = []) {
  const activeOrders = state.orders
    .filter((order) => !["done"].includes(order.status))
    .map((order) => `${order.company}/${order.serviceName}/${order.amount}元/${order.status}/${order.due}`)
    .join("；");
  const services = state.services
    .filter((service) => service.active)
    .map((service) => `${service.name}/${service.price}元/${service.days ? `${service.days}天` : "周期另行确认"}`)
    .join("；");
  const openTasks = state.tasks
    .filter((task) => !task.done)
    .map((task) => `${task.title}（${task.owner}，${task.due}）`)
    .join("；");
  const accountText = clientAccounts.length
    ? clientAccounts
        .map(
          (account) =>
            `${account.orderId}/${account.username}/${account.disabled ? "已停用" : "已启用"}`
        )
        .join("；")
    : "暂无客户账号";
  return `业务：${state.business.name}。客户账号共 ${clientAccounts.length} 个：${accountText}。在售服务：${services}。进行中订单：${activeOrders}。未完成待办：${openTasks}。`;
}

function localReply(agentId, message, state, clientAccounts = []) {
  const active = state.orders.filter((order) => !["done", "inquiry"].includes(order.status));
  const hottest = [...state.orders]
    .filter((order) => order.status !== "done")
    .sort((a, b) => b.amount - a.amount)[0];
  const activeText = hottest
    ? `当前最值得先处理的是「${hottest.company}」的 ${hottest.serviceName}，金额 ¥${hottest.amount.toLocaleString("zh-CN")}，节点在 ${hottest.due}。`
    : "当前没有高优先级订单，可以先补案例和客户页。";
  const accountText = clientAccounts.length
    ? `当前共有 ${clientAccounts.length} 个客户账号：${clientAccounts
        .map(
          (account) =>
            `${account.username}（${account.orderId}，${account.disabled ? "停用" : "启用"}）`
        )
        .join("、")}。`
    : "当前还没有客户账号。";

  const replies = {
    sales: `${accountText}\n\n方案推进：\n1. 先确认需求边界和最终决策人；\n2. 比较同类软件的市场投入，再给客户一个更有诚意的预算；\n3. 范围确认后再约定付款与开始安排。\n\n最终报价仍需要你手动确认。`,
    copy: `我先按转化目标拆一版：\n1. 开头用「使用场景 + 具体结果」抢注意力；\n2. 中段只讲三个能被感知的卖点；\n3. 结尾给出明确下一步，不用泛泛的“欢迎咨询”。\n\n把客户产品或对应订单发我，我可以继续直接写首版文案。`,
    design: `客户页先保留四块：可信背书、可购买服务、真实案例、询盘表单。首屏不要放空泛口号，直接说明“帮什么类型的团队，在多长时间内交付什么结果”。\n\n行动建议：把最贵的套餐放在中间，并给每个套餐一个清晰的适用边界。`,
    ops: `今日排期建议：\n1. 上午先处理 ${active.length} 个进行中订单的阻塞项；\n2. 午前完成报价与催款，这两件事离现金最近；\n3. 下午集中交付，关闭即时消息干扰；\n4. 下班前只检查三个指标：已回款、待回款、明日交付。`,
    chief: `${accountText}\n\n${activeText}\n\n今天优先做三件事：核对客户账号权限、检查客户销售页表达、把真实需求引导到项目空间。后台权限、客户数据和经营数据都由你掌控。`
  };

  if (/账号|账户|客户|注册|权限/.test(message)) {
    return `${accountText}\n\n你现在可以在「客户账号」页面查看、创建、修改、停用、删除客户账号，并随时重置一次性密码。管理员登录后才有权限读取这些数据。`;
  }
  if (/报价|多少钱|成交|预算/.test(message)) return replies.sales;
  if (/文案|内容|卖点|脚本/.test(message)) return replies.copy;
  if (/页面|落地页|设计|客户页/.test(message)) return replies.design;
  if (/排期|今天|待办|交付/.test(message)) return replies.ops;
  return replies[agentId] || replies.chief;
}

async function aiReply(state, payload, clientAccounts = []) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return {
      reply: localReply(payload.agentId, payload.message, state, clientAccounts),
      mode: "local"
    };
  }

  const agent = state.agents.find((item) => item.id === payload.agentId) || state.agents[0];
  const baseUrl = (process.env.OPENAI_BASE_URL || defaultAiBaseUrl).replace(/\/$/, "");
  const model = process.env.OPENAI_MODEL || defaultAiModel;
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      temperature: 0.45,
      messages: [
        {
          role: "system",
          content: `${agent.prompt}\n\n你是中文业务助手。回答要短，优先给出下一步行动、可复制文案或风险提醒。不要声称已经替用户发送、收款或承诺档期。你可以使用当前后台提供的数据回答客户账号数量、状态和项目情况。\n\n${businessContext(state, clientAccounts)}`
        },
        { role: "user", content: payload.message }
      ]
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`AI provider error ${response.status}: ${errorText.slice(0, 240)}`);
  }

  const data = await response.json();
  return {
    reply:
      data.choices?.[0]?.message?.content?.trim() ||
      localReply(payload.agentId, payload.message, state, clientAccounts),
    mode: "provider"
  };
}

async function serveStatic(requestPath, response) {
  let pathname = decodeURIComponent(requestPath);
  if (pathname === "/") pathname = "/index.html";
  const safePath = normalize(pathname).replace(/^(\.\.[/\\])+/, "");
  const filePath = resolve(publicDir, `.${safePath.startsWith("/") ? safePath : `/${safePath}`}`);

  if (filePath !== publicDir && !filePath.startsWith(`${publicDir}${sep}`)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }

  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw new Error("Not a file");
    const content = await readFile(filePath);
    response.writeHead(200, {
      "Content-Type": mimeTypes[extname(filePath).toLowerCase()] || "application/octet-stream",
      "Cache-Control": extname(filePath) === ".html" ? "no-cache" : "public, max-age=3600"
    });
    response.end(content);
  } catch {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
  }
}

async function listAdminClientAccounts(state) {
  const accounts = await listClientAccounts(clientAccountsPath);
  return Promise.all(
    accounts.map(async (account) => {
      const order = (state.orders || []).find((item) => item.id === account.orderId);
      const project = await loadProject(projectsDir, account.orderId);
      return {
        ...account,
        company: project?.company || order?.company || "未关联项目",
        serviceName: project?.serviceName || order?.serviceName || "未关联产品",
        orderStatus: order?.status || project?.status || "unknown",
        acceptanceStatus: project?.acceptanceStatus || "open",
        deliveryStatus: project?.deliveryStatus || "working",
        readyForAcceptance: project?.readyForAcceptance === true,
        progressPercent: Number(project?.progressPercent || 0),
        workspaceUrl: workspaceUrl(state),
        projectExists: Boolean(project)
      };
    })
  );
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);

  try {
    if (url.pathname === "/api/health" && request.method === "GET") {
      sendJson(response, 200, {
        ok: true,
        aiConfigured: Boolean(process.env.OPENAI_API_KEY),
        model: process.env.OPENAI_MODEL || defaultAiModel
      });
      return;
    }

    if (url.pathname === "/api/admin/session" && request.method === "GET") {
      const admin = await resolveAdmin(request);
      if (!admin) {
        sendJson(response, 401, { error: "请先登录管理后台" });
        return;
      }
      sendJson(response, 200, { authenticated: true, account: admin });
      return;
    }

    if (url.pathname === "/api/admin/login" && request.method === "POST") {
      const payload = await readJsonBody(request);
      const remoteAddress = String(request.socket.remoteAddress || "unknown");
      if (
        isLoginRateLimited(
          `admin-login:${remoteAddress}:${String(payload.username || "").toLowerCase()}`,
          8
        )
      ) {
        sendJson(response, 429, { error: "登录尝试太频繁，请稍后再试" });
        return;
      }

      let account = null;
      try {
        account = await authenticateAdmin({
          accountPath: adminAccountPath,
          username: payload.username,
          password: payload.password
        });
      } catch {
        account = null;
      }
      if (!account) {
        sendJson(response, 401, { error: "管理员账号或密码不正确" });
        return;
      }

      const session = await createAdminSession({
        secretPath: adminSessionSecretPath,
        account
      });
      sendJson(
        response,
        200,
        { authenticated: true, account: { username: account.username } },
        {
          "Set-Cookie": adminSessionCookieHeader(
            session,
            requestIsSecure(request)
          )
        }
      );
      return;
    }

    if (url.pathname === "/api/admin/logout" && request.method === "POST") {
      sendJson(
        response,
        200,
        { ok: true },
        {
          "Set-Cookie": clearAdminSessionCookieHeader(requestIsSecure(request))
        }
      );
      return;
    }

    const protectedAdminApi =
      url.pathname.startsWith("/api/") &&
      !url.pathname.startsWith("/api/public/") &&
      !url.pathname.startsWith("/api/client/");
    if (protectedAdminApi) await requireAdmin(request);

    if (url.pathname === "/api/admin/client-accounts" && request.method === "GET") {
      const state = await loadState();
      sendJson(response, 200, {
        accounts: await listAdminClientAccounts(state),
        projects: await projectsSummary(projectsDir, state)
      });
      return;
    }

    if (url.pathname === "/api/admin/client-accounts" && request.method === "POST") {
      const payload = await readJsonBody(request);
      const orderId = assertProjectId(payload.orderId);
      const project = await loadProject(projectsDir, orderId);
      if (!project) {
        sendJson(response, 404, { error: "项目空间尚未开通，请先创建客户项目" });
        return;
      }
      const result = await ensureClientAccount({
        accountsPath: clientAccountsPath,
        orderId,
        username: String(payload.username || "").trim() || undefined,
        password: String(payload.password || "") || undefined,
        forcePasswordReset: Boolean(payload.generatePassword)
      });
      sendJson(response, 201, {
        ok: true,
        account: result.account,
        temporaryPassword: result.temporaryPassword
      });
      return;
    }

    const adminAccountRoute = url.pathname.match(
      /^\/api\/admin\/client-accounts\/([^/]+)$/
    );
    if (adminAccountRoute && request.method === "PATCH") {
      const orderId = assertProjectId(decodeURIComponent(adminAccountRoute[1]));
      const payload = await readJsonBody(request);
      const result = await updateClientAccount({
        accountsPath: clientAccountsPath,
        orderId,
        username: String(payload.username || "").trim() || undefined,
        password: String(payload.password || "") || undefined,
        disabled:
          payload.disabled === undefined ? undefined : Boolean(payload.disabled),
        forcePasswordReset: Boolean(payload.generatePassword)
      });
      sendJson(response, 200, {
        ok: true,
        account: result.account,
        temporaryPassword: result.temporaryPassword
      });
      return;
    }

    if (adminAccountRoute && request.method === "DELETE") {
      const orderId = assertProjectId(decodeURIComponent(adminAccountRoute[1]));
      const deleted = await deleteClientAccount(clientAccountsPath, orderId);
      if (!deleted) {
        sendJson(response, 404, { error: "客户账号不存在" });
        return;
      }
      sendJson(response, 200, { ok: true });
      return;
    }

    if (url.pathname === "/api/state" && request.method === "GET") {
      sendJson(response, 200, await loadState());
      return;
    }

    if (url.pathname === "/api/state" && request.method === "PUT") {
      const nextState = await readJsonBody(request);
      nextState.business ||= defaultState.business;
      nextState.business.updatedAt = new Date().toISOString();
      await saveState(nextState);
      sendJson(response, 200, { ok: true });
      return;
    }

    if (url.pathname === "/api/chat" && request.method === "POST") {
      const payload = await readJsonBody(request);
      const state = await loadState();
      sendJson(
        response,
        200,
        await aiReply(state, payload, await listClientAccounts(clientAccountsPath))
      );
      return;
    }

    if (url.pathname === "/api/projects" && request.method === "GET") {
      const state = await loadState();
      const projects = await projectsSummary(projectsDir, state);
      sendJson(response, 200, { projects });
      return;
    }

    if (url.pathname === "/api/projects/open" && request.method === "POST") {
      const payload = await readJsonBody(request);
      const orderId = assertProjectId(payload.orderId);
      const state = await loadState();
      const order = (state.orders || []).find((item) => item.id === orderId);
      if (!order) {
        sendJson(response, 404, { error: "订单不存在" });
        return;
      }

      let project = await loadProject(projectsDir, orderId);
      const token = order.projectToken || project?.token || createProjectToken();
      if (!project) {
        project = await createProject({
          projectsDir,
          order,
          token,
          initialState: order.status === "done" ? "done" : "quoting"
        });
      } else if (project.token !== token) {
        project.token = token;
        await saveProject(projectsDir, project);
      }

      const credentials = await ensureClientAccount({
        accountsPath: clientAccountsPath,
        orderId: order.id
      });
      order.projectToken = token;
      order.workspaceUrl = workspaceUrl(state);
      order.workspaceOpenedAt ||= new Date().toISOString();
      if (order.status === "inquiry") order.status = "quoting";
      await saveState(state);

      const { token: _token, ...safeProject } = project;
      sendJson(response, 200, {
        ok: true,
        project: safeProject,
        workspaceUrl: order.workspaceUrl,
        account: credentials.account,
        temporaryPassword: credentials.temporaryPassword,
        orderPatch: {
          status: order.status,
          workspaceUrl: order.workspaceUrl,
          workspaceOpenedAt: order.workspaceOpenedAt
        }
      });
      return;
    }

    const accountRoute = url.pathname.match(/^\/api\/projects\/([^/]+)\/account$/);
    if (accountRoute && request.method === "POST") {
      const orderId = assertProjectId(decodeURIComponent(accountRoute[1]));
      const state = await loadState();
      const order = (state.orders || []).find((item) => item.id === orderId);
      if (!order) {
        sendJson(response, 404, { error: "订单不存在" });
        return;
      }
      const project = await loadProject(projectsDir, order.id);
      if (!project) {
        sendJson(response, 404, { error: "项目空间尚未开通" });
        return;
      }

      const payload = await readJsonBody(request);
      const username = String(payload.username || "").trim();
      const password = String(payload.password || "");
      const credentials = await ensureClientAccount({
        accountsPath: clientAccountsPath,
        orderId: order.id,
        username: username || undefined,
        password: password || undefined,
        forcePasswordReset: Boolean(payload.generatePassword)
      });
      order.workspaceUrl = workspaceUrl(state);
      await saveState(state);
      sendJson(response, 200, {
        ok: true,
        account: credentials.account,
        temporaryPassword: credentials.temporaryPassword,
        workspaceUrl: order.workspaceUrl
      });
      return;
    }

    const projectRoute = findProjectRoute(url.pathname);
    if (projectRoute) {
      const state = await loadState();
      const order = (state.orders || []).find((item) => item.id === projectRoute.orderId);
      if (!order) {
        sendJson(response, 404, { error: "订单不存在" });
        return;
      }
      const project = await loadProject(projectsDir, order.id);
      if (!project) {
        sendJson(response, 404, { error: "项目空间尚未开通" });
        return;
      }

      if (!projectRoute.resource && request.method === "GET") {
        const credentials = await ensureClientAccount({
          accountsPath: clientAccountsPath,
          orderId: order.id
        });
        order.workspaceUrl = workspaceUrl(state);
        await saveState(state);
        const { token: _token, ...safeProject } = project;
        sendJson(response, 200, {
          project: safeProject,
          order,
          workspaceUrl: order.workspaceUrl,
          account: credentials.account,
          temporaryPassword: credentials.temporaryPassword
        });
        return;
      }

      if (projectRoute.resource === "messages" && request.method === "POST") {
        const payload = await readJsonBody(request);
        const text = String(payload.text || "").trim();
        if (!text) {
          sendJson(response, 400, { error: "消息不能为空" });
          return;
        }
        if (text.length > 4000) {
          sendJson(response, 400, { error: "消息不能超过 4000 字" });
          return;
        }
        const message = await appendProjectMessage(projectsDir, project, {
          role: "owner",
          author: state.business?.owner || "主理人",
          text
        });
        sendJson(response, 201, { ok: true, message });
        return;
      }

      if (projectRoute.resource === "delivery" && request.method === "PATCH") {
        const payload = await readJsonBody(request);
        const action = String(payload.action || "").trim();

        if (action === "ready") {
          project.readyForAcceptance = true;
          project.deliveryStatus = "ready";
          project.acceptanceStatus = "open";
          project.progressPercent = 100;
          project.currentStage = "阶段成果已提交，等待客户验收";
          project.status = "active";
          order.status = "active";
          await appendProjectMessage(projectsDir, project, {
            role: "system",
            author: "所想项目助理",
            text: "本阶段成果已经提交到项目空间，客户现在可以查看并申请验收。"
          });
        } else if (action === "withdraw") {
          if (project.acceptanceStatus === "requested") {
            sendJson(response, 409, {
              error: "客户已经提交验收申请，请先处理本次申请"
            });
            return;
          }
          project.readyForAcceptance = false;
          project.deliveryStatus = "working";
          project.acceptanceStatus = "open";
          project.progressPercent = Math.min(
            95,
            Math.max(0, Number(payload.progressPercent || project.progressPercent || 72))
          );
          project.currentStage =
            String(payload.currentStage || "").trim() || "继续完善阶段成果";
          project.status = "active";
          order.status = "active";
          await appendProjectMessage(projectsDir, project, {
            role: "system",
            author: "所想项目助理",
            text: "平台正在继续完善本阶段成果，验收入口暂时关闭。"
          });
        } else if (action === "accepted") {
          if (
            project.acceptanceStatus !== "requested" ||
            project.readyForAcceptance !== true
          ) {
            sendJson(response, 409, {
              error: "客户尚未提交可处理的验收申请"
            });
            return;
          }
          project.acceptanceStatus = "accepted";
          project.deliveryStatus = "accepted";
          project.progressPercent = 100;
          project.currentStage = "项目已完成";
          project.status = "done";
          order.status = "done";
          await appendProjectMessage(projectsDir, project, {
            role: "system",
            author: "所想项目助理",
            text: "平台已确认本阶段验收完成，项目记录已归档。"
          });
        } else {
          const progress = Number(payload.progressPercent);
          if (Number.isFinite(progress)) {
            project.progressPercent = Math.max(
              0,
              Math.min(project.readyForAcceptance ? 100 : 95, Math.round(progress))
            );
          }
          if (payload.currentStage) {
            project.currentStage = String(payload.currentStage).trim().slice(0, 80);
          }
          await saveProject(projectsDir, project);
        }

        await saveState(state);
        const { token: _token, ...safeProject } = project;
        sendJson(response, 200, { ok: true, project: safeProject, order });
        return;
      }

      if (projectRoute.resource === "files" && request.method === "POST") {
        const payload = await readJsonBody(request, 30_000_000);
        const file = await saveProjectFile(projectsDir, project, payload);
        await appendProjectMessage(projectsDir, project, {
          role: "assistant",
          author: "所想项目成果",
          text: `本阶段成果已经更新：${file.name}`,
          attachments: [file.id]
        });
        const { token: _token, ...safeProject } = project;
        sendJson(response, 201, { ok: true, file, project: safeProject });
        return;
      }

      if (projectRoute.resource.startsWith("files/") && request.method === "GET") {
        const { file, content } = await readProjectFile(projectsDir, project, projectRoute.fileId);
        const encodedName = encodeURIComponent(file.name);
        response.writeHead(200, {
          "Content-Type": "application/octet-stream",
          "Content-Length": content.length,
          "Content-Disposition": `attachment; filename*=UTF-8''${encodedName}`,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff"
        });
        response.end(content);
        return;
      }
    }

    if (request.method === "GET") {
      await serveStatic(url.pathname, response);
      return;
    }

    response.writeHead(405);
    response.end("Method not allowed");
  } catch (error) {
    console.error(error);
    sendJson(response, Number(error?.statusCode || 500), {
      error: error instanceof Error ? error.message : "Unknown server error"
    });
  }
});

async function startServer() {
  const admin = await ensureAdminAccount({
    accountPath: adminAccountPath,
    username: process.env.ADMIN_USERNAME || "admin",
    password: process.env.ADMIN_PASSWORD
  });
  if (admin.temporaryPassword) {
    console.log("首次管理员账号已创建。本次启动使用 ADMIN_PASSWORD 作为初始密码。");
  }

  server.listen(port, "127.0.0.1", () => {
    console.log(`所想软件后台已启动：http://localhost:${port}`);
    console.log(`真实 AI：${process.env.OPENAI_API_KEY ? "已配置" : "未配置，当前使用本地业务助手"}`);
  });
}

startServer().catch((error) => {
  console.error(
    `管理后台启动失败：${error instanceof Error ? error.message : "未知错误"}`
  );
  console.error("首次启动请设置 ADMIN_USERNAME 和至少 10 位的 ADMIN_PASSWORD。");
  process.exitCode = 1;
});
