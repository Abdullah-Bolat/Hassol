const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);

export function getSupabaseEnv(): { url: string; anonKey: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error("Supabase environment variables ontbreken. Vul .env.local in.");
  }

  assertSafeSupabaseEnv(url, anonKey);
  return { url, anonKey };
}

export function assertSafeSupabaseEnv(
  url: string,
  anonKey: string,
  nodeEnv = process.env.NODE_ENV,
): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL is ongeldig.");
  }

  if (looksLikeServiceRoleKey(anonKey)) {
    throw new Error("Gebruik nooit een service_role key in de applicatie of in NEXT_PUBLIC_ variabelen.");
  }

  if (
    nodeEnv === "development" &&
    (!LOCAL_HOSTS.has(parsed.hostname) || parsed.port !== "54321")
  ) {
    throw new Error(
      "Lokale development mag alleen http://127.0.0.1:54321 of http://localhost:54321 gebruiken.",
    );
  }
}

function looksLikeServiceRoleKey(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return (
    normalized.includes("service_role") ||
    normalized.startsWith("sb_secret_") ||
    normalized.includes("supabase_service_role")
  );
}
