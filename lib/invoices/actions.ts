"use server";

import { revalidatePath } from "next/cache";
import { loadCompanySession } from "@/lib/company/session";
import { cancelOutgoingDraftWithClient, type CancelOutgoingDraftResult } from "@/lib/invoices/cancel-outgoing-draft";
import { saveOutgoingDraftWithClient, type SaveOutgoingDraftResult } from "@/lib/invoices/save-outgoing-draft";
import { updateOutgoingDraftWithClient, type UpdateOutgoingDraftResult } from "@/lib/invoices/update-outgoing-draft";
import type { InvoiceDraftInput } from "@/lib/invoicing/validate-draft";

export async function saveOutgoingDraft(input: InvoiceDraftInput): Promise<SaveOutgoingDraftResult> {
  const session = await loadCompanySession();
  if (session.status === "unauthenticated") return { ok: false, formError: "Je bent niet aangemeld." };
  if (session.status !== "ready") return { ok: false, formError: "Er is geen onderneming gevonden." };

  const result = await saveOutgoingDraftWithClient(session.supabase, input);
  if (result.ok) revalidatePath("/outgoing");
  return result;
}

export async function updateOutgoingDraft(
  invoiceId: string,
  expectedUpdatedAt: string,
  input: InvoiceDraftInput,
): Promise<UpdateOutgoingDraftResult> {
  const session = await loadCompanySession();
  if (session.status === "unauthenticated") return { ok: false, formError: "Je bent niet aangemeld." };
  if (session.status !== "ready") return { ok: false, formError: "Er is geen onderneming gevonden." };

  const result = await updateOutgoingDraftWithClient(session.supabase, invoiceId, expectedUpdatedAt, input);
  if (result.ok) {
    revalidatePath("/outgoing");
    revalidatePath(`/invoices/${invoiceId}/edit`);
  }
  return result;
}

export async function cancelOutgoingDraft(invoiceId: string): Promise<CancelOutgoingDraftResult> {
  const session = await loadCompanySession();
  if (session.status === "unauthenticated") return { ok: false, formError: "Je bent niet aangemeld." };
  if (session.status !== "ready") return { ok: false, formError: "Er is geen onderneming gevonden." };

  const result = await cancelOutgoingDraftWithClient(session.supabase, session.companyId, invoiceId);
  if (result.ok) {
    revalidatePath("/outgoing");
    revalidatePath(`/invoices/${invoiceId}/edit`);
  }
  return result;
}
