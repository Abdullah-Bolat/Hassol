import { spawn, spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const CONTAINER = "supabase_db_project-invoice-starter";
const SOURCE_DB = "postgres";
const TEST_DB = "sprint731_integrity_0014";
const LOCAL_HOST = "127.0.0.1";

function fail(message) {
  throw new Error(message);
}

function dockerPsql(database, sql, extraArgs = []) {
  const result = spawnSync(
    "docker",
    ["exec", "-i", CONTAINER, "psql", "-U", "postgres", "-d", database, "-v", "ON_ERROR_STOP=1", ...extraArgs],
    { encoding: "utf8", input: sql },
  );
  if (result.status !== 0) {
    fail(`${result.stdout ?? ""}${result.stderr ?? ""}`.trim() || `psql failed on ${database}`);
  }
  return `${result.stdout ?? ""}`;
}

function dockerPsqlAsync(database, sql) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "docker",
      ["exec", "-i", CONTAINER, "psql", "-U", "postgres", "-d", database, "-v", "ON_ERROR_STOP=1"],
      { stdio: ["pipe", "pipe", "pipe"] },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("close", (code) => {
      if (code !== 0) reject(new Error(`${stdout}${stderr}`.trim() || "concurrent psql failed"));
      else resolve(stdout);
    });
    child.stdin.end(sql);
  });
}

function assertLocalOnly() {
  const inspect = spawnSync("docker", ["inspect", "-f", "{{.Name}} {{.State.Running}}", CONTAINER], { encoding: "utf8" });
  if (inspect.status !== 0 || !`${inspect.stdout}`.includes("true")) {
    fail("Local Supabase database container is not running.");
  }

  const address = dockerPsql(SOURCE_DB, "select inet_server_addr(), current_database();");
  if (!address.includes(SOURCE_DB)) {
    fail("Refusing to run integrity tests: unexpected database.");
  }

  const port = spawnSync("docker", ["port", CONTAINER, "5432"], { encoding: "utf8" });
  if (!`${port.stdout}`.includes(`${LOCAL_HOST}:54322`) && !`${port.stdout}`.includes("54322")) {
    fail("Refusing to run integrity tests: database is not the local Supabase port.");
  }
}

function recreateTestDatabase() {
  dockerPsql(SOURCE_DB, `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${TEST_DB}' and pid <> pg_backend_pid();`);
  dockerPsql(SOURCE_DB, `drop database if exists ${TEST_DB};`);
  dockerPsql(SOURCE_DB, `create database ${TEST_DB};`);
}

function dumpSchemas(extraArgs) {
  const dump = spawnSync(
    "docker",
    ["exec", CONTAINER, "pg_dump", "-U", "postgres", "-d", SOURCE_DB, "--schema-only", "--no-owner", "--no-privileges", ...extraArgs],
    { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 },
  );
  if (dump.status !== 0) {
    fail(`${dump.stderr ?? ""}`.trim() || "Could not dump local auth/storage schemas.");
  }
  return dump.stdout;
}

function copySupabaseSchemas() {
  dockerPsql(
    TEST_DB,
    `
    create or replace function public.handle_new_user()
    returns trigger
    language plpgsql
    as $$
    begin
      return new;
    end;
    $$;
    `,
  );
  dockerPsql(TEST_DB, dumpSchemas(["--schema=auth", "--schema=extensions"]));
  dockerPsql(TEST_DB, "drop trigger if exists on_auth_user_created on auth.users;");
}

function applyMigrations() {
  const dir = join("supabase", "migrations");
  const files = readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  const expected = [
    "0001_initial_schema.sql",
    "0002_company_onboarding.sql",
    "0003_authenticated_grants.sql",
    "0004_company_onboarding_validation.sql",
    "0005_customer_management.sql",
    "0006_customer_constraint_safety.sql",
    "0007_company_settings.sql",
    "0008_outgoing_invoice_preparation.sql",
    "0009_outgoing_invoice_finalization.sql",
    "0010_create_outgoing_invoice_draft.sql",
    "0011_update_outgoing_invoice_draft.sql",
    "0012_cancel_outgoing_draft_only.sql",
    "0013_finalize_outgoing_invoice_concurrency.sql",
    "0014_outgoing_invoice_integrity_hardening.sql",
  ];
  if (files.join(",") !== expected.join(",")) {
    fail(`Unexpected migration set: ${files.join(", ")}`);
  }

  dockerPsql(TEST_DB, "create extension if not exists pgcrypto;");
  dockerPsql(
    TEST_DB,
    `
    grant usage on schema public to anon, authenticated, service_role;
    grant usage on schema auth to anon, authenticated, service_role;
    `,
  );

  for (const file of expected) {
    if (file === "0007_company_settings.sql") {
      dockerPsql(TEST_DB, dumpSchemas(["--schema=storage"]).replace(/CREATE POLICY[\s\S]*?;\r?\n/g, ""));
      dockerPsql(TEST_DB, "grant usage on schema storage to anon, authenticated, service_role;");
    }
    const sql = readFileSync(join(dir, file), "utf8");
    try {
      dockerPsql(TEST_DB, sql);
    } catch (error) {
      fail(`Migration ${file} failed:\n${error instanceof Error ? error.message : error}`);
    }
    console.log(`Applied ${file}`);
  }
}

