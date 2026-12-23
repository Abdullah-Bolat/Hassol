import type { SupabaseClient } from "@supabase/supabase-js";
import { calculateInvoiceTotals, BELGIAN_VAT_RATES, type BelgianVatRate, type InvoiceTotals } from "@/lib/invoicing/calculate-invoice";
import { formatDraftDecimal } from "@/lib/invoices/draft-form";
import {
  displayOptionalText,
  persistedEuroToCents,
  usesHistoricalInvoiceData,
} from "@/lib/invoices/outgoing-draft";
import type { OutgoingPartyView, OutgoingReviewLine } from "@/lib/invoices/load-outgoing-review";

const invoiceIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PersistedVatRow = {
  rate: number;
  taxableCents: number;
  vatCents: number;
};

export type OutgoingInvoiceDetail = {
  invoiceId: string;
  documentStatus: string;
  invoiceNumber: string | null;
  seller: OutgoingPartyView;
  buyer: OutgoingPartyView;
  issueDate: string;
  dueDate: string | null;
  paymentTermDays: number | null;
  currency: string;
  paymentInstructions: string;
  buyerReference: string;
  purchaseOrderReference: string;
  notes: string;
  lines: OutgoingReviewLine[];
  preview: InvoiceTotals | null;
  persistedSubtotalCents: number | null;
  persistedVatTotalCents: number | null;
  persistedTotalCents: number | null;
  persistedVatBreakdown: PersistedVatRow[] | null;
  finalizedAt: string | null;
  sentAt: string | null;
  cancelledAt: string | null;
  canEdit: boolean;
  canReview: boolean;
  canCancel: boolean;
  historical: boolean;
};

export type LoadOutgoingInvoiceResult =
  | { status: "ok"; invoice: OutgoingInvoiceDetail }
  | { status: "not_found" }
  | { status: "error" };

type LoadedLine = {
  position: number;
  description: string;
  quantity: number | string;
  unit_code: string | null;
  unit_price: number | string;
  vat_category: string | null;
  vat_rate: number | string;
  discount_rate: number | string | null;
  line_net_amount: number | string | null;
};

type LoadedInvoice = {
  id: string;
  customer_id: string | null;
  invoice_number: string | null;
  issue_date: string;
  due_date: string | null;
  invoice_type: string;
  document_status: string;
  currency: string | null;
  subtotal: number | string | null;
  vat_total: number | string | null;
  total: number | string | null;
  vat_breakdown: unknown;
  payment_term_days: number | null;
  payment_instructions: string | null;
  buyer_reference: string | null;
  purchase_order_reference: string | null;
  notes: string | null;
  seller_snapshot: unknown;
  buyer_snapshot: unknown;
  finalized_at: unknown;
  sent_at: unknown;
  cancelled_at: unknown;
  invoice_lines: LoadedLine[] | null;
};

type LoadedCompany = {
  legal_name: string | null;
  vat_number: string | null;
  enterprise_number: string | null;
  address_line1: string | null;
  postal_code: string | null;
  city: string | null;
  country_code: string | null;
  email: string | null;
  default_payment_term_days: number | null;
  default_currency: string | null;
};

type LoadedCustomer = {
  name: string | null;
  vat_number: string | null;
  enterprise_number: string | null;
  address_line1: string | null;
  postal_code: string | null;
  city: string | null;
  country_code: string | null;
  email: string | null;
};

