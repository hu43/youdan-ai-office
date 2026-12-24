import { readFile } from "node:fs/promises";
import { join } from "node:path";

function parseEnvValue(rawValue) {
  let value = String(rawValue || "").trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  }
  return value.replaceAll("\\n", "\n");
}

export async function loadProviderEnvironment(rootDir) {
  let contents;
  try {
    contents = await readFile(join(rootDir, "work", "provider.env"), "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return;
    throw error;
  }

  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.replace(/^\uFEFF/, "").trim();
    if (!line || line.startsWith("#")) continue;

    const withoutExport = line.startsWith("export ") ? line.slice(7).trim() : line;
    const separator = withoutExport.indexOf("=");
    if (separator <= 0) continue;

    const key = withoutExport.slice(0, separator).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || process.env[key]) continue;

    process.env[key] = parseEnvValue(withoutExport.slice(separator + 1));
  }
}
