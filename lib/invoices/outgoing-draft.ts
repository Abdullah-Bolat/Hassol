import { calculateInvoiceTotals, type BelgianVatRate, BELGIAN_VAT_RATES } from "@/lib/invoicing/calculate-invoice";
import { validateInvoiceDraft, type InvoiceDraft, type InvoiceDraftInput } from "@/lib/invoicing/validate-draft";

export type OutgoingDraftLinePayload = {
  description: string;
  quantity: number;
  unitPrice: number;
  vatRate: BelgianVatRate;
  position: number;
};

export type StoredInvoiceLine = {
  position: number;
  description: string;
  quantity: number | string;
  unit_price: number | string;
  vat_rate: number | string;
};

export type OutgoingInvoiceRow = {
  id: string;
  invoice_number: string | null;
  issue_date: string;
  due_date: string | null;
  document_status: string;
  customers: { name: string } | { name: string }[] | null;
  invoice_lines: StoredInvoiceLine[] | null;
};

export type OutgoingStatusTone = "neutral" | "success" | "danger";

export type DisplayInvoice = {
  id: string;
  invoiceNumber: string | null;
  numberLabel: string;
  customerName: string;
  issueDate: string;
  dueDate: string | null;
  documentStatus: string;
  statusLabel: string;
  statusTone: OutgoingStatusTone;
  totalCents: number | null;
  canEdit: boolean;
  canCancel: boolean;
};

const statusLabels: Record<string, string> = {
  draft: "Concept",
  finalized: "Gefinaliseerd",
  sent: "Verzonden",
  cancelled: "Geannuleerd",
};

const statusTones: Record<string, OutgoingStatusTone> = {
  draft: "neutral",
  finalized: "success",
  sent: "success",
  cancelled: "danger",
};

export function outgoingDraftPayload(draft: InvoiceDraft): {
  p_customer_id: string;
  p_issue_date: string;
  p_due_date: string;
  p_lines: OutgoingDraftLinePayload[];
} {
  return {
    p_customer_id: draft.customerId,
    p_issue_date: draft.issueDate,
    p_due_date: draft.dueDate,
    p_lines: draft.lines.map((line) => ({
      description: line.description,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      vatRate: line.vatRate,
      position: line.position,
    })),
  };
}

export function mapOutgoingDraftError(message: string | undefined): string {
  const text = message ?? "";
  if (text.includes("archived_customer")) return "Deze klant is gearchiveerd.";
  if (text.includes("customer_not_found") || text.includes("customer_company_mismatch")) {
    return "Deze klant is niet gevonden of hoort niet bij je onderneming.";
  }
  if (text.includes("draft_line_invalid") || text.includes("draft_lines_required")) return "Controleer de factuurregels.";
  if (text.includes("due_date_before_issue")) return "Vervaldatum mag niet vóór de factuurdatum liggen.";
  if (text.includes("draft_amount_overflow")) return "Het factuurbedrag is te groot om op te slaan.";
  if (text.includes("authentication_required")) return "Je bent niet aangemeld.";
  if (text.includes("company_membership_required")) return "Er is geen onderneming gevonden.";
  if (text.includes("draft_input_incomplete")) return "Vul de klant en beide datums in.";
  if (text.includes("permission denied")) return "Je hebt geen toegang om een concept op te slaan.";
  return "Het concept kon niet worden opgeslagen.";
}

export function mapOutgoingDraftUpdateError(message: string | undefined): string {
  const text = message ?? "";
  if (text.includes("stale_invoice_edit")) {
    return "Dit concept is elders gewijzigd. Herlaad de pagina voordat je verder wijzigt.";
  }
  if (text.includes("invoice_not_found")) return "Dit concept is niet gevonden.";
  if (text.includes("outgoing_draft_required")) return "Alleen een uitgaand concept kan worden gewijzigd.";
  if (text.includes("archived_customer")) return "Deze klant is gearchiveerd.";
  if (text.includes("customer_not_found") || text.includes("customer_company_mismatch")) {
    return "Deze klant is niet gevonden of hoort niet bij je onderneming.";
  }
  if (text.includes("draft_line_invalid") || text.includes("draft_lines_required")) return "Controleer de factuurregels.";
  if (text.includes("due_date_before_issue")) return "Vervaldatum mag niet vóór de factuurdatum liggen.";
  if (text.includes("draft_amount_overflow")) return "Het factuurbedrag is te groot om op te slaan.";
  if (text.includes("authentication_required")) return "Je bent niet aangemeld.";
  if (text.includes("company_membership_required")) return "Er is geen onderneming gevonden.";
  if (text.includes("draft_input_incomplete")) return "Vul de klant en beide datums in.";
  if (text.includes("permission denied")) return "Je hebt geen toegang om een concept te wijzigen.";
  return "Het concept kon niet worden bijgewerkt.";
}

