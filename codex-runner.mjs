import { spawn } from "node:child_process";
import { access, readdir, stat } from "node:fs/promises";
import { constants } from "node:fs";
import { join, resolve } from "node:path";

const defaultTimeoutMs = Math.max(
  60_000,
  Number(process.env.CODEX_RUNNER_TIMEOUT_MS || 2 * 60_000)
);
const supportedEffortLevels = new Set([
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultra",
  "persistent"
]);
const configuredEffort = String(
  process.env.CODEX_RUNNER_EFFORT || "low"
).toLowerCase();
const runnerEffort = supportedEffortLevels.has(configuredEffort)
  ? configuredEffort
  : "low";
const executableName = process.platform === "win32" ? "codex.exe" : "codex";

function cleanText(value, maxLength = 4000) {
  return String(value || "").replace(/\r\n/g, "\n").trim().slice(0, maxLength);
}

async function isExecutable(path) {
  try {
    await access(path, constants.X_OK);
    const info = await stat(path);
    return info.isFile();
  } catch {
    return false;
  }
}

async function addCandidate(candidates, path) {
  const target = cleanText(path, 1000);
  if (!target || candidates.some((item) => resolve(item) === resolve(target))) return;
  if (await isExecutable(target)) candidates.push(target);
}

export async function findCodexCli() {
  const candidates = [];
  await addCandidate(candidates, process.env.CODEX_CLI_PATH);

  const binRoots = [];
  if (process.env.LOCALAPPDATA) {
    binRoots.push(join(process.env.LOCALAPPDATA, "OpenAI", "Codex", "bin"));
  }
  if (process.env.CODEX_HOME) {
    binRoots.push(join(process.env.CODEX_HOME, "bin"));
  }

  for (const binRoot of binRoots) {
    let entries = [];
    try {
      entries = await readdir(binRoot, { withFileTypes: true });
    } catch {
      continue;
    }

    const versioned = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const candidate = join(binRoot, entry.name, executableName);
      try {
        const info = await stat(candidate);
        if (info.isFile()) {
          versioned.push({ path: candidate, modifiedAt: info.mtimeMs });
        }
      } catch {
        // Continue scanning other installed Codex versions.
      }
    }
    versioned.sort((left, right) => right.modifiedAt - left.modifiedAt);
    for (const item of versioned) {
      await addCandidate(candidates, item.path);
    }
  }

  return candidates[0] || "";
}

function childEnvironment() {
  const allowed = [
    "PATH",
    "PATHEXT",
    "SystemRoot",
    "SYSTEMROOT",
    "WINDIR",
    "ComSpec",
    "TEMP",
    "TMP",
    "USERPROFILE",
    "HOMEDRIVE",
    "HOMEPATH",
    "APPDATA",
    "LOCALAPPDATA",
    "PROGRAMDATA",
    "PROGRAMFILES",
    "PROGRAMFILES(X86)",
    "CODEX_HOME",
    "LANG",
    "LC_ALL",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "NO_PROXY"
  ];
  const env = {};
  for (const key of allowed) {
    if (process.env[key]) env[key] = process.env[key];
  }
  env.NO_COLOR = "1";
  env.CI = "1";
  return env;
}

function commandLine(item) {
  if (typeof item?.command === "string") return cleanText(item.command, 1200);
  if (Array.isArray(item?.command)) {
    return cleanText(item.command.join(" "), 1200);
  }
  if (typeof item?.command?.command === "string") {
    return cleanText(item.command.command, 1200);
  }
  return cleanText(item?.command_line || item?.commandLine || "", 1200);
}

function commandOutput(item) {
  const values = [
    item?.aggregated_output,
    item?.aggregatedOutput,
    item?.formatted_output,
    item?.formattedOutput,
    item?.output,
    item?.stdout,
    item?.stderr
  ];
  return cleanText(values.find((value) => String(value || "").trim()) || "", 4000);
}

function changedPaths(item) {
  const source =
    item?.changes ||
    item?.changed_files ||
    item?.changedFiles ||
    item?.files ||
    [];
  if (!Array.isArray(source)) return [];
  return source
    .map((change) =>
      typeof change === "string"
        ? change
        : change?.path || change?.file || change?.filename || ""
    )
    .map((value) => cleanText(value, 500))
    .filter(Boolean);
}

function progressForEventCount(count, maximum = 84) {
  return Math.min(maximum, 18 + Math.max(0, count) * 3);
}

