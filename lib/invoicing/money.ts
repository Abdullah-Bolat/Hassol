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

/**
 * Convert a decimal amount to an integer at the given scale.
 * 10.3333 at scale 4 becomes 103333.
 * Returns null when the value is not finite.
 */
export function toScaledInt(value: number, scale: number): number | null {
  if (!Number.isFinite(value) || scale < 0 || scale > 8) return null;
  const factor = 10 ** scale;
  const scaled = Math.round(value * factor);
  if (!Number.isSafeInteger(scaled)) return null;
  return scaled;
}
