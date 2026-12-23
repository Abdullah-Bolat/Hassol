import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { calculateInvoiceTotals } from "@/lib/invoicing/calculate-invoice";
import {
  addDraftLine,
  customerOptionsForDraft,
  draftInputFromForm,
  moveDraftLine,
  removeDraftLine,
  updateDraftLine,
} from "./draft-form";
import { loadOutgoingDraftWithClient } from "./load-outgoing-draft";
import { displayOutgoingInvoice, mapOutgoingDraftUpdateError, preserveUpdatedAt } from "./outgoing-draft";
import { updateOutgoingDraftWithClient } from "./update-outgoing-draft";

const invoiceId = "22000000-0000-0000-0000-0000000000b1";
const customerId = "11000000-0000-0000-0000-0000000000a1";
const otherCustomerId = "11000000-0000-0000-0000-0000000000a2";
const companyId = "0a4daadc-9bbc-4b29-b739-4c36d36a9704";
const updatedAt = "2026-12-23T10:15:30.123456+00:00";

const loadedRow = {
  id: invoiceId,
  customer_id: customerId,
  issue_date: "2026-12-10",
  due_date: "2026-12-24",
  updated_at: updatedAt,
  invoice_type: "outgoing",
  document_status: "draft",
  customers: { id: customerId, name: "Kantoor Noord BV", archived_at: null },
  invoice_lines: [
    { position: 2, description: "Materiaal", quantity: "2.000", unit_price: "10.5000", vat_rate: "6.00" },
    { position: 1, description: "Consultancy", quantity: "1.000", unit_price: "850.0000", vat_rate: "21.00" },
  ],
};

function fakeLoader(row: unknown, error: { message: string } | null = null) {
  const filters: Record<string, unknown> = {};
  const builder = {
    select() {
      return builder;
    },
    eq(column: string, value: unknown) {
      filters[column] = value;
      return builder;
    },
    maybeSingle() {
      return Promise.resolve({ data: row, error });
    },
  };
  return {
    filters,
    from(table: string) {
      filters.table = table;
      return builder;
    },
  };
}

function fakeRpc(handler: (name: string, args: unknown) => { data: unknown; error: { message: string } | null }) {
  return {
    rpc(name: string, args: unknown) {
      return Promise.resolve(handler(name, args));
    },
  };
}

describe("loading an existing outgoing draft", () => {
  it("loads the company draft and keeps the original updated_at string", async () => {
    const supabase = fakeLoader(loadedRow);
    const result = await loadOutgoingDraftWithClient(supabase as never, companyId, invoiceId);

    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.draft.invoiceId, invoiceId);
    assert.equal(result.draft.customerId, customerId);
    assert.equal(result.draft.issueDate, "2026-12-10");
    assert.equal(result.draft.dueDate, "2026-12-24");
    assert.equal(result.draft.expectedUpdatedAt, updatedAt);
    assert.equal(result.draft.expectedUpdatedAt.includes("123456"), true);
    assert.deepEqual(result.draft.lines, [
      { description: "Consultancy", quantity: "1", price: "850", vat: 21 },
      { description: "Materiaal", quantity: "2", price: "10.5", vat: 6 },
    ]);
    assert.equal(supabase.filters.table, "invoices");
    assert.equal(supabase.filters.id, invoiceId);
    assert.equal(supabase.filters.company_id, companyId);
    assert.equal(supabase.filters.invoice_type, "outgoing");
  });

  it("prepopulates customer, dates and invoice lines from the loaded draft", async () => {
    const result = await loadOutgoingDraftWithClient(fakeLoader(loadedRow) as never, companyId, invoiceId);
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    const input = draftInputFromForm(result.draft.customerId, result.draft.issueDate, result.draft.dueDate, result.draft.lines);
    assert.equal(input.customerId, customerId);
    assert.equal(input.issueDate, "2026-12-10");
    assert.equal(input.dueDate, "2026-12-24");
    assert.deepEqual(input.lines, [
      { description: "Consultancy", quantity: 1, unitPrice: 850, vatRate: 21, position: 1 },
      { description: "Materiaal", quantity: 2, unitPrice: 10.5, vatRate: 6, position: 2 },
    ]);
  });

  it("keeps an archived customer visible on the existing draft", async () => {
    const result = await loadOutgoingDraftWithClient(
      fakeLoader({
        ...loadedRow,
        customers: { id: customerId, name: "An Peeters", archived_at: "2026-12-01T00:00:00+00:00" },
      }) as never,
      companyId,
      invoiceId,
    );
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.deepEqual(result.draft.archivedCustomer, { id: customerId, name: "An Peeters" });
    const options = customerOptionsForDraft([{ id: otherCustomerId, name: "Kantoor Noord BV" }], result.draft.archivedCustomer);
    assert.equal(options.some((customer) => customer.id === customerId && customer.name.includes("gearchiveerd")), true);
  });
});