function isBelgianVatRate(rate: number): rate is BelgianVatRate {
  return (BELGIAN_VAT_RATES as readonly number[]).includes(rate);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function snapshotField(snapshot: unknown, key: string): string {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return "";
  return text((snapshot as Record<string, unknown>)[key]);
}

function partyFromSnapshot(snapshot: unknown, nameKey: "legal_name" | "name"): OutgoingPartyView {
  return {
    name: snapshotField(snapshot, nameKey),
    vatNumber: snapshotField(snapshot, "vat_number"),
    enterpriseNumber: snapshotField(snapshot, "enterprise_number"),
    addressLine1: snapshotField(snapshot, "address_line1"),
    postalCode: snapshotField(snapshot, "postal_code"),
    city: snapshotField(snapshot, "city"),
    countryCode: snapshotField(snapshot, "country_code"),
    email: snapshotField(snapshot, "email"),
  };
}

function partyFromCompany(company: LoadedCompany | null): OutgoingPartyView {
  return {
    name: text(company?.legal_name),
    vatNumber: text(company?.vat_number),
    enterpriseNumber: text(company?.enterprise_number),
    addressLine1: text(company?.address_line1),
    postalCode: text(company?.postal_code),
    city: text(company?.city),
    countryCode: text(company?.country_code),
    email: text(company?.email),
  };
}

function partyFromCustomer(customer: LoadedCustomer | null): OutgoingPartyView {
  return {
    name: text(customer?.name),
    vatNumber: text(customer?.vat_number),
    enterpriseNumber: text(customer?.enterprise_number),
    addressLine1: text(customer?.address_line1),
    postalCode: text(customer?.postal_code),
    city: text(customer?.city),
    countryCode: text(customer?.country_code),
    email: text(customer?.email),
  };
}

function timestampText(value: unknown): string | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  return value;
}

export function parsePersistedVatBreakdown(value: unknown): PersistedVatRow[] | null {
  if (!Array.isArray(value)) return null;
  const rows: PersistedVatRow[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const record = item as Record<string, unknown>;
    const rate = Number(record.rate);
    const taxableCents = persistedEuroToCents(record.taxable);
    const vatCents = persistedEuroToCents(record.vat);
    if (!Number.isFinite(rate) || taxableCents === null || vatCents === null) return null;
    rows.push({ rate, taxableCents, vatCents });
  }
  return rows;
}

