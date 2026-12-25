import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import {
  lstat,
  mkdir,
  readFile,
  realpath,
  writeFile
} from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { projectRoot, saveProject } from "./project-store.mjs";

const maxExecutionEvents = 120;
const allowedKinds = new Set(["thought", "command", "file", "verify", "system"]);
const allowedStatuses = new Set(["running", "done", "error"]);
const maxPrototypeBytes = 500_000;
const workspaceDirectoryName = "workspace";
const prototypeEntryName = "index.html";

function cleanText(value, maxLength) {
  return String(value || "").replace(/\r\n/g, "\n").trim().slice(0, maxLength);
}

function publicEvent(event) {
  return {
    id: event.id,
    conversationId: event.conversationId || "",
    turnId: event.turnId || "",
    kind: event.kind,
    label: event.label,
    detail: event.detail,
    command: event.command,
    output: event.output,
    status: event.status,
    progress: event.progress,
    createdAt: event.createdAt,
    finishedAt: event.finishedAt || "",
    durationMs: Math.max(0, Number(event.durationMs || 0))
  };
}

function isPathInside(baseDir, targetPath) {
  const base = resolve(baseDir);
  const target = resolve(targetPath);
  const relativePath = relative(base, target);
  return (
    relativePath === "" ||
    (relativePath !== ".." &&
      !relativePath.startsWith(`..${sep}`) &&
      !relativePath.includes(`..${sep}`))
  );
}

function samePath(left, right) {
  const normalize = (value) =>
    process.platform === "win32"
      ? resolve(value).toLowerCase()
      : resolve(value);
  return normalize(left) === normalize(right);
}

async function assertRegularDirectory(path, label) {
  const info = await lstat(path);
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error(`${label}不能是符号链接`);
  }
}

async function assertNoSymlinkComponents(baseDir, targetPath) {
  const base = resolve(baseDir);
  const target = resolve(targetPath);
  if (!isPathInside(base, target)) {
    throw new Error("工作区路径越过了项目目录");
  }

  let current = base;
  for (const part of relative(base, target).split(sep).filter(Boolean)) {
    current = join(current, part);
    try {
      const info = await lstat(current);
      if (info.isSymbolicLink()) {
        throw new Error("工作区路径包含符号链接");
      }
    } catch (error) {
      if (error?.code === "ENOENT") return;
      throw error;
    }
  }
}

async function workspaceRootForProject(
  projectsDir,
  projectId,
  { create = false } = {}
) {
  const projectDir = projectRoot(projectsDir, projectId);
  const workspaceDir = resolve(projectDir, workspaceDirectoryName);
  if (!isPathInside(projectDir, workspaceDir)) {
    throw new Error("工作区路径越过了当前项目");
  }

  await assertNoSymlinkComponents(projectsDir, projectDir);
  await assertRegularDirectory(projectDir, "项目目录");
  const canonicalProjectsDir = await realpath(projectsDir);
  const canonicalProjectDir = await realpath(projectDir);
  if (
    !isPathInside(canonicalProjectsDir, canonicalProjectDir) ||
    samePath(canonicalProjectsDir, canonicalProjectDir)
  ) {
    throw new Error("项目真实路径不在客户项目根目录内");
  }

  if (create) {
    await mkdir(workspaceDir, { recursive: true });
  }

  try {
    await assertNoSymlinkComponents(projectDir, workspaceDir);
    const workspaceInfo = await lstat(workspaceDir);
    if (workspaceInfo.isSymbolicLink() || !workspaceInfo.isDirectory()) {
      throw new Error("工作区不能是符号链接");
    }

    const canonicalWorkspaceDir = await realpath(workspaceDir);
    if (
      !isPathInside(canonicalProjectDir, canonicalWorkspaceDir) ||
      samePath(canonicalProjectDir, canonicalWorkspaceDir)
    ) {
      throw new Error("工作区真实路径不在当前项目内");
    }
  } catch (error) {
    if (error?.code === "ENOENT" && !create) return null;
    throw error;
  }

  return workspaceDir;
}

async function readRegularPrototype(entryPath) {
  let info;
  try {
    info = await lstat(entryPath);
  } catch (error) {
    if (error?.code === "ENOENT") return "";
    throw error;
  }
  if (info.isSymbolicLink() || !info.isFile()) {
    throw new Error("原型入口必须是普通文件");
  }
  if (info.size > maxPrototypeBytes) {
    throw new Error("原型文件超过大小限制");
  }
  return readFile(entryPath, "utf8");
}

export function publicExecutionEvent(event) {
  return publicEvent(event || {});
}

