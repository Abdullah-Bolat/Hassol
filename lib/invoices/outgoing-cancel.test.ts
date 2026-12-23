import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { cancelOutgoingDraftWithClient } from "./cancel-outgoing-draft";
import { loadOutgoingDraftWithClient } from "./load-outgoing-draft";
import { displayOutgoingInvoice, mapOutgoingCancelError } from "./outgoing-draft";

const invoiceId = "22000000-0000-0000-0000-0000000000b1";
const companyId = "0a4daadc-9bbc-4b29-b739-4c36d36a9704";

const draftRow = {
  id: invoiceId,
  invoice_type: "outgoing",
  document_status: "draft",
};

function fakeCancelClient(options: {
  row?: unknown;
  loadError?: { message: string } | null;
  rpcError?: { message: string } | null;
}) {
  const filters: Record<string, unknown> = {};
  const rpcCalls: { name: string; args: unknown }[] = [];
  const updates: unknown[] = [];
  const builder = {
    select() {
      return builder;
    },
    eq(column: string, value: unknown) {
      filters[column] = value;
      return builder;
    },
    update(values: unknown) {
      updates.push(values);
      return builder;
    },
    maybeSingle() {
      return Promise.resolve({ data: options.row ?? null, error: options.loadError ?? null });
    },
  };
  return {
    filters,
    rpcCalls,
    updates,
    from(table: string) {
      filters.table = table;
      return builder;
    },
    rpc(name: string, args: unknown) {
      rpcCalls.push({ name, args });
      return Promise.resolve({ data: null, error: options.rpcError ?? null });
    },
  };
}

