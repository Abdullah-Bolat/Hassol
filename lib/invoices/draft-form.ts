import type { BelgianVatRate } from "@/lib/invoicing/calculate-invoice";
import { parseDecimalInput } from "@/lib/invoicing/money";
import type { InvoiceDraftInput } from "@/lib/invoicing/validate-draft";
import type { CustomerOption } from "@/lib/invoices/queries";

export type DraftFormLine = {
  description: string;
  quantity: string;
  price: string;
  vat: BelgianVatRate;
};

export type OutgoingDraftFormValues = {
  invoiceId: string;
  customerId: string;
  issueDate: string;
  dueDate: string;
  expectedUpdatedAt: string;
  lines: DraftFormLine[];
  archivedCustomer: { id: string; name: string } | null;
};

export const emptyDraftLine = (): DraftFormLine => ({ description: "", quantity: "1", price: "0", vat: 21 });

export function formatDraftDecimal(value: number | string): string {
  const raw = typeof value === "string" ? value.trim() : String(value);
  if (!/^-?\d+(\.\d+)?$/.test(raw)) return raw;
  if (!raw.includes(".")) return raw;
  return raw.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

export function draftInputFromForm(customerId: string, issueDate: string, dueDate: string, lines: DraftFormLine[]): InvoiceDraftInput {
  return {
    customerId,
    issueDate,
    dueDate,
    lines: lines.map((line, index) => ({
      description: line.description,
      quantity: parseDecimalInput(line.quantity),
      unitPrice: parseDecimalInput(line.price),
      vatRate: line.vat,
      position: index + 1,
    })),
  };
}

export function addDraftLine(lines: DraftFormLine[]): DraftFormLine[] {
  return [...lines, emptyDraftLine()];
}

export function removeDraftLine(lines: DraftFormLine[], index: number): DraftFormLine[] {
  return lines.filter((_, current) => current !== index);
}

export function moveDraftLine(lines: DraftFormLine[], index: number, direction: -1 | 1): DraftFormLine[] {
  const target = index + direction;
  if (index < 0 || target < 0 || index >= lines.length || target >= lines.length) return lines;
  const next = [...lines];
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved);
  return next;
}

export function updateDraftLine(lines: DraftFormLine[], index: number, patch: Partial<DraftFormLine>): DraftFormLine[] {
  return lines.map((line, current) => (current === index ? { ...line, ...patch } : line));
}

export function customerOptionsForDraft(customers: CustomerOption[], archivedCustomer: { id: string; name: string } | null): CustomerOption[] {
  if (!archivedCustomer) return customers;
  if (customers.some((customer) => customer.id === archivedCustomer.id)) return customers;
  return [...customers, { id: archivedCustomer.id, name: `${archivedCustomer.name} (gearchiveerd)` }];
}

export const ARCHIVED_DRAFT_CUSTOMER_MESSAGE =
  "De geselecteerde klant is gearchiveerd. Kies een actieve klant om het concept op te slaan.";
