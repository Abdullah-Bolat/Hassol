import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { displayOutgoingInvoice, mapOutgoingDraftError, outgoingDraftPayload } from "./outgoing-draft";
import { saveOutgoingDraftWithClient } from "./save-outgoing-draft";
import { validateInvoiceDraft } from "@/lib/invoicing/validate-draft";

const customerId = "11000000-0000-0000-0000-0000000000a1";

const validInput = {
  customerId,
  issueDate: "2026-12-10",
  dueDate: "2026-12-24",
  lines: [
    { position: 1, description: "Consultancy", quantity: 1, unitPrice: 850, vatRate: 21 },
    { position: 2, description: "Materiaal", quantity: 2, unitPrice: 10.5, vatRate: 6 },
  ],
};

function fakeClient(handler: (name: string, args: unknown) => { data: unknown; error: { message: string } | null }) {
  return {
    rpc(name: string, args: unknown) {
      return Promise.resolve(handler(name, args));
    },
  };
}

describe("saveOutgoingDraftWithClient", () => {
  it("saves a draft with multiple lines through the draft RPC", async () => {
    let called: { name: string; args: unknown } | undefined;
    const supabase = fakeClient((name, args) => {
      called = { name, args };
      return { data: "invoice-1", error: null };
    });

    const result = await saveOutgoingDraftWithClient(supabase as never, validInput);
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.id, "invoice-1");
    assert.equal(called?.name, "create_outgoing_invoice_draft");
    assert.deepEqual(called?.args, {
      p_customer_id: customerId,
      p_issue_date: "2026-12-10",
      p_due_date: "2026-12-24",
      p_lines: [
        { description: "Consultancy", quantity: 1, unitPrice: 850, vatRate: 21, position: 1 },
        { description: "Materiaal", quantity: 2, unitPrice: 10.5, vatRate: 6, position: 2 },
      ],
    });
  });

  it("does not call the database when lines or dates are invalid", async () => {
    let calls = 0;
    const supabase = fakeClient(() => {
      calls += 1;
      return { data: "invoice-1", error: null };
    });

    const invalidLines = await saveOutgoingDraftWithClient(supabase as never, {
      ...validInput,
      lines: [{ position: 1, description: " ", quantity: 0, unitPrice: -1, vatRate: 9 }],
    });
    const invalidDates = await saveOutgoingDraftWithClient(supabase as never, {
      ...validInput,
      dueDate: "2026-12-01",
    });

    assert.equal(invalidLines.ok, false);
    assert.equal(invalidDates.ok, false);
    assert.equal(calls, 0);
    if (!invalidDates.ok) assert.match(invalidDates.errors?.dueDate ?? "", /Vervaldatum/);
  });

  it("shows the archived-customer database error", async () => {
    const supabase = fakeClient(() => ({ data: null, error: { message: "archived_customer" } }));
    const result = await saveOutgoingDraftWithClient(supabase as never, validInput);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.formError, "Deze klant is gearchiveerd.");
  });

  it("shows the other-company customer database error", async () => {
    const supabase = fakeClient(() => ({ data: null, error: { message: "customer_not_found" } }));
    const result = await saveOutgoingDraftWithClient(supabase as never, validInput);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.formError, "Deze klant is niet gevonden of hoort niet bij je onderneming.");
  });

  it("shows a generic message for an unexpected database error", async () => {
    const supabase = fakeClient(() => ({ data: null, error: { message: "connection failed" } }));
    const result = await saveOutgoingDraftWithClient(supabase as never, validInput);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.formError, "Het concept kon niet worden opgeslagen.");
  });
});

describe("displayOutgoingInvoice", () => {
  it("reloads a draft without a number and recalculates the total from its lines", () => {
    const displayed = displayOutgoingInvoice({
      id: "invoice-1",
      invoice_number: null,
      issue_date: "2026-12-10",
      due_date: "2026-12-24",
      document_status: "draft",
      customers: { name: "An Peeters" },
      invoice_lines: [
        { position: 2, description: "Materiaal", quantity: "2", unit_price: "10.5", vat_rate: "6" },
        { position: 1, description: "Consultancy", quantity: "1", unit_price: "850", vat_rate: "21" },
      ],
    });

    assert.equal(displayed.numberLabel, "Concept");
    assert.equal(displayed.customerName, "An Peeters");
    assert.equal(displayed.statusLabel, "Concept");
    assert.equal(displayed.totalCents, 105076);
  });
});

describe("outgoing draft payload", () => {
  it("sends only the fields required by the draft RPC", () => {
    const parsed = validateInvoiceDraft(validInput);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    const payload = outgoingDraftPayload(parsed.draft);
    assert.equal("company_id" in payload, false);
    assert.equal(payload.p_lines.length, 2);
  });
});

describe("incoming invoices", () => {
  it("keeps the incoming page on the existing demo table", () => {
    const source = readFileSync(new URL("../../app/(workspace)/incoming/page.tsx", import.meta.url), "utf8");
    assert.match(source, /InvoiceTable type="incoming"/);
    assert.match(source, /demo-data/);
  });
});

describe("session company context", () => {
  it("loads the company through loadCompanySession and never sends a browser company id", () => {
    const actions = readFileSync(new URL("./actions.ts", import.meta.url), "utf8");
    const queries = readFileSync(new URL("./queries.ts", import.meta.url), "utf8");
    assert.match(actions, /loadCompanySession/);
    assert.doesNotMatch(actions, /company_id/);
    assert.match(queries, /loadCompanySession/);
    assert.match(queries, /session\.companyId/);
    assert.match(queries, /loadOutgoingDraftWithClient/);
    assert.doesNotMatch(actions, /update_outgoing_invoice_draft/);
  });
});

describe("database error messages", () => {
  it("maps permission errors to Dutch", () => {
    assert.equal(mapOutgoingDraftError("permission denied for function create_outgoing_invoice_draft"), "Je hebt geen toegang om een concept op te slaan.");
  });
});
