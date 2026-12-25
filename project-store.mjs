import { randomBytes, randomUUID } from "node:crypto";
import {
  mkdir,
  readFile,
  readdir,
  rename,
  stat,
  unlink,
  writeFile
} from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";

const projectIdPattern = /^[A-Za-z0-9_-]{1,80}$/;
const fileIdPattern = /^[a-f0-9]{32}$/;
const conversationIdPattern = /^conv-[A-Za-z0-9-]{8,100}$/;
const turnIdPattern = /^turn-[A-Za-z0-9-]{8,100}$/;
const conversationModes = new Set(["auto", "plan", "build"]);

const textExtensions = new Set([
  ".txt",
  ".md",
  ".markdown",
  ".csv",
  ".tsv",
  ".json",
  ".xml",
  ".yaml",
  ".yml",
  ".log",
  ".rtf",
  ".html",
  ".htm"
]);
const documentExtensions = new Set([
  ".pdf",
  ".doc",
  ".docx",
  ".docm",
  ".dot",
  ".dotx",
  ".xls",
  ".xlsx",
  ".xlsm",
  ".xlt",
  ".xltx",
  ".ppt",
  ".pptx",
  ".pptm",
  ".pps",
  ".ppsx",
  ".pot",
  ".potx",
  ".vsd",
  ".vsdx",
  ".mpp",
  ".pub",
  ".one",
  ".odt",
  ".ods",
  ".odp",
  ".pages",
  ".numbers",
  ".key",
  ".wps",
  ".et",
  ".dps",
  ".xmind",
  ".eml",
  ".msg"
]);
const mediaExtensions = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".bmp",
  ".tif",
  ".tiff",
  ".heic",
  ".heif"
]);
const videoExtensions = new Set([
  ".mp4",
  ".webm",
  ".mov",
  ".m4v",
  ".ogv"
]);
const archiveExtensions = new Set([".zip", ".rar", ".7z"]);
const allowedExtensions = new Set([
  ...textExtensions,
  ...documentExtensions,
  ...mediaExtensions,
  ...videoExtensions,
  ...archiveExtensions
]);
const maxProjectFileBytes = 20 * 1024 * 1024;

function replaceLegacyBrand(value) {
  return String(value ?? "")
    .replaceAll("有单 AI 工程师", "所想 AI 产品经理")
    .replaceAll("有单软件定制", "所想软件");
}

function migrateProjectBrand(project) {
  let changed = false;
  const migrateField = (target, key) => {
    const next = replaceLegacyBrand(target[key]);
    if (next !== String(target[key] ?? "")) {
      target[key] = next;
      changed = true;
    }
  };

  migrateField(project, "company");
  migrateField(project, "client");
  migrateField(project, "serviceName");
  for (const message of Array.isArray(project.messages) ? project.messages : []) {
    migrateField(message, "author");
    migrateField(message, "text");
  }
  return changed;
}

function createError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function newConversationId() {
  return `conv-${randomUUID()}`;
}

function cleanConversationTitle(value, fallback = "新对话") {
  const title = String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 52);
  return title || fallback;
}

function conversationTitleFromMessage(text) {
  return cleanConversationTitle(
    String(text || "")
      .replace(/\r?\n+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 34),
    "新对话"
  );
}