export function mapOutgoingCancelError(message: string | undefined): string {
  const text = message ?? "";
  if (text.includes("invoice_not_found")) {
    return "Deze factuur werd niet gevonden of je hebt geen toegang.";
  }
  if (text.includes("invoice_cancel_not_allowed") || text.includes("invoice_sent_cannot_cancel")) {
    return "Deze factuur kan niet worden geannuleerd. Alleen conceptfacturen kunnen worden geannuleerd.";
  }
  if (text.includes("invoice_not_outgoing") || text.includes("outgoing_invoice_required")) {
    return "Alleen uitgaande facturen kunnen via deze actie worden geannuleerd.";
  }
  if (text.includes("authentication_required")) return "Je bent niet aangemeld.";
  if (text.includes("permission denied")) return "Je hebt geen toegang om deze factuur te annuleren.";
  return "Het concept kon niet worden geannuleerd.";
}

export function outgoingCancelErrorCode(message: string | undefined): string {
  const text = message ?? "";
  if (text.includes("invoice_not_found")) return "invoice_not_found";
  if (text.includes("invoice_cancel_not_allowed")) return "invoice_cancel_not_allowed";
  if (text.includes("invoice_sent_cannot_cancel")) return "invoice_sent_cannot_cancel";
  if (text.includes("invoice_not_outgoing")) return "invoice_not_outgoing";
  if (text.includes("outgoing_invoice_required")) return "outgoing_invoice_required";
  if (text.includes("authentication_required")) return "authentication_required";
  if (text.includes("permission denied")) return "permission_denied";
  return "unexpected";
}

export function outgoingNumberLabel(invoiceNumber: string | null, documentStatus: string): string {
  const number = invoiceNumber?.trim() ?? "";
  if (number) return number;
  if (documentStatus === "cancelled") return "Geannuleerd concept";
  if (documentStatus === "draft") return "Concept";
  return "—";
}

export function outgoingDraftUpdatePayload(
  invoiceId: string,
  expectedUpdatedAt: string,
  draft: InvoiceDraft,
): {
  p_invoice_id: string;
  p_customer_id: string;
  p_issue_date: string;
  p_due_date: string;
  p_lines: OutgoingDraftLinePayload[];
  p_expected_updated_at: string;
} {
  return {
    p_invoice_id: invoiceId,
    ...outgoingDraftPayload(draft),
    p_expected_updated_at: expectedUpdatedAt,
  };
}

/** Keep the database timestamp string unchanged, including microseconds. */
export function preserveUpdatedAt(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (value.trim() === "") return null;
  return value;
}

export function prepareOutgoingDraft(input: InvoiceDraftInput) {
  return validateInvoiceDraft(input);
}

function customerName(relation: OutgoingInvoiceRow["customers"]): string {
  const customer = Array.isArray(relation) ? relation[0] : relation;
  const name = customer?.name?.trim();
  return name ? name : "Onbekende klant";
}

function isBelgianVatRate(rate: number): rate is BelgianVatRate {
  return (BELGIAN_VAT_RATES as readonly number[]).includes(rate);
}

export function displayOutgoingInvoice(row: OutgoingInvoiceRow): DisplayInvoice {
  const lines = [...(row.invoice_lines ?? [])].sort((left, right) => left.position - right.position);
  const amounts = lines.map((line) => ({
    description: line.description,
    quantity: Number(line.quantity),
    unitPrice: Number(line.unit_price),
    vatRate: Number(line.vat_rate),
  }));
  const calculable = amounts.length > 0 && amounts.every((line) => isBelgianVatRate(line.vatRate) && Number.isFinite(line.quantity) && Number.isFinite(line.unitPrice));
  let totalCents: number | null = null;
  if (calculable) {
    try {
      totalCents = calculateInvoiceTotals(amounts.map((line) => ({ ...line, vatRate: line.vatRate as BelgianVatRate }))).totalCents;
    } catch {
      totalCents = null;
    }
  }

  const invoiceNumber = row.invoice_number?.trim() ? row.invoice_number.trim() : null;
  const isDraft = row.document_status === "draft";

  return {
    id: row.id,
    invoiceNumber,
    numberLabel: outgoingNumberLabel(invoiceNumber, row.document_status),
    customerName: customerName(row.customers),
    issueDate: row.issue_date,
    dueDate: row.due_date,
    documentStatus: row.document_status,
    statusLabel: statusLabels[row.document_status] ?? row.document_status,
    statusTone: statusTones[row.document_status] ?? "neutral",
    totalCents,
    canEdit: isDraft,
    canCancel: isDraft,
  };
}
