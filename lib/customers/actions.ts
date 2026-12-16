"use server";

import { redirect } from "next/navigation";
import { findCompanyMembership } from "@/lib/company/membership";
import { mapCustomerError, parseCustomer, readCustomerForm, type CustomerFormState, type CustomerInput } from "@/lib/customers/customers";
import { createClient } from "@/lib/supabase/server";

function customerRow(companyId: string, customer: CustomerInput) {
  return {
    company_id: companyId,
    customer_kind: customer.customerKind,
    name: customer.name,
    first_name: customer.firstName,
    last_name: customer.lastName,
    vat_number: customer.vatNumber,
    enterprise_number: customer.enterpriseNumber,
    email: customer.email,
    phone: customer.phone,
    address_line1: customer.addressLine1,
    postal_code: customer.postalCode,
    city: customer.city,
    country_code: customer.countryCode,
    updated_at: new Date().toISOString(),
  };
}

async function companyIdForSession(): Promise<string> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const membership = await findCompanyMembership(supabase);
  if (membership.status !== "found") redirect("/onboarding");
  return membership.companyId;
}

export async function createCustomer(_state: CustomerFormState, formData: FormData): Promise<CustomerFormState> {
  const values = readCustomerForm(formData);
  const parsed = parseCustomer(values);
  if (!parsed.ok) return { fieldErrors: parsed.fieldErrors, values, revision: Date.now() };

  const supabase = await createClient();
  const companyId = await companyIdForSession();
  const { error } = await supabase.from("customers").insert(customerRow(companyId, parsed.customer));
  if (error) return { formError: mapCustomerError(error), values, revision: Date.now() };
  redirect("/customers?notice=opgeslagen");
}

export async function updateCustomer(_state: CustomerFormState, formData: FormData): Promise<CustomerFormState> {
  const values = readCustomerForm(formData);
  const customerId = String(formData.get("customerId") ?? "");
  const parsed = parseCustomer(values);
  if (!/^[0-9a-f-]{36}$/i.test(customerId)) {
    return { formError: "Deze klant is niet gevonden.", values, revision: Date.now() };
  }
  if (!parsed.ok) return { fieldErrors: parsed.fieldErrors, values, revision: Date.now() };

  const supabase = await createClient();
  const companyId = await companyIdForSession();
  const { data: existing, error: existingError } = await supabase
    .from("customers")
    .select("customer_kind")
    .eq("id", customerId)
    .eq("company_id", companyId)
    .maybeSingle();
  if (existingError || !existing) return { formError: "Deze klant is niet gevonden.", values, revision: Date.now() };
  if (existing.customer_kind !== parsed.customer.customerKind) {
    return { formError: "Het klanttype kan niet worden gewijzigd.", values, revision: Date.now() };
  }

  const { data, error } = await supabase
    .from("customers")
    .update(customerRow(companyId, parsed.customer))
    .eq("id", customerId)
    .eq("company_id", companyId)
    .eq("customer_kind", existing.customer_kind)
    .select("id");

  if (error) return { formError: mapCustomerError(error), values, revision: Date.now() };
  if (!data?.length) return { formError: "Deze klant is niet gevonden.", values, revision: Date.now() };
  redirect("/customers?notice=bijgewerkt");
}

export async function archiveCustomer(formData: FormData) {
  const customerId = String(formData.get("customerId") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(customerId)) redirect("/customers?error=niet-gevonden");

  const supabase = await createClient();
  const companyId = await companyIdForSession();
  const { data, error } = await supabase
    .from("customers")
    .update({ archived_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", customerId)
    .eq("company_id", companyId)
    .is("archived_at", null)
    .select("id");

  if (error || !data?.length) redirect("/customers?error=niet-gevonden");
  redirect("/customers?notice=gearchiveerd");
}

export async function restoreCustomer(formData: FormData) {
  const customerId = String(formData.get("customerId") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(customerId)) redirect("/customers?status=gearchiveerd&error=niet-gevonden");

  const supabase = await createClient();
  const companyId = await companyIdForSession();
  const { data, error } = await supabase
    .from("customers")
    .update({ archived_at: null, updated_at: new Date().toISOString() })
    .eq("id", customerId)
    .eq("company_id", companyId)
    .not("archived_at", "is", null)
    .select("id");

  if (error || !data?.length) redirect("/customers?status=gearchiveerd&error=niet-gevonden");
  redirect("/customers?notice=hersteld");
}
