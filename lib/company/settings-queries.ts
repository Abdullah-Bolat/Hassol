import { findCompanyMembership } from "@/lib/company/membership";
import { canEditSensitiveCompanySettings, type CompanySettingsValues } from "@/lib/company/settings";
import { createClient } from "@/lib/supabase/server";

const columns = "id, legal_name, vat_number, enterprise_number, address_line1, postal_code, city, country_code, email, phone, website, logo_path, default_payment_term_days, default_currency, default_vat_rate, invoice_number_prefix, invoice_number_include_year, invoice_next_number";

export type CompanySettingsRecord = {
  companyId: string;
  values: CompanySettingsValues;
  logoUrl: string | null;
  canEditSensitive: boolean;
};

export type CompanySettingsLoad =
  | { status: "ok"; company: CompanySettingsRecord }
  | { status: "migration" }
  | { status: "error" };

export async function getCompanySettings(): Promise<CompanySettingsLoad> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const membership = await findCompanyMembership(supabase);
  if (!user || membership.status !== "found") return { status: "error" };

  const { data: membershipRow, error: roleError } = await supabase
    .from("company_members")
    .select("role")
    .eq("company_id", membership.companyId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (roleError || !membershipRow) return { status: "error" };

  const { data, error } = await supabase.from("companies").select(columns).eq("id", membership.companyId).maybeSingle();
  if (error) {
    const message = error.message.toLowerCase();
    if (message.includes("column") || message.includes("schema cache") || message.includes("could not find")) return { status: "migration" };
    return { status: "error" };
  }
  if (!data) return { status: "error" };

  let logoUrl: string | null = null;
  if (data.logo_path) {
    const signed = await supabase.storage.from("company-logos").createSignedUrl(data.logo_path, 120);
    logoUrl = signed.data?.signedUrl ?? null;
  }

  return {
    status: "ok",
    company: {
      companyId: data.id,
      logoUrl,
      canEditSensitive: canEditSensitiveCompanySettings(membershipRow.role),
      values: {
        legalName: data.legal_name ?? "",
        vatNumber: data.vat_number ?? "",
        enterpriseNumber: data.enterprise_number ?? "",
        addressLine1: data.address_line1 ?? "",
        postalCode: data.postal_code ?? "",
        city: data.city ?? "",
        countryCode: data.country_code ?? "BE",
        email: data.email ?? "",
        phone: data.phone ?? "",
        website: data.website ?? "",
        paymentTermDays: String(data.default_payment_term_days ?? 30),
        currency: (data.default_currency ?? "EUR").trim(),
        vatRate: String(Number(data.default_vat_rate ?? 21)),
        invoicePrefix: data.invoice_number_prefix ?? "F",
        includeYear: data.invoice_number_include_year !== false,
        nextNumber: String(data.invoice_next_number ?? 1),
      },
    },
  };
}