describe("cancelOutgoingDraftWithClient", () => {
  it("cancels a company draft through cancel_outgoing_invoice with the exact invoice id", async () => {
    const supabase = fakeCancelClient({ row: draftRow });
    const result = await cancelOutgoingDraftWithClient(supabase as never, companyId, invoiceId);

    assert.equal(result.ok, true);
    assert.equal(supabase.filters.table, "invoices");
    assert.equal(supabase.filters.id, invoiceId);
    assert.equal(supabase.filters.company_id, companyId);
    assert.equal(supabase.rpcCalls.length, 1);
    assert.equal(supabase.rpcCalls[0]?.name, "cancel_outgoing_invoice");
    assert.deepEqual(supabase.rpcCalls[0]?.args, { p_invoice_id: invoiceId });
    assert.equal("company_id" in ((supabase.rpcCalls[0]?.args as Record<string, unknown>) ?? {}), false);
    assert.equal(supabase.updates.length, 0);
  });

  it("does not cancel finalized, sent or cancelled invoices through the application action", async () => {
    for (const status of ["finalized", "sent", "cancelled"]) {
      const supabase = fakeCancelClient({ row: { ...draftRow, document_status: status } });
      const result = await cancelOutgoingDraftWithClient(supabase as never, companyId, invoiceId);
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(
          result.formError,
          "Deze factuur kan niet worden geannuleerd. Alleen conceptfacturen kunnen worden geannuleerd.",
        );
      }
      assert.equal(supabase.rpcCalls.length, 0);
      assert.equal(supabase.updates.length, 0);
    }
  });

  it("does not cancel an incoming invoice or an invoice from another company", async () => {
    const incoming = fakeCancelClient({ row: { ...draftRow, invoice_type: "incoming" } });
    const missing = fakeCancelClient({ row: null });
    const incomingResult = await cancelOutgoingDraftWithClient(incoming as never, companyId, invoiceId);
    const missingResult = await cancelOutgoingDraftWithClient(missing as never, companyId, invoiceId);

    assert.equal(incomingResult.ok, false);
    assert.equal(missingResult.ok, false);
    if (!incomingResult.ok) {
      assert.equal(incomingResult.formError, "Alleen uitgaande facturen kunnen via deze actie worden geannuleerd.");
    }
    if (!missingResult.ok) {
      assert.equal(missingResult.formError, "Deze factuur werd niet gevonden of je hebt geen toegang.");
    }
    assert.equal(incoming.rpcCalls.length, 0);
    assert.equal(missing.rpcCalls.length, 0);
  });

  it("maps known database errors to Dutch and never updates document_status directly", async () => {
    const cases = [
      ["invoice_not_found", "Deze factuur werd niet gevonden of je hebt geen toegang."],
      ["invoice_cancel_not_allowed", "Deze factuur kan niet worden geannuleerd. Alleen conceptfacturen kunnen worden geannuleerd."],
      ["invoice_not_outgoing", "Alleen uitgaande facturen kunnen via deze actie worden geannuleerd."],
      ["invoice_sent_cannot_cancel", "Deze factuur kan niet worden geannuleerd. Alleen conceptfacturen kunnen worden geannuleerd."],
      ["outgoing_invoice_required", "Alleen uitgaande facturen kunnen via deze actie worden geannuleerd."],
      ["authentication_required", "Je bent niet aangemeld."],
      ["permission denied for function cancel_outgoing_invoice", "Je hebt geen toegang om deze factuur te annuleren."],
    ] as const;

    for (const [code, message] of cases) {
      const supabase = fakeCancelClient({ row: draftRow, rpcError: { message: code } });
      const result = await cancelOutgoingDraftWithClient(supabase as never, companyId, invoiceId);
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.formError, message);
      assert.equal(supabase.updates.length, 0);
    }

    const helper = readFileSync(new URL("./cancel-outgoing-draft.ts", import.meta.url), "utf8");
    const actions = readFileSync(new URL("./actions.ts", import.meta.url), "utf8");
    assert.match(helper, /cancel_outgoing_invoice/);
    assert.doesNotMatch(helper, /\.update\(/);
    assert.doesNotMatch(helper, /document_status:\s*["']cancelled["']/);
    assert.doesNotMatch(actions, /document_status/);
    assert.doesNotMatch(actions, /service_role/);
    assert.doesNotMatch(helper, /service_role/);
  });

  it("logs unexpected database errors safely and hides internal details", async () => {
    const logs: unknown[][] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      logs.push(args);
    };

    try {
      const supabase = fakeCancelClient({
        row: draftRow,
        rpcError: { message: 'relation "invoices" does not exist' },
      });
      const result = await cancelOutgoingDraftWithClient(supabase as never, companyId, invoiceId);
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.formError, "Het concept kon niet worden geannuleerd.");
        assert.doesNotMatch(result.formError, /relation|invoices|does not exist/i);
      }
      assert.equal(logs.length, 1);
      assert.deepEqual(logs[0], ["outgoing_invoice_cancel_failed", { kind: "rpc", code: "unexpected" }]);
    } finally {
      console.error = originalError;
    }
  });
});

describe("cancel action security", () => {
  it("uses loadCompanySession and never accepts a browser company id", () => {
    const actions = readFileSync(new URL("./actions.ts", import.meta.url), "utf8");
    const helper = readFileSync(new URL("./cancel-outgoing-draft.ts", import.meta.url), "utf8");
    const button = readFileSync(new URL("../../components/invoices/cancel-draft-button.tsx", import.meta.url), "utf8");

    assert.match(actions, /export async function cancelOutgoingDraft/);
    assert.match(actions, /loadCompanySession/);
    assert.match(actions, /session\.companyId/);
    assert.match(actions, /revalidatePath\("\/outgoing"\)/);
    assert.doesNotMatch(actions, /company_id/);
    assert.match(helper, /\.eq\("company_id", companyId\)/);
    assert.match(button, /cancelOutgoingDraft\(invoiceId\)/);
    assert.doesNotMatch(button, /company_id/);
    assert.doesNotMatch(button, /companyId/);
  });
});

