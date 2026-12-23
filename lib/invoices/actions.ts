"use server";

import { revalidatePath } from "next/cache";
import { loadCompanySession } from "@/lib/company/session";
import { saveOutgoingDraftWithClient, type SaveOutgoingDraftResult } from "@/lib/invoices/save-outgoing-draft";
import type { InvoiceDraftInput } from "@/lib/invoicing/validate-draft";

export async function saveOutgoingDraft(input: InvoiceDraftInput): Promise<SaveOutgoingDraftResult> {
  const session = await loadCompanySession();
  if (session.status === "unauthenticated") return { ok: false, formError: "Je bent niet aangemeld." };
  if (session.status !== "ready") return { ok: false, formError: "Er is geen onderneming gevonden." };

  const result = await saveOutgoingDraftWithClient(session.supabase, input);
  if (result.ok) revalidatePath("/outgoing");
  return result;
}
