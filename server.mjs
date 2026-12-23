import { createServer } from "node:http";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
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
  saveProject
} from "./project-store.mjs";
import { ensureClientAccount } from "./client-auth.mjs";

const rootDir = fileURLToPath(new URL(".", import.meta.url));
const publicDir = join(rootDir, "public");
const dataDir = join(rootDir, "data");
const projectsDir = join(dataDir, "projects");
const statePath = join(dataDir, "state.json");
const clientAccountsPath = join(dataDir, "client-accounts.json");
const port = Number(process.env.PORT || 4173);
const defaultAiBaseUrl = "http://192.168.110.103:3425";
const defaultAiModel = "deveco/DeepSeek-V4.1-Flash-1017";

const defaultState = {
  business: {
    name: "有单软件定制",
    owner: "主理人",
    paymentUrl: "",
    storeUrl: "http://localhost:4174/?store=1",
    updatedAt: new Date().toISOString()
  },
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
    {
      id: "chief",
      name: "小总",
      role: "经营调度",
      description: "拆目标、排优先级、盯风险",
      color: "#d66342",
      prompt: "你是 AI 工作室的经营调度，负责拆解目标、识别卡点、安排优先级。回答必须具体、短、可执行。"
    },
    {
      id: "sales",
      name: "有预算",
      role: "商务报价",
      description: "询价判断、报价与跟进",
      color: "#0f7a6e",
      prompt: "你是 AI 工作室的商务负责人，负责判断询价是否匹配、写报价、催款和设计成交路径。始终坚持人工确认报价。"
    },
    {
      id: "copy",
      name: "一稿过",
      role: "内容策划",
      description: "标题、文案、脚本和方案",
      color: "#d29a26",
      prompt: "你是 AI 工作室的内容策略师，擅长把产品卖点转成有转化力的中文内容。避免空话，给可直接使用的成稿。"
    },
    {
      id: "design",
      name: "门面担当",
      role: "落地页与视觉",
      description: "页面结构、视觉和转化",
      color: "#5a69c9",
      prompt: "你是 AI 工作室的页面与视觉负责人，负责落地页结构、信息层级、转化按钮和视觉一致性。"
    },
    {
      id: "ops",
      name: "按点交",
      role: "项目交付",
      description: "排期、待办和交付验收",
      color: "#69766f",
      prompt: "你是 AI 工作室的项目经理，负责排期、催办、验收和风险预警。任何时间承诺都要留出人工确认步骤。"
    }
  ],
  channels: [
    {
      id: "client-room",
      name: "客户需求协作群",
      type: "客户协作群",
      description: "把真实客户需求、报价和交付边界放在同一处"
    },
    {
      id: "internal",
      name: "工作室经营群",
      type: "内部群",
      description: "只讨论询价、报价和内部安排"
    }
  ],
  messages: [
    {
      id: "msg-1",
      channelId: "internal",
      senderId: "chief",
      senderName: "小总",
      role: "经营调度",
      text: "工作室已经就绪。先确认真实收款方式，再把客户询价页发出去；第一单优先接范围清楚、预算匹配的客户。",
      time: "08:45"
    }
  ],
  orders: [],
  invoices: [],
  tasks: [
    { id: "task-1", title: "填写真实收款方式或收款链接", owner: "主理人", due: "先做", done: false, orderId: null },
    { id: "task-2", title: "把客户询价页发到已有客户和商家群", owner: "主理人", due: "今天", done: false, orderId: null },
    { id: "task-3", title: "收到询价后先判断是否接单，不直接承诺时间", owner: "有预算", due: "每单", done: false, orderId: null }
  ],
  cashSeries: [0, 0, 0, 0, 0, 0, 0],
  settings: {
    dailyTarget: 3000,
    defaultPaymentTerms: "50% 预付款锁定档期，交付前结清尾款",
    clientPortalNote: "提交后会人工查看并回复。范围、报价和开始安排以书面确认为准。"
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

async function loadState() {
  try {
    return JSON.parse(await readFile(statePath, "utf8"));
  } catch {
    await mkdir(dataDir, { recursive: true });
    await writeFile(statePath, JSON.stringify(defaultState, null, 2), "utf8");
    return structuredClone(defaultState);
  }
}

async function saveState(state) {
  await mkdir(dataDir, { recursive: true });
  const tempPath = `${statePath}.tmp`;
  await writeFile(tempPath, JSON.stringify(state, null, 2), "utf8");
  await writeFile(statePath, await readFile(tempPath, "utf8"), "utf8");
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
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
  const match = pathname.match(/^\/api\/projects\/([^/]+)(?:\/(messages|files\/([^/]+)))?$/);
  if (!match) return null;
  return {
    orderId: decodeURIComponent(match[1]),
    resource: match[2] || "",
    fileId: match[3] ? decodeURIComponent(match[3]) : ""
  };
}

async function readJsonBody(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 1_500_000) {
      throw new Error("Request body is too large");
    }
  }
  return body ? JSON.parse(body) : {};
}