export async function runCodexProjectTask({
  workspaceDir,
  prompt,
  execution,
  onActivity,
  timeoutMs = defaultTimeoutMs
}) {
  const cliPath = await findCodexCli();
  if (!cliPath) {
    return {
      ok: false,
      reason: "本机没有找到可用的 Codex CLI",
      code: "codex_unavailable"
    };
  }

  const args = [
    "-a",
    "never",
    "-s",
    "workspace-write",
    "-C",
    workspaceDir,
    "-c",
    "sandbox_workspace_write.network_access=false",
    "exec",
    "--effort",
    runnerEffort,
    "--ephemeral",
    "--skip-git-repo-check",
    "--json",
    "--ignore-rules",
    "--no-read-memories",
    "--web-search",
    "disabled",
    "--color",
    "never",
    "-"
  ];

  return new Promise((resolvePromise) => {
    const child = spawn(cliPath, args, {
      cwd: workspaceDir,
      shell: false,
      windowsHide: true,
      env: childEnvironment(),
      stdio: ["pipe", "pipe", "pipe"]
    });

    let stdoutBuffer = "";
    let stderrTail = "";
    let eventQueue = Promise.resolve();
    let settled = false;
    let timedOut = false;
    let networkFailure = false;
    let networkErrorCount = 0;
    let eventCount = 0;
    let commandCount = 0;
    let finalMessage = "";
    let lastActivityAt = Date.now();
    const commandEvents = new Map();
    const startedAt = Date.now();

    const enqueue = (task) => {
      eventQueue = eventQueue
        .then(task)
        .catch((error) => {
          console.error("Codex runner event error:", error);
        });
    };

    const stopForNetworkFailure = () => {
      if (settled || networkFailure) return;
      networkFailure = true;
      enqueue(() =>
        execution?.write({
          kind: "system",
          label: "Codex 连接超时",
          detail: "本机 Codex 未能稳定连接工程师服务，系统将切换到备用生成链路。",
          status: "error",
          progress: 24
        })
      );
      child.kill();
    };

    const handleItem = (item) => {
      if (!item || typeof item !== "object") return;
      const itemId = cleanText(item.id || item.item_id || item.itemId, 200);
      const type = cleanText(item.type || item.item_type || item.itemType, 80);
      eventCount += 1;

      if (type === "command_execution") {
        const command = commandLine(item);
        const status = cleanText(item.status, 80).toLowerCase();
        const completed =
          status === "completed" ||
          status === "failed" ||
          status === "error" ||
          item.exit_code !== undefined ||
          item.exitCode !== undefined;
        const failed =
          status === "failed" ||
          status === "error" ||
          Number(item.exit_code ?? item.exitCode ?? 0) !== 0;

        if (!completed && command && itemId && !commandEvents.has(itemId)) {
          enqueue(async () => {
            const event = await execution?.start({
              kind: "command",
              label: "Codex 执行真实命令",
              detail: "命令在当前客户项目隔离工作区内执行",
              command,
              progress: progressForEventCount(commandCount + 1)
            });
            if (event) commandEvents.set(itemId, event);
          });
          return;
        }

        if (completed) {
          commandCount += 1;
          enqueue(async () => {
            const output = commandOutput(item);
            const exitCode = Number(item.exit_code ?? item.exitCode ?? 0);
            const event = commandEvents.get(itemId);
            if (event) {
              await execution?.finish(event, {
                status: failed ? "error" : "done",
                detail: failed
                  ? "Codex 命令执行失败，正在检查结果"
                  : "Codex 命令执行完成",
                output:
                  output ||
                  `exit code ${Number.isFinite(exitCode) ? exitCode : 0}`,
                progress: progressForEventCount(commandCount)
              });
            } else {
              await execution?.write({
                kind: "command",
                label: "Codex 执行真实命令",
                detail: "命令在当前客户项目隔离工作区内执行",
                command: command || "(command output received)",
                output:
                  output ||
                  `exit code ${Number.isFinite(exitCode) ? exitCode : 0}`,
                status: failed ? "error" : "done",
                progress: progressForEventCount(commandCount)
              });
            }
          });
        }
        return;
      }

      if (type === "file_change") {
        const paths = changedPaths(item);
        enqueue(() =>
          execution?.write({
            kind: "file",
            label: "Codex 修改客户项目文件",
            detail: "文件变更已记录在当前项目工作区",
            command: paths.length
              ? paths.map((path) => `write ${path}`).join("\n")
              : "write workspace",
            output: paths.join("\n") || "workspace updated",
            status: "done",
            progress: progressForEventCount(eventCount)
          })
        );
        return;
      }

      if (type === "agent_message") {
        const text = cleanText(
          item.text || item.message || item.content || item.output,
          6000
        );
        if (text) finalMessage = text;
      }
    };

    const handleJson = (payload) => {
      lastActivityAt = Date.now();
      if (payload.type === "thread.started") {
        enqueue(async () => {
          await execution?.write({
            kind: "system",
            label: "Codex 工程师会话已启动",
            detail: "真实 Codex 工程师已进入当前客户项目工作区。",
            output: cleanText(payload.thread_id, 160),
            status: "done",
            progress: 12
          });
          onActivity?.({
            id: "implementation",
            label: "Codex 工程师正在实现",
            status: "running",
            detail: "正在读取成品并执行客户本轮修改",
            progress: 22
          });
        });
        return;
      }

      if (payload.type === "turn.started") {
        enqueue(() =>
          execution?.write({
            kind: "thought",
            label: "Codex 已开始执行本轮任务",
            detail: "接下来展示的是真实命令、文件操作和可验证结果。",
            status: "done",
            progress: 16
          })
        );
        return;
      }

      if (payload.type === "item.started" || payload.type === "item.updated") {
        handleItem(payload.item);
        return;
      }

      if (payload.type === "item.completed") {
        const item = payload.item || {};
        handleItem({
          ...item,
          status:
            item.type === "command_execution"
              ? item.status || "completed"
              : item.status
        });
        return;
      }

      if (payload.type === "error") {
        const message = cleanText(payload.message, 600);
        if (/reconnect|timed?\s*out|request timeout/i.test(message)) {
          networkErrorCount += 1;
          if (networkErrorCount >= 1 && Date.now() - startedAt > 25_000) {
            stopForNetworkFailure();
          }
        }
        return;
      }

      if (payload.type === "turn.completed") return;
    };

    const consumeStdout = () => {
      let lineEnd = stdoutBuffer.indexOf("\n");
      while (lineEnd >= 0) {
        const line = stdoutBuffer.slice(0, lineEnd).replace(/\r$/, "").trim();
        stdoutBuffer = stdoutBuffer.slice(lineEnd + 1);
        if (line.startsWith("{")) {
          try {
            handleJson(JSON.parse(line));
          } catch {
            // Ignore non-protocol output; Codex also writes diagnostics to stderr.
          }
        }
        lineEnd = stdoutBuffer.indexOf("\n");
      }
    };

    const finish = async (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearInterval(heartbeatTimer);
      await eventQueue;
      resolvePromise({
        ...result,
        cliPath,
        commandCount,
        finalMessage,
        stderrTail: cleanText(stderrTail, 2000)
      });
    };

    const timer = setTimeout(() => {
      if (settled) return;
      timedOut = true;
      enqueue(() =>
        execution?.write({
          kind: "system",
          label: "Codex 执行超过安全时限",
          detail: "本轮没有把超时结果标记为完成，系统将尝试备用生成链路。",
          status: "error",
          progress: 24
        })
      );
      child.kill();
    }, timeoutMs);
    const heartbeatTimer = setInterval(() => {
      if (settled || Date.now() - lastActivityAt < 25_000) return;
      lastActivityAt = Date.now();
      enqueue(() =>
        execution?.write({
          kind: "thought",
          label: "Codex 正在生成下一步改动",
          detail:
            "模型仍在当前客户项目工作区内规划并编写文件，收到结果后会继续执行真实命令。",
          status: "done",
          progress: Math.min(
            80,
            24 + Math.floor((Date.now() - startedAt) / 30_000)
          )
        })
      );
    }, 10_000);

    child.stdout.on("data", (chunk) => {
      stdoutBuffer += chunk.toString("utf8");
      consumeStdout();
    });
    child.stderr.on("data", (chunk) => {
      stderrTail = `${stderrTail}${chunk.toString("utf8")}`.slice(-4000);
    });
    child.on("error", (error) => {
      finish({
        ok: false,
        reason: `Codex CLI 启动失败：${error.message}`,
        code: "codex_spawn_failed"
      });
    });
    child.on("close", (code, signal) => {
      if (stdoutBuffer.trim().startsWith("{")) {
        try {
          handleJson(JSON.parse(stdoutBuffer.trim()));
        } catch {
          // Preserve the process exit status when trailing output is malformed.
        }
      }
      const ok = code === 0 && !timedOut && !networkFailure;
      finish({
        ok,
        code,
        signal,
        reason: timedOut
          ? "Codex 执行超时"
          : networkFailure
            ? "Codex 工程师服务连接超时"
            : ok
              ? ""
              : `Codex 退出码 ${code ?? "unknown"}`
      });
    });

    child.stdin.on("error", () => {
      // The close handler reports the actual process failure.
    });
    child.stdin.end(String(prompt || ""));
  });
}