function migrateProjectConversations(project) {
  let changed = false;
  const now = new Date().toISOString();
  const fallbackId = newConversationId();
  const existingConversations = Array.isArray(project.conversations)
    ? project.conversations
    : [];
  const normalized = [];
  const seen = new Set();

  for (const item of existingConversations) {
    const id = String(item?.id || "");
    if (!conversationIdPattern.test(id) || seen.has(id)) continue;
    seen.add(id);
    normalized.push({
      id,
      title: cleanConversationTitle(item.title),
      createdAt: item.createdAt || project.createdAt || now,
      updatedAt: item.updatedAt || item.createdAt || project.updatedAt || now,
      responseMode: conversationModes.has(item.responseMode)
        ? item.responseMode
        : "auto"
    });
  }

  if (!normalized.length) {
    normalized.push({
      id: fallbackId,
      title: "项目初始对话",
      createdAt: project.createdAt || now,
      updatedAt: project.updatedAt || now,
      responseMode: "auto"
    });
  }
  if (normalized.length !== existingConversations.length) {
    changed = true;
  }
  if (
    !Array.isArray(project.conversations) ||
    normalized.some((item, index) => {
      const source = existingConversations[index];
      return (
        !source ||
        source.id !== item.id ||
        source.title !== item.title ||
        source.createdAt !== item.createdAt ||
        source.updatedAt !== item.updatedAt ||
        source.responseMode !== item.responseMode
      );
    })
  ) {
    changed = true;
  }
  project.conversations = normalized;

  const validIds = new Set(normalized.map((item) => item.id));
  const fallback = normalized[0].id;
  for (const message of Array.isArray(project.messages) ? project.messages : []) {
    if (!validIds.has(String(message.conversationId || ""))) {
      message.conversationId = fallback;
      changed = true;
    }
  }
  for (const event of Array.isArray(project.executionLog) ? project.executionLog : []) {
    if (!validIds.has(String(event.conversationId || ""))) {
      event.conversationId = fallback;
      changed = true;
    }
  }

  if (!validIds.has(String(project.activeConversationId || ""))) {
    project.activeConversationId = fallback;
    changed = true;
  }
  return changed;
}

export function ensureProjectConversation(project, conversationId) {
  migrateProjectConversations(project);
  const requestedId = String(conversationId || "");
  if (conversationIdPattern.test(requestedId)) {
    const found = project.conversations.find((item) => item.id === requestedId);
    if (found) return found;
  }
  const active =
    project.conversations.find((item) => item.id === project.activeConversationId) ||
    project.conversations[0];
  project.activeConversationId = active.id;
  return active;
}

export function createProjectConversation(project, { title = "新对话" } = {}) {
  migrateProjectConversations(project);
  if (project.conversations.length >= 40) {
    throw createError("最多保留 40 个 AI 对话，请先归档或删除旧对话", 400);
  }
  const now = new Date().toISOString();
  const conversation = {
    id: newConversationId(),
    title: cleanConversationTitle(title),
    createdAt: now,
    updatedAt: now,
    responseMode: "auto"
  };
  project.conversations.push(conversation);
  project.activeConversationId = conversation.id;
  return conversation;
}

export function setActiveProjectConversation(project, conversationId) {
  migrateProjectConversations(project);
  const target = project.conversations.find(
    (item) => item.id === String(conversationId || "")
  );
  if (!target) {
    throw createError("AI 对话不存在", 404);
  }
  project.activeConversationId = target.id;
  return target;
}

export function setProjectConversationMode(project, conversationId, mode) {
  const nextMode = String(mode || "").toLowerCase();
  if (!conversationModes.has(nextMode)) {
    throw createError("不支持的对话模式", 400);
  }
  const conversation = ensureProjectConversation(project, conversationId);
  conversation.responseMode = nextMode;
  return conversation;
}

export function deleteProjectConversation(project, conversationId) {
  migrateProjectConversations(project);
  const targetId = String(conversationId || "");
  if (!conversationIdPattern.test(targetId)) {
    throw createError("无效的 AI 对话编号", 400);
  }
  const target = project.conversations.find((item) => item.id === targetId);
  if (!target) throw createError("AI 对话不存在", 404);

  const wasActive = project.activeConversationId === targetId;
  project.conversations = project.conversations.filter(
    (item) => item.id !== targetId
  );
  project.messages = (project.messages || []).filter(
    (message) => message.conversationId !== targetId
  );
  project.executionLog = (project.executionLog || []).filter(
    (event) => event.conversationId !== targetId
  );

  let replacement = null;
  if (!project.conversations.length) {
    replacement = createProjectConversation(project, { title: "新对话" });
  } else if (wasActive) {
    const nextActive = [...project.conversations].sort(
      (left, right) =>
        new Date(right.updatedAt || 0).getTime() -
        new Date(left.updatedAt || 0).getTime()
    )[0];
    project.activeConversationId = nextActive.id;
  }
  return { deletedId: targetId, replacement, wasActive };
}