export function createProjectExecutionRecorder({
  projectsDir,
  project,
  conversationId = "",
  turnId = "",
  onEvent
}) {
  async function persist(event) {
    project.executionLog ||= [];
    if (project.executionLog.length > maxExecutionEvents) {
      project.executionLog = project.executionLog.slice(-maxExecutionEvents);
    }
    await saveProject(projectsDir, project);
    onEvent?.(publicEvent(event));
    return event;
  }

  async function start(input = {}) {
    const now = new Date().toISOString();
    const kind = allowedKinds.has(input.kind) ? input.kind : "system";
    const event = {
      id: `exec-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`,
      conversationId: String(conversationId || project.activeConversationId || ""),
      turnId: String(turnId || ""),
      kind,
      label: cleanText(input.label || "执行项目操作", 100),
      detail: cleanText(input.detail || "", 600),
      command: cleanText(input.command || "", 600),
      output: cleanText(input.output || "", 4000),
      status: "running",
      progress: Math.max(0, Math.min(100, Number(input.progress || 0))),
      createdAt: now,
      startedAt: now,
      finishedAt: "",
      durationMs: 0
    };
    project.executionLog ||= [];
    project.executionLog.push(event);
    return persist(event);
  }

  async function finish(event, patch = {}) {
    const target = (project.executionLog || []).find((item) => item.id === event?.id);
    if (!target) return publicEvent(event || {});
    const finishedAt = new Date().toISOString();
    target.status = allowedStatuses.has(patch.status) ? patch.status : "done";
    target.detail = cleanText(patch.detail ?? target.detail, 600);
    target.command = cleanText(patch.command ?? target.command, 600);
    target.output = cleanText(patch.output ?? target.output, 4000);
    if (patch.progress !== undefined) {
      target.progress = Math.max(0, Math.min(100, Number(patch.progress || 0)));
    }
    target.finishedAt = finishedAt;
    target.durationMs = Math.max(
      0,
      new Date(finishedAt).getTime() - new Date(target.startedAt).getTime()
    );
    await persist(target);
    return publicEvent(target);
  }

  async function update(event, patch = {}) {
    const target = (project.executionLog || []).find((item) => item.id === event?.id);
    if (!target) return publicEvent(event || {});
    target.detail = cleanText(patch.detail ?? target.detail, 600);
    target.command = cleanText(patch.command ?? target.command, 600);
    target.output = cleanText(patch.output ?? target.output, 4000);
    if (patch.progress !== undefined) {
      target.progress = Math.max(0, Math.min(100, Number(patch.progress || 0)));
    }
    await persist(target);
    return publicEvent(target);
  }

  async function write(input = {}) {
    const event = await start(input);
    return finish(event, {
      status: input.status || "done",
      detail: input.finishDetail || input.detail,
      output: input.finishOutput || input.output,
      progress: input.progress
    });
  }

  return { start, finish, update, write };
}

export async function ensureProjectWorkspace(projectsDir, projectId) {
  return workspaceRootForProject(projectsDir, projectId, { create: true });
}

export async function writeProjectPrototype(projectsDir, projectId, html) {
  const content = String(html || "");
  const bytes = Buffer.byteLength(content);
  if (bytes < 200 || bytes > maxPrototypeBytes) {
    throw new Error("原型文件大小不在允许范围内");
  }

  const root = await workspaceRootForProject(projectsDir, projectId, {
    create: true
  });
  const entryPath = join(root, prototypeEntryName);
  try {
    const existing = await lstat(entryPath);
    if (existing.isSymbolicLink()) {
      throw new Error("原型入口不能是符号链接");
    }
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  await writeFile(entryPath, content, "utf8");
  return {
    relativePath: `${projectId}/${workspaceDirectoryName}/${prototypeEntryName}`,
    bytes
  };
}

export async function readProjectPrototype(projectsDir, projectId) {
  const root = await workspaceRootForProject(projectsDir, projectId);
  if (!root) return "";
  return readRegularPrototype(join(root, prototypeEntryName));
}

export async function validateProjectWorkspace({
  rootDir,
  projectsDir,
  projectId,
  timeoutMs = 20_000
}) {
  const root = await workspaceRootForProject(projectsDir, projectId);
  if (!root) {
    throw new Error("项目工作区不存在");
  }
  const validator = resolve(rootDir, "tools", "validate-workspace.mjs");
  if (!isPathInside(rootDir, validator)) {
    throw new Error("校验脚本路径无效");
  }
  await assertRegularDirectory(root, "工作区");

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [validator, root], {
      cwd: root,
      shell: false,
      windowsHide: true,
      env: { NODE_ENV: "production" },
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new Error("工作区校验超时"));
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout = `${stdout}${chunk}`.slice(-4000);
    });
    child.stderr.on("data", (chunk) => {
      stderr = `${stderr}${chunk}`.slice(-4000);
    });
    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) {
        resolve({ output: stdout.trim() || "工作区校验通过" });
        return;
      }
      const error = new Error(stderr.trim() || `工作区校验失败，退出码 ${code}`);
      error.output = `${stdout}${stderr}`.trim();
      reject(error);
    });
  });
}
