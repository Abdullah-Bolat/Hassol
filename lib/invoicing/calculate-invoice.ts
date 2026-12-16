import { roundHalfAwayFromZero, toScaledInt } from "./money";

export const BELGIAN_VAT_RATES = [0, 6, 12, 21] as const;
export type BelgianVatRate = (typeof BELGIAN_VAT_RATES)[number];

export type InvoiceLineAmounts = {
  description: string;
  quantity: number;
  unitPrice: number;
  vatRate: BelgianVatRate;
};

export type CalculatedLine = InvoiceLineAmounts & {
  netCents: number;
};

export type VatBreakdown = {
  rate: BelgianVatRate;
  taxableCents: number;
  vatCents: number;
};

export type InvoiceTotals = {
  lines: CalculatedLine[];
  vatByRate: VatBreakdown[];
  subtotalCents: number;
  vatTotalCents: number;
  totalCents: number;
};

const QUANTITY_SCALE = 3;
const PRICE_SCALE = 4;
const PRODUCT_TO_CENTS = BigInt(10 ** (QUANTITY_SCALE + PRICE_SCALE - 2));
const ZERO = BigInt(0);

function cents(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new Error("Factuurbedrag is te groot.");
  }
  return Number(value);
}

function isBelgianVatRate(rate: number): rate is BelgianVatRate {
  return (BELGIAN_VAT_RATES as readonly number[]).includes(rate);
}

/**
 * Invoice totals follow EN 16931 / Peppol BIS:
 * each line net is rounded to cents, then VAT is calculated per rate
 * on the sum of those nets and rounded to cents once.
 */
export function calculateInvoiceTotals(lines: InvoiceLineAmounts[]): InvoiceTotals {
  if (lines.length === 0) {
    throw new Error("Minstens één factuurregel is verplicht.");
  }

  const calculated: CalculatedLine[] = lines.map((line) => {
    if (!isBelgianVatRate(line.vatRate)) {
      throw new Error("Ongeldig Belgisch btw-tarief.");
    }
    const quantity = toScaledInt(line.quantity, QUANTITY_SCALE);
    const unitPrice = toScaledInt(line.unitPrice, PRICE_SCALE);
    if (quantity === null || quantity <= ZERO || unitPrice === null || unitPrice < ZERO) {
      throw new Error("Ongeldig aantal of eenheidsprijs.");
    }

    const netCents = cents(roundHalfAwayFromZero(quantity * unitPrice, PRODUCT_TO_CENTS));
    return { ...line, vatRate: line.vatRate, netCents };
  });

  const taxableByRate = new Map<BelgianVatRate, bigint>();
  for (const line of calculated) {
    const net = BigInt(line.netCents);
    taxableByRate.set(line.vatRate, (taxableByRate.get(line.vatRate) ?? ZERO) + net);
  }

  const vatByRate: VatBreakdown[] = BELGIAN_VAT_RATES.flatMap((rate) => {
    const taxable = taxableByRate.get(rate);
    if (taxable === undefined) return [];
    const taxableCents = cents(taxable);
    const vatCents = cents(roundHalfAwayFromZero(taxable * BigInt(rate), BigInt(100)));
    return [{ rate, taxableCents, vatCents }];
  });

  const subtotalCents = cents(calculated.reduce((sum, line) => sum + BigInt(line.netCents), ZERO));
  const vatTotalCents = cents(vatByRate.reduce((sum, row) => sum + BigInt(row.vatCents), ZERO));

  return {
    lines: calculated,
    vatByRate,
    subtotalCents,
    vatTotalCents,
    totalCents: cents(BigInt(subtotalCents) + BigInt(vatTotalCents)),
  };
}
