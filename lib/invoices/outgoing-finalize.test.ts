import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { calculateInvoiceTotals } from "@/lib/invoicing/calculate-invoice";
import { finalizeOutgoingDraftWithClient } from "./finalize-outgoing-draft";
import { loadOutgoingInvoiceWithClient } from "./load-outgoing-invoice";
import { loadOutgoingReviewWithClient } from "./load-outgoing-review";
import { displayOutgoingInvoice, mapOutgoingFinalizeError, preserveUpdatedAt } from "./outgoing-draft";

const invoiceId = "22000000-0000-0000-0000-0000000000b1";
const customerId = "11000000-0000-0000-0000-0000000000a1";
const companyId = "0a4daadc-9bbc-4b29-b739-4c36d36a9704";
const updatedAt = "2026-12-23T10:15:30.123456+00:00";
const customerUpdatedAt = "2026-12-22T09:08:07.654321+00:00";
const companyUpdatedAt = "2026-12-21T08:07:06.111222+00:00";

const companyRow = {
  legal_name: "Test Onderneming BV",
  vat_number: "BE0123456789",
  enterprise_number: "0123456789",
  address_line1: "Kerkstraat 1",
  postal_code: "2000",
  city: "Antwerpen",
  country_code: "BE",
  email: "facturen@test.be",
  default_payment_term_days: 30,
  default_currency: "EUR",
  updated_at: companyUpdatedAt,
};

const customerRow = {
  id: customerId,
  name: "Kantoor Noord BV",
  vat_number: "BE0987654321",
  enterprise_number: "0987654321",
  address_line1: "Noordlaan 8",
  postal_code: "2018",
  city: "Antwerpen",
  country_code: "BE",
  email: "noord@example.be",
  archived_at: null,
  updated_at: customerUpdatedAt,
};

const draftInvoice = {
  id: invoiceId,
  customer_id: customerId,
  issue_date: "2026-12-10",
  due_date: "2026-12-24",
  updated_at: updatedAt,
  invoice_type: "outgoing",
  document_status: "draft",
  currency: "EUR",
  payment_term_days: null,
  payment_instructions: null,
  buyer_reference: null,
  purchase_order_reference: null,
  notes: null,
  invoice_lines: [
    {
      position: 1,
      description: "Consultancy",
      quantity: "1.000",
      unit_code: "C62",
      unit_price: "850.0000",
      vat_category: "S",
      vat_rate: "21.00",
      discount_rate: "0.00",
    },
  ],
};

const draftRow = {
  id: invoiceId,
  invoice_type: "outgoing",
  document_status: "draft",
};

function fakeTables(options: {
  invoice?: unknown;
  company?: unknown;
  customer?: unknown;
  invoiceError?: { message: string } | null;
  rpcData?: unknown;
  rpcError?: { message: string } | null;
}) {
  const filters: Record<string, unknown> = {};
  const rpcCalls: { name: string; args: unknown }[] = [];
  const updates: unknown[] = [];
  return {
    filters,
    rpcCalls,
    updates,
    from(table: string) {
      const builder = {
        select() {
          return builder;
        },
        eq(column: string, value: unknown) {
          filters[`${table}.${column}`] = value;
          filters.table = table;
          return builder;
        },
        update(values: unknown) {
          updates.push(values);
          return builder;
        },
        maybeSingle() {
          if (table === "invoices") {
            return Promise.resolve({ data: options.invoice ?? null, error: options.invoiceError ?? null });
          }
          if (table === "companies") {
            return Promise.resolve({ data: options.company ?? companyRow, error: null });
          }
          if (table === "customers") {
            return Promise.resolve({ data: options.customer ?? customerRow, error: null });
          }
          return Promise.resolve({ data: null, error: null });
        },
      };
      return builder;
    },
    rpc(name: string, args: unknown) {
      rpcCalls.push({ name, args });
      return Promise.resolve({ data: options.rpcData ?? "F2026-0001", error: options.rpcError ?? null });
    },
  };
}

