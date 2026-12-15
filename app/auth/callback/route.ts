import { NextResponse } from "next/server";
import { findCompanyMembership, pathForMembership } from "@/lib/company/membership";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const membership = await findCompanyMembership(supabase);
      return NextResponse.redirect(new URL(pathForMembership(membership.status), requestUrl.origin));
    }
  }

  return NextResponse.redirect(new URL("/login?error=bevestiging", requestUrl.origin));
}