function businessContext(state) {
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
  return `业务：${state.business.name}。在售服务：${services}。进行中订单：${activeOrders}。未完成待办：${openTasks}。`;
}

function localReply(agentId, message, state) {
  const active = state.orders.filter((order) => !["done", "inquiry"].includes(order.status));
  const hottest = [...state.orders]
    .filter((order) => order.status !== "done")
    .sort((a, b) => b.amount - a.amount)[0];
  const activeText = hottest
    ? `当前最值得先处理的是「${hottest.company}」的 ${hottest.serviceName}，金额 ¥${hottest.amount.toLocaleString("zh-CN")}，节点在 ${hottest.due}。`
    : "当前没有高优先级订单，可以先补案例和客户页。";

  const replies = {
    sales: `${activeText}\n\n成交动作：\n1. 先确认预算上限和最终决策人；\n2. 用套餐边界锁定交付范围，避免免费加需求；\n3. 发出「50% 预付款锁定档期」的书面确认。\n\n报价承诺前仍需要你手动确认。`,
    copy: `我先按转化目标拆一版：\n1. 开头用「使用场景 + 具体结果」抢注意力；\n2. 中段只讲三个能被感知的卖点；\n3. 结尾给出明确下一步，不用泛泛的“欢迎咨询”。\n\n把客户产品或对应订单发我，我可以继续直接写首版文案。`,
    design: `客户页先保留四块：可信背书、可购买服务、真实案例、询盘表单。首屏不要放空泛口号，直接说明“帮什么类型的团队，在多长时间内交付什么结果”。\n\n行动建议：把最贵的套餐放在中间，并给每个套餐一个清晰的适用边界。`,
    ops: `今日排期建议：\n1. 上午先处理 ${active.length} 个进行中订单的阻塞项；\n2. 午前完成报价与催款，这两件事离现金最近；\n3. 下午集中交付，关闭即时消息干扰；\n4. 下班前只检查三个指标：已回款、待回款、明日交付。`,
    chief: `${activeText}\n\n今天优先做离现金最近的三件事：先发高意向报价，再催已交付项目的尾款，最后补能提高转化的客户页案例。不要先做不影响成交的装饰性工作。`
  };

  if (/报价|多少钱|成交|预算/.test(message)) return replies.sales;
  if (/文案|内容|卖点|脚本/.test(message)) return replies.copy;
  if (/页面|落地页|设计|客户页/.test(message)) return replies.design;
  if (/排期|今天|待办|交付/.test(message)) return replies.ops;
  return replies[agentId] || replies.chief;
}

async function aiReply(state, payload) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return {
      reply: localReply(payload.agentId, payload.message, state),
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
          content: `${agent.prompt}\n\n你是中文业务助手。回答要短，优先给出下一步行动、可复制文案或风险提醒。不要声称已经替用户发送、收款或承诺档期。\n\n${businessContext(state)}`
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
    reply: data.choices?.[0]?.message?.content?.trim() || localReply(payload.agentId, payload.message, state),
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
      sendJson(response, 200, await aiReply(state, payload));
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
    sendJson(response, 500, {
      error: error instanceof Error ? error.message : "Unknown server error"
    });
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`有单软件定制后台已启动：http://localhost:${port}`);
  console.log(`真实 AI：${process.env.OPENAI_API_KEY ? "已配置" : "未配置，当前使用本地业务助手"}`);
});
