import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calculateInvoiceTotals } from "./calculate-invoice";
import { roundHalfAwayFromZero } from "./money";
import { validateInvoiceDraft } from "./validate-draft";

const baseDraft = {
  customerName: "ABC Consulting",
  invoiceNumber: "2026-0043",
  issueDate: "2026-12-10",
  dueDate: "2026-12-24",
};

describe("roundHalfAwayFromZero", () => {
  it("rounds a half cent upward", () => {
    assert.equal(roundHalfAwayFromZero(BigInt(15), BigInt(10)), BigInt(2));
    assert.equal(roundHalfAwayFromZero(BigInt(14), BigInt(10)), BigInt(1));
  });
});

describe("calculateInvoiceTotals", () => {
  it("calculates 21% VAT on a single consultancy line", () => {
    const totals = calculateInvoiceTotals([
      { description: "Consultancy", quantity: 1, unitPrice: 850, vatRate: 21 },
    ]);
    assert.equal(totals.subtotalCents, 85000);
    assert.equal(totals.vatTotalCents, 17850);
    assert.equal(totals.totalCents, 102850);
  });

  it("rounds the line net to cents before VAT", () => {
    const totals = calculateInvoiceTotals([
      { description: "Materiaal", quantity: 3, unitPrice: 10.3333, vatRate: 21 },
    ]);
    assert.equal(totals.lines[0]?.netCents, 3100);
    assert.equal(totals.vatTotalCents, 651);
    assert.equal(totals.totalCents, 3751);
  });

  it("calculates VAT once per rate, not once per line", () => {
    const totals = calculateInvoiceTotals([
      { description: "A", quantity: 1, unitPrice: 10.01, vatRate: 21 },
      { description: "B", quantity: 1, unitPrice: 10.01, vatRate: 21 },
      { description: "Boek", quantity: 1, unitPrice: 20, vatRate: 6 },
    ]);
    assert.deepEqual(
      totals.vatByRate.map((row) => [row.rate, row.taxableCents, row.vatCents]),
      [
        [6, 2000, 120],
        [21, 2002, 420],
      ],
    );
    assert.equal(totals.subtotalCents, 4002);
    assert.equal(totals.vatTotalCents, 540);
    assert.equal(totals.totalCents, 4542);
  });

  it("keeps cent amounts exact for repeating decimals", () => {
    const totals = calculateInvoiceTotals([
      { description: "A", quantity: 1, unitPrice: 0.1, vatRate: 0 },
      { description: "B", quantity: 1, unitPrice: 0.2, vatRate: 0 },
    ]);
    assert.equal(totals.totalCents, 30);
  });

  it("rejects an empty invoice", () => {
    assert.throws(() => calculateInvoiceTotals([]), /factuurregel/);
  });
});

describe("validateInvoiceDraft", () => {
  it("accepts a complete Belgian draft and returns totals", () => {
    const result = validateInvoiceDraft({
      ...baseDraft,
      lines: [{ description: "Consultancy", quantity: 1, unitPrice: 850, vatRate: 21 }],
    });
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.totals.totalCents, 102850);
  });

  it("requires a customer and a description", () => {
    const result = validateInvoiceDraft({
      ...baseDraft,
      customerName: "  ",
      lines: [{ description: " ", quantity: 1, unitPrice: 10, vatRate: 21 }],
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.errors.customerName, "Selecteer een klant.");
      assert.equal(result.errors["lines.0.description"], "Omschrijving is verplicht.");
    }
  });

  it("rejects a due date before the issue date", () => {
    const result = validateInvoiceDraft({
      ...baseDraft,
      dueDate: "2026-12-01",
      lines: [{ description: "Consultancy", quantity: 1, unitPrice: 10, vatRate: 21 }],
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.errors.dueDate ?? "", /Vervaldatum/);
  });

  it("rejects a non-Belgian VAT rate and a zero quantity", () => {
    const result = validateInvoiceDraft({
      ...baseDraft,
      lines: [{ description: "Consultancy", quantity: 0, unitPrice: 10, vatRate: 9 }],
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.match(result.errors["lines.0.quantity"] ?? "", /groter dan 0/);
      assert.match(result.errors["lines.0.vatRate"] ?? "", /21%/);
    }
  });

  it("rejects an impossible calendar date", () => {
    const result = validateInvoiceDraft({
      ...baseDraft,
      issueDate: "2026-02-31",
      lines: [{ description: "Consultancy", quantity: 1, unitPrice: 10, vatRate: 21 }],
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.errors.issueDate, "Gebruik een geldige datum.");
  });
});
