import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { displayOutgoingInvoice, type DisplayInvoice, type OutgoingInvoiceRow } from "./outgoing-draft";
import {
  filterOutgoingInvoices,
  parseOutgoingListFilters,
  summarizeOutgoingInvoices,
} from "./outgoing-list";

function invoice(overrides: Partial<OutgoingInvoiceRow> & Pick<OutgoingInvoiceRow, "id" | "document_status">): DisplayInvoice {
  return displayOutgoingInvoice({
    invoice_number: null,
    issue_date: "2026-12-10",
    due_date: "2026-12-24",
    customers: { name: "Kantoor Noord BV" },
    invoice_lines: [{ position: 1, description: "Regel", quantity: 1, unit_price: 100, vat_rate: 21 }],
    ...overrides,
  });
}

const draft = invoice({ id: "draft-1", document_status: "draft", customers: { name: "Kantoor Noord BV" } });
const numbered = invoice({
  id: "final-1",
  document_status: "finalized",
  invoice_number: "2026-0008",
  issue_date: "2026-12-12",
  customers: { name: "An Peeters" },
  invoice_lines: [{ position: 1, description: "Regel", quantity: 2, unit_price: 50, vat_rate: 21 }],
});
const sent = invoice({
  id: "sent-1",
  document_status: "sent",
  invoice_number: "2026-0009",
  issue_date: "2026-12-18",
  customers: { name: "Mila Janssens" },
});
const cancelledDraft = invoice({
  id: "cancel-1",
  document_status: "cancelled",
  issue_date: "2026-12-20",
  customers: { name: "Sprint Drie BV" },
});
const invoices = [draft, numbered, sent, cancelledDraft];

describe("outgoing invoice list filters", () => {
  it("searches by customer name and invoice number", () => {
    const byCustomer = filterOutgoingInvoices(invoices, parseOutgoingListFilters({ q: "noord" }));
    const byNumber = filterOutgoingInvoices(invoices, parseOutgoingListFilters({ q: "2026-0008" }));
    const draftByCustomer = filterOutgoingInvoices(invoices, parseOutgoingListFilters({ q: "Kantoor" }));

    assert.deepEqual(
      byCustomer.map((row) => row.id),
      ["draft-1"],
    );
    assert.deepEqual(
      byNumber.map((row) => row.id),
      ["final-1"],
    );
    assert.equal(draftByCustomer[0]?.numberLabel, "Concept");
    assert.equal(draftByCustomer[0]?.invoiceNumber, null);
  });

  it("does not treat Concept as an invoice number for drafts without a number", () => {
    const result = filterOutgoingInvoices(invoices, parseOutgoingListFilters({ q: "Concept" }));
    assert.equal(result.length, 0);
  });

  it("filters by invoice status", () => {
    assert.deepEqual(
      filterOutgoingInvoices(invoices, parseOutgoingListFilters({ status: "concept" })).map((row) => row.id),
      ["draft-1"],
    );
    assert.deepEqual(
      filterOutgoingInvoices(invoices, parseOutgoingListFilters({ status: "gefinaliseerd" })).map((row) => row.id),
      ["final-1"],
    );
    assert.deepEqual(
      filterOutgoingInvoices(invoices, parseOutgoingListFilters({ status: "verzonden" })).map((row) => row.id),
      ["sent-1"],
    );
    assert.deepEqual(
      filterOutgoingInvoices(invoices, parseOutgoingListFilters({ status: "geannuleerd" })).map((row) => row.id),
      ["cancel-1"],
    );
  });

  it("filters by issue date period using ISO dates", () => {
    const result = filterOutgoingInvoices(invoices, parseOutgoingListFilters({ from: "2026-12-12", to: "2026-12-18" }));
    assert.deepEqual(
      result.map((row) => row.id),
      ["final-1", "sent-1"],
    );
  });

  it("combines search, status and date filters", () => {
    const result = filterOutgoingInvoices(
      invoices,
      parseOutgoingListFilters({ q: "Peeters", status: "gefinaliseerd", from: "2026-12-01", to: "2026-12-15" }),
    );
    assert.deepEqual(
      result.map((row) => row.id),
      ["final-1"],
    );
  });

  it("excludes cancelled invoices from the active financial total", () => {
    const summary = summarizeOutgoingInvoices(invoices);
    assert.equal(summary.visibleCount, 4);
    assert.equal(summary.activeTotalCents, 12100 + 12100 + 12100);
    assert.equal(cancelledDraft.totalCents, 12100);

    const cancelledOnly = summarizeOutgoingInvoices([cancelledDraft]);
    assert.equal(cancelledOnly.visibleCount, 1);
    assert.equal(cancelledOnly.activeTotalCents, 0);
  });

  it("keeps invoice amounts calculated from the lines", () => {
    assert.equal(draft.totalCents, 12100);
    assert.equal(numbered.totalCents, 12100);
    const page = readFileSync(new URL("../../app/(workspace)/outgoing/page.tsx", import.meta.url), "utf8");
    assert.match(page, /invoice\.totalCents/);
    assert.match(page, /formatEurFromCents/);
    assert.doesNotMatch(page, /subtotal/);
    assert.doesNotMatch(page, /vat_total/);
  });
});

describe("outgoing list presentation", () => {
  it("shows status badges, draft actions and the cancelled number label", () => {
    const page = readFileSync(new URL("../../app/(workspace)/outgoing/page.tsx", import.meta.url), "utf8");
    assert.match(page, /status-badge/);
    assert.match(page, /invoice\.canCancel/);
    assert.match(page, /Annuleren|CancelDraftButton/);
    assert.match(page, /Bewerken/);
    assert.equal(cancelledDraft.numberLabel, "Geannuleerd concept");
    assert.equal(draft.statusTone, "neutral");
    assert.equal(numbered.statusTone, "success");
    assert.equal(sent.statusTone, "success");
    assert.equal(cancelledDraft.statusTone, "danger");
  });
});
