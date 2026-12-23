import type { SupabaseClient } from "@supabase/supabase-js";
import { mapOutgoingCancelError } from "@/lib/invoices/outgoing-draft";

export type CancelOutgoingDraftResult = { ok: true } | { ok: false; formError: string };

const invoiceIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type CancelInvoiceRow = {
  id: string;
  invoice_type: string;
  document_status: string;
};

export async function cancelOutgoingDraftWithClient(
  supabase: SupabaseClient,
  companyId: string,
  invoiceId: string,
): Promise<CancelOutgoingDraftResult> {
  if (!invoiceIdPattern.test(invoiceId)) return { ok: false, formError: "Deze factuur is niet gevonden." };

  const { data, error } = await supabase
    .from("invoices")
    .select("id, invoice_type, document_status")
    .eq("id", invoiceId)
    .eq("company_id", companyId)
    .maybeSingle();

  if (error) return { ok: false, formError: "Het concept kon niet worden geannuleerd." };
  if (!data) return { ok: false, formError: "Deze factuur is niet gevonden." };

  const invoice = data as CancelInvoiceRow;
  if (invoice.invoice_type !== "outgoing") {
    return { ok: false, formError: mapOutgoingCancelError("outgoing_invoice_required") };
  }
  if (invoice.document_status === "sent") {
    return { ok: false, formError: mapOutgoingCancelError("invoice_sent_cannot_cancel") };
  }
  if (invoice.document_status === "cancelled") {
    return { ok: false, formError: mapOutgoingCancelError("invoice_cancel_not_allowed") };
  }
  if (invoice.document_status !== "draft") {
    return { ok: false, formError: "Alleen een uitgaand concept kan worden geannuleerd." };
  }

  const { error: cancelError } = await supabase.rpc("cancel_outgoing_invoice", { p_invoice_id: invoiceId });
  if (cancelError) return { ok: false, formError: mapOutgoingCancelError(cancelError.message) };
  return { ok: true };
}
