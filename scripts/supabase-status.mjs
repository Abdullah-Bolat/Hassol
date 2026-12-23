import { spawnSync } from "node:child_process";

const SECRET_PATTERN =
  /(key|secret|password|token|jwt|anon|publishable|service_role|credential)/i;

function fail(message) {
  console.error(message);
  process.exit(1);
}

function runStatus() {
  const result =
    process.platform === "win32"
      ? spawnSync("cmd.exe", ["/d", "/s", "/c", "npx supabase status -o json"], { encoding: "utf8" })
      : spawnSync("npx", ["supabase", "status", "-o", "json"], { encoding: "utf8" });

  if (result.error) {
    fail(`Lokale Supabase-status kon niet worden gelezen: ${result.error.message}`);
  }

  if (result.status !== 0) {
    fail("Lokale Supabase is niet bereikbaar. Start de stack met npm run supabase:start.");
  }

  const raw = `${result.stdout ?? ""}`.trim();
  const jsonStart = raw.indexOf("{");
  if (jsonStart === -1) {
    fail("Lokale Supabase-status gaf geen leesbare status terug.");
  }

  try {
    return JSON.parse(raw.slice(jsonStart));
  } catch {
    fail("Lokale Supabase-status gaf geen geldige JSON terug.");
  }
}

function publicUrl(value) {
  if (typeof value !== "string" || !value) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password) {
      url.username = "";
      url.password = "";
    }
    return url.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

function databaseAddress(dbUrl) {
  if (typeof dbUrl !== "string" || !dbUrl) return null;
  try {
    const url = new URL(dbUrl);
    return `${url.hostname}:${url.port || "5432"}`;
  } catch {
    return null;
  }
}

function containerStatus() {
  const result = spawnSync(
    "docker",
    ["ps", "-a", "--filter", "name=supabase_", "--format", "{{.Names}} {{.Status}}"],
    { encoding: "utf8" },
  );
  if (result.status !== 0) return [];
  return `${result.stdout ?? ""}`
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .sort();
}

const status = runStatus();
const lines = [
  "Local Supabase status",
  `API: ${publicUrl(status.API_URL) ?? "unavailable"}`,
  `REST: ${publicUrl(status.REST_URL) ?? "unavailable"}`,
  `Studio: ${publicUrl(status.STUDIO_URL) ?? "unavailable"}`,
  `Mailpit: ${publicUrl(status.MAILPIT_URL) ?? "unavailable"}`,
  `Database: ${databaseAddress(status.DB_URL) ?? "unavailable"}`,
  "Services:",
  ...containerStatus().map((line) => `  ${line}`),
];

for (const line of lines) {
  if (SECRET_PATTERN.test(line) && !line.startsWith("Local Supabase status")) {
    fail("Statusuitvoer bevatte gevoelige gegevens en is tegengehouden.");
  }
  console.log(line);
}