function runSqlFile(name, label) {
  const sql = readFileSync(join("supabase", "tests", name), "utf8");
  dockerPsql(TEST_DB, sql);
  console.log(`${label} passed`);
}

function invoiceIds(output) {
  return [...output.matchAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi)]
    .map((match) => match[0])
    .filter((id) => !id.startsWith("00000000") && !id.startsWith("10000000") && !id.startsWith("11000000"));
}

function readReviewTimestamps(invoiceId) {
  const output = dockerPsql(
    TEST_DB,
    `
    select invoice.updated_at, customer.updated_at, company.updated_at
    from public.invoices as invoice
    join public.customers as customer on customer.id = invoice.customer_id
    join public.companies as company on company.id = invoice.company_id
    where invoice.id = '${invoiceId}';
    `,
  );
  const matches = [...output.matchAll(/\d{4}-\d{2}-\d{2}[^\n|]*/g)].map((match) => match[0].trim());
  if (matches.length < 3) fail(`Could not read review timestamps for ${invoiceId}:\n${output}`);
  return { invoice: matches[0], customer: matches[1], company: matches[2] };
}

function authFinalizeSql(invoiceId, timestamps) {
  return `
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select public.finalize_outgoing_invoice('${invoiceId}', '${timestamps.invoice}', '${timestamps.customer}', '${timestamps.company}');
commit;
`;
}

function authUpdateSql(invoiceId, updatedAt) {
  return `
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select public.update_outgoing_invoice_draft(
  '${invoiceId}',
  '11000000-0000-0000-0000-0000000000a1',
  date '2026-12-16',
  date '2026-12-30',
  jsonb_build_array(jsonb_build_object('description', 'Race', 'quantity', 1, 'unitPrice', 55, 'vatRate', 21, 'position', 1)),
  '${updatedAt}'
);
commit;
`;
}

