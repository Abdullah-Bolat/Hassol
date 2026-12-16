import { z } from "zod";
import { fieldErrorsFromZod } from "@/lib/auth/validation";
import { belgianEnterpriseChecksumValid, belgianVatErrorMessage, enterpriseNumberFromVat, normalizeBelgianVat } from "@/lib/company/vat";

export const CUSTOMER_PAGE_SIZE = 20;

export const customerCountries = [
  { code: "BE", label: "België" },
  { code: "NL", label: "Nederland" },
  { code: "FR", label: "Frankrijk" },
  { code: "DE", label: "Duitsland" },
  { code: "LU", label: "Luxemburg" },
] as const;

export type CustomerKind = "business" | "private";

export type CustomerFormValues = {
  customerKind: CustomerKind;
  legalName: string;
  firstName: string;
  lastName: string;
  vatNumber: string;
  enterpriseNumber: string;
  email: string;
  phone: string;
  addressLine1: string;
  postalCode: string;
  city: string;
  countryCode: string;
};

export type CustomerFormState = {
  formError?: string;
  fieldErrors?: Record<string, string>;
  values?: CustomerFormValues;
  revision?: number;
};

export type CustomerInput = {
  customerKind: CustomerKind;
  name: string;
  firstName: string | null;
  lastName: string | null;
  vatNumber: string | null;
  enterpriseNumber: string | null;
  email: string | null;
  phone: string | null;
  addressLine1: string;
  postalCode: string;
  city: string;
  countryCode: string;
};

const countryCodes = new Set<string>(customerCountries.map((country) => country.code));

const optionalEmail = z
  .string()
  .trim()
  .max(254, "E-mailadres is te lang.")
  .refine((value) => value === "" || z.string().email().safeParse(value).success, "Gebruik een geldig e-mailadres.");

const optionalPhone = z
  .string()
  .trim()
  .max(30, "Telefoonnummer is te lang.")
  .refine((value) => value === "" || /^[+0-9][0-9\s()./-]{5,29}$/.test(value), "Gebruik een geldig telefoonnummer.");

const customerSchema = z.object({
  customerKind: z.enum(["business", "private"], { message: "Kies een klanttype." }),
  legalName: z.string().trim().max(200, "Bedrijfsnaam mag maximaal 200 tekens zijn."),
  firstName: z.string().trim().max(80, "Voornaam mag maximaal 80 tekens zijn."),
  lastName: z.string().trim().max(80, "Achternaam mag maximaal 80 tekens zijn."),
  vatNumber: z.string().trim().max(32, "Btw-nummer is te lang."),
  enterpriseNumber: z.string().trim().max(20, "Ondernemingsnummer is te lang."),
  email: optionalEmail,
  phone: optionalPhone,
  addressLine1: z
    .string()
    .trim()
    .min(2, "Vul de straat en het huisnummer in.")
    .max(200, "Adres mag maximaal 200 tekens zijn."),
  postalCode: z.string().trim().min(1, "Vul de postcode in.").max(12, "Postcode is te lang."),
  city: z.string().trim().min(2, "Vul de gemeente in.").max(120, "Gemeente mag maximaal 120 tekens zijn."),
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .refine((value) => countryCodes.has(value), "Kies een land."),
});

export function emptyCustomerValues(): CustomerFormValues {
  return {
    customerKind: "business",
    legalName: "",
    firstName: "",
    lastName: "",
    vatNumber: "",
    enterpriseNumber: "",
    email: "",
    phone: "",
    addressLine1: "",
    postalCode: "",
    city: "",
    countryCode: "BE",
  };
}

export function readCustomerForm(formData: FormData): CustomerFormValues {
  const kind = formData.get("customerKind") === "private" ? "private" : "business";
  return {
    customerKind: kind,
    legalName: String(formData.get("legalName") ?? ""),
    firstName: String(formData.get("firstName") ?? ""),
    lastName: String(formData.get("lastName") ?? ""),
    vatNumber: String(formData.get("vatNumber") ?? ""),
    enterpriseNumber: String(formData.get("enterpriseNumber") ?? ""),
    email: String(formData.get("email") ?? ""),
    phone: String(formData.get("phone") ?? ""),
    addressLine1: String(formData.get("addressLine1") ?? ""),
    postalCode: String(formData.get("postalCode") ?? ""),
    city: String(formData.get("city") ?? ""),
    countryCode: String(formData.get("countryCode") ?? "BE"),
  };
}

