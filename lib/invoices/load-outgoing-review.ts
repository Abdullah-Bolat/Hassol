import type { SupabaseClient } from "@supabase/supabase-js";
import { calculateInvoiceTotals, type InvoiceTotals } from "@/lib/invoicing/calculate-invoice";
import { validateInvoiceDraft } from "@/lib/invoicing/validate-draft";
import { formatDraftDecimal } from "@/lib/invoices/draft-form";
import { displayOptionalText, mapOutgoingFinalizeError, preserveUpdatedAt } from "@/lib/invoices/outgoing-draft";

const invoiceIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type OutgoingPartyView = {
  name: string;
  vatNumber: string;
  enterpriseNumber: string;
  addressLine1: string;
  postalCode: string;
  city: string;
  countryCode: string;
  email: string;
};

export type OutgoingReviewLine = {
  position: number;
  description: string;
  quantity: string;
  unitCode: string;
  unitPrice: string;
  vatCategory: string;
  vatRate: string;
  discountRate: string;
  lineNetCents: number | null;
};

export type OutgoingReview = {
  invoiceId: string;
  updatedAt: string;
  customerUpdatedAt: string;
  companyUpdatedAt: string;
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
  blockers: string[];
  canFinalize: boolean;
};

export type LoadOutgoingReviewResult =
  | { status: "ok"; review: OutgoingReview }
  | { status: "not_found" }
  | { status: "not_reviewable" }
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
};

type LoadedInvoice = {
  id: string;
  customer_id: string | null;
  issue_date: string;
  due_date: string | null;
  updated_at: unknown;
  invoice_type: string;
  document_status: string;
  currency: string | null;
  payment_term_days: number | null;
  payment_instructions: string | null;
  buyer_reference: string | null;
  purchase_order_reference: string | null;
  notes: string | null;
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
  updated_at: unknown;
};

type LoadedCustomer = {
  id: string;
  name: string | null;
  vat_number: string | null;
  enterprise_number: string | null;
  address_line1: string | null;
  postal_code: string | null;
  city: string | null;
  country_code: string | null;
  email: string | null;
  archived_at: string | null;
  updated_at: unknown;
};

