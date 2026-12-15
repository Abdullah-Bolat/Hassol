const AUTH_ENTRY_PATHS = new Set(["/login", "/register"]);

export type SessionAccess = "anonymous" | "needs_company" | "has_company";

export function normalizePathname(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith("/")) {
    return pathname.slice(0, -1);
  }
  return pathname;
}

export function isPublicAuthPath(pathname: string): boolean {
  const path = normalizePathname(pathname);
  return AUTH_ENTRY_PATHS.has(path) || path.startsWith("/auth/");
}

export function authRedirectTarget(pathname: string, access: SessionAccess): "/login" | "/onboarding" | "/dashboard" | null {
  const path = normalizePathname(pathname);

  if (access === "anonymous") {
    return isPublicAuthPath(path) ? null : "/login";
  }

  if (AUTH_ENTRY_PATHS.has(path)) {
    return access === "has_company" ? "/dashboard" : "/onboarding";
  }

  if (path === "/onboarding") {
    return access === "has_company" ? "/dashboard" : null;
  }

  if (access === "needs_company") {
    return "/onboarding";
  }

  return null;
}