describe("editing draft fields and lines", () => {
  const start = [
    { description: "Consultancy", quantity: "1", price: "850", vat: 21 as const },
    { description: "Materiaal", quantity: "2", price: "10.5", vat: 6 as const },
  ];

  it("edits the customer, dates, quantity, price and VAT", () => {
    const editedLines = updateDraftLine(start, 0, { quantity: "3", price: "100", vat: 12 });
    const input = draftInputFromForm(otherCustomerId, "2026-12-11", "2026-12-31", editedLines);
    assert.equal(input.customerId, otherCustomerId);
    assert.equal(input.issueDate, "2026-12-11");
    assert.equal(input.dueDate, "2026-12-31");
    assert.deepEqual(input.lines[0], { description: "Consultancy", quantity: 3, unitPrice: 100, vatRate: 12, position: 1 });
  });

  it("adds, removes and reorders lines", () => {
    const added = addDraftLine(start);
    assert.equal(added.length, 3);
    const removed = removeDraftLine(added, 1);
    assert.deepEqual(
      removed.map((line) => line.description),
      ["Consultancy", ""],
    );
    const reordered = moveDraftLine(start, 1, -1);
    const input = draftInputFromForm(customerId, "2026-12-10", "2026-12-24", reordered);
    assert.deepEqual(
      input.lines.map((line) => ({ description: line.description, position: line.position })),
      [
        { description: "Materiaal", position: 1 },
        { description: "Consultancy", position: 2 },
      ],
    );
  });

  it("recalculates totals after editing", () => {
    const edited = updateDraftLine(start, 0, { quantity: "1", price: "100", vat: 21 });
    const input = draftInputFromForm(customerId, "2026-12-10", "2026-12-24", [edited[0]]);
    const totals = calculateInvoiceTotals(
      input.lines.map((line) => ({
        description: line.description,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        vatRate: line.vatRate as 0 | 6 | 12 | 21,
      })),
    );
    assert.equal(totals.subtotalCents, 10000);
    assert.equal(totals.vatTotalCents, 2100);
    assert.equal(totals.totalCents, 12100);
  });
});

