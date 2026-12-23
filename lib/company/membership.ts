import type { SupabaseClient } from "@supabase/supabase-js";

export type MembershipLookup =
  | { status: "found"; companyId: string; companyName: string }
  | { status: "missing" }
  | { status: "error" };

type CompanyRelation = { legal_name?: string | null } | { legal_name?: string | null }[] | null;

export function companyNameFromRelation(relation: CompanyRelation): string | null {
  const company = Array.isArray(relation) ? relation[0] : relation;
  const name = company?.legal_name?.trim();
  return name ? name : null;
}

export async function findCompanyMembership(supabase: SupabaseClient): Promise<MembershipLookup> {
  const { data, error } = await supabase
    .from("company_members")
    .select("company_id, companies(legal_name)")
    .order("created_at", { ascending: true })
    .order("company_id", { ascending: true })
    .limit(1);

  if (error) return { status: "error" };

  const row = data?.[0] as { company_id?: string; companies?: CompanyRelation } | undefined;
  if (!row?.company_id) return { status: "missing" };

  return {
    status: "found",
    companyId: row.company_id,
    companyName: companyNameFromRelation(row.companies ?? null) ?? "Onderneming",
  };
}

export function pathForMembership(status: MembershipLookup["status"]): "/dashboard" | "/onboarding" {
  return status === "found" ? "/dashboard" : "/onboarding";
}
