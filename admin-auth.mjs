import {
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual
} from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const sessionLifetimeMs = 7 * 24 * 60 * 60 * 1000;
const usernamePattern = /^[a-z0-9][a-z0-9._-]{2,39}$/;
const passwordMinimumLength = 10;
const passwordMaximumLength = 128;

export const adminSessionCookie = "suoxiang_admin_session";

function authError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function normalizeUsername(value) {
  const username = String(value || "").trim().toLowerCase();
  if (!usernamePattern.test(username)) {
    throw authError("管理员账号需为 3-40 位英文、数字、点、横线或下划线");
  }
  return username;
}

function validatePassword(value) {
  const password = String(value || "");
  if (password.length < passwordMinimumLength) {
    throw authError(`管理员密码至少需要 ${passwordMinimumLength} 位`);
  }
  if (password.length > passwordMaximumLength) {
    throw authError("管理员密码过长");
  }
  return password;
}

function createPasswordRecord(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return { salt, hash };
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

function verifyPassword(password, account) {
  const candidate = scryptSync(
    String(password || ""),
    String(account.passwordSalt || ""),
    64
  ).toString("hex");
  return safeEqualHex(candidate, account.passwordHash);
}

async function loadAccount(accountPath) {
  try {
    return JSON.parse(await readFile(accountPath, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

async function saveAccount(accountPath, account) {
  await mkdir(dirname(accountPath), { recursive: true });
  await writeFile(accountPath, JSON.stringify(account, null, 2), "utf8");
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

function publicAdmin(account) {
  if (!account) return null;
  return {
    username: account.username,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
    lastLoginAt: account.lastLoginAt || null
  };
}

export async function ensureAdminAccount({
  accountPath,
  username = "admin",
  password,
  forcePasswordReset = false
}) {
  let account = await loadAccount(accountPath);
  const now = new Date().toISOString();
  let temporaryPassword = "";

  if (!account) {
    temporaryPassword = validatePassword(password);
    const record = createPasswordRecord(temporaryPassword);
    account = {
      username: normalizeUsername(username),
      passwordSalt: record.salt,
      passwordHash: record.hash,
      sessionVersion: 1,
      disabled: false,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: null
    };
    await saveAccount(accountPath, account);
  } else if (forcePasswordReset) {
    temporaryPassword = validatePassword(password);
    const record = createPasswordRecord(temporaryPassword);
    account.passwordSalt = record.salt;
    account.passwordHash = record.hash;
    account.sessionVersion = Number(account.sessionVersion || 0) + 1;
    account.updatedAt = now;
    await saveAccount(accountPath, account);
  }

  return {
    account: publicAdmin(account),
    temporaryPassword
  };
}

export async function authenticateAdmin({ accountPath, username, password }) {
  const account = await loadAccount(accountPath);
  if (
    !account ||
    account.disabled ||
    normalizeUsername(username) !== account.username ||
    !verifyPassword(password, account)
  ) {
    return null;
  }

  account.lastLoginAt = new Date().toISOString();
  await saveAccount(accountPath, account);
  return {
    ...publicAdmin(account),
    sessionVersion: Number(account.sessionVersion || 0)
  };
}

export async function resolveAdminSession({
  accountPath,
  secretPath,
  sessionValue
}) {
  const [payload, signature] = String(sessionValue || "").split(".");
  if (!payload || !signature) return null;

  const secret = await loadSessionSecret(secretPath);
  const expected = createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;

  let session;
  try {
    session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (
    !session.username ||
    Number(session.expiresAt || 0) <= Date.now()
  ) {
    return null;
  }

  const account = await loadAccount(accountPath);
  if (
    !account ||
    account.disabled ||
    account.username !== session.username ||
    Number(account.sessionVersion || 0) !== Number(session.version || 0)
  ) {
    return null;
  }

  return publicAdmin(account);
}

export async function createAdminSession({ secretPath, account }) {
  const secret = await loadSessionSecret(secretPath);
  const payload = Buffer.from(
    JSON.stringify({
      username: account.username,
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

export function adminSessionCookieHeader(value, secure) {
  return [
    `${adminSessionCookie}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${Math.floor(sessionLifetimeMs / 1000)}`,
    secure ? "Secure" : ""
  ]
    .filter(Boolean)
    .join("; ");
}

export function clearAdminSessionCookieHeader(secure) {
  return [
    `${adminSessionCookie}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    "Max-Age=0",
    secure ? "Secure" : ""
  ]
    .filter(Boolean)
    .join("; ");
}