function clampProgress(value, fallback) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(0, Math.min(100, Math.round(numeric)));
}

function migrateProjectWorkflow(project) {
  let changed = false;
  const set = (key, value) => {
    if (project[key] === value) return;
    project[key] = value;
    changed = true;
  };

  const hadReadyFlag = typeof project.readyForAcceptance === "boolean";
  if (!hadReadyFlag) {
    project.readyForAcceptance =
      project.acceptanceStatus === "accepted" || project.status === "done";
    changed = true;
  }

  if (
    !hadReadyFlag &&
    project.acceptanceStatus === "requested" &&
    !project.readyForAcceptance
  ) {
    set("acceptanceStatus", "open");
  }

  if (
    project.preview?.available === true &&
    project.status === "review" &&
    project.acceptanceStatus === "open" &&
    (project.readyForAcceptance !== true || project.deliveryStatus === "working")
  ) {
    set("readyForAcceptance", true);
    set("deliveryStatus", "ready");
    if (Number(project.progressPercent || 0) < 96) {
      set("progressPercent", 96);
    }
  }

  if (
    project.preview?.available !== true &&
    project.acceptanceStatus === "open" &&
    project.readyForAcceptance === true
  ) {
    set("readyForAcceptance", false);
    set("deliveryStatus", "working");
    set("status", "active");
    set("currentStage", "成品文件已移除，等待重新生成");
    set(
      "progressPercent",
      Math.min(68, Math.max(0, Number(project.progressPercent || 0)))
    );
  }

  let deliveryStatus = project.deliveryStatus;
  if (!["working", "ready", "requested", "accepted"].includes(deliveryStatus)) {
    deliveryStatus =
      project.acceptanceStatus === "accepted"
        ? "accepted"
        : project.acceptanceStatus === "requested"
          ? "requested"
          : project.readyForAcceptance
            ? "ready"
            : "working";
    set("deliveryStatus", deliveryStatus);
  }

  if (!String(project.currentStage || "").trim()) {
    set(
      "currentStage",
      deliveryStatus === "accepted"
        ? "项目已完成"
        : deliveryStatus === "ready" || deliveryStatus === "requested"
          ? "等待客户验收"
          : project.status === "active"
            ? "方案与实现"
            : "需求与方案梳理"
    );
  }

  const fallbackProgress =
    deliveryStatus === "accepted"
      ? 100
      : ["ready", "requested"].includes(deliveryStatus)
        ? 100
        : project.status === "active"
          ? 68
          : project.status === "quoting"
            ? 28
            : 12;
  set("progressPercent", clampProgress(project.progressPercent, fallbackProgress));
  return changed;
}

export function assertProjectId(projectId) {
  const value = String(projectId || "");
  if (!projectIdPattern.test(value)) {
    throw createError("无效的项目编号", 400);
  }
  return value;
}

export function createProjectToken() {
  return randomBytes(32).toString("base64url");
}

export function projectRoot(projectsDir, projectId) {
  const safeId = assertProjectId(projectId);
  const root = resolve(projectsDir, safeId);
  const base = resolve(projectsDir);
  if (!root.startsWith(`${base}${sep}`)) {
    throw createError("项目路径无效", 400);
  }
  return root;
}

function projectPath(projectsDir, projectId, fileName) {
  const root = projectRoot(projectsDir, projectId);
  const target = resolve(root, fileName);
  if (!target.startsWith(`${root}${sep}`)) {
    throw createError("项目文件路径无效", 400);
  }
  return target;
}

