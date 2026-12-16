import type { SupabaseClient, User } from "@supabase/supabase-js";
import { findCompanyMembership } from "@/lib/company/membership";
import { createClient } from "@/lib/supabase/server";

export type CompanySession =
  | { status: "ready"; supabase: SupabaseClient; user: User; companyId: string; companyName: string }
  | { status: "unauthenticated" }
  | { status: "onboarding"; user: User }
  | { status: "error"; user: User };

export async function loadCompanySession(): Promise<CompanySession> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { status: "unauthenticated" };

  const membership = await findCompanyMembership(supabase);
  if (membership.status === "found") {
    return {
      status: "ready",
      supabase,
      user,
      companyId: membership.companyId,
      companyName: membership.companyName,
    };
  }
  if (membership.status === "error") return { status: "error", user };
  return { status: "onboarding", user };
}
