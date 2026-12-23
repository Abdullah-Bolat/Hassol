import type { SupabaseClient } from "@supabase/supabase-js";
import { mapOutgoingDraftError, outgoingDraftPayload, prepareOutgoingDraft } from "@/lib/invoices/outgoing-draft";
import type { InvoiceDraftInput } from "@/lib/invoicing/validate-draft";

export type SaveOutgoingDraftResult =
  | { ok: true; id: string }
  | { ok: false; errors?: Record<string, string>; formError?: string };

export async function saveOutgoingDraftWithClient(supabase: SupabaseClient, input: InvoiceDraftInput): Promise<SaveOutgoingDraftResult> {
  const parsed = prepareOutgoingDraft(input);
  if (!parsed.ok) return { ok: false, errors: parsed.errors };

  const { data, error } = await supabase.rpc("create_outgoing_invoice_draft", outgoingDraftPayload(parsed.draft));
  if (error) return { ok: false, formError: mapOutgoingDraftError(error.message) };
  if (typeof data !== "string" || data.length === 0) return { ok: false, formError: "Het concept kon niet worden opgeslagen." };
  return { ok: true, id: data };
}