describe("outgoing draft review loader", () => {
  it("returns the company draft and preserves the exact updated_at string", async () => {
    const supabase = fakeTables({ invoice: draftInvoice });
    const result = await loadOutgoingReviewWithClient(supabase as never, companyId, invoiceId);

    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.review.invoiceId, invoiceId);
    assert.equal(result.review.updatedAt, updatedAt);
    assert.equal(result.review.updatedAt.includes("123456"), true);
    assert.equal(preserveUpdatedAt(result.review.updatedAt), updatedAt);
    assert.equal(result.review.customerUpdatedAt, customerUpdatedAt);
    assert.equal(result.review.companyUpdatedAt, companyUpdatedAt);
    assert.equal(result.review.customerUpdatedAt.includes("654321"), true);
    assert.equal(result.review.companyUpdatedAt.includes("111222"), true);
    assert.equal(result.review.seller.name, "Test Onderneming BV");
    assert.equal(result.review.buyer.name, "Kantoor Noord BV");
    assert.equal(result.review.canFinalize, true);
    assert.equal(supabase.filters["invoices.id"], invoiceId);
    assert.equal(supabase.filters["invoices.company_id"], companyId);
    assert.equal(supabase.filters["invoices.invoice_type"], "outgoing");
    const preview = calculateInvoiceTotals([{ description: "Consultancy", quantity: 1, unitPrice: 850, vatRate: 21 }]);
    assert.equal(result.review.preview?.totalCents, preview.totalCents);
  });

  it("does not expose a cross-company invoice", async () => {
    const result = await loadOutgoingReviewWithClient(fakeTables({ invoice: null }) as never, companyId, invoiceId);
    assert.equal(result.status, "not_found");
  });

  it("blocks archived customers, incomplete parties, invalid due dates and invalid lines", async () => {
    const archived = await loadOutgoingReviewWithClient(
      fakeTables({ invoice: draftInvoice, customer: { ...customerRow, archived_at: "2026-12-01T00:00:00+00:00" } }) as never,
      companyId,
      invoiceId,
    );
    assert.equal(archived.status, "ok");
    if (archived.status === "ok") {
      assert.equal(archived.review.canFinalize, false);
      assert.equal(archived.review.blockers.includes("Deze klant is gearchiveerd."), true);
    }

    const incompleteSeller = await loadOutgoingReviewWithClient(
      fakeTables({ invoice: draftInvoice, company: { ...companyRow, email: "" } }) as never,
      companyId,
      invoiceId,
    );
    assert.equal(incompleteSeller.status, "ok");
    if (incompleteSeller.status === "ok") {
      assert.equal(incompleteSeller.review.canFinalize, false);
      assert.equal(
        incompleteSeller.review.blockers.includes("Vul de ondernemingsgegevens volledig in voordat je finaliseert."),
        true,
      );
    }

    const incompleteBuyer = await loadOutgoingReviewWithClient(
      fakeTables({ invoice: draftInvoice, customer: { ...customerRow, address_line1: "" } }) as never,
      companyId,
      invoiceId,
    );
    assert.equal(incompleteBuyer.status, "ok");
    if (incompleteBuyer.status === "ok") {
      assert.equal(incompleteBuyer.review.canFinalize, false);
      assert.equal(incompleteBuyer.review.blockers.includes("Vul de klantgegevens volledig in voordat je finaliseert."), true);
    }

    const invalidDueDate = await loadOutgoingReviewWithClient(
      fakeTables({ invoice: { ...draftInvoice, due_date: "2026-12-01" } }) as never,
      companyId,
      invoiceId,
    );
    assert.equal(invalidDueDate.status, "ok");
    if (invalidDueDate.status === "ok") {
      assert.equal(invalidDueDate.review.canFinalize, false);
      assert.equal(invalidDueDate.review.blockers.includes("Vervaldatum mag niet vóór de factuurdatum liggen."), true);
    }

    const invalidLines = await loadOutgoingReviewWithClient(
      fakeTables({
        invoice: {
          ...draftInvoice,
          invoice_lines: [{ ...draftInvoice.invoice_lines[0], description: "", quantity: "0" }],
        },
      }) as never,
      companyId,
      invoiceId,
    );
    assert.equal(invalidLines.status, "ok");
    if (invalidLines.status === "ok") {
      assert.equal(invalidLines.review.canFinalize, false);
      assert.equal(invalidLines.review.blockers.includes("Controleer de factuurregels."), true);
    }
  });
});