async function runConcurrencyTests() {
  dockerPsql(
    TEST_DB,
    `
    insert into auth.users (id) values
      ('00000000-0000-0000-0000-0000000000a1')
    on conflict (id) do nothing;

    insert into public.companies (
      id, legal_name, country_code, vat_number, address_line1, postal_code, city, email
    ) values (
      '10000000-0000-0000-0000-0000000000a1',
      'Oudste BV', 'BE', 'BE0111111113', 'Kerkstraat 1', '3500', 'Hasselt', 'a@example.be'
    );

    insert into public.company_members (company_id, user_id, role)
    values ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 'owner');

    insert into public.customers (
      id, company_id, customer_kind, name, first_name, last_name, country_code, address_line1, postal_code, city
    ) values (
      '11000000-0000-0000-0000-0000000000a1',
      '10000000-0000-0000-0000-0000000000a1',
      'private', 'An Peeters', 'An', 'Peeters', 'BE', 'Dorpsstraat 1', '3500', 'Hasselt'
    );
    `,
  );

  const created = dockerPsql(
    TEST_DB,
    `
    select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
    set role authenticated;
    select public.create_outgoing_invoice_draft(
      '11000000-0000-0000-0000-0000000000a1',
      date '2026-12-10',
      date '2026-12-24',
      jsonb_build_array(jsonb_build_object('description', 'A', 'quantity', 1, 'unitPrice', 10, 'vatRate', 21, 'position', 1))
    );
    select public.create_outgoing_invoice_draft(
      '11000000-0000-0000-0000-0000000000a1',
      date '2026-12-10',
      date '2026-12-24',
      jsonb_build_array(jsonb_build_object('description', 'B', 'quantity', 1, 'unitPrice', 20, 'vatRate', 21, 'position', 1))
    );
    reset role;
    `,
  );

  const draftIds = invoiceIds(created);
  if (draftIds.length < 2) {
    fail(`Could not create concurrency drafts:\n${created}`);
  }

  const [first, second] = await Promise.all([
    dockerPsqlAsync(TEST_DB, authFinalizeSql(draftIds[0], readReviewTimestamps(draftIds[0]))),
    dockerPsqlAsync(TEST_DB, authFinalizeSql(draftIds[1], readReviewTimestamps(draftIds[1]))),
  ]);

  const numbers = dockerPsql(
    TEST_DB,
    `
    select invoice_number, count(*)
    from public.invoices
    where id in ('${draftIds[0]}', '${draftIds[1]}')
    group by invoice_number
    order by invoice_number;
    `,
  );
  if (numbers.includes("F2026-0001") === false || numbers.includes("F2026-0002") === false) {
    fail(`Concurrent finalization numbers were not unique:\n${first}\n${second}\n${numbers}`);
  }
  console.log("Concurrent finalization of two drafts produced unique numbers");

  const sameDraft = dockerPsql(
    TEST_DB,
    `
    select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
    set role authenticated;
    select public.create_outgoing_invoice_draft(
      '11000000-0000-0000-0000-0000000000a1',
      date '2026-12-11',
      date '2026-12-25',
      jsonb_build_array(jsonb_build_object('description', 'C', 'quantity', 1, 'unitPrice', 30, 'vatRate', 21, 'position', 1))
    );
    reset role;
    `,
  );
  const sameId = invoiceIds(sameDraft)[0];
  if (!sameId) fail(`Could not create same-draft concurrency fixture:\n${sameDraft}`);
  const sameTimestamps = readReviewTimestamps(sameId);

  const results = await Promise.allSettled([
    dockerPsqlAsync(TEST_DB, authFinalizeSql(sameId, sameTimestamps)),
    dockerPsqlAsync(TEST_DB, authFinalizeSql(sameId, sameTimestamps)),
  ]);
  const fulfilled = results.filter((result) => result.status === "fulfilled").length;
  const rejected = results.filter((result) => result.status === "rejected");
  if (fulfilled !== 1 || rejected.length !== 1) {
    fail(`Same-draft concurrent finalization did not produce one success and one failure: ${JSON.stringify(results)}`);
  }
  const failure = rejected[0].status === "rejected" ? String(rejected[0].reason) : "";
  if (!failure.includes("outgoing_draft_required") && !failure.includes("stale_invoice_review")) {
    fail(`Same-draft concurrent finalization failed with an unexpected error:\n${failure}`);
  }
  console.log("Concurrent finalization of the same draft allowed only one success");

  const reviewed = dockerPsql(
    TEST_DB,
    `
    select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
    set role authenticated;
    select public.create_outgoing_invoice_draft(
      '11000000-0000-0000-0000-0000000000a1',
      date '2026-12-12',
      date '2026-12-26',
      jsonb_build_array(jsonb_build_object('description', 'D', 'quantity', 1, 'unitPrice', 40, 'vatRate', 21, 'position', 1))
    );
    reset role;
    `,
  );
  const reviewedId = invoiceIds(reviewed)[0];
  if (!reviewedId) fail(`Could not create reviewed draft fixture:\n${reviewed}`);
  const reviewedTimestamps = readReviewTimestamps(reviewedId);

  const race = await Promise.allSettled([
    dockerPsqlAsync(TEST_DB, authUpdateSql(reviewedId, reviewedTimestamps.invoice)),
    dockerPsqlAsync(TEST_DB, authFinalizeSql(reviewedId, reviewedTimestamps)),
  ]);
  const raceState = dockerPsql(
    TEST_DB,
    `
    select document_status, invoice_number, issue_date
    from public.invoices
    where id = '${reviewedId}';
    `,
  );
  const finalized = raceState.includes("finalized");
  const edited = raceState.includes("2026-12-16");
  if (finalized && edited) {
    fail(`Concurrent edit and finalization both succeeded:\n${raceState}\n${JSON.stringify(race)}`);
  }
  if (!finalized && !edited) {
    fail(`Concurrent edit and finalization both failed:\n${raceState}\n${JSON.stringify(race)}`);
  }
  if (finalized) {
    const numbersAfterRace = dockerPsql(
      TEST_DB,
      `select invoice_number from public.invoices where id = '${reviewedId}';`,
    );
    if (!numbersAfterRace.includes("F2026-")) {
      fail(`Concurrent finalization did not persist a number:\n${numbersAfterRace}`);
    }
  }
  console.log("Concurrent edit and finalization left one consistent outcome");
}

function dropTestDatabase() {
  dockerPsql(SOURCE_DB, `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${TEST_DB}' and pid <> pg_backend_pid();`);
  dockerPsql(SOURCE_DB, `drop database if exists ${TEST_DB};`);
}

try {
  assertLocalOnly();
  recreateTestDatabase();
  copySupabaseSchemas();
  applyMigrations();
  runSqlFile("0014_outgoing_invoice_integrity_hardening.sql", "Integrity SQL tests");
  await runConcurrencyTests();
  console.log("Disposable integrity tests completed");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  try {
    dropTestDatabase();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
