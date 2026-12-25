import { lstat, readFile, realpath } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";

const workspace = resolve(String(process.argv[2] || ""));
const normalizePath = (value) =>
  process.platform === "win32" ? resolve(value).toLowerCase() : resolve(value);

if (!process.argv[2]) {
  throw new Error("缺少工作区路径");
}

const entry = join(workspace, "index.html");
const workspaceInfo = await lstat(workspace);
if (workspaceInfo.isSymbolicLink() || !workspaceInfo.isDirectory()) {
  throw new Error("工作区必须是普通目录");
}

const canonicalWorkspace = await realpath(workspace);
if (normalizePath(canonicalWorkspace) !== normalizePath(workspace)) {
  throw new Error("工作区路径包含符号链接");
}

const info = await lstat(entry);
if (info.isSymbolicLink() || !info.isFile()) {
  throw new Error("index.html 不存在");
}
const canonicalEntry = await realpath(entry);
const relativeEntry = relative(canonicalWorkspace, canonicalEntry);
if (
  relativeEntry === ".." ||
  relativeEntry.startsWith(`..${sep}`) ||
  relativeEntry.includes(`..${sep}`)
) {
  throw new Error("应用入口越过了工作区目录");
}
if (info.size < 200) {
  throw new Error("index.html 内容过少");
}
if (info.size > 500_000) {
  throw new Error("index.html 超过 500KB");
}

const html = await readFile(entry, "utf8");
if (!/<html[\s>]/i.test(html) || !/<\/html>/i.test(html)) {
  throw new Error("index.html 缺少完整 HTML 结构");
}
if (/\beval\s*\(/i.test(html)) {
  throw new Error("index.html 不允许使用 eval");
}
if (/\bnew\s+Function\s*\(/i.test(html) || /<script[^>]+src\s*=/i.test(html)) {
  throw new Error("index.html 不允许使用动态脚本或外部脚本");
}
if (
  /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*\(/i.test(html) ||
  /\b(?:sessionStorage|document\.cookie)\b/i.test(html)
) {
  throw new Error("index.html 不允许网络请求或访问平台登录态");
}
if (
  /<(?:iframe|object|embed|base)\b/i.test(html) ||
  /http-equiv\s*=\s*["']?refresh/i.test(html)
) {
  throw new Error("index.html 不允许嵌入外部页面或自动跳转");
}
if (/<(?:script|link|img|video|source)[^>]+(?:src|href)=["'](?:https?:|\/\/)/i.test(html)) {
  throw new Error("index.html 不允许加载外部资源");
}
if (/(?:src|href|srcset)=["']\s*(?:https?:|\/\/)/i.test(html)) {
  throw new Error("index.html 不允许引用外部协议资源");
}
const htmlWithoutSafeNamespaces = html
  .replaceAll("http://www.w3.org/2000/svg", "")
  .replaceAll("http://www.w3.org/1999/xlink", "")
  .replaceAll("http://www.w3.org/1999/xhtml", "");
if (/https?:\/\//i.test(htmlWithoutSafeNamespaces)) {
  throw new Error("index.html 不允许包含外部网络地址");
}

console.log(`workspace validation passed: index.html ${info.size} bytes`);