describe("finalizeOutgoingDraftWithClient", () => {
  it("sends the exact original timestamp to finalize_outgoing_invoice and returns the invoice number", async () => {
    const supabase = fakeTables({ invoice: draftRow, rpcData: "F2026-0042" });
    const result = await finalizeOutgoingDraftWithClient(
      supabase as never,
      companyId,
      invoiceId,
      updatedAt,
      customerUpdatedAt,
      companyUpdatedAt,
    );

    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.invoiceNumber, "F2026-0042");
    assert.equal(supabase.rpcCalls.length, 1);
    assert.equal(supabase.rpcCalls[0]?.name, "finalize_outgoing_invoice");
    assert.deepEqual(supabase.rpcCalls[0]?.args, {
      p_invoice_id: invoiceId,
      p_expected_updated_at: updatedAt,
      p_expected_customer_updated_at: customerUpdatedAt,
      p_expected_company_updated_at: companyUpdatedAt,
    });
    assert.equal((supabase.rpcCalls[0]?.args as { p_expected_updated_at: string }).p_expected_updated_at.includes("123456"), true);
    assert.equal((supabase.rpcCalls[0]?.args as { p_expected_customer_updated_at: string }).p_expected_customer_updated_at.includes("654321"), true);
    assert.equal((supabase.rpcCalls[0]?.args as { p_expected_company_updated_at: string }).p_expected_company_updated_at.includes("111222"), true);
    assert.equal(supabase.updates.length, 0);
  });

  it("rejects incoming, non-draft, missing timestamps and cross-company invoices without calling the RPC", async () => {
    const incoming = fakeTables({ invoice: { ...draftRow, invoice_type: "incoming" } });
    const finalized = fakeTables({ invoice: { ...draftRow, document_status: "finalized" } });
    const missing = fakeTables({ invoice: null });
    const badTimestamp = fakeTables({ invoice: draftRow });

    const incomingResult = await finalizeOutgoingDraftWithClient(incoming as never, companyId, invoiceId, updatedAt, customerUpdatedAt, companyUpdatedAt);
    const finalizedResult = await finalizeOutgoingDraftWithClient(finalized as never, companyId, invoiceId, updatedAt, customerUpdatedAt, companyUpdatedAt);
    const missingResult = await finalizeOutgoingDraftWithClient(missing as never, companyId, invoiceId, updatedAt, customerUpdatedAt, companyUpdatedAt);
    const timestampResult = await finalizeOutgoingDraftWithClient(badTimestamp as never, companyId, invoiceId, "", customerUpdatedAt, companyUpdatedAt);

    assert.equal(incomingResult.ok, false);
    assert.equal(finalizedResult.ok, false);
    assert.equal(missingResult.ok, false);
    assert.equal(timestampResult.ok, false);
    if (!incomingResult.ok) assert.equal(incomingResult.formError, "Alleen een uitgaand concept kan worden gefinaliseerd.");
    if (!finalizedResult.ok) assert.equal(finalizedResult.formError, "Alleen een uitgaand concept kan worden gefinaliseerd.");
    if (!missingResult.ok) assert.equal(missingResult.formError, "Deze factuur werd niet gevonden of je hebt geen toegang.");
    assert.equal(incoming.rpcCalls.length, 0);
    assert.equal(finalized.rpcCalls.length, 0);
    assert.equal(missing.rpcCalls.length, 0);
    assert.equal(badTimestamp.rpcCalls.length, 0);
  });

  it("maps stale_invoice_review and does not retry the RPC", async () => {
    const supabase = fakeTables({ invoice: draftRow, rpcError: { message: "stale_invoice_review" } });
    const result = await finalizeOutgoingDraftWithClient(
      supabase as never,
      companyId,
      invoiceId,
      updatedAt,
      customerUpdatedAt,
      companyUpdatedAt,
    );
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.formError, "Dit concept is elders gewijzigd. Herlaad de pagina en controleer de factuur opnieuw.");
    }
    assert.equal(supabase.rpcCalls.length, 1);
  });

  it("maps stale master data and does not retry the RPC", async () => {
    const supabase = fakeTables({ invoice: draftRow, rpcError: { message: "stale_master_data_review" } });
    const result = await finalizeOutgoingDraftWithClient(
      supabase as never,
      companyId,
      invoiceId,
      updatedAt,
      customerUpdatedAt,
      companyUpdatedAt,
    );
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(
        result.formError,
        "De klant- of bedrijfsgegevens zijn gewijzigd sinds je controle. Herlaad de factuur en controleer alles opnieuw.",
      );
    }
    assert.equal(supabase.rpcCalls.length, 1);
  });

  it("maps archived, incomplete, due date and line errors from the RPC", async () => {
    const cases = [
      ["archived_customer", "Deze klant is gearchiveerd."],
      ["invoice_buyer_incomplete", "Vul de klantgegevens volledig in voordat je finaliseert."],
      ["invoice_seller_incomplete", "Vul de ondernemingsgegevens volledig in voordat je finaliseert."],
      ["due_date_invalid", "Vervaldatum mag niet vóór de factuurdatum liggen."],
      ["invoice_lines_required", "Controleer de factuurregels."],
      ["invoice_line_invalid", "Controleer de factuurregels."],
      ["authentication_required", "Je bent niet aangemeld."],
      ["permission denied for function finalize_outgoing_invoice", "Je hebt geen toegang om deze factuur te finaliseren."],
    ] as const;

    for (const [code, message] of cases) {
      const supabase = fakeTables({ invoice: draftRow, rpcError: { message: code } });
      const result = await finalizeOutgoingDraftWithClient(
        supabase as never,
        companyId,
        invoiceId,
        updatedAt,
        customerUpdatedAt,
        companyUpdatedAt,
      );
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.formError, message);
      assert.equal(supabase.rpcCalls.length, 1);
    }
  });

  it("hides unexpected SQL errors and never writes finalization fields directly", async () => {
    const logs: unknown[][] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      logs.push(args);
    };

    try {
      const supabase = fakeTables({
        invoice: draftRow,
        rpcError: { message: 'duplicate key value violates unique constraint "invoices_company_id_invoice_number_key"' },
      });
      const result = await finalizeOutgoingDraftWithClient(
        supabase as never,
        companyId,
        invoiceId,
        updatedAt,
        customerUpdatedAt,
        companyUpdatedAt,
      );
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.formError, "De factuur kon niet worden gefinaliseerd.");
        assert.doesNotMatch(result.formError, /duplicate|constraint|invoices/i);
      }
      assert.equal(supabase.rpcCalls.length, 1);
      assert.equal(logs.length, 1);
      assert.deepEqual(logs[0], ["outgoing_invoice_finalize_failed", { kind: "rpc", code: "unexpected" }]);
    } finally {
      console.error = originalError;
    }

    const helper = readFileSync(new URL("./finalize-outgoing-draft.ts", import.meta.url), "utf8");
    const actions = readFileSync(new URL("./actions.ts", import.meta.url), "utf8");
    assert.match(helper, /finalize_outgoing_invoice/);
    assert.match(helper, /p_expected_updated_at: preservedUpdatedAt/);
    assert.match(helper, /p_expected_customer_updated_at: preservedCustomerUpdatedAt/);
    assert.match(helper, /p_expected_company_updated_at: preservedCompanyUpdatedAt/);
    assert.doesNotMatch(helper, /\.update\(/);
    assert.doesNotMatch(helper, /invoice_number/);
    assert.doesNotMatch(helper, /seller_snapshot/);
    assert.doesNotMatch(helper, /new Date\(/);
    assert.doesNotMatch(helper, /Date\.parse/);
    assert.doesNotMatch(helper, /toISOString/);
    assert.doesNotMatch(actions, /service_role/);
    assert.doesNotMatch(helper, /service_role/);
    assert.match(actions, /loadCompanySession/);
    assert.match(actions, /session\.companyId/);
    assert.doesNotMatch(actions, /company_id/);
  });
});

