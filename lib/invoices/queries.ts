import { loadCompanySession } from "@/lib/company/session";
import { loadOutgoingDraftWithClient, type LoadOutgoingDraftResult } from "@/lib/invoices/load-outgoing-draft";
import { loadOutgoingInvoiceWithClient, type LoadOutgoingInvoiceResult } from "@/lib/invoices/load-outgoing-invoice";
import { loadOutgoingReviewWithClient, type LoadOutgoingReviewResult } from "@/lib/invoices/load-outgoing-review";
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
    .select("id, invoice_number, issue_date, due_date, document_status, total, buyer_snapshot, customers(name), invoice_lines(position, description, quantity, unit_price, vat_rate)")
    .eq("company_id", session.companyId)
    .eq("invoice_type", "outgoing")
    .order("issue_date", { ascending: false });

  if (error) return null;
  return ((data ?? []) as OutgoingInvoiceRow[]).map(displayOutgoingInvoice);
}

export async function loadOutgoingDraft(invoiceId: string): Promise<LoadOutgoingDraftResult> {
  const session = await loadCompanySession();
  if (session.status !== "ready") return { status: "error" };
  return loadOutgoingDraftWithClient(session.supabase, session.companyId, invoiceId);
}

export async function loadOutgoingReview(invoiceId: string): Promise<LoadOutgoingReviewResult> {
  const session = await loadCompanySession();
  if (session.status !== "ready") return { status: "error" };
  return loadOutgoingReviewWithClient(session.supabase, session.companyId, invoiceId);
}

export async function loadOutgoingInvoice(invoiceId: string): Promise<LoadOutgoingInvoiceResult> {
  const session = await loadCompanySession();
  if (session.status !== "ready") return { status: "error" };
  return loadOutgoingInvoiceWithClient(session.supabase, session.companyId, invoiceId);
}
