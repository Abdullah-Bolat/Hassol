import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const LOCAL_URLS = new Set(["http://127.0.0.1:54321", "http://localhost:54321"]);

function fail(message) {
  console.error(message);
  process.exit(1);
}

function parseEnvFile(path) {
  if (!existsSync(path)) {
    fail(`${path} ontbreekt. Kopieer .env.example naar .env.local.`);
  }

  const values = {};
  for (const rawLine of readFileSync(path, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator === -1) continue;
    values[line.slice(0, separator)] = line.slice(separator + 1);
  }
  return values;
}

function isIgnored(path) {
  const result = spawnSync("git", ["check-ignore", "-q", path], { encoding: "utf8" });
  return result.status === 0;
}

const env = parseEnvFile(".env.local");
const url = env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const extraKeys = Object.keys(env).filter(
  (key) => key !== "NEXT_PUBLIC_SUPABASE_URL" && key !== "NEXT_PUBLIC_SUPABASE_ANON_KEY",
);

if (!LOCAL_URLS.has(url)) {
  fail("NEXT_PUBLIC_SUPABASE_URL moet de lokale Supabase-URL zijn.");
}

if (!anonKey || anonKey === "YOUR_LOCAL_SUPABASE_ANON_KEY") {
  fail("NEXT_PUBLIC_SUPABASE_ANON_KEY ontbreekt of is nog de voorbeeldwaarde.");
}

if (/service_role|sb_secret_/i.test(anonKey) || extraKeys.some((key) => /SERVICE|SECRET|PASSWORD|TOKEN/i.test(key))) {
  fail(".env.local bevat een niet-toegestane geheime of service_role waarde.");
}

if (!isIgnored(".env.local")) {
  fail(".env.local wordt niet genegeerd door Git.");
}

console.log("Environment check");
console.log(`URL: ${url}`);
console.log("Anon key: aanwezig");
console.log("Git: .env.local genegeerd");
console.log("Hosted Staging URL: niet in gebruik");