describe("finalized invoice detail", () => {
  const snapshotInvoice = {
    id: invoiceId,
    customer_id: customerId,
    invoice_number: "F2026-0007",
    issue_date: "2026-12-10",
    due_date: "2026-12-24",
    invoice_type: "outgoing",
    document_status: "finalized",
    currency: "EUR",
    subtotal: "100.00",
    vat_total: "21.00",
    total: "121.00",
    vat_breakdown: [{ rate: 21, taxable: "100.00", vat: "21.00" }],
    payment_term_days: 30,
    payment_instructions: null,
    buyer_reference: null,
    purchase_order_reference: null,
    notes: null,
    seller_snapshot: {
      legal_name: "Historische Verkoper BV",
      vat_number: "BE0111111111",
      enterprise_number: "0111111111",
      address_line1: "Oude Lei 1",
      postal_code: "2000",
      city: "Antwerpen",
      country_code: "BE",
      email: "oud@example.be",
    },
    buyer_snapshot: {
      name: "Historische Klant BV",
      vat_number: "BE0222222222",
      enterprise_number: "0222222222",
      address_line1: "Oude Kaai 2",
      postal_code: "2018",
      city: "Antwerpen",
      country_code: "BE",
      email: "klant@example.be",
    },
    finalized_at: "2026-12-23T11:00:00.123456+00:00",
    sent_at: null,
    cancelled_at: null,
    invoice_lines: [
      {
        position: 1,
        description: "Consultancy",
        quantity: "1.000",
        unit_code: "C62",
        unit_price: "100.0000",
        vat_category: "S",
        vat_rate: "21.00",
        discount_rate: "0.00",
        line_net_amount: "100.00",
      },
    ],
  };

  it("uses stored snapshots and persisted totals instead of current master data", async () => {
    const supabase = fakeTables({
      invoice: snapshotInvoice,
      company: { ...companyRow, legal_name: "Nieuwe Naam BV" },
      customer: { ...customerRow, name: "Nieuwe Klant BV" },
    });
    const result = await loadOutgoingInvoiceWithClient(supabase as never, companyId, invoiceId);
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.invoice.seller.name, "Historische Verkoper BV");
    assert.equal(result.invoice.buyer.name, "Historische Klant BV");
    assert.equal(result.invoice.persistedSubtotalCents, 10000);
    assert.equal(result.invoice.persistedVatTotalCents, 2100);
    assert.equal(result.invoice.persistedTotalCents, 12100);
    assert.deepEqual(result.invoice.persistedVatBreakdown, [{ rate: 21, taxableCents: 10000, vatCents: 2100 }]);
    assert.equal(result.invoice.preview, null);
    assert.equal(result.invoice.canEdit, false);
    assert.equal(result.invoice.canReview, false);
    assert.equal(result.invoice.canCancel, false);
    assert.equal(result.invoice.historical, true);
    assert.equal(supabase.filters["companies.id"], undefined);
    assert.equal(supabase.filters["customers.id"], undefined);
  });

  it("keeps sent invoices historical and cancelled invoices without edit or cancel actions", async () => {
    const sent = await loadOutgoingInvoiceWithClient(
      fakeTables({
        invoice: { ...snapshotInvoice, document_status: "sent", sent_at: "2026-12-24T09:00:00.000001+00:00" },
      }) as never,
      companyId,
      invoiceId,
    );
    assert.equal(sent.status, "ok");
    if (sent.status === "ok") {
      assert.equal(sent.invoice.historical, true);
      assert.equal(sent.invoice.canEdit, false);
      assert.equal(sent.invoice.canCancel, false);
      assert.equal(sent.invoice.sentAt, "2026-12-24T09:00:00.000001+00:00");
    }

    const cancelled = await loadOutgoingInvoiceWithClient(
      fakeTables({
        invoice: {
          ...snapshotInvoice,
          invoice_number: null,
          document_status: "cancelled",
          seller_snapshot: null,
          buyer_snapshot: null,
          subtotal: "0.00",
          vat_total: "0.00",
          total: "0.00",
          vat_breakdown: null,
          finalized_at: null,
        },
      }) as never,
      companyId,
      invoiceId,
    );
    assert.equal(cancelled.status, "ok");
    if (cancelled.status === "ok") {
      assert.equal(cancelled.invoice.documentStatus, "cancelled");
      assert.equal(cancelled.invoice.canEdit, false);
      assert.equal(cancelled.invoice.canReview, false);
      assert.equal(cancelled.invoice.canCancel, false);
      assert.equal(cancelled.invoice.historical, false);
    }
  });

  it("uses persisted list totals for finalized invoices when they are stored", () => {
    const displayed = displayOutgoingInvoice({
      id: invoiceId,
      invoice_number: "F2026-0007",
      issue_date: "2026-12-10",
      due_date: "2026-12-24",
      document_status: "finalized",
      total: "999.00",
      buyer_snapshot: { name: "Historische Klant BV" },
      customers: { name: "Nieuwe Klant BV" },
      invoice_lines: [{ position: 1, description: "Regel", quantity: 1, unit_price: 100, vat_rate: 21 }],
    });
    assert.equal(displayed.totalCents, 99900);
    assert.equal(displayed.customerName, "Historische Klant BV");
    assert.equal(displayed.canEdit, false);
    assert.equal(displayed.canCancel, false);
    assert.equal(displayed.canView, true);
  });
});

