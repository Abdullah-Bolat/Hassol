const AUTH_ENTRY_PATHS = new Set(["/login", "/register"]);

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

export function authRedirectTarget(pathname: string, isAuthenticated: boolean): "/login" | "/dashboard" | null {
  const path = normalizePathname(pathname);

  if (!isAuthenticated && !isPublicAuthPath(path)) {
    return "/login";
  }

  if (isAuthenticated && AUTH_ENTRY_PATHS.has(path)) {
    return "/dashboard";
  }

  return null;
}
