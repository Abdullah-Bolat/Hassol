import { z } from "zod";
import { fieldErrorsFromZod } from "@/lib/auth/validation";
import { belgianEnterpriseChecksumValid, belgianVatErrorMessage, enterpriseNumberFromVat, normalizeBelgianVat } from "@/lib/company/vat";

export const paymentTerms = [14, 30, 60] as const;
export const vatRates = [0, 6, 12, 21] as const;
export const logoMaxBytes = 2 * 1024 * 1024;

const logoTypes = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
} as const;

export type CompanySettingsValues = {
  legalName: string;
  vatNumber: string;
  enterpriseNumber: string;
  addressLine1: string;
  postalCode: string;
  city: string;
  countryCode: string;
  email: string;
  phone: string;
  website: string;
  paymentTermDays: string;
  currency: string;
  vatRate: string;
  invoicePrefix: string;
  includeYear: boolean;
  nextNumber: string;
};

export type CompanySettingsInput = {
  legalName: string;
  vatNumber: string;
  enterpriseNumber: string;
  addressLine1: string;
  postalCode: string;
  city: string;
  countryCode: "BE";
  email: string;
  phone: string | null;
  website: string | null;
  paymentTermDays: 14 | 30 | 60;
  currency: "EUR";
  vatRate: 0 | 6 | 12 | 21;
  invoicePrefix: string;
  includeYear: boolean;
  nextNumber: number;
};

export type CompanySettingsState = {
  formError?: string;
  fieldErrors?: Record<string, string>;
  values?: CompanySettingsValues;
  revision?: number;
};

const settingsSchema = z.object({
  legalName: z.string().trim().min(2, "Vul de bedrijfsnaam in.").max(200, "Bedrijfsnaam mag maximaal 200 tekens zijn."),
  vatNumber: z.string().trim().min(1, "Vul het btw-nummer in.").max(32, "Btw-nummer is te lang."),
  enterpriseNumber: z.string().trim().max(20, "Ondernemingsnummer is te lang."),
  addressLine1: z.string().trim().min(2, "Vul de straat en het huisnummer in.").max(200, "Adres mag maximaal 200 tekens zijn."),
  postalCode: z.string().trim().regex(/^[1-9][0-9]{3}$/, "Gebruik een Belgische postcode van 4 cijfers."),
  city: z.string().trim().min(2, "Vul de gemeente in.").max(120, "Gemeente mag maximaal 120 tekens zijn."),
  countryCode: z.string().trim().toUpperCase().refine((value) => value === "BE", "Alleen België wordt momenteel ondersteund."),
  email: z.string().trim().min(1, "E-mailadres is verplicht.").max(254, "E-mailadres is te lang.").email("Gebruik een geldig e-mailadres."),
  phone: z
    .string()
    .trim()
    .max(30, "Telefoonnummer is te lang.")
    .refine((value) => value === "" || /^[+0-9][0-9\s()./-]{5,29}$/.test(value), "Gebruik een geldig telefoonnummer."),
  website: z.string().trim().max(200, "Websiteadres is te lang."),
  paymentTermDays: z.string().trim(),
  currency: z.string().trim(),
  vatRate: z.string().trim(),
  invoicePrefix: z.string().trim().max(8, "Het voorvoegsel mag maximaal 8 tekens zijn."),
  includeYear: z.boolean(),
  nextNumber: z.string().trim(),
});

export function readCompanySettings(formData: FormData): CompanySettingsValues {
  return {
    legalName: String(formData.get("legalName") ?? ""),
    vatNumber: String(formData.get("vatNumber") ?? ""),
    enterpriseNumber: String(formData.get("enterpriseNumber") ?? ""),
    addressLine1: String(formData.get("addressLine1") ?? ""),
    postalCode: String(formData.get("postalCode") ?? ""),
    city: String(formData.get("city") ?? ""),
    countryCode: String(formData.get("countryCode") ?? "BE"),
    email: String(formData.get("email") ?? ""),
    phone: String(formData.get("phone") ?? ""),
    website: String(formData.get("website") ?? ""),
    paymentTermDays: String(formData.get("paymentTermDays") ?? "30"),
    currency: "EUR",
    vatRate: String(formData.get("vatRate") ?? "21"),
    invoicePrefix: String(formData.get("invoicePrefix") ?? ""),
    includeYear: formData.get("includeYear") === "on",
    nextNumber: String(formData.get("nextNumber") ?? ""),
  };
}

