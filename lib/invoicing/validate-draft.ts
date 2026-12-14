import { z } from "zod";
import {
  BELGIAN_VAT_RATES,
  calculateInvoiceTotals,
  type BelgianVatRate,
  type InvoiceTotals,
} from "./calculate-invoice";

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Gebruik een geldige datum.")
  .refine((value) => {
    const [year, month, day] = value.split("-").map(Number);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
  }, "Gebruik een geldige datum.");

function decimalPlaces(value: number): number {
  if (!Number.isFinite(value)) return 99;
  const text = value.toString();
  if (text.includes("e") || text.includes("E")) return 99;
  const index = text.indexOf(".");
  return index === -1 ? 0 : text.length - index - 1;
}

const lineSchema = z.object({
  description: z.string().trim().min(1, "Omschrijving is verplicht.").max(500, "Omschrijving mag maximaal 500 tekens zijn."),
  quantity: z
    .number("Aantal moet een getal zijn.")
    .positive("Aantal moet groter zijn dan 0.")
    .max(1_000_000, "Aantal is te groot.")
    .refine((value) => decimalPlaces(value) <= 3, "Aantal mag maximaal 3 decimalen hebben."),
  unitPrice: z
    .number("Prijs moet een getal zijn.")
    .nonnegative("Prijs mag niet negatief zijn.")
    .max(1_000_000, "Prijs is te groot.")
    .refine((value) => decimalPlaces(value) <= 4, "Prijs mag maximaal 4 decimalen hebben."),
  vatRate: z
    .number("Kies een btw-tarief.")
    .refine((value): value is BelgianVatRate => (BELGIAN_VAT_RATES as readonly number[]).includes(value), "Kies 0%, 6%, 12% of 21%."),
});

export const invoiceDraftSchema = z
  .object({
    customerName: z.string().trim().min(1, "Selecteer een klant.").max(200, "Klantnaam is te lang."),
    invoiceNumber: z
      .string()
      .trim()
      .min(1, "Factuurnummer is verplicht.")
      .max(35, "Factuurnummer mag maximaal 35 tekens zijn.")
      .regex(/^[A-Za-z0-9][A-Za-z0-9./_-]*$/, "Factuurnummer bevat ongeldige tekens."),
    issueDate: isoDate,
    dueDate: isoDate,
    lines: z.array(lineSchema).min(1, "Voeg minstens één factuurregel toe.").max(100, "Een factuur mag maximaal 100 regels hebben."),
  })
  .refine((draft) => draft.dueDate >= draft.issueDate, {
    message: "Vervaldatum mag niet vóór de factuurdatum liggen.",
    path: ["dueDate"],
  });

export type InvoiceDraftInput = z.input<typeof invoiceDraftSchema>;
export type InvoiceDraft = z.output<typeof invoiceDraftSchema>;

export type DraftValidation =
  | { ok: true; draft: InvoiceDraft; totals: InvoiceTotals }
  | { ok: false; errors: Record<string, string> };

export function validateInvoiceDraft(input: InvoiceDraftInput): DraftValidation {
  const parsed = invoiceDraftSchema.safeParse(input);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.length === 0 ? "form" : issue.path.join(".");
      if (!errors[key]) errors[key] = issue.message;
    }
    return { ok: false, errors };
  }

  const totals = calculateInvoiceTotals(
    parsed.data.lines.map((line) => ({
      description: line.description,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      vatRate: line.vatRate,
    })),
  );

  return { ok: true, draft: parsed.data, totals };
}
