import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { companyNameFromRelation, pathForMembership } from "./membership";
import { mapCompanyError, parseCompanyOnboarding } from "./onboarding";
import { normalizeBelgianVat } from "./vat";

const validCompany = {
  legalName: "Peeters Consulting",
  vatNumber: "BE0403170701",
  addressLine1: "Kerkstraat 1",
  postalCode: "9000",
  city: "Gent",
  countryCode: "BE",
  email: "facturen@peeters.be",
};

describe("normalizeBelgianVat", () => {
  it("normalizes punctuation and a missing BE prefix", () => {
    assert.equal(normalizeBelgianVat("be 0403.170.701"), "BE0403170701");
    assert.equal(normalizeBelgianVat("0403170701"), "BE0403170701");
  });

  it("rejects a wrong checksum and a number that is not 10 digits", () => {
    assert.equal(normalizeBelgianVat("BE0403170702"), null);
    assert.equal(normalizeBelgianVat("BE403170701"), null);
    assert.equal(normalizeBelgianVat("NL123456789B01"), null);
  });

  it("accepts a valid number that starts with 1", () => {
    assert.equal(normalizeBelgianVat("BE1000000021"), "BE1000000021");
  });
});

describe("parseCompanyOnboarding", () => {
  it("returns normalized company data", () => {
    const parsed = parseCompanyOnboarding({ ...validCompany, vatNumber: "0403.170.701", email: "Facturen@Peeters.be" });
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.company.vatNumber, "BE0403170701");
      assert.equal(parsed.company.enterpriseNumber, "0403170701");
      assert.equal(parsed.company.email, "facturen@peeters.be");
      assert.equal(parsed.company.countryCode, "BE");
    }
  });

  it("reports Dutch field errors and does not accept an invalid VAT number", () => {
    const parsed = parseCompanyOnboarding({ ...validCompany, legalName: " ", vatNumber: "BE0000000000", postalCode: "90" });
    assert.equal(parsed.ok, false);
    if (!parsed.ok) {
      assert.equal(parsed.fieldErrors.legalName, "Vul de bedrijfsnaam in.");
      assert.match(parsed.fieldErrors.vatNumber, /bijvoorbeeld BE0123456749/);
      assert.match(parsed.fieldErrors.postalCode, /4 cijfers/);
    }
  });
});

describe("mapCompanyError", () => {
  it("explains a duplicate VAT number without claiming the company was created", () => {
    assert.equal(mapCompanyError({ message: "vat_already_registered", code: "23505" }), "Dit btw-nummer is al geregistreerd.");
  });

  it("explains a missing database function", () => {
    assert.match(mapCompanyError({ message: "Could not find the function public.create_company_for_current_user" }), /migratie/);
  });
});

describe("membership routing", () => {
  it("reads the company name from an object or a list", () => {
    assert.equal(companyNameFromRelation({ legal_name: " Peeters Consulting " }), "Peeters Consulting");
    assert.equal(companyNameFromRelation([{ legal_name: "Peeters Consulting" }]), "Peeters Consulting");
    assert.equal(companyNameFromRelation(null), null);
  });

  it("sends only an existing membership to the dashboard", () => {
    assert.equal(pathForMembership("found"), "/dashboard");
    assert.equal(pathForMembership("missing"), "/onboarding");
    assert.equal(pathForMembership("error"), "/onboarding");
  });
});