export function parseCompanySettings(input: CompanySettingsValues): { ok: true; company: CompanySettingsInput } | { ok: false; fieldErrors: Record<string, string> } {
  const parsed = settingsSchema.safeParse(input);
  const fieldErrors = parsed.success ? {} : fieldErrorsFromZod(parsed.error);
  if (!parsed.success) return { ok: false, fieldErrors };

  const value = parsed.data;
  const vatNumber = normalizeBelgianVat(value.vatNumber);
  if (!vatNumber) fieldErrors.vatNumber = belgianVatErrorMessage();

  const enterpriseDigits = value.enterpriseNumber.replace(/\D/g, "");
  let enterpriseNumber = vatNumber ? enterpriseNumberFromVat(vatNumber) : "";
  if (enterpriseDigits) {
    if (!belgianEnterpriseChecksumValid(enterpriseDigits)) {
      fieldErrors.enterpriseNumber = "Gebruik een geldig Belgisch ondernemingsnummer van 10 cijfers.";
    } else if (vatNumber && enterpriseDigits !== enterpriseNumberFromVat(vatNumber)) {
      fieldErrors.enterpriseNumber = "Het ondernemingsnummer moet overeenkomen met het btw-nummer.";
    } else {
      enterpriseNumber = enterpriseDigits;
    }
  }

  const website = normalizeWebsite(value.website, fieldErrors);
  const paymentTermDays = paymentTerms.find((term) => String(term) === value.paymentTermDays);
  if (!paymentTermDays) fieldErrors.paymentTermDays = "Kies 14, 30 of 60 dagen.";
  if (value.currency !== "EUR") fieldErrors.currency = "Alleen euro wordt momenteel ondersteund.";
  const vatRate = vatRates.find((rate) => String(rate) === value.vatRate);
  if (vatRate === undefined) fieldErrors.vatRate = "Kies 0, 6, 12 of 21 procent.";

  const invoicePrefix = invoicePrefixLetters(value.invoicePrefix);
  if (!/^[A-Z0-9]{1,8}$/.test(invoicePrefix)) {
    fieldErrors.invoicePrefix = "Gebruik 1 tot 8 letters of cijfers, bijvoorbeeld F.";
  }
  const nextNumber = Number(value.nextNumber);
  if (!Number.isInteger(nextNumber) || nextNumber < 1 || nextNumber > 999999) {
    fieldErrors.nextNumber = "Gebruik een startnummer van 1 tot 999999.";
  }

  if (Object.keys(fieldErrors).length > 0 || !vatNumber || !paymentTermDays || vatRate === undefined) {
    return { ok: false, fieldErrors };
  }

  return {
    ok: true,
    company: {
      legalName: value.legalName,
      vatNumber,
      enterpriseNumber,
      addressLine1: value.addressLine1,
      postalCode: value.postalCode,
      city: value.city,
      countryCode: "BE",
      email: value.email.toLowerCase(),
      phone: value.phone || null,
      website,
      paymentTermDays,
      currency: "EUR",
      vatRate,
      invoicePrefix,
      includeYear: value.includeYear,
      nextNumber,
    },
  };
}

function normalizeWebsite(raw: string, fieldErrors: Record<string, string>): string | null {
  if (!raw) return null;
  if (!/^https:\/\//i.test(raw)) {
    fieldErrors.website = "Gebruik een websiteadres dat begint met https://.";
    return null;
  }
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || !url.hostname.includes(".")) {
      fieldErrors.website = "Gebruik een geldig websiteadres.";
      return null;
    }
    const path = url.pathname === "/" ? "" : url.pathname.replace(/\/$/, "");
    const website = `${url.origin}${path}`;
    if (website.length < 12 || website.length > 200) {
      fieldErrors.website = "Gebruik een volledig websiteadres dat begint met https://.";
      return null;
    }
    return website;
  } catch {
    fieldErrors.website = "Gebruik een geldig websiteadres.";
    return null;
  }
}

export function invoicePrefixLetters(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function previewInvoiceNumber(prefix: string, includeYear: boolean, nextNumber: number, year = new Date().getFullYear()): string {
  const sequence = String(nextNumber).padStart(4, "0");
  return includeYear ? `${prefix}${year}-${sequence}` : `${prefix}${sequence}`;
}

export function logoExtension(type: string): "png" | "jpg" | "webp" | null {
  return logoTypes[type as keyof typeof logoTypes] ?? null;
}

export function companyLogoPath(companyId: string, extension: "png" | "jpg" | "webp"): string {
  return `${companyId}/logo.${extension}`;
}

export function canEditSensitiveCompanySettings(role: string | null | undefined): boolean {
  return role === "owner" || role === "admin";
}

export function mapCompanySettingsError(error: { message: string; code?: string | null }): string {
  const message = error.message.toLowerCase();
  if (message.includes("schema cache") || message.includes("could not find") || message.includes("column")) {
    return "De bedrijfsinstellingen zijn nog niet beschikbaar in de database. Voer de nieuwste migratie uit.";
  }
  if (error.code === "23505" || message.includes("companies_vat_number_unique") || message.includes("duplicate")) {
    return "Dit btw-nummer is al geregistreerd.";
  }
  if (message.includes("settings_editor_required") || message.includes("logo_editor_required")) {
    return "Alleen een eigenaar of beheerder kan de bedrijfsidentiteit, de factuurinstellingen of het logo wijzigen.";
  }
  if (error.code === "42501" || message.includes("row-level security") || message.includes("permission denied")) {
    return "Je hebt geen toegang tot deze onderneming.";
  }
  if (error.code === "23514" || message.includes("companies_")) {
    return "Controleer de bedrijfsgegevens en probeer het opnieuw.";
  }
  return "Het opslaan van de bedrijfsgegevens is mislukt. Probeer het opnieuw.";
}
