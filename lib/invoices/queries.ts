import { loadCompanySession } from "@/lib/company/session";
import { displayOutgoingInvoice, type DisplayInvoice, type OutgoingInvoiceRow } from "@/lib/invoices/outgoing-draft";

export type CustomerOption = { id: string; name: string };

export async function listActiveCustomerOptions(): Promise<CustomerOption[] | null> {
  const session = await loadCompanySession();
  if (session.status !== "ready") return null;

  const { data, error } = await session.supabase
    .from("customers")
    .select("id, name")
    .eq("company_id", session.companyId)
    .is("archived_at", null)
    .order("name", { ascending: true });

  if (error) return null;
  return (data ?? []).map((row) => ({ id: row.id, name: row.name }));
}

export async function listOutgoingInvoices(): Promise<DisplayInvoice[] | null> {
  const session = await loadCompanySession();
  if (session.status !== "ready") return null;

  const { data, error } = await session.supabase
    .from("invoices")
    .select("id, invoice_number, issue_date, due_date, document_status, customers(name), invoice_lines(position, description, quantity, unit_price, vat_rate)")
    .eq("company_id", session.companyId)
    .eq("invoice_type", "outgoing")
    .order("issue_date", { ascending: false });

  if (error) return null;
  return ((data ?? []) as OutgoingInvoiceRow[]).map(displayOutgoingInvoice);
}
