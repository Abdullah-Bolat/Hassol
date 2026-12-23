import type { DisplayInvoice } from "@/lib/invoices/outgoing-draft";

export const outgoingStatusFilters = [
  { value: "", label: "Alle", status: null },
  { value: "concept", label: "Concept", status: "draft" },
  { value: "gefinaliseerd", label: "Gefinaliseerd", status: "finalized" },
  { value: "verzonden", label: "Verzonden", status: "sent" },
  { value: "geannuleerd", label: "Geannuleerd", status: "cancelled" },
] as const;

export type OutgoingListFilters = {
  q: string;
  status: string;
  from: string;
  to: string;
};

export type OutgoingListSummary = {
  visibleCount: number;
  activeTotalCents: number;
};

const isoDatePattern = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseIsoDate(value: string | undefined): string {
  const text = value?.trim() ?? "";
  const match = isoDatePattern.exec(text);
  if (!match) return "";
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) return "";
  return text;
}

export function outgoingStatusFromParam(value: string | undefined): string {
  const text = value?.trim() ?? "";
  return outgoingStatusFilters.some((filter) => filter.value === text) ? text : "";
}

export function parseOutgoingListFilters(params: {
  q?: string;
  status?: string;
  from?: string;
  to?: string;
}): OutgoingListFilters {
  return {
    q: params.q?.trim() ?? "",
    status: outgoingStatusFromParam(params.status),
    from: parseIsoDate(params.from),
    to: parseIsoDate(params.to),
  };
}

export function outgoingListHref(filters: Partial<OutgoingListFilters> & { notice?: string }): string {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.status) params.set("status", filters.status);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.notice) params.set("notice", filters.notice);
  const value = params.toString();
  return value ? `/outgoing?${value}` : "/outgoing";
}

export function hasOutgoingListFilters(filters: OutgoingListFilters): boolean {
  return Boolean(filters.q || filters.status || filters.from || filters.to);
}

export function invalidOutgoingDateRange(filters: OutgoingListFilters): boolean {
  return Boolean(filters.from && filters.to && filters.from > filters.to);
}

function matchesSearch(invoice: DisplayInvoice, query: string): boolean {
  if (!query) return true;
  const needle = query.toLocaleLowerCase("nl-BE");
  if (invoice.customerName.toLocaleLowerCase("nl-BE").includes(needle)) return true;
  if (invoice.invoiceNumber && invoice.invoiceNumber.toLocaleLowerCase("nl-BE").includes(needle)) return true;
  return false;
}

function matchesStatus(invoice: DisplayInvoice, status: string): boolean {
  if (!status) return true;
  const selected = outgoingStatusFilters.find((filter) => filter.value === status);
  return selected?.status ? invoice.documentStatus === selected.status : true;
}

function matchesIssueDate(invoice: DisplayInvoice, from: string, to: string): boolean {
  if (from && invoice.issueDate < from) return false;
  if (to && invoice.issueDate > to) return false;
  return true;
}

export function filterOutgoingInvoices(invoices: DisplayInvoice[], filters: OutgoingListFilters): DisplayInvoice[] {
  if (invalidOutgoingDateRange(filters)) return [];
  return invoices.filter(
    (invoice) =>
      matchesSearch(invoice, filters.q) && matchesStatus(invoice, filters.status) && matchesIssueDate(invoice, filters.from, filters.to),
  );
}

export function summarizeOutgoingInvoices(invoices: DisplayInvoice[]): OutgoingListSummary {
  return {
    visibleCount: invoices.length,
    activeTotalCents: invoices.reduce((sum, invoice) => {
      if (invoice.documentStatus === "cancelled") return sum;
      return sum + (invoice.totalCents ?? 0);
    }, 0),
  };
}
