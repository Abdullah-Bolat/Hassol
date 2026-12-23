import type { SupabaseClient } from "@supabase/supabase-js";
import { mapOutgoingCancelError, outgoingCancelErrorCode } from "@/lib/invoices/outgoing-draft";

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
  if (!invoiceIdPattern.test(invoiceId)) {
    return { ok: false, formError: mapOutgoingCancelError("invoice_not_found") };
  }

  const { data, error } = await supabase
    .from("invoices")
    .select("id, invoice_type, document_status")
    .eq("id", invoiceId)
    .eq("company_id", companyId)
    .maybeSingle();

  if (error) {
    logCancelFailure("load", error.message);
    return { ok: false, formError: mapOutgoingCancelError(undefined) };
  }
  if (!data) return { ok: false, formError: mapOutgoingCancelError("invoice_not_found") };

  const invoice = data as CancelInvoiceRow;
  if (invoice.invoice_type !== "outgoing") {
    return { ok: false, formError: mapOutgoingCancelError("invoice_not_outgoing") };
  }
  if (invoice.document_status !== "draft") {
    return { ok: false, formError: mapOutgoingCancelError("invoice_cancel_not_allowed") };
  }

  const { error: cancelError } = await supabase.rpc("cancel_outgoing_invoice", { p_invoice_id: invoiceId });
  if (cancelError) {
    logCancelFailure("rpc", cancelError.message);
    return { ok: false, formError: mapOutgoingCancelError(cancelError.message) };
  }
  return { ok: true };
}

function logCancelFailure(kind: "load" | "rpc", message: string | undefined) {
  console.error("outgoing_invoice_cancel_failed", {
    kind,
    code: outgoingCancelErrorCode(message),
  });
}
