import { z } from "zod";
import { fieldErrorsFromZod, type AuthFormState } from "@/lib/auth/validation";
import { belgianVatErrorMessage, enterpriseNumberFromVat, normalizeBelgianVat } from "@/lib/company/vat";

const companySchema = z.object({
  legalName: z
    .string()
    .trim()
    .min(2, "Vul de bedrijfsnaam in.")
    .max(200, "Bedrijfsnaam mag maximaal 200 tekens zijn."),
  vatNumber: z
    .string()
    .trim()
    .min(1, "Vul het btw-nummer of ondernemingsnummer in.")
    .max(32, "Btw-nummer is te lang."),
  addressLine1: z
    .string()
    .trim()
    .min(2, "Vul de straat en het huisnummer in.")
    .max(200, "Adres mag maximaal 200 tekens zijn."),
  postalCode: z
    .string()
    .trim()
    .regex(/^[1-9][0-9]{3}$/, "Gebruik een Belgische postcode van 4 cijfers."),
  city: z.string().trim().min(2, "Vul de gemeente in.").max(120, "Gemeente mag maximaal 120 tekens zijn."),
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .refine((value) => value === "BE", "Alleen België wordt momenteel ondersteund."),
  email: z
    .string()
    .trim()
    .min(1, "E-mailadres is verplicht.")
    .max(254, "E-mailadres is te lang.")
    .email("Gebruik een geldig e-mailadres."),
});

export type CompanyOnboardingInput = z.input<typeof companySchema>;

export type CompanyOnboarding = {
  legalName: string;
  vatNumber: string;
  enterpriseNumber: string;
  addressLine1: string;
  postalCode: string;
  city: string;
  countryCode: "BE";
  email: string;
};

export function parseCompanyOnboarding(input: CompanyOnboardingInput): { ok: true; company: CompanyOnboarding } | { ok: false; fieldErrors: Record<string, string> } {
  const parsed = companySchema.safeParse(input);
  const fieldErrors = parsed.success ? {} : fieldErrorsFromZod(parsed.error);
  const vatSource = typeof input.vatNumber === "string" ? input.vatNumber : "";
  const normalizedVat = normalizeBelgianVat(vatSource);

  if (vatSource.trim() && !fieldErrors.vatNumber && !normalizedVat) {
    fieldErrors.vatNumber = belgianVatErrorMessage();
  }

  if (!parsed.success || !normalizedVat || Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors };
  }

  return {
    ok: true,
    company: {
      legalName: parsed.data.legalName,
      vatNumber: normalizedVat,
      enterpriseNumber: enterpriseNumberFromVat(normalizedVat),
      addressLine1: parsed.data.addressLine1,
      postalCode: parsed.data.postalCode,
      city: parsed.data.city,
      countryCode: "BE",
      email: parsed.data.email.toLowerCase(),
    },
  };
}

export function mapCompanyError(error: { message: string; code?: string | null }): string {
  const message = error.message.toLowerCase();
  const code = error.code ?? "";

  if (message.includes("already_has_company")) {
    return "Je account is al gekoppeld aan een onderneming.";
  }

  if (message.includes("vat_already_registered") || code === "23505") {
    return "Dit btw-nummer is al geregistreerd.";
  }

  if (message.includes("invalid_company") || message.includes("authentication_required")) {
    return "Controleer de bedrijfsgegevens en probeer het opnieuw.";
  }

  if (message.includes("could not find the function") || message.includes("schema cache")) {
    return "Onboarding is nog niet beschikbaar in de database. Voer de nieuwste migratie uit.";
  }

  return "Het aanmaken van de onderneming is mislukt. Probeer het opnieuw.";
}

export type CompanyFormValues = {
  legalName: string;
  vatNumber: string;
  addressLine1: string;
  postalCode: string;
  city: string;
  countryCode: string;
  email: string;
};

export type CompanyFormState = AuthFormState & {
  values?: CompanyFormValues;
  revision?: number;
};