describe("cancelled drafts", () => {
  it("cannot be edited and show Geannuleerd concept when no number exists", async () => {
    const loaded = await loadOutgoingDraftWithClient(
      {
        from() {
          const builder = {
            select() {
              return builder;
            },
            eq() {
              return builder;
            },
            maybeSingle() {
              return Promise.resolve({
                data: {
                  id: invoiceId,
                  customer_id: "11000000-0000-0000-0000-0000000000a1",
                  issue_date: "2026-12-10",
                  due_date: "2026-12-24",
                  updated_at: "2026-12-23T10:15:30.123456+00:00",
                  invoice_type: "outgoing",
                  document_status: "cancelled",
                  customers: { id: "11000000-0000-0000-0000-0000000000a1", name: "Kantoor Noord BV", archived_at: null },
                  invoice_lines: [{ position: 1, description: "Regel", quantity: 1, unit_price: 100, vat_rate: 21 }],
                },
                error: null,
              });
            },
          };
          return builder;
        },
      } as never,
      companyId,
      invoiceId,
    );
    assert.equal(loaded.status, "not_editable");

    const displayed = displayOutgoingInvoice({
      id: invoiceId,
      invoice_number: null,
      issue_date: "2026-12-10",
      due_date: "2026-12-24",
      document_status: "cancelled",
      customers: { name: "Kantoor Noord BV" },
      invoice_lines: [{ position: 1, description: "Regel", quantity: 1, unit_price: 100, vat_rate: 21 }],
    });
    assert.equal(displayed.numberLabel, "Geannuleerd concept");
    assert.notEqual(displayed.numberLabel, "Concept");
    assert.equal(displayed.canEdit, false);
    assert.equal(displayed.canCancel, false);

    for (const status of ["finalized", "sent"] as const) {
      const locked = displayOutgoingInvoice({
        id: invoiceId,
        invoice_number: "F2026-0001",
        issue_date: "2026-12-10",
        due_date: "2026-12-24",
        document_status: status,
        customers: { name: "Kantoor Noord BV" },
        invoice_lines: [{ position: 1, description: "Regel", quantity: 1, unit_price: 100, vat_rate: 21 }],
      });
      assert.equal(locked.canCancel, false);
      assert.equal(locked.canEdit, false);
    }

    const page = readFileSync(new URL("../../app/(workspace)/outgoing/page.tsx", import.meta.url), "utf8");
    assert.match(page, /invoice\.canCancel/);
    assert.match(page, /CancelDraftButton/);
    assert.equal(displayed.statusLabel, "Geannuleerd");
    assert.equal(displayed.statusTone, "danger");
    assert.equal(displayed.totalCents, 12100);
  });
});

describe("cancel error messages", () => {
  it("maps the required database identifiers to Dutch", () => {
    assert.equal(mapOutgoingCancelError("invoice_not_found"), "Deze factuur werd niet gevonden of je hebt geen toegang.");
    assert.equal(
      mapOutgoingCancelError("invoice_cancel_not_allowed"),
      "Deze factuur kan niet worden geannuleerd. Alleen conceptfacturen kunnen worden geannuleerd.",
    );
    assert.equal(
      mapOutgoingCancelError("invoice_not_outgoing"),
      "Alleen uitgaande facturen kunnen via deze actie worden geannuleerd.",
    );
    assert.equal(
      mapOutgoingCancelError("invoice_sent_cannot_cancel"),
      "Deze factuur kan niet worden geannuleerd. Alleen conceptfacturen kunnen worden geannuleerd.",
    );
    assert.equal(
      mapOutgoingCancelError("outgoing_invoice_required"),
      "Alleen uitgaande facturen kunnen via deze actie worden geannuleerd.",
    );
    assert.equal(mapOutgoingCancelError("authentication_required"), "Je bent niet aangemeld.");
    assert.equal(
      mapOutgoingCancelError("permission denied for function cancel_outgoing_invoice"),
      "Je hebt geen toegang om deze factuur te annuleren.",
    );
    assert.equal(mapOutgoingCancelError("connection failed"), "Het concept kon niet worden geannuleerd.");
    assert.doesNotMatch(mapOutgoingCancelError('duplicate key value violates unique constraint'), /duplicate|constraint/i);
  });
});
