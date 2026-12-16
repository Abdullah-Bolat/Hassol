"use server";

import { redirect } from "next/navigation";
import { findCompanyMembership } from "@/lib/company/membership";
import { canEditSensitiveCompanySettings, companyLogoPath, logoExtension, logoMaxBytes, mapCompanySettingsError, parseCompanySettings, readCompanySettings, type CompanySettingsInput, type CompanySettingsState } from "@/lib/company/settings";
import { enterpriseNumberFromVat } from "@/lib/company/vat";
import { createClient } from "@/lib/supabase/server";

async function sessionCompany() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const membership = await findCompanyMembership(supabase);
  if (membership.status !== "found") redirect("/onboarding");

  const { data, error } = await supabase
    .from("company_members")
    .select("role")
    .eq("company_id", membership.companyId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (error || !data) redirect("/onboarding");

  return { supabase, companyId: membership.companyId, role: data.role };
}

export async function updateCompanySettings(_state: CompanySettingsState, formData: FormData): Promise<CompanySettingsState> {
  const values = readCompanySettings(formData);
  const parsed = parseCompanySettings(values);
  if (!parsed.ok) return { fieldErrors: parsed.fieldErrors, values, revision: Date.now() };

  const { supabase, companyId, role } = await sessionCompany();
  const company = parsed.company;
  const editor = canEditSensitiveCompanySettings(role);
  if (!editor) {
    const { data: current, error: readError } = await supabase
      .from("companies")
      .select("legal_name, vat_number, enterprise_number, website, default_payment_term_days, default_currency, default_vat_rate, invoice_number_prefix, invoice_number_include_year, invoice_next_number")
      .eq("id", companyId)
      .maybeSingle();
    if (readError) return { formError: mapCompanySettingsError(readError), values, revision: Date.now() };
    if (!current || sensitiveSettingsDiffer(current, company)) {
      return {
        formError: "Alleen een eigenaar of beheerder kan de bedrijfsidentiteit, de factuurinstellingen of het logo wijzigen.",
        values,
        revision: Date.now(),
      };
    }
  }

  const { data, error } = await supabase
    .from("companies")
    .update(editor ? sensitiveCompanyUpdate(company) : profileCompanyUpdate(company))
    .eq("id", companyId)
    .select("id");

  if (error) return { formError: mapCompanySettingsError(error), values, revision: Date.now() };
  if (!data?.length) return { formError: "Je hebt geen toegang tot deze onderneming.", values, revision: Date.now() };
  redirect("/settings?notice=opgeslagen");
}

export async function uploadCompanyLogo(_state: CompanySettingsState, formData: FormData): Promise<CompanySettingsState> {
  const file = formData.get("logo");
  if (!(file instanceof File) || file.size === 0) {
    return { formError: "Kies een logo." };
  }
  const extension = logoExtension(file.type);
  if (!extension) return { formError: "Gebruik een PNG-, JPEG- of WebP-bestand." };
  if (file.size > logoMaxBytes) return { formError: "Het logo mag maximaal 2 MB zijn." };

  const { supabase, companyId, role } = await sessionCompany();
  if (!canEditSensitiveCompanySettings(role)) {
    return { formError: "Alleen een eigenaar of beheerder kan de bedrijfsidentiteit, de factuurinstellingen of het logo wijzigen." };
  }

  const path = companyLogoPath(companyId, extension);
  const { data: current } = await supabase.from("companies").select("logo_path").eq("id", companyId).maybeSingle();
  const { error: uploadError } = await supabase.storage.from("company-logos").upload(path, file, {
    contentType: file.type,
    upsert: true,
  });
  if (uploadError) return { formError: "Het logo kon niet worden opgeslagen. Controleer of de opslagmigratie is uitgevoerd." };

  const { data, error } = await supabase.from("companies").update({ logo_path: path, updated_at: new Date().toISOString() }).eq("id", companyId).select("id");
  if (error || !data?.length) {
    await supabase.storage.from("company-logos").remove([path]);
    return { formError: error ? mapCompanySettingsError(error) : "Het logo kon niet worden gekoppeld aan je onderneming." };
  }
  if (current?.logo_path && current.logo_path !== path) {
    await supabase.storage.from("company-logos").remove([current.logo_path]);
  }
  redirect("/settings?notice=logo");
}

function profileCompanyUpdate(company: CompanySettingsInput) {
  return {
    address_line1: company.addressLine1,
    postal_code: company.postalCode,
    city: company.city,
    email: company.email,
    phone: company.phone,
    updated_at: new Date().toISOString(),
  };
}

function sensitiveCompanyUpdate(company: CompanySettingsInput) {
  return {
    ...profileCompanyUpdate(company),
    legal_name: company.legalName,
    vat_number: company.vatNumber,
    enterprise_number: company.enterpriseNumber,
    country_code: company.countryCode,
    website: company.website,
    default_payment_term_days: company.paymentTermDays,
    default_currency: company.currency,
    default_vat_rate: company.vatRate,
    invoice_number_prefix: company.invoicePrefix,
    invoice_number_include_year: company.includeYear,
    invoice_next_number: company.nextNumber,
  };
}

function sensitiveSettingsDiffer(
  current: {
    legal_name: string;
    vat_number: string | null;
    enterprise_number: string | null;
    website: string | null;
    default_payment_term_days: number;
    default_currency: string;
    default_vat_rate: number | string;
    invoice_number_prefix: string;
    invoice_number_include_year: boolean;
    invoice_next_number: number;
  },
  company: CompanySettingsInput,
): boolean {
  return (
    current.legal_name !== company.legalName ||
    (current.vat_number ?? null) !== company.vatNumber ||
    (current.enterprise_number || enterpriseNumberFromVat(company.vatNumber)) !== company.enterpriseNumber ||
    (current.website ?? null) !== company.website ||
    current.default_payment_term_days !== company.paymentTermDays ||
    String(current.default_currency).trim() !== company.currency ||
    Number(current.default_vat_rate) !== company.vatRate ||
    current.invoice_number_prefix !== company.invoicePrefix ||
    current.invoice_number_include_year !== company.includeYear ||
    current.invoice_next_number !== company.nextNumber
  );
}
