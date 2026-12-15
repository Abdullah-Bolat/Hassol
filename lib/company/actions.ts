"use server";

import { redirect } from "next/navigation";
import { mapCompanyError, parseCompanyOnboarding, type CompanyFormState, type CompanyFormValues } from "@/lib/company/onboarding";
import { findCompanyMembership } from "@/lib/company/membership";
import { createClient } from "@/lib/supabase/server";

function submittedValues(formData: FormData): CompanyFormValues {
  return {
    legalName: String(formData.get("legalName") ?? ""),
    vatNumber: String(formData.get("vatNumber") ?? ""),
    addressLine1: String(formData.get("addressLine1") ?? ""),
    postalCode: String(formData.get("postalCode") ?? ""),
    city: String(formData.get("city") ?? ""),
    countryCode: String(formData.get("countryCode") ?? "BE"),
    email: String(formData.get("email") ?? ""),
  };
}

export async function createCompany(_state: CompanyFormState, formData: FormData): Promise<CompanyFormState> {
  const values = submittedValues(formData);
  const parsed = parseCompanyOnboarding(values);

  if (!parsed.ok) {
    return { fieldErrors: parsed.fieldErrors, values, revision: Date.now() };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const existing = await findCompanyMembership(supabase);
  if (existing.status === "found") {
    redirect("/dashboard");
  }

  const { error } = await supabase.rpc("create_company_for_current_user", {
    p_legal_name: parsed.company.legalName,
    p_vat_number: parsed.company.vatNumber,
    p_enterprise_number: parsed.company.enterpriseNumber,
    p_address_line1: parsed.company.addressLine1,
    p_postal_code: parsed.company.postalCode,
    p_city: parsed.company.city,
    p_country_code: parsed.company.countryCode,
    p_email: parsed.company.email,
  });

  if (error) {
    if (error.message.toLowerCase().includes("already_has_company")) {
      redirect("/dashboard");
    }
    return { formError: mapCompanyError(error), values, revision: Date.now() };
  }

  redirect("/dashboard");
}
