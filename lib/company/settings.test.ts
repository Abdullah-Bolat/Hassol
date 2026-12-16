import assert from "node:assert/strict";
import test from "node:test";
import { canEditSensitiveCompanySettings, companyLogoPath, invoicePrefixLetters, mapCompanySettingsError, parseCompanySettings, previewInvoiceNumber, type CompanySettingsValues } from "@/lib/company/settings";

function values(overrides: Partial<CompanySettingsValues> = {}): CompanySettingsValues {
  return {
    legalName: "Test Onderneming BV",
    vatNumber: "be 0123.456.749",
    enterpriseNumber: "",
    addressLine1: "Kerkstraat 10",
    postalCode: "3500",
    city: "Hasselt",
    countryCode: "BE",
    email: "Facturen@Onderneming.be",
    phone: "011 22 33 44",
    website: "https://www.voorbeeld.be/info/",
    paymentTermDays: "30",
    currency: "EUR",
    vatRate: "21",
    invoicePrefix: "f",
    includeYear: true,
    nextNumber: "12",
    ...overrides,
  };
}

test("company settings normalize VAT, website and the next invoice number", () => {
  const parsed = parseCompanySettings(values());
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.company.vatNumber, "BE0123456749");
  assert.equal(parsed.company.enterpriseNumber, "0123456749");
  assert.equal(parsed.company.email, "facturen@onderneming.be");
  assert.equal(parsed.company.website, "https://www.voorbeeld.be/info");
  assert.equal(parsed.company.invoicePrefix, "F");
  assert.equal(previewInvoiceNumber(parsed.company.invoicePrefix, true, parsed.company.nextNumber, 2026), "F2026-0012");
});

test("invalid VAT, enterprise number and website are rejected in Dutch", () => {
  const parsed = parseCompanySettings(values({ vatNumber: "BE0403170702", enterpriseNumber: "123", website: "voorbeeld.be" }));
  assert.equal(parsed.ok, false);
  if (parsed.ok) return;
  assert.match(parsed.fieldErrors.vatNumber ?? "", /BE0123456749/);
  assert.match(parsed.fieldErrors.enterpriseNumber ?? "", /10 cijfers|overeenkomen/);
  assert.match(parsed.fieldErrors.website ?? "", /https/);
});

test("invoice defaults only accept the supported choices", () => {
  const parsed = parseCompanySettings(values({ paymentTermDays: "45", vatRate: "22", invoicePrefix: "!!", nextNumber: "0" }));
  assert.equal(parsed.ok, false);
  if (parsed.ok) return;
  assert.match(parsed.fieldErrors.paymentTermDays ?? "", /14, 30 of 60/);
  assert.match(parsed.fieldErrors.vatRate ?? "", /21 procent/);
  assert.match(parsed.fieldErrors.invoicePrefix ?? "", /8/);
  assert.match(parsed.fieldErrors.nextNumber ?? "", /startnummer/);
});

test("logo paths use the company id and a fixed file name", () => {
  const companyId = "490f614a-b815-402b-9102-a4b7b00b8d1f";
  assert.equal(companyLogoPath(companyId, "jpg"), `${companyId}/logo.jpg`);
  assert.equal(companyLogoPath(companyId, "png"), `${companyId}/logo.png`);
  assert.equal(companyLogoPath(companyId, "webp"), `${companyId}/logo.webp`);
});

test("a website that is too short for the database check is rejected", () => {
  const parsed = parseCompanySettings(values({ website: "https://a.b" }));
  assert.equal(parsed.ok, false);
  if (parsed.ok) return;
  assert.match(parsed.fieldErrors.website ?? "", /https/);
});

test("database errors do not claim the company was saved", () => {
  assert.match(mapCompanySettingsError({ message: "Could not find the website column", code: "PGRST204" }), /migratie/);
  assert.match(mapCompanySettingsError({ message: "duplicate key", code: "23505" }), /al geregistreerd/);
  assert.match(mapCompanySettingsError({ message: "settings_editor_required", code: "42501" }), /bedrijfsidentiteit/);
  assert.doesNotMatch(mapCompanySettingsError({ message: "timeout" }), /opgeslagen|gelukt/i);
});

test("invoice prefix preview uses the same letters as validation", () => {
  assert.equal(invoicePrefixLetters("f-2026"), "F2026");
  assert.equal(previewInvoiceNumber(invoicePrefixLetters("f") || "F", true, 1, 2026), "F2026-0001");
});

test("only an owner or admin may change invoice settings and the logo", () => {
  assert.equal(canEditSensitiveCompanySettings("owner"), true);
  assert.equal(canEditSensitiveCompanySettings("admin"), true);
  assert.equal(canEditSensitiveCompanySettings("member"), false);
  assert.equal(canEditSensitiveCompanySettings(null), false);
});
