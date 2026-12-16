import assert from "node:assert/strict";
import test from "node:test";
import { customerListView, customerPageNumber, customerSearchFilter, mapCustomerError, parseCustomer, type CustomerFormValues } from "@/lib/customers/customers";

function values(overrides: Partial<CustomerFormValues> = {}): CustomerFormValues {
  return {
    customerKind: "business",
    legalName: "Kantoor Noord BV",
    firstName: "",
    lastName: "",
    vatNumber: "",
    enterpriseNumber: "",
    email: "facturen@kantoor.be",
    phone: "011 22 33 44",
    addressLine1: "Kerkstraat 10",
    postalCode: "3500",
    city: "Hasselt",
    countryCode: "BE",
    ...overrides,
  };
}

test("business customer normalizes a Belgian VAT number and derives the enterprise number", () => {
  const parsed = parseCustomer(values({ vatNumber: "be 0123.456.749" }));
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.customer.vatNumber, "BE0123456749");
  assert.equal(parsed.customer.enterpriseNumber, "0123456749");
  assert.equal(parsed.customer.name, "Kantoor Noord BV");
  assert.equal(parsed.customer.email, "facturen@kantoor.be");
});

test("business customer may omit a VAT number", () => {
  const parsed = parseCustomer(values());
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.customer.vatNumber, null);
  assert.equal(parsed.customer.enterpriseNumber, null);
});

test("private customer stores first and last name and ignores VAT input", () => {
  const parsed = parseCustomer(
    values({
      customerKind: "private",
      legalName: "",
      firstName: "An",
      lastName: "Peeters",
      vatNumber: "BE0123456749",
    }),
  );
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.customer.name, "An Peeters");
  assert.equal(parsed.customer.vatNumber, null);
  assert.equal(parsed.customer.enterpriseNumber, null);
});

test("invalid Belgian VAT and postal code are rejected", () => {
  const parsed = parseCustomer(values({ vatNumber: "BE0403170702", postalCode: "0350" }));
  assert.equal(parsed.ok, false);
  if (parsed.ok) return;
  assert.match(parsed.fieldErrors.vatNumber ?? "", /BE0123456749/);
  assert.match(parsed.fieldErrors.postalCode ?? "", /4 cijfers/);
});

test("enterprise number must match the VAT number", () => {
  const parsed = parseCustomer(values({ vatNumber: "BE0123456749", enterpriseNumber: "0403170701" }));
  assert.equal(parsed.ok, false);
  if (parsed.ok) return;
  assert.match(parsed.fieldErrors.enterpriseNumber ?? "", /overeenkomen/);
});

test("search filter escapes reserved characters and page numbers stay positive", () => {
  assert.equal(customerSearchFilter("  Noord  "), 'name.ilike."%Noord%",vat_number.ilike."%Noord%",email.ilike."%Noord%"');
  assert.equal(customerSearchFilter(" %,_() "), null);
  assert.equal(customerPageNumber("2"), 2);
  assert.equal(customerPageNumber("0"), 1);
  assert.equal(customerPageNumber("nope"), 1);
  assert.equal(customerListView(undefined), "active");
  assert.equal(customerListView("actief"), "active");
  assert.equal(customerListView("gearchiveerd"), "archived");
});

test("database errors do not claim the customer was saved", () => {
  assert.match(mapCustomerError({ message: "customer_kind column missing", code: "PGRST204" }), /migratie/);
  assert.match(mapCustomerError({ message: "new row violates row-level security", code: "42501" }), /geen toegang/);
  assert.doesNotMatch(mapCustomerError({ message: "duplicate" }), /opgeslagen|gelukt/i);
});
