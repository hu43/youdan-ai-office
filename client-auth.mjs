import {
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual
} from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const usernamePattern = /^[a-z0-9][a-z0-9._-]{3,39}$/;
const passwordMinimumLength = 10;
const passwordMaximumLength = 128;
const sessionLifetimeMs = 7 * 24 * 60 * 60 * 1000;
const previewTokenLifetimeMs = 30 * 60 * 1000;

export const clientSessionCookie = "suoxiang_client_session";

function authError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function safeEqualHex(left, right) {
  const leftBuffer = Buffer.from(String(left || ""), "hex");
  const rightBuffer = Buffer.from(String(right || ""), "hex");
  return (
    leftBuffer.length === rightBuffer.length &&
    leftBuffer.length > 0 &&
    timingSafeEqual(leftBuffer, rightBuffer)
  );
}

async function writeJsonAtomic(filePath, value) {
  await mkdir(dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${randomBytes(5).toString("hex")}.tmp`;
  await writeFile(tempPath, JSON.stringify(value, null, 2), "utf8");
  await rename(tempPath, filePath);
}

async function loadAccounts(accountsPath) {
  try {
    const parsed = JSON.parse(await readFile(accountsPath, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
}

async function saveAccounts(accountsPath, accounts) {
  await writeJsonAtomic(accountsPath, accounts);
}

export function normalizeUsername(value) {
  const username = String(value || "").trim().toLowerCase();
  if (!usernamePattern.test(username)) {
    throw authError("账号需为 4-40 位英文、数字、点、横线或下划线，并以英文或数字开头");
  }
  return username;
}

function validatePassword(value) {
  const password = String(value || "");
  if (password.length < passwordMinimumLength) {
    throw authError(`密码至少需要 ${passwordMinimumLength} 位`);
  }
  if (password.length > passwordMaximumLength) {
    throw authError(`密码不能超过 ${passwordMaximumLength} 位`);
  }
  return password;
}

function createPasswordRecord(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return { salt, hash };
}

function verifyPassword(password, account) {
  const candidate = scryptSync(
    String(password || ""),
    String(account.passwordSalt || ""),
    64
  ).toString("hex");
  return safeEqualHex(candidate, account.passwordHash);
}

export function createTemporaryPassword() {
  return `Sx-${randomBytes(8).toString("base64url")}`;
}

function suggestedUsername(orderId) {
  const suffix = String(orderId || "")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 34);
  const base = suffix || randomBytes(4).toString("hex");
  return normalizeUsername(base.startsWith("yd-") ? base : `yd-${base}`);
}

function publicAccount(account) {
  if (!account) return null;
  return {
    orderId: account.orderId,
    username: account.username,
    disabled: Boolean(account.disabled),
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
    lastLoginAt: account.lastLoginAt || null
  };
}

function assertUsernameAvailable(accounts, username, orderId) {
  const conflict = accounts.find(
    (account) =>
      account.orderId !== orderId &&
      String(account.username || "").toLowerCase() === username
  );
  if (conflict) throw authError("这个登录账号已被其他项目使用");
}

export async function getClientAccount(accountsPath, orderId) {
  const accounts = await loadAccounts(accountsPath);
  return accounts.find((account) => account.orderId === orderId) || null;
}

export async function listClientAccounts(accountsPath) {
  return (await loadAccounts(accountsPath)).map(publicAccount);
}

export async function ensureClientAccount({
  accountsPath,
  orderId,
  username,
  password,
  forcePasswordReset = false
}) {
  const accounts = await loadAccounts(accountsPath);
  const now = new Date().toISOString();
  let account = accounts.find((item) => item.orderId === orderId);
  let temporaryPassword = "";
  let created = false;

  if (!account) {
    const requestedUsername = username
      ? normalizeUsername(username)
      : suggestedUsername(orderId);
    let nextUsername = requestedUsername;
    if (
      accounts.some(
        (item) => String(item.username || "").toLowerCase() === nextUsername
      )
    ) {
      if (username) throw authError("这个登录账号已被其他项目使用");
      nextUsername = `${requestedUsername.slice(0, 31)}-${randomBytes(2).toString("hex")}`;
    }
    assertUsernameAvailable(accounts, nextUsername, orderId);

    temporaryPassword = password ? validatePassword(password) : createTemporaryPassword();
    const passwordRecord = createPasswordRecord(temporaryPassword);
    account = {
      orderId,
      username: nextUsername,
      passwordSalt: passwordRecord.salt,
      passwordHash: passwordRecord.hash,
      sessionVersion: 1,
      disabled: false,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: null
    };
    accounts.push(account);
    created = true;
  } else if (username || password || forcePasswordReset) {
    const nextUsername = username
      ? normalizeUsername(username)
      : account.username;
    assertUsernameAvailable(accounts, nextUsername, orderId);
    if (nextUsername !== account.username) {
      account.username = nextUsername;
      account.sessionVersion = Number(account.sessionVersion || 0) + 1;
    }
    if (password || forcePasswordReset) {
      temporaryPassword = password
        ? validatePassword(password)
        : createTemporaryPassword();
      const passwordRecord = createPasswordRecord(temporaryPassword);
      account.passwordSalt = passwordRecord.salt;
      account.passwordHash = passwordRecord.hash;
      account.sessionVersion = Number(account.sessionVersion || 0) + 1;
    }
    account.updatedAt = now;
  }

  if (created || username || password || forcePasswordReset) {
    await saveAccounts(accountsPath, accounts);
  }

  return {
    account: publicAccount(account),
    temporaryPassword,
    created
  };
}

export async function setClientPassword({
  accountsPath,
  orderId,
  password
}) {
  return ensureClientAccount({
    accountsPath,
    orderId,
    password,
    forcePasswordReset: !password
  });
}

export async function updateClientAccount({
  accountsPath,
  orderId,
  username,
  password,
  disabled,
  forcePasswordReset = false
}) {
  const accounts = await loadAccounts(accountsPath);
  const account = accounts.find((item) => item.orderId === orderId);
  if (!account) throw authError("客户账号不存在", 404);

  let temporaryPassword = "";
  let changed = false;
  const now = new Date().toISOString();

  if (username) {
    const nextUsername = normalizeUsername(username);
    assertUsernameAvailable(accounts, nextUsername, orderId);
    if (nextUsername !== account.username) {
      account.username = nextUsername;
      account.sessionVersion = Number(account.sessionVersion || 0) + 1;
      changed = true;
    }
  }

  if (disabled !== undefined && Boolean(disabled) !== Boolean(account.disabled)) {
    account.disabled = Boolean(disabled);
    account.sessionVersion = Number(account.sessionVersion || 0) + 1;
    changed = true;
  }

  if (password || forcePasswordReset) {
    temporaryPassword = password
      ? validatePassword(password)
      : createTemporaryPassword();
    const passwordRecord = createPasswordRecord(temporaryPassword);
    account.passwordSalt = passwordRecord.salt;
    account.passwordHash = passwordRecord.hash;
    account.sessionVersion = Number(account.sessionVersion || 0) + 1;
    changed = true;
  }

  if (changed) {
    account.updatedAt = now;
    await saveAccounts(accountsPath, accounts);
  }

  return {
    account: publicAccount(account),
    temporaryPassword
  };
}

export async function deleteClientAccount(accountsPath, orderId) {
  const accounts = await loadAccounts(accountsPath);
  const next = accounts.filter((account) => account.orderId !== orderId);
  if (next.length === accounts.length) return false;
  await saveAccounts(accountsPath, next);
  return true;
}

export async function authenticateClient({
  accountsPath,
  username,
  password
}) {
  let normalizedUsername;
  try {
    normalizedUsername = normalizeUsername(username);
  } catch {
    return null;
  }

  const accounts = await loadAccounts(accountsPath);
  const account = accounts.find(
    (item) =>
      !item.disabled &&
      String(item.username || "").toLowerCase() === normalizedUsername
  );
  if (!account || !verifyPassword(password, account)) return null;

  account.lastLoginAt = new Date().toISOString();
  await saveAccounts(accountsPath, accounts);
  return {
    ...publicAccount(account),
    sessionVersion: Number(account.sessionVersion || 0)
  };
}

async function loadSessionSecret(secretPath) {
  try {
    return await readFile(secretPath, "utf8");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }

  await mkdir(dirname(secretPath), { recursive: true });
  const secret = randomBytes(48).toString("base64url");
  try {
    await writeFile(secretPath, secret, { encoding: "utf8", flag: "wx" });
    return secret;
  } catch (error) {
    if (error?.code === "EEXIST") return readFile(secretPath, "utf8");
    throw error;
  }
}

export async function createClientSession({
  secretPath,
  account
}) {
  const secret = await loadSessionSecret(secretPath);
  const payload = Buffer.from(
    JSON.stringify({
      orderId: account.orderId,
      version: Number(account.sessionVersion || 0),
      expiresAt: Date.now() + sessionLifetimeMs
    }),
    "utf8"
  ).toString("base64url");
  const signature = createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
}

export async function verifyClientSession({ secretPath, value }) {
  const [payload, signature] = String(value || "").split(".");
  if (!payload || !signature) return null;

  const secret = await loadSessionSecret(secretPath);
  const expected = createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!parsed.orderId || Number(parsed.expiresAt || 0) <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function createClientPreviewToken({
  secretPath,
  orderId,
  projectId,
  version
}) {
  const secret = await loadSessionSecret(secretPath);
  const payload = Buffer.from(
    JSON.stringify({
      purpose: "client-preview",
      orderId,
      projectId,
      version: String(version || ""),
      expiresAt: Date.now() + previewTokenLifetimeMs
    }),
    "utf8"
  ).toString("base64url");
  const signature = createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
}

export async function verifyClientPreviewToken({ secretPath, value }) {
  const [payload, signature] = String(value || "").split(".");
  if (!payload || !signature) return null;

  const secret = await loadSessionSecret(secretPath);
  const expected = createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (
      parsed.purpose !== "client-preview" ||
      !parsed.orderId ||
      !parsed.projectId ||
      Number(parsed.expiresAt || 0) <= Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookies(header) {
  const cookies = {};
  for (const part of String(header || "").split(";")) {
    const divider = part.indexOf("=");
    if (divider < 0) continue;
    const key = part.slice(0, divider).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(part.slice(divider + 1).trim());
    } catch {
      cookies[key] = part.slice(divider + 1).trim();
    }
  }
  return cookies;
}

export function clientSessionCookieHeader(value, secure) {
  return [
    `${clientSessionCookie}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.floor(sessionLifetimeMs / 1000)}`,
    secure ? "Secure" : ""
  ]
    .filter(Boolean)
    .join("; ");
}

export function clearClientSessionCookieHeader(secure) {
  return [
    `${clientSessionCookie}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
    secure ? "Secure" : ""
  ]
    .filter(Boolean)
    .join("; ");
}