function text(value: string | null | undefined): string {
  return value?.trim() ?? "";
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

function sellerComplete(seller: OutgoingPartyView): boolean {
  return Boolean(seller.name && seller.vatNumber && seller.addressLine1 && seller.postalCode && seller.city && seller.countryCode && seller.email);
}

function buyerComplete(buyer: OutgoingPartyView): boolean {
  return Boolean(buyer.name && buyer.addressLine1 && buyer.postalCode && buyer.city && buyer.countryCode);
}

function uniqueMessages(messages: string[]): string[] {
  return [...new Set(messages)];
}

export async function loadOutgoingReviewWithClient(
  supabase: SupabaseClient,
  companyId: string,
  invoiceId: string,
): Promise<LoadOutgoingReviewResult> {
  if (!invoiceIdPattern.test(invoiceId)) return { status: "not_found" };

  const { data, error } = await supabase
    .from("invoices")
    .select(
      "id, customer_id, issue_date, due_date, updated_at, invoice_type, document_status, currency, payment_term_days, payment_instructions, buyer_reference, purchase_order_reference, notes, invoice_lines(position, description, quantity, unit_code, unit_price, vat_category, vat_rate, discount_rate)",
    )
    .eq("id", invoiceId)
    .eq("company_id", companyId)
    .eq("invoice_type", "outgoing")
    .maybeSingle();

  if (error) return { status: "error" };
  if (!data) return { status: "not_found" };

  const invoice = data as LoadedInvoice;
  if (invoice.invoice_type !== "outgoing") return { status: "not_found" };
  if (invoice.document_status !== "draft") return { status: "not_reviewable" };

  const updatedAt = preserveUpdatedAt(invoice.updated_at);
  if (!updatedAt) return { status: "error" };

  const { data: companyData, error: companyError } = await supabase
    .from("companies")
    .select(
      "legal_name, vat_number, enterprise_number, address_line1, postal_code, city, country_code, email, default_payment_term_days, default_currency, updated_at",
    )
    .eq("id", companyId)
    .maybeSingle();
  if (companyError) return { status: "error" };

  let customer: LoadedCustomer | null = null;
  if (invoice.customer_id) {
    const { data: customerData, error: customerError } = await supabase
      .from("customers")
      .select("id, name, vat_number, enterprise_number, address_line1, postal_code, city, country_code, email, archived_at, updated_at")
      .eq("id", invoice.customer_id)
      .eq("company_id", companyId)
      .maybeSingle();
    if (customerError) return { status: "error" };
    customer = (customerData as LoadedCustomer | null) ?? null;
  }

  const company = (companyData as LoadedCompany | null) ?? null;
  const customerUpdatedAt = preserveUpdatedAt(customer?.updated_at);
  const companyUpdatedAt = preserveUpdatedAt(company?.updated_at);
  if (!companyUpdatedAt || (invoice.customer_id && !customerUpdatedAt)) return { status: "error" };

  const seller = partyFromCompany(company);
  const buyer = partyFromCustomer(customer);
  const lines = [...(invoice.invoice_lines ?? [])].sort((left, right) => left.position - right.position);
  const blockers: string[] = [];

  if (customer?.archived_at) blockers.push(mapOutgoingFinalizeError("archived_customer"));
  if (!sellerComplete(seller)) blockers.push(mapOutgoingFinalizeError("invoice_seller_incomplete"));
  if (!invoice.customer_id || !customer || !buyerComplete(buyer)) {
    blockers.push(mapOutgoingFinalizeError("invoice_buyer_incomplete"));
  }
  if (!invoice.due_date || invoice.due_date < invoice.issue_date) {
    blockers.push(mapOutgoingFinalizeError("due_date_invalid"));
  }

  const parsed = validateInvoiceDraft({
    customerId: invoice.customer_id ?? "",
    issueDate: invoice.issue_date,
    dueDate: invoice.due_date ?? "",
    lines: lines.map((line) => ({
      description: line.description,
      quantity: Number(line.quantity),
      unitPrice: Number(line.unit_price),
      vatRate: Number(line.vat_rate),
      position: line.position,
    })),
  });

  const invalidStoredLine = lines.some((line) => {
    const discount = Number(line.discount_rate ?? 0);
    const category = text(line.vat_category) || "S";
    return discount !== 0 || category !== "S" || !text(line.description) || Number(line.quantity) <= 0 || Number(line.unit_price) < 0;
  });

  if (!parsed.ok || lines.length === 0 || invalidStoredLine) {
    blockers.push(mapOutgoingFinalizeError("invoice_lines_required"));
  }

  let preview: InvoiceTotals | null = null;
  if (parsed.ok) {
    try {
      preview = calculateInvoiceTotals(parsed.draft.lines);
    } catch {
      preview = null;
      blockers.push(mapOutgoingFinalizeError("invoice_line_invalid"));
    }
  }

  const paymentTermDays = invoice.payment_term_days ?? company?.default_payment_term_days ?? null;
  if (paymentTermDays !== 14 && paymentTermDays !== 30 && paymentTermDays !== 60) {
    blockers.push("De betalingstermijn is ongeldig.");
  }

  const reviewLines: OutgoingReviewLine[] = lines.map((line, index) => {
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
      lineNetCents: preview?.lines[index]?.netCents ?? null,
    };
  });

  return {
    status: "ok",
    review: {
      invoiceId: invoice.id,
      updatedAt,
      customerUpdatedAt: customerUpdatedAt ?? "",
      companyUpdatedAt,
      seller,
      buyer,
      issueDate: invoice.issue_date,
      dueDate: invoice.due_date,
      paymentTermDays,
      currency: text(invoice.currency) || text(company?.default_currency) || "EUR",
      paymentInstructions: text(invoice.payment_instructions),
      buyerReference: text(invoice.buyer_reference),
      purchaseOrderReference: text(invoice.purchase_order_reference),
      notes: text(invoice.notes),
      lines: reviewLines,
      preview,
      blockers: uniqueMessages(blockers),
      canFinalize: uniqueMessages(blockers).length === 0 && preview !== null,
    },
  };
}
