const BELGIAN_VAT_MESSAGE = "Gebruik een geldig Belgisch btw-nummer (BE gevolgd door 10 cijfers), bijvoorbeeld BE0123456749.";

export function belgianVatErrorMessage(): string {
  return BELGIAN_VAT_MESSAGE;
}

export function belgianEnterpriseChecksumValid(digits: string): boolean {
  if (!/^\d{10}$/.test(digits)) return false;
  const base = Number(digits.slice(0, 8));
  const check = Number(digits.slice(8));
  return check === 97 - (base % 97);
}

export function normalizeBelgianVat(input: string): string | null {
  const compact = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const digits = compact.startsWith("BE") ? compact.slice(2) : compact;
  if (!/^\d{10}$/.test(digits)) return null;
  if (!belgianEnterpriseChecksumValid(digits)) return null;
  return `BE${digits}`;
}

export function enterpriseNumberFromVat(vatNumber: string): string {
  return vatNumber.slice(2);
}
