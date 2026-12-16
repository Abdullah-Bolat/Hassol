import { findCompanyMembership } from "@/lib/company/membership";
import { CUSTOMER_PAGE_SIZE, customerListView, customerPageNumber, customerSearchFilter, type CustomerFormValues, type CustomerKind } from "@/lib/customers/customers";
import { createClient } from "@/lib/supabase/server";

export type CustomerListItem = {
  id: string;
  name: string;
  customerKind: CustomerKind;
  vatNumber: string | null;
  city: string | null;
  email: string | null;
  archived: boolean;
};

export type CustomerListResult =
  | { status: "ok"; customers: CustomerListItem[]; total: number; page: number; pageSize: number }
  | { status: "error" };

const listColumns = "id, name, customer_kind, vat_number, city, email, archived_at";

export async function listCustomers(search: string, pageParam: string | undefined, viewParam: string | undefined): Promise<CustomerListResult> {
  const supabase = await createClient();
  const membership = await findCompanyMembership(supabase);
  if (membership.status !== "found") return { status: "error" };

  const view = customerListView(viewParam);
  const page = customerPageNumber(pageParam);
  const from = (page - 1) * CUSTOMER_PAGE_SIZE;
  const to = from + CUSTOMER_PAGE_SIZE - 1;
  let query = supabase
    .from("customers")
    .select(listColumns, { count: "exact" })
    .eq("company_id", membership.companyId)
    .order("name", { ascending: true });
  query = view === "archived" ? query.not("archived_at", "is", null) : query.is("archived_at", null);

  const filter = customerSearchFilter(search);
  if (filter) query = query.or(filter);

  const { data, error, count } = await query.range(from, to);
  if (error) return { status: "error" };

  return {
    status: "ok",
    total: count ?? 0,
    page,
    pageSize: CUSTOMER_PAGE_SIZE,
    customers: (data ?? []).map((row) => ({
      id: row.id,
      name: row.name,
      customerKind: row.customer_kind === "private" ? "private" : "business",
      vatNumber: row.vat_number,
      city: row.city,
      email: row.email,
      archived: row.archived_at != null,
    })),
  };
}

export type CustomerDetail = CustomerFormValues & { id: string; name: string; archived: boolean };

export async function getCustomer(id: string): Promise<CustomerDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await createClient();
  const membership = await findCompanyMembership(supabase);
  if (membership.status !== "found") return null;

  const { data, error } = await supabase
    .from("customers")
    .select("id, name, customer_kind, first_name, last_name, vat_number, enterprise_number, email, phone, address_line1, postal_code, city, country_code, archived_at")
    .eq("id", id)
    .eq("company_id", membership.companyId)
    .maybeSingle();

  if (error || !data) return null;
  return {
    id: data.id,
    name: data.name,
    archived: data.archived_at != null,
    customerKind: data.customer_kind === "private" ? "private" : "business",
    legalName: data.customer_kind === "business" ? data.name : "",
    firstName: data.first_name ?? "",
    lastName: data.last_name ?? "",
    vatNumber: data.vat_number ?? "",
    enterpriseNumber: data.enterprise_number ?? "",
    email: data.email ?? "",
    phone: data.phone ?? "",
    addressLine1: data.address_line1 ?? "",
    postalCode: data.postal_code ?? "",
    city: data.city ?? "",
    countryCode: data.country_code ?? "BE",
  };
}