describe("finalize presentation and remaining draft flows", () => {
  it("prevents double submission and keeps create, edit and cancel wired", () => {
    const button = readFileSync(new URL("../../components/invoices/finalize-invoice-button.tsx", import.meta.url), "utf8");
    const review = readFileSync(new URL("../../components/invoices/invoice-review.tsx", import.meta.url), "utf8");
    const detail = readFileSync(new URL("../../components/invoices/invoice-detail.tsx", import.meta.url), "utf8");
    const list = readFileSync(new URL("../../app/(workspace)/outgoing/page.tsx", import.meta.url), "utf8");
    const actions = readFileSync(new URL("./actions.ts", import.meta.url), "utf8");
    const create = readFileSync(new URL("./save-outgoing-draft.ts", import.meta.url), "utf8");
    const edit = readFileSync(new URL("./update-outgoing-draft.ts", import.meta.url), "utf8");
    const cancel = readFileSync(new URL("./cancel-outgoing-draft.ts", import.meta.url), "utf8");

    assert.match(button, /if \(pending \|\| disabled\) return/);
    assert.match(button, /disabled=\{pending \|\| disabled\}/);
    assert.match(button, /Annuleren/);
    assert.match(button, /Definitief finaliseren/);
    assert.match(button, /definitief factuurnummer/);
    assert.match(review, /preview/);
    assert.doesNotMatch(review, /F2026-/);
    assert.match(detail, /canEdit/);
    assert.match(detail, /canReview/);
    assert.doesNotMatch(detail, /CancelDraftButton/);
    assert.doesNotMatch(detail, /FinalizeInvoiceButton/);
    assert.match(list, /Controleren/);
    assert.match(list, /Bekijken/);
    assert.match(list, /CancelDraftButton/);
    assert.match(actions, /saveOutgoingDraft/);
    assert.match(actions, /updateOutgoingDraft/);
    assert.match(actions, /cancelOutgoingDraft/);
    assert.match(create, /create_outgoing_invoice_draft/);
    assert.match(edit, /update_outgoing_invoice_draft/);
    assert.match(cancel, /cancel_outgoing_invoice/);
  });

  it("maps the required Dutch finalize errors", () => {
    assert.equal(
      mapOutgoingFinalizeError("stale_invoice_review"),
      "Dit concept is elders gewijzigd. Herlaad de pagina en controleer de factuur opnieuw.",
    );
    assert.equal(
      mapOutgoingFinalizeError("stale_master_data_review"),
      "De klant- of bedrijfsgegevens zijn gewijzigd sinds je controle. Herlaad de factuur en controleer alles opnieuw.",
    );
    assert.equal(mapOutgoingFinalizeError("outgoing_draft_required"), "Alleen een uitgaand concept kan worden gefinaliseerd.");
    assert.equal(mapOutgoingFinalizeError("invoice_not_found"), "Deze factuur werd niet gevonden of je hebt geen toegang.");
    assert.equal(mapOutgoingFinalizeError("connection failed"), "De factuur kon niet worden gefinaliseerd.");
  });
});
