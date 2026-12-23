import type { SupabaseClient } from "@supabase/supabase-js";
import { mapOutgoingFinalizeError, outgoingFinalizeErrorCode, preserveUpdatedAt } from "@/lib/invoices/outgoing-draft";

export type FinalizeOutgoingDraftResult = { ok: true; invoiceNumber: string } | { ok: false; formError: string };

const invoiceIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type FinalizeInvoiceRow = {
  id: string;
  invoice_type: string;
  document_status: string;
};

export async function finalizeOutgoingDraftWithClient(
  supabase: SupabaseClient,
  companyId: string,
  invoiceId: string,
  reviewedUpdatedAt: string,
  reviewedCustomerUpdatedAt: string,
  reviewedCompanyUpdatedAt: string,
): Promise<FinalizeOutgoingDraftResult> {
  if (!invoiceIdPattern.test(invoiceId)) {
    return { ok: false, formError: mapOutgoingFinalizeError("invoice_not_found") };
  }

  const preservedUpdatedAt = preserveUpdatedAt(reviewedUpdatedAt);
  const preservedCustomerUpdatedAt = preserveUpdatedAt(reviewedCustomerUpdatedAt);
  const preservedCompanyUpdatedAt = preserveUpdatedAt(reviewedCompanyUpdatedAt);
  if (!preservedUpdatedAt || !preservedCustomerUpdatedAt || !preservedCompanyUpdatedAt) {
    return { ok: false, formError: mapOutgoingFinalizeError(undefined) };
  }

  const { data, error } = await supabase
    .from("invoices")
    .select("id, invoice_type, document_status")
    .eq("id", invoiceId)
    .eq("company_id", companyId)
    .maybeSingle();

  if (error) {
    logFinalizeFailure("load", error.message);
    return { ok: false, formError: mapOutgoingFinalizeError(undefined) };
  }
  if (!data) return { ok: false, formError: mapOutgoingFinalizeError("invoice_not_found") };

  const invoice = data as FinalizeInvoiceRow;
  if (invoice.invoice_type !== "outgoing" || invoice.document_status !== "draft") {
    return { ok: false, formError: mapOutgoingFinalizeError("outgoing_draft_required") };
  }

  const { data: invoiceNumber, error: finalizeError } = await supabase.rpc("finalize_outgoing_invoice", {
    p_invoice_id: invoiceId,
    p_expected_updated_at: preservedUpdatedAt,
    p_expected_customer_updated_at: preservedCustomerUpdatedAt,
    p_expected_company_updated_at: preservedCompanyUpdatedAt,
  });

  if (finalizeError) {
    logFinalizeFailure("rpc", finalizeError.message);
    return { ok: false, formError: mapOutgoingFinalizeError(finalizeError.message) };
  }

  if (typeof invoiceNumber !== "string" || invoiceNumber.trim() === "") {
    logFinalizeFailure("rpc", undefined);
    return { ok: false, formError: mapOutgoingFinalizeError(undefined) };
  }

  return { ok: true, invoiceNumber };
}

function logFinalizeFailure(kind: "load" | "rpc", message: string | undefined) {
  console.error("outgoing_invoice_finalize_failed", {
    kind,
    code: outgoingFinalizeErrorCode(message),
  });
}
