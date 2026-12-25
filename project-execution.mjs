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

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let value = 0xffffffff;
  for (const byte of buffer) {
    value = crcTable[(value ^ byte) & 0xff] ^ (value >>> 8);
  }
  return (value ^ 0xffffffff) >>> 0;
}

function zipDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  return {
    date:
      ((year - 1980) << 9) |
      ((date.getMonth() + 1) << 5) |
      date.getDate(),
    time:
      (date.getHours() << 11) |
      (date.getMinutes() << 5) |
      Math.floor(date.getSeconds() / 2)
  };
}

function createZipArchive(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const timestamp = zipDateTime();

  for (const entry of entries) {
    const name = Buffer.from(
      String(entry.path || "").replaceAll("\\", "/"),
      "utf8"
    );
    const data = Buffer.isBuffer(entry.data)
      ? entry.data
      : Buffer.from(String(entry.data ?? ""), "utf8");
    const checksum = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(timestamp.time, 10);
    local.writeUInt16LE(timestamp.date, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(timestamp.time, 12);
    central.writeUInt16LE(timestamp.date, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + data.length;
  }

  const centralSize = centralParts.reduce(
    (total, part) => total + part.length,
    0
  );
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, ...centralParts, end]);
}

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

export function createProjectPackageArchive({ project, html, title }) {
  const safeTitle =
    String(title || project?.serviceName || "软件成品")
      .replace(/[\\/:*?"<>|]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80) || "软件成品";
  const generatedAt = new Date().toISOString();
  const fileEntries = [
    "START-HERE.txt",
    "README.md",
    "package.json",
    "server.mjs",
    "app.manifest.json",
    "index.html",
    "tests/validate.mjs",
    "start-windows.bat",
    "start-macos.command",
    "start-linux.sh",
    ".gitignore"
  ];
  const manifest = {
    name: safeTitle,
    projectId: project?.id || "",
    generatedAt,
    entry: "index.html",
    packageType: "standalone-web-app",
    files: fileEntries
  };
  const readme = `# ${safeTitle}\n\n这是由「所想软件」客户项目空间生成的完整软件包。\n\n## 直接使用\n\n1. 双击打开 \`index.html\` 即可使用。\n2. 需要通过本地地址运行时，安装 Node.js 20 或更高版本后执行 \`npm start\`。\n3. Windows 可双击 \`start-windows.bat\`，macOS 可双击 \`start-macos.command\`，Linux 可执行 \`start-linux.sh\`。\n\n## 包内文件\n\n- \`index.html\`：可直接运行的软件入口。\n- \`server.mjs\`：零依赖本地静态服务器。\n- \`app.manifest.json\`：软件包元数据和文件清单。\n- \`tests/validate.mjs\`：基础结构检查。\n- \`START-HERE.txt\`：最短启动说明。\n\n## 数据说明\n\n软件数据保存在当前浏览器的本地存储中。更换浏览器或清理站点数据前，请先导出或备份重要资料。\n`;
  const startHere = `${safeTitle}\r\n\r\n直接打开 index.html 即可使用。\r\n需要本地地址运行时，请安装 Node.js 20+，然后双击 start-windows.bat 或执行 npm start。\r\n`;
  const packageJson = JSON.stringify(
    {
      name: `suoxiang-${String(project?.id || "app").toLowerCase()}`,
      version: "1.0.0",
      private: true,
      type: "module",
      scripts: {
        start: "node server.mjs",
        validate: "node tests/validate.mjs"
      },
      engines: {
        node: ">=20"
      }
    },
    null,
    2
  );
  const serverSource = `import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";

const root = process.cwd();
const port = Number(process.env.PORT || 3000);
const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml"
};

createServer(async (request, response) => {
  try {
    const url = new URL(request.url || "/", "http://localhost");
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith("/")) pathname += "index.html";
    const target = resolve(root, \`.\${pathname}\`);
    if (target !== root && !target.startsWith(\`\${root}\${sep}\`)) {
      response.writeHead(403);
      response.end("Forbidden");
      return;
    }
    const info = await stat(target);
    if (!info.isFile()) throw new Error("Not a file");
    response.writeHead(200, {
      "Content-Type": mime[extname(target).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-store"
    });
    response.end(await readFile(target));
  } catch {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
  }
}).listen(port, "127.0.0.1", () => {
  console.log(\`软件已启动：http://localhost:\${port}\`);
});
`;
  const validateSource = `import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
if (!/<!doctype html/i.test(html) || !/<html[\\s>]/i.test(html) || !/<body[\\s>]/i.test(html)) {
  throw new Error("index.html is incomplete");
}
console.log("package validation passed");
`;

  const archive = createZipArchive([
    { path: "START-HERE.txt", data: startHere },
    { path: "README.md", data: readme },
    { path: "package.json", data: packageJson },
    { path: "server.mjs", data: serverSource },
    { path: "app.manifest.json", data: JSON.stringify(manifest, null, 2) },
    { path: "index.html", data: html },
    { path: "tests/validate.mjs", data: validateSource },
    {
      path: "start-windows.bat",
      data: "@echo off\r\ncd /d \"%~dp0\"\r\nnode server.mjs\r\npause\r\n"
    },
    {
      path: "start-macos.command",
      data: "#!/bin/sh\ncd \"$(dirname \"$0\")\"\nnode server.mjs\n"
    },
    {
      path: "start-linux.sh",
      data: "#!/bin/sh\ncd \"$(dirname \"$0\")\"\nnode server.mjs\n"
    },
    {
      path: ".gitignore",
      data: "node_modules/\n.DS_Store\n*.log\n"
    }
  ]);
  return {
    archive,
    safeTitle,
    files: fileEntries
  };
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
