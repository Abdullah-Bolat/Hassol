import type { SupabaseClient } from "@supabase/supabase-js";
import { BELGIAN_VAT_RATES, type BelgianVatRate } from "@/lib/invoicing/calculate-invoice";
import { formatDraftDecimal, type OutgoingDraftFormValues } from "@/lib/invoices/draft-form";
import { preserveUpdatedAt } from "@/lib/invoices/outgoing-draft";

const invoiceIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type LoadOutgoingDraftResult =
  | { status: "ok"; draft: OutgoingDraftFormValues }
  | { status: "not_found" }
  | { status: "not_editable" }
  | { status: "error" };

type CustomerRelation = { id: string; name: string; archived_at: string | null } | { id: string; name: string; archived_at: string | null }[] | null;

type LoadedLine = {
  position: number;
  description: string;
  quantity: number | string;
  unit_price: number | string;
  vat_rate: number | string;
};

type LoadedInvoice = {
  id: string;
  customer_id: string | null;
  issue_date: string;
  due_date: string | null;
  updated_at: unknown;
  invoice_type: string;
  document_status: string;
  customers: CustomerRelation;
  invoice_lines: LoadedLine[] | null;
};

function isBelgianVatRate(rate: number): rate is BelgianVatRate {
  return (BELGIAN_VAT_RATES as readonly number[]).includes(rate);
}

function customerFromRelation(relation: CustomerRelation): { id: string; name: string; archived_at: string | null } | null {
  if (!relation) return null;
  return Array.isArray(relation) ? (relation[0] ?? null) : relation;
}

export async function loadOutgoingDraftWithClient(
  supabase: SupabaseClient,
  companyId: string,
  invoiceId: string,
): Promise<LoadOutgoingDraftResult> {
  if (!invoiceIdPattern.test(invoiceId)) return { status: "not_found" };

  const { data, error } = await supabase
    .from("invoices")
    .select(
      "id, customer_id, issue_date, due_date, updated_at, invoice_type, document_status, customers(id, name, archived_at), invoice_lines(position, description, quantity, unit_price, vat_rate)",
    )
    .eq("id", invoiceId)
    .eq("company_id", companyId)
    .eq("invoice_type", "outgoing")
    .maybeSingle();

  if (error) return { status: "error" };
  if (!data) return { status: "not_found" };

  const row = data as LoadedInvoice;
  if (row.invoice_type !== "outgoing") return { status: "not_found" };
  if (row.document_status !== "draft") return { status: "not_editable" };

  const expectedUpdatedAt = preserveUpdatedAt(row.updated_at);
  if (!expectedUpdatedAt || !row.customer_id || !row.due_date) return { status: "error" };

  const lines = [...(row.invoice_lines ?? [])].sort((left, right) => left.position - right.position);
  if (lines.length === 0) return { status: "error" };

  const formLines = lines.map((line) => {
    const vatRate = Number(line.vat_rate);
    return {
      description: line.description,
      quantity: formatDraftDecimal(line.quantity),
      price: formatDraftDecimal(line.unit_price),
      vat: isBelgianVatRate(vatRate) ? vatRate : (21 as BelgianVatRate),
    };
  });
  if (formLines.some((line, index) => !isBelgianVatRate(Number(lines[index]?.vat_rate)))) return { status: "error" };

  const customer = customerFromRelation(row.customers);
  const archivedCustomer =
    customer && customer.archived_at
      ? { id: customer.id, name: customer.name.trim() || "Onbekende klant" }
      : null;

  return {
    status: "ok",
    draft: {
      invoiceId: row.id,
      customerId: row.customer_id,
      issueDate: row.issue_date,
      dueDate: row.due_date,
      expectedUpdatedAt,
      lines: formLines,
      archivedCustomer,
    },
  };
}
