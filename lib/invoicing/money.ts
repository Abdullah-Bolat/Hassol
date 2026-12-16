/** Round half away from zero. Used for euro cents, never for display rounding of floats. */
const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);

export function roundHalfAwayFromZero(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= ZERO) {
    throw new Error("Noemer moet positief zijn.");
  }
  const negative = numerator < ZERO;
  const absolute = negative ? -numerator : numerator;
  const quotient = absolute / denominator;
  const remainder = absolute % denominator;
  const rounded = remainder * TWO >= denominator ? quotient + ONE : quotient;
  return negative ? -rounded : rounded;
}

/** Accept a typed decimal, including a Belgian comma, for later validation. */
export function parseDecimalInput(value: string): number {
  const normalised = value.trim().replace(",", ".");
  if (normalised === "") return Number.NaN;
  return Number(normalised);
}

/** Decimal text of a finite number, without binary multiplication. */
function plainDecimal(value: number): string | null {
  if (!Number.isFinite(value)) return null;
  if (value === 0) return "0";

  const sign = value < 0 ? "-" : "";
  const raw = Math.abs(value).toString().toLowerCase();
  const [mantissa, exponentText] = raw.split("e");
  const exponent = exponentText === undefined ? 0 : Number(exponentText);
  const [head, tail = ""] = mantissa.split(".");
  const digits = head + tail;
  const point = head.length + exponent;

  let body: string;
  if (point <= 0) body = `0.${"0".repeat(-point)}${digits}`;
  else if (point >= digits.length) body = digits + "0".repeat(point - digits.length);
  else body = `${digits.slice(0, point)}.${digits.slice(point)}`;

  return sign + body;
}

/** Fractional digits of a finite decimal. Non-finite values count as too many. */
export function decimalFractionLength(value: number): number {
  const text = plainDecimal(value);
  if (text === null) return 99;
  const fraction = text.split(".")[1] ?? "";
  return fraction.length;
}

/**
 * Convert a decimal amount to an integer at the given scale.
 * 10.3333 at scale 4 becomes 103333.
 * Returns null when the value is not finite or has more fractional digits than the scale.
 */
export function toScaledInt(value: number, scale: number): bigint | null {
  if (!Number.isInteger(scale) || scale < 0 || scale > 8) return null;
  const text = plainDecimal(value);
  if (text === null) return null;

  const negative = text.startsWith("-");
  const [whole, fraction = ""] = (negative ? text.slice(1) : text).split(".");
  if (fraction.length > scale || !/^\d+$/.test(whole) || (fraction !== "" && !/^\d+$/.test(fraction))) return null;

  const scaled = BigInt(whole + fraction.padEnd(scale, "0"));
  return negative ? -scaled : scaled;
}