export async function loadOutgoingInvoiceWithClient(
  supabase: SupabaseClient,
  companyId: string,
  invoiceId: string,
): Promise<LoadOutgoingInvoiceResult> {
  if (!invoiceIdPattern.test(invoiceId)) return { status: "not_found" };

  const { data, error } = await supabase
    .from("invoices")
    .select(
      "id, customer_id, invoice_number, issue_date, due_date, invoice_type, document_status, currency, subtotal, vat_total, total, vat_breakdown, payment_term_days, payment_instructions, buyer_reference, purchase_order_reference, notes, seller_snapshot, buyer_snapshot, finalized_at, sent_at, cancelled_at, invoice_lines(position, description, quantity, unit_code, unit_price, vat_category, vat_rate, discount_rate, line_net_amount)",
    )
    .eq("id", invoiceId)
    .eq("company_id", companyId)
    .eq("invoice_type", "outgoing")
    .maybeSingle();

  if (error) return { status: "error" };
  if (!data) return { status: "not_found" };

  const invoice = data as LoadedInvoice;
  if (invoice.invoice_type !== "outgoing") return { status: "not_found" };

  const historical = usesHistoricalInvoiceData(invoice.document_status);
  let seller: OutgoingPartyView;
  let buyer: OutgoingPartyView;
  let paymentTermDays = invoice.payment_term_days;
  let currency = text(invoice.currency) || "EUR";

  if (historical) {
    if (!invoice.seller_snapshot || !invoice.buyer_snapshot) return { status: "error" };
    seller = partyFromSnapshot(invoice.seller_snapshot, "legal_name");
    buyer = partyFromSnapshot(invoice.buyer_snapshot, "name");
  } else {
    const { data: companyData, error: companyError } = await supabase
      .from("companies")
      .select(
        "legal_name, vat_number, enterprise_number, address_line1, postal_code, city, country_code, email, default_payment_term_days, default_currency",
      )
      .eq("id", companyId)
      .maybeSingle();
    if (companyError) return { status: "error" };

    let customer: LoadedCustomer | null = null;
    if (invoice.customer_id) {
      const { data: customerData, error: customerError } = await supabase
        .from("customers")
        .select("name, vat_number, enterprise_number, address_line1, postal_code, city, country_code, email")
        .eq("id", invoice.customer_id)
        .eq("company_id", companyId)
        .maybeSingle();
      if (customerError) return { status: "error" };
      customer = (customerData as LoadedCustomer | null) ?? null;
    }

    const company = (companyData as LoadedCompany | null) ?? null;
    seller = partyFromCompany(company);
    buyer = partyFromCustomer(customer);
    paymentTermDays = invoice.payment_term_days ?? company?.default_payment_term_days ?? null;
    currency = text(invoice.currency) || text(company?.default_currency) || "EUR";
  }

  const lines = [...(invoice.invoice_lines ?? [])].sort((left, right) => left.position - right.position);
  let preview: InvoiceTotals | null = null;
  if (!historical) {
    const amounts = lines.map((line) => ({
      description: line.description,
      quantity: Number(line.quantity),
      unitPrice: Number(line.unit_price),
      vatRate: Number(line.vat_rate),
    }));
    if (amounts.length > 0 && amounts.every((line) => isBelgianVatRate(line.vatRate))) {
      try {
        preview = calculateInvoiceTotals(amounts.map((line) => ({ ...line, vatRate: line.vatRate as BelgianVatRate })));
      } catch {
        preview = null;
      }
    }
  }

  const persistedSubtotalCents = historical ? persistedEuroToCents(invoice.subtotal) : null;
  const persistedVatTotalCents = historical ? persistedEuroToCents(invoice.vat_total) : null;
  const persistedTotalCents = historical ? persistedEuroToCents(invoice.total) : null;
  const persistedVatBreakdown = historical ? parsePersistedVatBreakdown(invoice.vat_breakdown) : null;
  if (historical && (persistedSubtotalCents === null || persistedVatTotalCents === null || persistedTotalCents === null || persistedVatBreakdown === null)) {
    return { status: "error" };
  }

  const isDraft = invoice.document_status === "draft";

  return {
    status: "ok",
    invoice: {
      invoiceId: invoice.id,
      documentStatus: invoice.document_status,
      invoiceNumber: invoice.invoice_number?.trim() ? invoice.invoice_number.trim() : null,
      seller,
      buyer,
      issueDate: invoice.issue_date,
      dueDate: invoice.due_date,
      paymentTermDays,
      currency,
      paymentInstructions: text(invoice.payment_instructions),
      buyerReference: text(invoice.buyer_reference),
      purchaseOrderReference: text(invoice.purchase_order_reference),
      notes: text(invoice.notes),
      lines: lines.map((line, index) => {
        const storedNet = historical ? persistedEuroToCents(line.line_net_amount) : (preview?.lines[index]?.netCents ?? null);
        const vatRate = Number(line.vat_rate);
        return {
          position: line.position,
          description: text(line.description),
          quantity: formatDraftDecimal(line.quantity),
          unitCode: displayOptionalText(line.unit_code),
          unitPrice: formatDraftDecimal(line.unit_price),
          vatCategory: displayOptionalText(line.vat_category),
          vatRate: Number.isFinite(vatRate) ? String(vatRate) : "—",
          discountRate: formatDraftDecimal(line.discount_rate ?? 0),
          lineNetCents: storedNet,
        };
      }),
      preview,
      persistedSubtotalCents,
      persistedVatTotalCents,
      persistedTotalCents,
      persistedVatBreakdown,
      finalizedAt: timestampText(invoice.finalized_at),
      sentAt: timestampText(invoice.sent_at),
      cancelledAt: timestampText(invoice.cancelled_at),
      canEdit: isDraft,
      canReview: isDraft,
      canCancel: isDraft,
      historical,
    },
  };
}
