import { createServerClient, type SetAllCookies } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { authRedirectTarget, type SessionAccess } from "@/lib/auth/routes";
import { findCompanyMembership } from "@/lib/company/membership";
import { getSupabaseEnv } from "@/lib/supabase/env";

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });
  const { url, anonKey } = getSupabaseEnv();

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: Parameters<SetAllCookies>[0]) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          supabaseResponse.cookies.set(name, value, options);
        });
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  let access: SessionAccess = "anonymous";
  if (user) {
    const membership = await findCompanyMembership(supabase);
    if (membership.status === "error") return supabaseResponse;
    access = membership.status === "found" ? "has_company" : "needs_company";
  }

  const redirectTo = authRedirectTarget(request.nextUrl.pathname, access);
  if (!redirectTo) return supabaseResponse;

  const urlToRedirect = request.nextUrl.clone();
  urlToRedirect.pathname = redirectTo;
  urlToRedirect.search = "";
  const redirectResponse = NextResponse.redirect(urlToRedirect);
  supabaseResponse.cookies.getAll().forEach((cookie) => {
    redirectResponse.cookies.set(cookie);
  });
  return redirectResponse;
}