export function parseCustomer(input: CustomerFormValues): { ok: true; customer: CustomerInput } | { ok: false; fieldErrors: Record<string, string> } {
  const parsed = customerSchema.safeParse(input);
  const fieldErrors = parsed.success ? {} : fieldErrorsFromZod(parsed.error);
  if (!parsed.success) return { ok: false, fieldErrors };

  const value = parsed.data;
  if (value.countryCode === "BE" && !/^[1-9][0-9]{3}$/.test(value.postalCode)) {
    fieldErrors.postalCode = "Gebruik een Belgische postcode van 4 cijfers.";
  } else if (value.countryCode !== "BE" && value.postalCode.length < 2) {
    fieldErrors.postalCode = "Vul de postcode in.";
  }

  if (value.customerKind === "business") {
    if (value.legalName.length < 2) fieldErrors.legalName = "Vul de bedrijfsnaam in.";
  } else {
    if (value.firstName.length < 1) fieldErrors.firstName = "Vul de voornaam in.";
    if (value.lastName.length < 1) fieldErrors.lastName = "Vul de achternaam in.";
  }

  const vat = resolveVat(value.countryCode, value.vatNumber, fieldErrors);
  const enterpriseNumber = resolveEnterprise(value.customerKind, value.enterpriseNumber, vat.vatNumber, fieldErrors);

  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };

  if (value.customerKind === "private") {
    return {
      ok: true,
      customer: {
        customerKind: "private",
        name: `${value.firstName} ${value.lastName}`,
        firstName: value.firstName,
        lastName: value.lastName,
        vatNumber: null,
        enterpriseNumber: null,
        email: value.email ? value.email.toLowerCase() : null,
        phone: value.phone || null,
        addressLine1: value.addressLine1,
        postalCode: value.postalCode,
        city: value.city,
        countryCode: value.countryCode,
      },
    };
  }

  return {
    ok: true,
    customer: {
      customerKind: "business",
      name: value.legalName,
      firstName: null,
      lastName: null,
      vatNumber: vat.vatNumber,
      enterpriseNumber,
      email: value.email ? value.email.toLowerCase() : null,
      phone: value.phone || null,
      addressLine1: value.addressLine1,
      postalCode: value.postalCode,
      city: value.city,
      countryCode: value.countryCode,
    },
  };
}

function resolveVat(countryCode: string, raw: string, fieldErrors: Record<string, string>): { vatNumber: string | null } {
  if (!raw) return { vatNumber: null };
  const compact = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (countryCode === "BE" || compact.startsWith("BE")) {
    const normalized = normalizeBelgianVat(raw);
    if (!normalized) fieldErrors.vatNumber = belgianVatErrorMessage();
    return { vatNumber: normalized };
  }
  return { vatNumber: compact };
}

function resolveEnterprise(
  kind: CustomerKind,
  raw: string,
  vatNumber: string | null,
  fieldErrors: Record<string, string>,
): string | null {
  if (kind === "private") return null;
  const digits = raw.replace(/\D/g, "");
  if (digits) {
    if (!belgianEnterpriseChecksumValid(digits)) {
      fieldErrors.enterpriseNumber = "Gebruik een geldig Belgisch ondernemingsnummer van 10 cijfers.";
      return null;
    }
    if (vatNumber?.startsWith("BE") && digits !== enterpriseNumberFromVat(vatNumber)) {
      fieldErrors.enterpriseNumber = "Het ondernemingsnummer moet overeenkomen met het btw-nummer.";
      return null;
    }
    return digits;
  }
  return vatNumber?.startsWith("BE") ? enterpriseNumberFromVat(vatNumber) : null;
}

export function mapCustomerError(error: { message: string; code?: string | null }): string {
  const message = error.message.toLowerCase();
  if (message.includes("customer_kind") || message.includes("schema cache") || message.includes("could not find")) {
    return "Klantenbeheer is nog niet beschikbaar in de database. Voer de nieuwste migratie uit.";
  }
  if (error.code === "42501" || message.includes("permission denied") || message.includes("row-level security")) {
    return "Je hebt geen toegang tot deze klant.";
  }
  if (error.code === "23514" || message.includes("customers_")) {
    return "Controleer de klantgegevens en probeer het opnieuw.";
  }
  return "Het opslaan van de klant is mislukt. Probeer het opnieuw.";
}

export function customerSearchFilter(raw: string): string | null {
  const term = raw.trim().replace(/[%_,()"\\]/g, "");
  if (!term) return null;
  const pattern = `"%${term}%"`;
  return `name.ilike.${pattern},vat_number.ilike.${pattern},email.ilike.${pattern}`;
}

export function customerPageNumber(raw: string | undefined): number {
  const page = Number(raw);
  if (!Number.isInteger(page) || page < 1) return 1;
  return page;
}

export function customerListView(raw: string | undefined): "active" | "archived" {
  return raw === "gearchiveerd" ? "archived" : "active";
}
