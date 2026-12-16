import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calculateInvoiceTotals } from "./calculate-invoice";
import { parseDecimalInput, roundHalfAwayFromZero, toScaledInt } from "./money";
import { validateInvoiceDraft } from "./validate-draft";

const baseDraft = {
  customerName: "ABC Consulting",
  invoiceNumber: "2026-0043",
  issueDate: "2026-12-10",
  dueDate: "2026-12-24",
};

describe("parseDecimalInput", () => {
  it("accepts a Belgian comma and rejects an empty value", () => {
    assert.equal(parseDecimalInput(" 10,5 "), 10.5);
    assert.equal(parseDecimalInput("850"), 850);
    assert.equal(Number.isNaN(parseDecimalInput("")), true);
    assert.equal(Number.isNaN(parseDecimalInput("abc")), true);
  });
});

describe("toScaledInt", () => {
  it("scales a decimal by shifting digits, including a value that float multiplication mis-rounds", () => {
    assert.equal(toScaledInt(10.3333, 4), BigInt(103333));
    assert.equal(toScaledInt(1.005, 3), BigInt(1005));
    assert.equal(toScaledInt(1.005, 2), null);
    assert.equal(toScaledInt(Number.NaN, 2), null);
  });
});

describe("roundHalfAwayFromZero", () => {
  it("rounds a half cent away from zero", () => {
    assert.equal(roundHalfAwayFromZero(BigInt(15), BigInt(10)), BigInt(2));
    assert.equal(roundHalfAwayFromZero(BigInt(14), BigInt(10)), BigInt(1));
    assert.equal(roundHalfAwayFromZero(BigInt(-15), BigInt(10)), BigInt(-2));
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

  it("calculates a Belgian comma amount at zero VAT", () => {
    const totals = calculateInvoiceTotals([
      {
        description: "Vrijgesteld",
        quantity: parseDecimalInput("2,5"),
        unitPrice: parseDecimalInput("10,5"),
        vatRate: 0,
      },
    ]);
    assert.equal(totals.lines[0]?.netCents, 2625);
    assert.equal(totals.vatTotalCents, 0);
    assert.equal(totals.totalCents, 2625);
  });

  it("rounds a half cent of line net and of VAT away from zero", () => {
    const line = calculateInvoiceTotals([{ description: "Halve cent", quantity: 1, unitPrice: 0.005, vatRate: 0 }]);
    assert.equal(line.lines[0]?.netCents, 1);

    const vat = calculateInvoiceTotals([{ description: "Btw", quantity: 1, unitPrice: 0.5, vatRate: 21 }]);
    assert.equal(vat.lines[0]?.netCents, 50);
    assert.equal(vat.vatByRate[0]?.vatCents, 11);
    assert.equal(vat.totalCents, 61);
  });

  it("adds 12% VAT on the rate total", () => {
    const totals = calculateInvoiceTotals([
      { description: "Renovatie", quantity: 1, unitPrice: 100, vatRate: 12 },
      { description: "Vrijgesteld", quantity: 1, unitPrice: 5, vatRate: 0 },
    ]);
    assert.deepEqual(
      totals.vatByRate.map((row) => [row.rate, row.taxableCents, row.vatCents]),
      [
        [0, 500, 0],
        [12, 10000, 1200],
      ],
    );
    assert.equal(totals.totalCents, 11700);
  });

  it("rejects an empty invoice", () => {
    assert.throws(() => calculateInvoiceTotals([]), /factuurregel/);
  });
});

describe("validateInvoiceDraft", () => {
  it("accepts a complete Belgian draft without calculating totals", () => {
    const result = validateInvoiceDraft({
      ...baseDraft,
      lines: [{ position: 1, description: "Consultancy", quantity: 1, unitPrice: 850, vatRate: 21 }],
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.draft.customerName, "ABC Consulting");
    assert.equal(calculateInvoiceTotals(result.draft.lines).totalCents, 102850);
  });

  it("requires a customer and a description", () => {
    const result = validateInvoiceDraft({
      ...baseDraft,
      customerName: "  ",
      lines: [{ position: 1, description: " ", quantity: 1, unitPrice: 10, vatRate: 21 }],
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
      lines: [{ position: 1, description: "Consultancy", quantity: 1, unitPrice: 10, vatRate: 21 }],
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.errors.dueDate ?? "", /Vervaldatum/);
  });

  it("rejects a non-Belgian VAT rate and a zero quantity", () => {
    const result = validateInvoiceDraft({
      ...baseDraft,
      lines: [{ position: 1, description: "Consultancy", quantity: 0, unitPrice: 10, vatRate: 9 }],
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.errors["lines.0.quantity"], "Aantal moet groter zijn dan 0.");
      assert.match(result.errors["lines.0.vatRate"] ?? "", /21%/);
    }
  });

  it("rejects an empty draft, too many decimals, a negative price and an invalid number", () => {
    const empty = validateInvoiceDraft({ ...baseDraft, lines: [] });
    assert.equal(empty.ok, false);
    if (!empty.ok) assert.equal(empty.errors.lines, "Voeg minstens één factuurregel toe.");

    const invalid = validateInvoiceDraft({
      ...baseDraft,
      invoiceNumber: "2026 0043",
      lines: [{ position: 1, description: "Consultancy", quantity: parseDecimalInput("1,1234"), unitPrice: parseDecimalInput("-1"), vatRate: 21 }],
    });
    assert.equal(invalid.ok, false);
    if (!invalid.ok) {
      assert.equal(invalid.errors.invoiceNumber, "Factuurnummer bevat ongeldige tekens.");
      assert.equal(invalid.errors["lines.0.quantity"], "Aantal mag maximaal 3 decimalen hebben.");
      assert.equal(invalid.errors["lines.0.unitPrice"], "Prijs mag niet negatief zijn.");
    }
  });

  it("rejects two lines with the same position", () => {
    const result = validateInvoiceDraft({
      ...baseDraft,
      lines: [
        { position: 1, description: "A", quantity: 1, unitPrice: 10, vatRate: 21 },
        { position: 1, description: "B", quantity: 1, unitPrice: 10, vatRate: 6 },
      ],
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.errors.lines ?? "", /positie/);
  });

  it("rejects an impossible calendar date", () => {
    const result = validateInvoiceDraft({
      ...baseDraft,
      issueDate: "2026-02-31",
      lines: [{ position: 1, description: "Consultancy", quantity: 1, unitPrice: 10, vatRate: 21 }],
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.errors.issueDate, "Gebruik een geldige datum.");
  });
});