describe("saving an edited draft", () => {
  const validInput = {
    customerId,
    issueDate: "2026-12-10",
    dueDate: "2026-12-24",
    lines: [{ position: 1, description: "TEST - Sprint 4 draft", quantity: 1, unitPrice: 100, vatRate: 21 }],
  };

  it("saves through update_outgoing_invoice_draft with the exact updated_at string", async () => {
    let called: { name: string; args: Record<string, unknown> } | undefined;
    const supabase = fakeRpc((name, args) => {
      called = { name, args: args as Record<string, unknown> };
      return { data: invoiceId, error: null };
    });

    const result = await updateOutgoingDraftWithClient(supabase as never, invoiceId, updatedAt, validInput);
    assert.equal(result.ok, true);
    assert.equal(called?.name, "update_outgoing_invoice_draft");
    assert.deepEqual(called?.args, {
      p_invoice_id: invoiceId,
      p_customer_id: customerId,
      p_issue_date: "2026-12-10",
      p_due_date: "2026-12-24",
      p_lines: [{ description: "TEST - Sprint 4 draft", quantity: 1, unitPrice: 100, vatRate: 21, position: 1 }],
      p_expected_updated_at: updatedAt,
    });
    assert.equal(called?.args.p_expected_updated_at, updatedAt);
    assert.equal("company_id" in (called?.args ?? {}), false);
  });

  it("does not convert updated_at through a JavaScript Date", () => {
    const preserved = preserveUpdatedAt(updatedAt);
    assert.equal(preserved, updatedAt);
    const sources = [
      readFileSync(new URL("./load-outgoing-draft.ts", import.meta.url), "utf8"),
      readFileSync(new URL("./update-outgoing-draft.ts", import.meta.url), "utf8"),
      readFileSync(new URL("./outgoing-draft.ts", import.meta.url), "utf8"),
      readFileSync(new URL("../../components/invoices/new-invoice-form.tsx", import.meta.url), "utf8"),
    ];
    for (const source of sources) {
      assert.doesNotMatch(source, /toISOString/);
      assert.doesNotMatch(source, /new Date\(/);
    }
  });

  it("explains a stale edit and does not treat it as success", async () => {
    const supabase = fakeRpc(() => ({ data: null, error: { message: "stale_invoice_edit" } }));
    const result = await updateOutgoingDraftWithClient(supabase as never, invoiceId, updatedAt, validInput);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.match(result.formError ?? "", /elders gewijzigd/);
      assert.match(result.formError ?? "", /Herlaad/);
    }
  });

  it("maps archived and cross-company customer errors", async () => {
    const archived = await updateOutgoingDraftWithClient(
      fakeRpc(() => ({ data: null, error: { message: "archived_customer" } })) as never,
      invoiceId,
      updatedAt,
      validInput,
    );
    const missing = await updateOutgoingDraftWithClient(
      fakeRpc(() => ({ data: null, error: { message: "customer_not_found" } })) as never,
      invoiceId,
      updatedAt,
      validInput,
    );
    assert.equal(archived.ok, false);
    assert.equal(missing.ok, false);
    if (!archived.ok) assert.equal(archived.formError, "Deze klant is gearchiveerd.");
    if (!missing.ok) assert.equal(missing.formError, "Deze klant is niet gevonden of hoort niet bij je onderneming.");
  });

  it("preserves the submitted form values when saving fails", async () => {
    const input = { ...validInput, lines: [...validInput.lines] };
    const snapshot = structuredClone(input);
    const result = await updateOutgoingDraftWithClient(
      fakeRpc(() => ({ data: null, error: { message: "stale_invoice_edit" } })) as never,
      invoiceId,
      updatedAt,
      input,
    );
    assert.equal(result.ok, false);
    assert.deepEqual(input, snapshot);

    const form = readFileSync(new URL("../../components/invoices/new-invoice-form.tsx", import.meta.url), "utf8");
    assert.match(form, /if \(!saved\.ok\)/);
    assert.match(form, /setFormError\(saved\.formError/);
    assert.doesNotMatch(form, /setLines\(\[\]\)/);
    assert.doesNotMatch(form, /setCustomerId\(""\)/);
  });
});

describe("rejecting invoices that cannot be edited", () => {
  it("rejects finalized, sent and cancelled invoices", async () => {
    for (const status of ["finalized", "sent", "cancelled"]) {
      const result = await loadOutgoingDraftWithClient(
        fakeLoader({ ...loadedRow, document_status: status }) as never,
        companyId,
        invoiceId,
      );
      assert.equal(result.status, "not_editable");
    }
  });

  it("hides another company's invoice", async () => {
    const result = await loadOutgoingDraftWithClient(fakeLoader(null) as never, companyId, invoiceId);
    assert.equal(result.status, "not_found");
  });

  it("shows an edit action only for drafts", () => {
    const draft = displayOutgoingInvoice({
      id: invoiceId,
      invoice_number: null,
      issue_date: "2026-12-10",
      due_date: "2026-12-24",
      document_status: "draft",
      customers: { name: "Kantoor Noord BV" },
      invoice_lines: [{ position: 1, description: "Regel", quantity: 1, unit_price: 100, vat_rate: 21 }],
    });
    const finalized = displayOutgoingInvoice({
      id: invoiceId,
      invoice_number: "2026-0001",
      issue_date: "2026-12-10",
      due_date: "2026-12-24",
      document_status: "finalized",
      customers: { name: "Kantoor Noord BV" },
      invoice_lines: [{ position: 1, description: "Regel", quantity: 1, unit_price: 100, vat_rate: 21 }],
    });
    assert.equal(draft.canEdit, true);
    assert.equal(finalized.canEdit, false);

    const page = readFileSync(new URL("../../app/(workspace)/outgoing/page.tsx", import.meta.url), "utf8");
    assert.match(page, /invoice\.canEdit/);
    assert.match(page, /Bewerken/);
    assert.match(page, /invoice\.numberLabel/);
    assert.doesNotMatch(page, />\s*\{invoice\.id\}\s*</);
  });
});

describe("update error messages", () => {
  it("maps the required database identifiers to Dutch", () => {
    assert.equal(mapOutgoingDraftUpdateError("invoice_not_found"), "Dit concept is niet gevonden.");
    assert.equal(mapOutgoingDraftUpdateError("outgoing_draft_required"), "Alleen een uitgaand concept kan worden gewijzigd.");
    assert.match(mapOutgoingDraftUpdateError("draft_line_invalid"), /factuurregels/);
    assert.match(mapOutgoingDraftUpdateError("due_date_before_issue"), /Vervaldatum/);
    assert.equal(mapOutgoingDraftUpdateError("connection failed"), "Het concept kon niet worden bijgewerkt.");
  });
});
