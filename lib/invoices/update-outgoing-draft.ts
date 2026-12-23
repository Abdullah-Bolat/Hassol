import type { SupabaseClient } from "@supabase/supabase-js";
import {
  mapOutgoingDraftUpdateError,
  outgoingDraftUpdatePayload,
  prepareOutgoingDraft,
  preserveUpdatedAt,
} from "@/lib/invoices/outgoing-draft";
import type { InvoiceDraftInput } from "@/lib/invoicing/validate-draft";

export type UpdateOutgoingDraftResult =
  | { ok: true; id: string }
  | { ok: false; errors?: Record<string, string>; formError?: string };

const invoiceIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function updateOutgoingDraftWithClient(
  supabase: SupabaseClient,
  invoiceId: string,
  expectedUpdatedAt: string,
  input: InvoiceDraftInput,
): Promise<UpdateOutgoingDraftResult> {
  if (!invoiceIdPattern.test(invoiceId)) return { ok: false, formError: "Dit concept is niet gevonden." };

  const preserved = preserveUpdatedAt(expectedUpdatedAt);
  if (!preserved) return { ok: false, formError: "Het concept kon niet worden bijgewerkt." };

  const parsed = prepareOutgoingDraft(input);
  if (!parsed.ok) return { ok: false, errors: parsed.errors };

  const { data, error } = await supabase.rpc(
    "update_outgoing_invoice_draft",
    outgoingDraftUpdatePayload(invoiceId, preserved, parsed.draft),
  );
  if (error) return { ok: false, formError: mapOutgoingDraftUpdateError(error.message) };
  if (typeof data !== "string" || data.length === 0) return { ok: false, formError: "Het concept kon niet worden bijgewerkt." };
  return { ok: true, id: data };
}