async function writeJsonAtomic(filePath, value) {
  const tempPath = `${filePath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  await writeFile(tempPath, JSON.stringify(value, null, 2), "utf8");
  await rename(tempPath, filePath);
}

export async function createProject({
  projectsDir,
  order,
  token,
  initialState = "quoting",
  initialMessage
}) {
  const projectId = assertProjectId(order.id);
  const root = projectRoot(projectsDir, projectId);
  await mkdir(join(root, "files"), { recursive: true });

  const now = new Date().toISOString();
  const message = {
    id: randomUUID(),
    conversationId: newConversationId(),
    role: "system",
    author: "所想项目助理",
    text:
      initialMessage ||
      "项目空间已经开通。请先说明现在最想解决的一个场景，以及你已经有的资料或示例。AI 产品经理会先帮你澄清目标、范围和验收标准，再与你确认后续实现方式。",
    createdAt: now
  };
  const project = {
    id: projectId,
    orderId: order.id,
    token,
    client: order.client,
    company: order.company,
    serviceId: order.serviceId,
    serviceName: order.serviceName,
    brief: order.brief,
    status: initialState,
    acceptanceStatus: "open",
    deliveryStatus: initialState === "done" ? "ready" : "working",
    readyForAcceptance: initialState === "done",
    progressPercent: initialState === "done" ? 100 : 12,
    currentStage: initialState === "done" ? "等待客户验收" : "需求与方案梳理",
    createdAt: now,
    updatedAt: now,
    activeConversationId: "",
    conversations: [],
    messages: [message],
    files: []
  };
  project.activeConversationId = message.conversationId;
  project.conversations = [
    {
      id: message.conversationId,
      title: "项目初始对话",
      createdAt: now,
      updatedAt: now
    }
  ];

  await writeJsonAtomic(join(root, "project.json"), project);
  return project;
}

export async function loadProject(projectsDir, projectId) {
  const safeId = assertProjectId(projectId);
  const filePath = projectPath(projectsDir, safeId, "project.json");
  try {
    const project = JSON.parse(await readFile(filePath, "utf8"));
    const brandChanged = migrateProjectBrand(project);
    const workflowChanged = migrateProjectWorkflow(project);
    const conversationChanged = migrateProjectConversations(project);
    if (brandChanged || workflowChanged || conversationChanged) {
      await writeJsonAtomic(filePath, project);
    }
    return project;
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

export async function saveProject(projectsDir, project) {
  const safeId = assertProjectId(project.id);
  project.updatedAt = new Date().toISOString();
  await mkdir(projectRoot(projectsDir, safeId), { recursive: true });
  await writeJsonAtomic(projectPath(projectsDir, safeId, "project.json"), project);
  return project;
}

export async function findProjectByToken(projectsDir, state, token) {
  const value = String(token || "");
  if (value.length < 32 || value.length > 200) return null;
  const order = (state.orders || []).find((item) => item.projectToken === value);
  if (!order) return null;
  const project = await loadProject(projectsDir, order.id);
  if (!project) return null;
  return { order, project };
}

export async function appendProjectMessage(projectsDir, project, message) {
  const conversation = ensureProjectConversation(project, message.conversationId);
  const turnId = String(message.turnId || "");
  const nextMessage = {
    id: message.id || randomUUID(),
    conversationId: conversation.id,
    turnId: turnIdPattern.test(turnId) ? turnId : "",
    role: message.role,
    author: String(message.author || "").slice(0, 80),
    text: String(message.text || "").slice(0, 12_000),
    attachments: (Array.isArray(message.attachments) ? message.attachments : [])
      .map((fileId) => String(fileId || ""))
      .filter((fileId) => fileIdPattern.test(fileId))
      .slice(0, 8),
    createdAt: message.createdAt || new Date().toISOString()
  };
  project.messages ||= [];
  project.messages.push(nextMessage);
  if (project.messages.length > 500) {
    project.messages = project.messages.slice(-500);
  }
  conversation.updatedAt = nextMessage.createdAt;
  if (message.role === "client" && conversation.title === "新对话") {
    conversation.title = conversationTitleFromMessage(nextMessage.text);
  }
  await saveProject(projectsDir, project);
  return nextMessage;
}

function cleanFileName(value) {
  const raw = String(value || "附件").trim();
  if (/[\\/]/.test(raw) || raw.includes("..")) {
    throw createError("附件名称包含不安全字符", 400);
  }
  return raw
    .replace(/[<>:"|?*\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

export async function saveProjectFile(projectsDir, project, payload) {
  const originalName = cleanFileName(payload.name);
  const extension = extname(originalName).toLowerCase();
  if (!allowedExtensions.has(extension)) {
    throw createError("暂不支持这个文件类型，请上传文档、表格、图片、视频、文本或 zip", 400);
  }

  const encoded = String(payload.data || "");
  if (!encoded) throw createError("文件内容为空", 400);
  const byteLength = Buffer.byteLength(encoded, "base64");
  if (byteLength <= 0) throw createError("文件内容无效", 400);
  if (byteLength > maxProjectFileBytes) {
    throw createError("单个文件不能超过 20MB", 413);
  }

  const fileId = randomBytes(16).toString("hex");
  const diskName = `${fileId}${extension}`;
  const root = projectRoot(projectsDir, project.id);
  await mkdir(join(root, "files"), { recursive: true });
  const bytes = Buffer.from(encoded, "base64");
  await writeFile(projectPath(projectsDir, project.id, `files/${diskName}`), bytes, { flag: "wx" });

  const file = {
    id: fileId,
    name: originalName,
    diskName,
    type: String(payload.type || "application/octet-stream").slice(0, 120),
    size: byteLength,
    createdAt: new Date().toISOString()
  };
  project.files ||= [];
  project.files.push(file);
  await saveProject(projectsDir, project);
  return file;
}

export async function readProjectFile(projectsDir, project, fileId) {
  if (!fileIdPattern.test(String(fileId || ""))) {
    throw createError("无效的附件编号", 400);
  }
  const file = (project.files || []).find((item) => item.id === fileId);
  if (!file) throw createError("附件不存在", 404);
  const filePath = projectPath(projectsDir, project.id, `files/${file.diskName}`);
  const content = await readFile(filePath);
  return { file, content };
}

export async function deleteProjectFile(projectsDir, project, fileId) {
  if (!fileIdPattern.test(String(fileId || ""))) {
    throw createError("无效的附件编号", 400);
  }
  const file = (project.files || []).find((item) => item.id === fileId);
  if (!file) throw createError("附件不存在", 404);

  project.files = (project.files || []).filter((item) => item.id !== fileId);
  for (const message of project.messages || []) {
    if (!Array.isArray(message.attachments) || !message.attachments.length) {
      continue;
    }
    message.attachments = message.attachments.filter(
      (attachmentId) => attachmentId !== fileId
    );
  }
  const previewRemoved = project.preview?.fileId === fileId;
  if (previewRemoved) {
    project.preview = {
      available: false,
      conversationId: project.preview?.conversationId || "",
      updatedAt: new Date().toISOString()
    };
    if (project.acceptanceStatus !== "accepted") {
      project.readyForAcceptance = false;
      project.deliveryStatus = "working";
      project.acceptanceStatus = "open";
      project.status = "active";
      project.currentStage = "成品文件已移除，等待重新生成";
      project.progressPercent = Math.min(
        68,
        Math.max(0, Number(project.progressPercent || 0))
      );
    }
  }
  await saveProject(projectsDir, project);

  try {
    await unlink(projectPath(projectsDir, project.id, `files/${file.diskName}`));
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  return { file, previewRemoved };
}

export async function projectsSummary(projectsDir, state) {
  const projects = [];
  for (const order of state.orders || []) {
    if (!order.workspaceOpenedAt) continue;
    const project = await loadProject(projectsDir, order.id);
    if (!project) continue;
    projects.push({
      orderId: order.id,
      company: order.company,
      client: order.client,
      status: project.status,
      acceptanceStatus: project.acceptanceStatus,
      deliveryStatus: project.deliveryStatus,
      readyForAcceptance: project.readyForAcceptance,
      progressPercent: project.progressPercent,
      currentStage: project.currentStage,
      messageCount: project.messages?.length || 0,
      fileCount: project.files?.length || 0,
      updatedAt: project.updatedAt
    });
  }
  return projects;
}

export async function projectDiskUsage(projectsDir, projectId) {
  const root = projectRoot(projectsDir, projectId);
  try {
    const entries = await readdir(join(root, "files"), { withFileTypes: true });
    let total = 0;
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const info = await stat(join(root, "files", entry.name));
      total += info.size;
    }
    return total;
  } catch {
    return 0;
  }
}
